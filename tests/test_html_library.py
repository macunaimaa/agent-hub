"""The HTML library through the CLI, the local link and the snapshot the app reads."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1] / "hub" / "hub.py"


class HTMLLibraryTest(unittest.TestCase):
    def setUp(self):
        sandbox = tempfile.TemporaryDirectory()
        self.addCleanup(sandbox.cleanup)
        self.work = Path(sandbox.name)
        self.hub_dir = self.work / "hub"
        self.run_hub("adopt", "atlas")

    def run_hub(self, *args, check=True):
        return subprocess.run([sys.executable, str(CLI), *map(str, args)], cwd=self.work,
                              env=dict(os.environ, HUB_DIR=str(self.hub_dir)),
                              capture_output=True, text=True, check=check)

    def test_bundle_and_legacy_pages_share_snapshot_and_listing(self):
        viz = self.hub_dir / "atlas" / "viz"
        (viz / "2026-11-30_original.html").write_text("<title>Original</title>")
        bundle = self.work / "publication"
        (bundle / "routes").mkdir(parents=True)
        (bundle / "index.html").write_text("<title>Atlas &amp; routes</title>")
        (bundle / "routes" / "index.HTM").write_text("<title>Detail</title>")
        (bundle / "routes" / "colors.css").write_text("body { color: navy }")
        (bundle / ".private.html").write_text("<title>Hidden</title>")
        imported = json.loads(self.run_hub("import-html", "atlas", bundle).stdout)
        target = self.hub_dir / "atlas" / imported["file"]
        self.assertEqual((target / "routes" / "colors.css").read_bytes(),
                         (bundle / "routes" / "colors.css").read_bytes())
        self.assertFalse((target / ".private.html").exists())
        pages = json.loads(self.run_hub("html", "--json").stdout)
        self.assertEqual({page["title"] for page in pages}, {"Original", "Atlas & routes", "Detail"})
        snapshot = json.loads(self.run_hub("snapshot").stdout)["projects"][0]
        ids = {page["id"] for page in snapshot["items"] if page["kind"] == "viz"}
        self.assertEqual(ids, {"V:" + page["file"][4:] for page in pages})
        self.assertIn("V:2026-11-30_original.html", ids)
        self.assertEqual(snapshot["counts"]["viz"], len(ids))
        (bundle / "index.html").write_text("second version")
        self.assertNotEqual(self.run_hub("import-html", "atlas", bundle, check=False).returncode, 0)
        self.assertIn("Atlas", (target / "index.html").read_text())

    def test_unknown_annotation_generates_no_events(self):
        for command in ("promote", "archive"):
            result = self.run_hub(command, "atlas", "A-missing", check=False)
            self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.hub_dir / "atlas" / "annotations.jsonl").exists())


if __name__ == "__main__":
    unittest.main()

"""Integração da biblioteca com a CLI, o vínculo local e o snapshot consumido pelo app."""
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
        self.run_hub("adotar", "atlas")

    def run_hub(self, *args, check=True):
        return subprocess.run([sys.executable, str(CLI), *map(str, args)], cwd=self.work,
                              env=dict(os.environ, HUB_DIR=str(self.hub_dir)),
                              capture_output=True, text=True, check=check)

    def test_bundle_and_legacy_pages_share_snapshot_and_listing(self):
        viz = self.hub_dir / "atlas" / "viz"
        (viz / "2026-11-30_original.html").write_text("<title>Original</title>")
        bundle = self.work / "publicacao"
        (bundle / "rotas").mkdir(parents=True)
        (bundle / "index.html").write_text("<title>Atlas &amp; rotas</title>")
        (bundle / "rotas" / "index.HTM").write_text("<title>Detalhe</title>")
        (bundle / "rotas" / "cores.css").write_text("body { color: navy }")
        (bundle / ".privado.html").write_text("<title>Oculto</title>")
        imported = json.loads(self.run_hub("importar-html", "atlas", bundle).stdout)
        target = self.hub_dir / "atlas" / imported["arquivo"]
        self.assertEqual((target / "rotas" / "cores.css").read_bytes(),
                         (bundle / "rotas" / "cores.css").read_bytes())
        self.assertFalse((target / ".privado.html").exists())
        pages = json.loads(self.run_hub("html", "--json").stdout)
        self.assertEqual({page["titulo"] for page in pages}, {"Original", "Atlas & rotas", "Detalhe"})
        snapshot = json.loads(self.run_hub("snapshot").stdout)["projetos"][0]
        ids = {page["id"] for page in snapshot["itens"] if page["tipo"] == "viz"}
        self.assertEqual(ids, {"V:" + page["arquivo"][4:] for page in pages})
        self.assertIn("V:2026-11-30_original.html", ids)
        self.assertEqual(snapshot["contagens"]["viz"], len(ids))
        (bundle / "index.html").write_text("segunda versão")
        self.assertNotEqual(self.run_hub("importar-html", "atlas", bundle, check=False).returncode, 0)
        self.assertIn("Atlas", (target / "index.html").read_text())

    def test_unknown_annotation_generates_no_events(self):
        for command in ("promover", "arquivar"):
            result = self.run_hub(command, "atlas", "A-ausente", check=False)
            self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.hub_dir / "atlas" / "anotacoes.jsonl").exists())


if __name__ == "__main__":
    unittest.main()

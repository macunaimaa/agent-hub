import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1] / "hub" / "hub.py"


class OverviewTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.cli("new", "atlas")
        self.cli("new", "harbor")

    def cli(self, *args):
        return subprocess.check_output([sys.executable, str(CLI), *args], cwd=self.root,
                                       env=dict(os.environ, HUB_DIR=str(self.root)), text=True)

    def test_cross_project_sources_and_resolution(self):
        atlas = self.root / "atlas"
        state = atlas / "NOW.md"
        state.write_text("next step: publish\nblocked by: N-001\n")
        (atlas / "needs.md").write_text("- [x] N-001 · 2026-11-30 · Test access\n")
        (atlas / "questions.md").write_text("- [ ] Q-001 · 2026-11-30 · Turn the cache on?\n  - assumption: keep it off\n")
        rows = json.loads(self.cli("overview", "--json"))
        self.assertEqual([r["project"] for r in rows], ["atlas", "harbor"])
        signals = rows[0]["overview"]["signals"]
        self.assertEqual([s["kind"] for s in signals], ["review", "pending"])
        self.assertEqual(signals[0]["sources"], ["NOW.md", "N-001"])
        self.assertIn("keep it off", signals[1]["reason"])
        projects = json.loads(self.cli("snapshot"))["projects"]
        self.assertEqual(next(p["overview"] for p in projects if p["name"] == "atlas"), rows[0]["overview"])
        state.write_text("next step: publish\nblocked by: nothing\n")
        self.assertEqual(len(json.loads(self.cli("overview", "atlas", "--json"))[0]["overview"]["signals"]), 1)
        self.assertIn("Pending · Turn the cache on?", self.cli("panorama"))

    def test_decision_conflict_and_open_dependency(self):
        project = self.root / "atlas"
        (project / "decisions.md").write_text("## D-001 · 2026-11-20 · Old\n- status: accepted\n"
                                             "## D-002 · 2026-11-21 · New\n- status: accepted\n- supersedes: D-001\n")
        (project / "needs.md").write_text("- [ ] N-001 · 2026-11-20 · Access — blocks: staging\n")
        brief = json.loads(self.cli("overview", "atlas", "--json"))[0]["overview"]
        self.assertEqual(brief["decision"], "D-002")
        self.assertEqual(brief["signals"][0]["sources"], ["D-002", "D-001"])
        self.assertIn("staging", brief["signals"][1]["reason"])
        self.assertEqual(brief["signals"][2]["kind"], "context")

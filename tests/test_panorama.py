import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1] / "hub" / "hub.py"


class PanoramaTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.cli("new", "atlas")
        self.cli("new", "oficina")

    def cli(self, *args):
        return subprocess.check_output([sys.executable, str(CLI), *args], cwd=self.root,
                                       env=dict(os.environ, HUB_DIR=str(self.root)), text=True)

    def test_cross_project_sources_and_resolution(self):
        atlas = self.root / "atlas"
        state = atlas / "AGORA.md"
        state.write_text("próximo passo: publicar\nbloqueado por: N-001\n")
        (atlas / "necessidades.md").write_text("- [x] N-001 · 2026-11-30 · Acesso de teste\n")
        (atlas / "duvidas.md").write_text("- [ ] Q-001 · 2026-11-30 · Ativar cache?\n  - suposição adotada: manter desligado\n")
        rows = json.loads(self.cli("panorama", "--json"))
        self.assertEqual([r["projeto"] for r in rows], ["atlas", "oficina"])
        signals = rows[0]["panorama"]["sinais"]
        self.assertEqual([s["tipo"] for s in signals], ["revisar", "pendencia"])
        self.assertEqual(signals[0]["fontes"], ["AGORA.md", "N-001"])
        self.assertIn("manter desligado", signals[1]["motivo"])
        projects = json.loads(self.cli("snapshot"))["projetos"]
        self.assertEqual(next(p["panorama"] for p in projects if p["nome"] == "atlas"), rows[0]["panorama"])
        state.write_text("próximo passo: publicar\nbloqueado por: nada\n")
        self.assertEqual(len(json.loads(self.cli("panorama", "atlas", "--json"))[0]["panorama"]["sinais"]), 1)

    def test_decision_conflict_and_open_dependency(self):
        project = self.root / "atlas"
        (project / "decisoes.md").write_text("## D-001 · 2026-11-20 · Antiga\n- status: aceita\n"
                                            "## D-002 · 2026-11-21 · Nova\n- status: aceita\n- substitui: D-001\n")
        (project / "necessidades.md").write_text("- [ ] N-001 · 2026-11-20 · Acesso — bloqueia: homologação\n")
        brief = json.loads(self.cli("panorama", "atlas", "--json"))[0]["panorama"]
        self.assertEqual(brief["decisao"], "D-002")
        self.assertEqual(brief["sinais"][0]["fontes"], ["D-002", "D-001"])
        self.assertIn("homologação", brief["sinais"][1]["motivo"])
        self.assertEqual(brief["sinais"][2]["tipo"], "contexto")

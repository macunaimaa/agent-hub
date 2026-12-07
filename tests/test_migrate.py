"""`hub migrate` on a hub written by the v0.1 (Portuguese) hub.py."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "hub" / "hub.py"
V01 = "085eb48"  # last commit whose hub.py wrote the Portuguese v0.1 format


def tree(folder: Path) -> dict:
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in sorted(folder.rglob("*")) if p.is_file()}


class MigrateTest(unittest.TestCase):
    def setUp(self):
        sandbox = tempfile.TemporaryDirectory()
        self.addCleanup(sandbox.cleanup)
        self.work = Path(sandbox.name)
        self.hub = self.work / "hub"
        self.old = self.work / "v01"
        self.old.mkdir()
        archive = subprocess.run(["git", "-C", str(ROOT), "archive", V01, "hub/hub.py", "hub/_template",
                                  "hub/explicacao-modelo.html"], capture_output=True)
        if archive.returncode != 0:
            self.skipTest(f"v0.1 source not available in git history ({V01})")
        subprocess.run(["tar", "-x", "-C", str(self.old)], input=archive.stdout, check=True)
        self.env = dict(os.environ, HUB_DIR=str(self.hub), HUB_OWNER="")
        self.env.pop("HUB_OWNER")
        self.repo = self.work / "repo"
        self.repo.mkdir()
        self.build_v01_hub()

    def run_cli(self, cli, *args, stdin=None, check=True):
        return subprocess.run([sys.executable, str(cli), *map(str, args)], cwd=self.repo, env=self.env,
                              input=stdin, capture_output=True, text=True, check=check).stdout

    def v01(self, *args, stdin=None):
        return self.run_cli(self.old / "hub" / "hub.py", *args, stdin=stdin)

    def hub_cli(self, *args, stdin=None):
        return self.run_cli(CLI, *args, stdin=stdin)

    def test_help_flag_never_runs_the_command(self):
        before = tree(self.hub)
        for command in ("migrate", "install"):
            self.assertIn("hub", self.hub_cli(command, "--help"))
            self.assertIn("hub", self.hub_cli(command, "-h"))
        self.assertEqual(tree(self.hub), before)
        self.assertFalse(list(self.work.glob("hub.backup-*")))

    def build_v01_hub(self):
        v01 = self.v01
        v01("adotar", "atlas")
        v01("config", "dono", "Ana")
        v01("registrar", "atlas", "D", "--titulo", "Trocar o banco", "--decisao", "sqlite", "--impacto", "alto",
            "--em-resumo", "abre rápido", "--agente", "claude", "--prazo", "2020-01-01",
            "--se-nao-responder", "sigo")
        v01("registrar", "atlas", "D", "--titulo", "Cliente X", "--decisao", "y", "--sensivel")
        v01("status", "atlas/D-002", "aceita")
        v01("registrar", "atlas", "D", "--titulo", "Nova", "--decisao", "z", "--porque", "pedido", "--substitui", "D-002")
        v01("status", "atlas/D-002", "substituída por D-003")
        v01("registrar", "atlas", "N", "--titulo", "Acesso S3", "--dono", "Ana", "--bloqueia", "deploy")
        v01("registrar", "atlas", "N", "--titulo", "GPU", "--dono", "Bia")
        v01("registrar", "atlas", "Q", "--titulo", "Cache?", "--suposicao-adotada", "desligado",
            "--impacto-se-errado", "1h")
        v01("registrar", "atlas", "R", "--titulo", "WER", "--valor", "7%", "--fonte", "eval.py")
        inbox = self.hub / "_entrada"
        inbox.mkdir()
        (inbox / "bot.json").write_text(json.dumps({"projeto": "atlas", "titulo": "Da nuvem", "decisao": "x"}))
        v01("entrada")
        project = self.hub / "atlas"
        needs = project / "necessidades.md"
        needs.write_text(needs.read_text().replace("- [ ] N-002 · ", "- [x] N-002 · ").replace(
            "GPU — dono: Bia", "GPU — dono: Bia — resolvida 2026-12-01"))
        with (project / "decisoes.md").open("a") as fh:
            fh.write("- nota: campo que o hub não conhece\nlinha livre do usuário\n")
        hook = v01("hook", "start", "claude", stdin=json.dumps({"session_id": "abc-123", "cwd": str(self.repo)}))
        self.assertIn("[hub]", hook)
        state = json.loads(next((self.hub / ".estado").iterdir()).read_text())
        (project / state["file"]).write_text("# 2026-12-01 · atlas\n- agente: claude\n- conversa: abc-123\n"
                                             "- tarefa: banco\n- projeto: atlas\n- pedido: trocar o banco\n\n"
                                             "### 10:00\n- feito: troquei\n- arquivos: db.py — novo\n"
                                             "- registros: D-001\n- testes: ok\n- falta verificar: carga\n")
        ask = json.loads(v01("anotar", "atlas", "--tipo", "perguntar_agente", "--texto", "por quê?",
                             "--alvo-sessao", state["file"]))
        v01("responder", "atlas", ask["id"], "--autor", "claude", "--texto", "porque sim")
        later = json.loads(v01("anotar", "atlas", "--tipo", "duvida_depois", "--texto", "rever",
                               "--alvo-viz", "viz/x.html", "--exato", "trecho"))
        v01("promover", "atlas", later["id"])
        with (project / "anotacoes.jsonl").open("a") as fh:
            fh.write("linha que não é JSON\n")
        v01("ativar", "atlas")
        self.assertTrue((project / "AGORA.md").exists())

    def meaning(self) -> dict:
        """What the app sees, without file names and raw text, which the migration is allowed to change."""
        snap = json.loads(self.hub_cli("snapshot"))
        project = snap["projects"][0]
        items = [{k: v for k, v in i.items() if k not in ("file", "text", "path", "mtime", "status", "fields")}
                 | {"fields": {k: v for k, v in i["fields"].items() if k not in ("status", "origin")}}
                 for i in project["items"]]
        threads = [{k: v for k, v in t.items() if k != "target"} | {"target_type": t["target"]["type"]}
                   for t in project["annotations"]]
        return {"owner": snap["owner"], "active": snap["active"], "items": items, "threads": threads,
                "now": project["now"], "counts": project["counts"], "queue": project["agent_queue"],
                "needs_you": [r["gid"] for r in snap["needs_you"]], "unlogged": project["unlogged_sessions"]}

    def test_round_trip_keeps_meaning_and_writes_english_only(self):
        before, files_before = self.meaning(), tree(self.hub)
        self.assertEqual(before["owner"], "Ana")
        out = self.hub_cli("migrate")
        backup = Path(out.splitlines()[0].removeprefix("Backup: "))
        self.assertEqual(backup.parent, self.work)
        self.assertRegex(backup.name, r"^hub\.backup-\d{8}-\d{6}$")
        self.assertEqual(tree(backup), files_before)

        after = self.meaning()
        self.assertEqual(after["owner"], before["owner"])
        self.assertEqual(after["threads"], before["threads"])
        self.assertEqual(after["counts"], before["counts"])
        self.assertEqual(after["queue"], before["queue"])
        self.assertEqual(after["needs_you"], before["needs_you"])
        self.assertEqual(after["active"], "atlas")
        # field values may change language (alto → high, sim → yes); keys, states and everything else may not
        strip = lambda items: [{**{k: v for k, v in i.items() if k not in ("fields", "explain", "turns")},
                                "turns": len(i.get("turns", [])), "keys": sorted(i["fields"]), "explain": sorted(i.get("explain", {}))} for i in items]
        self.assertEqual(strip(after["items"]), strip(before["items"]))

        project = self.hub / "atlas"
        names = {p.relative_to(self.hub).as_posix() for p in self.hub.rglob("*")}
        for legacy in ("atlas/AGORA.md", "atlas/decisoes.md", "atlas/necessidades.md", "atlas/dados.md",
                       "atlas/duvidas.md", "atlas/sessoes", "atlas/anotacoes.jsonl", "atlas/.raizes", "_entrada",
                       ".ativo", ".eventos.jsonl", ".estado"):
            self.assertNotIn(legacy, names)
        for current in ("atlas/NOW.md", "atlas/decisions.md", "atlas/needs.md", "atlas/results.md",
                        "atlas/questions.md", "atlas/annotations.jsonl", "atlas/.roots", "_inbox/processed/bot.json",
                        ".active", ".events.jsonl"):
            self.assertIn(current, names)

        decisions = (project / "decisions.md").read_text()
        for text in ("- project: atlas\n- status: proposed\n- impact: high\n- agent: claude\n- summary: abre rápido\n",
                     "- why: why not recorded\n", "- status: superseded by D-003\n", "- sensitive: yes\n",
                     "- supersedes: D-002\n", "- origin: inbox/bot.json#",
                     "- nota: campo que o hub não conhece\nlinha livre do usuário\n", "# Decisions — atlas\n"):
            self.assertIn(text, decisions)
        for word in ("projeto:", "decisão:", "porquê", "proposta", "aceita", "sensível", "em resumo", "origem"):
            self.assertNotIn(word, decisions)
        needs = (project / "needs.md").read_text()
        self.assertIn("Acesso S3 — owner: Ana — blocks: deploy\n", needs)
        self.assertIn("GPU — owner: Bia — resolved 2026-12-01\n", needs)
        self.assertIn("  - assumption: desligado\n  - if wrong: 1h\n", (project / "questions.md").read_text())
        self.assertIn("- value: 7%\n- source: eval.py\n", (project / "results.md").read_text())
        now = (project / "NOW.md").read_text()
        self.assertTrue(now.startswith("# NOW — atlas\nupdated: "))
        self.assertIn("goal: (fill in)\nleft off: project created\nnext step: (fill in)\nblocked by: nothing\n", now)
        session = next((project / "sessions").glob("*.md")).read_text()
        self.assertIn("- agent: claude\n- conversation: abc-123\n- task: banco\n- project: atlas\n- request: trocar", session)
        self.assertIn("- done: troquei\n- files: db.py — novo\n- records: D-001\n- tests: ok\n- to verify: carga\n", session)
        page = next((project / "viz").glob("*.html")).read_text()
        self.assertIn("<!-- hub:explanation draft — delete this line once every section is filled in -->", page)
        self.assertIn("Trocar o banco", page)
        annotations = (project / "annotations.jsonl").read_text().splitlines()
        self.assertEqual(annotations[-1], "linha que não é JSON")
        first = json.loads(annotations[0])
        self.assertEqual((first["author"], first["type"], first["target"]["type"], first["text"]),
                         ("owner", "ask_agent", "session", "por quê?"))
        self.assertTrue(first["target"]["file"].startswith("sessions/"))
        self.assertEqual(json.loads((self.hub / ".config.json").read_text()), {"owner": "Ana"})
        state = json.loads(next((self.hub / ".state").iterdir()).read_text())
        self.assertTrue(state["file"].startswith("sessions/"))
        events = [json.loads(l) for l in (self.hub / ".events.jsonl").read_text().splitlines()]
        self.assertIn({"ev": "status", "gid": "atlas/D-002", "state": "aceita", "previous": "proposta"},
                      [{k: v for k, v in e.items() if k != "t"} for e in events])
        self.assertEqual(json.loads(self.hub_cli("snapshot"))["projects"][0]["unlogged_sessions"], [])

    def test_second_run_is_a_no_op(self):
        self.hub_cli("migrate")
        files = tree(self.hub)
        backups = sorted(self.work.glob("hub.backup-*"))
        self.assertIn("Nothing to migrate", self.hub_cli("migrate"))
        self.assertIn("Nothing to migrate", self.hub_cli("migrate", "--dry-run"))
        self.assertEqual(tree(self.hub), files)
        self.assertEqual(sorted(self.work.glob("hub.backup-*")), backups)

    def test_dry_run_lists_changes_and_writes_nothing(self):
        files = tree(self.hub)
        out = self.hub_cli("migrate", "--dry-run")
        self.assertIn("rename atlas/AGORA.md → atlas/NOW.md", out)
        self.assertIn("rename atlas/decisoes.md → atlas/decisions.md", out)
        self.assertIn("rewrite .config.json keys", out)
        self.assertIn("rewrite draft marker in atlas/viz/", out)
        self.assertEqual(tree(self.hub), files)
        self.assertEqual(list(self.work.glob("hub.backup-*")), [])

    def test_partially_migrated_hub_converges(self):
        project = self.hub / "atlas"
        (project / "decisoes.md").rename(project / "decisions.md")  # renamed, not rewritten
        # the v0.2 CLI appends new lines to the English files while the v0.1 ones still exist
        ask = json.loads(self.hub_cli("annotate", "atlas", "--type", "comment", "--text", "novo"))
        self.hub_cli("hook", "start", "codex", stdin=json.dumps({"session_id": "zzz-999", "cwd": str(self.repo)}))
        new_state = json.loads((self.hub / ".state" / "zzz-999").read_text())
        (project / new_state["file"]).parent.mkdir(exist_ok=True)
        (project / new_state["file"]).write_text("# log\n- agente: codex\n")
        before = self.meaning()
        self.hub_cli("migrate")
        after = self.meaning()
        self.assertEqual(after["threads"], before["threads"])
        self.assertEqual(after["counts"], before["counts"])
        lines = (project / "annotations.jsonl").read_text().splitlines()
        self.assertEqual(len(lines), len(set(lines)))
        self.assertEqual(json.loads(lines[-1])["id"], ask["id"])
        self.assertEqual(sorted(p.name for p in (project / "sessions").glob("*.md")).__len__(), 2)
        self.assertIn("- agent: codex", (project / new_state["file"]).read_text())
        self.assertIn("- status: superseded by D-003", (project / "decisions.md").read_text())
        self.assertIn("Nothing to migrate", self.hub_cli("migrate"))

    def test_install_hint_and_own_files(self):
        home = self.work / "home"
        home.mkdir()
        for name in ("PROTOCOLO.md", "LEIA-ME.md", "explicacao-modelo.html", "arquitetura.html"):
            (self.hub / name).write_text("v0.1")
        env = dict(self.env, HOME=str(home), USERPROFILE=str(home), PATH=os.pathsep.join(["/usr/bin", "/bin"]))
        out = subprocess.run([sys.executable, str(CLI), "install"], cwd=self.repo, env=env, capture_output=True,
                             text=True, check=True).stdout
        self.assertIn("hub migrate --dry-run", out)
        for old, new in (("PROTOCOLO.md", "PROTOCOL.md"), ("LEIA-ME.md", "README.md"),
                         ("explicacao-modelo.html", "explanation-template.html"),
                         ("arquitetura.html", "architecture.html")):
            self.assertFalse((self.hub / old).exists())
            self.assertTrue((self.hub / new).exists())
        self.assertTrue((self.hub / "_template" / "NOW.md").exists())
        settings = json.loads((home / ".claude" / "settings.json").read_text())
        command = settings["hooks"]["SessionStart"][0]["hooks"][0]["command"]
        self.assertEqual(command, f'"{Path(sys.executable).as_posix()}" "{(self.hub / "hub.py").as_posix()}" hook start claude')
        self.assertIn("## Traceability hub", (home / ".claude" / "CLAUDE.md").read_text())
        self.assertTrue((self.hub / "atlas" / "AGORA.md").exists())  # install never migrates projects


if __name__ == "__main__":
    unittest.main()

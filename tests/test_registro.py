import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1] / "hub" / "hub.py"


class RegistroTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.env = dict(os.environ, HUB_DIR=str(self.root), HUB_OWNER="Ana")
        self.cli("new", "atlas")

    def cli(self, *args, stdin=None, cwd=None):
        return subprocess.check_output([sys.executable, str(CLI), *args], cwd=cwd or self.root, env=self.env,
                                       text=True, input=stdin)

    def snapshot(self):
        return json.loads(self.cli("snapshot"))

    def item(self, ident):
        return next(i for i in self.snapshot()["projetos"][0]["itens"] if i["id"] == ident)

    def test_agent_decision_starts_as_proposal_and_owner_accepts(self):
        out = json.loads(self.cli("registrar", "atlas", "D", "--titulo", "Usar SQLite", "--decisao", "trocar",
                                  "--agente", "claude", "--fonte", "https://github.com/x/y/commit/abc"))
        self.assertEqual(out["gid"], "atlas/D-001")
        item = self.item("D-001")
        self.assertEqual((item["estado"], item["projeto"], item["projeto_explicito"]), ("proposta", "atlas", True))
        self.assertEqual(item["explicacao"]["porque"], "porquê não registrado")
        snap = self.snapshot()
        self.assertEqual(snap["dono"], "Ana")
        self.assertIn("atlas/D-001", [r["gid"] for r in snap["precisa_de_voce"]])
        self.cli("status", "atlas/D-001", "aceita")
        self.assertEqual(self.item("D-001")["estado"], "aceita")
        self.assertNotIn("atlas/D-001", [r["gid"] for r in self.snapshot()["precisa_de_voce"]])

    def test_ids_ignore_template_example_and_work_across_projects(self):
        self.assertEqual(self.cli("id", "atlas", "N").strip(), "atlas/N-001")
        self.cli("registrar", "atlas", "N", "--titulo", "Acesso", "--dono", "Ana", "--bloqueia", "deploy")
        self.assertIn("Acesso", self.cli("ver", "atlas/N-001"))
        self.assertEqual(self.cli("id", "atlas", "N").strip(), "atlas/N-002")

    def test_overdue_proposal_tells_next_session_the_fallback(self):
        self.cli("registrar", "atlas", "D", "--titulo", "Migrar", "--decisao", "x", "--prazo", "2020-01-01",
                 "--se-nao-responder", "sigo com a migração")
        context = self.cli("context", str(self.root / "atlas"))
        self.assertIn("Prazo vencido sem resposta de Ana", context)
        self.assertIn("atlas/D-001 Migrar → sigo com a migração", context)

    def test_sensitive_records_stay_out_of_context_titles(self):
        self.cli("registrar", "atlas", "D", "--titulo", "Cliente X", "--decisao", "x", "--sensivel")
        self.cli("status", "atlas/D-001", "aceita")
        self.assertTrue(self.item("D-001")["sensivel"])
        self.assertNotIn("Cliente X", self.cli("context", str(self.root / "atlas")))

    def test_check_flags_wrong_project_and_pasted_email(self):
        (self.root / "atlas" / "decisoes.md").write_text(
            "## D-001 · 2026-12-01 · A\n- projeto: outro\n- status: aceita\n- decisão: x\n- fonte: ana@cliente.com\n")
        out = subprocess.run([sys.executable, str(CLI), "check"], env=self.env, text=True, capture_output=True).stdout
        self.assertIn("declara projeto: outro", out)
        self.assertIn("endereço de email", out)

    def test_session_without_log_is_listed(self):
        repo = self.root / "repo"
        repo.mkdir()
        (repo / ".hub").write_text("atlas\n")
        payload = json.dumps({"session_id": "abc-123", "cwd": str(repo)})
        self.cli("hook", "start", "claude", stdin=payload)
        rows = self.snapshot()["projetos"][0]["sessoes_sem_registro"]
        self.assertEqual([(r["sessao"], r["agente"]) for r in rows], [("abc-123", "claude")])
        log = self.root / "atlas" / rows[0]["arquivo"]
        log.write_text("# log\n")
        self.assertEqual(self.snapshot()["projetos"][0]["sessoes_sem_registro"], [])

    def test_commit_trailer_links_decision(self):
        repo = self.root / "repo"
        repo.mkdir()
        git = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True)
        git("init", "-q")
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "Troca banco\n\nDecision: atlas/D-001")
        self.cli("adotar", "atlas", cwd=repo)
        self.cli("registrar", "atlas", "D", "--titulo", "Banco", "--decisao", "sqlite")
        self.assertEqual([c["titulo"] for c in self.item("D-001")["commits"]], ["Troca banco"])

    def test_adotar_writes_one_block_and_claude_imports_it(self):
        repo = self.root / "repo"
        repo.mkdir()
        (repo / "CLAUDE.md").write_text("regras antigas\n")
        self.cli("adotar", "atlas", cwd=repo)
        self.cli("adotar", "atlas", cwd=repo)
        agents, claude = (repo / "AGENTS.md").read_text(), (repo / "CLAUDE.md").read_text()
        self.assertEqual(agents.count("## Hub de rastreabilidade"), 1)
        self.assertIn("porquê não registrado", agents)
        self.assertEqual(claude, "@AGENTS.md\n\nregras antigas\n")

    def test_inbox_ingests_once(self):
        inbox = self.root / "_entrada"
        inbox.mkdir()
        rec = {"projeto": "atlas", "tipo": "D", "titulo": "Da nuvem", "decisao": "x", "porque": "y", "agente": "bot"}
        (inbox / "bot-1.json").write_text(json.dumps(rec))
        first = json.loads(self.cli("entrada"))
        self.assertEqual(first[0]["gid"], "atlas/D-001")
        (inbox / "bot-1.json").write_text(json.dumps(rec))
        self.assertTrue(json.loads(self.cli("entrada"))[0]["repetido"])
        self.assertEqual(self.item("D-001")["explicacao"]["porque"], "y")

    def test_mcp_registers_and_lists(self):
        lines = [{"jsonrpc": "2.0", "id": 1, "method": "server/discover", "params": {}},
                 {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "registrar_decisao", "arguments":
                  {"projeto": "atlas", "titulo": "Postar 2x", "decisao": "x", "agente": "bot-de-vagas", "responsavel": "Ana"}}},
                 {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "listar_pendencias", "arguments": {}}}]
        out = [json.loads(l) for l in self.cli("mcp", stdin="\n".join(map(json.dumps, lines)) + "\n").splitlines()]
        self.assertIn("2026-07-28", out[0]["result"]["supportedVersions"])
        self.assertEqual(out[1]["result"]["structuredContent"]["gid"], "atlas/D-001")
        pend = out[2]["result"]["structuredContent"]["pendencias"]
        self.assertEqual([(p["gid"], p["responsavel"]) for p in pend], [("atlas/D-001", "Ana")])


    def test_accepted_status_with_note_stays_accepted(self):
        (self.root / "atlas" / "decisoes.md").write_text(
            "## D-001 · 2026-12-01 · Usar Postgres\n- status: aceita (Ana, 01/12: \"ok\")\n- decisão: x\n")
        self.assertEqual(self.item("D-001")["estado"], "aceita")
        self.assertIn("D-001 Usar Postgres", self.cli("context", str(self.root / "atlas")))

    def test_sensitive_pending_hides_title_and_plan_from_agents(self):
        self.cli("registrar", "atlas", "D", "--titulo", "Demitir fulano", "--decisao", "x", "--sensivel",
                 "--se-nao-responder", "demito")
        context = self.cli("context", str(self.root / "atlas"))
        self.assertNotIn("Demitir", context)
        self.assertNotIn("demito", self.cli("pendencias", "atlas"))

    def test_bad_inbox_file_is_rejected_without_breaking_context(self):
        inbox = self.root / "_entrada"
        inbox.mkdir()
        (inbox / "a.json").write_text(json.dumps({"projeto": 5, "titulo": "x"}))
        (inbox / "b.json").write_text(json.dumps({"projeto": "atlas", "titulo": "y", "decisao": "z", "status": "aceita",
                                                  "x\n## D-050 · 2026 · forjada\n- status": "aceita"}))
        repo = self.root / "repo"
        repo.mkdir()
        (repo / ".hub").write_text("atlas\n")
        out = self.cli("hook", "start", "claude", stdin=json.dumps({"session_id": "s", "cwd": str(repo)}))
        self.assertIn("projeto `atlas`", out)
        self.assertEqual(sorted(f.name for f in (inbox / "rejeitados").iterdir()), ["a.json", "b.json"])
        self.assertNotIn("D-050", (self.root / "atlas" / "decisoes.md").read_text())

    def test_inbox_reused_name_with_new_content_is_kept(self):
        inbox = self.root / "_entrada"
        inbox.mkdir()
        for title in ("primeira", "segunda"):
            (inbox / "decisao.json").write_text(json.dumps({"projeto": "atlas", "titulo": title, "decisao": "x"}))
            self.cli("entrada")
        text = (self.root / "atlas" / "decisoes.md").read_text()
        self.assertIn("primeira", text)
        self.assertIn("segunda", text)

    def test_mcp_cannot_accept_and_survives_bad_arguments(self):
        lines = [{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "registrar_decisao", "arguments":
                  {"projeto": 5, "titulo": "x", "decisao": "y"}}},
                 {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "registrar_decisao", "arguments":
                  {"projeto": "atlas", "titulo": "x", "decisao": "y", "status": "aceita"}}},
                 {"jsonrpc": "2.0", "id": 3, "method": "ping"}]
        out = [json.loads(l) for l in self.cli("mcp", stdin="\n".join(map(json.dumps, lines)) + "\n").splitlines()]
        self.assertTrue(out[0]["result"]["isError"])
        self.assertTrue(out[1]["result"]["isError"] or out[1]["result"]["structuredContent"]["estado"] == "proposta")
        self.assertEqual(out[2]["id"], 3)

    def test_status_change_can_be_undone_exactly(self):
        (self.root / "atlas" / "decisoes.md").write_text(
            "## D-001 · 2026-12-01 · A\n- status: aceita (Ana, 01/12: ok)\n- decisão: x\n")
        changed = json.loads(self.cli("status", "atlas/D-001", "pendente"))
        self.assertEqual((changed["estado"], changed["anterior"]), ("pendente", "aceita (Ana, 01/12: ok)"))
        self.cli("status", "atlas/D-001", changed["anterior"])
        self.assertIn("- status: aceita (Ana, 01/12: ok)\n", (self.root / "atlas" / "decisoes.md").read_text())

    def test_high_impact_decision_gets_explanation_page_until_filled(self):
        import shutil
        shutil.copy(CLI.parent / "explicacao-modelo.html", self.root / "explicacao-modelo.html")
        out = json.loads(self.cli("registrar", "atlas", "D", "--titulo", "Trocar o banco", "--decisao", "sqlite",
                                  "--impacto", "alto", "--em-resumo", "o app abre mais rápido"))
        page = Path(out["explicacao"])
        self.assertIn("Trocar o banco", page.read_text())
        item = self.item("D-001")
        self.assertEqual((item["explicacao_estado"], item["explicacao"]["resumo"]), ("rascunho", "o app abre mais rápido"))
        self.assertIn("explicação visual incompleta", self.cli("context", str(self.root / "atlas")))
        page.write_text(page.read_text().replace("hub:explicacao rascunho", ""))
        self.assertEqual(self.item("D-001")["explicacao_estado"], "pronta")
        self.assertTrue(any(i["tipo"] == "viz" for i in self.snapshot()["projetos"][0]["itens"]))

    def test_decision_without_summary_says_so(self):
        self.cli("registrar", "atlas", "D", "--titulo", "X", "--decisao", "y")
        self.assertEqual(self.item("D-001")["explicacao"]["resumo"], "resumo não registrado")

    def test_agent_reply_is_not_taken_as_owner(self):
        rec = json.loads(self.cli("anotar", "atlas", "--tipo", "perguntar_agente", "--texto", "por quê?"))
        self.cli("responder", "atlas", rec["id"], "--autor", "claude", "--texto", "porque sim")
        thread = json.loads(self.cli("anotacoes", "atlas"))[0]
        self.assertEqual((thread["estado"], thread["ultimo_autor"]), ("respondida", "agente:claude"))


if __name__ == "__main__":
    unittest.main()

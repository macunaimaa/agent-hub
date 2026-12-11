import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1] / "hub" / "hub.py"


class RecordTest(unittest.TestCase):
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
        return next(i for i in self.snapshot()["projects"][0]["items"] if i["id"] == ident)

    def test_agent_decision_starts_as_proposal_and_owner_accepts(self):
        out = json.loads(self.cli("record", "atlas", "D", "--title", "Use SQLite", "--decision", "switch",
                                  "--agent", "claude", "--source", "https://github.com/x/y/commit/abc"))
        self.assertEqual(out["gid"], "atlas/D-001")
        item = self.item("D-001")
        self.assertEqual((item["state"], item["project"], item["project_explicit"]), ("proposed", "atlas", True))
        self.assertEqual(item["explain"]["why"], "why not recorded")
        snap = self.snapshot()
        self.assertEqual(snap["owner"], "Ana")
        self.assertNotIn("atlas/D-001", [r["gid"] for r in snap["needs_you"]])  # decisions are observed, not queued
        self.cli("status", "atlas/D-001", "accepted")
        self.assertEqual(self.item("D-001")["state"], "accepted")

    def test_ids_ignore_template_example_and_work_across_projects(self):
        self.assertEqual(self.cli("id", "atlas", "N").strip(), "atlas/N-001")
        self.cli("record", "atlas", "N", "--title", "Access", "--owner", "Ana", "--blocks", "deploy")
        self.assertIn("Access — owner: Ana — blocks: deploy", self.cli("show", "atlas/N-001"))
        self.assertEqual(self.cli("id", "atlas", "N").strip(), "atlas/N-002")

    def test_overdue_proposal_tells_next_session_the_fallback(self):
        self.cli("record", "atlas", "D", "--title", "Migrate", "--decision", "x", "--deadline", "2020-01-01",
                 "--fallback", "I go ahead with the migration")
        context = self.cli("context", str(self.root / "atlas"))
        self.assertIn("Deadline passed without an answer from Ana", context)
        self.assertIn("atlas/D-001 Migrate → I go ahead with the migration", context)

    def test_sensitive_records_stay_out_of_context_titles(self):
        self.cli("record", "atlas", "D", "--title", "Client X", "--decision", "x", "--sensitive")
        self.cli("status", "atlas/D-001", "accepted")
        self.assertTrue(self.item("D-001")["sensitive"])
        self.assertNotIn("Client X", self.cli("context", str(self.root / "atlas")))

    def test_check_flags_wrong_project_and_pasted_email(self):
        (self.root / "atlas" / "decisions.md").write_text(
            "## D-001 · 2026-12-01 · A\n- project: other\n- status: accepted\n- decision: x\n- source: ana@client.com\n")
        out = subprocess.run([sys.executable, str(CLI), "check"], env=self.env, text=True, capture_output=True).stdout
        self.assertIn("declares project: other", out)
        self.assertIn("quotes an email address", out)

    def test_session_without_log_is_listed(self):
        repo = self.root / "repo"
        repo.mkdir()
        (repo / ".hub").write_text("atlas\n")
        payload = json.dumps({"session_id": "abc-123", "cwd": str(repo)})
        self.cli("hook", "start", "claude", stdin=payload)
        rows = self.snapshot()["projects"][0]["unlogged_sessions"]
        self.assertEqual([(r["session"], r["agent"]) for r in rows], [("abc-123", "claude")])
        log = self.root / "atlas" / rows[0]["file"]
        log.write_text("# log\n")
        self.assertEqual(self.snapshot()["projects"][0]["unlogged_sessions"], [])

    def test_commit_trailer_links_decision(self):
        repo = self.root / "repo"
        repo.mkdir()
        git = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True)
        git("init", "-q")
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "Switch database\n\nDecision: atlas/D-001")
        self.cli("adopt", "atlas", cwd=repo)
        self.cli("record", "atlas", "D", "--title", "Database", "--decision", "sqlite")
        self.assertEqual([c["title"] for c in self.item("D-001")["commits"]], ["Switch database"])

    def test_adopt_writes_one_block_and_claude_imports_it(self):
        repo = self.root / "repo"
        repo.mkdir()
        (repo / "CLAUDE.md").write_text("old rules\n")
        (repo / "AGENTS.md").write_text("<!-- hub:projeto (gerenciado por `hub adotar`) -->\n## Hub de rastreabilidade\n<!-- hub:end -->\n")
        self.cli("adopt", "atlas", cwd=repo)
        self.cli("adotar", "atlas", cwd=repo)
        agents, claude = (repo / "AGENTS.md").read_text(), (repo / "CLAUDE.md").read_text()
        self.assertEqual(agents.count("## Traceability hub"), 1)
        self.assertNotIn("Hub de rastreabilidade", agents)
        self.assertIn("why not recorded", agents)
        self.assertEqual(claude, "@AGENTS.md\n\nold rules\n")

    def test_inbox_ingests_once(self):
        inbox = self.root / "_inbox"
        inbox.mkdir()
        rec = {"project": "atlas", "kind": "D", "title": "From the cloud", "decision": "x", "why": "y", "agent": "bot"}
        (inbox / "bot-1.json").write_text(json.dumps(rec))
        first = json.loads(self.cli("inbox"))
        self.assertEqual(first[0]["gid"], "atlas/D-001")
        (inbox / "bot-1.json").write_text(json.dumps(rec))
        self.assertTrue(json.loads(self.cli("inbox"))[0]["repeated"])
        self.assertEqual(self.item("D-001")["explain"]["why"], "y")
        self.assertEqual(sorted(f.name for f in (inbox / "processed").iterdir()), ["bot-1.1.json", "bot-1.json"])

    def test_legacy_inbox_folder_and_keys_still_work(self):
        inbox = self.root / "_entrada"
        inbox.mkdir()
        rec = {"projeto": "atlas", "tipo": "D", "titulo": "Da nuvem", "decisao": "x", "porque": "y"}
        (inbox / "bot-1.json").write_text(json.dumps(rec))
        self.assertEqual(json.loads(self.cli("entrada"))[0]["gid"], "atlas/D-001")
        text = (self.root / "atlas" / "decisions.md").read_text()
        self.assertIn("- decision: x\n", text)
        self.assertIn("- origin: inbox/bot-1.json#", text)

    def test_mcp_records_and_lists(self):
        lines = [{"jsonrpc": "2.0", "id": 1, "method": "server/discover", "params": {}},
                 {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "record_decision", "arguments":
                  {"project": "atlas", "title": "Post twice", "decision": "x", "agent": "jobs-bot", "accountable": "Ana"}}},
                 {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "list_pending", "arguments": {}}},
                 {"jsonrpc": "2.0", "id": 4, "method": "tools/list"}]
        out = [json.loads(l) for l in self.cli("mcp", stdin="\n".join(map(json.dumps, lines)) + "\n").splitlines()]
        self.assertIn("2026-07-28", out[0]["result"]["supportedVersions"])
        self.assertEqual(out[1]["result"]["structuredContent"]["gid"], "atlas/D-001")
        pend = out[2]["result"]["structuredContent"]["pending"]
        self.assertEqual([(p["gid"], p["accountable"], p["state"]) for p in pend], [("atlas/D-001", "Ana", "proposed")])
        self.assertEqual([t["name"] for t in out[3]["result"]["tools"]], ["record_decision", "record_result", "list_pending"])

    def test_mcp_accepts_v01_tool_name_and_arguments(self):
        lines = [{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "registrar_decisao", "arguments":
                  {"projeto": "atlas", "titulo": "Old client", "decisao": "x", "porque": "y"}}}]
        out = json.loads(self.cli("mcp", stdin=json.dumps(lines[0]) + "\n"))
        self.assertEqual(out["result"]["structuredContent"]["gid"], "atlas/D-001")
        self.assertEqual(self.item("D-001")["explain"]["why"], "y")

    def test_accepted_status_with_note_stays_accepted(self):
        (self.root / "atlas" / "decisions.md").write_text(
            "## D-001 · 2026-12-01 · Use Postgres\n- status: accepted (Ana, 01/12: \"ok\")\n- decision: x\n")
        self.assertEqual(self.item("D-001")["state"], "accepted")
        self.assertIn("D-001 Use Postgres", self.cli("context", str(self.root / "atlas")))

    def test_sensitive_pending_hides_title_and_plan_from_agents(self):
        self.cli("record", "atlas", "D", "--title", "Fire someone", "--decision", "x", "--sensitive",
                 "--fallback", "I fire them")
        context = self.cli("context", str(self.root / "atlas"))
        self.assertNotIn("Fire someone", context)
        self.assertNotIn("I fire them", self.cli("pending", "atlas"))

    def test_bad_inbox_file_is_rejected_without_breaking_context(self):
        inbox = self.root / "_inbox"
        inbox.mkdir()
        (inbox / "a.json").write_text(json.dumps({"project": 5, "title": "x"}))
        (inbox / "b.json").write_text(json.dumps({"project": "atlas", "title": "y", "decision": "z", "status": "accepted",
                                                  "x\n## D-050 · 2026 · forged\n- status": "accepted"}))
        repo = self.root / "repo"
        repo.mkdir()
        (repo / ".hub").write_text("atlas\n")
        out = self.cli("hook", "start", "claude", stdin=json.dumps({"session_id": "s", "cwd": str(repo)}))
        self.assertIn("project `atlas`", out)
        self.assertEqual(sorted(f.name for f in (inbox / "rejected").iterdir()), ["a.json", "b.json"])
        self.assertNotIn("D-050", (self.root / "atlas" / "decisions.md").read_text())

    def test_inbox_reused_name_with_new_content_is_kept(self):
        inbox = self.root / "_inbox"
        inbox.mkdir()
        for title in ("first", "second"):
            (inbox / "decision.json").write_text(json.dumps({"project": "atlas", "title": title, "decision": "x"}))
            self.cli("inbox")
        text = (self.root / "atlas" / "decisions.md").read_text()
        self.assertIn("first", text)
        self.assertIn("second", text)

    def test_mcp_cannot_accept_and_survives_bad_arguments(self):
        lines = [{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "record_decision", "arguments":
                  {"project": 5, "title": "x", "decision": "y"}}},
                 {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "record_decision", "arguments":
                  {"project": "atlas", "title": "x", "decision": "y", "status": "accepted"}}},
                 {"jsonrpc": "2.0", "id": 3, "method": "ping"}]
        out = [json.loads(l) for l in self.cli("mcp", stdin="\n".join(map(json.dumps, lines)) + "\n").splitlines()]
        self.assertTrue(out[0]["result"]["isError"])
        self.assertTrue(out[1]["result"]["isError"] or out[1]["result"]["structuredContent"]["state"] == "proposed")
        self.assertEqual(out[2]["id"], 3)

    def test_status_change_can_be_undone_exactly(self):
        (self.root / "atlas" / "decisions.md").write_text(
            "## D-001 · 2026-12-01 · A\n- status: accepted (Ana, 01/12: ok)\n- decision: x\n")
        changed = json.loads(self.cli("status", "atlas/D-001", "pending"))
        self.assertEqual((changed["state"], changed["previous"]), ("pending", "accepted (Ana, 01/12: ok)"))
        self.cli("status", "atlas/D-001", changed["previous"])
        self.assertIn("- status: accepted (Ana, 01/12: ok)\n", (self.root / "atlas" / "decisions.md").read_text())

    def test_status_accepts_portuguese_words_but_writes_english(self):
        self.cli("record", "atlas", "D", "--title", "A", "--decision", "x")
        self.assertEqual(json.loads(self.cli("status", "atlas/D-001", "aceita"))["state"], "accepted")
        self.cli("status", "atlas/D-001", "substituída por D-002")
        self.assertEqual(self.item("D-001")["status"], "superseded by D-002")
        self.assertEqual(self.item("D-001")["state"], "superseded")

    def test_high_impact_decision_gets_explanation_page_until_filled(self):
        out = json.loads(self.cli("record", "atlas", "D", "--title", "Switch the database", "--decision", "sqlite",
                                  "--impact", "high", "--summary", "the app opens faster"))
        page = Path(out["explanation"])
        self.assertIn("Switch the database", page.read_text())
        self.assertNotIn("{{", page.read_text())
        item = self.item("D-001")
        self.assertEqual((item["explanation_state"], item["explain"]["summary"]), ("draft", "the app opens faster"))
        self.assertIn("incomplete visual explanation", self.cli("context", str(self.root / "atlas")))
        page.write_text(page.read_text().replace("hub:explanation draft", ""))
        self.assertEqual(self.item("D-001")["explanation_state"], "ready")
        self.assertTrue(any(i["kind"] == "viz" for i in self.snapshot()["projects"][0]["items"]))

    def test_decision_without_summary_says_so(self):
        self.cli("record", "atlas", "D", "--title", "X", "--decision", "y")
        self.assertEqual(self.item("D-001")["explain"]["summary"], "summary not recorded")

    def test_agent_reply_is_not_taken_as_owner(self):
        rec = json.loads(self.cli("annotate", "atlas", "--type", "ask_agent", "--text", "why?"))
        self.cli("reply", "atlas", rec["id"], "--author", "claude", "--text", "because")
        thread = json.loads(self.cli("annotations", "atlas"))[0]
        self.assertEqual((thread["state"], thread["last_author"]), ("answered", "agent:claude"))

    def test_portuguese_commands_and_flags_still_work(self):
        out = json.loads(self.cli("registrar", "atlas", "Q", "--titulo", "Cache?", "--suposicao-adotada", "off",
                                  "--prazo", "2030-01-01"))
        self.assertEqual(out["gid"], "atlas/Q-001")
        text = (self.root / "atlas" / "questions.md").read_text()
        self.assertIn("  - assumption: off\n  - deadline: 2030-01-01\n", text)
        rec = json.loads(self.cli("anotar", "atlas", "--tipo", "perguntar_agente", "--texto", "?"))
        self.assertEqual(rec["type"], "ask_agent")
        self.assertEqual(json.loads(self.cli("ativar", "atlas")), {"active": "atlas"})

    def test_legacy_records_parse_without_migration(self):
        legacy = self.root / "harbor"
        (legacy / "sessoes").mkdir(parents=True)
        (legacy / "AGORA.md").write_text("# AGORA — harbor\natualizado: 2026-11-19 · codex\n"
                                         "próximo passo: publicar\nbloqueado por: N-001\n")
        (legacy / "decisoes.md").write_text("## D-001 · 2026-11-19 · Usar SQLite\n- projeto: harbor\n"
                                            "- status: aceita\n- impacto: alto\n- em resumo: abre rápido\n"
                                            "- porquê: porquê não registrado\n- sensível: sim\n")
        (legacy / "necessidades.md").write_text("- [ ] N-001 · 2026-11-19 · Acesso S3 — dono: Ana — bloqueia: deploy\n")
        (legacy / "duvidas.md").write_text("- [ ] Q-001 · 2026-11-19 · Cache?\n  - suposição adotada: não\n  → \n")
        (legacy / "dados.md").write_text("## R-001 · 2026-11-19 · WER\n- valor: 7%\n- fonte: eval.py\n")
        (legacy / "sessoes" / "2026-11-19_claude-1.md").write_text(
            "# 2026-11-19 · harbor\n- agente: claude\n- pedido: migrar\n\n### 10:00\n- feito: x\n")
        (legacy / "anotacoes.jsonl").write_text(json.dumps(
            {"id": "A-1", "t": "2026-11-19T10:00:00", "autor": "formiga", "tipo": "perguntar_agente",
             "alvo": {"tipo": "sessao", "arquivo": "sessoes/2026-11-19_claude-1.md"}, "texto": "e aí?"}) + "\n")
        project = next(p for p in self.snapshot()["projects"] if p["name"] == "harbor")
        items = {i["id"]: i for i in project["items"]}
        self.assertEqual(project["now"]["next step"], "publicar")
        self.assertEqual((items["D-001"]["state"], items["D-001"]["sensitive"], items["D-001"]["explanation_state"]),
                         ("accepted", True, "missing"))
        self.assertEqual(items["D-001"]["fields"]["summary"], "abre rápido")
        self.assertEqual((items["N-001"]["title"], items["N-001"]["owner"], items["N-001"]["fields"]["blocks"]),
                         ("Acesso S3", "Ana", "deploy"))
        self.assertEqual(items["Q-001"]["fields"]["assumption"], "não")
        self.assertEqual(items["R-001"]["state"], "accepted")
        self.assertEqual(items["S:2026-11-19_claude-1.md"]["fields"]["agent"], "claude")
        thread = project["annotations"][0]
        self.assertEqual((thread["author"], thread["type"], thread["state"], thread["target"]["type"]),
                         ("owner", "ask_agent", "queued", "session"))
        self.assertEqual(project["agent_queue"], ["A-1"])
        self.assertEqual(project["overview"]["signals"][0]["kind"], "review")
        self.assertIn("harbor/Q-001", [r["gid"] for r in self.snapshot()["needs_you"]])  # N-001 is from an earlier day
        # writing to an unmigrated project appends English to the file that exists
        self.cli("record", "harbor", "D", "--title", "Next", "--decision", "y")
        self.assertFalse((legacy / "decisions.md").exists())
        self.assertIn("## D-002", (legacy / "decisoes.md").read_text())
        self.assertIn("- project: harbor\n- status: proposed\n", (legacy / "decisoes.md").read_text())

    def test_concurrent_writers_never_share_an_id(self):
        procs = [subprocess.Popen([sys.executable, str(CLI), "record", "atlas", "D", "--title", f"T{n}", "--decision", "x"],
                                  env=self.env, stdout=subprocess.PIPE, text=True) for n in range(12)]
        gids = [json.loads(p.communicate()[0])["gid"] for p in procs]
        self.assertEqual(sorted(gids), [f"atlas/D-{n:03d}" for n in range(1, 13)])
        self.assertEqual(len(self.snapshot()["projects"][0]["items"]), 12)

    def test_file_lock_blocks_a_second_writer(self):
        import time
        target = self.root / "atlas" / "decisions.md"
        holder = ("import sys, time; sys.path.insert(0, sys.argv[1]); import hub; from pathlib import Path\n"
                  "with hub.file_lock(Path(sys.argv[2])):\n    print('locked', flush=True); time.sleep(0.8)\n")
        proc = subprocess.Popen([sys.executable, "-c", holder, str(CLI.parent), str(target)], env=self.env,
                                stdout=subprocess.PIPE, text=True)
        self.assertEqual(proc.stdout.readline().strip(), "locked")
        start = time.monotonic()
        self.cli("record", "atlas", "D", "--title", "Waits", "--decision", "x")
        self.assertGreater(time.monotonic() - start, 0.4)
        proc.communicate()

    def test_slug_transliterates_accents(self):
        self.cli("new", "Formato v0.2 em inglês com migração")
        self.assertTrue((self.root / "formato-v0-2-em-ingles-com-migracao" / "NOW.md").exists())

    def test_result_refers_to_the_decision_it_answers(self):
        self.cli("record", "atlas", "D", "--title", "Use SQLite", "--decision", "switch")
        self.cli("record", "atlas", "R", "--title", "Reads 3x faster", "--value", "120 ms -> 40 ms",
                 "--refers-to", "see atlas/D-001")
        self.assertEqual(self.item("R-001")["fields"]["refers to"], "atlas/D-001")
        bad = subprocess.run([sys.executable, str(CLI), "record", "atlas", "R", "--title", "x", "--refers-to", "soon"],
                             cwd=self.root, env=self.env, capture_output=True, text=True)
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn("D-004", bad.stderr)
        on_decision = subprocess.run([sys.executable, str(CLI), "record", "atlas", "D", "--title", "x",
                                      "--refers-to", "D-001"], cwd=self.root, env=self.env, capture_output=True, text=True)
        self.assertNotEqual(on_decision.returncode, 0)

    def test_a_decision_that_bundles_several_changes_is_flagged(self):
        one = json.loads(self.cli("record", "atlas", "D", "--title", "Cache routes for 15 minutes", "--decision", "cache key per route; 15 min TTL"))
        self.assertNotIn("warning", one)
        many = json.loads(self.cli("record", "atlas", "D", "--title", "Redo the app", "--decision", "remove approval; new layout; zoom keys; ask with questions"))
        self.assertIn("4 changes", many["warning"])
        self.assertIn("D-002 lists 4 changes", self.cli("check"))

    def test_a_title_that_opens_with_filler_or_runs_long_is_flagged(self):
        filler = json.loads(self.cli("record", "atlas", "D", "--title", "Decided to keep the Today view", "--decision", "keep it"))
        self.assertIn("opens with", filler["warning"])
        long = json.loads(self.cli("record", "atlas", "R", "--title", "Today " + "x" * 90, "--value", "v"))
        self.assertIn("characters", long["warning"])
        fine = json.loads(self.cli("record", "atlas", "R", "--title", "Today showed each result under its decision", "--value", "v"))
        self.assertNotIn("warning", fine)
        self.assertIn("D-001: the title opens with", self.cli("check"))

    def test_needs_last_one_day(self):
        self.cli("record", "atlas", "N", "--title", "Access today", "--owner", "Ana")
        needs = self.root / "atlas" / "needs.md"
        needs.write_text(needs.read_text() + "- [ ] N-002 · 2020-01-01 · Access long ago — owner: Ana\n")
        waiting = [r["gid"] for r in self.snapshot()["needs_you"]]
        self.assertIn("atlas/N-001", waiting)
        self.assertNotIn("atlas/N-002", waiting)
        self.assertNotIn("Access long ago", self.cli("context", str(self.root / "atlas")))
        self.assertEqual(self.snapshot()["projects"][0]["counts"]["open_needs"], 1)

    def test_mcp_records_result_linked_to_decision(self):
        call = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "record_result", "arguments":
                {"project": "atlas", "title": "WER 7.8%", "value": "7.8% (n=1200)", "refers_to": "D-001"}}}
        out = json.loads(self.cli("mcp", stdin=json.dumps(call) + "\n"))
        self.assertEqual(out["result"]["structuredContent"]["gid"], "atlas/R-001")
        self.assertEqual(self.item("R-001")["fields"]["refers to"], "D-001")

    def test_owner_answers_a_question_from_the_app(self):
        self.cli("record", "atlas", "Q", "--title", "Cache?", "--assumption", "no")
        self.cli("record", "atlas", "Q", "--title", "Second?")
        self.cli("answer", "atlas/Q-001", "yes,", "keep 15 minutes")
        item = self.item("Q-001")
        self.assertEqual((item["answer"], item["state"]), ("yes, keep 15 minutes", "answered"))
        self.assertEqual(self.item("Q-002")["answer"], "")
        self.cli("answer", "atlas/Q-001", "no cache after all")
        self.assertEqual(self.item("Q-001")["answer"], "no cache after all")
        self.assertIn("Cache? → no cache after all", self.cli("context", str(self.root / "atlas")))

    def test_snapshot_v3_shape(self):
        snap = self.snapshot()
        self.assertEqual(snap["version"], 3)
        self.assertEqual(set(snap), {"version", "generated", "hub", "owner", "active", "projects", "needs_you",
                                     "health", "stats"})
        self.assertEqual(set(snap["projects"][0]), {"name", "path", "now", "now_text", "activity", "items",
                                                    "annotations", "agent_queue", "overview", "unlogged_sessions",
                                                    "counts"})
        self.assertEqual(snap["projects"][0]["now"]["blocked by"], "nothing")


if __name__ == "__main__":
    unittest.main()


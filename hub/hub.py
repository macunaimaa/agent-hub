#!/usr/bin/env python3
"""hub — traceability for projects worked on by coding agents (stdlib only, Python 3.9+).

For agents
  hub info                   onboarding instructions for the agent (run it and follow them)
  hub adopt <project>        links this folder; one block in AGENTS.md, CLAUDE.md imports it with @AGENTS.md
  hub record <project> D|N|R|Q --title T [--summary --decision --why --alternatives --assumptions --source
             --deadline --fallback --accountable --agent --expires --impact --sensitive …]
                             writes with the next free ID and an explicit `project:`; decisions start as proposed
  hub answer <project/Q-001> <text>   the owner's answer to a question (the agent applies it and marks [x])
  hub pending [project]      what waits for an answer, with deadline and fallback plan (JSON)
  hub mcp                    MCP server (stdio): record_decision, list_pending
  hub inbox                  imports JSON records from the drop folder (cloud agents)

Records
  hub status <proj/D-004> accepted|proposed|pending|unverified|"superseded by D-0xx"
  hub show <proj/D-004>      prints the record
  hub config [key value]     e.g. hub config owner Ana · hub config inbox ~/Dropbox/hub-inbox

Daily use
  hub overview [project] [--json]   signals across projects; name one to see every signal and its sources
  hub open                   regenerates and opens the dashboard
  hub me                     what needs you (questions + needs), in the terminal
  hub link <project>         links the current folder to a project (creates .hub; creates the project if missing)

Projects
  hub new <project>          creates ~/hub/<project>/ from the template
  hub ls                     lists projects + next step
  hub id <project> D|N|R|Q   next free ID, already global (e.g. my-project/D-007)
  hub context [folder]       prints the context the hook injects (useful in Cowork / for testing)

Validation
  hub check                  looks for malformed records and gaps
  hub stats [days]           adherence: conversations with work vs. logged conversations (default 14 days)
  hub index                  regenerates ~/hub/index.html

Install and upgrade
  hub install [--dry-run]    installs into ~/hub; protocol + hooks for Claude Code and Codex
  hub migrate [--dry-run]    converts a v0.1 (Portuguese) hub to v0.2 names; full backup first

App (Agent Hub), JSON output
  hub html [project] [--json]   lists HTML pages; uses the linked folder or the active project
  hub import-html <project> <file-or-folder>   copies a page, or a folder of pages and assets, into viz/
  hub snapshot               full hub state (projects, items, annotations, queue, health, stats)
  hub activate <project>     active project (used by the hook when the folder has no .hub); --none clears it
  hub annotate <project> --type comment|later|ask_agent|understood|unclear --text T
             [--target-item D-004 | --target-viz viz/x.html --exact X --prefix P --suffix S | --target-session sessions/x.md]
  hub reply <project> <A-id> --text T [--author agent:claude|owner]
  hub promote|archive <project> <A-id>
  hub annotations <project>  threads with derived state

Internal (called by the hooks)
  hub hook start <agent>     SessionStart: logs the event, injects context
  hub hook stop <agent>      Stop: asks for a log entry if code changed after the last one

Hub folder: $HUB_DIR or ~/hub
"""
from __future__ import annotations

import contextlib
import datetime as dt
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
from pathlib import Path

HUB = Path(os.environ.get("HUB_DIR", "~/hub")).expanduser()
SRC = Path(__file__).resolve().parent
CONFIG = HUB / ".config.json"
EVENTS = HUB / ".events.jsonl"
STATE = HUB / ".state"
ACTIVE = HUB / ".active"
ANNOTATIONS = "annotations.jsonl"
MARK = "<!-- hub:start"
MARK_END = "<!-- hub:end -->"
# Marker of the per-repo block. Kept byte for byte from v0.1 so `hub adopt` replaces blocks written back then.
REPO_MARK = "<!-- hub:projeto"
HOOK_RE = re.compile(r'hub\.py\\?"?\s+hook\s')
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache", "dist", "build"}

# ================================================================ domain: English names, Portuguese aliases
#
# v0.2 writes English only. Every Portuguese name from v0.1 lives in PT below and is read forever: parsers map
# each alias to its English name, and `hub migrate` rewrites the files with the same table.

KIND = {"D": "decision", "N": "need", "R": "result", "Q": "question"}
FILES = {"D": "decisions.md", "N": "needs.md", "R": "results.md", "Q": "questions.md"}
NOW_FILE = "NOW.md"
STATUSES = ("proposed", "accepted", "pending", "unverified")
SUPERSEDED = "superseded by"
IMPACTS = ("high", "medium", "low")
WHY_NONE = "why not recorded"
SUMMARY_NONE = "summary not recorded"
SOURCE_NONE = "not recorded"
DRAFT_MARK = "hub:explanation draft"
DRAFT_LINE = "<!-- hub:explanation draft — delete this line once every section is filled in -->"
# Order a record is written in: state and authorship first, then what was done and why.
FIELD_ORDER = ["project", "status", "impact", "agent", "accountable", "task", "refers to", "summary", "context", "decision",
               "value", "why", "explanation", "alternatives", "assumptions", "assumption", "if wrong", "source",
               "deadline", "fallback", "expires", "revisit if", "supersedes", "sensitive", "origin", "session"]
HEAD_FIELDS = ("owner", "blocks", "resolved")  # live on the `- [ ] N-001 · … — owner: X` line of needs/questions
EXPLAIN = ("summary", "impact", "explanation", "why", "alternatives", "assumptions", "source", "deadline",
           "fallback", "accountable", "agent", "expires")
NOTHING = ("", "-", "nothing", "none", "no", "no blocker", "(fill in)")
BASE_TYPES = ("comment", "later", "ask_agent", "understood", "unclear")
ALL_TYPES = BASE_TYPES + ("reply", "promote", "archive")

PT = {
    # file and folder names, matched exactly
    "path": {"AGORA.md": "NOW.md", "decisoes.md": "decisions.md", "necessidades.md": "needs.md",
             "dados.md": "results.md", "duvidas.md": "questions.md", "sessoes": "sessions",
             "anotacoes.jsonl": "annotations.jsonl", ".raizes": ".roots", "_entrada": "_inbox",
             "processados": "processed", "rejeitados": "rejected", ".ativo": ".active",
             ".eventos.jsonl": ".events.jsonl", ".estado": ".state", "PROTOCOLO.md": "PROTOCOL.md",
             "LEIA-ME.md": "README.md", "explicacao-modelo.html": "explanation-template.html",
             "arquitetura.html": "architecture.html"},
    # the rest is matched folded: case, accents, "_", "-" and spaces do not matter
    "field": {"projeto": "project", "impacto": "impact", "agente": "agent", "responsável": "accountable",
              "dono": "owner", "bloqueia": "blocks", "resolvida": "resolved", "tarefa": "task",
              "em resumo": "summary", "resumo": "summary", "contexto": "context", "decisão": "decision",
              "valor": "value", "porquê": "why", "explicação": "explanation", "alternativas": "alternatives",
              "suposições": "assumptions", "suposição adotada": "assumption", "impacto se errado": "if wrong",
              "fonte": "source", "prazo": "deadline", "se não responder": "fallback", "expira": "expires",
              "revisitar se": "revisit if", "substitui": "supersedes", "sensível": "sensitive",
              "origem": "origin", "sessão": "session"},
    "input": {"titulo": "title", "tipo": "kind", "projeto": "project"},  # inbox JSON, flags and MCP arguments
    "status": {"proposta": "proposed", "aceita": "accepted", "pendente": "pending",
               "não verificada": "unverified", "substituída por": SUPERSEDED, "substituída": SUPERSEDED},
    "impact": {"alto": "high", "médio": "medium", "baixo": "low"},
    "bool": {"sim": "yes", "não": "no"},
    "sentinel": {"porquê não registrado": WHY_NONE, "resumo não registrado": SUMMARY_NONE,
                 "não registrada": SOURCE_NONE, "não registrado": SOURCE_NONE},
    "marker": {"hub:explicacao rascunho": DRAFT_MARK},
    "now": {"atualizado": "updated", "objetivo": "goal", "onde parei": "left off", "próximo passo": "next step",
            "bloqueado por": "blocked by"},
    "now_value": {"projeto criado": "project created"},
    "none": {"nada": "nothing", "nenhum": "none", "nenhuma": "none", "nenhum bloqueio": "no blocker", "não": "no",
             "(preencher)": "(fill in)"},
    "session": {"agente": "agent", "conversa": "conversation", "tarefa": "task", "pedido": "request",
                "projeto": "project", "feito": "done", "arquivos": "files", "registros": "records",
                "testes": "tests", "falta verificar": "to verify"},
    "annotation": {"tipo": "type", "autor": "author", "pai": "parent", "alvo": "target", "texto": "text"},
    "annotation_type": {"comentario": "comment", "duvida_depois": "later", "perguntar_agente": "ask_agent",
                        "entendi": "understood", "nao_entendi": "unclear", "resposta": "reply",
                        "promover": "promote", "arquivar": "archive"},
    "author": {"dono": "owner", "formiga": "owner", "agente": "agent"},
    "target": {"tipo": "type", "arquivo": "file", "exato": "exact", "prefixo": "prefix", "sufixo": "suffix"},
    "target_type": {"sessao": "session", "projeto": "project"},
    "config": {"dono": "owner", "entrada": "inbox"},
    "event": {"estado": "state", "anterior": "previous", "entrada_erro": "inbox_error"},
    "origin": {"entrada": "inbox"},
    "command": {"registrar": "record", "ver": "show", "pendencias": "pending", "entrada": "inbox",
                "adotar": "adopt", "panorama": "overview", "eu": "me", "importar-html": "import-html",
                "ativar": "activate", "anotar": "annotate", "responder": "reply", "promover": "promote",
                "arquivar": "archive", "anotacoes": "annotations"},
    "flag": {"titulo": "title", "tipo": "type", "texto": "text", "autor": "author", "alvo-item": "target-item",
             "alvo-viz": "target-viz", "alvo-sessao": "target-session", "exato": "exact", "prefixo": "prefix",
             "sufixo": "suffix", "nenhum": "none"},
    "mcp_tool": {"registrar_decisao": "record_decision", "listar_pendencias": "list_pending"},
    # whole lines of v0.1 templates (headings match as prefixes)
    "heading": {"# AGORA — ": "# NOW — ", "# Decisões — ": "# Decisions — ", "# Dados obtidos — ": "# Results — ",
                "# Dúvidas do agente — ": "# Agent questions — ",
                "# Necessidades / dependências — ": "# Needs / dependencies — "},
    "line": {"<!-- append-only. Formato em ~/hub/PROTOCOLO.md. Novas entradas no FIM. -->":
             "<!-- append-only. Format in ~/hub/PROTOCOL.md. New entries go at the END. -->",
             "<!-- append-only. Sempre com fonte reproduzível. -->":
             "<!-- append-only. Always with a reproducible source. -->",
             "<!-- Dono do projeto: responda escrevendo depois do →. O agente aplica e marca [x]. -->":
             "<!-- Project owner: answer by writing after the →. The agent applies it and marks [x]. -->",
             "<!-- uma linha por item: - [ ] N-001 · data · o quê — dono: X — bloqueia: Y -->":
             "<!-- one line per item: - [ ] N-001 · date · what — owner: X — blocks: Y -->",
             "<!-- hub:explicacao rascunho — apague esta linha quando todas as seções estiverem preenchidas -->":
             DRAFT_LINE},
}
LEGACY = {new: old for old, new in PT["path"].items()}


def fold(word) -> str:
    """Case-, accent- and separator-insensitive form of a name."""
    text = unicodedata.normalize("NFKD", str(word)).encode("ascii", "ignore").decode()
    return re.sub(r"[\s_-]+", " ", text.casefold()).strip()


_FOLDED = {ns: {fold(k): v for k, v in table.items()} for ns, table in PT.items() if ns not in ("path", "heading", "line")}


def en(ns: str, word, default=None):
    """English name of `word` in namespace `ns`; unknown words come back unchanged (or `default`)."""
    return _FOLDED[ns].get(fold(word), word if default is None else default)


def is_pt(ns: str, word) -> bool:
    return fold(word) in _FOLDED[ns]


def input_key(key) -> str:
    """Flag, MCP or inbox key (`if_wrong`, `se-nao-responder`, `titulo`) → field name (`if wrong`, `fallback`)."""
    return en("input", key, en("field", key, fold(key)))


def at(base: Path, name: str) -> Path:
    """`base/name`, or its v0.1 twin when only that one exists: reads and appends go to the file that exists."""
    path = base / name
    if name in LEGACY and not path.exists() and (base / LEGACY[name]).exists():
        return base / LEGACY[name]
    return path


def both(base: Path, name: str) -> list:
    """v0.1 copy first, then the current one: append-only logs and folders can exist twice until `hub migrate`."""
    names = [LEGACY[name], name] if name in LEGACY else [name]
    return [base / n for n in names if (base / n).exists()]


def lead(value: str, words: dict):
    """(English word, rest) when `value` starts with one of `words` (folded keys); else (None, value)."""
    for i in range(len(value), 0, -1):
        if value[i - 1].isspace() or (i < len(value) and value[i].isalnum()):
            continue
        word = words.get(fold(value[:i]))
        if word:
            return word, value[i:]
    return None, value


RESOLVED_WORDS = {k: v for k, v in {**_FOLDED["field"], "resolved": "resolved"}.items() if v == "resolved"}
STATUS_WORDS = {**_FOLDED["status"], **{s: s for s in STATUSES}, SUPERSEDED: SUPERSEDED, "superseded": SUPERSEDED}


def status_label(value: str):
    """English status line for `value` (`aceita (Ana: ok)` → `accepted (Ana: ok)`), or None."""
    word, rest = lead(one_line(value), STATUS_WORDS)
    if word == SUPERSEDED and not re.match(r"\s+\S", rest):
        return None
    return word + rest if word else None


def impact(value) -> str:
    return en("impact", str(value or "")).casefold()


def is_yes(value) -> bool:
    return fold(en("bool", str(value or ""))) in ("yes", "true", "1")


def is_nothing(value) -> bool:
    return fold(en("none", str(value or "").strip().rstrip("."))) in NOTHING


def path_en(value: str) -> str:
    """`sessoes/x.md` → `sessions/x.md` (first folder only)."""
    first, sep, rest = str(value).partition("/")
    return PT["path"].get(first, first) + sep + rest if sep else value

# ================================================================ portable file lock

LOCK_OFFSET = 1 << 30  # Windows locks a byte far past the content, so readers never hit the locked range


@contextlib.contextmanager
def file_lock(path: Path):
    """Exclusive lock tied to `path` across processes (flock on POSIX, msvcrt on Windows). Creates the file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(str(path), os.O_RDWR | os.O_CREAT)
    try:
        if os.name == "nt":
            import msvcrt
            os.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
            while True:
                try:
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    break
                except OSError:
                    time.sleep(0.02)
            try:
                yield
            finally:
                os.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(fd, fcntl.LOCK_EX)
            yield
    finally:
        os.close(fd)

# ================================================================ parsing

# An ID is valid outside its project as `project/D-004`; inside the project's file the prefix is optional.
PROJ_PREFIX = r"(?:[a-z0-9_-]+/)?"
RE_HEAD = re.compile(rf"^## {PROJ_PREFIX}([DR]-\d+) · (\S+) · (.+?)\s*$")
RE_LINE = re.compile(rf"^- \[( |x|X)\] {PROJ_PREFIX}([NQ]-\d+) · (\S+) · (.+?)\s*$")
RE_KV = re.compile(r"^\s*- ([^:]+):\s*(.*)$")
RE_ID = re.compile(rf"^(?:## |- \[[ xX]\] ){PROJ_PREFIX}([DNRQ]-\d+)\b")
RE_EMAIL = re.compile(r"(?<![\w/])[\w.+-]+@[\w-]+\.[\w.-]+")
RE_GID = re.compile(r"^([a-z0-9_-]+)/([DNRQ]-\d+)$")


def read(p: Path) -> str:
    try:
        return p.read_text(encoding="utf-8")
    except (FileNotFoundError, IsADirectoryError, NotADirectoryError, PermissionError, UnicodeDecodeError):
        return ""


def config() -> dict:
    try:
        data = json.loads(read(CONFIG) or "{}")
    except json.JSONDecodeError:
        return {}
    if not isinstance(data, dict):
        return {}
    out = {}
    for key, value in data.items():  # an English key wins over its v0.1 alias
        if not is_pt("config", key) or en("config", key) not in data:
            out[en("config", key)] = value
    return out


def owner() -> str:
    """Who answers for the hub on this machine: `hub config owner <name>` or $HUB_OWNER."""
    return os.environ.get("HUB_OWNER") or config().get("owner") or "you"


def gid(proj: str, ident: str) -> str:
    return f"{proj}/{ident}"


def split_gid(value: str):
    m = RE_GID.match(value.strip())
    if not m:
        sys.exit(f"invalid global ID: {value} (use project/D-004)")
    return m[1], m[2]


def field_key(key: str) -> str:
    key = key.strip().lower()
    return en("field", key) if is_pt("field", key) else key


def new_record(ident, date, title, line, done=False) -> dict:
    return {"id": ident, "date": date, "title": title, "done": done, "answer": "", "fields": {}, "raw": [line]}


def parse_blocks(text: str) -> list:
    """## X-001 · date · title  +  '- key: value'"""
    out, cur = [], None
    for line in text.splitlines():
        m = RE_HEAD.match(line)
        if m:
            cur = new_record(m[1], m[2], m[3], line)
            out.append(cur)
        elif cur is not None and (kv := RE_KV.match(line)):
            cur["fields"][field_key(kv[1])] = kv[2].strip()
            cur["raw"].append(line)
        elif line.startswith("#"):
            cur = None
        elif cur is not None and line.strip():
            cur["raw"].append(line)
    return out


def split_head(title: str):
    """'Title — owner: X — blocks: Y' → ('Title', {owner: X, blocks: Y}); other ' — ' parts stay in the title."""
    parts = [x.strip() for x in title.split(" — ")]
    keep, fields = [parts[0]], {}
    for part in parts[1:]:
        k, sep, v = part.partition(":")
        word, rest = lead(part, RESOLVED_WORDS)
        if sep and field_key(k) in HEAD_FIELDS:
            fields[field_key(k)] = v.strip()
        elif word and rest.strip():
            fields["resolved"] = rest.strip()
        else:
            keep.append(part)
    return " — ".join(keep), fields


def parse_checks(text: str) -> list:
    """- [ ] X-001 · date · text  (+ sub-bullets and '→ answer')"""
    out, cur = [], None
    for line in text.splitlines():
        m = RE_LINE.match(line)
        if m:
            title, head = split_head(m[4])
            cur = new_record(m[2], m[3], title, line, m[1] != " ")
            cur["fields"].update(head)
            out.append(cur)
        elif cur is not None and line.strip().startswith("→"):
            cur["answer"] = line.strip()[1:].strip()
            cur["raw"].append(line)
        elif cur is not None and line.startswith(" ") and (kv := RE_KV.match(line)):
            cur["fields"][field_key(kv[1])] = kv[2].strip()
            cur["raw"].append(line)
        elif line.strip() and not line.startswith(" "):
            cur = None
    return out


def parse_now(text: str) -> dict:
    d = {}
    for line in text.splitlines():
        if ":" in line and not line.startswith("#"):
            k, v = line.split(":", 1)
            k = k.strip().lower()
            d[en("now", k) if is_pt("now", k) else k] = v.strip()
    return d


def html_title(p: Path) -> str:
    try:
        with p.open(encoding="utf-8", errors="replace") as page:
            head = page.read(20000)
    except OSError:
        return p.stem
    title = re.search(r"<title\b[^>]*>(.*?)</title\s*>", head, re.I | re.S)
    return " ".join(html.unescape(title[1]).split()) if title else p.stem


def viz_files(folder: Path):
    for root, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "node_modules")
        for name in sorted(files):
            path = Path(root) / name
            if (not name.startswith(".") and path.suffix.lower() in (".html", ".htm")
                    and path.is_file() and not path.is_symlink()):
                yield path


def viz_date(path: Path) -> str:
    try:
        return dt.date.fromisoformat(path.name[:10]).isoformat()
    except ValueError:
        return dt.date.fromtimestamp(path.stat().st_mtime).isoformat()


def cmd_html(args: list) -> None:
    import argparse
    parser = argparse.ArgumentParser(prog="hub html")
    parser.add_argument("project", nargs="?")
    parser.add_argument("--json", action="store_true")
    options = parser.parse_args(args)
    name = options.project or find_project(Path.cwd())[0]
    if not name or HUB / name not in projects():
        sys.exit("name an existing project: hub html <project>")
    folder = HUB / name / "viz"
    pages = [{"title": html_title(f), "file": f.relative_to(folder.parent).as_posix(),
              "date": viz_date(f)} for f in viz_files(folder)]
    pages.sort(key=lambda p: (p["date"], p["file"]), reverse=True)
    if options.json:
        print(json.dumps(pages, ensure_ascii=False))
    elif pages:
        for page in pages:
            print(f"{page['date']}  {page['title']}  {page['file']}")
    else:
        print(f"{name} has no pages in viz/ yet.")


def cmd_import_html(project: str, source_name: str) -> None:
    path = HUB / project
    if path not in projects():
        sys.exit("project not found")
    source = Path(source_name).expanduser().resolve()
    folder = path / "viz"
    folder.mkdir(exist_ok=True)
    if source.is_relative_to(folder.resolve()):
        sys.exit("this file or folder is already in the project's library")
    is_folder = source.is_dir()
    if is_folder:
        if folder.resolve().is_relative_to(source) or not next(viz_files(source), None):
            sys.exit("select a folder of HTML pages and their assets")
    elif not source.is_file() or source.suffix.lower() not in (".html", ".htm"):
        sys.exit("select an HTML file or a folder with HTML pages")

    name = source.name
    if not re.match(r"^\d{4}-\d{2}-\d{2}_", name):
        name = dt.date.today().isoformat() + "_" + name
    destination = folder / name
    if os.path.lexists(destination):
        sys.exit("already in the library: " + name)

    def ignore(directory, names):
        return [n for n in names if n.startswith(".") or n == "node_modules"
                or (Path(directory) / n).is_symlink()]

    try:
        with tempfile.TemporaryDirectory(prefix=".import-html-", dir=HUB) as staging:
            staged = Path(staging) / name
            if is_folder:
                shutil.copytree(source, staged, ignore=ignore)
                if not next(viz_files(staged), None):
                    sys.exit("the folder has no importable HTML pages")
                staged.rename(destination)
            else:
                shutil.copy2(source, staged)
                os.link(staged, destination)
    except OSError as exc:
        sys.exit(f"could not import {source.name}: {exc.strerror or exc}")
    print(json.dumps({"project": project, "file": destination.relative_to(path).as_posix()}, ensure_ascii=False))


def is_project(p: Path) -> bool:
    return at(p, NOW_FILE).is_file()


def projects() -> list:
    if not HUB.exists():
        return []
    return sorted(p for p in HUB.iterdir() if p.is_dir() and not p.name.startswith((".", "_")) and is_project(p))


def last_activity(p: Path) -> float:
    return max((f.stat().st_mtime for f in p.rglob("*") if f.is_file()), default=0)


def session_files(p: Path) -> list:
    return sorted((f for d in both(p, "sessions") for f in d.glob("*.md")), key=lambda f: f.name)


def parse_session(f: Path) -> dict:
    t = read(f)
    h = next((l[2:].strip() for l in t.splitlines() if l.startswith("# ")), f.stem)
    kv = {}
    for l in t.splitlines():
        m = RE_KV.match(l)
        if m and en("session", m[1].strip().lower()) not in kv:
            kv[en("session", m[1].strip().lower())] = m[2].strip()
    return {"file": f, "title": h, "date": f.name[:10], "task": kv.get("task", ""),
            "agent": kv.get("agent", ""), "request": kv.get("request", ""),
            "turns": len(re.findall(r"^### ", t, re.M))}


def load(p: Path) -> dict:
    sess = [parse_session(f) for f in reversed(session_files(p))]
    viz = [{"file": f, "title": html_title(f), "date": viz_date(f)} for f in viz_files(p / "viz")]
    viz.sort(key=lambda v: (v["date"], v["file"]), reverse=True)
    records = {k: (parse_blocks if k in "DR" else parse_checks)(read(at(p, fn))) for k, fn in FILES.items()}
    return {"name": p.name, "path": p, "now": parse_now(read(at(p, NOW_FILE))), "records": records,
            "sess": sess, "viz": viz, "mtime": last_activity(p)}

# ================================================================ records: states, fields, single writer


def state(kind: str, rec: dict) -> str:
    """Derived state: proposed|accepted|superseded|pending|unverified for D/R, pending|answered|resolved for N/Q."""
    if kind in ("need", "question"):
        return "resolved" if rec.get("done") else "answered" if rec.get("answer") else "pending"
    word, _ = lead(rec["fields"].get("status", "").strip(), STATUS_WORDS)
    if word == SUPERSEDED:
        return "superseded"
    if word:
        return word
    if kind == "result":
        return "accepted" if rec["fields"].get("source") else "unverified"
    return "unverified"


def is_sensitive(fields: dict) -> bool:
    return is_yes(fields.get("sensitive"))


def is_expired(rec: dict, today: str) -> bool:
    if rec.get("done"):
        return False
    m = re.match(r"\d{4}-\d{2}-\d{2}", rec["fields"].get("expires", ""))
    return bool(m) and m[0] < today


def overdue(rec: dict, today: str) -> bool:
    m = re.match(r"\d{4}-\d{2}-\d{2}", rec["fields"].get("deadline", ""))
    return bool(m) and m[0] < today


def one_line(value) -> str:
    return " / ".join(x.strip() for x in str(value).splitlines() if x.strip())


def next_id(text: str, kind: str) -> str:
    """Counts record lines only: the template comment quotes `N-001` as an example."""
    nums = [int(m[1][2:]) for line in text.splitlines() if (m := RE_ID.match(line)) and m[1][0] == kind]
    return f"{kind}-{max(nums, default=0) + 1:03d}"


def locked_append(path: Path, kind: str, render) -> str:
    """Reserves the next ID and appends the entry under a lock, so two agents never write the same ID."""
    with file_lock(path), path.open("a+", encoding="utf-8") as fh:
        fh.seek(0)
        text = fh.read()
        ident = next_id(text, kind)
        fh.write(("" if text.endswith("\n") or not text else "\n") + render(ident))
        fh.flush()
    return ident


def add_record(proj, kind, title, fields: dict, status_ok: bool = False) -> dict:
    """The only door records are written through (CLI, MCP and inbox). `fields` uses English field names.

    Guarantees an explicit `project`, agent decisions start as proposed, and a reason is never invented.
    Only the CLI (`status_ok`) may set a starting status; MCP and the inbox always write proposed."""
    if not isinstance(proj, str) or not re.fullmatch(r"[a-z0-9_-]+", proj):
        sys.exit(f"invalid project: {proj!r}")
    kind = str(kind).upper()
    if kind not in FILES:
        sys.exit("kind: D (decision) | N (need) | R (result) | Q (question)")
    unknown = sorted(str(k) for k in fields if k not in FIELD_ORDER and k not in HEAD_FIELDS)
    if unknown:
        sys.exit(f"unknown field: {', '.join(unknown)}")
    if not status_ok:
        fields = {k: v for k, v in fields.items() if k != "status"}
    if not is_project(HUB / proj):
        sys.exit(f"project does not exist: {proj} (create it with `hub new {proj}`)")
    title = one_line(title)
    if not title:
        sys.exit("empty title")
    sensitive = fields.pop("sensitive", None)
    fields = {k: one_line(v) for k, v in fields.items() if v not in (None, "", False)}
    if sensitive is True or (isinstance(sensitive, str) and sensitive and fold(en("bool", sensitive)) not in ("false", "no", "0")):
        fields["sensitive"] = "yes"
    if "refers to" in fields:
        if kind != "R":
            sys.exit("refers to: only a result points to the decision it answers")
        refs = re.findall(r"(?<![A-Za-z0-9])(?:[a-z0-9_-]+/)?D-\d+(?![0-9])", fields["refers to"])
        if not refs:
            sys.exit("refers to: the decision this result answers, as D-004 or project/D-004")
        fields["refers to"] = ", ".join(dict.fromkeys(refs))
    if "status" in fields:
        label = status_label(fields["status"])
        if not label:
            sys.exit("status: proposed | accepted | pending | unverified | 'superseded by D-0xx'")
        fields["status"] = label
    if kind == "D":
        fields.setdefault("status", "proposed")
        fields.setdefault("why", WHY_NONE)
        fields.setdefault("summary", SUMMARY_NONE)
    if "impact" in fields:
        fields["impact"] = impact(fields["impact"])
        if fields["impact"] not in IMPACTS:
            sys.exit("impact: high | medium | low")
    needs_page = kind == "D" and fields.get("impact") == "high" and not fields.get("explanation")
    today = dt.date.today().isoformat()

    def render(ident):
        if needs_page:
            fields["explanation"] = f"viz/{today}_{ident}-{slugify(title)[:40].strip('-')}.html"
        rank = {k: i for i, k in enumerate(FIELD_ORDER)}
        ordered = dict(sorted({"project": proj, **fields}.items(), key=lambda kv: rank.get(kv[0], len(rank))))
        if kind in ("D", "R"):
            body = "".join(f"- {k}: {v}\n" for k, v in ordered.items())
            return f"\n## {ident} · {today} · {title}\n{body}"
        head = f"- [ ] {ident} · {today} · {title}"
        for key in ("owner", "blocks"):
            if key in ordered:
                head += f" — {key}: {ordered.pop(key)}"
        body = "".join(f"  - {k}: {v}\n" for k, v in ordered.items())
        return f"{head}\n{body}" + ("  → \n" if kind == "Q" else "")

    path = at(HUB / proj, FILES[kind])
    ident = locked_append(path, kind, render)
    out = {"gid": gid(proj, ident), "id": ident, "project": proj, "file": path.name,
           "state": state(KIND[kind], {"fields": fields})}
    warnings = []
    if kind == "D" and bundled(fields):
        warnings.append(f"the decision field lists {bundled(fields)} changes: {BUNDLE_HINT}")
    if title_issue(kind, title):
        warnings.append(title_issue(kind, title))
    if warnings:
        out["warning"] = "; ".join(warnings)
    if needs_page:
        page = HUB / proj / fields["explanation"]
        page.parent.mkdir(parents=True, exist_ok=True)
        if not page.exists():
            page.write_text(explanation_page(gid(proj, ident), today, title, fields), encoding="utf-8")
        out["explanation"] = str(page)
        out["next"] = (f"fill in {page}: what changes for the people who use it (before/after), the flow as a "
                       f"diagram, the effect on the system, the tests and how to undo it; then delete the line "
                       f"'{DRAFT_LINE}'")
    return out


BUNDLE_LIMIT = 3


def bundled(fields: dict) -> int:
    """How many separate changes a decision field lists, when it lists more than one decision should carry."""
    items = [i for i in re.split(r";\s+", fields.get("decision", "")) if i.strip()]
    return len(items) if len(items) > BUNDLE_LIMIT else 0


BUNDLE_HINT = ("record each choice that could be undone on its own as its own decision; keep how one choice was "
               "carried out as results with --refers-to")

TITLE_MAX = 80  # the app folds a longer title at a clause, so the rest lands one layer down
FILLER_OPENERS = re.compile(r"^(decided|decision|update|the agent|we|i|this (change|commit|pr)|implement(ed|ing)?|"
                            r"removal|addition|result|resultado|decidi|decidimos)\b[\s:,-]*", re.I)
WRITING_GUIDANCE = ("Records are read as a feed, so make sibling items predictable: open a decision title with the "
                    "verb of the choice (imperative: \"Show open questions as one line\"), a result title with what "
                    "was observed and a past verb (\"Today showed each result under its decision\"), a log headline "
                    "with an imperative verb; put the words that tell an item apart first, never \"Decided to\", "
                    "\"The agent\" or the project name; keep titles under 80 characters; give sibling results the "
                    "same shape and one word per concept; vary length or detail only where the data differs; let "
                    "the verb carry the verdict (passed, failed, broke, fixed). Skill: readable-records.")


def title_issue(kind: str, title: str) -> str:
    """Why a title will read badly in a list, or '' when it reads fine."""
    if FILLER_OPENERS.match(title):
        return f"the title opens with \"{FILLER_OPENERS.match(title)[0].strip()}\": open with the words that tell this {KIND[kind]} apart"
    if len(title) > TITLE_MAX and kind in ("D", "R"):
        return f"the title has {len(title)} characters: keep it under {TITLE_MAX} and move detail to the summary"
    return ""


def explanation_page(ident: str, today: str, title: str, fields: dict) -> str:
    name = "explanation-template.html"
    text = read(HUB / name) or read(SRC / name)
    values = {"gid": ident, "date": today, "title": title, "decision": fields.get("decision", ""),
              "why": fields.get("why", ""), "alternatives": fields.get("alternatives", "not recorded"),
              "assumptions": fields.get("assumptions", "not recorded"),
              "deadline": fields.get("deadline", "no deadline"), "fallback": fields.get("fallback", "not recorded")}
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", html.escape(value))
    return text


def explanation_state(proj: str, fields: dict) -> str:
    """"" (not required), "missing", "draft" or "ready"."""
    page = fields.get("explanation", "")
    if not page:
        return "missing" if impact(fields.get("impact")) == "high" else ""
    text = read(HUB / proj / page)
    if not text:
        return "missing"
    return "draft" if any(mark in text for mark in (DRAFT_MARK, *PT["marker"])) else "ready"


def set_status(value: str, new: str) -> dict:
    """Changes only the `status:` line of a decision or result (the one edit allowed on an old entry)."""
    proj, ident = split_gid(value)
    if ident[0] not in "DR":
        sys.exit("only decisions (D) and results (R) have a status; questions and needs close with [x]")
    # A full earlier label ("accepted (Ana, 01/12: ok)") is valid too: that is how undo restores it.
    label = status_label(new)
    if not label:
        sys.exit("status: proposed | accepted | pending | unverified | 'superseded by D-0xx'")
    path = at(HUB / proj, FILES[ident[0]])
    if not path.exists():
        sys.exit(f"record not found: {value}")
    with file_lock(path), path.open("r+", encoding="utf-8") as fh:
        lines = fh.read().splitlines()
        head = next((i for i, line in enumerate(lines) if (m := RE_HEAD.match(line)) and m[1] == ident), None)
        if head is None:
            sys.exit(f"record not found: {value}")
        end = next((i for i in range(head + 1, len(lines)) if lines[i].startswith("#")), len(lines))
        at_line = next((i for i in range(head + 1, end) if (m := RE_KV.match(lines[i]))
                        and lines[i].startswith("- ") and field_key(m[1]) == "status"), None)
        previous = lines[at_line].split(":", 1)[1].strip() if at_line is not None else ""
        if at_line is None:
            lines.insert(head + 1, f"- status: {label}")
        else:
            lines[at_line] = f"- status: {label}"
        fh.seek(0)
        fh.write("\n".join(lines) + "\n")
        fh.truncate()
    log_event(ev="status", gid=value, state=label, previous=previous)
    # `previous` is the exact earlier label; `hub status <gid> "<previous>"` undoes the change.
    return {"gid": value, "state": state(KIND[ident[0]], {"fields": {"status": label, "source": "x"}}),
            "previous": previous}


def answer_question(value: str, text: str) -> dict:
    """Writes the owner's answer after the `→` of an open question (the owner's one edit on a question).
    The agent applies it at the next session and marks [x]."""
    proj, ident = split_gid(value)
    if ident[0] != "Q":
        sys.exit("only questions (Q) take an answer; approve or postpone a decision with `hub status`")
    text = one_line(text)
    if not text:
        sys.exit("empty answer")
    path = at(HUB / proj, FILES["Q"])
    if not path.exists():
        sys.exit(f"record not found: {value}")
    with file_lock(path), path.open("r+", encoding="utf-8") as fh:
        lines = fh.read().splitlines()
        head = next((i for i, line in enumerate(lines) if (m := RE_LINE.match(line)) and m[2] == ident), None)
        if head is None:
            sys.exit(f"record not found: {value}")
        end = next((i for i in range(head + 1, len(lines)) if lines[i].strip() and not lines[i].startswith(" ")
                    and not lines[i].strip().startswith("→")), len(lines))
        arrow = next((i for i in range(head + 1, end) if lines[i].strip().startswith("→")), None)
        if arrow is None:
            lines.insert(end, f"  → {text}")
        else:
            lines[arrow] = f"  → {text}"
        fh.seek(0)
        fh.write("\n".join(lines) + "\n")
        fh.truncate()
    log_event(ev="answer", gid=value)
    return {"gid": value, "state": "answered", "answer": text}


def find_record(value: str) -> dict:
    proj, ident = split_gid(value)
    p = load(HUB / proj)
    for rec in p["records"].get(ident[0], []):
        if rec["id"] == ident:
            return {"gid": value, "project": proj, "text": "\n".join(rec["raw"])}
    sys.exit(f"record not found: {value}")

# ================================================================ pending (owner, agent at session start, MCP)


def open_today(rec: dict, today: str) -> bool:
    """Needs last one day: an unresolved need recorded on an earlier day stops showing, without being edited."""
    return not rec["done"] and rec["date"] == today


def pending(proj=None) -> list:
    """Everything that waits on someone: proposals, questions, today's needs and pending decisions, with deadline
    and plan B."""
    today = dt.date.today().isoformat()
    out = []
    for path in projects():
        if proj and path.name != proj:
            continue
        p = load(path)
        for letter in ("D", "Q", "N"):
            kind = KIND[letter]
            for rec in p["records"][letter]:
                st = state(kind, rec)
                if st not in ("proposed", "pending", "answered") or (letter == "N" and not open_today(rec, today)):
                    continue
                f = rec["fields"]
                hidden = is_sensitive(f)
                out.append({"gid": gid(path.name, rec["id"]), "project": path.name, "id": rec["id"], "kind": kind,
                            "state": st, "title": "(sensitive)" if hidden else rec["title"].split(" — ")[0],
                            "deadline": f.get("deadline", ""), "expires": f.get("expires", ""),
                            "fallback": "" if hidden else f.get("fallback", ""),
                            "accountable": f.get("accountable", f.get("owner", "")),
                            "overdue": overdue(rec, today), "expired": is_expired(rec, today),
                            "answer": "" if hidden else rec["answer"], "sensitive": hidden,
                            "assumption": "" if hidden else (f.get("assumption") or f.get("assumptions", ""))})
    return out

# ================================================================ sessions without a log


def session_logged(proj: str, file: str) -> bool:
    return bool(file) and any((HUB / proj / f).exists() for f in {file, path_en(file)})


def unlogged_sessions(proj: str, days: int = 14) -> list:
    """Conversations the hook saw start in this project that left no log."""
    cutoff = (dt.datetime.now() - dt.timedelta(days=days)).isoformat()
    seen = {}
    for e in events():
        sid = e.get("session")
        if not sid or e.get("t", "") < cutoff or sid.startswith("manual-"):
            continue
        if e.get("ev") == "start" and e.get("project") == proj and sid not in seen:
            seen[sid] = {"session": sid, "agent": e.get("agent", ""), "started": e["t"], "cwd": e.get("cwd", ""),
                         "worked": False}
        elif sid in seen and e.get("ev") in ("stop_block", "stop_ok"):
            seen[sid]["worked"] |= e.get("ev") == "stop_block" or e.get("changed", 0) > 0
    out = []
    for sid, row in seen.items():
        file = load_state(sid).get("file") or ""
        if session_logged(proj, file):
            continue
        out.append({**row, "file": file})
    return sorted(out, key=lambda r: r["started"], reverse=True)

# ================================================================ commits with `Decision: <ID>`


def project_roots(proj: str) -> list:
    roots = [Path(l) for f in both(HUB / proj, ".roots") for l in read(f).splitlines() if l.strip()]
    return [r for r in dict.fromkeys(roots) if (r / ".git").exists()]


def remember_root(proj: str, root) -> None:
    if not root:
        return
    known = [l for f in both(HUB / proj, ".roots") for l in read(f).splitlines()]
    if str(root) not in known:
        with (HUB / proj / ".roots").open("a", encoding="utf-8") as fh:
            fh.write(f"{root}\n")


def decision_commits(proj: str) -> dict:
    """{ "D-004": [commit, …] } from the `Decision:` lines in the commits of the project's repositories."""
    out = {}
    for root in project_roots(proj):
        try:
            res = subprocess.run(["git", "-C", str(root), "log", "-n", "500", "--date=short", "-i",
                                  "--grep=^Decision:", "--format=%h%x1f%ad%x1f%s%x1f%b%x1e"],
                                 capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.SubprocessError):
            continue
        for entry in res.stdout.split("\x1e"):
            parts = entry.strip("\n").split("\x1f")
            if len(parts) < 4:
                continue
            h, date, subject, body = parts
            for value in re.findall(r"(?im)^decision:\s*(.+)$", body):
                for ref in re.findall(r"(?:([a-z0-9_-]+)/)?([DNRQ]-\d+)", value):
                    if ref[0] in ("", proj):
                        out.setdefault(ref[1], []).append({"hash": h, "title": subject, "date": date, "repo": str(root)})
    return out

# ================================================================ drop folder for cloud agents


def inbox_dir() -> Path:
    return Path(config().get("inbox") or at(HUB, "_inbox")).expanduser()


def ingest_inbox() -> list:
    """Reads `<inbox>/*.json` (a synced folder or a repo clone) and writes through the same door as the CLI.

    Each agent writes its own file, so nobody competes for the project's file. The origin keeps the name and a
    content hash: reprocessing does not duplicate, and a reused name with new content is not lost."""
    import hashlib
    folder = inbox_dir()
    origin_keys = "|".join(re.escape(k) for k in ("origin", *(k for k, v in PT["field"].items() if v == "origin")))
    origin_dirs = "|".join(re.escape(k) for k in ("inbox", *PT["origin"]))
    out = []
    for f in sorted(folder.glob("*.json")) if folder.is_dir() else []:
        row, dest = {"inbox": f.name}, "rejected"
        try:
            raw = f.read_bytes()
            rec = json.loads(raw)
            if not isinstance(rec, dict):
                raise ValueError("the file must hold a JSON object")
            rec = {input_key(k): v for k, v in rec.items()}
            proj, kind, title = rec.pop("project", None), str(rec.pop("kind", "D")).upper(), rec.pop("title", "")
            digest = hashlib.sha256(raw).hexdigest()[:8]
            seen = re.compile(rf"(?m)^\s*- (?:{origin_keys}): (?:{origin_dirs})/{re.escape(f.name)}#{digest}\s*$")
            if isinstance(proj, str) and kind in FILES and seen.search(read(at(HUB / proj, FILES[kind]))):
                row["repeated"], dest = True, "processed"
            else:
                row.update(add_record(proj, kind, title, {**rec, "origin": f"inbox/{f.name}#{digest}"}))
                dest = "processed"
        except SystemExit as exc:
            row["error"] = str(exc)
        except Exception as exc:  # one bad file never blocks the others or the hook
            row["error"] = f"{type(exc).__name__}: {exc}"[:200]
        target = folder / dest / f.name
        target.parent.mkdir(parents=True, exist_ok=True)
        n = 1
        while target.exists():
            target = folder / dest / f"{f.stem}.{n}{f.suffix}"
            n += 1
        f.replace(target)
        out.append(row)
    return out

# ================================================================ project resolution


def find_project(cwd: Path):
    """Walks up from cwd looking for a .hub file naming the project."""
    try:
        cwd = cwd.resolve()
    except OSError:
        return None, None
    try:
        if cwd == HUB.resolve() or HUB.resolve() in cwd.parents:
            rel_parts = cwd.relative_to(HUB.resolve()).parts
            if rel_parts and is_project(HUB / rel_parts[0]):
                return rel_parts[0], cwd
    except (OSError, ValueError):
        pass
    for d in [cwd, *cwd.parents]:
        f = d / ".hub"
        if f.is_file():
            name = read(f).strip().splitlines()[0].strip() if read(f).strip() else ""
            if name and is_project(HUB / name):
                return name, d
            return None, d
    active = active_project()
    if active:
        return active, None  # no .hub: the active project chosen in the app (root unknown)
    return None, None


def slugify(name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9_-]+", "-", ascii_name.lower()).strip("-")

# ================================================================ events / state


def log_event(**kw) -> None:
    try:
        HUB.mkdir(parents=True, exist_ok=True)
        kw["t"] = dt.datetime.now().isoformat(timespec="seconds")
        with EVENTS.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(kw, ensure_ascii=False) + "\n")
    except OSError:
        pass


def events() -> list:
    out = []
    for f in both(HUB, ".events.jsonl"):
        for line in read(f).splitlines():
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                pass
    return out


def state_name(session_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "", session_id)[:80] or "no-id"


def load_state(session_id: str) -> dict:
    for folder in reversed(both(HUB, ".state")):
        try:
            data = json.loads(read(folder / state_name(session_id)) or "null")
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict):
            return data
    return {}


def save_state(session_id: str, st: dict) -> None:
    STATE.mkdir(parents=True, exist_ok=True)
    (STATE / state_name(session_id)).write_text(json.dumps(st, ensure_ascii=False), encoding="utf-8")


def active_project():
    name = read(at(HUB, ".active")).strip()
    return name if name and is_project(HUB / name) else None

# ================================================================ context (what the agent sees at start)


LOG_GUIDANCE = ("In the log, write each `- done:` like a commit message: a headline of at most 12 words that "
                "says what changed, then one or two sentences on what it means and which step, decision or person "
                "depends on it; numbers and other details go below as indented `  - ` bullets. One `- done:` per "
                "piece of work, each with its own `- files:` and `- verify:` lines. Cite the ID or test that "
                "confirms the result; if the effect is still expected, say what remains to verify.")


def quote(path) -> str:
    return '"' + Path(path).as_posix() + '"'


def cli_command() -> str:
    """How hooks, MCP clients and agents run this hub: the interpreter that ran `hub install`, then hub.py."""
    return f"{quote(sys.executable)} {quote(HUB / 'hub.py')}"


def context_text(proj: str, session_file=None, sid: str = "") -> str:
    p = load(HUB / proj)
    now_text = read(at(HUB / proj, NOW_FILE)).strip()
    who = owner()
    lines = [f"[hub] This conversation belongs to hub project `{proj}` ({HUB / proj}). Every record carries "
             f"`project: {proj}`; outside the project, cite IDs as `{proj}/D-004`.",
             f"[hub] Record decisions with `hub record {proj} D --title … --summary … --why …` and the results that answer "
             f"them with `hub record {proj} R --title … --value … --refers-to D-0xx` (MCP: record_decision, "
             f"record_result). Something only the owner can answer is a question: `hub record {proj} Q --title … "
             f"--assumptions … --fallback …`; the app asks the owner only questions. Needs (N) last one day. Keep each field to one or two short sentences; separate list "
             f"items with \"; \". A decision title is the choice that was made; a result opens with what "
             f"someone saw happen, evidence goes in --source. "
             f"If nobody stated a reason, the field stays \"{WHY_NONE}\"; never invent a reason or a source. "
             f"Rules: {HUB / 'PROTOCOL.md'}.",
             f"[hub] {WRITING_GUIDANCE}",
             f"[hub] {LOG_GUIDANCE}"]
    if session_file:
        exists = (HUB / proj / session_file).exists()
        lines.append(f"[hub] This conversation's log is {HUB / proj / session_file} "
                     f"({'it exists; add new turns at the end' if exists else 'it does not exist yet; create it on the first turn with work'}).")
        if sid:
            lines.append(f"[hub] Conversation id (goes in the log head, field `conversation:`): {sid}")
    lines += ["", now_text, ""]
    lines += queue_text(proj)
    rows = pending(proj)
    late = [r for r in rows if r["overdue"] or r["expired"]]
    if late:
        lines.append(f"[hub] Deadline passed without an answer from {who}. Apply the fallback, record what you did "
                     f"and change the status (`hub status <gid> accepted|pending`):")
        lines += [f"  {r['gid']} {r['title']} → {r['fallback'] or 'no fallback recorded: ask again'}" for r in late]
    answered = [r for r in rows if r["state"] == "answered"]
    if answered:
        lines.append(f"[hub] Answers from {who} not applied yet (apply them and mark [x] in questions.md):")
        lines += [f"  {r['gid']} {r['title']} → {r['answer']}" for r in answered]
    waiting = [r for r in rows if r["state"] in ("proposed", "pending") and r not in late]
    if waiting:
        lines.append("[hub] Pending since the last session (do not ask again; follow the recorded assumption):")
        lines += [f"  {r['gid']} [{r['state']}] {r['title']}" + (f" · deadline {r['deadline']}" if r["deadline"] else "")
                  for r in waiting[:10]]
    decisions = p["records"]["D"]
    drafts = [d for d in decisions if explanation_state(proj, d["fields"]) in ("missing", "draft")]
    if drafts:
        lines.append("[hub] High-impact decisions with an incomplete visual explanation (finish it before moving on):")
        lines += [f"  {gid(proj, d['id'])} → "
                  + (str(HUB / proj / d["fields"]["explanation"]) if d["fields"].get("explanation")
                     else "no page: hub record … --impact high creates one")
                  for d in drafts[:5]]
    accepted = [d for d in decisions if state("decision", d) == "accepted"][-8:]
    if accepted:
        lines.append("[hub] Most recent accepted decisions (details in decisions.md):")
        lines += [f"  {d['id']} {d['title'] if not is_sensitive(d['fields']) else '(sensitive)'}" for d in reversed(accepted)]
    unlogged = [u for u in unlogged_sessions(proj) if u["worked"] and u["session"] != sid]
    if unlogged:
        lines.append(f"[hub] {len(unlogged)} recent conversation(s) changed files and left no log. "
                     f"If you know what they did, record it; otherwise do not invent.")
    if p["sess"]:
        s = p["sess"][0]
        lines.append(f"[hub] Last logged conversation: {s['file'].name} — {s['request'] or s['title']}")
    return "\n".join(lines).strip() + "\n"


def cmd_context(path: str) -> None:
    proj, _ = find_project(Path(path or ".").expanduser())
    if not proj:
        sys.exit("no project is linked to this folder (create one with `hub link <project>`)")
    print(context_text(proj))

# ================================================================ hooks


def stdin_json() -> dict:
    try:
        raw = sys.stdin.read()
        return json.loads(raw) if raw.strip() else {}
    except (json.JSONDecodeError, OSError):
        return {}


def repo_changed_after(root: Path, since: float, walk: bool = True) -> list:
    """Repo files (not ignored) modified after `since`."""
    changed = []
    try:
        out = subprocess.run(["git", "-C", str(root), "status", "--porcelain", "-uall", "-z"],
                             capture_output=True, text=True, timeout=5)
        if out.returncode == 0:
            for entry in out.stdout.split("\0"):
                if len(entry) > 3:
                    f = root / entry[3:]
                    try:
                        if f.is_file() and f.stat().st_mtime > since:
                            changed.append(entry[3:])
                    except OSError:
                        pass
            return changed
    except (OSError, subprocess.SubprocessError):
        pass
    if not walk:
        return changed
    # no git: bounded walk
    n = 0
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not d.startswith(".")]
        for fn in filenames:
            n += 1
            if n > 5000:
                return changed
            f = Path(dirpath) / fn
            try:
                if f.stat().st_mtime > since:
                    changed.append(Path(os.path.relpath(f, root)).as_posix())
            except OSError:
                pass
    return changed


def session_log_name(agent: str, sid: str) -> str:
    return f"sessions/{dt.date.today().isoformat()}_{agent}-{sid.replace('-', '')[:8] or 'noid'}.md"


def hook_start(agent: str) -> None:
    data = stdin_json()
    sid = str(data.get("session_id") or f"manual-{int(time.time())}")
    cwd = Path(data.get("cwd") or os.getcwd())
    source = data.get("source", "")
    proj, root = find_project(cwd)
    if proj:
        remember_root(proj, root)
        try:
            ingest_inbox()
        except Exception as exc:  # the drop folder never takes the agent's context away
            log_event(ev="inbox_error", error=repr(exc)[:300])
    st = load_state(sid)
    if not st:
        st = {"start": time.time(), "agent": agent, "project": proj, "root": str(root) if root else None,
              "file": session_log_name(agent, sid)}
        save_state(sid, st)
    log_event(ev="start", agent=agent, session=sid, project=proj, source=source, cwd=str(cwd))
    if proj:
        txt = context_text(proj, st["file"], sid)
        if root is None:
            txt = "[hub] (This folder has no .hub; using the active project chosen in the Agent Hub app.)\n" + txt
        sys.stdout.write(txt)


def hook_stop(agent: str) -> None:
    data = stdin_json()
    sid = str(data.get("session_id") or "")
    st = load_state(sid) if sid else {}
    proj = st.get("project")
    if not proj:
        p2, root = find_project(Path(data.get("cwd") or os.getcwd()))
        if not p2:
            return
        proj = p2
        st = {"start": time.time(), "agent": agent, "project": proj, "root": str(root),
              "file": session_log_name(agent, sid)}
        if sid:
            save_state(sid, st)
    log_file = HUB / proj / st["file"]
    if not log_file.exists() and (HUB / proj / path_en(st["file"])).exists():
        log_file = HUB / proj / path_en(st["file"])
    last_log = log_file.stat().st_mtime if log_file.exists() else 0
    since = max(st.get("start", 0), last_log)
    root = Path(st.get("root") or data.get("cwd") or ".")
    if st.get("root"):
        changed = repo_changed_after(root, since) if root.exists() else []
    else:  # active project without .hub: trust git only, never walk the folder
        changed = repo_changed_after(root, since, walk=False) if (root / ".git").exists() else []
    if changed:
        st["work"] = True
        save_state(sid, st) if sid else None
    if changed and not data.get("stop_hook_active"):
        log_event(ev="stop_block", agent=agent, session=sid, project=proj, changed=len(changed))
        reason = (f"[hub] {len(changed)} project file(s) changed after this conversation's last log entry "
                  f"({', '.join(changed[:5])}{'…' if len(changed) > 5 else ''}). "
                  f"Append a '### HH:MM' block to the log {log_file}. {LOG_GUIDANCE} "
                  f"Record new decisions, results, questions and needs in the project files. "
                  f"If the direction changed, update NOW.md. Then you can stop.")
        print(json.dumps({"decision": "block", "reason": reason}, ensure_ascii=False))
        return
    log_event(ev="stop_ok", agent=agent, session=sid, project=proj, changed=len(changed),
              logged=log_file.exists(), forced=bool(data.get("stop_hook_active")))
    try:
        cmd_index(quiet=True)
    except Exception:  # the dashboard never takes the agent down
        pass


def cmd_hook(kind: str, agent: str) -> None:
    try:
        if kind == "start":
            hook_start(agent)
        elif kind == "stop":
            hook_stop(agent)
    except Exception as exc:  # a hook never takes the agent down
        log_event(ev="hook_error", kind=kind, agent=agent, error=repr(exc)[:300])
    sys.exit(0)

# ================================================================ commands


def cmd_new(name: str, quiet=False) -> str:
    slug = slugify(name)
    if not slug:
        sys.exit(f"invalid project name: {name!r}")
    dest = HUB / slug
    if dest.exists():
        if not quiet:
            sys.exit(f"already exists: {dest}")
        return slug
    shutil.copytree(SRC / "_template", dest)
    today = dt.date.today().isoformat()
    for f in dest.glob("*.md"):
        f.write_text(read(f).replace("{{project}}", slug).replace("{{date}}", today), encoding="utf-8")
    if not quiet:
        print(dest)
    return slug


def cmd_link(name: str) -> None:
    slug = cmd_new(name, quiet=True)
    Path(".hub").write_text(slug + "\n", encoding="utf-8")
    remember_root(slug, Path.cwd())
    print(f".hub → {slug}  ({HUB / slug})")
    if Path(".git").exists() and ".hub" not in read(Path(".gitignore")).split():
        print("tip: add `.hub` to .gitignore if the repo is shared")


def cmd_ls() -> None:
    for p in sorted(projects(), key=last_activity, reverse=True):
        print(f"{p.name:28} {parse_now(read(at(p, NOW_FILE))).get('next step', '')[:80]}")


def cmd_id(name: str, kind: str) -> None:
    kind = kind.upper()
    if kind not in FILES:
        sys.exit("kind: D (decision) | N (need) | R (result) | Q (question)")
    print(gid(name, next_id(read(at(HUB / name, FILES[kind])), kind)))


def waiting_on_owner(ps: list):
    questions, answered, needs = [], [], []
    for p in ps:
        for q in p["records"]["Q"]:
            if q["done"]:
                continue
            (answered if q["answer"] else questions).append((p, q))
        for n in p["records"]["N"]:
            if open_today(n, dt.date.today().isoformat()) and owner().casefold() in n["fields"].get("owner", "").casefold():
                needs.append((p, n))
    return questions, answered, needs


def cmd_me() -> None:
    questions, answered, needs = waiting_on_owner([load(p) for p in projects()])
    print(f"── {len(questions)} question(s) for you to answer")
    for p, q in questions:
        print(f"  {p['name']}/{q['id']}  {q['title']}")
        if q["fields"].get("assumption"):
            print(f"      assumption: {q['fields']['assumption']}")
    print(f"── {len(needs)} need(s) owned by {owner()}")
    for p, n in needs:
        print(f"  {p['name']}/{n['id']}  {n['title']}")
    if answered:
        print(f"── {len(answered)} answered, waiting for an agent to apply them")


def check_issues() -> list:
    """(project, severity, message) with severity error|warning|info"""
    issues = []
    today = dt.date.today()
    for path in projects():
        name = path.name
        p = load(path)
        for kind, fn in FILES.items():
            file = at(path, fn)
            text = read(file)
            ids = [m[1] for line in text.splitlines() if (m := RE_ID.match(line))]
            dup = sorted({i for i in ids if ids.count(i) > 1})
            if dup:
                issues.append((name, "error", f"{file.name}: repeated IDs {', '.join(dup)}"))
            wrong = [i for i in ids if not i.startswith(kind)]
            if wrong:
                issues.append((name, "error", f"{file.name}: IDs of the wrong kind {', '.join(wrong)}"))
            loose = [l for l in text.splitlines() if re.match(r"^(## |- \[)", l) and not RE_ID.match(l)]
            if loose:
                issues.append((name, "warning", f"{file.name}: {len(loose)} line(s) out of format, e.g. {loose[0][:60]}"))
        for d in p["records"]["D"]:
            if not d["fields"].get("status"):
                issues.append((name, "warning", f"{d['id']} has no status"))
            if not d["fields"].get("decision"):
                issues.append((name, "warning", f"{d['id']} has no decision field"))
            elif bundled(d["fields"]):
                issues.append((name, "info", f"{d['id']} lists {bundled(d['fields'])} changes in one decision: {BUNDLE_HINT}"))
            if title_issue("D", d["title"]):
                issues.append((name, "info", f"{d['id']}: {title_issue('D', d['title'])}"))
        for r in p["records"]["R"]:
            if title_issue("R", r["title"]):
                issues.append((name, "info", f"{r['id']}: {title_issue('R', r['title'])}"))
            if not r["fields"].get("source"):
                issues.append((name, "warning", f"{r['id']} has no source"))
        for d in (rec for recs in p["records"].values() for rec in recs):
            f = d["fields"]
            if f.get("project") and f["project"] != name:
                issues.append((name, "error", f"{d['id']} declares project: {f['project']}, but lives in {name}/"))
            page = explanation_state(name, f)
            if page in ("missing", "draft"):
                issues.append((name, "warning", f"{d['id']} has high impact and its visual explanation is {page}"))
            if en("sentinel", f.get("summary", "")) == SUMMARY_NONE:
                issues.append((name, "info", f"{d['id']} has no plain-language summary"))
            if not is_sensitive(f) and RE_EMAIL.search("\n".join(d["raw"])):
                issues.append((name, "warning", f"{d['id']} quotes an email address: keep the link and mark `sensitive: yes`"))
        m = re.match(r"(\d{4}-\d{2}-\d{2})", p["now"].get("updated", ""))
        sess = session_files(path)
        now_name = at(path, NOW_FILE).name
        if m and sess:
            last_sess = sess[-1].name[:10]
            if last_sess > m[1]:
                issues.append((name, "warning", f"{now_name} ({m[1]}) is older than the last session ({last_sess})"))
        if m:
            try:
                age = (today - dt.date.fromisoformat(m[1])).days
                if age > 21:
                    issues.append((name, "info", f"{now_name} not updated for {age} days"))
            except ValueError:
                pass
        for f in (path / "viz").glob("*.html"):
            if not re.match(r"\d{4}-\d{2}-\d{2}_", f.name):
                issues.append((name, "warning", f"viz/{f.name} has no date prefix"))
        for f in sess:
            if not re.match(r"\d{4}-\d{2}-\d{2}_", f.name):
                issues.append((name, "warning", f"{f.parent.name}/{f.name} has no date prefix"))
        stray = [f.name for f in path.glob("*.html")]
        if stray:
            issues.append((name, "warning", f"HTML outside viz/: {', '.join(stray)}"))
    return issues


def cmd_check() -> None:
    iss = check_issues()
    if not iss:
        print("ok — no problems found")
        return
    for proj, sev, msg in iss:
        print(f"[{sev}] {proj}: {msg}")
    sys.exit(1 if any(s == "error" for _, s, _ in iss) else 0)


def compute_stats(days: int = 14) -> dict:
    cutoff = (dt.datetime.now() - dt.timedelta(days=days)).isoformat()
    sessions = {}
    for e in events():
        if e.get("t", "") < cutoff or not e.get("session"):
            continue
        s = sessions.setdefault(e["session"], {"project": e.get("project"), "agent": e.get("agent"),
                                               "work": False, "blocks": 0, "forced": False})
        if e.get("project"):
            s["project"] = e["project"]
        if e.get("ev") == "stop_block":
            s["blocks"] += 1
            s["work"] = True
        if e.get("ev") == "stop_ok":
            s["work"] = s["work"] or e.get("changed", 0) > 0
            s["forced"] = s["forced"] or (e.get("forced") and e.get("changed", 0) > 0)
    rows = {}
    for sid, s in sessions.items():
        if not s["project"]:
            continue
        logged = session_logged(s["project"], load_state(sid).get("file") or "")
        r = rows.setdefault(s["project"], {"conversations": 0, "with_work": 0, "logged": 0,
                                           "work_unlogged": 0, "reminders": 0, "ignored": 0})
        r["conversations"] += 1
        r["with_work"] += s["work"]
        r["logged"] += logged
        r["work_unlogged"] += s["work"] and not logged
        r["reminders"] += s["blocks"]
        r["ignored"] += bool(s["forced"])
    return {"days": days, "projects": rows}


def cmd_stats(days: str = "14") -> None:
    st = compute_stats(int(days))
    if not st["projects"]:
        print(f"no hook events in the last {st['days']} days (are the hooks installed? run `hub install`)")
        return
    print(f"last {st['days']} days — conversations started by the hooks")
    print(f"{'project':24} {'convs':>6} {'w/ work':>8} {'logged':>7} {'work unlogged':>13} {'reminders':>9} {'ignored':>8}")
    for proj, r in sorted(st["projects"].items()):
        print(f"{proj:24} {r['conversations']:>6} {r['with_work']:>8} {r['logged']:>7} "
              f"{r['work_unlogged']:>13} {r['reminders']:>9} {r['ignored']:>8}")

# ================================================================ dashboard

CSS = """
:root{--bg:#fafaf9;--fg:#1c1917;--mut:#78716c;--card:#fff;--line:#e7e5e4;--acc:#c2410c;--ok:#15803d;--chip:#f5f5f4;--warn:#a16207}
@media(prefers-color-scheme:dark){:root{--bg:#0c0a09;--fg:#e7e5e4;--mut:#a8a29e;--card:#1c1917;--line:#292524;--acc:#fb923c;--ok:#4ade80;--chip:#292524;--warn:#facc15}}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Inter",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:1100px;margin:0 auto;padding:28px 20px 80px}
header{display:flex;gap:16px;align-items:baseline;flex-wrap:wrap;margin-bottom:20px}
h1{font-size:22px;margin:0}h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut);margin:32px 0 10px}
h3{font-size:17px;margin:0}small,.mut{color:var(--mut)}a{color:inherit;text-decoration-color:var(--line);text-underline-offset:3px}a:hover{text-decoration-color:var(--acc)}
input{flex:1;min-width:220px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--fg);font:inherit}
.you{border:2px solid var(--acc);border-radius:12px;padding:14px 16px;background:var(--card)}
.you.empty{border-color:var(--ok)}
.item{padding:6px 0;border-top:1px solid var(--line)}.item:first-child{border-top:0}
.id{font:12px ui-monospace,Menlo,Consolas,monospace;background:var(--chip);padding:1px 6px;border-radius:5px;margin-right:6px;white-space:nowrap}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.next{margin:8px 0;padding:8px 10px;background:var(--chip);border-radius:8px}
.blk{color:var(--acc);font-weight:600}
.counts{display:flex;gap:10px;flex-wrap:wrap;font-size:13px;margin:6px 0}
.counts b.hot{color:var(--acc)}
details{margin-top:6px}summary{cursor:pointer;color:var(--mut);font-size:13px}
details ul{margin:4px 0 0;padding-left:18px}details li{margin:2px 0}
.tl .item{display:flex;gap:10px}.tl .d{font:12px ui-monospace,Menlo,Consolas,monospace;color:var(--mut);min-width:84px}
.tag{font-size:12px;color:var(--mut)}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{padding:5px 8px;border-top:1px solid var(--line);text-align:right}th{color:var(--mut);font-weight:500}td:first-child,th:first-child{text-align:left}
.sev-error{color:var(--acc)}.sev-warning{color:var(--warn)}
.hide{display:none!important}
"""

JS = """
const q=document.getElementById('q');
q.addEventListener('input',()=>{const t=q.value.toLowerCase();
document.querySelectorAll('[data-s]').forEach(e=>e.classList.toggle('hide',t&&!e.dataset.s.includes(t)));});
document.addEventListener('keydown',e=>{if(e.key==='/'&&document.activeElement!==q){e.preventDefault();q.focus();}});
"""


def e(s) -> str:
    return html.escape(str(s or ""))


def rel(p: Path) -> str:
    return e(p.relative_to(HUB).as_posix())


def ds(*parts) -> str:
    return e(" ".join(str(x or "") for x in parts).lower())


def li_list(items, fmt, n=8) -> str:
    if not items:
        return "<p class=mut>—</p>"
    return "<ul>" + "".join(fmt(i) for i in items[:n]) + "</ul>"


def _li_viz(v):
    return '<li><a href="%s">%s</a> <span class=tag>%s</span></li>' % (rel(v["file"]), e(v["title"]), e(v["date"]))


def _li_dec(d):
    return '<li><span class=id>%s</span>%s <span class=tag>%s</span><br><small>%s</small></li>' % (
        e(d["id"]), e(d["title"]), e(d["fields"].get("status", "")), e(d["fields"].get("decision", "")))


def _li_result(d):
    return '<li><span class=id>%s</span>%s: <b>%s</b></li>' % (e(d["id"]), e(d["title"]), e(d["fields"].get("value", "")))


def _li_need(n):
    return '<li><span class=id>%s</span>%s</li>' % (e(n["id"]), e(n["title"]))


def _li_sess(s):
    return '<li><a href="%s">%s</a> <span class=tag>%s · %s turns</span></li>' % (
        rel(s["file"]), e(s["title"]), e(s["agent"]), s["turns"])


def card(p: dict) -> str:
    now, name, path, recs = p["now"], p["name"], p["path"], p["records"]
    open_q = [q for q in recs["Q"] if not q["done"] and not q["answer"]]
    open_n = [n for n in recs["N"] if open_today(n, dt.date.today().isoformat())]
    blk = now.get("blocked by", "")
    blk_html = "<div class=blk>blocked: %s</div>" % e(blk) if not is_nothing(blk) else ""
    search = ds(name, now, [d["title"] for d in recs["D"]], [d["fields"].get("task") for d in recs["D"]])
    link = lambda fn: rel(at(path, fn))
    return f"""
<div class=card data-s="{search}">
  <h3><a href="{link(NOW_FILE)}">{e(name)}</a></h3>
  <small>{e(now.get('updated', ''))}</small>
  <div class=mut style="margin-top:6px">{e(now.get('goal', ''))}</div>
  <div class=next><b>next:</b> {e(now.get('next step', '—'))}<br><small>left off: {e(now.get('left off', ''))}</small></div>
  {blk_html}
  <div class=counts>
    <a href="{link(FILES['Q'])}"><b class="{'hot' if open_q else ''}">{len(open_q)}</b> questions</a>
    <a href="{link(FILES['N'])}"><b>{len(open_n)}</b> needs</a>
    <a href="{link(FILES['D'])}"><b>{len(recs['D'])}</b> decisions</a>
    <a href="{link(FILES['R'])}"><b>{len(recs['R'])}</b> results</a>
    <span><b>{len(p['viz'])}</b> viz</span>
  </div>
  <details open><summary>visualizations</summary>{li_list(p['viz'], _li_viz, 6)}</details>
  <details><summary>latest decisions</summary>{li_list(list(reversed(recs['D'])), _li_dec, 6)}</details>
  <details><summary>latest results</summary>{li_list(list(reversed(recs['R'])), _li_result, 6)}</details>
  <details><summary>open needs</summary>{li_list(open_n, _li_need)}</details>
  <details><summary>conversations</summary>{li_list(p['sess'], _li_sess, 6)}</details>
</div>"""


def stats_html() -> str:
    st = compute_stats(14)
    if not st["projects"]:
        return "<p class=mut>no hook events yet (install them with <code>hub install</code>)</p>"
    rows = "".join(
        f"<tr><td>{e(p)}</td><td>{r['conversations']}</td><td>{r['with_work']}</td><td>{r['logged']}</td>"
        f"<td class=\"{'sev-error' if r['work_unlogged'] else ''}\">{r['work_unlogged']}</td>"
        f"<td>{r['reminders']}</td><td>{r['ignored']}</td></tr>"
        for p, r in sorted(st["projects"].items()))
    return ("<div class=card><table><tr><th>project</th><th>conversations</th><th>with work</th><th>logged</th>"
            "<th>work without a log</th><th>hook reminders</th><th>reminders ignored</th></tr>"
            f"{rows}</table><small>last 14 days · source: hook events in .events.jsonl</small></div>")


def cmd_index(quiet=False) -> Path:
    ps = sorted((load(p) for p in projects()), key=lambda p: p["mtime"], reverse=True)
    questions, answered, needs = waiting_on_owner(ps)

    you = []
    for p, q in questions:
        assumption = q["fields"].get("assumption")
        sup = "<br><small>agent's assumption: %s</small>" % e(assumption) if assumption else ""
        you.append('<div class=item data-s="%s"><span class=id>%s · %s</span><a href="%s">%s</a>%s</div>'
                   % (ds(p["name"], q["title"]), e(p["name"]), e(q["id"]), rel(at(p["path"], FILES["Q"])), e(q["title"]), sup))
    for p, n in needs:
        you.append('<div class=item data-s="%s"><span class=id>%s · %s</span><a href="%s">%s</a></div>'
                   % (ds(p["name"], n["title"]), e(p["name"]), e(n["id"]), rel(at(p["path"], FILES["N"])), e(n["title"])))
    you_html = "".join(you) or "<div class=mut>nothing waiting on you ✓</div>"
    wait = "<p class=mut>%d answered, waiting for an agent to apply them.</p>" % len(answered) if answered else ""

    tl = []
    for p in ps:
        for s in p["sess"]:
            tl.append((s["date"], '<div class=item data-s="%s"><span class=d>%s</span><span><span class=id>%s</span>'
                       '<a href="%s">%s</a> <span class=tag>%s %s</span><br><small>%s</small></span></div>'
                       % (ds(p["name"], s["title"], s["task"], s["request"]), e(s["date"]), e(p["name"]),
                          rel(s["file"]), e(s["title"]), e(s["agent"]), e(s["task"]), e(s["request"]))))
        for d in p["records"]["D"]:
            tl.append((d["date"], '<div class=item data-s="%s"><span class=d>%s</span><span><span class=id>%s · %s</span>%s</span></div>'
                       % (ds(p["name"], d["title"], d["fields"].get("task")), e(d["date"]), e(p["name"]), e(d["id"]), e(d["title"]))))
        for v in p["viz"]:
            tl.append((v["date"], '<div class=item data-s="%s"><span class=d>%s</span><span><span class=id>%s · viz</span><a href="%s">%s</a></span></div>'
                       % (ds(p["name"], v["title"]), e(v["date"]), e(p["name"]), rel(v["file"]), e(v["title"]))))
    tl.sort(key=lambda t: t[0], reverse=True)

    issues = check_issues()
    iss_html = "".join('<div class=item><span class="id sev-%s">%s</span>%s: %s</div>' % (sev, sev, e(pr), e(msg))
                       for pr, sev, msg in issues) or "<div class=mut>no format problems</div>"

    now = dt.datetime.now().strftime("%Y-%m-%d %H:%M")
    doc = f"""<!DOCTYPE html><html lang=en><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Hub · projects</title><style>{CSS}</style></head><body><main>
<header><h1>Hub</h1><small>generated {now} · {len(ps)} projects</small><input id=q placeholder="filter (project, task, word…)  shortcut: /"></header>
<h2>Needs you</h2><div class="you{' empty' if not you else ''}">{you_html}</div>{wait}
<h2>Projects</h2><div class=grid>{''.join(card(p) for p in ps) or '<p class=mut>no projects — run <code>hub link name</code> inside the repo</p>'}</div>
<h2>Timeline</h2><div class="card tl">{''.join(h for _, h in tl[:60]) or '<p class=mut>—</p>'}</div>
<h2>Adherence (pilot)</h2>{stats_html()}
<h2>Record health</h2><div class=card>{iss_html}</div>
</main><script>{JS}</script></body></html>"""
    out = HUB / "index.html"
    HUB.mkdir(parents=True, exist_ok=True)
    out.write_text(doc, encoding="utf-8")
    if not quiet:
        print(out)
    return out


def cmd_open() -> None:
    import webbrowser
    webbrowser.open(cmd_index(quiet=True).resolve().as_uri())

# ================================================================ app: annotations, active project, snapshot


def author_en(value) -> str:
    """"dono"/"formiga" → "owner", "agente:x" → "agent:x"."""
    head, sep, rest = str(value).partition(":")
    return en("author", head) + sep + rest


def target_en(target) -> dict:
    if not isinstance(target, dict):
        return target
    out = {en("target", k): v for k, v in target.items()}
    if "type" in out:
        out["type"] = en("target_type", out["type"])
    return out


def annotation_en(rec: dict) -> dict:
    """An annotation line with English keys and values (v0.1 lines keep their order)."""
    out = {}
    for k, v in rec.items():
        key = en("annotation", k)
        if key == "type":
            v = en("annotation_type", v)
        elif key == "author":
            v = author_en(v)
        elif key == "target":
            v = target_en(v)
        out[key] = v
    return out


def is_human(author) -> bool:
    return author_en(author) == "owner"


def new_annotation_id() -> str:
    import secrets
    return "A-" + dt.datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)


def read_annotations(proj: str) -> list:
    out = []
    for f in both(HUB / proj, ANNOTATIONS):
        for line in read(f).splitlines():
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(rec, dict):
                out.append(annotation_en(rec))
    return out


def append_annotation(proj: str, rec: dict) -> dict:
    if not is_project(HUB / proj):
        sys.exit(f"project does not exist: {proj}")
    rec = {"id": new_annotation_id(), "t": dt.datetime.now().isoformat(timespec="seconds"), **rec}
    with (HUB / proj / ANNOTATIONS).open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return rec


def threads(proj: str) -> list:
    """Base annotations with replies and derived state (append-only lines → computed state)."""
    lines = read_annotations(proj)
    base = [a for a in lines if a.get("type") in BASE_TYPES and not a.get("parent")]
    by_parent = {}
    for a in lines:
        if a.get("parent"):
            by_parent.setdefault(a["parent"], []).append(a)
    out = []
    for b in base:
        kids = by_parent.get(b["id"], [])
        replies = [k for k in kids if k.get("type") == "reply"]
        promoted = any(k.get("type") == "promote" for k in kids)
        archived = any(k.get("type") == "archive" for k in kids)
        last = ([b] + replies)[-1]
        if archived:
            st = "archived"
        elif b.get("type") == "ask_agent" or promoted:
            st = "answered" if str(last.get("author", "")).startswith("agent") else "queued"
        elif b.get("type") == "later":
            st = "later"
        else:
            st = "note"
        out.append({**b, "replies": replies, "state": st, "promoted": promoted,
                    "last_t": last.get("t"), "last_author": last.get("author")})
    return out


def describe_target(target) -> str:
    target = target or {}
    k = target.get("type")
    if k == "item":
        return f"on {target.get('id')}"
    if k == "viz":
        return f"on the passage \"{(target.get('exact') or '')[:90]}\" of {target.get('file')}"
    if k == "session":
        return f"on the conversation {target.get('file')}"
    return "about the whole project"


def queue_text(proj: str) -> list:
    q = [t for t in threads(proj) if t["state"] == "queued"]
    if not q:
        return []
    lines = [f"[hub] Comments from {owner()} waiting for an answer ({len(q)}). Answer each with "
             f"`{cli_command()} reply {proj} <id> --author agent:<your-name> --text \"...\"` (the answer shows up in their app):"]
    for t in q[:10]:
        last_human = ([t] + [r for r in t["replies"] if is_human(r.get("author"))])[-1]
        text = " / ".join(x.strip() for x in str(last_human.get("text") or "").splitlines() if x.strip())
        lines.append(f"  {t['id']} ({describe_target(t.get('target'))}): {text[:400]}")
    return lines


def record_item(kind, rec, file, order, proj, commits, today) -> dict:
    fields = dict(rec["fields"])
    return {"id": rec["id"], "gid": gid(proj, rec["id"]), "kind": kind, "date": rec["date"], "title": rec["title"],
            "fields": fields, "status": fields.get("status", ""), "state": state(kind, rec), "file": file,
            "text": "\n".join(rec["raw"]), "order": order, "done": rec["done"], "answer": rec["answer"],
            "owner": fields.get("owner", ""), "project": fields.get("project") or proj,
            "project_explicit": bool(fields.get("project")), "sensitive": is_sensitive(fields),
            "expired": is_expired(rec, today), "overdue": overdue(rec, today), "commits": commits.get(rec["id"], []),
            "explain": {k: fields[k] for k in EXPLAIN if fields.get(k)},
            "explanation_state": explanation_state(proj, fields)}


def session_item(f: Path, order: int) -> dict:
    t = read(f)
    head, turns, cur = [], [], None
    in_head = True
    for line in t.splitlines():
        if line.startswith("## "):
            in_head = False
        if line.startswith("### "):
            cur = {"time": line[4:].strip(), "lines": []}
            turns.append(cur)
        elif cur is not None:
            if line.strip():
                cur["lines"].append(line)
        elif in_head:
            head.append(line)
    fields = {}
    for l in head:
        m = RE_KV.match(l)
        if m:
            fields[en("session", m[1].strip().lower())] = m[2].strip()
    return {"id": "S:" + f.name, "kind": "session", "date": f.name[:10], "title": parse_session(f)["title"],
            "fields": fields, "status": "", "state": "", "file": f"{f.parent.name}/{f.name}", "text": t,
            "order": order, "turns": [{"time": x["time"], "text": "\n".join(x["lines"])} for x in turns],
            "mtime": dt.datetime.fromtimestamp(f.stat().st_mtime).isoformat(timespec="seconds")}


SIGNAL_RANK = {"review": 0, "blocker": 1, "pending": 2, "context": 3}


def project_brief(now: dict, items: list, unlogged=()) -> dict:
    """Relates only explicit fields of the same project."""
    signals = []
    by_id = {item["id"]: item for item in items}

    def add(kind, title, reason, *sources):
        signals.append({"kind": kind, "title": title, "reason": reason, "sources": list(sources)})

    blocked = now.get("blocked by", "").strip()
    cited = set()
    if not is_nothing(blocked):
        for ident in dict.fromkeys(re.findall(r"\bN-\d+\b", blocked)):
            cited.add(ident)
            item = by_id.get(ident)
            if not item:
                add("review", f"Blocker {ident} has no record", f"NOW.md cites {ident}, which is not in this project.", NOW_FILE)
            elif item["done"]:
                add("review", f"{ident} is already resolved", f"NOW.md still cites {ident}. The need “{item['title']}” is marked done.", NOW_FILE, ident)
            else:
                add("blocker", item["title"], f"NOW.md records the blocker “{blocked}”.", NOW_FILE, ident)
        if not cited:
            add("blocker", blocked, "Blocker stated in the project's current state.", NOW_FILE)

    superseded = set()
    decisions = [i for i in items if i["kind"] == "decision" and i["state"] == "accepted"]
    for decision in decisions:
        for ident in dict.fromkeys(re.findall(r"\bD-\d+\b", decision["fields"].get("supersedes", ""))):
            previous = by_id.get(ident)
            if previous and ident != decision["id"]:
                superseded.add(ident)
                if previous.get("state") == "accepted":
                    add("review", "Two decisions are both accepted", f"{decision['id']} says it supersedes {ident}. Check which decision holds before applying it.", decision["id"], ident)

    for item in reversed(items):
        ident, fields = item["id"], item["fields"]
        if item.get("done") or ident in cited:
            continue
        page = item.get("explanation_state")
        if item["kind"] == "decision" and page in ("missing", "draft") and item.get("state") != "superseded":
            add("review", f"Visual explanation {'in draft' if page == 'draft' else 'missing'}: {item['title']}",
                f"{ident} has high impact. The page that shows the effect for the people who use it, the flow and the tests "
                f"{'still has sections to fill in' if page == 'draft' else 'does not exist'}.", ident)
        plan = fields.get("fallback")
        plan_text = f" If nobody answers: {plan}" if plan else ""
        if item.get("state") in ("proposed", "pending") and (item.get("expired") or item.get("overdue")):
            add("review", item["title"], f"{ident} is past its deadline ({fields.get('deadline') or fields.get('expires')})." + plan_text, ident)
        elif item.get("state") == "proposed" and item["kind"] == "decision":
            add("pending", item["title"], f"{ident} was proposed by {fields.get('agent') or 'an agent'} and waits for acceptance." + plan_text, ident)
        elif item["kind"] == "question" and not item.get("answer"):
            reason = [f"{ident} waits for an answer."]
            for key, label in (("assumption", "Assumption taken"), ("if wrong", "Impact if wrong")):
                if fields.get(key):
                    reason.append(f"{label}: {fields[key]}")
            add("pending", item["title"], " ".join(reason), ident)
        elif item["kind"] == "need":
            task = fields.get("blocks", "").strip()
            if not is_nothing(task):
                add("blocker", item["title"], f"{ident} is open and says it blocks “{task}”.", ident)
            elif (item.get("owner") or "").strip().casefold() == owner().casefold():
                add("pending", item["title"], f"{ident} is open and assigns the need to {owner()}.", ident)

    worked = [u for u in unlogged if u["worked"]]
    if worked:
        add("review", f"{len(worked)} conversation(s) changed files without a log",
            "The hook saw the conversation start and files change, but the log does not exist.", *[u["file"] or u["session"] for u in worked[:3]])
    if is_nothing(now.get("next step", "")):
        add("context", "Next step not recorded", "The next step in NOW.md is empty.", NOW_FILE)

    def latest(records):
        newest = max(records, key=lambda i: (i["date"], i["order"]), default=None)
        return newest["id"] if newest else None

    signals.sort(key=lambda s: SIGNAL_RANK[s["kind"]])
    return {"signals": signals, "decision": latest(i for i in decisions if i["id"] not in superseded),
            "result": latest(i for i in items if i["kind"] == "result")}


def project_snapshot(path: Path) -> dict:
    p = load(path)
    name, recs = p["name"], p["records"]
    items, n = [], 0
    commits, today = decision_commits(name), dt.date.today().isoformat()
    for letter in ("D", "R", "N", "Q"):
        file = at(path, FILES[letter]).name
        for rec in recs[letter]:
            n += 1
            items.append(record_item(KIND[letter], rec, file, n, name, commits, today))
    for f in session_files(path):
        n += 1
        items.append(session_item(f, n))
    for page in sorted(p["viz"], key=lambda v: v["file"]):
        v = page["file"]
        relative = v.relative_to(path / "viz").as_posix()
        n += 1
        items.append({"id": "V:" + relative, "kind": "viz", "date": page["date"], "title": page["title"],
                      "fields": {}, "status": "", "state": "", "file": "viz/" + relative, "path": str(v),
                      "text": "", "order": n,
                      "mtime": dt.datetime.fromtimestamp(v.stat().st_mtime).isoformat(timespec="seconds")})
    items.sort(key=lambda i: (i["date"], i["order"]))
    th = threads(name)
    unlogged = unlogged_sessions(name)
    return {"name": name, "path": str(path), "now": p["now"], "now_text": read(at(path, NOW_FILE)),
            "activity": dt.datetime.fromtimestamp(p["mtime"]).isoformat(timespec="seconds") if p["mtime"] else None,
            "items": items, "annotations": th, "overview": project_brief(p["now"], items, unlogged),
            "unlogged_sessions": unlogged,
            "agent_queue": [t["id"] for t in th if t["state"] == "queued"],
            "counts": {"decisions": len(recs["D"]), "results": len(recs["R"]),
                       "open_questions": sum(1 for q in recs["Q"] if not q["done"] and not q["answer"]),
                       "open_needs": sum(1 for x in recs["N"] if open_today(x, dt.date.today().isoformat())),
                       "viz": len(p["viz"]), "sessions": len(p["sess"])}}


def cmd_overview(args: list) -> None:
    import argparse
    parser = argparse.ArgumentParser(prog="hub overview", description="Signals and sources to guide a project review.")
    parser.add_argument("project", nargs="?", help="show every signal of this project")
    parser.add_argument("--json", action="store_true", help="print the full overviews as JSON")
    options = parser.parse_args(args)
    paths = projects()
    if options.project:
        paths = [path for path in paths if path.name == options.project]
        if not paths:
            sys.exit(f"project not found: {options.project}")

    def sort_key(project):
        signals = project["overview"]["signals"]
        return (min((SIGNAL_RANK[s["kind"]] for s in signals), default=len(SIGNAL_RANK)), project["name"])

    portfolio = sorted((project_snapshot(path) for path in paths), key=sort_key)
    if options.json:
        print(json.dumps([{"project": p["name"], "overview": p["overview"]} for p in portfolio], ensure_ascii=False))
        return
    if not portfolio:
        print("No projects. Run hub adopt in your working folder to start.")
        return

    labels = {"review": "Review", "blocker": "Blocker", "pending": "Pending", "context": "Context"}
    for index, project in enumerate(portfolio):
        if index:
            print()
        brief = project["overview"]
        signals = brief["signals"]
        print(project["name"])
        next_step = project["now"].get("next step", "").strip()
        if not is_nothing(next_step):
            print(f"  Next step · {next_step}")
        if not signals:
            print("  No signals under the overview rules.")
        for signal in signals if options.project else signals[:1]:
            print(f"  {labels[signal['kind']]} · {signal['title']}")
            print(f"    {signal['reason']}")
            print("    Sources · " + ", ".join(signal["sources"]))
        if options.project:
            titles = {item["id"]: item["title"] for item in project["items"]}
            for key, label in (("decision", "Decision"), ("result", "Result")):
                if brief[key]:
                    print(f"  {label} · {brief[key]} · {titles[brief[key]]}")
        elif len(signals) > 1:
            print(f"  See all {len(signals)} signals · hub overview {project['name']}")


def snapshot() -> dict:
    ps = [project_snapshot(path) for path in projects()]
    ps.sort(key=lambda x: x["activity"] or "", reverse=True)
    me = owner().casefold()
    # The owner observes decisions; only a question or the owner's own need asks something of them.
    waiting = [r for r in pending() if r["kind"] != "decision" and r["state"] != "answered"
               and (r["kind"] != "need" or me in r["accountable"].casefold())]
    return {
        "version": 3, "generated": dt.datetime.now().isoformat(timespec="seconds"), "hub": str(HUB),
        "owner": owner(), "active": active_project(), "projects": ps, "needs_you": waiting,
        "health": [{"project": a, "severity": b, "message": c} for a, b, c in check_issues()],
        "stats": compute_stats(14),
    }


def hidden_alias(parser, en_flag: str, **kw) -> None:
    """Adds the v0.1 Portuguese spelling of `--en_flag` as a flag that works but is not listed in --help."""
    import argparse
    for pt, new in PT["flag"].items():
        if new == en_flag:
            parser.add_argument("--" + pt, dest=en_flag.replace("-", "_"), help=argparse.SUPPRESS, **kw)


def read_text_arg(args) -> str:
    return sys.stdin.read().strip() if args.text == "-" else args.text


def cmd_app(argv: list) -> None:
    import argparse
    ap = argparse.ArgumentParser(prog="hub")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("annotate")
    a.add_argument("project")
    a.add_argument("--type", default="comment", choices=BASE_TYPES, type=lambda v: en("annotation_type", v))
    hidden_alias(a, "type", type=lambda v: en("annotation_type", v))
    a.add_argument("--text", help="'-' reads stdin")
    hidden_alias(a, "text")
    a.add_argument("--author", default="owner")
    hidden_alias(a, "author")
    g = a.add_mutually_exclusive_group()
    for flag in ("target-item", "target-viz", "target-session"):
        g.add_argument("--" + flag)
        hidden_alias(g, flag)
    for flag in ("exact", "prefix", "suffix"):
        a.add_argument("--" + flag, default="")
        hidden_alias(a, flag)
    r = sub.add_parser("reply")
    r.add_argument("project")
    r.add_argument("id")
    r.add_argument("--text")
    hidden_alias(r, "text")
    r.add_argument("--author", default="agent")
    hidden_alias(r, "author")
    for name in ("promote", "archive"):
        x = sub.add_parser(name)
        x.add_argument("project")
        x.add_argument("id")
    at_ = sub.add_parser("activate")
    at_.add_argument("project", nargs="?")
    at_.add_argument("--none", action="store_true")
    hidden_alias(at_, "none", action="store_true")
    sub.add_parser("annotations").add_argument("project")
    args = ap.parse_args(argv)
    if args.cmd in ("annotate", "reply") and args.text is None:
        ap.error("--text is required")

    if args.cmd == "annotate":
        if args.type not in BASE_TYPES:
            ap.error(f"--type: one of {', '.join(BASE_TYPES)}")
        if args.target_item:
            target = {"type": "item", "id": args.target_item}
        elif args.target_viz:
            target = {"type": "viz", "file": args.target_viz, "exact": args.exact, "prefix": args.prefix, "suffix": args.suffix}
        elif args.target_session:
            target = {"type": "session", "file": args.target_session}
        else:
            target = {"type": "project"}
        rec = append_annotation(args.project, {"author": author_en(args.author), "type": args.type, "target": target,
                                               "text": read_text_arg(args)})
    elif args.cmd == "reply":
        if args.id not in {t["id"] for t in threads(args.project)}:
            sys.exit(f"annotation not found: {args.id}")
        author = author_en(args.author)
        if author != "owner" and not author.startswith("agent"):
            author = "agent:" + author
        rec = append_annotation(args.project, {"author": author, "type": "reply", "parent": args.id,
                                               "text": read_text_arg(args)})
    elif args.cmd in ("promote", "archive"):
        if args.id not in {t["id"] for t in threads(args.project)}:
            sys.exit(f"annotation not found: {args.id}")
        rec = append_annotation(args.project, {"author": "owner", "type": args.cmd, "parent": args.id})
    elif args.cmd == "activate":
        if args.none or not args.project:
            for f in both(HUB, ".active"):
                f.unlink()
            rec = {"active": None}
        else:
            if not is_project(HUB / args.project):
                sys.exit(f"project does not exist: {args.project}")
            HUB.mkdir(parents=True, exist_ok=True)
            ACTIVE.write_text(args.project + "\n", encoding="utf-8")
            for f in both(HUB, ".active"):
                if f != ACTIVE:
                    f.unlink()
            rec = {"active": args.project}
    else:
        rec = threads(args.project)
    print(json.dumps(rec, ensure_ascii=False))

# ================================================================ record / status / show / config / inbox

# `hub record` flags: every writable field plus the needs head line, spelled with "-" (`--if-wrong`).
RECORD_FLAGS = [f.replace(" ", "-") for f in FIELD_ORDER if f not in ("project", "origin")] + ["owner", "blocks"]


def cmd_record(argv: list) -> None:
    import argparse
    ap = argparse.ArgumentParser(prog="hub record", description="Writes a record with an explicit project and a free ID.")
    ap.add_argument("project")
    ap.add_argument("kind", choices=list("DNRQdnrq"))
    ap.add_argument("--title", required=False)
    ap.add_argument("--titulo", dest="title", help=argparse.SUPPRESS)
    for flag in RECORD_FLAGS:
        kw = {"action": "store_true"} if flag == "sensitive" else {}
        ap.add_argument("--" + flag, **kw, **({"help": "mark the record as sensitive (the app hides its body)"} if kw else {}))
        for pt, new in PT["field"].items():
            if new == flag.replace("-", " ") and pt != new:
                spelled = fold(pt).replace(" ", "-")
                if spelled != flag:
                    ap.add_argument("--" + spelled, dest=flag.replace("-", "_"), help=argparse.SUPPRESS, **kw)
    args = vars(ap.parse_args(argv))
    if not args.get("title"):
        ap.error("--title is required")
    proj, kind, title = args.pop("project"), args.pop("kind"), args.pop("title")
    fields = {input_key(k): v for k, v in args.items()}
    print(json.dumps(add_record(proj, kind, title, fields, status_ok=True), ensure_ascii=False))


def cmd_config(argv: list) -> None:
    if len(argv) >= 2:
        data = config()
        data[en("config", argv[0])] = " ".join(argv[1:])
        HUB.mkdir(parents=True, exist_ok=True)
        CONFIG.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({**config(), "effective_owner": owner(), "effective_inbox": str(inbox_dir())}, ensure_ascii=False))

# ================================================================ MCP server (stdio, one JSON-RPC message per line)

MCP_VERSIONS = ("2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26")
MCP_INFO = {"name": "hub", "title": "Agent Hub", "version": "0.2.0"}
MCP_STR = {"type": "string"}
MCP_TOOLS = [
    {"name": "record_decision", "title": "Record decision",
     "description": ("Writes a decision to the hub project. It starts as 'proposed' until the owner accepts it. "
                     "Always give the why; if you do not know it, leave it empty and the hub writes "
                     f"'{WHY_NONE}'. Source is a link (commit, task, email), never the content. Set sensitive "
                     "when it touches personal data, a client or money. One choice the owner could undo on its own per "
                     "decision; how it was carried out goes in record_result. " + WRITING_GUIDANCE),
     "inputSchema": {"type": "object", "additionalProperties": False, "required": ["project", "title", "decision"],
                     "properties": {"project": {**MCP_STR, "description": "project slug in the hub"},
                                    "title": {**MCP_STR, "description": "the choice, opening with its verb, under 80 characters"},
                                    "decision": {**MCP_STR, "description": "how it is done; separate items with '; '"},
                                    "summary": {**MCP_STR, "description": "one jargon-free sentence: what changes for the people who use it"},
                                    "impact": {"type": "string", "enum": list(IMPACTS),
                                               "description": "high = architecture, user flow, data or API; creates an HTML page to fill in"},
                                    "why": MCP_STR, "alternatives": MCP_STR, "assumptions": MCP_STR,
                                    "source": {**MCP_STR, "description": "link to a commit, task or email"},
                                    "deadline": {**MCP_STR, "description": "YYYY-MM-DD by which the owner should answer"},
                                    "fallback": {**MCP_STR, "description": "what the agent will do if nobody answers"},
                                    "accountable": {**MCP_STR, "description": "who answers for the decision"},
                                    "agent": {**MCP_STR, "description": "which agent decided"},
                                    "task": MCP_STR, "context": MCP_STR, "expires": MCP_STR,
                                    "sensitive": {"type": "boolean"}}},
     "outputSchema": {"type": "object", "required": ["gid", "state"],
                      "properties": {"gid": MCP_STR, "id": MCP_STR, "project": MCP_STR, "file": MCP_STR, "state": MCP_STR,
                                     "explanation": MCP_STR, "next": MCP_STR, "warning": MCP_STR}},
     "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False}},
    {"name": "record_result", "title": "Record result",
     "description": ("Writes a result (a number, a finding, a generated file) and links it to the decision it "
                     "answers. A decision with no result shows as pending. Open the value with what someone saw "
                     "happen; put counts and commands in source, as a link, never the content. " + WRITING_GUIDANCE),
     "inputSchema": {"type": "object", "additionalProperties": False, "required": ["project", "title", "value"],
                     "properties": {"project": {**MCP_STR, "description": "project slug in the hub"},
                                    "title": {**MCP_STR, "description": "what was observed, with a past verb that says how it went"},
                                    "value": {**MCP_STR, "description": "what was obtained"},
                                    "refers_to": {**MCP_STR, "description": "the decision this result answers, as D-004"},
                                    "source": {**MCP_STR, "description": "command, commit or file that produced it"},
                                    "summary": MCP_STR, "agent": MCP_STR, "task": MCP_STR,
                                    "sensitive": {"type": "boolean"}}},
     "outputSchema": {"type": "object", "required": ["gid", "state"],
                      "properties": {"gid": MCP_STR, "id": MCP_STR, "project": MCP_STR, "file": MCP_STR, "state": MCP_STR}},
     "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False}},
    {"name": "list_pending", "title": "List pending items",
     "description": ("Lists what waits for an answer: proposed or pending decisions, open questions and needs, "
                     "with deadline and the fallback plan. Use it at the start of a session."),
     "inputSchema": {"type": "object", "additionalProperties": False,
                     "properties": {"project": {**MCP_STR, "description": "omit for every project"}}},
     "outputSchema": {"type": "object", "required": ["pending"],
                      "properties": {"pending": {"type": "array", "items": {"type": "object"}}}},
     "annotations": {"readOnlyHint": True}},
]


def mcp_call(name: str, args: dict) -> dict:
    if not isinstance(args, dict) or not all(isinstance(v, (str, bool)) for v in args.values()):
        raise SystemExit("arguments must be strings (sensitive may be a boolean)")
    args = {input_key(k): v for k, v in args.items()}
    if name == "record_decision":
        proj, title = args.pop("project", ""), args.pop("title", "")
        return add_record(proj, "D", title, args)
    if name == "record_result":
        proj, title = args.pop("project", ""), args.pop("title", "")
        return add_record(proj, "R", title, args)
    if args.get("project") and not is_project(HUB / args["project"]):
        raise SystemExit(f"project does not exist: {args['project']}")
    return {"pending": pending(args.get("project") or None)}


def mcp_handle(msg: dict):
    method, params, mid = msg.get("method"), msg.get("params") or {}, msg.get("id")
    caps = {"tools": {"listChanged": False}}
    if method == "server/discover":
        result = {"supportedVersions": list(MCP_VERSIONS), "capabilities": caps, "serverInfo": MCP_INFO,
                  "instructions": "Record decisions with record_decision and their results with record_result; read list_pending when you start."}
    elif method == "initialize":  # clients older than 2026-07-28
        asked = params.get("protocolVersion")
        result = {"protocolVersion": asked if asked in MCP_VERSIONS else MCP_VERSIONS[0],
                  "capabilities": caps, "serverInfo": MCP_INFO}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": MCP_TOOLS, "ttlMs": 3_600_000, "cacheScope": "public"}
    elif method == "tools/call":
        name = en("mcp_tool", params.get("name") or "")  # clients that cached the v0.1 names keep working
        if name not in {t["name"] for t in MCP_TOOLS}:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32602, "message": f"unknown tool: {params.get('name')}"}}
        try:
            data = mcp_call(name, params.get("arguments") or {})
            result = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}],
                      "structuredContent": data, "isError": False}
        except SystemExit as exc:
            result = {"content": [{"type": "text", "text": str(exc)}], "isError": True}
        except Exception as exc:
            result = {"content": [{"type": "text", "text": f"internal error: {type(exc).__name__}: {exc}"[:300]}], "isError": True}
    elif mid is None:
        return None  # notification (e.g. notifications/initialized)
    else:
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"unknown method: {method}"}}
    if mid is None:
        return None
    return {"jsonrpc": "2.0", "id": mid, "result": {"resultType": "complete", **result}}


def cmd_mcp() -> None:
    """MCP server over stdio: each line is one JSON-RPC message. No state between calls."""
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            reply = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "invalid JSON"}}
        else:
            reply = mcp_handle(msg) if isinstance(msg, dict) else None
        if reply is not None:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()

# ================================================================ agent onboarding: hub info / hub adopt


def repo_block(proj: str) -> str:
    """The one instruction block: it lives in AGENTS.md; CLAUDE.md only imports AGENTS.md."""
    return f"""{REPO_MARK} (managed by `hub adopt`; do not edit by hand) -->
## Traceability hub
This repository belongs to hub project `{proj}` ({HUB / proj}). Record there, when it happens, what was
decided, what is missing, what was obtained and what only the owner can answer.

- Record decisions with `hub record {proj} D --title "…"` and the results that answer them with
  `hub record {proj} R --title "…" --value "…" --refers-to D-004` (MCP tools `record_decision`, `record_result`).
  A decision with no result yet shows as pending. The command picks the ID and writes `project: {proj}` in the
  record. Outside this project, cite IDs as `{proj}/D-004`.
- Something only the owner can answer is a question (`Q`) with `--assumptions` and `--fallback`. The app lists only
  questions as asks for the owner; decisions are shown, never queued for approval.
  Something missing (access, data, a person) is a need (`N`); needs show only on the day they are recorded.
- Keep each field to one or two short sentences. Separate list items with "; " so the app shows them as bullets.
- A decision title is the choice that was made, one choice per decision. A result opens with what someone saw
  happen; counts and commands go in `--source`. Leave `--summary` out when it only repeats the title.
- When later work makes a decision's title or summary untrue, record a new decision with `--supersedes D-0xx`
  so the screen never shows a stale choice.
- Write for someone who has not read the code: start with the effect on the people who use it, explain each
  technical term and say where the problem came from. In a decision, `--summary` is one such sentence; then come
  `--decision` and `--why`, and when there are any, `--alternatives`, `--assumptions`, `--source` (link to a commit,
  task or email), `--deadline`, `--fallback` and `--accountable`.
- A decision is one choice someone could undo on its own: could the owner keep it and drop the rest? How it was
  carried out (files, fixes, tweaks, tests) is results with `--refers-to`, not new decisions. In repos with pull
  requests, one PR carries one decision by default (PR link in `--source`); a choice bigger than one PR stays one
  decision with each PR as a result.
- A big decision (architecture, user flow, data, API, migration) takes `--impact high`. The hub creates a page in
  `viz/` with before/after for the people who use it, the flow as a diagram, the effect on the system, the tests and
  how to undo it. Fill in every section and delete the draft line before you finish. Keep its structure (numbered
  flow, before/after, pass/pending pills); other pages in `viz/` reuse its `<style>`, and a design skill if you have one.
- Records are read as a list, so sibling items must be predictable (skill `readable-records`): a decision title
  opens with the verb of the choice ("Show open questions as one line"), a result title with what was observed and
  a past verb ("Today showed each result under its decision"); the words that tell an item apart come first, never
  "Decided to", "The agent" or the project name; titles stay under 80 characters; sibling results share one shape
  and one word per concept; detail varies only where the data does; the verb carries the verdict (passed, failed).
- If nobody stated the reason, write literally "{WHY_NONE}". Never invent a reason or a source.
- An agent's decision starts as `proposed`. Only the owner changes it to `accepted`. The other statuses are
  `pending`, `unverified` and `superseded by D-0xx`.
- Privacy: keep only the link to the content (email, document, conversation), never a copy of it.
  Use `--sensitive` when the record touches personal data, a client or money.
- A commit that applies a decision ends its message with the line `Decision: {proj}/D-004`.
- At the start of the conversation, read what is pending in the `[hub]` lines. If a deadline passed, apply the
  fallback and record what you did.
- Conversation log: the path comes in the `[hub]` lines. {LOG_GUIDANCE}
- The owner's comments arrive as `[hub]` lines. Answer with `hub reply {proj} <A-id> --text "…"`.
- Full formats: {HUB / 'PROTOCOL.md'}. To recall all of this: `hub info`.
{MARK_END}"""


def hooks_installed() -> dict:
    home = Path.home()
    return {agent: bool(HOOK_RE.search(read(home / path)))
            for agent, path in (("claude", ".claude/settings.json"), ("codex", ".codex/hooks.json"))}


def cmd_info() -> None:
    cwd = Path.cwd()
    proj, root = find_project(cwd)
    hk = hooks_installed()
    cli = cli_command()
    suggestion = slugify(cwd.name) or "my-project"
    linked = proj and root is not None
    who = owner()
    print(f"""HUB — instructions for the agent (read everything and run the steps)

What it is: ~/hub keeps, per project, what agents decide, need, obtain and ask, so the next conversation (yours
or another agent's) picks up where this one stopped and {who} understands what was done. The owner reads it all
in an app (Agent Hub) and a dashboard, and can comment on any item; the comments come back to you.

State detected now:
  current folder ..... {cwd}
  hub project ........ {proj or '(none)'}{'  (via .hub in ' + str(root) + ')' if linked else ('  (active project from the app, folder without .hub)' if proj else '')}
  hooks .............. Claude Code: {'ok' if hk['claude'] else 'NOT installed'} · Codex: {'ok' if hk['codex'] else 'NOT installed'}
  CLI ................ {cli}   (or `hub`, if it is on PATH)

STEPS
1. Link this folder to a project (if it is not linked yet):
     {cli} adopt {proj or suggestion}
   This creates .hub here, creates {HUB}/<project>/ if missing and adds a short block to this repository's
   AGENTS.md/CLAUDE.md (that is how "your .md" starts using the hub). If the suggested name makes no sense,
   pick another short kebab-case one. Do not edit those blocks by hand.
2. Read {HUB / 'PROTOCOL.md'} (the format of each file). It is short.
3. Seed the hub with what you ALREADY know from this conversation (only what was actually said or done):
     - rewrite {HUB}/<project>/NOW.md (goal, left off, next step, blocked by)
     - decisions already made here: {cli} record <project> D --title … --decision … --why … --alternatives …
     - results obtained:            {cli} record <project> R --title … --value … --source … --refers-to D-0xx
     - what only {who} can settle:  {cli} record <project> D --title … --assumptions … --fallback … --deadline …
     - unknown reason → leave out --why; the hub writes "{WHY_NONE}"
     - create this conversation's log in sessions/YYYY-MM-DD_<agent>-adoption.md with what was done so far
   The command picks the ID and writes `project:`; agents without hooks use the MCP server (`{cli} mcp`).
4. From now on, record things when they happen. {LOG_GUIDANCE}
   HTML visualizations go only in {HUB}/<project>/viz/.
5. If the stop hook asks for a log entry, use exactly the log path it gives.
6. Answer {who} in one line: project linked, how many records you created (IDs) and what is still open.
""" + ("" if all(hk.values()) else
       "\nNOTE: hooks missing → ask the owner to run `hub install`. The hub works without hooks, but context is\n"
       "not loaded by itself in new conversations (run `hub context` at the start in that case).\n"))


def upsert_repo_block(text: str, new: str) -> str:
    if REPO_MARK in text:
        return re.sub(re.escape(REPO_MARK) + r".*?" + re.escape(MARK_END), lambda _: new, text, flags=re.S)
    return (text.rstrip() + "\n\n" if text.strip() else "") + new + "\n"


def cmd_adopt(name: str) -> None:
    slug = cmd_new(name, quiet=True)
    cwd = Path.cwd()
    (cwd / ".hub").write_text(slug + "\n", encoding="utf-8")
    remember_root(slug, cwd)
    done = []
    agents, claude = cwd / "AGENTS.md", cwd / "CLAUDE.md"
    text = read(agents)
    text2 = upsert_repo_block(text, repo_block(slug))
    if text2 != text:
        agents.write_text(text2, encoding="utf-8")
        done.append(agents.name)
    # Claude Code reads CLAUDE.md; the import avoids two copies of the instructions.
    text = read(claude)
    text2 = re.sub(re.escape(REPO_MARK) + r".*?" + re.escape(MARK_END) + r"\n?", "", text, flags=re.S)
    if not re.search(r"(?m)^@AGENTS\.md\s*$", text2):
        text2 = "@AGENTS.md\n" + ("\n" + text2.lstrip() if text2.strip() else "")
    if text2 != text:
        claude.write_text(text2, encoding="utf-8")
        done.append(claude.name)
    print(json.dumps({"project": slug, "project_dir": str(HUB / slug), ".hub": str(cwd / ".hub"),
                      "updated_files": done,
                      "next": f"read {HUB / 'PROTOCOL.md'} and seed NOW.md/decisions.md with what you already know"},
                     ensure_ascii=False, indent=2))

# ================================================================ install


def block() -> str:
    return f"""{MARK} (managed by `hub install`; edit {HUB / 'PROTOCOL.md'}, not this block) -->
## Traceability hub
When the conversation context has `[hub]` lines, this conversation belongs to a hub project: record in it what is decided, needed, obtained or asked, when it happens, following {HUB / 'PROTOCOL.md'}. HTML visualizations go only in `{HUB / '<project>' / 'viz'}/`. Without `[hub]` lines, ignore the hub.
In every conversation, with or without the hub, write anything people skim as a list (hub records, log lines, commit messages, PR titles, session titles, summaries, dashboard cards) with the skill `readable-records`: verb first, the words that tell items apart first, one shape per kind, the verdict in the verb.
{MARK_END}"""


def backup(path: Path) -> None:
    if path.exists():
        shutil.copy2(path, path.with_name(path.name + ".bak-hub"))


def upsert_block(path: Path, dry: bool) -> str:
    text = read(path)
    new = block()
    if MARK in text:
        text2 = re.sub(re.escape(MARK) + r".*?" + re.escape(MARK_END), lambda _: new, text, flags=re.S)
        action = "updated"
    else:
        text2 = (text.rstrip() + "\n\n" if text.strip() else "") + new + "\n"
        action = "added"
    if not dry and text2 != text:
        path.parent.mkdir(parents=True, exist_ok=True)
        backup(path)
        path.write_text(text2, encoding="utf-8")
    return f"{action} protocol block in {path}"


def hook_cmd(kind: str, agent: str) -> str:
    return f"{cli_command()} hook {kind} {agent}"


def merge_hooks(hooks: dict, agent: str) -> None:
    """Removes the hub's old hooks and adds the current ones; other tools' hooks stay untouched."""
    for event, kind in (("SessionStart", "start"), ("Stop", "stop")):
        groups = hooks.setdefault(event, [])
        groups[:] = [g for g in groups if not any(HOOK_RE.search(h.get("command", "")) for h in g.get("hooks", []))]
        groups.append({"hooks": [{"type": "command", "command": hook_cmd(kind, agent), "timeout": 15}]})


def json_settings(path: Path, agent: str, dry: bool, add_dir: bool) -> str:
    try:
        data = json.loads(read(path) or "{}")
    except json.JSONDecodeError:
        return f"SKIPPED {path} (invalid JSON) — configure the hooks by hand (see README.md)"
    before = json.dumps(data, sort_keys=True)
    if add_dir:
        dirs = data.setdefault("permissions", {}).setdefault("additionalDirectories", [])
        if str(HUB) not in dirs:
            dirs.append(str(HUB))
    merge_hooks(data.setdefault("hooks", {}), agent)
    if json.dumps(data, sort_keys=True) == before:
        return f"{path}: already configured"
    if not dry:
        path.parent.mkdir(parents=True, exist_ok=True)
        backup(path)
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return f"{path}: SessionStart/Stop hooks" + (" + additionalDirectories" if add_dir else "")


def toml_str(value) -> str:
    """TOML basic string (JSON escaping is valid TOML), so Windows backslashes survive."""
    return json.dumps(str(value), ensure_ascii=False)


def codex_config(dry: bool) -> str:
    path = Path.home() / ".codex" / "config.toml"
    text = read(path)
    if str(HUB) in text or toml_str(HUB) in text:
        return f"{path}: {HUB} already in writable_roots"
    if "writable_roots" in text:
        return f"SKIPPED {path}: writable_roots already exists — add {toml_str(HUB)} to the list by hand"
    line = f"writable_roots = [{toml_str(HUB)}]"
    if "[sandbox_workspace_write]" in text:
        text2 = text.replace("[sandbox_workspace_write]", "[sandbox_workspace_write]\n" + line, 1)
    else:
        text2 = (text.rstrip() + "\n\n" if text.strip() else "") + "[sandbox_workspace_write]\n" + line + "\n"
    if not dry:
        path.parent.mkdir(parents=True, exist_ok=True)
        backup(path)
        path.write_text(text2, encoding="utf-8")
    return f"{path}: writable_roots += {HUB}"


def mcp_install(dry: bool) -> list:
    """Registers `hub mcp` in Claude Code (user scope) and in Codex."""
    out = []
    cmd = [sys.executable, str(HUB / "hub.py"), "mcp"]
    claude = shutil.which("claude")
    if claude:
        listed = subprocess.run([claude, "mcp", "get", "hub"], capture_output=True, text=True, timeout=20)
        if listed.returncode == 0:
            out.append("Claude Code: MCP server `hub` already registered")
        elif not dry:
            res = subprocess.run([claude, "mcp", "add", "--scope", "user", "hub", "--", *cmd],
                                 capture_output=True, text=True, timeout=20)
            out.append("Claude Code: MCP server `hub` registered" if res.returncode == 0
                       else f"Claude Code: could not register MCP ({res.stderr.strip()[:120]})")
        else:
            out.append("Claude Code: would register the MCP server `hub`")
    else:
        out.append("Claude Code not found. To register by hand: claude mcp add --scope user hub -- "
                   + " ".join(quote(c) if " " in c else c for c in cmd))
    path = Path.home() / ".codex" / "config.toml"
    text = read(path)
    if "[mcp_servers.hub]" in text:
        out.append(f"{path}: MCP server `hub` already present")
    else:
        if not dry:
            path.parent.mkdir(parents=True, exist_ok=True)
            backup(path)
            path.write_text((text.rstrip() + "\n\n" if text.strip() else "")
                            + f"[mcp_servers.hub]\ncommand = {toml_str(cmd[0])}\nargs = [{toml_str(cmd[1])}, \"mcp\"]\n",
                            encoding="utf-8")
        out.append(f"{path}: MCP server `hub`")
    return out


def install_command(dry: bool) -> list:
    """`hub` on PATH: a symlink on macOS/Linux, a `hub.cmd` shim on Windows, both in ~/.local/bin."""
    folder = Path.home() / ".local" / "bin"
    target = HUB / "hub.py"
    if os.name == "nt":
        shim = folder / "hub.cmd"
        if not dry:
            folder.mkdir(parents=True, exist_ok=True)
            shim.write_bytes(f'@echo off\r\n"{sys.executable}" "{target}" %*\r\n'.encode("utf-8"))
        log = [f"command: {shim} -> {target}"]
    else:
        link = folder / "hub"
        if not dry:
            target.chmod(0o755)
            folder.mkdir(parents=True, exist_ok=True)
            if link.is_symlink() or link.exists():
                link.unlink()
            link.symlink_to(target)
        log = [f"command: {link} -> {target}"]
    on_path = {os.path.normcase(os.path.abspath(os.path.expanduser(p))) for p in os.environ.get("PATH", "").split(os.pathsep) if p}
    if os.path.normcase(str(folder)) not in on_path:
        if os.name == "nt":
            log.append(f"! {folder} is not on PATH. In PowerShell:\n"
                       f"  [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ';{folder}', 'User')\n"
                       "  then open a new terminal")
        else:
            rc = "~/.zshrc" if "zsh" in os.environ.get("SHELL", "") else "~/.bashrc" if "bash" in os.environ.get("SHELL", "") else "~/.profile"
            log.append(f"! {folder} is not on PATH:\n  echo 'export PATH=\"$HOME/.local/bin:$PATH\"' >> {rc} && source {rc}")
    return log


OWN_FILES = ("hub.py", "PROTOCOL.md", "README.md", "architecture.html", "explanation-template.html")


def install_skills(dry: bool) -> list:
    """The hub's skills, global for every agent: a copy in ~/.agents/skills, linked from Claude Code and Codex."""
    log = []
    for skill in sorted((SRC / "skills").glob("*/SKILL.md")):
        name = skill.parent.name
        shared = Path.home() / ".agents" / "skills" / name
        if not dry:
            if shared.exists() and not shared.is_symlink():
                shutil.rmtree(shared)
            shared.parent.mkdir(parents=True, exist_ok=True)
            shutil.copytree(skill.parent, shared, dirs_exist_ok=True)
        for agent in (".claude", ".codex"):
            link = Path.home() / agent / "skills" / name
            if not dry and not (link.is_symlink() and link.resolve() == shared.resolve()):
                if link.is_symlink() or link.is_file():
                    link.unlink()
                elif link.exists():
                    shutil.rmtree(link)
                link.parent.mkdir(parents=True, exist_ok=True)
                link.symlink_to(shared, target_is_directory=True)
        log.append(f"skill {name}: {shared} (linked in ~/.claude/skills and ~/.codex/skills)")
    return log


def cmd_install(dry: bool) -> None:
    log = []
    same_dir = HUB.exists() and SRC == HUB.resolve()
    if not same_dir:
        if not dry:
            HUB.mkdir(parents=True, exist_ok=True)
            for name in OWN_FILES:
                if (SRC / name).exists():
                    shutil.copy2(SRC / name, HUB / name)
            if (HUB / "_template").exists():
                shutil.rmtree(HUB / "_template")
            shutil.copytree(SRC / "_template", HUB / "_template")
            if (SRC / "skills").exists():
                shutil.copytree(SRC / "skills", HUB / "skills", dirs_exist_ok=True)
            for p in SRC.iterdir():
                if p.is_dir() and not p.name.startswith((".", "_")) and is_project(p) and not (HUB / p.name).exists():
                    shutil.copytree(p, HUB / p.name)
        log.append(f"files copied to {HUB} (existing projects are not touched)")
    for name in OWN_FILES:  # v0.1 names of the hub's own files
        old = HUB / LEGACY.get(name, name)
        if old.name != name and old.exists() and (dry or (HUB / name).exists()):
            if not dry:
                old.unlink()
            log.append(f"removed {old.name} (replaced by {name})")
    log += install_command(dry)
    log += install_skills(dry)
    home = Path.home()
    log.append(upsert_block(home / ".claude" / "CLAUDE.md", dry))
    log.append(upsert_block(home / ".codex" / "AGENTS.md", dry))
    log.append(json_settings(home / ".claude" / "settings.json", "claude", dry, add_dir=True))
    log.append(json_settings(home / ".codex" / "hooks.json", "codex", dry, add_dir=False))
    log.append(codex_config(dry))
    log += mcp_install(dry)
    if not dry:
        cmd_index(quiet=True)
        log.append(f"dashboard: {HUB / 'index.html'}")
    print(("[dry-run] nothing was written\n" if dry else "") + "\n".join(f"• {l}" for l in log))
    print("\nCodex: open codex and run /hooks to review and trust the 2 new hooks (untrusted hooks are ignored).")
    if "owner" not in config():
        print("\nSet who answers for the hub: hub config owner <your name>  (their questions and needs show up on Today)")
    steps, _ = migration_plan()
    if steps:
        print(f"\nThis hub still uses v0.1 (Portuguese) names in {len(steps)} place(s). They keep working.\n"
              "To convert them: hub migrate --dry-run (preview), then hub migrate (makes a full backup first).")

# ================================================================ migrate v0.1 (Portuguese) → v0.2 (English)


def read_exact(path: Path):
    """Text with its original line endings, or None when the file is not UTF-8."""
    try:
        return path.read_bytes().decode("utf-8")
    except (OSError, UnicodeDecodeError):
        return None


def map_lines(text: str, fix) -> str:
    out = []
    for line in text.splitlines(keepends=True):
        body = line.rstrip("\r\n")
        out.append(fix(body) + line[len(body):])
    return "".join(out)


RE_KV_PARTS = re.compile(r"^(\s*- )([^:]+)(:\s*)(.*)$")


def heading_en(line: str):
    for old, new in PT["heading"].items():
        if line.startswith(old):
            return new + line[len(old):]
    return PT["line"].get(line.strip(), line) if line.strip() in PT["line"] else None


def value_en(key: str, value: str) -> str:
    if key == "status":
        word, rest = lead(value, STATUS_WORDS)
        return word + rest if word else value
    if key == "impact" and is_pt("impact", value):
        return en("impact", value)
    if key == "sensitive" and is_pt("bool", value):
        return en("bool", value)
    if key == "origin":
        first, sep, rest = value.partition("/")
        return en("origin", first) + sep + rest if sep else value
    if key == "session":
        return path_en(value)
    return en("sentinel", value) if is_pt("sentinel", value) else value


def records_en(text: str) -> str:
    """decisions/needs/results/questions: field keys, head-line keys, statuses, sentinels, template lines."""
    inside = False

    def fix(line):
        nonlocal inside
        if RE_HEAD.match(line):
            inside = True
            return line
        m = RE_LINE.match(line)
        if m:
            inside = True
            parts = m[4].split(" — ")
            for i, part in enumerate(parts[1:], 1):
                k, sep, v = part.partition(":")
                word, rest = lead(part, RESOLVED_WORDS)
                if sep and is_pt("field", k):
                    parts[i] = en("field", k) + sep + v
                elif word:
                    parts[i] = word + rest
            return line[:m.start(4)] + " — ".join(parts) + line[m.end(4):]
        heading = heading_en(line)
        if heading is not None:
            return heading
        if line.startswith("#"):
            inside = False
            return line
        kv = RE_KV_PARTS.match(line)
        if inside and kv:
            key = en("field", kv[2].strip()) if is_pt("field", kv[2].strip()) else kv[2]
            return kv[1] + key + kv[3] + value_en(key.strip().lower(), kv[4])
        return line

    return map_lines(text, fix)


def now_en(text: str) -> str:
    def fix(line):
        heading = heading_en(line)
        if heading is not None:
            return heading
        m = re.match(r"^([^:#][^:]*)(:\s*)(.*)$", line)
        if not m:
            return line
        key = en("now", m[1].strip()) if is_pt("now", m[1].strip()) else m[1]
        value = next((en(ns, m[3]) for ns in ("none", "now_value") if is_pt(ns, m[3])), m[3])
        return key + m[2] + value
    return map_lines(text, fix)


def session_en(text: str) -> str:
    def fix(line):
        m = RE_KV_PARTS.match(line)
        if m and is_pt("session", m[2].strip()):
            return m[1] + en("session", m[2].strip()) + m[3] + m[4]
        return line
    return map_lines(text, fix)


def json_lines_en(convert):
    """Rewrites each JSON line with `convert`; other lines stay byte for byte."""
    def fix(line):
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            return line
        if not isinstance(rec, dict):
            return line
        new = convert(rec)
        return line if new == rec else json.dumps(new, ensure_ascii=False)
    return lambda text: map_lines(text, fix)


def annotation_file_en(rec: dict) -> dict:
    rec = annotation_en(rec)
    if isinstance(rec.get("target"), dict) and rec["target"].get("file"):
        rec["target"] = {**rec["target"], "file": path_en(rec["target"]["file"])}
    return rec


def event_en(rec: dict) -> dict:
    rec = {en("event", k): v for k, v in rec.items()}
    if "ev" in rec:
        rec["ev"] = en("event", rec["ev"])
    return rec


def state_en(text: str) -> str:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return text
    if isinstance(data, dict) and isinstance(data.get("file"), str) and path_en(data["file"]) != data["file"]:
        return json.dumps({**data, "file": path_en(data["file"])}, ensure_ascii=False)
    return text


def config_en(text: str) -> str:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return text
    if not isinstance(data, dict) or not any(is_pt("config", k) for k in data):
        return text
    return json.dumps(config(), ensure_ascii=False, indent=2) + "\n"


def draft_marker_en(text: str) -> str:
    for old, new in PT["line"].items():
        if new == DRAFT_LINE:
            text = text.replace(old, new)
    for old, new in PT["marker"].items():
        text = text.replace(old, new)
    return text


def migration_plan():
    """([(description, action)], [notes]). Running every action converges the hub to v0.2; re-planning is then empty."""
    steps, notes = [], []

    def show(p: Path) -> str:
        return p.relative_to(HUB).as_posix()

    def write(path: Path, text: str):
        return lambda: path.write_bytes(text.encode("utf-8"))

    def move(src: Path, dst: Path):
        def run():
            dst.parent.mkdir(parents=True, exist_ok=True)
            os.replace(src, dst)
        return run

    def file(src: Path, dst: Path, convert=None) -> bool:
        """Move `src` to `dst` and rewrite it. False when it has to stay (name taken by a different file)."""
        if src != dst and dst.exists():
            if src.read_bytes() == dst.read_bytes():
                steps.append((f"remove {show(src)} (same as {show(dst)})", src.unlink))
                return True
            notes.append(f"{show(src)} and {show(dst)} both exist; left {show(src)} for you to merge by hand")
            return False
        if src != dst:
            steps.append((f"rename {show(src)} → {show(dst)}", move(src, dst)))
        text = read_exact(src) if convert else None
        if text is not None and convert(text) != text:
            steps.append((f"rewrite {show(dst)}", write(dst, convert(text))))
        return True

    def folder(base: Path, name: str, convert=None):
        """Merge the v0.1 folder into the English one, file by file; then convert every file in it."""
        new, old = base / name, base / LEGACY.get(name, name)
        kept = False
        if old != new and old.is_dir():
            for src in sorted(p for p in old.rglob("*") if p.is_file()):
                parts = [PT["path"].get(part, part) for part in src.relative_to(old).parts]
                kept |= not file(src, new.joinpath(*parts), convert and (lambda t, s=src: convert(s, t)))
            if not kept:
                steps.append((f"remove empty folder {show(old)}", lambda o=old: shutil.rmtree(o)))
        if new.is_dir():
            for src in sorted(p for p in new.rglob("*") if p.is_file()):
                parts = [PT["path"].get(part, part) for part in src.relative_to(new).parts]
                dst = new.joinpath(*parts)
                file(src, dst, convert and (lambda t, s=src: convert(s, t)))

    def lines(base: Path, name: str, convert):
        """Append-only logs: v0.1 lines first, then the current ones; lines already copied are not repeated."""
        new, old = base / name, base / LEGACY[name]
        if not old.exists():
            if new.exists():
                file(new, new, convert)
            return
        if not new.exists():
            file(old, new, convert)
            return
        old_text, new_text = read_exact(old), read_exact(new)
        if old_text is None or new_text is None:
            notes.append(f"{show(old)} is not UTF-8; left in place")
            return
        current = convert(new_text)
        present = set(current.splitlines())
        moved = [l for l in convert(old_text).splitlines() if l not in present]
        merged = "".join(l + "\n" for l in moved) + current
        steps.append((f"merge {show(old)} into {show(new)}", lambda: (new.write_bytes(merged.encode("utf-8")), old.unlink())))

    def one(base: Path, name: str, convert):
        new, old = base / name, base / LEGACY.get(name, name)
        if old != new and old.exists():
            file(old, new, convert)
        if new.exists():
            file(new, new, convert)

    hub_items = sorted(HUB.iterdir()) if HUB.is_dir() else []
    for p in hub_items:
        if not p.is_dir() or p.name.startswith((".", "_")) or not is_project(p):
            continue
        one(p, NOW_FILE, now_en)
        for name in FILES.values():
            one(p, name, records_en)
        folder(p, "sessions", lambda src, text: session_en(text) if src.suffix == ".md" else text)
        lines(p, ANNOTATIONS, json_lines_en(annotation_file_en))
        lines(p, ".roots", lambda text: text)
        for page in viz_files(p / "viz"):
            text = read_exact(page)
            if text is not None and draft_marker_en(text) != text:
                steps.append((f"rewrite draft marker in {show(page)}", write(page, draft_marker_en(text))))
    lines(HUB, ".events.jsonl", json_lines_en(event_en))
    folder(HUB, ".state", lambda src, text: state_en(text))
    if "inbox" not in config():
        folder(HUB, "_inbox")
    if (HUB / ".ativo").exists():
        if ACTIVE.exists():
            steps.append(("remove .ativo (.active already set)", (HUB / ".ativo").unlink))
        else:
            steps.append(("rename .ativo → .active", move(HUB / ".ativo", ACTIVE)))
    text = read_exact(CONFIG)
    if text is not None and config_en(text) != text:
        steps.append(("rewrite .config.json keys", write(CONFIG, config_en(text))))
    return steps, notes


def cmd_migrate(dry: bool) -> None:
    if not HUB.is_dir():
        sys.exit(f"no hub at {HUB}")
    steps, notes = migration_plan()
    for note in notes:
        print(f"! {note}")
    if not steps:
        print("Nothing to migrate: the hub already uses v0.2 names.")
        return
    if dry:
        print(f"[dry-run] {len(steps)} change(s); nothing was written:")
        for text, _ in steps:
            print(f"  {text}")
        return
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    target = HUB.parent / f"{HUB.name}.backup-{stamp}"
    n = 1
    while target.exists():
        target = HUB.parent / f"{HUB.name}.backup-{stamp}-{n}"
        n += 1
    shutil.copytree(HUB, target, symlinks=True)
    print(f"Backup: {target}")
    for text, action in steps:
        action()
        print(f"  {text}")
    cmd_index(quiet=True)
    print(f"Migrated {len(steps)} change(s) to v0.2. Run `hub migrate` again to confirm: it should find nothing.")

# ================================================================ main

COMMANDS = {
    "new": lambda a: cmd_new(a[0]),
    "link": lambda a: cmd_link(a[0]),
    "ls": lambda a: cmd_ls(),
    "id": lambda a: cmd_id(a[0], a[1]),
    "context": lambda a: cmd_context(a[0] if a else "."),
    "index": lambda a: cmd_index(),
    "open": lambda a: cmd_open(),
    "me": lambda a: cmd_me(),
    "check": lambda a: cmd_check(),
    "stats": lambda a: cmd_stats(a[0] if a else "14"),
    "hook": lambda a: cmd_hook(a[0], a[1] if len(a) > 1 else "agent"),
    "info": lambda a: cmd_info(),
    "adopt": lambda a: cmd_adopt(a[0]),
    "html": cmd_html,
    "import-html": lambda a: cmd_import_html(a[0], a[1]),
    "snapshot": lambda a: sys.stdout.write(json.dumps(snapshot(), ensure_ascii=False)),
    "overview": cmd_overview,
    "record": cmd_record,
    "status": lambda a: print(json.dumps(set_status(a[0], " ".join(a[1:])), ensure_ascii=False)),
    "show": lambda a: print(find_record(a[0])["text"]),
    "answer": lambda a: print(json.dumps(answer_question(a[0], " ".join(a[1:])), ensure_ascii=False)),
    "pending": lambda a: print(json.dumps(pending(a[0] if a else None), ensure_ascii=False, indent=2)),
    "config": cmd_config,
    "inbox": lambda a: print(json.dumps(ingest_inbox(), ensure_ascii=False, indent=2)),
    "mcp": lambda a: cmd_mcp(),
    "install": lambda a: cmd_install(dry="--dry-run" in a),
    "migrate": lambda a: cmd_migrate(dry="--dry-run" in a),
    **{name: (lambda name: lambda a: cmd_app([name, *a]))(name)
       for name in ("annotate", "reply", "promote", "archive", "activate", "annotations")},
}


def main(argv: list) -> None:
    if not argv or argv[0] == "help" or {"-h", "--help"} & set(argv):
        print(__doc__)
        return
    cmd, *rest = argv
    cmd = en("command", cmd)  # v0.1 Portuguese command names still work
    if cmd not in COMMANDS:
        sys.exit(f"unknown command: {cmd}\n{__doc__}")
    try:
        COMMANDS[cmd](rest)
    except IndexError:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])

#!/usr/bin/env python3
"""hub — rastreabilidade de projetos com agentes (só stdlib, Python 3.9+).

Para agentes
  hub info                   instruções de adoção para o agente (rode e siga)
  hub adotar <projeto>       liga a pasta + bloco no AGENTS.md/CLAUDE.md do repo

Uso diário
  hub panorama [projeto] [--json]   panorama dos projetos; indique um para investigar sinais e fontes
  hub open                   regenera e abre o dashboard
  hub eu                     o que precisa de você (dúvidas + necessidades), no terminal
  hub link <projeto>         liga a pasta atual a um projeto (cria .hub; cria o projeto se não existir)

Projetos
  hub new <projeto>          cria ~/hub/<projeto>/ a partir do template
  hub ls                     lista projetos + próximo passo
  hub id <projeto> D|N|R|Q   próximo ID livre (ex.: D-007)
  hub context [pasta]        imprime o contexto que o hook injeta (útil no Cowork / teste)

Validação
  hub check                  procura registros malformados e lacunas
  hub stats [dias]           adesão: conversas com trabalho vs. conversas registradas (padrão 14 dias)
  hub index                  regenera ~/hub/index.html

Instalação
  hub install [--dry-run]    instala em ~/hub, protocolo + hooks no Claude Code e no Codex

App (Agent Hub) — saída em JSON
  hub html [projeto] [--json]   lista páginas HTML; usa a pasta vinculada ou o projeto ativo
  hub importar-html <projeto> <arquivo-ou-pasta>   copia uma página ou uma pasta de páginas e recursos para viz/
  hub snapshot               estado completo do hub (projetos, itens, anotações, fila, saúde, stats)
  hub ativar <projeto>       projeto ativo (usado pelo hook quando a pasta não tem .hub); --nenhum limpa
  hub anotar <projeto> --tipo comentario|duvida_depois|perguntar_agente|entendi|nao_entendi --texto T
             [--alvo-item D-004 | --alvo-viz viz/x.html --exato X --prefixo P --sufixo S | --alvo-sessao sessoes/x.md]
  hub responder <projeto> <A-id> --texto T [--autor agente:claude|formiga]
  hub promover|arquivar <projeto> <A-id>
  hub anotacoes <projeto>    threads com estado derivado

Interno (chamado pelos hooks)
  hub hook start <agente>    SessionStart: registra evento, injeta contexto
  hub hook stop <agente>     Stop: cobra registro se o código mudou depois do último log

Pasta do hub: $HUB_DIR ou ~/hub
"""
from __future__ import annotations

import datetime as dt
import html
import json
import os
import re
import shutil
import subprocess
import sys
import time
import tempfile
from pathlib import Path

HUB = Path(os.environ.get("HUB_DIR", "~/hub")).expanduser()
SRC = Path(__file__).resolve().parent
OWNER = "Formiga"
FILES = {"D": "decisoes.md", "N": "necessidades.md", "R": "dados.md", "Q": "duvidas.md"}
MARK = "<!-- hub:start"
MARK_END = "<!-- hub:end -->"
HOOK_RE = re.compile(r'hub\.py\\?"?\s+hook\s')
EVENTS = HUB / ".eventos.jsonl"
STATE = HUB / ".estado"
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache", "dist", "build"}

# ================================================================ parsing

RE_HEAD = re.compile(r"^## ([DR]-\d+) · (\S+) · (.+?)\s*$")
RE_LINE = re.compile(r"^- \[( |x|X)\] ([NQ]-\d+) · (\S+) · (.+?)\s*$")
RE_KV = re.compile(r"^\s*- ([^:]+):\s*(.*)$")
RE_ID = re.compile(r"^(?:## |- \[[ xX]\] )([DNRQ]-\d+)\b")


def read(p: Path) -> str:
    try:
        return p.read_text(encoding="utf-8")
    except (FileNotFoundError, IsADirectoryError, UnicodeDecodeError):
        return ""


def parse_blocks(text: str) -> list:
    """## X-001 · data · título  +  '- chave: valor'"""
    out, cur = [], None
    for line in text.splitlines():
        m = RE_HEAD.match(line)
        if m:
            cur = {"id": m[1], "date": m[2], "title": m[3], "_raw": [line], "_campos": {}}
            out.append(cur)
        elif cur is not None and RE_KV.match(line):
            kv = RE_KV.match(line)
            cur[kv[1].strip().lower()] = kv[2].strip()
            cur["_campos"][kv[1].strip().lower()] = kv[2].strip()
            cur["_raw"].append(line)
        elif line.startswith("#"):
            cur = None
        elif cur is not None and line.strip():
            cur["_raw"].append(line)
    return out


def parse_checks(text: str) -> list:
    """- [ ] X-001 · data · texto  (+ sub-bullets e '→ resposta')"""
    out, cur = [], None
    for line in text.splitlines():
        m = RE_LINE.match(line)
        if m:
            cur = {"done": m[1] != " ", "id": m[2], "date": m[3], "title": m[4], "answer": ""}
            dono = re.search(r"dono:\s*([^—]+)", m[4])
            cur["dono"] = dono[1].strip() if dono else ""
            cur["_raw"], cur["_campos"] = [line], {}
            out.append(cur)
        elif cur is not None and line.strip().startswith("→"):
            cur["answer"] = line.strip()[1:].strip()
            cur["_raw"].append(line)
        elif cur is not None and line.startswith(" ") and RE_KV.match(line):
            kv = RE_KV.match(line)
            cur[kv[1].strip().lower()] = kv[2].strip()
            cur["_campos"][kv[1].strip().lower()] = kv[2].strip()
            cur["_raw"].append(line)
        elif line.strip() and not line.startswith(" "):
            cur = None
    return out


def parse_agora(text: str) -> dict:
    d = {}
    for line in text.splitlines():
        if ":" in line and not line.startswith("#"):
            k, v = line.split(":", 1)
            d[k.strip().lower()] = v.strip()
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
    parser.add_argument("projeto", nargs="?")
    parser.add_argument("--json", action="store_true")
    options = parser.parse_args(args)
    name = options.projeto or find_project(Path.cwd())[0]
    if not name or HUB / name not in projects():
        sys.exit("indique um projeto existente: hub html <projeto>")
    folder = HUB / name / "viz"
    pages = [{"titulo": html_title(f), "arquivo": f.relative_to(folder.parent).as_posix(),
              "data": viz_date(f)} for f in viz_files(folder)]
    pages.sort(key=lambda p: (p["data"], p["arquivo"]), reverse=True)
    if options.json:
        print(json.dumps(pages, ensure_ascii=False))
    elif pages:
        for page in pages:
            print(f"{page['data']}  {page['titulo']}  {page['arquivo']}")
    else:
        print(f"{name} ainda não tem páginas em viz/.")


def cmd_import_html(project: str, source_name: str) -> None:
    path = HUB / project
    if path not in projects():
        sys.exit("projeto não encontrado")
    source = Path(source_name).expanduser().resolve()
    folder = path / "viz"
    folder.mkdir(exist_ok=True)
    if source.is_relative_to(folder.resolve()):
        sys.exit("este arquivo ou pasta já está na biblioteca do projeto")
    is_folder = source.is_dir()
    if is_folder:
        if folder.resolve().is_relative_to(source) or not next(viz_files(source), None):
            sys.exit("selecione uma pasta de páginas HTML e seus recursos")
    elif not source.is_file() or source.suffix.lower() not in (".html", ".htm"):
        sys.exit("selecione um arquivo HTML ou uma pasta com páginas HTML")

    name = source.name
    if not re.match(r"^\d{4}-\d{2}-\d{2}_", name):
        name = dt.date.today().isoformat() + "_" + name
    destination = folder / name
    if os.path.lexists(destination):
        sys.exit("já existe na biblioteca: " + name)

    def ignore(directory, names):
        return [n for n in names if n.startswith(".") or n == "node_modules"
                or (Path(directory) / n).is_symlink()]

    try:
        with tempfile.TemporaryDirectory(prefix=".import-html-", dir=HUB) as staging:
            staged = Path(staging) / name
            if is_folder:
                shutil.copytree(source, staged, ignore=ignore)
                if not next(viz_files(staged), None):
                    sys.exit("a pasta não contém páginas HTML importáveis")
                staged.rename(destination)
            else:
                shutil.copy2(source, staged)
                os.link(staged, destination)
    except OSError as exc:
        sys.exit(f"não foi possível importar {source.name}: {exc.strerror or exc}")
    print(json.dumps({"projeto": project, "arquivo": str(destination.relative_to(path))}, ensure_ascii=False))



def projects() -> list:
    if not HUB.exists():
        return []
    return sorted(p for p in HUB.iterdir()
                  if p.is_dir() and not p.name.startswith((".", "_")) and (p / "AGORA.md").exists())


def last_activity(p: Path) -> float:
    return max((f.stat().st_mtime for f in p.rglob("*") if f.is_file()), default=0)


def parse_session(f: Path) -> dict:
    t = read(f)
    h = next((l[2:].strip() for l in t.splitlines() if l.startswith("# ")), f.stem)
    kv = {}
    for l in t.splitlines():
        m = RE_KV.match(l)
        if m and m[1].strip().lower() not in kv:
            kv[m[1].strip().lower()] = m[2].strip()
    return {"file": f, "title": h, "date": f.name[:10], "tarefa": kv.get("tarefa", ""),
            "agente": kv.get("agente", ""), "pedido": kv.get("pedido", ""),
            "turnos": len(re.findall(r"^### ", t, re.M))}


def load(p: Path) -> dict:
    sess = [parse_session(f) for f in sorted((p / "sessoes").glob("*.md"), reverse=True)]
    viz = [{"file": f, "title": html_title(f), "date": viz_date(f)} for f in viz_files(p / "viz")]
    viz.sort(key=lambda v: (v["date"], v["file"]), reverse=True)
    return {
        "name": p.name, "path": p,
        "agora": parse_agora(read(p / "AGORA.md")),
        "dec": parse_blocks(read(p / "decisoes.md")),
        "dados": parse_blocks(read(p / "dados.md")),
        "nec": parse_checks(read(p / "necessidades.md")),
        "q": parse_checks(read(p / "duvidas.md")),
        "sess": sess, "viz": viz, "mtime": last_activity(p),
    }

# ================================================================ project resolution


def find_project(cwd: Path):
    """Sobe a partir de cwd procurando um arquivo .hub com o nome do projeto."""
    try:
        cwd = cwd.resolve()
    except OSError:
        return None, None
    try:
        if cwd == HUB.resolve() or HUB.resolve() in cwd.parents:
            rel_parts = cwd.relative_to(HUB.resolve()).parts
            if rel_parts and (HUB / rel_parts[0] / "AGORA.md").exists():
                return rel_parts[0], cwd
    except (OSError, ValueError):
        pass
    for d in [cwd, *cwd.parents]:
        f = d / ".hub"
        if f.is_file():
            name = read(f).strip().splitlines()[0].strip() if read(f).strip() else ""
            if name and (HUB / name / "AGORA.md").exists():
                return name, d
            return None, d
    ativo = active_project()
    if ativo:
        return ativo, None  # sem .hub: usa o projeto ativo escolhido no app (raiz desconhecida)
    return None, None


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9_-]+", "-", name.lower()).strip("-")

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
    for line in read(EVENTS).splitlines():
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return out


def state_path(session_id: str) -> Path:
    return STATE / (re.sub(r"[^A-Za-z0-9_-]", "", session_id)[:80] or "sem-id")


def load_state(session_id: str) -> dict:
    try:
        return json.loads(read(state_path(session_id)) or "{}")
    except json.JSONDecodeError:
        return {}


def save_state(session_id: str, st: dict) -> None:
    STATE.mkdir(parents=True, exist_ok=True)
    state_path(session_id).write_text(json.dumps(st, ensure_ascii=False), encoding="utf-8")

# ================================================================ context (what the agent sees at start)


LOG_GUIDANCE = ("No log, use uma ou duas frases: diga o que mudou e qual etapa, decisão ou pessoa "
                "depende disso. Quando houver, cite o ID ou teste que confirma o resultado. "
                "Se o efeito ainda for esperado, indique o que falta verificar.")


def context_text(proj: str, session_file=None, sid: str = "") -> str:
    p = load(HUB / proj)
    a = read(HUB / proj / "AGORA.md").strip()
    lines = [f"[hub] Esta conversa pertence ao projeto `{proj}` do hub ({HUB / proj}).",
             f"[hub] O protocolo de registro está em {HUB / 'PROTOCOLO.md'} — os formatos de cada arquivo estão lá.",
             f"[hub] {LOG_GUIDANCE}"]
    if session_file:
        exists = (HUB / proj / session_file).exists()
        lines.append(f"[hub] O log desta conversa é {HUB / proj / session_file} "
                     f"({'já existe; novos turnos vão no fim' if exists else 'ainda não existe; é criado no primeiro turno com trabalho'}).")
        if sid:
            lines.append(f"[hub] Id desta conversa (vai no cabeçalho do log, campo `conversa:`): {sid}")
    lines += ["", a, ""]
    lines += queue_text(proj)
    answered = [q for q in p["q"] if not q["done"] and q["answer"]]
    if answered:
        lines.append("[hub] Respostas do Formiga ainda não aplicadas (aplicar e marcar [x] em duvidas.md):")
        lines += [f"  {q['id']} {q['title']} → {q['answer']}" for q in answered]
    open_q = [q for q in p["q"] if not q["done"] and not q["answer"]]
    if open_q:
        lines.append(f"[hub] Dúvidas abertas esperando o Formiga (não repetir): " + "; ".join(f"{q['id']} {q['title']}" for q in open_q[:6]))
    decs = [d for d in p["dec"] if not d.get("status", "").startswith("substitu")][-8:]
    if decs:
        lines.append("[hub] Decisões vigentes mais recentes (detalhe em decisoes.md):")
        lines += [f"  {d['id']} {d['title']}" for d in reversed(decs)]
    open_n = [n for n in p["nec"] if not n["done"]]
    if open_n:
        lines.append("[hub] Necessidades abertas: " + "; ".join(f"{n['id']} {n['title']}" for n in open_n[:6]))
    if p["sess"]:
        s = p["sess"][0]
        lines.append(f"[hub] Última conversa registrada: {s['file'].name} — {s['pedido'] or s['title']}")
    return "\n".join(lines).strip() + "\n"


def cmd_context(path: str) -> None:
    proj, _ = find_project(Path(path or ".").expanduser())
    if not proj:
        sys.exit("nenhum projeto ligado a esta pasta (crie com `hub link <projeto>`)")
    print(context_text(proj))

# ================================================================ hooks


def stdin_json() -> dict:
    try:
        raw = sys.stdin.read()
        return json.loads(raw) if raw.strip() else {}
    except (json.JSONDecodeError, OSError):
        return {}


def repo_changed_after(root: Path, since: float, walk: bool = True) -> list:
    """Arquivos do repo (não ignorados) modificados depois de `since`."""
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
    # sem git: varredura limitada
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
                    changed.append(str(f.relative_to(root)))
            except OSError:
                pass
    return changed


def hook_start(agent: str) -> None:
    data = stdin_json()
    sid = str(data.get("session_id") or f"manual-{int(time.time())}")
    cwd = Path(data.get("cwd") or os.getcwd())
    source = data.get("source", "")
    proj, root = find_project(cwd)
    st = load_state(sid)
    if not st:
        st = {"start": time.time(), "agent": agent, "project": proj, "root": str(root) if root else None,
              "file": f"sessoes/{dt.date.today().isoformat()}_{agent}-{sid.replace('-', '')[:8]}.md"}
        save_state(sid, st)
    log_event(ev="start", agent=agent, session=sid, project=proj, source=source, cwd=str(cwd))
    if proj:
        txt = context_text(proj, st["file"], sid)
        if root is None:
            txt = f"[hub] (Esta pasta não tem .hub; usando o projeto ativo escolhido no app Agent Hub.)\n" + txt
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
              "file": f"sessoes/{dt.date.today().isoformat()}_{agent}-{sid.replace('-', '')[:8] or 'semid'}.md"}
        if sid:
            save_state(sid, st)
    log_file = HUB / proj / st["file"]
    last_log = log_file.stat().st_mtime if log_file.exists() else 0
    since = max(st.get("start", 0), last_log)
    root = Path(st.get("root") or data.get("cwd") or ".")
    if st.get("root"):
        changed = repo_changed_after(root, since) if root.exists() else []
    else:  # projeto ativo sem .hub: só confia em git, nunca varre a pasta
        changed = repo_changed_after(root, since, walk=False) if (root / ".git").exists() else []
    if changed:
        st["work"] = True
        save_state(sid, st) if sid else None
    if changed and not data.get("stop_hook_active"):
        log_event(ev="stop_block", agent=agent, session=sid, project=proj, changed=len(changed))
        reason = (f"[hub] {len(changed)} arquivo(s) do projeto mudaram depois do último registro desta conversa "
                  f"({', '.join(changed[:5])}{'…' if len(changed) > 5 else ''}). "
                  f"Acrescente ao log {log_file} um bloco '### HH:MM'. {LOG_GUIDANCE} "
                  f"Registre decisões, dados, dúvidas e necessidades novas nos arquivos do projeto. "
                  f"se mudou o rumo, atualize AGORA.md. Depois disso pode encerrar.")
        print(json.dumps({"decision": "block", "reason": reason}, ensure_ascii=False))
        return
    log_event(ev="stop_ok", agent=agent, session=sid, project=proj, changed=len(changed),
              logged=log_file.exists(), forced=bool(data.get("stop_hook_active")))
    try:
        cmd_index(quiet=True)
    except Exception:  # dashboard nunca derruba o agente
        pass


def cmd_hook(kind: str, agent: str) -> None:
    try:
        if kind == "start":
            hook_start(agent)
        elif kind == "stop":
            hook_stop(agent)
    except Exception as exc:  # hook nunca derruba o agente
        log_event(ev="hook_error", kind=kind, agent=agent, error=repr(exc)[:300])
    sys.exit(0)

# ================================================================ commands


def cmd_new(name: str, quiet=False) -> str:
    slug = slugify(name)
    dest = HUB / slug
    if dest.exists():
        if not quiet:
            sys.exit(f"já existe: {dest}")
        return slug
    tpl = HUB / "_template" if (HUB / "_template").exists() else SRC / "_template"
    shutil.copytree(tpl, dest)
    today = dt.date.today().isoformat()
    for f in dest.glob("*.md"):
        f.write_text(read(f).replace("{{projeto}}", slug).replace("{{data}}", today), encoding="utf-8")
    if not quiet:
        print(dest)
    return slug


def cmd_link(name: str) -> None:
    slug = cmd_new(name, quiet=True)
    Path(".hub").write_text(slug + "\n", encoding="utf-8")
    print(f".hub → {slug}  ({HUB / slug})")
    gi = Path(".gitignore")
    if Path(".git").exists() and ".hub" not in read(gi).split():
        print("dica: adicione `.hub` ao .gitignore se o repo for compartilhado")


def cmd_ls() -> None:
    for p in sorted(projects(), key=last_activity, reverse=True):
        a = parse_agora(read(p / "AGORA.md"))
        print(f"{p.name:28} {a.get('próximo passo', '')[:80]}")


def cmd_id(name: str, kind: str) -> None:
    kind = kind.upper()
    if kind not in FILES:
        sys.exit("tipo: D (decisão) | N (necessidade) | R (dado) | Q (dúvida)")
    nums = [int(n) for n in re.findall(rf"\b{kind}-(\d+)\b", read(HUB / name / FILES[kind]))]
    print(f"{kind}-{max(nums, default=0) + 1:03d}")


def pendencias(ps: list):
    perguntas, aguardando, precisa = [], [], []
    for p in ps:
        for q in p["q"]:
            if q["done"]:
                continue
            (aguardando if q["answer"] else perguntas).append((p, q))
        for n in p["nec"]:
            if not n["done"] and OWNER.lower() in n["dono"].lower():
                precisa.append((p, n))
    return perguntas, aguardando, precisa


def cmd_eu() -> None:
    ps = [load(p) for p in projects()]
    perguntas, aguardando, precisa = pendencias(ps)
    print(f"── {len(perguntas)} dúvidas pra você responder")
    for p, q in perguntas:
        print(f"  {p['name']}/{q['id']}  {q['title']}")
        if q.get("suposição adotada"):
            print(f"      suposição: {q['suposição adotada']}")
    print(f"── {len(precisa)} necessidades com dono: {OWNER}")
    for p, n in precisa:
        print(f"  {p['name']}/{n['id']}  {n['title']}")
    if aguardando:
        print(f"── {len(aguardando)} respondidas, esperando um agente aplicar")


def check_issues() -> list:
    """(projeto, gravidade, mensagem)"""
    issues = []
    today = dt.date.today()
    for path in projects():
        name = path.name
        for kind, fn in FILES.items():
            text = read(path / fn)
            ids = [m[1] for line in text.splitlines() if (m := RE_ID.match(line))]
            dup = sorted({i for i in ids if ids.count(i) > 1})
            if dup:
                issues.append((name, "erro", f"{fn}: IDs repetidos {', '.join(dup)}"))
            wrong = [i for i in ids if not i.startswith(kind)]
            if wrong:
                issues.append((name, "erro", f"{fn}: IDs do tipo errado {', '.join(wrong)}"))
            loose = [l for l in text.splitlines() if re.match(r"^(## |- \[)", l) and not RE_ID.match(l)]
            if loose:
                issues.append((name, "aviso", f"{fn}: {len(loose)} linha(s) fora do formato, ex.: {loose[0][:60]}"))
        for d in parse_blocks(read(path / "decisoes.md")):
            if not d.get("status"):
                issues.append((name, "aviso", f"{d['id']} sem status"))
            if not d.get("decisão"):
                issues.append((name, "aviso", f"{d['id']} sem campo decisão"))
        for r in parse_blocks(read(path / "dados.md")):
            if not r.get("fonte"):
                issues.append((name, "aviso", f"{r['id']} sem fonte"))
        a = parse_agora(read(path / "AGORA.md"))
        m = re.match(r"(\d{4}-\d{2}-\d{2})", a.get("atualizado", ""))
        sess = sorted((path / "sessoes").glob("*.md"))
        if m and sess:
            last_sess = sess[-1].name[:10]
            if last_sess > m[1]:
                issues.append((name, "aviso", f"AGORA.md ({m[1]}) mais velho que a última sessão ({last_sess})"))
        if m:
            try:
                age = (today - dt.date.fromisoformat(m[1])).days
                if age > 21:
                    issues.append((name, "info", f"AGORA.md sem atualização há {age} dias"))
            except ValueError:
                pass
        for f in (path / "viz").glob("*.html"):
            if not re.match(r"\d{4}-\d{2}-\d{2}_", f.name):
                issues.append((name, "aviso", f"viz/{f.name} sem prefixo de data"))
        for f in sess:
            if not re.match(r"\d{4}-\d{2}-\d{2}_", f.name):
                issues.append((name, "aviso", f"sessoes/{f.name} sem prefixo de data"))
        stray = [f.name for f in path.glob("*.html")]
        if stray:
            issues.append((name, "aviso", f"HTML fora de viz/: {', '.join(stray)}"))
    return issues


def cmd_check() -> None:
    iss = check_issues()
    if not iss:
        print("ok — nenhum problema encontrado")
        return
    for proj, sev, msg in iss:
        print(f"[{sev}] {proj}: {msg}")
    sys.exit(1 if any(s == "erro" for _, s, _ in iss) else 0)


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
        st = load_state(sid)
        logged = bool(st.get("file")) and (HUB / s["project"] / st["file"]).exists()
        r = rows.setdefault(s["project"], {"conversas": 0, "com_trabalho": 0, "registradas": 0,
                                           "trabalho_sem_registro": 0, "cobrancas": 0, "ignoradas": 0})
        r["conversas"] += 1
        r["com_trabalho"] += s["work"]
        r["registradas"] += logged
        r["trabalho_sem_registro"] += s["work"] and not logged
        r["cobrancas"] += s["blocks"]
        r["ignoradas"] += bool(s["forced"])
    return {"dias": days, "projetos": rows}


def cmd_stats(days: str = "14") -> None:
    st = compute_stats(int(days))
    if not st["projetos"]:
        print(f"sem eventos de hook nos últimos {st['dias']} dias (os hooks estão instalados? rode `hub install`)")
        return
    print(f"últimos {st['dias']} dias — conversas iniciadas pelos hooks")
    print(f"{'projeto':24} {'conversas':>9} {'c/trabalho':>10} {'registradas':>11} {'trab. s/ reg.':>13} {'cobranças':>9} {'ignoradas':>9}")
    for proj, r in sorted(st["projetos"].items()):
        print(f"{proj:24} {r['conversas']:>9} {r['com_trabalho']:>10} {r['registradas']:>11} "
              f"{r['trabalho_sem_registro']:>13} {r['cobrancas']:>9} {r['ignoradas']:>9}")

# ================================================================ dashboard

CSS = """
:root{--bg:#fafaf9;--fg:#1c1917;--mut:#78716c;--card:#fff;--line:#e7e5e4;--acc:#c2410c;--ok:#15803d;--chip:#f5f5f4;--warn:#a16207}
@media(prefers-color-scheme:dark){:root{--bg:#0c0a09;--fg:#e7e5e4;--mut:#a8a29e;--card:#1c1917;--line:#292524;--acc:#fb923c;--ok:#4ade80;--chip:#292524;--warn:#facc15}}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:1100px;margin:0 auto;padding:28px 20px 80px}
header{display:flex;gap:16px;align-items:baseline;flex-wrap:wrap;margin-bottom:20px}
h1{font-size:22px;margin:0}h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut);margin:32px 0 10px}
h3{font-size:17px;margin:0}small,.mut{color:var(--mut)}a{color:inherit;text-decoration-color:var(--line);text-underline-offset:3px}a:hover{text-decoration-color:var(--acc)}
input{flex:1;min-width:220px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--fg);font:inherit}
.you{border:2px solid var(--acc);border-radius:12px;padding:14px 16px;background:var(--card)}
.you.empty{border-color:var(--ok)}
.item{padding:6px 0;border-top:1px solid var(--line)}.item:first-child{border-top:0}
.id{font:12px ui-monospace,Menlo,monospace;background:var(--chip);padding:1px 6px;border-radius:5px;margin-right:6px;white-space:nowrap}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.next{margin:8px 0;padding:8px 10px;background:var(--chip);border-radius:8px}
.blk{color:var(--acc);font-weight:600}
.counts{display:flex;gap:10px;flex-wrap:wrap;font-size:13px;margin:6px 0}
.counts b.hot{color:var(--acc)}
details{margin-top:6px}summary{cursor:pointer;color:var(--mut);font-size:13px}
details ul{margin:4px 0 0;padding-left:18px}details li{margin:2px 0}
.tl .item{display:flex;gap:10px}.tl .d{font:12px ui-monospace,Menlo,monospace;color:var(--mut);min-width:84px}
.tag{font-size:12px;color:var(--mut)}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{padding:5px 8px;border-top:1px solid var(--line);text-align:right}th{color:var(--mut);font-weight:500}td:first-child,th:first-child{text-align:left}
.sev-erro{color:var(--acc)}.sev-aviso{color:var(--warn)}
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
        e(d["id"]), e(d["title"]), e(d.get("status", "")), e(d.get("decisão", "")))


def _li_dado(d):
    return '<li><span class=id>%s</span>%s: <b>%s</b></li>' % (e(d["id"]), e(d["title"]), e(d.get("valor", "")))


def _li_nec(n):
    return '<li><span class=id>%s</span>%s</li>' % (e(n["id"]), e(n["title"]))


def _li_sess(s):
    return '<li><a href="%s">%s</a> <span class=tag>%s · %s turnos</span></li>' % (
        rel(s["file"]), e(s["title"]), e(s["agente"]), s["turnos"])


def card(p: dict) -> str:
    a, name = p["agora"], p["name"]
    open_q = [q for q in p["q"] if not q["done"] and not q["answer"]]
    open_n = [n for n in p["nec"] if not n["done"]]
    blk = a.get("bloqueado por", "")
    blk_html = "<div class=blk>bloqueado: %s</div>" % e(blk) if blk and blk.lower() not in ("nada", "-", "") else ""
    search = ds(name, a, [d["title"] for d in p["dec"]], [d.get("tarefa") for d in p["dec"]])
    return f"""
<div class=card data-s="{search}">
  <h3><a href="{e(name)}/AGORA.md">{e(name)}</a></h3>
  <small>{e(a.get('atualizado', ''))}</small>
  <div class=mut style="margin-top:6px">{e(a.get('objetivo', ''))}</div>
  <div class=next><b>próximo:</b> {e(a.get('próximo passo', '—'))}<br><small>onde parei: {e(a.get('onde parei', ''))}</small></div>
  {blk_html}
  <div class=counts>
    <a href="{e(name)}/duvidas.md"><b class="{'hot' if open_q else ''}">{len(open_q)}</b> dúvidas</a>
    <a href="{e(name)}/necessidades.md"><b>{len(open_n)}</b> necessidades</a>
    <a href="{e(name)}/decisoes.md"><b>{len(p['dec'])}</b> decisões</a>
    <a href="{e(name)}/dados.md"><b>{len(p['dados'])}</b> dados</a>
    <span><b>{len(p['viz'])}</b> viz</span>
  </div>
  <details open><summary>visualizações</summary>{li_list(p['viz'], _li_viz, 6)}</details>
  <details><summary>últimas decisões</summary>{li_list(list(reversed(p['dec'])), _li_dec, 6)}</details>
  <details><summary>últimos dados</summary>{li_list(list(reversed(p['dados'])), _li_dado, 6)}</details>
  <details><summary>necessidades abertas</summary>{li_list(open_n, _li_nec)}</details>
  <details><summary>conversas</summary>{li_list(p['sess'], _li_sess, 6)}</details>
</div>"""


def stats_html() -> str:
    st = compute_stats(14)
    if not st["projetos"]:
        return "<p class=mut>sem eventos dos hooks ainda (instale com <code>hub install</code>)</p>"
    rows = "".join(
        f"<tr><td>{e(p)}</td><td>{r['conversas']}</td><td>{r['com_trabalho']}</td><td>{r['registradas']}</td>"
        f"<td class=\"{'sev-erro' if r['trabalho_sem_registro'] else ''}\">{r['trabalho_sem_registro']}</td>"
        f"<td>{r['cobrancas']}</td><td>{r['ignoradas']}</td></tr>"
        for p, r in sorted(st["projetos"].items()))
    return ("<div class=card><table><tr><th>projeto</th><th>conversas</th><th>com trabalho</th><th>registradas</th>"
            "<th>trabalho sem registro</th><th>cobranças do hook</th><th>cobranças ignoradas</th></tr>"
            f"{rows}</table><small>últimos 14 dias · fonte: eventos dos hooks em .eventos.jsonl</small></div>")


def cmd_index(quiet=False) -> Path:
    ps = sorted((load(p) for p in projects()), key=lambda p: p["mtime"], reverse=True)
    perguntas, aguardando, precisa = pendencias(ps)

    you = []
    for p, q in perguntas:
        sup = "<br><small>suposição do agente: %s</small>" % e(q.get("suposição adotada")) if q.get("suposição adotada") else ""
        you.append('<div class=item data-s="%s"><span class=id>%s · %s</span><a href="%s/duvidas.md">%s</a>%s</div>'
                   % (ds(p["name"], q["title"]), e(p["name"]), e(q["id"]), e(p["name"]), e(q["title"]), sup))
    for p, n in precisa:
        you.append('<div class=item data-s="%s"><span class=id>%s · %s</span><a href="%s/necessidades.md">%s</a></div>'
                   % (ds(p["name"], n["title"]), e(p["name"]), e(n["id"]), e(p["name"]), e(n["title"])))
    you_html = "".join(you) or "<div class=mut>nada pendente com você ✓</div>"
    wait = "<p class=mut>%d respondidas, esperando um agente aplicar.</p>" % len(aguardando) if aguardando else ""

    tl = []
    for p in ps:
        for s in p["sess"]:
            tl.append((s["date"], '<div class=item data-s="%s"><span class=d>%s</span><span><span class=id>%s</span>'
                       '<a href="%s">%s</a> <span class=tag>%s %s</span><br><small>%s</small></span></div>'
                       % (ds(p["name"], s["title"], s["tarefa"], s["pedido"]), e(s["date"]), e(p["name"]),
                          rel(s["file"]), e(s["title"]), e(s["agente"]), e(s["tarefa"]), e(s["pedido"]))))
        for d in p["dec"]:
            tl.append((d["date"], '<div class=item data-s="%s"><span class=d>%s</span><span><span class=id>%s · %s</span>%s</span></div>'
                       % (ds(p["name"], d["title"], d.get("tarefa")), e(d["date"]), e(p["name"]), e(d["id"]), e(d["title"]))))
        for v in p["viz"]:
            tl.append((v["date"], '<div class=item data-s="%s"><span class=d>%s</span><span><span class=id>%s · viz</span><a href="%s">%s</a></span></div>'
                       % (ds(p["name"], v["title"]), e(v["date"]), e(p["name"]), rel(v["file"]), e(v["title"]))))
    tl.sort(key=lambda t: t[0], reverse=True)

    issues = check_issues()
    iss_html = "".join('<div class=item><span class="id sev-%s">%s</span>%s: %s</div>' % (sev, sev, e(pr), e(msg))
                       for pr, sev, msg in issues) or "<div class=mut>nenhum problema de formato</div>"

    now = dt.datetime.now().strftime("%Y-%m-%d %H:%M")
    doc = f"""<!DOCTYPE html><html lang=pt-BR><head><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1"><title>Hub · projetos</title><style>{CSS}</style></head><body><main>
<header><h1>Hub</h1><small>gerado {now} · {len(ps)} projetos</small><input id=q placeholder="filtrar (projeto, tarefa, palavra…)  atalho: /"></header>
<h2>Precisa de você</h2><div class="you{' empty' if not you else ''}">{you_html}</div>{wait}
<h2>Projetos</h2><div class=grid>{''.join(card(p) for p in ps) or '<p class=mut>nenhum projeto — rode <code>hub link nome</code> dentro do repo</p>'}</div>
<h2>Linha do tempo</h2><div class="card tl">{''.join(h for _, h in tl[:60]) or '<p class=mut>—</p>'}</div>
<h2>Adesão (piloto)</h2>{stats_html()}
<h2>Saúde dos registros</h2><div class=card>{iss_html}</div>
</main><script>{JS}</script></body></html>"""
    out = HUB / "index.html"
    out.write_text(doc, encoding="utf-8")
    if not quiet:
        print(out)
    return out


def cmd_open() -> None:
    out = cmd_index(quiet=True)
    opener = "open" if sys.platform == "darwin" else "xdg-open"
    subprocess.run([opener, str(out)], check=False)

# ================================================================ app: anotações, projeto ativo, snapshot

ANOT = "anotacoes.jsonl"
ATIVO = HUB / ".ativo"
BASE_TIPOS = ("comentario", "duvida_depois", "perguntar_agente", "entendi", "nao_entendi")
TODOS_TIPOS = BASE_TIPOS + ("resposta", "promover", "arquivar")


def active_project():
    name = read(ATIVO).strip()
    return name if name and (HUB / name / "AGORA.md").exists() else None


def new_anot_id() -> str:
    import secrets
    return "A-" + dt.datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)


def read_anots(proj: str) -> list:
    out = []
    for line in read(HUB / proj / ANOT).splitlines():
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return out


def append_anot(proj: str, rec: dict) -> dict:
    if not (HUB / proj / "AGORA.md").exists():
        sys.exit(f"projeto não existe: {proj}")
    rec = {"id": new_anot_id(), "t": dt.datetime.now().isoformat(timespec="seconds"), **rec}
    with (HUB / proj / ANOT).open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return rec


def threads(proj: str) -> list:
    """Anotações-base com respostas e estado derivado (append-only → estado calculado)."""
    lines = read_anots(proj)
    base = [a for a in lines if a.get("tipo") in BASE_TIPOS and not a.get("pai")]
    by_parent = {}
    for a in lines:
        if a.get("pai"):
            by_parent.setdefault(a["pai"], []).append(a)
    out = []
    for b in base:
        kids = by_parent.get(b["id"], [])
        replies = [k for k in kids if k.get("tipo") == "resposta"]
        promoted = any(k.get("tipo") == "promover" for k in kids)
        archived = any(k.get("tipo") == "arquivar" for k in kids)
        queued = b.get("tipo") == "perguntar_agente" or promoted
        msgs = [b] + replies
        last = msgs[-1]
        if archived:
            estado = "arquivada"
        elif queued:
            estado = "na_fila" if not str(last.get("autor", "")).startswith("agente") else "respondida"
        elif b.get("tipo") == "duvida_depois":
            estado = "para_depois"
        else:
            estado = "nota"
        out.append({**b, "respostas": replies, "estado": estado, "promovida": promoted,
                    "ultima_t": last.get("t"), "ultimo_autor": last.get("autor")})
    return out


def describe_target(proj: str, alvo: dict) -> str:
    alvo = alvo or {}
    k = alvo.get("tipo")
    if k == "item":
        return f"sobre {alvo.get('id')}"
    if k == "viz":
        return f"no trecho \"{(alvo.get('exato') or '')[:90]}\" de {alvo.get('arquivo')}"
    if k == "sessao":
        return f"sobre a conversa {alvo.get('arquivo')}"
    return "geral do projeto"


def queue_text(proj: str) -> list:
    q = [t for t in threads(proj) if t["estado"] == "na_fila"]
    if not q:
        return []
    cli = f'python3 "{HUB / "hub.py"}"'
    lines = [f"[hub] Comentários do Formiga esperando resposta ({len(q)}). Responda cada um com "
             f"`{cli} responder {proj} <id> --autor agente:<seu-nome> --texto \"...\"` (a resposta aparece no app dele):"]
    for t in q[:10]:
        last_f = ([t] + [r for r in t["respostas"] if r.get("autor") == "formiga"])[-1]
        texto = " / ".join(x.strip() for x in str(last_f.get("texto") or "").splitlines() if x.strip())
        lines.append(f"  {t['id']} ({describe_target(proj, t.get('alvo'))}): {texto[:400]}")
    return lines


def _item(kind, d, arquivo, ordem):
    campos = {k: v for k, v in d.get("_campos", {}).items()}
    titulo = d.get("title", "")
    if kind == "necessidade":
        # "Título — dono: X — bloqueia: Y": no app o título fica limpo e o resto vira campos.
        partes = [x.strip() for x in titulo.split(" — ")]
        resto = []
        for parte in partes[1:]:
            k, sep, v = parte.partition(":")
            if sep and k.strip().lower() in ("dono", "bloqueia", "resolvida"):
                campos.setdefault(k.strip().lower(), v.strip())
            elif parte.lower().startswith("resolvida "):
                campos.setdefault("resolvida", parte[len("resolvida "):].strip())
            else:
                resto.append(parte)
        titulo = " — ".join([partes[0]] + resto)
    return {"id": d["id"], "tipo": kind, "data": d.get("date", ""), "titulo": titulo,
            "campos": campos, "status": campos.get("status", ""), "arquivo": arquivo,
            "texto": "\n".join(d.get("_raw", [])), "ordem": ordem,
            "feito": d.get("done"), "resposta": d.get("answer"), "dono": d.get("dono")}


def _session_item(f: Path, ordem: int) -> dict:
    t = read(f)
    head, turns, cur = [], [], None
    in_head = True
    for line in t.splitlines():
        if line.startswith("## "):
            in_head = False
        if line.startswith("### "):
            cur = {"hora": line[4:].strip(), "linhas": []}
            turns.append(cur)
        elif cur is not None:
            if line.strip():
                cur["linhas"].append(line)
        elif in_head:
            head.append(line)
    s = parse_session(f)
    campos = {}
    for l in head:
        m = RE_KV.match(l)
        if m:
            campos[m[1].strip().lower()] = m[2].strip()
    return {"id": "S:" + f.name, "tipo": "sessao", "data": f.name[:10], "titulo": s["title"], "campos": campos,
            "status": "", "arquivo": f"sessoes/{f.name}", "texto": t, "ordem": ordem,
            "turnos": [{"hora": x["hora"], "texto": "\n".join(x["linhas"])} for x in turns],
            "mtime": dt.datetime.fromtimestamp(f.stat().st_mtime).isoformat(timespec="seconds")}


def project_brief(agora: dict, items: list) -> dict:
    """Relaciona apenas campos explícitos do mesmo projeto."""
    signals = []
    by_id = {item["id"]: item for item in items}
    priority = {"revisar": 0, "bloqueio": 1, "pendencia": 2, "contexto": 3}

    def add(kind, title, reason, *sources):
        signals.append({"tipo": kind, "titulo": title, "motivo": reason, "fontes": list(sources)})

    blocked = agora.get("bloqueado por", "").strip()
    cited = set()
    if blocked.casefold().rstrip(".") not in ("", "nada", "nenhum", "nenhuma", "nenhum bloqueio", "não", "(preencher)"):
        for ident in dict.fromkeys(re.findall(r"\bN-\d+\b", blocked)):
            cited.add(ident)
            item = by_id.get(ident)
            if not item:
                add("revisar", f"Bloqueio {ident} sem registro", f"AGORA.md cita {ident}, ausente neste projeto.", "AGORA.md")
            elif item["feito"]:
                add("revisar", f"{ident} já está resolvida", f"AGORA.md ainda cita {ident}. A necessidade “{item['titulo']}” está marcada como concluída.", "AGORA.md", ident)
            else:
                add("bloqueio", item["titulo"], f"AGORA.md registra o bloqueio “{blocked}”.", "AGORA.md", ident)
        if not cited:
            add("bloqueio", blocked, "Bloqueio declarado no estado atual do projeto.", "AGORA.md")

    superseded = set()
    decisions = [i for i in items if i["tipo"] == "decisao" and i["status"].strip().casefold() == "aceita"]
    for decision in decisions:
        for ident in dict.fromkeys(re.findall(r"\bD-\d+\b", decision["campos"].get("substitui", ""))):
            previous = by_id.get(ident)
            if previous and ident != decision["id"]:
                superseded.add(ident)
                if previous["status"].strip().casefold() == "aceita":
                    add("revisar", f"Duas decisões constam como aceitas", f"{decision['id']} declara que substitui {ident}. Confira a decisão vigente antes de aplicá-la.", decision["id"], ident)

    for item in reversed(items):
        ident, fields = item["id"], item["campos"]
        if item.get("feito") or ident in cited:
            continue
        if item["tipo"] == "duvida" and not item.get("resposta"):
            reason = [f"{ident} aguarda resposta."]
            for key, label in (("suposição adotada", "Suposição adotada"), ("impacto se errado", "Impacto se estiver errada")):
                if fields.get(key):
                    reason.append(f"{label}: {fields[key]}")
            add("pendencia", item["titulo"], " ".join(reason), ident)
        elif item["tipo"] == "necessidade":
            task = fields.get("bloqueia", "").strip()
            if task.casefold() not in ("", "nada", "nenhum", "nenhuma", "(preencher)"):
                add("bloqueio", item["titulo"], f"{ident} está aberta e registra que bloqueia “{task}”.", ident)
            elif (item.get("dono") or "").strip().casefold() == OWNER.casefold():
                add("pendencia", item["titulo"], f"{ident} está aberta e atribui a necessidade a {OWNER}.", ident)

    if agora.get("próximo passo", "").strip() in ("", "(preencher)"):
        add("contexto", "Próximo passo não registrado", "Falta preencher o próximo passo em AGORA.md.", "AGORA.md")

    def latest(records):
        newest = max(records, key=lambda i: (i["data"], i["ordem"]), default=None)
        return newest["id"] if newest else None

    signals.sort(key=lambda s: priority[s["tipo"]])
    return {"sinais": signals, "decisao": latest(i for i in decisions if i["id"] not in superseded),
            "dado": latest(i for i in items if i["tipo"] == "dado")}


def project_snapshot(path: Path) -> dict:
    p = load(path)
    name = p["name"]
    items, n = [], 0
    for kind, key, fn in (("decisao", "dec", "decisoes.md"), ("dado", "dados", "dados.md"),
                          ("necessidade", "nec", "necessidades.md"), ("duvida", "q", "duvidas.md")):
        for d in p[key]:
            n += 1
            items.append(_item(kind, d, fn, n))
    for f in sorted((path / "sessoes").glob("*.md")):
        n += 1
        items.append(_session_item(f, n))
    for page in sorted(p["viz"], key=lambda v: v["file"]):
        v = page["file"]
        relative = str(v.relative_to(path / "viz"))
        n += 1
        items.append({"id": "V:" + relative, "tipo": "viz", "data": page["date"], "titulo": page["title"],
                      "campos": {}, "status": "", "arquivo": "viz/" + relative, "caminho": str(v),
                      "texto": "", "ordem": n,
                      "mtime": dt.datetime.fromtimestamp(v.stat().st_mtime).isoformat(timespec="seconds")})
    items.sort(key=lambda i: (i["data"], i["ordem"]))
    th = threads(name)
    return {"nome": name, "caminho": str(path), "agora": p["agora"], "agora_texto": read(path / "AGORA.md"),
            "atividade": dt.datetime.fromtimestamp(p["mtime"]).isoformat(timespec="seconds") if p["mtime"] else None,
            "itens": items, "anotacoes": th, "panorama": project_brief(p["agora"], items),
            "fila_agente": [t["id"] for t in th if t["estado"] == "na_fila"],
            "contagens": {"decisoes": len(p["dec"]), "dados": len(p["dados"]),
                          "duvidas_abertas": sum(1 for q in p["q"] if not q["done"] and not q["answer"]),
                          "necessidades_abertas": sum(1 for x in p["nec"] if not x["done"]),
                          "viz": len(p["viz"]), "sessoes": len(p["sess"])}}


def cmd_panorama(args: list) -> None:
    import argparse
    parser = argparse.ArgumentParser(prog="hub panorama", description="Sinais e fontes para orientar a revisão de projetos.")
    parser.add_argument("projeto", nargs="?", help="mostra todos os sinais deste projeto")
    parser.add_argument("--json", action="store_true", help="imprime os panoramas completos em JSON")
    options = parser.parse_args(args)
    paths = projects()
    if options.projeto:
        paths = [path for path in paths if path.name == options.projeto]
        if not paths:
            sys.exit(f"projeto não encontrado: {options.projeto}")

    priority = {"revisar": 0, "bloqueio": 1, "pendencia": 2, "contexto": 3}

    def sort_key(project):
        signals = project["panorama"]["sinais"]
        return (min((priority[s["tipo"]] for s in signals), default=len(priority)), project["nome"])

    portfolio = sorted((project_snapshot(path) for path in paths), key=sort_key)
    if options.json:
        print(json.dumps([{"projeto": p["nome"], "panorama": p["panorama"]} for p in portfolio],
                         ensure_ascii=False))
        return
    if not portfolio:
        print("Nenhum projeto. Use hub adotar na pasta de trabalho para começar.")
        return

    labels = {"revisar": "Revisar", "bloqueio": "Bloqueio", "pendencia": "Pendência", "contexto": "Contexto"}
    for index, project in enumerate(portfolio):
        if index:
            print()
        brief = project["panorama"]
        signals = brief["sinais"]
        print(project["nome"])
        next_step = project["agora"].get("próximo passo", "").strip()
        if next_step and next_step != "(preencher)":
            print(f"  Próximo passo · {next_step}")
        if not signals:
            print("  Nenhum sinal nas regras do panorama.")
        for signal in signals if options.projeto else signals[:1]:
            print(f"  {labels[signal['tipo']]} · {signal['titulo']}")
            print(f"    {signal['motivo']}")
            print("    Fontes · " + ", ".join(signal["fontes"]))
        if options.projeto:
            titles = {item["id"]: item["titulo"] for item in project["itens"]}
            for key, label in (("decisao", "Decisão"), ("dado", "Dado")):
                if brief[key]:
                    print(f"  {label} · {brief[key]} · {titles[brief[key]]}")
        elif len(signals) > 1:
            print(f"  Ver os {len(signals)} sinais · hub panorama {project['nome']}")


def cmd_snapshot() -> None:
    ps = [project_snapshot(path) for path in projects()]
    ps.sort(key=lambda x: x["atividade"] or "", reverse=True)
    loaded = [load(path) for path in projects()]
    perguntas, aguardando, precisa = pendencias(loaded)
    out = {
        "versao": 1, "gerado": dt.datetime.now().isoformat(timespec="seconds"), "hub": str(HUB),
        "ativo": active_project(), "projetos": ps,
        "precisa_de_voce": [{"projeto": p["name"], "id": q["id"], "tipo": "duvida", "titulo": q["title"],
                             "suposicao": q.get("suposição adotada", "")} for p, q in perguntas]
                           + [{"projeto": p["name"], "id": n["id"], "tipo": "necessidade", "titulo": n["title"],
                               "suposicao": ""} for p, n in precisa],
        "saude": [{"projeto": a, "gravidade": b, "mensagem": c} for a, b, c in check_issues()],
        "stats": compute_stats(14),
    }
    sys.stdout.write(json.dumps(out, ensure_ascii=False))


def _texto(args) -> str:
    return sys.stdin.read().strip() if args.texto == "-" else args.texto


def cmd_app(argv: list) -> None:
    import argparse
    ap = argparse.ArgumentParser(prog="hub")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("anotar")
    a.add_argument("projeto")
    a.add_argument("--tipo", default="comentario", choices=BASE_TIPOS)
    a.add_argument("--texto", required=True, help="'-' lê do stdin")
    a.add_argument("--autor", default="formiga")
    g = a.add_mutually_exclusive_group()
    g.add_argument("--alvo-item")
    g.add_argument("--alvo-viz")
    g.add_argument("--alvo-sessao")
    a.add_argument("--exato", default="")
    a.add_argument("--prefixo", default="")
    a.add_argument("--sufixo", default="")
    r = sub.add_parser("responder")
    r.add_argument("projeto"); r.add_argument("id")
    r.add_argument("--texto", required=True); r.add_argument("--autor", default="agente")
    for name in ("promover", "arquivar"):
        x = sub.add_parser(name); x.add_argument("projeto"); x.add_argument("id")
    at = sub.add_parser("ativar"); at.add_argument("projeto", nargs="?"); at.add_argument("--nenhum", action="store_true")
    ar = sub.add_parser("anotacoes"); ar.add_argument("projeto")
    args = ap.parse_args(argv)

    if args.cmd == "anotar":
        if args.alvo_item:
            alvo = {"tipo": "item", "id": args.alvo_item}
        elif args.alvo_viz:
            alvo = {"tipo": "viz", "arquivo": args.alvo_viz, "exato": args.exato, "prefixo": args.prefixo, "sufixo": args.sufixo}
        elif args.alvo_sessao:
            alvo = {"tipo": "sessao", "arquivo": args.alvo_sessao}
        else:
            alvo = {"tipo": "projeto"}
        rec = append_anot(args.projeto, {"autor": args.autor, "tipo": args.tipo, "alvo": alvo, "texto": _texto(args)})
    elif args.cmd == "responder":
        if args.id not in {t["id"] for t in threads(args.projeto)}:
            sys.exit(f"anotação não encontrada: {args.id}")
        autor = args.autor if args.autor == "formiga" or args.autor.startswith("agente") else "agente:" + args.autor
        rec = append_anot(args.projeto, {"autor": autor, "tipo": "resposta", "pai": args.id, "texto": _texto(args)})
    elif args.cmd in ("promover", "arquivar"):
        if args.id not in {t["id"] for t in threads(args.projeto)}:
            sys.exit(f"anotação não encontrada: {args.id}")
        rec = append_anot(args.projeto, {"autor": "formiga", "tipo": args.cmd, "pai": args.id})
    elif args.cmd == "ativar":
        if args.nenhum or not args.projeto:
            ATIVO.unlink(missing_ok=True) if hasattr(Path, "unlink") else None
            rec = {"ativo": None}
        else:
            if not (HUB / args.projeto / "AGORA.md").exists():
                sys.exit(f"projeto não existe: {args.projeto}")
            ATIVO.write_text(args.projeto + "\n", encoding="utf-8")
            rec = {"ativo": args.projeto}
    else:
        rec = threads(args.projeto)
    print(json.dumps(rec, ensure_ascii=False))


# ================================================================ onboarding de agente: hub info / hub adotar

REPO_MARK = "<!-- hub:projeto"


def repo_block(proj: str) -> str:
    return (f"{REPO_MARK} (gerenciado por `hub adotar`) -->\n"
            f"## Hub de rastreabilidade\n"
            f"Este repositório está ligado ao projeto `{proj}` do hub ({HUB / proj}). Registre decisões, necessidades, "
            f"dados, dúvidas e visualizações HTML lá, no momento em que acontecem, seguindo {HUB / 'PROTOCOLO.md'}. "
            f"Comentários do Formiga feitos no app chegam no contexto como linhas `[hub]`; responda com `hub responder`. "
            f"{LOG_GUIDANCE} Para relembrar tudo: `hub info`.\n{MARK_END}")


def hooks_installed() -> dict:
    out = {}
    for agent, path in (("claude", "~/.claude/settings.json"), ("codex", "~/.codex/hooks.json")):
        out[agent] = bool(HOOK_RE.search(read(Path(path).expanduser())))
    return out


def cmd_info() -> None:
    cwd = Path.cwd()
    proj, root = find_project(cwd)
    hk = hooks_installed()
    cli = f'python3 "{HUB / "hub.py"}"'
    sug = slugify(cwd.name) or "meu-projeto"
    linked = proj and root is not None
    print(f"""HUB — instruções para o agente (leia tudo e execute os passos)

O que é: ~/hub guarda, por projeto, o que os agentes decidem, precisam, obtêm e perguntam, para que a próxima
conversa (sua ou de outro agente) continue de onde parou e para que o Formiga entenda o que foi feito. Ele lê
tudo num app (Agent Hub) e num dashboard, e pode comentar qualquer item; os comentários voltam para você.

Estado detectado agora:
  pasta atual ........ {cwd}
  projeto do hub ..... {proj or '(nenhum)'}{'  (via .hub em ' + str(root) + ')' if linked else ('  (projeto ativo do app, pasta sem .hub)' if proj else '')}
  hooks .............. Claude Code: {'ok' if hk['claude'] else 'NÃO instalados'} · Codex: {'ok' if hk['codex'] else 'NÃO instalados'}
  CLI ................ {cli}   (ou `hub`, se estiver no PATH)

PASSOS
1. Ligar esta pasta a um projeto (se ainda não estiver):
     {cli} adotar {proj or sug}
   Isso cria .hub aqui, cria {HUB}/<projeto>/ se faltar e adiciona um bloco curto ao AGENTS.md/CLAUDE.md
   deste repositório (é assim que "o seu .md" passa a usar o hub). Se o nome sugerido não fizer sentido,
   escolha outro curto em kebab-case. Não edite esses blocos à mão.
2. Leia {HUB / 'PROTOCOLO.md'} (formatos de cada arquivo). É curto.
3. Semeie o hub com o que você JÁ sabe desta conversa (só o que foi de fato dito ou feito; nada inventado):
     - reescreva {HUB}/<projeto>/AGORA.md (objetivo, onde parei, próximo passo, bloqueios)
     - registre em decisoes.md as decisões já tomadas aqui, com motivo e alternativas descartadas
     - registre em dados.md resultados/números obtidos, com a fonte (comando, arquivo)
     - registre em duvidas.md o que está em aberto e precisa do Formiga, com a suposição adotada
     - crie o log desta conversa em sessoes/AAAA-MM-DD_<agente>-adocao.md com o que foi feito até aqui
   IDs: `{cli} id <projeto> D|N|R|Q`.
4. A partir daqui, registre na hora em que acontecer. {LOG_GUIDANCE}
   Visualizações HTML vão só em {HUB}/<projeto>/viz/.
5. Se o hook de parada pedir registro, use exatamente o caminho de log que ele indicar.
6. Responda ao Formiga em uma linha: projeto ligado, quantos registros criou (IDs) e o que ficou em aberto.
""" + ("" if all(hk.values()) else
       "\nOBS.: hooks ausentes → peça ao Formiga para rodar `hub install`. Sem hooks o hub funciona, mas o contexto\n"
       "não é carregado sozinho em conversas novas (rode `hub context` no início, nesse caso).\n"))


def cmd_adotar(name: str) -> None:
    slug = cmd_new(name, quiet=True)
    cwd = Path.cwd()
    (cwd / ".hub").write_text(slug + "\n", encoding="utf-8")
    targets = [cwd / f for f in ("AGENTS.md", "CLAUDE.md") if (cwd / f).exists()] or [cwd / "AGENTS.md", cwd / "CLAUDE.md"]
    done = []
    for f in targets:
        text = read(f)
        new = repo_block(slug)
        if REPO_MARK in text:
            text2 = re.sub(re.escape(REPO_MARK) + r".*?" + re.escape(MARK_END), lambda _: new, text, flags=re.S)
        else:
            text2 = (text.rstrip() + "\n\n" if text.strip() else "") + new + "\n"
        if text2 != text:
            f.write_text(text2, encoding="utf-8")
            done.append(f.name)
    print(json.dumps({"projeto": slug, "pasta_projeto": str(HUB / slug), ".hub": str(cwd / ".hub"),
                      "arquivos_atualizados": done,
                      "proximo": f"leia {HUB / 'PROTOCOLO.md'} e semeie AGORA.md/decisoes.md com o que já sabe"},
                     ensure_ascii=False, indent=2))


# ================================================================ install


def block() -> str:
    return f"""{MARK} (gerenciado por `hub install`; edite {HUB}/PROTOCOLO.md, não este bloco) -->
## Hub de rastreabilidade
Quando o contexto da conversa trouxer linhas `[hub]`, esta conversa pertence a um projeto do hub: registre nele o que for decidido, necessário, obtido ou perguntado, no momento em que acontecer, seguindo {HUB}/PROTOCOLO.md. Visualizações HTML vão só em `{HUB}/<projeto>/viz/`. Sem linhas `[hub]`, ignore o hub.
{MARK_END}"""


def backup(path: Path) -> None:
    if path.exists():
        shutil.copy2(path, path.with_name(path.name + ".bak-hub"))


def upsert_block(path: Path, dry: bool) -> str:
    text = read(path)
    new = block()
    if MARK in text:
        text2 = re.sub(re.escape(MARK) + r".*?" + re.escape(MARK_END), lambda _: new, text, flags=re.S)
        action = "atualizado"
    else:
        text2 = (text.rstrip() + "\n\n" if text.strip() else "") + new + "\n"
        action = "adicionado"
    if not dry and text2 != text:
        path.parent.mkdir(parents=True, exist_ok=True)
        backup(path)
        path.write_text(text2, encoding="utf-8")
    return f"{action} bloco do protocolo em {path}"


def hook_cmd(kind: str, agent: str) -> str:
    return f'python3 "{HUB / "hub.py"}" hook {kind} {agent}'


def merge_hooks(hooks: dict, agent: str) -> None:
    """Remove hooks antigos do hub e adiciona os atuais; hooks de outras ferramentas ficam intactos."""
    for event, kind in (("SessionStart", "start"), ("Stop", "stop")):
        groups = hooks.setdefault(event, [])
        groups[:] = [g for g in groups if not any(HOOK_RE.search(h.get("command", "")) for h in g.get("hooks", []))]
        groups.append({"hooks": [{"type": "command", "command": hook_cmd(kind, agent), "timeout": 15}]})


def json_settings(path: Path, agent: str, dry: bool, add_dir: bool) -> str:
    try:
        data = json.loads(read(path) or "{}")
    except json.JSONDecodeError:
        return f"PULEI {path} (JSON inválido) — configure os hooks à mão (veja LEIA-ME.md)"
    before = json.dumps(data, sort_keys=True)
    if add_dir:
        dirs = data.setdefault("permissions", {}).setdefault("additionalDirectories", [])
        if str(HUB) not in dirs:
            dirs.append(str(HUB))
    merge_hooks(data.setdefault("hooks", {}), agent)
    if json.dumps(data, sort_keys=True) == before:
        return f"{path}: já configurado"
    if not dry:
        path.parent.mkdir(parents=True, exist_ok=True)
        backup(path)
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return f"{path}: hooks SessionStart/Stop" + (" + additionalDirectories" if add_dir else "")


def codex_config(dry: bool) -> str:
    path = Path("~/.codex/config.toml").expanduser()
    text = read(path)
    if str(HUB) in text:
        return f"{path}: {HUB} já presente em writable_roots"
    if "writable_roots" in text:
        return (f"PULEI {path}: já existe writable_roots — acrescente \"{HUB}\" na lista à mão")
    line = f'writable_roots = ["{HUB}"]'
    if "[sandbox_workspace_write]" in text:
        text2 = text.replace("[sandbox_workspace_write]", "[sandbox_workspace_write]\n" + line, 1)
    else:
        text2 = (text.rstrip() + "\n\n" if text.strip() else "") + "[sandbox_workspace_write]\n" + line + "\n"
    if not dry:
        path.parent.mkdir(parents=True, exist_ok=True)
        backup(path)
        path.write_text(text2, encoding="utf-8")
    return f"{path}: writable_roots += {HUB}"


def cmd_install(dry: bool) -> None:
    log = []
    same_dir = HUB.exists() and SRC == HUB.resolve()
    if not same_dir:
        if not dry:
            HUB.mkdir(parents=True, exist_ok=True)
            for name in ("PROTOCOLO.md", "hub.py", "LEIA-ME.md", "arquitetura.html"):
                if (SRC / name).exists():
                    shutil.copy2(SRC / name, HUB / name)
            if (HUB / "_template").exists():
                shutil.rmtree(HUB / "_template")
            shutil.copytree(SRC / "_template", HUB / "_template")
            for p in SRC.iterdir():
                if p.is_dir() and not p.name.startswith((".", "_")) and (p / "AGORA.md").exists() and not (HUB / p.name).exists():
                    shutil.copytree(p, HUB / p.name)
        log.append(f"arquivos copiados para {HUB} (projetos existentes não são tocados)")
    bin_ = Path("~/.local/bin/hub").expanduser()
    if not dry:
        (HUB / "hub.py").chmod(0o755)
        bin_.parent.mkdir(parents=True, exist_ok=True)
        if bin_.is_symlink() or bin_.exists():
            bin_.unlink()
        bin_.symlink_to(HUB / "hub.py")
    log.append(f"comando: {bin_} -> {HUB / 'hub.py'}")
    log.append(upsert_block(Path("~/.claude/CLAUDE.md").expanduser(), dry))
    log.append(upsert_block(Path("~/.codex/AGENTS.md").expanduser(), dry))
    log.append(json_settings(Path("~/.claude/settings.json").expanduser(), "claude", dry, add_dir=True))
    log.append(json_settings(Path("~/.codex/hooks.json").expanduser(), "codex", dry, add_dir=False))
    log.append(codex_config(dry))
    if not dry:
        cmd_index(quiet=True)
        log.append(f"dashboard: {HUB / 'index.html'}")
    print(("[dry-run] nada foi escrito\n" if dry else "") + "\n".join(f"• {l}" for l in log))
    print("\nCodex: abra o codex e rode /hooks para revisar e confiar nos 2 hooks novos (hooks não confiáveis são ignorados).")
    if str(bin_.parent) not in os.environ.get("PATH", "").split(":"):
        print(f"! {bin_.parent} não está no PATH:\n  echo 'export PATH=\"$HOME/.local/bin:$PATH\"' >> ~/.zshrc && source ~/.zshrc")

# ================================================================ main


def main(argv: list) -> None:
    if not argv or argv[0] in ("help", "-h", "--help"):
        print(__doc__)
        return
    cmd, *rest = argv
    try:
        if cmd == "new":
            cmd_new(rest[0])
        elif cmd == "link":
            cmd_link(rest[0])
        elif cmd == "ls":
            cmd_ls()
        elif cmd == "id":
            cmd_id(rest[0], rest[1])
        elif cmd == "context":
            cmd_context(rest[0] if rest else ".")
        elif cmd == "index":
            cmd_index()
        elif cmd == "open":
            cmd_open()
        elif cmd in ("eu", "me"):
            cmd_eu()
        elif cmd == "check":
            cmd_check()
        elif cmd == "stats":
            cmd_stats(rest[0] if rest else "14")
        elif cmd == "hook":
            cmd_hook(rest[0], rest[1] if len(rest) > 1 else "agente")
        elif cmd == "info":
            cmd_info()
        elif cmd == "adotar":
            cmd_adotar(rest[0])
        elif cmd == "html":
            cmd_html(argv[1:])
        elif cmd == "importar-html":
            cmd_import_html(argv[1], argv[2])
        elif cmd == "snapshot":
            cmd_snapshot()
        elif cmd == "panorama":
            cmd_panorama(rest)
        elif cmd in ("anotar", "responder", "promover", "arquivar", "ativar", "anotacoes"):
            cmd_app(argv)
        elif cmd == "install":
            cmd_install(dry="--dry-run" in rest)
        else:
            sys.exit(f"comando desconhecido: {cmd}\n{__doc__}")
    except IndexError:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])

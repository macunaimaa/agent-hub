#!/usr/bin/env python3
"""hub — rastreabilidade de projetos com agentes (só stdlib, Python 3.9+).

Para agentes
  hub info                   instruções de adoção para o agente (rode e siga)
  hub adotar <projeto>       liga a pasta; bloco único no AGENTS.md, CLAUDE.md importa com @AGENTS.md
  hub registrar <projeto> D|N|R|Q --titulo T [--decisao --porque --alternativas --suposicoes --fonte
             --prazo --se-nao-responder --responsavel --agente --expira --sensivel …]
                             grava com ID livre e `projeto:` explícito; decisão entra como proposta
  hub pendencias [projeto]   o que espera resposta, com prazo e plano "se não responder" (JSON)
  hub mcp                    servidor MCP (stdio): registrar_decisao, listar_pendencias
  hub entrada                importa registros JSON da pasta de troca (agentes na nuvem)

Registros
  hub status <proj/D-004> aceita|proposta|pendente|nao_verificada|"substituída por D-0xx"
  hub ver <proj/D-004>       imprime o registro
  hub config [chave valor]   ex.: hub config dono Ana · hub config entrada ~/Dropbox/hub-entrada

Uso diário
  hub panorama [projeto] [--json]   panorama dos projetos; indique um para investigar sinais e fontes
  hub open                   regenera e abre o dashboard
  hub eu                     o que precisa de você (dúvidas + necessidades), no terminal
  hub link <projeto>         liga a pasta atual a um projeto (cria .hub; cria o projeto se não existir)

Projetos
  hub new <projeto>          cria ~/hub/<projeto>/ a partir do template
  hub ls                     lista projetos + próximo passo
  hub id <projeto> D|N|R|Q   próximo ID livre, já global (ex.: meu-projeto/D-007)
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
  hub responder <projeto> <A-id> --texto T [--autor agente:claude|dono]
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
CONFIG = HUB / ".config.json"
FILES = {"D": "decisoes.md", "N": "necessidades.md", "R": "dados.md", "Q": "duvidas.md"}
MARK = "<!-- hub:start"
MARK_END = "<!-- hub:end -->"
HOOK_RE = re.compile(r'hub\.py\\?"?\s+hook\s')
EVENTS = HUB / ".eventos.jsonl"
STATE = HUB / ".estado"
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache", "dist", "build"}

# ================================================================ parsing

# Um ID vale fora do projeto na forma `projeto/D-004`; dentro do arquivo do projeto o prefixo é opcional.
PROJ_PREFIX = r"(?:[a-z0-9_-]+/)?"
RE_HEAD = re.compile(rf"^## {PROJ_PREFIX}([DR]-\d+) · (\S+) · (.+?)\s*$")
RE_LINE = re.compile(rf"^- \[( |x|X)\] {PROJ_PREFIX}([NQ]-\d+) · (\S+) · (.+?)\s*$")
RE_KV = re.compile(r"^\s*- ([^:]+):\s*(.*)$")
RE_ID = re.compile(rf"^(?:## |- \[[ xX]\] ){PROJ_PREFIX}([DNRQ]-\d+)\b")
RE_EMAIL = re.compile(r"(?<![\w/])[\w.+-]+@[\w-]+\.[\w.-]+")
RE_GID = re.compile(r"^([a-z0-9_-]+)/([DNRQ]-\d+)$")


def config() -> dict:
    try:
        data = json.loads(read(CONFIG) or "{}")
    except json.JSONDecodeError:
        return {}
    return data if isinstance(data, dict) else {}


def owner() -> str:
    """Quem responde pelo hub nesta máquina: `hub config dono <nome>` ou $HUB_OWNER."""
    return os.environ.get("HUB_OWNER") or config().get("dono") or "você"


def gid(proj: str, ident: str) -> str:
    return f"{proj}/{ident}"


def split_gid(value: str):
    m = RE_GID.match(value.strip())
    if not m:
        sys.exit(f"ID global inválido: {value} (use projeto/D-004)")
    return m[1], m[2]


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

# ================================================================ registros: estados, campos, escritor único

# Campos de explicação na ordem em que são escritos. A chave é o nome no markdown; o valor, a chave no snapshot.
EXPLICACAO = {"em resumo": "resumo", "impacto": "impacto", "explicação": "explicacao_html", "porquê": "porque", "alternativas": "alternativas", "suposições": "suposicoes", "fonte": "fonte",
              "prazo": "prazo", "se não responder": "se_nao_responder", "responsável": "responsavel",
              "agente": "agente", "expira": "expira"}
SEM_PORQUE = "porquê não registrado"
SEM_RESUMO = "resumo não registrado"
EXPLICACAO_RASCUNHO = "hub:explicacao rascunho"
ESTADOS_DECISAO = {"proposta": "proposta", "aceita": "aceita", "pendente": "pendente",
                   "não verificada": "nao_verificada", "nao verificada": "nao_verificada", "nao_verificada": "nao_verificada"}
RE_ESTADO = re.compile(r"(aceita|proposta|pendente|n[aã]o[ _]verificada)\b")
KINDS = {"D": "decisao", "N": "necessidade", "R": "dado", "Q": "duvida"}


def estado(kind: str, d: dict) -> str:
    status = d.get("status", "").strip().casefold()
    if kind in ("necessidade", "duvida"):
        return "resolvida" if d.get("done") else "respondida" if d.get("answer") else "pendente"
    if status.startswith("substitu"):
        return "substituida"
    m = RE_ESTADO.match(status)
    if m:
        return ESTADOS_DECISAO[m[1].replace("ã", "a").replace("_", " ")]
    if kind == "dado":
        return "aceita" if d.get("fonte") else "nao_verificada"
    return "nao_verificada"


def is_sensitive(d: dict) -> bool:
    return d.get("sensível", d.get("sensivel", "")).strip().casefold() in ("sim", "true", "1", "yes")


def is_expired(d: dict, today: str) -> bool:
    if d.get("done"):
        return False
    m = re.match(r"\d{4}-\d{2}-\d{2}", d.get("expira", ""))
    return bool(m) and m[0] < today


def overdue(d: dict, today: str) -> bool:
    m = re.match(r"\d{4}-\d{2}-\d{2}", d.get("prazo", ""))
    return bool(m) and m[0] < today


def one_line(value) -> str:
    return " / ".join(x.strip() for x in str(value).splitlines() if x.strip())


def next_id(text: str, kind: str) -> str:
    """Conta só linhas de registro: o comentário do template cita `N-001` como exemplo."""
    nums = [int(m[1][2:]) for line in text.splitlines() if (m := RE_ID.match(line)) and m[1][0] == kind]
    return f"{kind}-{max(nums, default=0) + 1:03d}"


# Ordem de leitura de um registro: estado e autoria primeiro, depois o que foi feito e por quê.
FIELD_ORDER = ["projeto", "status", "impacto", "agente", "responsável", "tarefa", "em resumo", "contexto", "decisão",
               "valor", "porquê", "explicação",
               "alternativas", "suposições", "suposição adotada", "impacto se errado", "fonte", "prazo",
               "se não responder", "expira", "revisitar se", "substitui", "sensível", "origem", "sessão"]


def locked_append(path: Path, kind: str, render) -> str:
    """Reserva o próximo ID e acrescenta a entrada sob trava, para dois agentes não gerarem o mesmo ID."""
    import fcntl
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+", encoding="utf-8") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        fh.seek(0)
        text = fh.read()
        ident = next_id(text, kind)
        fh.write(("" if text.endswith("\n") or not text else "\n") + render(ident, text))
        fh.flush()
    return ident


def add_record(proj, kind, title, fields: dict, status_ok: bool = False) -> dict:
    """Única porta de escrita de registros (CLI, MCP e pasta de entrada).

    Garante: campo `projeto` explícito, decisão de agente começa como proposta, motivo nunca inventado.
    Só o CLI (`status_ok`) aceita um estado inicial; MCP e pasta de troca sempre gravam proposta."""
    if not isinstance(proj, str) or not re.fullmatch(r"[a-z0-9_-]+", proj):
        sys.exit(f"projeto inválido: {proj!r}")
    kind = str(kind).upper()
    if kind not in FILES:
        sys.exit("tipo: D (decisão) | N (necessidade) | R (dado) | Q (dúvida)")
    unknown = sorted(k for k in fields if k not in FIELD_ORDER and k not in ("dono", "bloqueia"))
    if unknown:
        sys.exit(f"campo desconhecido: {', '.join(map(str, unknown))}")
    if not status_ok:
        fields = {k: v for k, v in fields.items() if k != "status"}
    if not (HUB / proj / "AGORA.md").exists():
        sys.exit(f"projeto não existe: {proj} (crie com `hub new {proj}`)")
    title = one_line(title)
    if not title:
        sys.exit("título vazio")
    fields = {k: one_line(v) for k, v in fields.items() if v not in (None, "", False)}
    if fields.pop("sensível", None):
        fields["sensível"] = "sim"
    if kind == "D":
        fields.setdefault("status", "proposta")
        fields.setdefault("porquê", SEM_PORQUE)
        fields.setdefault("em resumo", SEM_RESUMO)
    impacto = fields.get("impacto", "").casefold()
    if impacto and impacto not in ("alto", "médio", "medio", "baixo"):
        sys.exit("impacto: alto | médio | baixo")
    needs_page = kind == "D" and impacto == "alto" and not fields.get("explicação")
    today = dt.date.today().isoformat()

    def render(ident, _text):
        if needs_page:
            fields["explicação"] = f"viz/{today}_{ident}-{slugify(title)[:40].strip('-')}.html"
        rank = {k: i for i, k in enumerate(FIELD_ORDER)}
        ordered = dict(sorted({"projeto": proj, **fields}.items(), key=lambda kv: rank.get(kv[0], len(rank))))
        if kind in ("D", "R"):
            body = "".join(f"- {k}: {v}\n" for k, v in ordered.items())
            return f"\n## {ident} · {today} · {title}\n{body}"
        head = f"- [ ] {ident} · {today} · {title}"
        for key in ("dono", "bloqueia"):
            if key in ordered:
                head += f" — {key}: {ordered.pop(key)}"
        body = "".join(f"  - {k}: {v}\n" for k, v in ordered.items())
        return f"{head}\n{body}" + ("  → \n" if kind == "Q" else "")

    ident = locked_append(HUB / proj / FILES[kind], kind, render)
    out = {"gid": gid(proj, ident), "id": ident, "projeto": proj, "arquivo": FILES[kind],
           "estado": fields.get("status", "pendente") if kind == "D" else "pendente"}
    if needs_page:
        page = HUB / proj / fields["explicação"]
        page.parent.mkdir(parents=True, exist_ok=True)
        if not page.exists():
            page.write_text(explanation_page(gid(proj, ident), today, title, fields), encoding="utf-8")
        out["explicacao"] = str(page)
        out["proximo"] = (f"preencha {page}: o que muda para quem usa (antes/depois), o fluxo em diagrama, o efeito no "
                          f"sistema, os testes e como desfazer; depois apague a linha '{EXPLICACAO_RASCUNHO}'")
    return out


def explanation_page(ident: str, today: str, title: str, fields: dict) -> str:
    model = HUB / "explicacao-modelo.html"
    text = read(model) or read(SRC / "explicacao-modelo.html")
    values = {"gid": ident, "data": today, "titulo": title, "decisao": fields.get("decisão", ""),
              "porque": fields.get("porquê", ""), "alternativas": fields.get("alternativas", "não registradas"),
              "suposicoes": fields.get("suposições", "não registradas"), "prazo": fields.get("prazo", "sem prazo"),
              "se_nao_responder": fields.get("se não responder", "não registrado")}
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", html.escape(value))
    return text


def explanation_state(proj: str, d: dict) -> str:
    """"" (não exigida), "falta", "rascunho" ou "pronta"."""
    page = d.get("explicação", "")
    if not page:
        return "falta" if d.get("impacto", "").casefold() == "alto" else ""
    text = read(HUB / proj / page)
    if not text:
        return "falta"
    return "rascunho" if EXPLICACAO_RASCUNHO in text else "pronta"


def set_status(value: str, new: str) -> dict:
    """Muda só a linha `status:` de uma decisão ou dado (a única edição permitida em entrada antiga)."""
    proj, ident = split_gid(value)
    if ident[0] not in "DR":
        sys.exit("estado só muda em decisões (D) e dados (R); dúvidas e necessidades fecham com [x]")
    label = {"aceita": "aceita", "proposta": "proposta", "pendente": "pendente",
             "nao_verificada": "não verificada", "não verificada": "não verificada"}.get(new.casefold())
    # Um rótulo anterior completo ("aceita (Ana, 01/12: ok)") também vale: é assim que o desfazer restaura.
    if not label and (RE_ESTADO.match(new.casefold()) or re.match(r"substitu[ií]da por \S+", new)):
        label = one_line(new)
    if not label:
        sys.exit("estado: proposta | aceita | pendente | nao_verificada | 'substituída por D-0xx'")
    label = label or new
    import fcntl
    path = HUB / proj / FILES[ident[0]]
    if not path.exists():
        sys.exit(f"registro não encontrado: {value}")
    with path.open("r+", encoding="utf-8") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        lines = fh.read().splitlines()
        head = next((i for i, line in enumerate(lines) if (m := RE_HEAD.match(line)) and m[1] == ident), None)
        if head is None:
            sys.exit(f"registro não encontrado: {value}")
        end = next((i for i in range(head + 1, len(lines)) if lines[i].startswith("#")), len(lines))
        at = next((i for i in range(head + 1, end) if lines[i].startswith("- status:")), None)
        previous = lines[at].split(":", 1)[1].strip() if at is not None else ""
        if at is None:
            lines.insert(head + 1, f"- status: {label}")
        else:
            lines[at] = f"- status: {label}"
        fh.seek(0)
        fh.write("\n".join(lines) + "\n")
        fh.truncate()
    log_event(ev="status", gid=value, estado=label, anterior=previous)
    # `anterior` é o rótulo exato de antes; `hub status <gid> "<anterior>"` desfaz a mudança.
    return {"gid": value, "estado": estado(KINDS[ident[0]], {"status": label, "fonte": "x"}), "anterior": previous}


def find_record(value: str) -> dict:
    proj, ident = split_gid(value)
    p = load(HUB / proj)
    for key in ("dec", "dados", "nec", "q"):
        for d in p[key]:
            if d["id"] == ident:
                return {"gid": value, "projeto": proj, "texto": "\n".join(d["_raw"])}
    sys.exit(f"registro não encontrado: {value}")

# ================================================================ pendências (dono, agente no início da sessão, MCP)


def pending(proj=None) -> list:
    """Tudo que espera alguém: propostas, dúvidas, necessidades e decisões pendentes, com prazo e plano B."""
    today = dt.date.today().isoformat()
    out = []
    for path in projects():
        if proj and path.name != proj:
            continue
        p = load(path)
        rows = [("decisao", d) for d in p["dec"]] + [("duvida", q) for q in p["q"]] + [("necessidade", n) for n in p["nec"]]
        for kind, d in rows:
            st = estado(kind, d)
            if st not in ("proposta", "pendente", "respondida"):
                continue
            hidden = is_sensitive(d)
            out.append({"gid": gid(path.name, d["id"]), "projeto": path.name, "id": d["id"], "tipo": kind,
                        "estado": st, "titulo": "(sensível)" if hidden else d["title"].split(" — ")[0],
                        "sensivel": hidden, "prazo": d.get("prazo", ""), "expira": d.get("expira", ""),
                        "se_nao_responder": "" if hidden else d.get("se não responder", ""),
                        "responsavel": d.get("responsável", d.get("dono", "")),
                        "vencido": overdue(d, today), "expirado": is_expired(d, today),
                        "resposta": "" if hidden else d.get("answer", "")})
    return out

# ================================================================ sessões sem registro


def unlogged_sessions(proj: str, days: int = 14) -> list:
    """Conversas que o hook viu começar neste projeto e que não deixaram log."""
    cutoff = (dt.datetime.now() - dt.timedelta(days=days)).isoformat()
    seen = {}
    for e in events():
        sid = e.get("session")
        if not sid or e.get("t", "") < cutoff or sid.startswith("manual-"):
            continue
        if e.get("ev") == "start" and e.get("project") == proj and sid not in seen:
            seen[sid] = {"sessao": sid, "agente": e.get("agent", ""), "inicio": e["t"], "cwd": e.get("cwd", ""),
                         "trabalho": False}
        elif sid in seen and e.get("ev") in ("stop_block", "stop_ok"):
            seen[sid]["trabalho"] |= e.get("ev") == "stop_block" or e.get("changed", 0) > 0
    out = []
    for sid, row in seen.items():
        file = load_state(sid).get("file") or ""
        if file and (HUB / proj / file).exists():
            continue
        out.append({**row, "arquivo": file})
    return sorted(out, key=lambda r: r["inicio"], reverse=True)

# ================================================================ commits com `Decision: <ID>`


def project_roots(proj: str) -> list:
    roots = [Path(l) for l in read(HUB / proj / ".raizes").splitlines() if l.strip()]
    return [r for r in dict.fromkeys(roots) if (r / ".git").exists()]


def remember_root(proj: str, root) -> None:
    if not root:
        return
    path = HUB / proj / ".raizes"
    known = read(path).splitlines()
    if str(root) not in known:
        with path.open("a", encoding="utf-8") as fh:
            fh.write(f"{root}\n")


def decision_commits(proj: str) -> dict:
    """{ "D-004": [commit, …] } a partir das linhas `Decision:` nos commits dos repositórios do projeto."""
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
                        out.setdefault(ref[1], []).append({"hash": h, "titulo": subject, "data": date, "repo": str(root)})
    return out

# ================================================================ ponto de troca para agentes na nuvem


def inbox_dir() -> Path:
    return Path(config().get("entrada") or HUB / "_entrada").expanduser()


def ingest_inbox() -> list:
    """Lê `<entrada>/*.json` (pasta sincronizada ou clone de repositório) e grava pela mesma porta do CLI.

    Cada agente escreve o próprio arquivo, então ninguém disputa o mesmo arquivo do projeto. A origem guarda o nome e
    um hash do conteúdo: reprocessar não duplica, e um nome reaproveitado com conteúdo novo não se perde."""
    import hashlib
    folder = inbox_dir()
    out = []
    for f in sorted(folder.glob("*.json")) if folder.is_dir() else []:
        row, dest = {"entrada": f.name}, "rejeitados"
        try:
            raw = f.read_bytes()
            rec = json.loads(raw)
            if not isinstance(rec, dict):
                raise ValueError("o arquivo precisa ser um objeto JSON")
            proj, kind, title = rec.pop("projeto", None), str(rec.pop("tipo", "D")).upper(), rec.pop("titulo", "")
            origin = f"entrada/{f.name}#{hashlib.sha256(raw).hexdigest()[:8]}"
            if isinstance(proj, str) and kind in FILES and f"origem: {origin}" in read(HUB / proj / FILES[kind]):
                row["repetido"], dest = True, "processados"
            else:
                fields = {FIELD_ALIASES.get(k, k): v for k, v in rec.items()}
                row.update(add_record(proj, kind, title, {**fields, "origem": origin}))
                dest = "processados"
        except SystemExit as exc:
            row["erro"] = str(exc)
        except Exception as exc:  # um arquivo ruim nunca impede os outros nem o hook
            row["erro"] = f"{type(exc).__name__}: {exc}"[:200]
        target = folder / dest / f.name
        target.parent.mkdir(parents=True, exist_ok=True)
        n = 1
        while target.exists():
            target = folder / dest / f"{f.stem}.{n}{f.suffix}"
            n += 1
        f.replace(target)
        out.append(row)
    return out


# Nomes sem acento (MCP, JSON, flags) → campo do markdown.
FIELD_ALIASES = {"em_resumo": "em resumo", "resumo": "em resumo", "explicacao": "explicação", "porque": "porquê", "suposicoes": "suposições", "se_nao_responder": "se não responder",
                 "responsavel": "responsável", "decisao": "decisão", "sensivel": "sensível",
                 "revisitar_se": "revisitar se", "sessao": "sessão", "suposicao_adotada": "suposição adotada",
                 "impacto_se_errado": "impacto se errado"}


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
    dono = owner()
    lines = [f"[hub] Esta conversa pertence ao projeto `{proj}` do hub ({HUB / proj}). Todo registro leva `projeto: {proj}`; "
             f"fora do projeto, cite IDs na forma `{proj}/D-004`.",
             f"[hub] Registre com `hub registrar {proj} D|N|R|Q --titulo … --porque …` (ou a ferramenta MCP registrar_decisao). "
             f"Sem motivo dito, o campo fica \"{SEM_PORQUE}\"; nunca invente motivo ou fonte. Regras: {HUB / 'PROTOCOLO.md'}.",
             f"[hub] {LOG_GUIDANCE}"]
    if session_file:
        exists = (HUB / proj / session_file).exists()
        lines.append(f"[hub] O log desta conversa é {HUB / proj / session_file} "
                     f"({'já existe; novos turnos vão no fim' if exists else 'ainda não existe; é criado no primeiro turno com trabalho'}).")
        if sid:
            lines.append(f"[hub] Id desta conversa (vai no cabeçalho do log, campo `conversa:`): {sid}")
    lines += ["", a, ""]
    lines += queue_text(proj)
    rows = pending(proj)
    late = [r for r in rows if r["vencido"] or r["expirado"]]
    if late:
        lines.append(f"[hub] Prazo vencido sem resposta de {dono}. Aplique o plano “se não responder”, registre o que fez "
                     f"e mude o estado (`hub status <gid> aceita|pendente`):")
        lines += [f"  {r['gid']} {r['titulo']} → {r['se_nao_responder'] or 'sem plano registrado: pergunte de novo'}" for r in late]
    answered = [r for r in rows if r["estado"] == "respondida"]
    if answered:
        lines.append(f"[hub] Respostas de {dono} ainda não aplicadas (aplicar e marcar [x] em duvidas.md):")
        lines += [f"  {r['gid']} {r['titulo']} → {r['resposta']}" for r in answered]
    waiting = [r for r in rows if r["estado"] in ("proposta", "pendente") and r not in late]
    if waiting:
        lines.append(f"[hub] Pendências desde a última sessão (não repetir; siga a suposição registrada):")
        lines += [f"  {r['gid']} [{r['estado']}] {r['titulo']}" + (f" · prazo {r['prazo']}" if r["prazo"] else "")
                  for r in waiting[:10]]
    drafts = [d for d in p["dec"] if explanation_state(proj, d) in ("falta", "rascunho")]
    if drafts:
        lines.append("[hub] Decisões de impacto alto com explicação visual incompleta (preencha antes de seguir):")
        lines += [f"  {gid(proj, d['id'])} → {HUB / proj / d['explicação'] if d.get('explicação') else 'sem página: hub registrar … --impacto alto gera uma'}"
                  for d in drafts[:5]]
    decs = [d for d in p["dec"] if estado("decisao", d) == "aceita"][-8:]
    if decs:
        lines.append("[hub] Decisões vigentes mais recentes (detalhe em decisoes.md):")
        lines += [f"  {d['id']} {d['title'] if not is_sensitive(d) else '(sensível)'}" for d in reversed(decs)]
    unlogged = [u for u in unlogged_sessions(proj) if u["trabalho"] and u["sessao"] != sid]
    if unlogged:
        lines.append(f"[hub] {len(unlogged)} conversa(s) recentes mudaram arquivos e não deixaram log. "
                     f"Se você souber o que fizeram, registre; senão, não invente.")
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
    if proj:
        remember_root(proj, root)
        try:
            ingest_inbox()
        except Exception as exc:  # a pasta de troca nunca tira o contexto do agente
            log_event(ev="entrada_erro", error=repr(exc)[:300])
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
    remember_root(slug, Path.cwd())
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
    print(gid(name, next_id(read(HUB / name / FILES[kind]), kind)))


def pendencias(ps: list):
    perguntas, aguardando, precisa = [], [], []
    for p in ps:
        for q in p["q"]:
            if q["done"]:
                continue
            (aguardando if q["answer"] else perguntas).append((p, q))
        for n in p["nec"]:
            if not n["done"] and owner().casefold() in n["dono"].casefold():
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
    print(f"── {len(precisa)} necessidades com dono: {owner()}")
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
        records = (parse_blocks(read(path / "decisoes.md")) + parse_blocks(read(path / "dados.md"))
                   + parse_checks(read(path / "necessidades.md")) + parse_checks(read(path / "duvidas.md")))
        for d in records:
            if d.get("projeto") and d["projeto"] != name:
                issues.append((name, "erro", f"{d['id']} declara projeto: {d['projeto']}, mas está em {name}/"))
            page = explanation_state(name, d)
            if page in ("falta", "rascunho"):
                issues.append((name, "aviso", f"{d['id']} tem impacto alto e a explicação visual está {page}"))
            if d.get("em resumo") == SEM_RESUMO:
                issues.append((name, "info", f"{d['id']} sem resumo em linguagem simples"))
            raw = "\n".join(d["_raw"])
            if not is_sensitive(d) and RE_EMAIL.search(raw):
                issues.append((name, "aviso", f"{d['id']} cita um endereço de email: guarde o link e marque `sensível: sim`"))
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


def is_human(autor) -> bool:
    """Anotações antigas usam "formiga"; as novas usam "dono". Agentes gravam "agente:<nome>"."""
    return str(autor) in ("dono", "formiga")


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
    lines = [f"[hub] Comentários de {owner()} esperando resposta ({len(q)}). Responda cada um com "
             f"`{cli} responder {proj} <id> --autor agente:<seu-nome> --texto \"...\"` (a resposta aparece no app dele):"]
    for t in q[:10]:
        last_f = ([t] + [r for r in t["respostas"] if is_human(r.get("autor"))])[-1]
        texto = " / ".join(x.strip() for x in str(last_f.get("texto") or "").splitlines() if x.strip())
        lines.append(f"  {t['id']} ({describe_target(proj, t.get('alvo'))}): {texto[:400]}")
    return lines


def _item(kind, d, arquivo, ordem, proj, commits, today):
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
    sensivel = is_sensitive(d)
    return {"id": d["id"], "gid": gid(proj, d["id"]), "tipo": kind, "data": d.get("date", ""), "titulo": titulo,
            "campos": campos, "status": campos.get("status", ""), "arquivo": arquivo,
            "texto": "\n".join(d.get("_raw", [])), "ordem": ordem,
            "feito": d.get("done"), "resposta": d.get("answer"), "dono": d.get("dono"),
            "projeto": campos.get("projeto") or proj, "projeto_explicito": bool(campos.get("projeto")),
            "estado": estado(kind, d), "sensivel": sensivel, "expirado": is_expired(d, today),
            "vencido": overdue(d, today), "commits": commits.get(d["id"], []),
            "explicacao": {short: campos[k] for k, short in EXPLICACAO.items() if campos.get(k)},
            "explicacao_estado": explanation_state(proj, campos)}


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


def project_brief(agora: dict, items: list, unlogged=()) -> dict:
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
        page = item.get("explicacao_estado")
        if item["tipo"] == "decisao" and page in ("falta", "rascunho") and item.get("estado") != "substituida":
            add("revisar", f"Explicação visual {'em rascunho' if page == 'rascunho' else 'ausente'}: {item['titulo']}",
                f"{ident} tem impacto alto. A página que mostra o efeito para quem usa, o fluxo e os testes "
                f"{'ainda tem seções por preencher' if page == 'rascunho' else 'não existe'}.", ident)
        plan = fields.get("se não responder")
        plan_text = f" Se ninguém responder: {plan}" if plan else ""
        if item.get("estado") in ("proposta", "pendente") and (item.get("expirado") or item.get("vencido")):
            add("revisar", item["titulo"], f"{ident} passou do prazo ({fields.get('prazo') or fields.get('expira')})." + plan_text, ident)
        elif item.get("estado") == "proposta" and item["tipo"] == "decisao":
            add("pendencia", item["titulo"], f"{ident} foi proposta por {fields.get('agente') or 'um agente'} e espera aceite." + plan_text, ident)
        elif item["tipo"] == "duvida" and not item.get("resposta"):
            reason = [f"{ident} aguarda resposta."]
            for key, label in (("suposição adotada", "Suposição adotada"), ("impacto se errado", "Impacto se estiver errada")):
                if fields.get(key):
                    reason.append(f"{label}: {fields[key]}")
            add("pendencia", item["titulo"], " ".join(reason), ident)
        elif item["tipo"] == "necessidade":
            task = fields.get("bloqueia", "").strip()
            if task.casefold() not in ("", "nada", "nenhum", "nenhuma", "(preencher)"):
                add("bloqueio", item["titulo"], f"{ident} está aberta e registra que bloqueia “{task}”.", ident)
            elif (item.get("dono") or "").strip().casefold() == owner().casefold():
                add("pendencia", item["titulo"], f"{ident} está aberta e atribui a necessidade a {owner()}.", ident)

    worked = [u for u in unlogged if u["trabalho"]]
    if worked:
        add("revisar", f"{len(worked)} conversa(s) mudaram arquivos sem registro",
            "O hook viu a conversa começar e arquivos mudarem, mas o log não existe.", *[u["arquivo"] or u["sessao"] for u in worked[:3]])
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
    commits, today = decision_commits(name), dt.date.today().isoformat()
    for kind, key, fn in (("decisao", "dec", "decisoes.md"), ("dado", "dados", "dados.md"),
                          ("necessidade", "nec", "necessidades.md"), ("duvida", "q", "duvidas.md")):
        for d in p[key]:
            n += 1
            items.append(_item(kind, d, fn, n, name, commits, today))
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
    unlogged = unlogged_sessions(name)
    return {"nome": name, "caminho": str(path), "agora": p["agora"], "agora_texto": read(path / "AGORA.md"),
            "atividade": dt.datetime.fromtimestamp(p["mtime"]).isoformat(timespec="seconds") if p["mtime"] else None,
            "itens": items, "anotacoes": th, "panorama": project_brief(p["agora"], items, unlogged),
            "sessoes_sem_registro": unlogged,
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
    me = owner().casefold()
    waiting = [r for r in pending() if r["estado"] != "respondida"
               and (r["tipo"] != "necessidade" or me in r["responsavel"].casefold())]
    supos = {(p["name"], q["id"]): q.get("suposição adotada", "") for p in map(load, projects()) for q in p["q"]}
    out = {
        "versao": 2, "gerado": dt.datetime.now().isoformat(timespec="seconds"), "hub": str(HUB),
        "dono": owner(), "ativo": active_project(), "projetos": ps,
        "precisa_de_voce": [{**r, "suposicao": supos.get((r["projeto"], r["id"]), "")} for r in waiting],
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
    a.add_argument("--autor", default="dono")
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
        autor = args.autor if is_human(args.autor) or args.autor.startswith("agente") else "agente:" + args.autor
        rec = append_anot(args.projeto, {"autor": autor, "tipo": "resposta", "pai": args.id, "texto": _texto(args)})
    elif args.cmd in ("promover", "arquivar"):
        if args.id not in {t["id"] for t in threads(args.projeto)}:
            sys.exit(f"anotação não encontrada: {args.id}")
        rec = append_anot(args.projeto, {"autor": "dono", "tipo": args.cmd, "pai": args.id})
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


# ================================================================ registrar / status / ver / config / entrada


def cmd_registrar(argv: list) -> None:
    import argparse
    ap = argparse.ArgumentParser(prog="hub registrar", description="Grava um registro com projeto explícito e ID livre.")
    ap.add_argument("projeto")
    ap.add_argument("tipo", choices=list("DNRQdnrq"))
    ap.add_argument("--titulo", required=True)
    for flag in ("em-resumo", "impacto", "explicacao", "decisao", "contexto", "porque", "alternativas", "suposicoes", "fonte", "prazo", "se-nao-responder",
                 "responsavel", "agente", "tarefa", "expira", "valor", "dono", "bloqueia", "suposicao-adotada",
                 "impacto-se-errado", "revisitar-se", "sessao", "status", "substitui"):
        ap.add_argument("--" + flag)
    ap.add_argument("--sensivel", action="store_true", help="marca o item como sensível (o app oculta o corpo)")
    args = vars(ap.parse_args(argv))
    proj, kind, title = args.pop("projeto"), args.pop("tipo"), args.pop("titulo")
    fields = {FIELD_ALIASES.get(k, k): v for k, v in args.items()}
    print(json.dumps(add_record(proj, kind, title, fields, status_ok=True), ensure_ascii=False))


def cmd_config(argv: list) -> None:
    if len(argv) >= 2:
        data = config()
        data[argv[0]] = " ".join(argv[1:])
        HUB.mkdir(parents=True, exist_ok=True)
        CONFIG.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({**config(), "dono_efetivo": owner(), "entrada_efetiva": str(inbox_dir())}, ensure_ascii=False))

# ================================================================ servidor MCP (stdio, JSON-RPC por linha)

MCP_VERSIONS = ("2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26")
MCP_INFO = {"name": "hub", "title": "Agent Hub", "version": "0.1.0"}
MCP_STR = {"type": "string"}
MCP_TOOLS = [
    {"name": "registrar_decisao", "title": "Registrar decisão",
     "description": ("Grava uma decisão no projeto do hub. Ela entra como 'proposta' até o dono aceitar. "
                     "Diga sempre o porquê; se não souber, deixe vazio e o hub grava 'porquê não registrado'. "
                     "Fonte é um link (commit, tarefa, email), nunca o conteúdo. Marque sensivel quando tocar "
                     "dado pessoal, cliente ou dinheiro."),
     "inputSchema": {"type": "object", "additionalProperties": False, "required": ["projeto", "titulo", "decisao"],
                     "properties": {"projeto": {**MCP_STR, "description": "slug do projeto no hub"},
                                    "titulo": MCP_STR, "decisao": {**MCP_STR, "description": "o que foi decidido"},
                                    "em_resumo": {**MCP_STR, "description": "uma frase sem jargão: o que muda para quem usa"},
                                    "impacto": {"type": "string", "enum": ["alto", "médio", "baixo"],
                                                "description": "alto = arquitetura, fluxo do usuário, dados ou API; gera uma página HTML a preencher"},
                                    "porque": MCP_STR, "alternativas": MCP_STR, "suposicoes": MCP_STR,
                                    "fonte": {**MCP_STR, "description": "link para commit, tarefa ou email"},
                                    "prazo": {**MCP_STR, "description": "AAAA-MM-DD até quando o dono deve responder"},
                                    "se_nao_responder": {**MCP_STR, "description": "o que o agente fará se não houver resposta"},
                                    "responsavel": {**MCP_STR, "description": "quem responde pela decisão"},
                                    "agente": {**MCP_STR, "description": "qual agente decidiu"},
                                    "tarefa": MCP_STR, "contexto": MCP_STR, "expira": MCP_STR,
                                    "sensivel": {"type": "boolean"}}},
     "outputSchema": {"type": "object", "required": ["gid", "estado"],
                      "properties": {"gid": MCP_STR, "id": MCP_STR, "projeto": MCP_STR, "arquivo": MCP_STR, "estado": MCP_STR,
                                     "explicacao": MCP_STR, "proximo": MCP_STR}},
     "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False}},
    {"name": "listar_pendencias", "title": "Listar pendências",
     "description": ("Lista o que espera resposta: decisões propostas ou pendentes, dúvidas e necessidades abertas, "
                     "com prazo e o plano 'se não responder'. Use no início da sessão."),
     "inputSchema": {"type": "object", "additionalProperties": False,
                     "properties": {"projeto": {**MCP_STR, "description": "omita para todos os projetos"}}},
     "outputSchema": {"type": "object", "required": ["pendencias"],
                      "properties": {"pendencias": {"type": "array", "items": {"type": "object"}}}},
     "annotations": {"readOnlyHint": True}},
]


def mcp_call(name: str, args: dict) -> dict:
    if not isinstance(args, dict) or not all(isinstance(v, (str, bool)) for v in args.values()):
        raise SystemExit("argumentos devem ser texto (sensivel pode ser booleano)")
    if name == "registrar_decisao":
        args = dict(args)
        proj, title = args.pop("projeto", ""), args.pop("titulo", "")
        return add_record(proj, "D", title, {FIELD_ALIASES.get(k, k): v for k, v in args.items()})
    if args.get("projeto") and not (HUB / args["projeto"] / "AGORA.md").exists():
        raise SystemExit(f"projeto não existe: {args['projeto']}")
    return {"pendencias": pending(args.get("projeto") or None)}


def mcp_handle(msg: dict):
    method, params, mid = msg.get("method"), msg.get("params") or {}, msg.get("id")
    caps = {"tools": {"listChanged": False}}
    if method == "server/discover":
        result = {"supportedVersions": list(MCP_VERSIONS), "capabilities": caps, "serverInfo": MCP_INFO,
                  "instructions": "Registre decisões do projeto com registrar_decisao; leia listar_pendencias ao começar."}
    elif method == "initialize":  # clientes anteriores a 2026-07-28
        asked = params.get("protocolVersion")
        result = {"protocolVersion": asked if asked in MCP_VERSIONS else MCP_VERSIONS[0],
                  "capabilities": caps, "serverInfo": MCP_INFO}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": MCP_TOOLS, "ttlMs": 3_600_000, "cacheScope": "public"}
    elif method == "tools/call":
        name = params.get("name")
        if name not in {t["name"] for t in MCP_TOOLS}:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32602, "message": f"ferramenta desconhecida: {name}"}}
        try:
            data = mcp_call(name, params.get("arguments") or {})
            result = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}],
                      "structuredContent": data, "isError": False}
        except SystemExit as exc:
            result = {"content": [{"type": "text", "text": str(exc)}], "isError": True}
        except Exception as exc:
            result = {"content": [{"type": "text", "text": f"erro interno: {type(exc).__name__}: {exc}"[:300]}], "isError": True}
    elif mid is None:
        return None  # notificação (ex.: notifications/initialized)
    else:
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"método desconhecido: {method}"}}
    if mid is None:
        return None
    return {"jsonrpc": "2.0", "id": mid, "result": {"resultType": "complete", **result}}


def cmd_mcp() -> None:
    """Servidor MCP por stdio: cada linha é uma mensagem JSON-RPC. Sem estado entre chamadas."""
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            reply = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "JSON inválido"}}
        else:
            reply = mcp_handle(msg) if isinstance(msg, dict) else None
        if reply is not None:
            sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
            sys.stdout.flush()


# ================================================================ onboarding de agente: hub info / hub adotar

REPO_MARK = "<!-- hub:projeto"


def repo_block(proj: str) -> str:
    """Bloco único de instruções: vive no AGENTS.md; o CLAUDE.md só importa o AGENTS.md."""
    return f"""{REPO_MARK} (gerenciado por `hub adotar`; não edite à mão) -->
## Hub de rastreabilidade
Este repositório pertence ao projeto `{proj}` do hub ({HUB / proj}). Registre ali, no momento em que acontece, o que
foi decidido, o que falta, o que foi obtido e o que só o dono pode responder.

- Grave com `hub registrar {proj} D|N|R|Q --titulo "…"` ou, sem hook, pela ferramenta MCP `registrar_decisao`.
  O comando escolhe o ID e escreve `projeto: {proj}` no registro. Fora deste projeto, cite IDs como `{proj}/D-004`.
- Escreva para quem não leu o código: comece pelo efeito para quem usa, explique cada termo técnico e diga de onde
  veio o problema. Numa decisão, `--em-resumo` é uma frase assim; depois vêm `--decisao` e `--porque`, e quando houver
  `--alternativas`, `--suposicoes`, `--fonte` (link para commit, tarefa ou email), `--prazo`, `--se-nao-responder`
  e `--responsavel`.
- Decisão grande (arquitetura, fluxo do usuário, dados, API, migração) leva `--impacto alto`. O hub cria uma página em
  `viz/` com antes/depois para quem usa, o fluxo em diagrama, o efeito no sistema, os testes e como desfazer.
  Preencha todas as seções e apague a linha de rascunho antes de encerrar.
- Se ninguém disse o motivo, escreva literalmente "porquê não registrado". Nunca invente motivo nem fonte.
- Decisão de agente entra como `proposta`. Só o dono a muda para `aceita`. Os outros estados são `pendente`,
  `não verificada` e `substituída por D-0xx`.
- Privacidade: guarde só o link para o conteúdo (email, documento, conversa), nunca o conteúdo copiado.
  Use `--sensivel` quando o registro tocar dado pessoal, cliente ou dinheiro.
- Commit que aplica uma decisão leva no fim da mensagem a linha `Decision: {proj}/D-004`.
- No início da conversa, leia as pendências nas linhas `[hub]`. Se um prazo venceu, aplique o plano
  "se não responder" e registre o que fez.
- Log da conversa: o caminho vem nas linhas `[hub]`. {LOG_GUIDANCE}
- Comentários do dono chegam como linhas `[hub]`. Responda com `hub responder {proj} <A-id> --texto "…"`.
- Formatos completos: {HUB / 'PROTOCOLO.md'}. Para relembrar tudo: `hub info`.
{MARK_END}"""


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
    dono = owner()
    print(f"""HUB — instruções para o agente (leia tudo e execute os passos)

O que é: ~/hub guarda, por projeto, o que os agentes decidem, precisam, obtêm e perguntam, para que a próxima
conversa (sua ou de outro agente) continue de onde parou e para que {dono} entenda o que foi feito. O dono lê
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
     - decisões já tomadas aqui: {cli} registrar <projeto> D --titulo … --decisao … --porque … --alternativas …
     - resultados obtidos:       {cli} registrar <projeto> R --titulo … --valor … --fonte …
     - o que só {dono} responde:  {cli} registrar <projeto> Q --titulo … --suposicao-adotada … --prazo …
     - motivo desconhecido → deixe sem --porque; o hub grava "porquê não registrado"
     - crie o log desta conversa em sessoes/AAAA-MM-DD_<agente>-adocao.md com o que foi feito até aqui
   O comando escolhe o ID e grava `projeto:`; agentes sem hook usam o servidor MCP (`{cli} mcp`).
4. A partir daqui, registre na hora em que acontecer. {LOG_GUIDANCE}
   Visualizações HTML vão só em {HUB}/<projeto>/viz/.
5. Se o hook de parada pedir registro, use exatamente o caminho de log que ele indicar.
6. Responda a {dono} em uma linha: projeto ligado, quantos registros criou (IDs) e o que ficou em aberto.
""" + ("" if all(hk.values()) else
       "\nOBS.: hooks ausentes → peça ao dono para rodar `hub install`. Sem hooks o hub funciona, mas o contexto\n"
       "não é carregado sozinho em conversas novas (rode `hub context` no início, nesse caso).\n"))


def upsert_repo_block(text: str, new: str) -> str:
    if REPO_MARK in text:
        return re.sub(re.escape(REPO_MARK) + r".*?" + re.escape(MARK_END), lambda _: new, text, flags=re.S)
    return (text.rstrip() + "\n\n" if text.strip() else "") + new + "\n"


def cmd_adotar(name: str) -> None:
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
    # O Claude Code lê CLAUDE.md; a importação evita duas cópias das instruções.
    text = read(claude)
    text2 = re.sub(re.escape(REPO_MARK) + r".*?" + re.escape(MARK_END) + r"\n?", "", text, flags=re.S)
    if not re.search(r"(?m)^@AGENTS\.md\s*$", text2):
        text2 = "@AGENTS.md\n" + ("\n" + text2.lstrip() if text2.strip() else "")
    if text2 != text:
        claude.write_text(text2, encoding="utf-8")
        done.append(claude.name)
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


def mcp_install(dry: bool) -> list:
    """Registra `hub mcp` no Claude Code (escopo do usuário) e no Codex."""
    out = []
    cmd = ["python3", str(HUB / "hub.py"), "mcp"]
    claude = shutil.which("claude")
    if claude:
        listed = subprocess.run([claude, "mcp", "get", "hub"], capture_output=True, text=True, timeout=20)
        if listed.returncode == 0:
            out.append("Claude Code: servidor MCP `hub` já registrado")
        elif not dry:
            res = subprocess.run([claude, "mcp", "add", "--scope", "user", "hub", "--", *cmd],
                                 capture_output=True, text=True, timeout=20)
            out.append("Claude Code: servidor MCP `hub` registrado" if res.returncode == 0
                       else f"Claude Code: falhou ao registrar MCP ({res.stderr.strip()[:120]})")
        else:
            out.append("Claude Code: registraria o servidor MCP `hub`")
    else:
        out.append(f"Claude Code não encontrado. Para registrar à mão: claude mcp add --scope user hub -- {' '.join(cmd)}")
    path = Path("~/.codex/config.toml").expanduser()
    text = read(path)
    if "[mcp_servers.hub]" in text:
        out.append(f"{path}: servidor MCP `hub` já presente")
    else:
        if not dry:
            path.parent.mkdir(parents=True, exist_ok=True)
            backup(path)
            path.write_text((text.rstrip() + "\n\n" if text.strip() else "")
                            + f'[mcp_servers.hub]\ncommand = "python3"\nargs = ["{HUB / "hub.py"}", "mcp"]\n', encoding="utf-8")
        out.append(f"{path}: servidor MCP `hub`")
    return out


def cmd_install(dry: bool) -> None:
    log = []
    same_dir = HUB.exists() and SRC == HUB.resolve()
    if not same_dir:
        if not dry:
            HUB.mkdir(parents=True, exist_ok=True)
            for name in ("PROTOCOLO.md", "hub.py", "LEIA-ME.md", "arquitetura.html", "explicacao-modelo.html"):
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
    log += mcp_install(dry)
    if not dry:
        cmd_index(quiet=True)
        log.append(f"dashboard: {HUB / 'index.html'}")
    print(("[dry-run] nada foi escrito\n" if dry else "") + "\n".join(f"• {l}" for l in log))
    print("\nCodex: abra o codex e rode /hooks para revisar e confiar nos 2 hooks novos (hooks não confiáveis são ignorados).")
    if "dono" not in config():
        print("\nDefina quem responde pelo hub: hub config dono <seu nome>  (aparece em 'Precisa de você')")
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
        elif cmd == "registrar":
            cmd_registrar(rest)
        elif cmd == "status":
            print(json.dumps(set_status(rest[0], " ".join(rest[1:])), ensure_ascii=False))
        elif cmd == "ver":
            print(find_record(rest[0])["texto"])
        elif cmd == "pendencias":
            print(json.dumps(pending(rest[0] if rest else None), ensure_ascii=False, indent=2))
        elif cmd == "config":
            cmd_config(rest)
        elif cmd == "entrada":
            print(json.dumps(ingest_inbox(), ensure_ascii=False, indent=2))
        elif cmd == "mcp":
            cmd_mcp()
        elif cmd == "install":
            cmd_install(dry="--dry-run" in rest)
        else:
            sys.exit(f"comando desconhecido: {cmd}\n{__doc__}")
    except IndexError:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])

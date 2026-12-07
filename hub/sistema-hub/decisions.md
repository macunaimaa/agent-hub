# Decisions — sistema-hub
<!-- append-only. Format in ~/hub/PROTOCOL.md. New entries go at the END. -->

## D-001 · 2026-11-19 · Pasta central ~/hub em vez de pasta por repo
- status: accepted
- task: setup
- context: projetos com e sem código (trabalho, clientes, estudos); vários agentes precisam escrever no mesmo lugar
- decision: um hub central `~/hub/<projeto>/`; repos só apontam com a linha `hub: <projeto>` no AGENTS.md/CLAUDE.md
- alternatives: `.agent/` dentro de cada repo — perde projetos sem repo e espalha o histórico
- revisit if: precisar versionar o histórico junto do código de um cliente
- session: sessions/2026-11-19_criacao-do-hub.md

## D-002 · 2026-11-19 · Organizar por data, não por macrotask/chat
- status: accepted
- task: setup
- context: escolher pasta na hora de salvar exige decisão; com TDAH isso vira atrito e arquivo no lugar errado
- decision: arquivos com prefixo `AAAA-MM-DD_slug`; macrotask vira campo `tarefa:` e é filtrável no dashboard
- alternatives: subpastas por macrotask — exige decidir a taxonomia antes; por chat — ID de chat não significa nada depois
- revisit if: um projeto passar de ~100 sessões e o filtro não der conta
- session: sessions/2026-11-19_criacao-do-hub.md

## D-003 · 2026-11-19 · Agente escreve as dúvidas, Formiga só responde
- status: accepted
- task: setup
- context: manter dúvidas no Notion durante a execução (como o amigo faz) depende de disciplina manual
- decision: o agente registra cada dúvida em `duvidas.md` com a suposição adotada e continua; Formiga responde depois do `→`; a próxima sessão aplica
- alternatives: Notion manual — não funciona pro fluxo dele; bloquear e perguntar no chat — trava o agente e a resposta se perde no chat
- revisit if: as suposições erradas começarem a custar retrabalho grande
- session: sessions/2026-11-19_criacao-do-hub.md

## D-004 · 2026-11-19 · Markdown + script stdlib, sem ferramenta externa
- status: accepted
- task: setup
- context: Backlog.md, Cline Memory Bank, claude-mem, vaults Obsidian já existem
- decision: 5 arquivos markdown por projeto + `hub.py` (só stdlib) que gera um dashboard HTML; dá pra abrir no Obsidian se quiser
- alternatives: Backlog.md — focado em tarefas/kanban, não em decisões e dados; claude-mem — só Claude Code e caixa-preta; Memory Bank — reescreve arquivos em vez de append, perde histórico
- revisit if: quiser busca semântica ou vários humanos editando
- session: sessions/2026-11-19_criacao-do-hub.md

## D-005 · 2026-11-19 · Carregar contexto por hook, não por instrução
- status: accepted
- task: v2
- context: na v1 o agente tinha que lembrar de ler AGORA.md; se esquecesse, a continuidade quebrava sem aviso
- decision: hook SessionStart (Claude Code e Codex) roda `hub hook start` e injeta AGORA, respostas pendentes e decisões vigentes
- alternatives: só instrução no CLAUDE.md/AGENTS.md — depende do modelo obedecer; MCP de memória — mais uma peça para manter
- revisit if: o Cowork ganhar hooks, ou o contexto injetado passar de ~60 linhas
- session: sessions/2026-11-19_criacao-do-hub.md

## D-006 · 2026-11-19 · Log por conversa, escrito a cada turno
- status: accepted
- supersedes: passo "fim da sessão" da v1
- task: v2
- context: o agente não sabe quando a conversa acaba; o passo final da v1 raramente rodaria
- decision: um arquivo por conversa (`AAAA-MM-DD_<agente>-<id>.md`, nome dado pelo hook) com um bloco `###` por turno com trabalho
- alternatives: hook SessionEnd gerando resumo — só roda shell, não tem o modelo para resumir
- revisit if: os logs ficarem longos demais para ler
- session: sessions/2026-11-19_criacao-do-hub.md

## D-007 · 2026-11-19 · Stop hook cobra registro quando o código mudou
- status: accepted
- task: v2
- context: registrar "na hora" ainda depende do agente; precisava de um detector objetivo
- decision: no Stop, se arquivos do repo (git status) mudaram depois do último log desta conversa, bloqueia uma vez com instrução de registrar; `stop_hook_active` evita loop
- alternatives: bloquear sempre — irritante e caro; nunca cobrar — volta ao problema da v1
- revisit if: as cobranças virarem ruído (muitas por conversa) ou não pegarem decisões sem mudança de código
- session: sessions/2026-11-19_criacao-do-hub.md

## D-008 · 2026-11-19 · Instrução global curta; detalhes só no PROTOCOLO.md
- status: accepted
- task: v2
- context: estudo da ETH (ICLR 2026) mostra que instruções extras em arquivos de contexto são seguidas, mas custam mais de 20% em inferência
- decision: bloco global de 3 linhas que só vale quando há linhas `[hub]`; formatos lidos só quando for escrever
- alternatives: protocolo inteiro no CLAUDE.md — custo fixo em toda conversa, inclusive as que não são de projeto
- revisit if: o piloto mostrar formato errado com frequência (`hub check`)
- session: sessions/2026-11-19_criacao-do-hub.md

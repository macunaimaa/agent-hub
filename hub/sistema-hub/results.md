# Results — sistema-hub
<!-- append-only. Always with a reproducible source. -->

## R-001 · 2026-11-19 · Padrões existentes pesquisados
- value: Cline Memory Bank, ADRs (Nygard 2011) + AGENTS.md, Backlog.md, claude-mem, vaults Obsidian para agentes
- source: pesquisa web na sessão de criação; links na sessão
- task: setup
- session: sessions/2026-11-19_criacao-do-hub.md

## R-002 · 2026-11-19 · Efeito de arquivos de contexto (AGENTS.md) em agentes
- value: gerados por LLM −2 a −3% de sucesso; escritos por humanos +4%; ambos +20% de custo; instruções são bem seguidas
- source: Gloaguen et al., "Evaluating AGENTS.md", ICLR 2026, arXiv 2602.11988
- task: v2
- session: sessions/2026-11-19_criacao-do-hub.md

## R-003 · 2026-11-19 · Teste simulado dos hooks
- value: injeção de contexto ok; cobrança dispara com 2 arquivos alterados; sem loop com stop_hook_active; pasta sem .hub não recebe nada; roda em Python 3.9
- source: simulação local com JSON de hook em stdin (sem modelo real no loop)
- task: v2
- session: sessions/2026-11-19_criacao-do-hub.md

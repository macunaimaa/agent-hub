# Dados obtidos — sistema-hub
<!-- append-only. Sempre com fonte reproduzível. -->

## R-001 · 2026-11-19 · Padrões existentes pesquisados
- valor: Cline Memory Bank, ADRs (Nygard 2011) + AGENTS.md, Backlog.md, claude-mem, vaults Obsidian para agentes
- fonte: pesquisa web na sessão de criação; links na sessão
- tarefa: setup
- sessão: sessoes/2026-11-19_criacao-do-hub.md

## R-002 · 2026-11-19 · Efeito de arquivos de contexto (AGENTS.md) em agentes
- valor: gerados por LLM −2 a −3% de sucesso; escritos por humanos +4%; ambos +20% de custo; instruções são bem seguidas
- fonte: Gloaguen et al., "Evaluating AGENTS.md", ICLR 2026, arXiv 2602.11988
- tarefa: v2
- sessão: sessoes/2026-11-19_criacao-do-hub.md

## R-003 · 2026-11-19 · Teste simulado dos hooks
- valor: injeção de contexto ok; cobrança dispara com 2 arquivos alterados; sem loop com stop_hook_active; pasta sem .hub não recebe nada; roda em Python 3.9
- fonte: simulação local com JSON de hook em stdin (sem modelo real no loop)
- tarefa: v2
- sessão: sessoes/2026-11-19_criacao-do-hub.md

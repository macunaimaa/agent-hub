# Hub — rastreabilidade de projetos com agentes (v2)

Arquitetura completa: `arquitetura.html` (abra no navegador).

## Instalar (uma vez)
```bash
cd ~/Downloads && unzip -o hub.zip
python3 hub/hub.py install --dry-run     # mostra o que muda, não escreve nada
python3 hub/hub.py install
```
Depois, no Codex: rode `/hooks` e confie nos dois hooks do hub (hooks não confiados são ignorados).
Se `hub` não for encontrado: `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc`

O install:
- copia para `~/hub` (ou `$HUB_DIR`), sem tocar em projetos que já existem
- cria o comando `hub`
- adiciona 3 linhas em `~/.claude/CLAUDE.md` e `~/.codex/AGENTS.md`
- adiciona os hooks SessionStart/Stop em `~/.claude/settings.json` e `~/.codex/hooks.json`, preservando os seus
- libera escrita em `~/hub` (Claude: `additionalDirectories`; Codex: `writable_roots`)
- faz backup `.bak-hub` de cada arquivo que altera; rodar de novo não duplica nada

## Ligar um projeto
```bash
cd ~/work/meu-repo
hub link meu-projeto     # cria .hub aqui e ~/hub/meu-projeto/
hub context              # mostra o que o agente vai receber no início
```

## Uso diário
- `hub open`: dashboard. Comece por "Precisa de você" e responda depois do `→` em `duvidas.md`.
- `hub stats`: quantas conversas com trabalho foram registradas.
- `hub check`: registros malformados.

## Cowork
Não tem hooks. Dê acesso à pasta `~/hub` e cole a saída de `hub context` (rodado na pasta do projeto) nas instruções do projeto no Cowork.

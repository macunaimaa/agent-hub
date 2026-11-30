<img src="docs/icon.png" width="96" alt="Ícone do Agent Hub">

# Agent Hub

Rastreabilidade para trabalho feito com agentes de código (Claude Code, Codex). Cada projeto ganha uma pasta em
`~/hub/<projeto>/` onde os agentes registram, na hora em que acontece, o que decidiram, o que precisam, o que
obtiveram e o que perguntam. O **Agent Hub** é o app de macOS para ler tudo isso em ordem e comentar qualquer item ou
trecho de visualização HTML; comentários do tipo "Perguntar ao agente" chegam ao agente na próxima conversa do
projeto, e a resposta dele volta para o app.

[Guia ilustrado do app e da CLI](docs/guia.html) · Abra o arquivo no navegador após baixar ou clonar o repositório.

![Agent Hub](docs/screenshot.png)

O sistema tem duas partes:

- **hub** (`hub/hub.py`): CLI em Python, só biblioteca padrão (Python 3.9+). Instala hooks de início e de parada no
  Claude Code e no Codex: o hook de início injeta o contexto do projeto (estado atual, decisões vigentes, dúvidas
  abertas, comentários esperando resposta); o de parada cobra o registro quando o código mudou e a conversa não
  registrou nada. Os arquivos são markdown simples, legíveis sem o app.
- **Agent Hub** (`app/AgentHub`): app SwiftUI nativo, macOS 14+, sem dependências. Só lê `hub snapshot` e só escreve
  por comandos do CLI; os arquivos do hub continuam sendo a fonte da verdade. Atualiza sozinho quando algo muda em
  `~/hub` (FSEvents).

## Instalação

### 1. O hub

```bash
git clone https://github.com/macunaimaa/agent-hub.git
cd agent-hub
python3 hub/hub.py install --dry-run   # mostra o que vai mudar, sem escrever nada
python3 hub/hub.py install
```

O `install`:

- copia o hub para `~/hub` (ou `$HUB_DIR`) sem tocar em projetos existentes e cria o comando `~/.local/bin/hub`;
- acrescenta um bloco curto em `~/.claude/CLAUDE.md` e `~/.codex/AGENTS.md`;
- registra os hooks `SessionStart`/`Stop` em `~/.claude/settings.json` e `~/.codex/hooks.json`, preservando os hooks
  que já existem;
- libera escrita em `~/hub` (`additionalDirectories` no Claude Code, `writable_roots` no Codex);
- faz backup `.bak-hub` de cada arquivo que altera. Rodar de novo não duplica nada.

No Codex, rode `/hooks` uma vez e confie nos dois hooks do hub (hooks não confiados são ignorados).
Se `hub` não for encontrado, ponha `~/.local/bin` no `PATH`.

### 2. O app

A distribuição pública por DMG ainda está pendente. As versões publicadas aparecem em [Releases](https://github.com/macunaimaa/agent-hub/releases).

Para compilar você mesmo (Xcode ou Command Line Tools com Swift 5.9+):

```bash
cd app/AgentHub
swift build                 # desenvolvimento
scripts/build-app.sh        # gera build/Agent Hub.app (universal, assinatura ad-hoc)
scripts/make-icon.sh        # regera o ícone (desenhado por código em scripts/make-icon.swift)
```

## Uso com agentes

Numa pasta de trabalho, peça ao agente para rodar `hub info` e seguir as instruções. Ele vai rodar
`hub adotar <projeto>`, que cria um arquivo `.hub` na pasta, a pasta do projeto em `~/hub/` e um bloco curto no
`AGENTS.md`/`CLAUDE.md` do repositório. A partir daí, toda conversa nessa pasta começa com linhas `[hub]` no contexto
e o agente registra conforme `hub/PROTOCOLO.md`.

| Arquivo em `~/hub/<projeto>/` | Conteúdo | ID |
|---|---|---|
| `AGORA.md` | objetivo, onde parou, próximo passo, bloqueio | — |
| `decisoes.md` | escolhas com contexto, alternativas e quando revisitar | `D-` |
| `necessidades.md` | o que falta (acesso, dado, pessoa) | `N-` |
| `dados.md` | resultados obtidos, sempre com fonte | `R-` |
| `duvidas.md` | perguntas para você, com a suposição adotada | `Q-` |
| `sessoes/` | um log por conversa | — |
| `viz/` | visualizações HTML | — |
| `anotacoes.jsonl` | seus comentários feitos no app (append-only) | `A-` |

Pastas sem `.hub` usam o **projeto ativo**, escolhido no app (menu de contexto do projeto, "Tornar projeto ativo")
ou com `hub ativar <projeto>`.

Comandos do dia a dia: `hub eu` (o que precisa de você), `hub open` (dashboard HTML), `hub stats` (conversas com
trabalho vs. conversas registradas), `hub check` (registros malformados). Lista completa: `hub help`.

## O app

A janela mantém todos os projetos à vista enquanto você acompanha um deles em detalhe. O desenho da interface está
em [`docs/estudo-ux.md`](docs/estudo-ux.md).

- **Projetos e atividade geral** mostram contadores desde a última visita e um feed dos projetos. O código e a cor identificam a origem de cada atualização. Abra a paleta para mudar o nome exibido e a cor do projeto.
- **Trilha de navegação** mostra a origem, o projeto e o registro em leitura. A seta (⌘[) permite retomar uma busca, um registro ou a lista anterior.
- **Modo Foco** (⌘⇧F) abre o registro com um editor Markdown. Os rascunhos são salvos neste Mac e ficam disponíveis em **Rascunhos**. A visão geral pode ser silenciada durante a escrita.
- **Resumo por categoria** mostra a contagem e o último registro de cada tipo no projeto em foco. Clique em
  uma categoria para filtrar a linha do tempo ou recolha o resumo para dar mais espaço à lista.
- **Linha do tempo** organiza a atividade do projeto por dia, tarefa e horário disponível. Os turnos mostram o
  que o agente fez. Registros que só têm data aparecem como **Sem hora**. Abra **Estado do projeto** para
  consultar o próximo passo.
- **Ações da janela** incluem Nova anotação (⌘N), Buscar (⌘K), Precisa de você (pendências) e Conversas
  (comentários e respostas dos agentes).
- **Inspetor**: campos do item, turnos das conversas e os comentários, com o compositor fixo embaixo (Return envia).
  Tipos de comentário: Comentário, Perguntar ao agente, Dúvida para depois, Entendi, Não entendi.
- **Arquivos HTML** reúne as páginas em `viz/` por projeto. Importe uma página ou uma pasta com recursos, filtre por título ou caminho e use **Abrir com** para escolher um aplicativo externo. No terminal, use `hub html [projeto] [--json]` e `hub importar-html <projeto> <arquivo-ou-pasta>`.
- **Visualizações**: o HTML ocupa a área principal e os comentários ficam no inspetor. Selecione um trecho e clique
  em "Comentar"; os trechos comentados ficam destacados e clicar num deles leva ao comentário.
- **Captura rápida**: ícone na barra de menus ou atalho global ⌥⌘H, de qualquer app.
- Liquid Glass no macOS 26 ou mais novo; material translúcido no 14 e no 15.

![Conversas](docs/screenshot-conversas.png)

## Arquitetura

`hub/arquitetura.html` (abra no navegador) explica o ciclo de uma conversa, o que é garantido e o que depende do
agente, o formato de cada arquivo, os modos de falha e o que fica salvo. O projeto de exemplo `hub/sistema-hub/`
traz as decisões de design do próprio hub. O contrato entre app e CLI está em `SPEC.md`; o formato JSON do snapshot
em `app/AgentHub/Sources/AgentHub/Core/Models.swift` e um exemplo real em `fixtures/snapshot.json`.

```
agent-hub/
  hub/            CLI (hub.py), protocolo, template de projeto, projeto de exemplo, arquitetura.html
  app/AgentHub/   pacote SwiftPM do app (Core, UI, Viz, Support) e scripts de build, DMG e release
  fixtures/       saída real de `hub snapshot`
  docs/           screenshot e notas de release
```

## Limitações

- Só macOS 14 ou mais novo. O app depende de `/usr/bin/python3` (vem com as Command Line Tools; o macOS pede para
  instalar na primeira execução se faltar).
- O registro depende do agente seguir o protocolo. Os hooks garantem o contexto no início e a cobrança no fim, mas não
  garantem a qualidade do que é escrito; `hub stats` mostra a adesão real.
- Comentários "Perguntar ao agente" só são entregues quando uma conversa nova começa no projeto (não há push para uma
  conversa já aberta).
- O Cowork e outros agentes sem hooks precisam receber o contexto à mão (`hub context` na pasta do projeto).
- Um usuário por hub; não há sincronização entre máquinas nem controle de concorrência além de arquivos append-only.
- Estado de "lido" das respostas fica nas preferências do app, não no hub.

## Desenvolvimento

- O app nunca lê nem escreve o markdown do hub. Escrita nova = comando novo no `hub.py` (com saída JSON) + método em
  `HubCLI`. Texto livre do usuário vai sempre por stdin (`--texto -`).
- Mudou o formato do snapshot: atualize `hub.py`, `Models.swift` e `fixtures/snapshot.json` juntos.
- `AGENTHUB_SELECT="projeto|D-004"` abre o app direto num item e `AGENTHUB_VIEW=hoje|precisa|conversas` numa
  vista (úteis para testes e capturas de tela).
- Release: `VERSION=x.y.z app/AgentHub/scripts/release.sh` (Developer ID, notarização, grampo e Release no GitHub).

## Licença

MIT. Veja `LICENSE`.

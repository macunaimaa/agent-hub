<img src="docs/icon.png" width="96" alt="Ícone do Agent Hub">

# Agent Hub

Rastreabilidade para trabalho feito com agentes de código (Claude Code, Codex). Cada projeto ganha uma pasta em
`~/hub/<projeto>/` onde os agentes registram, na hora em que acontece, o que decidiram, o que precisam, o que
obtiveram e o que perguntam. O **Agent Hub** é o app de macOS para ler tudo isso em ordem e comentar qualquer item ou
trecho de visualização HTML; comentários do tipo "Perguntar ao agente" chegam ao agente na próxima conversa do
projeto, e a resposta dele volta para o app.

| Quero… | Onde encontrar |
|---|---|
| Aprender a usar o app e a CLI | [Guia ilustrado](docs/guia.html). Depois de clonar o repo, execute `open docs/guia.html` no Mac. |
| Consultar os comandos no GitHub | [Manual da CLI](hub/LEIA-ME.md) |
| Orientar um agente sobre o que registrar | [Protocolo e formatos](hub/PROTOCOLO.md) |
| Entender a navegação e o armazenamento | [Desenho da interface](docs/estudo-ux.md) e [contrato técnico](SPEC.md) |
| Testar uma contribuição | [Desenvolvimento e testes](#desenvolvimento-e-testes) |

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

O app roda no macOS 14 ou posterior. Para compilar, use um SDK do macOS que inclua as APIs de Liquid Glass do macOS 26. O build foi verificado com Xcode 27.0 e Swift 6.4.

```bash
cd app/AgentHub
swift build                 # desenvolvimento
scripts/build-app.sh        # gera build/Agent Hub.app (universal, assinatura ad-hoc)
open "build/Agent Hub.app"
```

## Uso com agentes

Numa pasta de trabalho, peça ao agente para rodar `hub info` e seguir as instruções. Ele vai rodar
`hub adotar <projeto>`, que cria um arquivo `.hub` na pasta, a pasta do projeto em `~/hub/` e o bloco único de
instruções no `AGENTS.md` do repositório. O `CLAUDE.md` só importa esse arquivo (`@AGENTS.md`). A partir daí, toda
conversa nessa pasta começa com linhas `[hub]` no contexto, incluindo o que ficou pendente da sessão anterior.

O agente grava com `hub registrar <projeto> D|N|R|Q`. O comando escolhe o ID, escreve `projeto:` e faz toda decisão
de agente entrar como **proposta**. Você aceita no app ou com `hub status <projeto>/D-004 aceita`. Agentes sem hook,
como bots, usam o servidor MCP (`hub mcp`, ferramentas `registrar_decisao` e `listar_pendencias`), que o
`hub install` registra no Claude Code e no Codex. Agentes na nuvem podem gravar um JSON numa pasta sincronizada
(`hub config entrada <pasta>`), recurso ainda experimental.

Toda decisão traz `em resumo`, uma frase sem jargão sobre o que muda para quem usa. Uma decisão grande
(`--impacto alto`: arquitetura, fluxo do usuário, dados, API, migração) faz o hub gerar uma página de explicação em
`viz/`, com antes e depois para quem usa, o fluxo em diagrama, o efeito no sistema, os testes e como desfazer. O app
mostra essa página como rascunho até o agente terminar. Aceite e pendência podem ser desfeitos no app (⌘Z ou
"Mudar estado").

O formato completo está na [especificação v0.1](spec/v0.1.md). Ela cobre IDs globais (`focusd-lp/D-004`), estados,
os campos porquê, alternativas, suposições, fonte, prazo e "se não responder", privacidade (só links e a marca
`sensível`) e a linha `Decision: <projeto>/D-004` nos commits.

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

Diga ao hub quem você é uma vez: `hub config dono <seu nome>`. É o nome que aparece em "Precisa de você".

Comandos do dia a dia: `hub eu` (o que precisa de você), `hub open` (dashboard HTML), `hub stats` (conversas com
trabalho vs. conversas registradas), `hub check` (registros malformados). Lista completa: `hub help`.

## Panorama entre projetos

Com dois ou mais projetos, a janela abre no **Panorama**. Use **⌘1** para retornar. Os filtros contam projetos afetados. Uma necessidade concluída que continua citada como bloqueio em `AGORA.md`, por exemplo, aparece em **Revisar**. Expanda o projeto, abra as duas fontes e volte pela trilha. **Perguntar ao agente** prepara uma pergunta editável para a próxima conversa daquele projeto. O terminal usa as mesmas regras em `hub panorama` e `hub panorama <projeto> --json`.

## O app

A janela mantém todos os projetos à vista enquanto você acompanha um deles em detalhe. O desenho da interface está
em [`docs/estudo-ux.md`](docs/estudo-ux.md).

- **Projetos e atividade geral** mostram contadores desde a última visita e um feed dos projetos. O código e a cor identificam a origem de cada atualização. Abra a paleta para mudar o nome exibido e a cor do projeto.
- **Trilha de navegação** mostra a origem, o projeto e o registro em leitura. A seta (⌘[) permite retomar uma busca, um registro ou a lista anterior.
- **Modo Foco** (⌘⇧F) abre o registro com um editor Markdown. Os rascunhos são salvos neste Mac e ficam disponíveis em **Rascunhos**. A visão geral pode ser silenciada durante a escrita.
- **Resumo por categoria** mostra a contagem e o último registro de cada tipo no projeto em foco. Clique em
  uma categoria para filtrar a linha do tempo ou recolha o resumo para dar mais espaço à lista.
- **Linha do tempo** organiza a atividade do projeto por dia, tarefa e horário disponível. Os turnos mostram o
  que o agente fez. Registros que só têm data aparecem em **Registros do dia sem horário**. O próximo passo aparece no cabeçalho. Use **Ver estado completo** para consultar o objetivo e onde o agente parou.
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

O [documento de arquitetura](hub/arquitetura.html) explica o ciclo de uma conversa, o que é garantido e o que depende do
agente, o formato de cada arquivo, os modos de falha e o que fica salvo. O projeto de exemplo `hub/sistema-hub/`
traz as decisões de design do próprio hub. Consulte o [contrato entre o app e a CLI](SPEC.md), os [tipos do snapshot](app/AgentHub/Sources/AgentHub/Core/Models.swift) e um [exemplo de JSON](fixtures/snapshot.json).

```
agent-hub/
  hub/            CLI (hub.py), protocolo, template de projeto, projeto de exemplo, arquitetura.html
  app/AgentHub/   pacote SwiftPM do app (Core, UI, Viz, Support) e scripts de build, DMG e release
  fixtures/       saída real de `hub snapshot`
  docs/           guia HTML, estudo da interface e capturas de tela
  tests/          testes da CLI em pastas temporárias
```

## Limitações

- Só macOS 14 ou mais novo. O app depende de `/usr/bin/python3` (vem com as Command Line Tools; o macOS pede para
  instalar na primeira execução se faltar).
- O registro depende do agente seguir o protocolo. Os hooks garantem o contexto no início e a cobrança no fim, mas não
  garantem a qualidade do que é escrito; `hub stats` mostra a adesão real.
- Comentários "Perguntar ao agente" só são entregues quando uma conversa nova começa no projeto (não há push para uma
  conversa já aberta).
- O Cowork e outros agentes sem hooks precisam receber o contexto à mão (`hub context` na pasta do projeto) ou usar o
  servidor MCP.
- Um usuário por hub. A pasta de troca para agentes na nuvem ainda não foi testada com uma pasta sincronizada real.
- Estado de "lido" das respostas fica nas preferências do app, não no hub.

## Desenvolvimento e testes

Na raiz do repositório, rode a suíte da CLI e compile o app. Os testes criam hubs temporários e exercitam o catálogo, os recursos de uma publicação, conflitos de importação e IDs de anotação inválidos.

```bash
python3 -m unittest discover -s tests -v
swift build --package-path app/AgentHub
```

Para experimentar a biblioteca em um hub descartável, execute o bloco abaixo na raiz do repositório. Ao abrir o projeto **demo**, clique em **Arquivos HTML** e procure pelo guia.

```bash
(
  export HUB_DIR="$(mktemp -d)"
  cp hub/hub.py "$HUB_DIR/"
  python3 hub/hub.py new demo
  python3 hub/hub.py importar-html demo docs
  python3 hub/hub.py html demo --json
  app/AgentHub/scripts/build-app.sh
  open -n --env HUB_DIR="$HUB_DIR" "app/AgentHub/build/Agent Hub.app"
)
```


- O app nunca lê nem escreve o markdown do hub. Escrita nova = comando novo no `hub.py` (com saída JSON) + método em
  `HubCLI`. Texto livre do usuário vai sempre por stdin (`--texto -`).
- Mudou o formato do snapshot: atualize `hub.py`, `Models.swift` e `fixtures/snapshot.json` juntos.
- `AGENTHUB_SELECT="projeto|D-004"` abre o app direto num item e `AGENTHUB_VIEW=precisa|conversas` numa
  vista (úteis para testes e capturas de tela).
- Release: `VERSION=x.y.z app/AgentHub/scripts/release.sh` (Developer ID, notarização, grampo e Release no GitHub).

## Licença

O código está sob a Apache License 2.0 ([LICENSE](LICENSE)). O texto da especificação em `spec/` está sob a
CC BY 4.0 ([spec/LICENSE](spec/LICENSE)).

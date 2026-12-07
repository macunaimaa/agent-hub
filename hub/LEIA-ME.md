# Manual da CLI do Agent Hub

A CLI usa Python 3.9+ e a biblioteca padrão. O armazenamento padrão é `~/hub/`. A variável `HUB_DIR` permite escolher outra pasta. Para a primeira instalação, siga o [README do projeto](../README.md#instalação).

## Começar um projeto

Na pasta do repositório que deseja acompanhar, execute os comandos abaixo. Troque `atlas` pelo nome do projeto.

```bash
hub info
hub adotar atlas
hub context
```

`adotar` cria ou reutiliza o projeto, grava `.hub` e acrescenta instruções locais para os agentes. O hook procura o vínculo na pasta atual e em seus ancestrais. Em uma pasta sem vínculo, usa o projeto ativo definido por `hub ativar atlas`. Use `hub ativar --nenhum` para limpar essa escolha. Em clientes sem hooks, entregue ao agente a saída de `hub context`.

## Encontrar o comando

| Tarefa | Comando |
|---|---|
| Comparar bloqueios, registros divergentes e dúvidas | `hub panorama`, `hub panorama atlas` ou `hub panorama atlas --json` |
| Ver todos os projetos e próximos passos | `hub ls` |
| Consultar dúvidas e necessidades que dependem de você | `hub eu` |
| Criar só a pasta de registros do projeto | `hub new atlas` |
| Vincular a pasta atual ao projeto por meio de `.hub` | `hub link atlas` |
| Registrar uma decisão (entra como proposta) | `hub registrar atlas D --titulo "…" --decisao "…" --porque "…"` |
| Registrar necessidade, dado ou dúvida | `hub registrar atlas N\|R\|Q --titulo "…"` com `--dono`, `--valor`, `--fonte`, `--suposicao-adotada`, `--prazo`, `--se-nao-responder`, `--expira`, `--sensivel` |
| Aceitar ou mudar o estado de uma decisão | `hub status atlas/D-004 aceita` (ou `proposta`, `pendente`, `nao_verificada`) |
| Ler um registro pelo ID global | `hub ver atlas/D-004` |
| Ver o que espera resposta, com prazos | `hub pendencias` ou `hub pendencias atlas` |
| Definir o dono do hub ou a pasta de troca | `hub config dono Ana` ou `hub config entrada ~/Dropbox/hub-entrada` |
| Importar registros JSON de agentes na nuvem | `hub entrada` |
| Servir as ferramentas MCP por stdio | `hub mcp` |
| Consultar o próximo ID de decisão, necessidade, dado ou dúvida | `hub id atlas D` (imprime `atlas/D-005`) |
| Gerar o painel do hub ou abri-lo no navegador | `hub index` ou `hub open` |
| Procurar erros de formato ou ver adesão ao registro nos últimos sete dias | `hub check` ou `hub stats 7` |
| Ler o mesmo estado consumido pelo app | `hub snapshot` |
| Consultar todos os comandos e a sintaxe dos hooks | `hub help` |

## Catalogar páginas HTML

```bash
hub html                 # projeto da pasta ou projeto ativo
hub html atlas --json    # adequado para um agente ou script
hub importar-html atlas "/caminho/para/relatorio.html"
hub importar-html atlas "/caminho/para/pasta-da-publicacao"
```

A listagem percorre `viz/` e suas subpastas. Aceita `.html` e `.htm` em qualquer combinação de maiúsculas e minúsculas. O JSON contém uma lista de objetos com `titulo`, `arquivo` relativo ao projeto e `data`. A data vem do prefixo do nome quando disponível ou da modificação do arquivo. Uma biblioteca vazia devolve `[]`.

A importação copia um arquivo ou uma pasta inteira de publicação, mantendo os caminhos relativos dos recursos. O destino ganha um prefixo de data se necessário. Se o destino existir, o comando recusa a operação e informa o nome em conflito. Na importação de pastas, entradas ocultas, links simbólicos e `node_modules` são ignorados. Para versões posteriores da mesma página, atualize a cópia em `viz/` ou importe uma publicação com outro nome.

No snapshot, uma página na raiz de `viz/` mantém seu ID, por exemplo `V:2026-11-30_relatorio.html`. Uma página aninhada tem um ID como `V:2026-11-30_relatorio/mapas/index.html`. No app, abra **Arquivos HTML**, selecione a página e use **Abrir com** para escolher um aplicativo externo.

## Anotar, responder e arquivar

Execute o exemplo numa pasta vinculada a `atlas` que já tenha uma decisão `D-001`. O texto é lido de stdin. Guarde o ID retornado pela criação da anotação.

```bash
pergunta=$(printf '%s\n' 'Quando devemos rever esta decisão?' |
  hub anotar atlas --tipo duvida_depois --alvo-item D-001 --texto - |
  python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
hub promover atlas "$pergunta"
hub context
printf '%s\n' 'Na próxima revisão do projeto.' |
  hub responder atlas "$pergunta" --autor agente:codex --texto -
hub anotacoes atlas
```

Use `hub arquivar atlas "$pergunta"` quando encerrar a conversa. Para entregar a pergunta diretamente à próxima sessão do agente, crie a anotação com `--tipo perguntar_agente`. Para comentar um HTML, use `--alvo-viz viz/arquivo.html` com `--exato`, `--prefixo` e `--sufixo`. Para uma sessão, use `--alvo-sessao sessoes/arquivo.md`. Responder, promover ou arquivar exige um ID de anotação existente no projeto.

## Diagnóstico rápido

| Sintoma | O que conferir |
|---|---|
| O shell não encontra `hub` | Confira se `~/.local/bin` está no `PATH`. O instalador cria o comando nesse diretório. |
| O app e o terminal mostram projetos diferentes | Confira o valor de `HUB_DIR` nos dois processos e o vínculo informado por `hub info`. |
| Uma pergunta ainda está na fila | Confira a pergunta em `hub context` na pasta vinculada e inicie uma nova conversa com os hooks habilitados. |
| Um HTML abre sem imagens ou estilos | Importe a pasta da publicação e confira os caminhos relativos na cópia de `viz/`. |

Os formatos de escrita dos agentes estão no [protocolo](PROTOCOLO.md). Para entender como hooks, arquivos e snapshot se relacionam, consulte a [arquitetura do hub](arquitetura.html).

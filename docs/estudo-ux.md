# Estudo de UX/UI — Agent Hub

## Janela de projetos

A janela serve para acompanhar trabalho em paralelo e investigar um projeto por vez. A leitura começa pelo conjunto dos projetos e se aprofunda até um registro.

| Nível | O que mostra | Ação |
|---|---|---|
| Projetos | Nome de exibição, cor e contador de novidades desde a última visita. | Clique no nome para retomar a leitura ou no número para ver as mudanças. |
| Atividade geral | Atualizações recentes de todos os projetos com tag, descrição e data ou hora. | Clique na atualização para abrir o registro. |
| Projeto em foco | Próximo passo, bloqueio registrado e índice de categorias com título e data da última alteração. | Clique na categoria para filtrar. O título abre o registro. |
| Atividade ou arquivo | Linha do tempo por dia e tarefa. A área principal também recebe os resultados da busca e o HTML aberto. | Abra um registro, turno ou comentário no ponto encontrado. |

A busca fica no topo da janela e aceita termos distribuídos entre projeto, título e conteúdo. Os resultados destacam
os termos e mostram projeto, tipo, ID e data. ID exato e título têm prioridade. BM25 ordena as correspondências no
conteúdo. A volta de um HTML restaura a consulta e a posição dos resultados.

A lateral mantém a ordem dos projetos e exibe o feed geral abaixo deles. O menu **Nome e cor…** personaliza
o título e a cor do projeto em foco. As novidades são comparadas à última visita salva no Mac. A linha do tempo
reúne os registros sem hora em uma seção por tarefa e marca as mudanças desde a visita anterior. Ao voltar a um
projeto, o app recupera filtro, consulta, posição de leitura, estado das categorias e detalhe aberto.

A visão de pendências agrupa os itens que esperam uma resposta por projeto e mostra o que cada necessidade
bloqueia. No inspetor de uma decisão, a escolha e o motivo vêm antes das alternativas. Referências reconhecidas
apontam para os registros e arquivos do hub.

## Trilha, cores e biblioteca

O código P1, P2 ou equivalente acompanha o nome do projeto na lateral e no cabeçalho. A seleção também tem um traço próprio. A cor escolhida aparece nas superfícies e os controles ajustam o contraste conforme a aparência clara ou escura. A estrela identifica o projeto ativo usado pelos hooks.

A trilha mostra de onde a leitura começou e até onde ela avançou. Por exemplo, **Busca por “cache” › P1 · Atlas › D-002 › Rascunho**. A seta e ⌘[ voltam um passo. Clicar no nome de um nível salta diretamente para ele. O histórico pertence à janela. Os filtros e as posições de leitura do projeto ficam nas preferências locais.

**Arquivos HTML** fica ao lado do título do projeto. A lista reúne inclusive páginas que já saíram das 100 atualizações mais recentes da lateral. Título e caminho permitem distinguir duas páginas chamadas `index.html`. Abrir a página usa o centro da janela para leitura. A opção **Abrir com** também está disponível em cada linha da biblioteca.

## Modo Foco

O botão **Modo Foco**, o atalho **⌘⇧F** e o menu de um registro abrem um espaço de leitura e escrita
na cor do projeto. A visão geral pode ficar escondida enquanto o hub continua recebendo atualizações. O registro
original fica ao lado do editor e pode ser recolhido.

Cada rascunho é vinculado ao registro e salvo localmente. O painel **Rascunhos**, no canto superior direito,
abre o texto junto da origem. Novos rascunhos ficam fixados por padrão. No editor é possível formatar o Markdown
e alternar entre edição, prévia e visualização lado a lado.

## Desenho anterior da v0.1

Objetivo do app: o Formiga abre o Agent Hub para (1) saber o que os agentes fizeram desde a última vez, (2) responder o
que só ele responde e (3) comentar ou perguntar sobre qualquer coisa, com a certeza de que o agente vai receber.
Tudo o mais é secundário. Este estudo revisa a primeira versão da UI, levanta referências e fixa as decisões da v0.1.

## 1. Diagnóstico da primeira versão

Avaliação heurística (Nielsen) e leitura das capturas de tela da versão gerada a partir do SPEC:

| Problema | Heurística / princípio | Efeito |
|---|---|---|
| Três colunas fixas de largura parecida; o detalhe divide espaço com o compositor e fica apertado | Hierarquia visual; lei de Fitts (alvos importantes pequenos) | Nada parece ser o principal; leitura cansativa |
| Filtro por tipo vira um menu "Tudo" escondido quando não cabe | Reconhecer em vez de lembrar | O usuário não sabe que o filtro existe nem quantos itens há por tipo |
| Badges cinza sem significado ("1", "2", "6") na barra lateral | Visibilidade do estado do sistema | Número sem rótulo não diz se é urgente |
| IDs em monoespaçada pesada em toda linha; "Visualização"/"Conversa" no lugar do ID | Estética minimalista | Ruído visual maior que o título |
| Cor quase ausente; nada diferencia decisão de dado de dúvida | Consistência e padrões; pré-atenção | É preciso ler para classificar |
| Compositor com seletor de 5 tipos sempre visível e editor de 3 linhas que domina o painel | Lei de Hick; divulgação progressiva | O caminho principal (comentar) compete com opções raras |
| Status repetido (pílula na linha + linha de metadados + campo) | Minimalismo | Repetição sem informação nova |
| Estados vazios genéricos | Ajuda e documentação | Não ensinam o próximo passo |
| Sem visão "o que aconteceu hoje" entre projetos | Modelo mental do usuário | Para saber o que os agentes fizeram é preciso abrir projeto por projeto |

## 2. Referências

**Todoist (macOS/web)**, escolhido pelo Formiga como inspiração. O que interessa nele não é a aparência isolada, e sim
como ele organiza uma lista grande de itens curtos:

- A lista é a protagonista: coluna de conteúdo centralizada com largura máxima de leitura, muito espaço em branco,
  linhas separadas por um fio, título da vista grande e em negrito.
- Barra lateral em três blocos: ação principal no topo ("Adicionar tarefa", sempre visível, na cor da marca), vistas
  inteligentes (Entrada, Hoje, Em breve) e projetos com um marcador colorido e a contagem em cinza à direita.
- Cada linha tem um marcador à esquerda (o círculo), o título em peso normal e uma linha de metadados pequena e
  colorida só onde a cor significa algo (data atrasada em vermelho, prioridade).
- Detalhe como camada: abrir a tarefa não troca de tela; abre um painel com título, descrição, metadados e
  comentários, com o campo de comentário fixo embaixo.
- Comentários com avatar, nome, hora e texto; ações aparecem ao passar o mouse.
- Adição rápida com atalho global: uma linha de texto grande e, abaixo, fichas (projeto, data, prioridade) em vez de
  um formulário.
- Seções do dia como cabeçalho em negrito ("19 nov · Hoje · quinta") com fio abaixo.
- Cor de marca quente (vermelho-coral) usada com parcimônia: ação principal, seleção, contagens urgentes.

**Apple HIG — Liquid Glass (macOS 26)**: o vidro é para a camada de controles e navegação que flutua sobre o
conteúdo (barra lateral, barra de ferramentas, botões, painéis flutuantes), não para o conteúdo em si. Usar pouco,
agrupar elementos próximos num mesmo contêiner, não empilhar vidro sobre vidro, e manter contraste do texto. Fora do
macOS 26 o equivalente é material translúcido (`.regularMaterial`).

**Things 3 e caixas de entrada de e-mail (Linear Inbox, Mail)**: "não lido" como ponto na cor de destaque, não como
contagem solta; seleção persistente; teclado (↑/↓ para navegar, Return para abrir) como cidadão de primeira classe.

**Leis de UX aplicadas**: Hick (menos escolhas no caminho principal), Fitts (ação principal grande e perto de onde o
olho está), Jakob (o usuário já conhece o padrão Todoist/Mail: não inventar), divulgação progressiva (opções raras
num menu), efeito de posição serial (o que importa no topo: bloqueio e próximo passo).

## 3. Decisões de design

**Arquitetura de informação**

```
Barra lateral                         Conteúdo (largura máx. 760)        Inspetor (camada à direita)
  [+ Nova anotação]  (⌘N)              título grande + resumo             detalhe do item selecionado
  Buscar             (⌘K)              cartão AGORA (bloqueio, próximo)    campos, turnos da conversa
  Hoje               n                 fichas de filtro com contagem       comentários (estilo Todoist)
  Precisa de você    n                 lista agrupada por dia              compositor fixo embaixo
  Conversas          n não lidas
  Meus projetos
    # projeto  ★    n pendências
```

- Duas colunas fixas (barra lateral + conteúdo) e o detalhe num **inspetor** que aparece ao selecionar um item e
  some ao fechar, como o painel de tarefa do Todoist. A lista nunca fica espremida.
- Nova vista **Hoje**: tudo o que os agentes registraram hoje, em todos os projetos, agrupado por projeto. É a
  resposta direta à pergunta "o que aconteceu?".
- "Para depois e conversas" vira **Conversas**, uma caixa de entrada de threads com filtro "Não lidas".
- Visualizações HTML abrem no espaço do conteúdo (largura total, com "Voltar"); os comentários do trecho ficam no
  inspetor ao lado. Clicar num trecho destacado rola até o comentário.
- **Buscar (⌘K)**: paleta que procura em todos os projetos; Return abre o primeiro resultado.

**Linguagem visual**

- Cor de destaque coral (vermelho quente, referência ao Todoist) só para: ação principal, seleção, não lidos e
  contagens que pedem ação.
- Cada tipo de registro tem cor e símbolo fixos, no marcador circular à esquerda da linha (lugar do círculo do
  Todoist): decisão roxo, dado azul, necessidade laranja, dúvida rosa, conversa cinza, visualização verde-azulado.
- Cada projeto ganha uma cor estável (derivada do nome) no marcador "#".
- ID em fonte normal, pequena, na cor do tipo, dentro da linha de metadados; nunca maior que o título.
- Estados de thread como pílulas: na fila (laranja), respondida (verde), para depois (azul), arquivada (cinza).
- Liquid Glass (macOS 26+): cartão AGORA, fichas de filtro, compositor, barra da visualização, botões flutuantes e
  janela de captura. Conteúdo (linhas, texto) fica sem vidro. Em macOS 14–15, material translúcido.
- Tipografia: título da vista 26 pt negrito; título da linha corpo (13 pt); metadados 11 pt secundários; grade de
  espaçamento de 4/8 pt.

**Interação**

- Compositor estilo Todoist: uma linha que cresce, envio com Return (⌥Return quebra linha) ou ⌘↩; o tipo aparece como
  ficha com menu (padrão "Comentário"); "Perguntar ao agente" mostra uma dica do que vai acontecer.
- Ações das threads (Responder, Enviar ao agente, Arquivar) aparecem ao passar o mouse.
- Teclado: ↑/↓ percorre a lista, Esc fecha o inspetor, ⌘N nova anotação, ⌘K buscar, ⌘R recarregar, ⌥⌘H captura
  global.
- Estados vazios com texto que ensina o próximo passo (ex.: como adotar um projeto).

## 4. O que não muda

- O app continua só lendo `hub snapshot` e escrevendo por comandos do CLI.
- Nenhuma escrita nova foi necessária para o redesenho.

## 5. Como validar no piloto

- Tempo até responder "o que os agentes fizeram hoje?" (meta: abrir o app e ler a vista Hoje, sem clicar em projeto).
- Proporção de comentários "Perguntar ao agente" que recebem resposta (já medido pelo estado `respondida`).
- Quantas vezes o compositor é aberto e abandonado (observação direta nas duas semanas de piloto).
- Pedir ao Formiga para narrar uma sessão de uso em voz alta uma vez por semana (avaliação think-aloud leve).

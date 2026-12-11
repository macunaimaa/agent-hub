# Agent Hub · avaliação de produto e roteiro para implementação

11 de dezembro de 2026 · Desktop 0.3.0 · revisão d678435 · macOS

**6,5/10 para a experiência atual de quem alterna entre projetos no Claude Code.** A nota é um julgamento editorial. Dei mais peso a três tarefas recorrentes: descobrir o que aconteceu, reencontrar a evidência e retomar o projeto. A melhor parte é abrir uma sessão e chegar à conversa, ao arquivo ou ao comando. A maior perda acontece antes disso: quem lembra de uma palavra do prompt pode procurar no lugar certo, com a palavra certa, e receber zero resultados.

## O que o produto entrega

Quem volta a um projeto tem duas memórias à disposição. A pasta reúne o trabalho que aconteceu nas sessões locais. Os registros do hub preservam decisões, resultados e perguntas que alguém escreveu explicitamente. Juntas, essas fontes respondem a perguntas diferentes: “O que o agente fez?” e “O que ficou decidido?”. A oportunidade comercial mais plausível é atender quem já alterna entre várias sessões e projetos. Para quem mantém uma única conversa aberta, o benefício adicional parece menor. Essa segmentação é uma hipótese.

## Como avaliei

Abri o Electron com perfil temporário, hub de demonstração e uma transcrição sintética. Percorri a sessão e busquei uma palavra do prompt. Inspecionei as telas Today e Activity, a inicialização, a indexação, a geração de relatórios e os componentes de navegação. Rodei 43 testes unitários e sete de ponta a ponta, todos aprovados. Os sete cobrem sobretudo o hub de registros, incluindo busca, comentários, foco e zoom. A sessão sintética exercita a camada de transcrições separadamente.

A escala vai de 1 (impede a tarefa) a 10 (resolve a tarefa com clareza de ponta a ponta). Uma nota 5 representa atrito frequente ou um sinal pouco confiável. Uma nota 8 indica que o fluxo principal funciona e tem melhorias específicas. As notas de mercado, custo e adoção têm confiança menor: esta revisão não incluiu usuários externos, medição de retenção, teste de preço, nova chamada paga nem auditoria de segurança. As referências de mercado documentam padrões em produção; o ganho no Agent Hub precisa ser medido.

## Avaliação por tarefa

| Critério | Nota | Evidência e consequência |
|---|---:|---|
| Entender a proposta | 9 | Relacionar a atividade automática com decisões e resultados responde a uma necessidade concreta de retomada. O valor fica mais claro dentro de um projeto populado. |
| Começar do zero | 4 | Sem snapshot válido, a tela central pede instalação por comando no repositório. Com hub instalado e nenhuma pasta, o app inicia em Today; a ação destacada de adicionar pasta está em Activity. Os dois primeiros usos conduzem a destinos diferentes. |
| Organizar projetos | 8 | Uma raiz reúne subpastas, evita cadastro individual e preserva o agrupamento. A pasta e os registros do mesmo projeto têm telas distintas; “Hub records” exige entender essa diferença. |
| Orientar-se entre telas | 6 | Activity, Today e Overview convivem na lateral. Na captura de Activity há também um controle Today realçado no topo. Duas indicações competem para explicar onde a pessoa está. |
| Ler a interface | 8 | Em Today, o título da decisão vem antes do detalhe e perguntas ocupam uma linha. Em Activity, os recuos funcionam bem. Na sessão curta, o nome aparece no bloco recente, no resumo do projeto e na linha da sessão, tomando espaço sem acrescentar contexto. |
| Investigar uma sessão | 8 | O caminho dia → projeto → sessão → prompt permite chegar à resposta. Ações ficam agrupadas por tipo e os prompts anteriores podem ser revelados. O último prompt abre por padrão e uma resposta extensa pode afastar as outras sessões da vista. |
| Ler títulos e descrições | 7 | O título curto convive com o pedido original expandido. Quando falta descrição, “1 prompt” ou “edited 3 files” informa volume; quem retoma ainda precisa abrir para descobrir qual problema foi resolvido. |
| Encontrar um prompt | 4 | “Curitiba” estava visível na sessão Atlas. A busca com “All projects” retornou “No results”. O índice global recebe o snapshot do hub; o conteúdo das transcrições vem de outra fonte. |
| Interpretar atividade | 5 | O mapa permite escolher um dia; intensidade reflete prompts. A transcrição sintética recém-escrita apareceu em “Running now” sem processo de agente. O código usa recência inferior a cinco minutos. Contagens e recência ajudam se os rótulos identificarem o que foi medido. |
| Retomar por relatório | 7 | Data, modelo, tamanho, tokens e custo contextualizam a leitura. A geração usa sessões, Git e notas; a interface renderiza o texto sem um vínculo estruturado entre cada conclusão e seu turno de origem. Qualidade factual em uso prolongado segue em aberto. |
| Consultar artefatos HTML | 8 | O preview na sessão preserva o contexto e permite ajustar altura ou abrir o arquivo. Todas as páginas da sessão começam expandidas, antes dos prompts; com várias páginas, investigar a conversa exige rolagem. Avaliação pela implementação. |
| Operar por teclado e tecnologia assistiva | 6 | O teste confirmou retorno de foco com Escape e zoom. Na grade de dias cada célula habilitada é um botão tabulável; várias têm o mesmo nome acessível “no activity”, sem data. Falta testar com VoiceOver. |
| Entender automação, privacidade e gasto | 6 | Configurações explica a exceção manual do teto e discrimina títulos e relatórios. “Every day” fica dentro de um projeto, mas altera uma preferência global. O relatório automático começa habilitado; o contexto pode incluir sessões, commits e notas enviados ao Claude. A pessoa precisa entender esse alcance no primeiro uso. |
| Sustentar tecnicamente o app | 8 | A leitura incremental e o cache reduzem releitura. A suíte passou; a cobertura de ponta a ponta se concentra no fluxo de registros. Mudanças no formato das transcrições e diferenças entre plataformas ainda exigem validação. |
| Sustentar comercialmente o produto | 5 | Há público inicial identificável e uma tarefa recorrente. Ainda faltam dados de frequência, tempo poupado, disposição a pagar e custo por usuário ativo. A nota mede a evidência disponível para investir em distribuição. |

[Ver Activity com a sessão aberta](activity.png) · [Ver Today com decisões e perguntas](today.png)

## Ordem recomendada para o Claude

### 1. Corrigir o indicador de execução · esforço pequeno

Exibir “Atividade recente” e o horário do último evento quando a única evidência for a transcrição. Reservar “Em execução” para uma integração que confirme o ciclo de vida da sessão. O GitHub Actions distingue estado da execução, resultado e logs; a distinção é reaproveitável mesmo com fontes diferentes. [Referência do GitHub Actions](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs)

**Aceite:** carregar um transcript recém-finalizado, sem processo ativo. Ele aparece entre os recentes, com horário, e em nenhuma contagem de agentes em execução. Verificar Activity e a árvore da sessão. Começar em src/renderer/domain/sessions.ts.

### 2. Encontrar qualquer conversa das pastas selecionadas · esforço médio a alto

Estender a busca existente a sessões, prompts e respostas, com escopo visível por projeto e tipo de resultado. Mostrar um trecho com o termo e abrir o turno exato. Indexar localmente e atualizar apenas o que mudou. A busca do GitHub oferece o precedente de uma consulta que atravessa tipos de conteúdo e aceita filtros. [Referência da busca do GitHub](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests)

**Aceite:** “Curitiba” encontra o prompt da sessão Atlas; selecionar o resultado expande o turno; voltar preserva a consulta. Remover a pasta retira seus resultados quando ela sai do escopo. Manter a busca atual por ID de decisão. Medir tempo de consulta e de atualização com um acervo representativo. Começar em src/renderer/state/store.ts e domain/search.ts.

### 3. Abrir a primeira sessão a partir de uma pasta · esforço médio

Na primeira abertura, oferecer “Adicionar pasta de projetos”. Depois da seleção, mostrar quantos projetos e sessões foram encontrados e oferecer “Abrir sessão mais recente”. Se não houver histórico, mostrar onde o app procurou e como selecionar outra pasta. Disponibilizar a leitura local mesmo quando o CLI do hub ainda precisa ser instalado. O VS Code usa a pasta como porta de entrada para o trabalho. [Referência do VS Code](https://code.visualstudio.com/docs/getstarted/overview)

**Aceite:** em um perfil novo, com uma sessão local e sem hub instalado, concluir o percurso sem terminal. Em pasta vazia, conseguir corrigir a seleção. Antes de habilitar geração automática, explicar quais dados podem ser enviados e o alcance da preferência. Começar em App.tsx, WelcomeView.tsx e state/store.ts.

### 4. Ligar cada conclusão do relatório à evidência · esforço médio

Fornecer identificadores de fontes ao gerador. Ao lado de cada avanço ou pendência, permitir abrir o prompt, registro ou commit que o sustenta. Validar os identificadores contra o conjunto efetivamente enviado. Uma conclusão interpretativa precisa aparecer como inferência. O leitor do Gemini Notebook já permite selecionar uma citação e abrir o trecho em contexto. [Referência das citações do Gemini Notebook](https://support.google.com/gemininotebook/answer/16179559?hl=en)

**Aceite:** em um relatório com duas sessões e um commit, cada referência abre a origem correta. Uma referência inventada nunca vira link. Relatórios antigos continuam legíveis. Medir o acréscimo de tokens por relatório. Começar em main/reports.ts e components/ReportCard.tsx.

### 5. Aparar o ruído da leitura diária · esforço pequeno a médio

Dar ao controle global um nome explícito (“Relatórios diários para todos os projetos”). Nomear a métrica do mapa (“Prompts por dia”), incluir a data no nome acessível de cada célula e usar setas para percorrer os dias com uma única parada de Tab na grade. Recolher previews e respostas extensas quando a sessão tiver vários itens. São correções derivadas das telas avaliadas.

**Aceite:** usando apenas teclado, selecionar uma data, ouvir dia e contagem e sair da grade com Tab. Em uma sessão com três HTMLs, conseguir localizar o primeiro prompt antes de expandir os previews. Ao mudar a automação, conseguir explicar a quais projetos ela se aplica.

## Como decidir se vale investir mais

Recrutar cinco pessoas que já alternem entre projetos no Claude Code. Pedir que conectem uma pasta, encontrem uma conversa por um trecho e expliquem uma mudança usando a fonte. Anotar tempo, necessidade de ajuda e respostas erradas. Repetir com a versão candidata e tarefas equivalentes. Meta proposta: pelo menos quatro das cinco pessoas completarem cada tarefa sem ajuda, com zero sessões encerradas identificadas como em execução. É um teste formativo pequeno.

Acompanhar por duas semanas quem volta espontaneamente para retomar trabalho. Perguntar qual tarefa o Hub substituiu e quanto tempo ela levava antes. Registrar chamadas automáticas por projeto ativo e o custo de uma retomada bem-sucedida. Esses dados ajudam a decidir preço e distribuição; instalar o app ou gerar muitos relatórios, por si só, diz pouco sobre seu valor diário.

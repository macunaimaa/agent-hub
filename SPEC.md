# Agent Hub — especificação para implementação (macOS, SwiftUI)

App nativo de macOS que é a interface do "hub": uma pasta `~/hub/` com um projeto por subpasta, onde agentes de IA
registram decisões, dados, dúvidas, necessidades, logs de conversa e visualizações HTML. O dono do hub (nome em `hub config dono`) usa o app
para LER tudo em ordem e COMENTAR qualquer item ou trecho de HTML. Comentários do tipo "perguntar ao agente" são
entregues ao agente na próxima conversa e a resposta volta para o app.

Idioma da interface: português do Brasil. Sem emojis.

> Nota (v0.1): o contrato do CLI, do Core e da Viz continua valendo. A seção "Agente B — UI" descreve a primeira
> versão da interface. Hoje, a coluna lateral monitora todos os projetos e a área principal foca um projeto, com
> resumo por categoria e atividade por dia, tarefa e horário. O detalhe abre no inspetor e o HTML ocupa a área
> principal. O desenho da janela está em `docs/estudo-ux.md`.

## Biblioteca de HTML por projeto

A ação **Arquivos HTML** abre uma lista pesquisável de páginas em `viz/`, incluindo subpastas. A CLI reconhece extensões HTML e HTM sem distinção de caixa. Os IDs antigos continuam válidos. Duas páginas com o mesmo nome em pastas diferentes recebem IDs distintos pelo caminho relativo. O snapshot conserva o mesmo esquema JSON.

O leitor usa WebKit e abre links entre páginas catalogadas com o contexto do arquivo de destino. A trilha permite voltar ao arquivo ou à biblioteca. **Abrir com** oferece o aplicativo padrão, um seletor de aplicativo e o Finder. **Importar…** usa `hub importar-html <projeto> <arquivo-ou-pasta>`. Uma pasta de publicação conserva os recursos relativos. O comando `hub html [projeto] [--json]` consulta as páginas pelo terminal.

## Panorama

Cada projeto do snapshot inclui `panorama.sinais` com tipo, título, motivo e fontes, além dos IDs opcionais `decisao` e `dado`. O app aceita snapshots anteriores. A ordem de revisão dá preferência a divergências explícitas, depois bloqueios, pendências e ausência de próximo passo. A CLI e a janela usam a mesma derivação por projeto. Abrir o panorama não marca seus registros como lidos. A pergunta usa um ID da evidência como alvo quando disponível e registra uma anotação no projeto da evidência.

## Fluxo da versão atual

| Etapa | Responsável | Estado produzido |
|---|---|---|
| Registrar | Agente e hooks | Arquivos por projeto, log de sessão e contexto da conversa seguinte. |
| Ler e atualizar | `hub snapshot`, `HubCLI`, `HubStore` e `FileWatcher` | Itens, turnos e anotações. Os eventos de arquivo disparam nova leitura do snapshot. O leitor WebKit carrega o HTML e seus recursos locais. |
| Encontrar | Índice local de busca | O ID exato e o título têm prioridade. BM25 ordena correspondências no conteúdo. O resultado pode apontar para um registro, turno ou resposta. |
| Retomar | Estado de leitura e histórico da janela | A trilha recupera a origem e a seleção. Nome de exibição, cor, filtros e rascunhos ficam nas preferências do Mac. |
| Responder | Compositor do app e CLI | Eventos em `anotacoes.jsonl`. O próximo `snapshot` entrega o estado derivado da conversa. |

O [manual do terminal](hub/LEIA-ME.md) documenta os comandos. O [guia do app](docs/guia.html) mostra como percorrer esses estados na interface.

## Regras gerais (obrigatórias)

- Swift 5.9+, SwiftUI, macOS 14+. Sem dependências externas (sem pacotes SPM de terceiros).
- Use `ObservableObject` + `@Published` + `@EnvironmentObject` (não use o macro `@Observable`).
- O app NUNCA lê nem escreve os arquivos markdown do hub diretamente. Toda leitura é `hub snapshot` (JSON) e toda
  escrita é um comando do CLI (`hub anotar`, `hub responder`...). O CLI é `python3 <HUB>/hub.py <args>`.
- `<HUB>` = variável de ambiente `HUB_DIR` se existir, senão `~/hub`. Python = `/usr/bin/python3`.
- Os tipos de dados já existem em `Sources/AgentHub/Core/Models.swift`. NÃO altere esse arquivo. Leia-o antes de começar.
- Exemplo real da saída de `hub snapshot`: `fixtures/snapshot.json`.
- Código compila sem Xcode via `swift build` (Package.swift com um `executableTarget` chamado `AgentHub`,
  path `Sources/AgentHub`). Nada de storyboard, xib, asset catalog ou Info.plist no target.
- Não usar APIs depreciadas quando houver alternativa simples. Nada de `try!` / force unwrap em dados vindos do JSON.

## Arquitetura de arquivos e responsáveis

```
app/AgentHub/
  Package.swift                         (agente A)
  Sources/AgentHub/
    Core/Models.swift                   (pronto — não alterar)
    Core/HubCLI.swift                   (agente A)
    Core/FileWatcher.swift              (agente A)
    Core/HubStore.swift                 (agente A)
    App/AgentHubApp.swift               (agente B)
    UI/RootView.swift                   (agente B)
    UI/SidebarView.swift                (agente B)
    UI/FeedView.swift                   (agente B)
    UI/ItemDetailView.swift             (agente B)
    UI/ThreadsPanel.swift               (agente B)
    UI/ParaDepoisView.swift             (agente B)
    UI/QuickCaptureView.swift           (agente B)
    UI/Formatting.swift                 (agente B)
    Viz/VizWebView.swift                (agente C)
    Viz/AnnotatorScript.swift           (agente C)
    Viz/VizCommentSheet.swift           (agente C)
    Support/GlobalHotKey.swift          (agente C)
  scripts/build-app.sh                  (agente C)
  scripts/make-dmg.sh                   (agente C)
  scripts/release.sh                    (já existe / outra pessoa)
```

## Contrato: CLI do hub (todas as saídas são JSON em stdout; erro = exit≠0 e mensagem em stderr)

| Comando | Efeito |
|---|---|
| `snapshot` | JSON completo (formato `HubSnapshot` de Models.swift) |
| `ativar <projeto>` / `ativar --nenhum` | define/limpa o projeto ativo |
| `anotar <projeto> --tipo <AnnotationKind.rawValue> --texto - [alvo]` | cria anotação; texto lido do stdin quando `--texto -` |
| alvo item: `--alvo-item <ID>` | ex.: `--alvo-item D-004` |
| alvo viz: `--alvo-viz <arquivo> --exato <s> --prefixo <s> --sufixo <s>` | trecho selecionado em HTML; `<arquivo>` é relativo ao projeto (`viz/x.html`) |
| alvo conversa: `--alvo-sessao <arquivo>` | `sessoes/x.md` |
| sem alvo | anotação geral do projeto |
| `responder <projeto> <A-id> --autor formiga --texto -` | resposta numa thread (o app sempre usa `--autor formiga`) |
| `promover <projeto> <A-id>` | move uma "dúvida para depois" para a fila do agente |
| `arquivar <projeto> <A-id>` | arquiva a thread |

Estados de thread (`AnnotationThread.estado`): `nota`, `para_depois`, `na_fila` (o agente vai receber), `respondida`
(última mensagem é de um agente), `arquivada`.

## Agente A — Core

### HubCLI.swift
```swift
struct HubCLI {
    let hubDir: URL          // HUB_DIR ou ~/hub
    let python: URL          // /usr/bin/python3
    init()                   // resolve os dois
    var script: URL { hubDir.appendingPathComponent("hub.py") }
    var isInstalled: Bool    // FileManager: script existe
    func run(_ args: [String], stdin: String? = nil) async throws -> Data
    func snapshot() async throws -> HubSnapshot      // JSONDecoder() padrão, SEM keyDecodingStrategy
    func annotate(project: String, kind: AnnotationKind, text: String, target: AnnotationTarget) async throws
    func reply(project: String, threadID: String, text: String) async throws
    func promote(project: String, threadID: String) async throws
    func archive(project: String, threadID: String) async throws
    func setActive(_ project: String?) async throws
}
enum HubCLIError: LocalizedError { case notInstalled(String), failed(code: Int32, stderr: String) }
```
- `run`: usa `Process` com `executableURL = python`, `arguments = [script.path] + args`, ambiente herdado +
  `HUB_DIR`. Lê stdout e stderr COMPLETOS em background antes de esperar o término (evita deadlock com pipe cheio),
  roda fora da main thread (`withCheckedThrowingContinuation` + `DispatchQueue.global`). Exit ≠ 0 → `.failed`.
- Texto livre do usuário SEMPRE vai por stdin (`--texto -`), nunca como argumento.
- `annotate` monta os argumentos do alvo conforme a tabela acima (tipo "item" → `--alvo-item id`; "viz" → os 4
  campos, com string vazia quando nil; "sessao" → `--alvo-sessao`; "projeto" → nada).

### FileWatcher.swift
```swift
final class FileWatcher {
    init(path: String, latency: TimeInterval = 0.3, onChange: @escaping () -> Void)
    func start()
    func stop()
}
```
- FSEvents (`FSEventStreamCreate`, recursivo, `kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagNoDefer`),
  agendado com `FSEventStreamSetDispatchQueue` na main queue. Ignore eventos cujo caminho termina em `index.html`
  (o próprio hub regenera esse arquivo). Debounce: no máximo uma chamada por `latency`. Libere o stream em `stop`/`deinit`.

### HubStore.swift
```swift
@MainActor
final class HubStore: ObservableObject {
    @Published private(set) var snapshot: HubSnapshot?
    @Published var selectedProjectName: String?
    @Published var selectedItemID: String?
    @Published var kindFilter: ItemKind?            // nil = tudo
    @Published var searchText: String = ""
    @Published var lastError: String?
    @Published private(set) var isLoading = false
    let cli: HubCLI
    init(cli: HubCLI = HubCLI())

    var projects: [HubProject]                      // snapshot?.projetos ?? []
    var selectedProject: HubProject?
    var selectedItem: HubItem?
    var feedItems: [HubItem]                        // itens do projeto selecionado, filtrados por kindFilter e searchText
                                                    // (case/diacritic-insensitive em titulo+texto+id), ordem DECRESCENTE (data, ordem)
    var allThreads: [(project: String, thread: AnnotationThread)]   // de todos os projetos, mais recentes primeiro (ultimaT ?? t)
    var unreadCount: Int                            // threads com resposta de agente não lida

    func start()                                    // primeiro reload + FileWatcher no hubDir; idempotente
    func reload() async                             // snapshot; mantém seleção se ainda existir; na primeira carga
                                                    // seleciona snapshot.ativo ou o primeiro projeto
    func setActive(_ project: String?) async
    func annotate(kind: AnnotationKind, text: String, target: AnnotationTarget, project: String? = nil) async -> Bool
    func reply(threadID: String, text: String, project: String? = nil) async -> Bool
    func promote(threadID: String, project: String? = nil) async
    func archive(threadID: String, project: String? = nil) async
    func isUnread(_ thread: AnnotationThread) -> Bool
    func markRead(_ thread: AnnotationThread)
    func threads(for item: HubItem) -> [AnnotationThread]   // do projeto selecionado
    func select(project: String, itemID: String?)
}
```
- `project: nil` nos métodos = projeto selecionado. Após cada escrita bem-sucedida, chama `reload()`.
- Erros viram `lastError` (mensagem legível) e o método retorna `false`; nunca crash.
- Não lido: thread cujo último autor é agente e cujo `ultimaT` é maior que o valor guardado em
  `UserDefaults` sob a chave `"lido." + thread.id`. `markRead` grava `ultimaT`.

### Package.swift
swift-tools-version 5.9, `platforms: [.macOS(.v14)]`, um `executableTarget(name: "AgentHub", path: "Sources/AgentHub")`,
`linkerSettings: [.linkedFramework("Carbon"), .linkedFramework("WebKit")]`.

## Agente B — UI (SwiftUI)

Layout geral (`RootView`): `NavigationSplitView` de três colunas.
1. **Sidebar** (`SidebarView`): seção "Projetos" (lista; o projeto ativo tem uma estrela preenchida; menu de contexto
   "Tornar projeto ativo" / "Deixar de ser ativo"; badge com `contagens.duvidasAbertas` quando > 0). Seção "Você":
   linhas "Precisa de você" (contagem de `snapshot.precisaDeVoce`) e "Para depois e conversas" (abre `ParaDepoisView`,
   badge com `unreadCount`). Rodapé: hora do `snapshot.gerado` e botão de recarregar. Se `!cli.isInstalled`, mostra um
   aviso explicando para rodar `python3 hub/hub.py install`.
2. **Conteúdo** (`FeedView`): cabeçalho com o AGORA do projeto (`agora["próximo passo"]`, `agora["onde parei"]`,
   `agora["bloqueado por"]` em destaque se não for "nada"); `Picker` segmentado com "Tudo" + `ItemKind.allCases`
   ligado a `store.kindFilter`; `.searchable(text: $store.searchText)`. Lista de `store.feedItems` agrupada por `data`
   (seções com a data formatada "19 nov 2026"). Cada linha: ícone `ItemKind.symbol`, ID em fonte mono, título, status
   ou "feito" quando houver, e à direita um indicador com o número de threads do item (`store.threads(for:)`), em cor
   de destaque se alguma for não lida ou estiver `na_fila`. Seleção ligada a `store.selectedItemID`.
   Quando "Precisa de você" estiver selecionado na sidebar, o conteúdo mostra a lista `precisaDeVoce` (clique seleciona
   o projeto e o item correspondente).
3. **Detalhe** (`ItemDetailView`): para `viz` → `VizWebView` (agente C) ocupando a área toda, com uma barra superior
   (título, botão "Abrir no navegador" via `NSWorkspace.shared.open`). Para os outros → título grande, linha de
   metadados (ID, data, status, arquivo), campos de `campos` como lista rótulo/valor (rótulos capitalizados), e para
   sessões a lista de `turnos` (hora em negrito + texto). Renderize markdown simples com
   `AttributedString(markdown:options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))`, com fallback para
   texto puro. À direita ou embaixo: `ThreadsPanel(item:)`. Sem item selecionado → `ThreadsPanel` do projeto
   (`projectThreads`) com título "Notas do projeto".
4. **ThreadsPanel**: lista de threads do item (mais nova embaixo, como chat). Cada thread: ícone e rótulo do
   `AnnotationKind`, `estadoLabel` como cápsula colorida (na_fila = laranja, respondida = verde, para_depois = azul,
   arquivada = cinza), se for alvo viz mostra o trecho `alvo.exato` em itálico entre aspas, a mensagem original e as
   respostas (agente com fundo de cor diferente, autor "Agente (claude)" a partir de `autor`). Ações por thread:
   "Responder" (campo inline), "Enviar ao agente" (só para `para_depois` → `promote`), "Arquivar". Ao aparecer, chama
   `store.markRead` nas threads respondidas. Compositor no rodapé: `Picker` de `AnnotationKind` (padrão
   `.comentario`), `TextEditor` de 3 linhas, botão "Salvar" (⌘↩). Alvo = `AnnotationTarget.forItem(item)` ou `.projeto`.
5. **ParaDepoisView**: todas as threads de `store.allThreads` com filtros por estado (Todas, Na fila, Respondidas,
   Para depois); cada linha mostra projeto, alvo (ID do item ou arquivo), texto e estado; clique seleciona projeto e item
   (`store.select`); botão "Copiar" que copia o texto para o `NSPasteboard`.
6. **QuickCaptureView**: usado na `MenuBarExtra` (estilo `.window`) e na janela de captura rápida. Campos: projeto
   (`Picker`, padrão `snapshot.ativo` ou o selecionado), tipo (`AnnotationKind`, padrão `.duvidaDepois`), texto,
   botão "Salvar". Alvo `.projeto`. Mostra "Salvo" por 1,5 s depois de salvar. Linha final com "Abrir Agent Hub".
7. **AgentHubApp** (`@main`): `@StateObject var store = HubStore()`; `WindowGroup("Agent Hub", id: "main")` com
   `RootView().environmentObject(store).task { store.start() }`, tamanho mínimo 1100×700; `Window("Captura rápida",
   id: "capture")` com `QuickCaptureView` (360×260); `MenuBarExtra("Agent Hub", systemImage: "brain")` com
   `QuickCaptureView` (`.menuBarExtraStyle(.window)`). Comandos: ⌘R recarrega. Registra o atalho global ⌥⌘H com
   `GlobalHotKey` (agente C) para abrir a janela "capture" (`openWindow(id:)` não está disponível fora de views: use
   `NSApp.activate(ignoringOtherApps: true)` e um `NotificationCenter` com o nome `.agentHubOpenCapture`, observado por
   uma view que chama `openWindow(id: "capture")`). Defina `extension Notification.Name { static let agentHubOpenCapture }`
   em `AgentHubApp.swift`.
8. **Formatting.swift**: helpers `formatDay("2026-11-19") -> "19 nov 2026"`, `formatTime(iso) -> "14:32"`,
   `relative(iso) -> "há 5 min"` (pt-BR, `DateFormatter` com `Locale(identifier: "pt_BR")`).

Visual: nativo do macOS, sem cores fixas exceto as cápsulas de estado; `.font(.system(.body, design: .monospaced))` para IDs.

## Agente C — Viz, atalho e empacotamento

### VizWebView.swift
```swift
struct VizSelection: Equatable { let exato: String; let prefixo: String; let sufixo: String }
struct VizHighlight: Equatable { let id: String; let exato: String; let prefixo: String; let sufixo: String; let estado: String }
struct VizWebView: NSViewRepresentable {
    let fileURL: URL                     // HTML a exibir
    let readAccessURL: URL               // pasta do projeto (permite CSS/imagens relativas)
    let highlights: [VizHighlight]
    var onSelection: (VizSelection) -> Void
    var onHighlightClick: (String) -> Void   // id da anotação
}
```
- `WKWebView` com `WKUserContentController`: injeta `AnnotatorScript.source` no fim do documento (todas as frames não),
  e registra o handler `"hub"`. Mensagens JS → Swift: `{type: "selection", exato, prefixo, sufixo}` e
  `{type: "click", id}`. Swift → JS: depois de cada carga e quando `highlights` mudar, chama
  `window.__hubSetHighlights(<json>)` via `evaluateJavaScript`.
- Recarrega o HTML quando `fileURL` mudar ou quando o arquivo for modificado (compare a data de modificação em
  `updateNSView`).
- Use um `Coordinator` como `WKScriptMessageHandler` e `WKNavigationDelegate`; links externos (http/https) abrem no
  navegador padrão (`NSWorkspace`), não na view.

### AnnotatorScript.swift
`enum AnnotatorScript { static let source: String = """ ... """ }` com JavaScript puro (ES2017, sem libs):
- Ao soltar o mouse com seleção não vazia (≥ 3 caracteres, dentro de `document.body`), envia `exato` (texto da
  seleção, espaços normalizados), `prefixo` (até 32 caracteres antes) e `sufixo` (até 32 depois), calculados sobre o
  texto concatenado dos nós de texto do `body`.
- `window.__hubSetHighlights(list)`: remove marcas anteriores (`mark[data-hub]`, desembrulhando o conteúdo) e, para cada
  item, encontra o trecho no texto do documento (primeiro tentando `prefixo+exato+sufixo`, depois só `exato`), e envolve
  os intervalos de texto correspondentes em `<mark data-hub="<id>">` (pode atravessar vários nós de texto). Estilo da
  marca injetado via `<style>`: fundo amarelo translúcido; `na_fila` laranja; `respondida` verde. Clique na marca envia
  `{type: "click", id}`.
- Um botão flutuante pequeno "Comentar" aparece perto da seleção (alternativa ao envio automático): o envio da seleção
  acontece no clique desse botão, não no mouseup. O botão some ao clicar fora.

### VizCommentSheet.swift
```swift
struct VizCommentSheet: View {
    let selection: VizSelection
    var onSave: (AnnotationKind, String) -> Void
    var onCancel: () -> Void
}
```
Mostra o trecho entre aspas, `Picker` de `AnnotationKind` (padrão `.comentario`), `TextEditor`, botões Cancelar/Salvar.

Também crie, no mesmo arquivo, `struct VizPane: View` que o agente B vai usar no detalhe:
```swift
struct VizPane: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject
    let item: HubItem          // tipo viz, item.caminho = caminho absoluto, item.arquivo = "viz/x.html"
}
```
Ela monta `VizWebView` (highlights a partir de `project.anotacoes` cujo `alvo.tipo == "viz"`, `alvo.arquivo == item.arquivo`
e `alvo.exato` não vazio), abre `VizCommentSheet` ao receber uma seleção e salva com
`store.annotate(kind:text:target: .viz(arquivo: item.arquivo, exato:..., prefixo:..., sufixo:...), project: project.nome)`;
clique numa marca define `store.selectedThreadHighlight = id`? NÃO — não existe essa propriedade; em vez disso,
apenas guarde o id num `@State` e role/realce na lista abaixo: a `VizPane` mostra, embaixo da web view, um
`ThreadsPanel(item: item)` com altura 220 (o agente B implementa `ThreadsPanel`, com inicializador `ThreadsPanel(item: HubItem?)`).

### GlobalHotKey.swift
```swift
final class GlobalHotKey {
    static let shared = GlobalHotKey()
    func register(keyCode: UInt32, modifiers: UInt32, handler: @escaping () -> Void)   // Carbon RegisterEventHotKey
}
```
Uso esperado pelo app: `GlobalHotKey.shared.register(keyCode: UInt32(kVK_ANSI_H), modifiers: UInt32(optionKey | cmdKey)) { ... }`.
Não requer permissão de acessibilidade.

### scripts/build-app.sh
Bash `set -euo pipefail`. Roda `swift build -c release --arch arm64 --arch x86_64` (se falhar universal, cai para a
arquitetura nativa), cria `build/Agent Hub.app/Contents/{MacOS,Resources}`, copia o binário como `AgentHub`, escreve
`Info.plist` (CFBundleName "Agent Hub", CFBundleIdentifier `com.formiga.agenthub`, CFBundleExecutable `AgentHub`,
CFBundlePackageType APPL, LSMinimumSystemVersion 14.0, CFBundleShortVersionString a partir de `$VERSION` ou "0.1.0",
NSHighResolutionCapable true). Assinatura: se a variável `SIGN_IDENTITY` estiver definida, assina com
`codesign --force --options runtime --timestamp -s "$SIGN_IDENTITY" "build/Agent Hub.app"` (hardened runtime, exigido
para notarização); senão assina ad-hoc (`codesign --force -s - "build/Agent Hub.app"`). Não use `--deep`.
(O `scripts/release.sh` — notarização e upload — já é escrito por outra pessoa; não crie.)

### scripts/make-dmg.sh
Depois do build: cria `build/dmg/` com o `.app` e um link para `/Applications`, e gera
`build/AgentHub-$VERSION.dmg` com `hdiutil create -volname "Agent Hub" -srcfolder build/dmg -ov -format UDZO`.

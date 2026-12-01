import SwiftUI

extension Notification.Name {
    static let agentHubNewNote = Notification.Name("agentHubNewNote")
    static let agentHubSearch = Notification.Name("agentHubSearch")
}

struct RootView: View {
    private enum Panel: Identifiable {
        case capture, pending(String?), conversations, appearance(String)

        var id: String {
            switch self {
            case .capture: return "capture"
            case .pending(let project): return "pending/" + (project ?? "")
            case .conversations: return "conversations"
            case .appearance(let project): return "appearance/" + project
            }
        }
    }

    private enum SearchScope: String, CaseIterable {
        case project = "Neste projeto", all = "Todos os projetos"
    }

    private struct FocusSession {
        let location: HubLocation
        let draftID: UUID
    }

    private struct Reading: Codable, Equatable {
        var kind: ItemKind?
        var query = ""
        var position: ActivityEntry.ID?
        var location: HubLocation?
        var inspector = false
        var libraryFilter: String?
        var libraryPosition: String?
        var categoriesExpanded = true
    }

    private struct Waypoint: Identifiable {
        let id = UUID()
        let title: String
        let project: String
        let reading: Reading
        let selection: HubLocation
        let focus: FocusSession?
        let inspector: Bool
        let projectState: Bool
        let query: String
        let scope: SearchScope
        let overview: Bool
        let library: Bool
        let searching: Bool
        let resultPosition: HubLocation?
        let resultSelection: HubLocation?
        let globalPosition: HubLocation?
        let updateProject: String?
        let updates: [ProjectUpdate]
        let updatePosition: HubLocation?
        let terms: [String]
        let field: String?
        let origin: UUID?
        let panel: Panel?
    }

    @EnvironmentObject var store: HubStore
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var panel: Panel?
    @State private var pendingKind: ItemKind?
    @State private var pendingQuery = ""
    @State private var pendingPosition: ActivityEntry.ID?
    @State private var conversationFilter = ConversasView.Filter.todas
    @State private var conversationPosition: HubLocation?
    @State private var showInspector = false
    @State private var readings: [String: Reading] = [:]
    @State private var searchScope = SearchScope.all
    @State private var searchQuery = ""
    @State private var searchVisible = false
    @State private var searchPosition: HubLocation?
    @State private var searchSelection: HubLocation?
    @State private var history: [Waypoint] = []
    @State private var origin: UUID?
    @State private var globalPosition: HubLocation?
    @State private var updatePosition: HubLocation?
    @State private var updateProject: String?
    @State private var activeUpdates: [ProjectUpdate] = []
    @State private var overview = false
    @State private var overviewFilter = ReviewFilter.all
    @State private var overviewExpanded: String?
    @State private var overviewPosition: String?
    @State private var showLibrary = false
    @State private var homeRequest = 0
    @State private var showProjectState = false
    @State private var focusSession: FocusSession?
    @AppStorage("hub.focus.overviewMuted") private var overviewMuted = true
    @FocusState private var searchFocused: Bool

    private var readingKey: String { "hub.reading." + store.cli.hubDir.path }
    private var accent: Color {
        if overview && !searchVisible && focusSession == nil { return Theme.accent }
        return (focusSession?.location.project ?? store.selectedProjectName).map { store.color(for: $0) } ?? Theme.accent
    }

    private var results: [HubSearchIndex.Result] {
        store.searchIndex.search(searchQuery, project: searchScope == .project ? store.selectedProjectName : nil)
    }

    var body: some View {
        let ink = Theme.readableAccent(accent, in: colorScheme)
        HStack(spacing: 0) {
            if focusSession == nil || !overviewMuted {
                SidebarView(position: $globalPosition, inOverview: overview && !searchVisible && focusSession == nil,
                            onOverview: showOverview, onSelect: focus,
                            onNewNote: { panel = .capture },
                            onSearch: beginSearch,
                            onPending: { openPending() },
                            onConversations: { panel = .conversations },
                            onUpdate: { open($0.location, source: "Atividade geral") },
                            onUpdates: showUpdates, onAppearance: editAppearance,
                            onFocus: { enterFocus($0.location, source: "Atividade geral") })
                Divider()
            }
            VStack(spacing: 0) {
                if store.selectedProjectName != nil && (!overview || searchVisible || focusSession != nil) { trail }
                if let session = focusSession {
                    FocusWorkspace(location: session.location, draftID: session.draftID,
                                   initialText: store.draft(session.draftID)?.text ?? "",
                                   overviewMuted: $overviewMuted, open: { enterFocus($0) },
                                   newDraft: { enterFocus(session.location, draftID: UUID()) })
                        .id(session.draftID)
                } else {
                    VStack(spacing: 0) {
                        searchBar
                        Divider()
                        content
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background {
                Theme.workspace(colorScheme)
                    .overlay(accent.opacity(colorScheme == .dark ? 0.08 : 0.065))
                    .animation(reduceMotion ? nil : .easeInOut(duration: 0.22), value: accent)
            }
            .inspector(isPresented: Binding(get: { focusSession == nil && !overview && showInspector },
                                              set: { if focusSession == nil && !overview { showInspector = $0 } })) {
                InspectorView(onClose: { showInspector = false }, open: { open($0) })
                    .background(accent.opacity(colorScheme == .dark ? 0.07 : 0.05))
                    .inspectorColumnWidth(min: 300, ideal: 340, max: 510)
            }
        }
        .tint(ink)
        .environment(\.projectAccent, ink)
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                if focusSession == nil && !overview {
                    Button {
                        showInspector.toggle()
                    } label: {
                        Label(showInspector ? "Ocultar detalhes" : "Mostrar detalhes", systemImage: "sidebar.right")
                    }
                    .help("Detalhes e comentários")
                    .disabled(store.selectedProject == nil)
                }
                Button {
                    if focusSession != nil {
                        leaveFocus()
                    } else if let location = focusTarget {
                        enterFocus(location)
                    }
                } label: {
                    Label(focusSession == nil ? "Modo Foco" : "Sair do Modo Foco",
                          systemImage: focusSession == nil ? "scope" : "xmark.circle")
                        .labelStyle(.titleAndIcon)
                }
                .keyboardShortcut("f", modifiers: [.command, .shift])
                .help(focusSession == nil ? "Modo Foco (⌘⇧F)" : "Sair do Modo Foco (⌘⇧F)")
                .disabled(focusSession == nil && focusTarget == nil)
                DraftsButton { enterFocus($0.location, draftID: $0.id) }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let error = store.lastError {
                ErrorBanner(message: error) { store.lastError = nil }
            }
        }
        .sheet(item: $panel) { selection in
            panelView(selection)
                .environmentObject(store)
        }
        .onReceive(NotificationCenter.default.publisher(for: .agentHubNewNote)) { _ in panel = .capture }
        .onReceive(NotificationCenter.default.publisher(for: .agentHubSearch)) { _ in beginSearch() }
        .onChange(of: readings) { _, value in
            if let data = try? JSONEncoder().encode(value) {
                UserDefaults.standard.set(data, forKey: readingKey)
            }
        }
        .onChange(of: showInspector) { _, visible in
            if let name = store.selectedProjectName { readings[name, default: Reading()].inspector = visible }
        }
        .onChange(of: store.snapshot != nil, initial: true) { _, loaded in
            guard loaded, let name = store.selectedProjectName else { return }
            overview = store.projects.count > 1 && store.projects.contains { $0.panorama != nil }
                && ProcessInfo.processInfo.environment["AGENTHUB_SELECT"] == nil
                && ProcessInfo.processInfo.environment["AGENTHUB_VIEW"] == nil
            if ProcessInfo.processInfo.environment["AGENTHUB_SELECT"] != nil {
                showInspector = store.selectedItem != nil
            } else if let saved = readings[name], let location = saved.location {
                select(location)
                showInspector = saved.inspector
            }
        }
        .onAppear {
            if let data = UserDefaults.standard.data(forKey: readingKey),
               let saved = try? JSONDecoder().decode([String: Reading].self, from: data) { readings = saved }
            switch ProcessInfo.processInfo.environment["AGENTHUB_VIEW"] {
            case "precisa": panel = .pending(nil)
            case "conversas": panel = .conversations
            default: break
            }
        }
        .onExitCommand {
            if focusSession != nil { leaveFocus() }
            else if searchVisible { closeSearch() }
            else if overview { if let last = history.last { restore(last) } }
            else if showLibrary, let last = history.last { restore(last) }
            else if store.selectedItem?.kind == .viz { closeVisualization() }
            else if showInspector { showInspector = false }
        }
    }

    private var searchBar: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
            TextField("Buscar no hub", text: Binding(
                get: { searchQuery },
                set: { value in
                    guard value != searchQuery else { return }
                    searchQuery = value
                    searchVisible = true
                    searchPosition = nil
                    searchSelection = nil
                }
            ))
                .textFieldStyle(.plain)
                .focused($searchFocused)
                .simultaneousGesture(TapGesture().onEnded { beginSearch() })
                .onKeyPress(.downArrow) { moveSearch(by: 1) }
                .onKeyPress(.upArrow) { moveSearch(by: -1) }
                .onSubmit {
                    let items = results
                    if let result = items.first(where: { $0.location == searchSelection }) ?? items.first {
                        openSearchResult(result)
                    }
                }
            Picker("Alcance da busca", selection: Binding(get: { searchScope }, set: { searchScope = $0; searchPosition = nil; searchSelection = nil })) {
                ForEach(SearchScope.allCases, id: \.self) { scope in
                    Text(scope.rawValue).tag(scope).disabled(scope == .project && store.selectedProject == nil)
                }
            }
            .labelsHidden()
            .fixedSize()
            if searchVisible {
                Button(action: closeSearch) { Image(systemName: "xmark.circle.fill") }
                    .buttonStyle(.plain).help("Fechar busca").accessibilityLabel("Fechar busca")
            } else {
                Text("⌘K").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 10)
    }

    @ViewBuilder
    private var content: some View {
        if searchVisible {
            HubSearchResults(results: results, query: searchQuery, selected: searchSelection,
                             position: $searchPosition, open: openSearchResult,
                             focus: { enterFocus($0.location) })
        } else if overview, !store.projects.isEmpty {
            PanoramaView(filter: $overviewFilter, expanded: $overviewExpanded, position: $overviewPosition,
                         open: { open($0, source: "Panorama") }, timeline: { name in
                             open(HubLocation(project: name), source: "Panorama")
                             showInspector = false
                             readings[name, default: Reading()].inspector = false
                         })
        } else if let name = updateProject {
            updatesView(name)
        } else if let project = store.selectedProject {
            if showLibrary {
                HTMLLibrary(project: project, filter: reading(project.nome, \.libraryFilter),
                            position: reading(project.nome, \.libraryPosition)) { page in
                    open(HubLocation(project: project.nome, itemID: page.id), source: "Arquivos HTML")
                    showInspector = false
                }
                .id(project.nome)
            } else if let item = store.selectedItem, item.kind == .viz {
                VizReader(project: project, item: item, fragment: currentLocation?.fragment,
                          backTitle: history.last.map { "Voltar · " + $0.title } ?? "Voltar à linha do tempo",
                          onInspect: { showInspector = true }, openPage: { target in
                              open(target)
                              showInspector = false
                          }, onClose: closeVisualization)
            } else {
                ActivityView(scope: .project(project.nome), open: { open(HubLocation($0), source: "Linha do tempo") },
                             showNotes: { open(HubLocation(project: project.nome)) },
                             openLocation: { open($0) }, showState: $showProjectState,
                             openPending: { openPending(project.nome) },
                             openLibrary: {
                                 remember()
                                 closeSearch()
                                 showInspector = false
                                 showLibrary = true
                             }, editAppearance: { editAppearance(project.nome) },
                             onFocus: { enterFocus(HubLocation($0), source: "Linha do tempo") }, homeRequest: homeRequest, kindFilter: reading(project.nome, \.kind), searchText: reading(project.nome, \.query),
                             position: reading(project.nome, \.position),
                             categoriesExpanded: reading(project.nome, \.categoriesExpanded))
                    .id(project.nome)
            }
        } else if store.snapshot == nil, store.cli.isInstalled, store.lastError == nil {
            ProgressView()
        } else if !store.cli.isInstalled {
            EmptyHint(symbol: "folder.badge.plus", title: "Hub não instalado",
                      message: "No repositório do Agent Hub, execute python3 hub/hub.py install.")
        } else {
            EmptyHint(symbol: "folder.badge.plus", title: "Nenhum projeto",
                      message: "Na pasta do projeto, peça ao agente para rodar hub info.")
        }
    }

    private func reading<Value>(_ project: String, _ key: WritableKeyPath<Reading, Value>) -> Binding<Value> {
        Binding(get: { readings[project, default: Reading()][keyPath: key] },
                set: { readings[project, default: Reading()][keyPath: key] = $0 })
    }

    private var searchTitle: String {
        let query = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return "Busca" }
        let label = query.count > 36 ? String(query.prefix(36)) + "…" : query
        return "Busca por “" + label + "”"
    }

    private func editAppearance(_ project: String) {
        panel = .appearance(project)
    }

    private func openPending(_ project: String? = nil) {
        pendingKind = nil
        pendingQuery = ""
        pendingPosition = nil
        panel = .pending(project)
    }

    private func beginSearch() {
        focusSession = nil
        searchVisible = true
        updateProject = nil
        searchFocused = true
    }

    private func closeSearch() {
        searchVisible = false
        searchFocused = false
    }

    private func moveSearch(by delta: Int) -> KeyPress.Result {
        guard searchVisible else { return .ignored }
        let items = results
        guard !items.isEmpty else { return .ignored }
        let current = items.firstIndex { $0.location == searchSelection } ?? (delta > 0 ? -1 : items.count)
        searchSelection = items[min(max(current + delta, 0), items.count - 1)].location
        return .handled
    }

    private func openSearchResult(_ result: HubSearchIndex.Result) {
        searchSelection = result.location
        searchFocused = false
        open(result.location, source: searchTitle)
        store.findTerms = HubSearchIndex.highlightTerms(searchQuery)
        store.focusedField = result.field
    }

    private func showUpdates(_ name: String) {
        activeUpdates = store.unseenUpdates[name] ?? store.visitUpdates[name] ?? []
        focus(name)
        updateProject = name
    }

    private func updatesView(_ name: String) -> some View {
        ScrollView {
            ReadingColumn {
                VStack(alignment: .leading, spacing: 0) {
                    ViewTitle(title: "Atualizações de " + store.displayName(name)) {
                        Button("Voltar ao projeto") { updateProject = nil }.secondaryButton()
                    }
                    Text("Desde sua última visita").font(.callout).foregroundStyle(.secondary).padding(.bottom, 14)
                    LazyVStack(spacing: 0) {
                        ForEach(activeUpdates) { update in
                            Button {
                                open(update.location, source: "Atualizações")
                            } label: {
                                HStack(alignment: .firstTextBaseline, spacing: 12) {
                                    Text(update.compactStamp(today: store.today) ?? "")
                                        .foregroundStyle(.secondary).font(.caption.monospacedDigit())
                                    Text(markdown(update.title)).frame(maxWidth: .infinity, alignment: .leading)
                                    Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
                                }
                                .padding(.vertical, 10).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .id(update.location)
                            Divider()
                        }
                    }
                    .scrollTargetLayout()
                }
                .padding(.bottom, 30)
            }
        }
        .scrollPosition(id: $updatePosition, anchor: .top)
    }

    @ViewBuilder
    private func panelView(_ selection: Panel) -> some View {
        switch selection {
        case .capture:
            QuickCaptureView(style: .sheet, onDone: { panel = nil })
        case .appearance(let name):
            ProjectAppearanceView(project: name, appearance: store.appearances[name], color: store.color(for: name),
                                  onSave: { label, color in
                                      store.setAppearance(name, name: label, rgb: color)
                                      panel = nil
                                  }, onCancel: { panel = nil })
        case .pending(let project):
            auxiliaryPanel { PendingView(project: project, open: openFromPanel, kindFilter: $pendingKind, searchText: $pendingQuery, position: $pendingPosition) }
        case .conversations:
            auxiliaryPanel {
                ConversasView(filter: $conversationFilter, position: $conversationPosition) { location in
                    open(location, source: "Conversas")
                    panel = nil
                }
            }
        }
    }

    private func auxiliaryPanel<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        VStack(spacing: 0) {
            content()
            Divider()
            Button("Fechar") { panel = nil }
                .keyboardShortcut(.cancelAction)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .padding(14)
        }
        .frame(minWidth: 600, idealWidth: 700, minHeight: 430, idealHeight: 560)
    }

    private func showOverview() {
        if overview && !searchVisible && focusSession == nil { return }
        remember()
        closeSearch()
        focusSession = nil
        overview = true
    }

    private func focus(_ project: String) {
        overview = false
        focusSession = nil
        closeSearch()
        updateProject = nil
        showLibrary = false
        history = []
        origin = nil
        updatePosition = nil
        showProjectState = false
        store.visit(project)
        guard store.selectedProjectName != project else { return }
        let saved = readings[project, default: Reading()]
        if let location = saved.location {
            select(location)
        } else {
            store.select(project: project, itemID: nil)
        }
        showInspector = saved.inspector
    }

    private func openFromPanel(_ project: String, _ itemID: String?) {
        open(HubLocation(project: project, itemID: itemID), source: "Precisa de você")
        panel = nil
    }

    private func select(_ location: HubLocation) {
        let item = store.project(named: location.project)?.itens.first { $0.id == location.itemID }
        let turn = location.turnIndex.flatMap { index in
            item?.turnos?.indices.contains(index) == true ? index : nil
        }
        store.select(project: location.project, itemID: item?.id, turnIndex: turn)
        store.focusedThreadID = location.threadID
        store.focusedMessageID = location.messageID
    }

    private func open(_ location: HubLocation, source: String? = nil) {
        remember(source: source ?? (updateProject != nil ? "Atualizações" : nil))
        display(location)
    }

    private func display(_ location: HubLocation) {
        overview = false
        showLibrary = false
        focusSession = nil
        updateProject = nil
        store.visit(location.project)
        searchVisible = false
        searchFocused = false
        showProjectState = location.projectState == true
        select(location)
        showInspector = !showProjectState
        readings[location.project, default: Reading()].location = location
        readings[location.project, default: Reading()].inspector = showInspector
    }

    private var currentLocation: HubLocation? {
        guard let project = store.selectedProjectName, store.selectedItemID != nil || store.focusedThreadID != nil else {
            return nil
        }
        return HubLocation(project: project, itemID: store.selectedItemID, turnIndex: store.selectedTurnIndex,
                           threadID: store.focusedThreadID, messageID: store.focusedMessageID,
                           fragment: readings[project]?.location.flatMap { $0.itemID == store.selectedItemID ? $0.fragment : nil })
    }

    private var focusTarget: HubLocation? {
        if searchVisible { return searchSelection }
        if overview || updateProject != nil || showLibrary { return nil }
        return visibleLocation ?? currentLocation
    }

    private func enterFocus(_ location: HubLocation, draftID: UUID? = nil, source: String? = nil) {
        remember(source: source ?? (searchVisible ? searchTitle : nil))
        if store.project(named: location.project) != nil {
            store.visit(location.project)
            select(location)
            readings[location.project, default: Reading()].location = location
        }
        searchFocused = false
        let id = draftID ?? store.draft(for: location)?.id ?? UUID()
        focusSession = FocusSession(location: location, draftID: id)
    }

    private func leaveFocus() {
        if let outside = history.last(where: { $0.focus == nil }) { restore(outside) }
        else { focusSession = nil }
    }

    private func closeVisualization() {
        if let last = history.last { restore(last) }
        else if let name = store.selectedProjectName { projectHome(name) }
    }

    private var visibleLocation: HubLocation? {
        if let focusSession { return focusSession.location }
        guard !overview, !searchVisible, !showLibrary, updateProject == nil, let name = store.selectedProjectName else { return nil }
        if showInspector || store.selectedItem?.kind == .viz {
            return currentLocation ?? HubLocation(project: name)
        }
        return showProjectState ? HubLocation(project: name, projectState: true) : nil
    }

    private func locationLabel(_ location: HubLocation) -> String {
        if location.projectState == true { return "Estado do projeto" }
        if let id = location.messageID ?? location.threadID { return id }
        if let index = location.turnIndex { return "Turno " + String(index + 1) }
        if let id = location.itemID {
            return id.hasPrefix("S:") || id.hasPrefix("V:") ? (String(id.dropFirst(2)) as NSString).lastPathComponent : id
        }
        return "Notas do projeto"
    }

    private var currentTitle: String {
        if focusSession != nil { return "Rascunho" }
        if searchVisible { return searchTitle }
        if overview { return "Panorama" }
        if updateProject != nil { return "Atualizações" }
        if showLibrary { return "Arquivos HTML" }
        return visibleLocation.map(locationLabel) ?? "Linha do tempo"
    }

    private var trail: some View {
        let project = focusSession?.location.project ?? store.selectedProjectName ?? ""
        let originPoint = history.first { $0.id == origin }
        return WorkspaceTrail(previous: history.last?.title,
                              origin: (visibleLocation != nil) ? originPoint?.title : nil,
                              project: store.projectTag(project),
                              location: visibleLocation.map(locationLabel),
                              leaf: focusSession != nil ? "Rascunho" : visibleLocation == nil ? currentTitle : nil,
                              back: { if let last = history.last { restore(last) } },
                              toOrigin: { if let originPoint { restore(originPoint) } },
                              toProject: { projectHome(project) },
                              toRecord: {
                                  guard let session = focusSession else { return }
                                  if let last = history.last, last.focus == nil, !last.searching,
                                     last.selection == session.location, last.inspector {
                                      restore(last)
                                  } else {
                                      display(session.location)
                                  }
                              })
    }

    private func projectHome(_ project: String) {
        homeRequest += 1
        guard visibleLocation != nil || overview || searchVisible || showLibrary || updateProject != nil else { return }
        remember()
        overview = false
        showLibrary = false
        readings[project, default: Reading()].position = nil
        focusSession = nil
        closeSearch()
        updateProject = nil
        origin = nil
        showProjectState = false
        showInspector = false
        select(HubLocation(project: project))
        readings[project, default: Reading()].location = nil
    }

    private func remember(source: String? = nil) {
        guard let project = store.selectedProjectName else { return }
        let point = Waypoint(title: source ?? currentTitle, project: project,
                             reading: readings[project, default: Reading()],
                             selection: currentLocation ?? HubLocation(project: project),
                             focus: focusSession, inspector: showInspector, projectState: showProjectState,
                             query: searchQuery, scope: searchScope, overview: overview, library: showLibrary, searching: searchVisible,
                             resultPosition: searchPosition, resultSelection: searchSelection,
                             globalPosition: globalPosition, updateProject: updateProject, updates: activeUpdates,
                             updatePosition: updatePosition, terms: store.findTerms, field: store.focusedField,
                             origin: origin, panel: panel)
        history.append(point)
        if history.count > 64 { history.removeFirst() }
        if source != nil { origin = point.id }
    }

    private func restore(_ point: Waypoint) {
        guard let index = history.firstIndex(where: { $0.id == point.id }) else { return }
        history.removeSubrange(index...)
        guard store.project(named: point.project) != nil else { return }
        searchFocused = false
        select(point.selection)
        readings[point.project] = point.reading
        focusSession = point.focus
        showInspector = point.inspector
        showProjectState = point.projectState
        searchQuery = point.query
        searchScope = point.scope
        overview = point.overview
        showLibrary = point.library
        searchVisible = point.searching
        searchPosition = point.resultPosition
        searchSelection = point.resultSelection
        updateProject = point.updateProject
        activeUpdates = point.updates
        updatePosition = point.updatePosition
        globalPosition = point.globalPosition
        store.findTerms = point.terms
        store.focusedField = point.field
        origin = point.origin
        panel = point.panel
    }
}

private struct ErrorBanner: View {
    let message: String
    var onDismiss: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
            Text(message)
                .font(.callout)
                .textSelection(.enabled)
                .lineLimit(4)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Fechar", action: onDismiss).secondaryButton()
        }
        .padding(12)
        .glassSurface(cornerRadius: 14)
        .padding(12)
    }
}

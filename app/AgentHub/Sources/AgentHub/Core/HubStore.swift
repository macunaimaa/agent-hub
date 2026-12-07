import Foundation
import Combine

struct ProjectAppearance: Codable {
    let number: Int
    var name: String? = nil
    var rgb: UInt32? = nil
}

@MainActor
final class HubStore: ObservableObject {
    @Published private(set) var snapshot: HubSnapshot?
    @Published var selectedProjectName: String?
    @Published var selectedItemID: String?
    @Published private(set) var selectedTurnIndex: Int?
    @Published var lastError: String?
    @Published private(set) var isLoading = false
    @Published private(set) var isWatching = false
    @Published private(set) var hasSyncError = false
    @Published private(set) var unseenUpdates: [String: [ProjectUpdate]] = [:]
    @Published private(set) var visitUpdates: [String: [ProjectUpdate]] = [:]
    @Published private(set) var appearances: [String: ProjectAppearance]
    @Published private(set) var drafts: [FocusDraft]
    @Published var focusedMessageID: String?
    @Published var findTerms: [String] = []
    @Published var focusedField: String?
    /// Thread a destacar/rolar no inspetor (ex.: clique num trecho marcado da visualização).
    @Published var focusedThreadID: String?
    /// Decisões já respondidas neste app e ainda não confirmadas pelo próximo snapshot (gid -> estado).
    /// Faz o cartão sair da fila na hora; volta sozinho se o CLI falhar.
    @Published private(set) var optimisticStates: [String: RecordState] = [:]
    /// Última mudança de estado feita pelo app; o desfazer grava de volta o rótulo anterior exato.
    @Published private(set) var lastStatusChange: StatusChange?

    let cli: HubCLI

    private var watcher: FileWatcher?
    private var started = false
    private var reloadRequested = false
    private(set) var activityByProject: [String: [ActivityEntry]] = [:]
    private(set) var recentUpdates: [ProjectUpdate] = []

    private(set) var searchIndex = HubSearchIndex()
    private var records: [String: [HubLocation: ProjectUpdate]] = [:]
    private var visits: [String: [HubLocation: String]]
    private var lastReviewedUpdates: [String: [HubLocation]]
    private var visitsKey: String { "hub.visits." + cli.hubDir.path }
    private var reviewedKey: String { "hub.reviewed." + cli.hubDir.path }
    private var appearancesKey: String { "hub.appearance." + cli.hubDir.path }
    private var draftsKey: String { "hub.drafts." + cli.hubDir.path }

    var unseenProjects: Set<String> { Set(unseenUpdates.keys) }

    init(cli: HubCLI = HubCLI()) {
        self.cli = cli
        drafts = UserDefaults.standard.data(forKey: "hub.drafts." + cli.hubDir.path)
            .flatMap { try? JSONDecoder().decode([FocusDraft].self, from: $0) } ?? []
        let appearanceKey = "hub.appearance." + cli.hubDir.path
        appearances = UserDefaults.standard.data(forKey: appearanceKey)
            .flatMap { try? JSONDecoder().decode([String: ProjectAppearance].self, from: $0) } ?? [:]
        let key = "hub.visits." + cli.hubDir.path
        visits = UserDefaults.standard.data(forKey: key)
            .flatMap { try? JSONDecoder().decode([String: [HubLocation: String]].self, from: $0) } ?? [:]
        let reviewedKey = "hub.reviewed." + cli.hubDir.path
        lastReviewedUpdates = UserDefaults.standard.data(forKey: reviewedKey)
            .flatMap { try? JSONDecoder().decode([String: [HubLocation]].self, from: $0) } ?? [:]
    }

    // MARK: - Dados derivados

    var projects: [HubProject] { snapshot?.projetos ?? [] }

    /// Nome do dono no snapshot v2; "você" quando o hub ainda é v1 ou não configurou.
    var ownerName: String {
        let name = snapshot?.dono?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return name.isEmpty ? "você" : name
    }

    /// ID global ("projeto/D-004") de um registro, mesmo em snapshots v1.
    func gid(_ item: HubItem, in project: String) -> String {
        item.gid ?? (project + "/" + item.id)
    }

    func state(of item: HubItem, in project: String) -> RecordState? {
        optimisticStates[gid(item, in: project)] ?? item.recordState
    }

    func displayName(_ project: String) -> String {
        appearances[project]?.name ?? project
    }

    func projectTag(_ project: String) -> String {
        let name = displayName(project)
        return appearances[project].map { "P\($0.number) · " + name } ?? name
    }

    func setAppearance(_ project: String, name: String, rgb: UInt32?) {
        guard var appearance = appearances[project] else { return }
        let label = name.trimmingCharacters(in: .whitespacesAndNewlines)
        appearance.name = label.isEmpty || label == project ? nil : label
        appearance.rgb = rgb
        appearances[project] = appearance
        saveAppearances()
        rebuildSearch(for: projects)
    }

    private func saveAppearances() {
        if let data = try? JSONEncoder().encode(appearances) {
            UserDefaults.standard.set(data, forKey: appearancesKey)
        }
    }

    private func assignProjectNumbers(_ projects: [HubProject]) {
        let missing = projects.map(\.nome).filter { appearances[$0] == nil }.sorted()
        guard !missing.isEmpty else { return }
        let next = (appearances.values.map(\.number).max() ?? 0) + 1
        for (index, name) in missing.enumerated() {
            appearances[name] = ProjectAppearance(number: next + index)
        }
        saveAppearances()
    }

    private func rebuildSearch(for projects: [HubProject]) {
        searchIndex = HubSearchIndex(projects: projects, activity: activityByProject,
                                     aliases: appearances.compactMapValues(\.name))
    }

    func draft(_ id: UUID) -> FocusDraft? { drafts.first { $0.id == id } }

    func draft(for location: HubLocation) -> FocusDraft? {
        drafts.filter { $0.location == location }.max { $0.updatedAt < $1.updatedAt }
    }

    func editDraft(_ id: UUID, location: HubLocation, text: String) {
        let isEmpty = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        if let index = drafts.firstIndex(where: { $0.id == id }) {
            if isEmpty {
                drafts.remove(at: index)
            } else if drafts[index].text != text {
                var draft = drafts[index]
                draft.text = text
                draft.updatedAt = Date()
                drafts[index] = draft
            } else {
                return
            }
        } else if !isEmpty {
            drafts.append(FocusDraft(id: id, location: location, text: text))
        } else {
            return
        }
        saveDrafts()
    }

    func toggleDraftPin(_ id: UUID) {
        guard let index = drafts.firstIndex(where: { $0.id == id }) else { return }
        drafts[index].pinned.toggle()
        saveDrafts()
    }

    private func saveDrafts() {
        if let data = try? JSONEncoder().encode(drafts) {
            UserDefaults.standard.set(data, forKey: draftsKey)
        }
    }

    func title(for location: HubLocation) -> String {
        guard let project = project(named: location.project) else { return displayName(location.project) }
        if let id = location.threadID,
           let thread = project.anotacoes.first(where: { $0.id == id }) {
            let reply = thread.respostas.first { $0.id == location.messageID }
            let headline = reply?.texto ?? thread.texto ?? "Comentário"
            return headline.split(whereSeparator: \.isNewline).first.map(String.init) ?? "Comentário"
        }
        if let item = project.itens.first(where: { $0.id == location.itemID }) {
            if let index = location.turnIndex,
               let entry = activityByProject[project.nome]?.first(where: { $0.item.id == item.id && $0.turnIndex == index }) {
                return entry.title
            }
            return item.titulo.isEmpty ? item.arquivo : item.titulo
        }
        return location.itemID ?? displayName(location.project)
    }

    var selectedProject: HubProject? {
        guard let name = selectedProjectName else { return nil }
        return projects.first { $0.nome == name }
    }

    var selectedItem: HubItem? {
        guard let id = selectedItemID, let project = selectedProject else { return nil }
        return project.itens.first { $0.id == id }
    }

    /// "AAAA-MM-DD" de hoje no fuso local (mesmo formato das datas do hub).
    var today: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    func project(named name: String) -> HubProject? {
        projects.first { $0.nome == name }
    }

    var allThreads: [(project: String, thread: AnnotationThread)] {
        var result: [(project: String, thread: AnnotationThread)] = []
        for project in projects {
            for thread in project.anotacoes {
                result.append((project: project.nome, thread: thread))
            }
        }
        return result.sorted { sortKey($0.thread) > sortKey($1.thread) }
    }

    var unreadCount: Int {
        allThreads.filter { isUnread($0.thread) }.count
    }

    func isUnread(_ thread: AnnotationThread) -> Bool {
        let lastAuthorIsAgent = thread.ultimoAutor.map { $0.hasPrefix("agente") }
            ?? (thread.respostas.last?.isAgent ?? false)
        guard lastAuthorIsAgent else { return false }
        guard let read = UserDefaults.standard.string(forKey: Self.readKey(thread.id)) else {
            return true
        }
        return sortKey(thread) > read
    }

    func markRead(_ thread: AnnotationThread) {
        UserDefaults.standard.set(sortKey(thread), forKey: Self.readKey(thread.id))
        objectWillChange.send()   // contagem de não lidos é derivada de UserDefaults
    }

    func threads(for item: HubItem) -> [AnnotationThread] {
        selectedProject?.threads(for: item) ?? []
    }

    func select(project: String, itemID: String?, turnIndex: Int? = nil) {
        selectedProjectName = project
        selectedTurnIndex = turnIndex
        selectedItemID = itemID
        focusedThreadID = nil
        focusedMessageID = nil
        findTerms = []
        focusedField = nil
    }

    // MARK: - Ciclo de vida

    /// Primeiro reload e FileWatcher no hubDir. Idempotente.
    func start() {
        guard !started else { return }
        started = true

        let watcher = FileWatcher(path: cli.hubDir.path) { [weak self] in
            Task { @MainActor in
                await self?.reload()
            }
        }
        isWatching = watcher.start()
        self.watcher = watcher

        Task { await reload() }
    }

    /// Carrega o snapshot. Chamadas concorrentes são fundidas: se chegar um pedido durante
    /// um carregamento, ele roda de novo logo em seguida.
    func reload() async {
        guard cli.isInstalled else { return }
        if isLoading {
            reloadRequested = true
            return
        }
        isLoading = true
        defer { isLoading = false }

        repeat {
            reloadRequested = false
            await loadSnapshot()
        } while reloadRequested
    }

    private func loadSnapshot() async {
        do {
            let fresh = try await cli.snapshot()
            apply(fresh)
            if hasSyncError {
                hasSyncError = false
                lastError = nil
            }
        } catch {
            hasSyncError = true
            lastError = error.localizedDescription
        }
    }

    /// Mantém a seleção se o projeto ainda existir; senão seleciona `ativo` ou o primeiro.
    private func apply(_ fresh: HubSnapshot) {
        let firstLoad = snapshot == nil
        assignProjectNumbers(fresh.projetos)
        updateActivity(with: fresh)
        snapshot = fresh

        // Para testes e capturas de tela: AGENTHUB_SELECT="projeto|ID-do-item" abre direto num item.
        if firstLoad, let raw = ProcessInfo.processInfo.environment["AGENTHUB_SELECT"] {
            let parts = raw.split(separator: "|", maxSplits: 1).map(String.init)
            if let name = parts.first, fresh.projetos.contains(where: { $0.nome == name }) {
                selectedProjectName = name
                selectedItemID = parts.count > 1 ? parts[1] : nil
            }
        }

        let names = fresh.projetos.map { $0.nome }
        let keepProject = selectedProjectName.map { names.contains($0) } ?? false
        if !keepProject {
            if let active = fresh.ativo, names.contains(active) {
                selectedProjectName = active
            } else {
                selectedProjectName = names.first
            }
            selectedItemID = nil
        }

        if let itemID = selectedItemID,
           selectedProject?.itens.contains(where: { $0.id == itemID }) != true {
            selectedItemID = nil
        }
        if let index = selectedTurnIndex, selectedItem?.turnos?.indices.contains(index) != true {
            selectedTurnIndex = nil
        }
    }

    func visit(_ project: String) {
        guard let current = records[project] else { return }
        if let updates = unseenUpdates.removeValue(forKey: project) {
            visitUpdates[project] = updates
            lastReviewedUpdates[project] = updates.map(\.location)
            if let data = try? JSONEncoder().encode(lastReviewedUpdates) {
                UserDefaults.standard.set(data, forKey: reviewedKey)
            }
        }
        visits[project] = current.mapValues(\.fingerprint)
        saveVisits()
    }

    private func saveVisits() {
        if let data = try? JSONEncoder().encode(visits) {
            UserDefaults.standard.set(data, forKey: visitsKey)
        }
    }

    private func updateActivity(with fresh: HubSnapshot) {
        var nextRecords: [String: [HubLocation: ProjectUpdate]] = [:]
        var nextUnseen: [String: [ProjectUpdate]] = [:]
        var nextReviewed: [String: [ProjectUpdate]] = [:]
        let hasPriorVisits = !visits.isEmpty
        var initializedVisit = false
        activityByProject = [:]

        for project in fresh.projetos {
            let name = project.nome
            let entries = ActivityEntry.entries(in: project)
            activityByProject[name] = entries
            let updates = ProjectUpdate.records(in: project, entries: entries).map { record -> ProjectUpdate in
                var update = record
                if let old = records[name]?[record.location], old.fingerprint == record.fingerprint {
                    update.observedAt = old.observedAt
                } else if snapshot != nil || (hasPriorVisits && visits[name]?[record.location] != record.fingerprint) {
                    update.observedAt = fresh.gerado
                }
                return update
            }.sorted(by: ProjectUpdate.newestFirst)
            let current = Dictionary(updates.map { ($0.location, $0) }, uniquingKeysWith: { first, _ in first })
            nextRecords[name] = current

            if let seen = visits[name] {
                let unread = updates.filter { seen[$0.location] != $0.fingerprint }
                if !unread.isEmpty { nextUnseen[name] = unread }
                if let reviewed = lastReviewedUpdates[name] {
                    let batch = reviewed.compactMap { current[$0] }
                        .filter { seen[$0.location] == $0.fingerprint }
                    if !batch.isEmpty { nextReviewed[name] = batch }
                }
            } else if snapshot == nil && !hasPriorVisits {
                visits[name] = current.mapValues(\.fingerprint)
                initializedVisit = true
            } else if !updates.isEmpty {
                visits[name] = [:]
                nextUnseen[name] = updates
                initializedVisit = true
            }
        }
        records = nextRecords
        recentUpdates = Array(nextRecords.values.flatMap(\.values).sorted(by: ProjectUpdate.newestFirst).prefix(100))
        unseenUpdates = nextUnseen
        visitUpdates = nextReviewed
        if initializedVisit { saveVisits() }
        rebuildSearch(for: fresh.projetos)
    }

    // MARK: - Escritas

    func setActive(_ project: String?) async {
        await perform {
            try await self.cli.setActive(project)
        }
    }

    /// Muda o estado de uma decisão ou dado. O estado novo aparece antes da releitura.
    @discardableResult
    func setStatus(gid: String, to state: RecordState) async -> Bool {
        optimisticStates[gid] = state
        var previous = ""
        let ok = await perform {
            previous = try await self.cli.setStatus(gid: gid, state: state.rawValue)
        }
        optimisticStates[gid] = nil
        if ok { lastStatusChange = StatusChange(gid: gid, previous: previous, applied: state) }
        return ok
    }

    /// Desfaz a última mudança feita pelo app gravando o rótulo anterior exato.
    @discardableResult
    func undoLastStatus() async -> Bool {
        guard let change = lastStatusChange, !change.previous.isEmpty else { return false }
        optimisticStates[change.gid] = change.previousState
        let ok = await perform {
            _ = try await self.cli.setStatus(gid: change.gid, state: change.previous)
        }
        optimisticStates[change.gid] = nil
        if ok { lastStatusChange = nil }
        return ok
    }

    func annotate(kind: AnnotationKind, text: String, target: AnnotationTarget, project: String? = nil) async -> Bool {
        guard let name = projectName(project) else { return false }
        let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty else {
            lastError = "O texto não pode estar vazio."
            return false
        }
        return await perform {
            try await self.cli.annotate(project: name, kind: kind, text: body, target: target)
        }
    }

    func reply(threadID: String, text: String, project: String? = nil) async -> Bool {
        guard let name = projectName(project) else { return false }
        let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty else {
            lastError = "A resposta não pode estar vazia."
            return false
        }
        return await perform {
            try await self.cli.reply(project: name, threadID: threadID, text: body)
        }
    }

    func promote(threadID: String, project: String? = nil) async {
        guard let name = projectName(project) else { return }
        await perform {
            try await self.cli.promote(project: name, threadID: threadID)
        }
    }

    func archive(threadID: String, project: String? = nil) async {
        guard let name = projectName(project) else { return }
        await perform {
            try await self.cli.archive(project: name, threadID: threadID)
        }
    }

    /// Executa uma escrita; em sucesso limpa o erro e recarrega; em falha grava `lastError`.
    @discardableResult
    private func perform(_ operation: () async throws -> Void) async -> Bool {
        do {
            try await operation()
            lastError = nil
            await reload()
            return true
        } catch {
            lastError = error.localizedDescription
            return false
        }
    }

    /// `project` explícito ou o projeto selecionado.
    private func projectName(_ explicit: String?) -> String? {
        if let name = explicit ?? selectedProjectName {
            return name
        }
        lastError = "Nenhum projeto selecionado."
        return nil
    }

    // MARK: - Helpers

    private func sortKey(_ thread: AnnotationThread) -> String {
        thread.ultimaT ?? thread.t
    }

    private static func readKey(_ threadID: String) -> String {
        "lido." + threadID
    }
}

import Foundation
import Combine

@MainActor
final class HubStore: ObservableObject {
    @Published private(set) var snapshot: HubSnapshot?
    @Published var selectedProjectName: String?
    @Published var selectedItemID: String?
    @Published var kindFilter: ItemKind?            // nil = tudo
    @Published var searchText: String = ""
    @Published var lastError: String?
    @Published private(set) var isLoading = false
    /// Thread a destacar/rolar no inspetor (ex.: clique num trecho marcado da visualização).
    @Published var focusedThreadID: String?

    let cli: HubCLI

    private var watcher: FileWatcher?
    private var started = false
    private var reloadRequested = false

    init(cli: HubCLI = HubCLI()) {
        self.cli = cli
    }

    // MARK: - Dados derivados

    var projects: [HubProject] { snapshot?.projetos ?? [] }

    var selectedProject: HubProject? {
        guard let name = selectedProjectName else { return nil }
        return projects.first { $0.nome == name }
    }

    var selectedItem: HubItem? {
        guard let id = selectedItemID, let project = selectedProject else { return nil }
        return project.itens.first { $0.id == id }
    }

    var feedItems: [HubItem] {
        guard let project = selectedProject else { return [] }
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)

        func matches(_ text: String) -> Bool {
            text.range(of: query, options: [.caseInsensitive, .diacriticInsensitive]) != nil
        }

        let filtered = project.itens.filter { item in
            if let kind = kindFilter, item.kind != kind {
                return false
            }
            if query.isEmpty {
                return true
            }
            return matches(item.titulo) || matches(item.texto) || matches(item.id)
        }

        return filtered.sorted { a, b in
            if a.data != b.data {
                return a.data > b.data
            }
            return a.ordem > b.ordem
        }
    }

    /// "AAAA-MM-DD" de hoje no fuso local (mesmo formato das datas do hub).
    var today: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    /// Tudo que foi registrado hoje, por projeto (projetos sem nada hoje ficam de fora).
    var todayByProject: [(project: HubProject, items: [HubItem])] {
        let day = today
        return projects.compactMap { p in
            let items = p.itens.filter { $0.data == day }.sorted { $0.ordem > $1.ordem }
            return items.isEmpty ? nil : (project: p, items: items)
        }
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

    func select(project: String, itemID: String?) {
        selectedProjectName = project
        selectedItemID = itemID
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
        watcher.start()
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
        } catch {
            lastError = error.localizedDescription
        }
    }

    /// Mantém a seleção se o projeto ainda existir; senão seleciona `ativo` ou o primeiro.
    private func apply(_ fresh: HubSnapshot) {
        let firstLoad = snapshot == nil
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
    }

    // MARK: - Escritas

    func setActive(_ project: String?) async {
        await perform {
            try await self.cli.setActive(project)
        }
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

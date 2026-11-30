import Foundation

struct ActivityEntry: Identifiable {
    struct ID: Hashable, Codable {
        let project: String
        let item: String
        var turn: Int? = nil
    }

    let project: HubProject
    let item: HubItem
    let task: String?
    let turnIndex: Int?
    let time: String?

    var id: ID { ID(project: project.nome, item: item.id, turn: turnIndex) }
    var turn: Turn? { turnIndex.flatMap { item.turnos?[$0] } }
    var title: String {
        if let turn, let summary = Self.turnSummary(turn) { return summary }
        return item.titulo.isEmpty ? item.arquivo : item.titulo
    }

    private init(project: HubProject, item: HubItem, task: String?, turnIndex: Int? = nil) {
        self.project = project
        self.item = item
        self.task = task
        self.turnIndex = turnIndex
        let heading = turnIndex.flatMap { item.turnos?[$0].hora }
        time = Self.clockTime(heading ?? item.campos["hora"])
    }

    static func entries(in project: HubProject) -> [Self] {
        let tasksBySession = project.itens.reduce(into: [String: String]()) { tasks, item in
            if item.kind == .sessao, let task = taskName(item.campos["tarefa"]) {
                tasks[item.arquivo] = task
            }
        }

        return project.itens.flatMap { item -> [Self] in
            let session = item.campos["sessão"]?.trimmingCharacters(in: .whitespacesAndNewlines)
            let task = taskName(item.campos["tarefa"])
                ?? session.flatMap { tasksBySession[$0] }
                ?? taskName(item.campos["bloqueia"])

            guard item.kind == .sessao, let turns = item.turnos, !turns.isEmpty else {
                return [Self(project: project, item: item, task: task)]
            }
            return turns.indices.map { Self(project: project, item: item, task: task, turnIndex: $0) }
        }
    }

    func matches(_ query: String) -> Bool {
        let fields = [project.nome, task ?? "", time ?? "", item.titulo, item.id,
                      item.campos["pedido"] ?? "", turn?.texto ?? item.texto]
        return fields.contains { $0.range(of: query, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
    }

    private static func turnSummary(_ turn: Turn) -> String? {
        let lines = turn.texto.split(whereSeparator: \.isNewline).map {
            $0.trimmingCharacters(in: .whitespaces)
        }
        if let done = lines.first(where: { $0.hasPrefix("- feito:") }) {
            let summary = done.dropFirst("- feito:".count).trimmingCharacters(in: .whitespaces)
            if !summary.isEmpty { return summary }
        }
        let metadata = ["- feito:", "- arquivos:", "- registros:"]
        guard let line = lines.first(where: { line in !metadata.contains { line.hasPrefix($0) } }) else { return nil }
        return line.hasPrefix("- ") ? String(line.dropFirst(2)) : line
    }

    private static func taskName(_ value: String?) -> String? {
        guard let task = value?.trimmingCharacters(in: .whitespacesAndNewlines),
              !task.isEmpty, task != "(preencher)", task.lowercased() != "nada" else { return nil }
        return task
    }

    private static func clockTime(_ value: String?) -> String? {
        guard let value = value?.trimmingCharacters(in: .whitespacesAndNewlines),
              let range = value.range(of: #"^(?:[01]?[0-9]|2[0-3]):[0-5][0-9](?=$|\s)"#,
                                      options: .regularExpression) else { return nil }
        let time = String(value[range])
        return time.count == 4 ? "0" + time : time
    }

    static func newer(_ a: Self, _ b: Self) -> Bool {
        // Horário ausente fica depois dos turnos com hora. Dentro desse grupo, use o título.
        if a.time != b.time { return (a.time ?? "") > (b.time ?? "") }
        if a.item.titulo != b.item.titulo {
            let order = a.item.titulo.localizedStandardCompare(b.item.titulo)
            if order != .orderedSame { return order == .orderedAscending }
        }
        if a.item.id != b.item.id { return a.item.id < b.item.id }
        return (a.turnIndex ?? -1) > (b.turnIndex ?? -1)
    }
}

struct ActivityDay: Identifiable {
    struct Context: Identifiable {
        struct ID: Hashable {
            let project: String
            let task: String?
        }

        let id: ID
        let entries: [ActivityEntry]
    }

    let id: String
    let contexts: [Context]

    static func group(_ entries: [ActivityEntry]) -> [Self] {
        let days = Dictionary(grouping: entries, by: \.item.data)
        return days.keys.sorted(by: >).map { day in
            let contexts = Dictionary(grouping: days[day, default: []]) {
                Context.ID(project: $0.project.nome, task: $0.task)
            }
            .map { Context(id: $0.key, entries: $0.value.sorted(by: ActivityEntry.newer)) }
            .sorted {
                let timeA = $0.entries.first?.time ?? ""
                let timeB = $1.entries.first?.time ?? ""
                if timeA != timeB { return timeA > timeB }
                if $0.id.project != $1.id.project { return $0.id.project < $1.id.project }
                return ($0.id.task ?? "") < ($1.id.task ?? "")
            }
            return Self(id: day, contexts: contexts)
        }
    }
}

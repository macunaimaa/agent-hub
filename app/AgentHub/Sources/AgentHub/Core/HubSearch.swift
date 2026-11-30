import Foundation

struct HubLocation: Hashable, Codable {
    let project: String
    var itemID: String? = nil
    var turnIndex: Int? = nil
    var threadID: String? = nil
    var messageID: String? = nil
    var projectState: Bool? = nil
    var fragment: String? = nil

    init(project: String, itemID: String? = nil, turnIndex: Int? = nil,
         threadID: String? = nil, messageID: String? = nil, projectState: Bool? = nil, fragment: String? = nil) {
        self.project = project
        self.itemID = itemID
        self.turnIndex = turnIndex
        self.threadID = threadID
        self.messageID = messageID
        self.projectState = projectState
        self.fragment = fragment
    }

    init(_ entry: ActivityEntry) {
        self.init(project: entry.project.nome, itemID: entry.item.id, turnIndex: entry.turnIndex)
    }

    init(project: HubProject, thread: AnnotationThread, messageID: String? = nil) {
        let item = project.itens.first { thread.alvo?.matches($0) == true }
        self.init(project: project.nome, itemID: item?.id, threadID: thread.id, messageID: messageID)
    }
}

struct HubSearchIndex {
    struct Result: Identifiable {
        let location: HubLocation
        let title: String
        let kind: String
        let status: String
        let date: String
        let snippet: String
        let field: String?

        var id: HubLocation { location }
    }

    private struct Document {
        let result: Result
        let fields: [(key: String?, text: String)]
        let frequencies: [String: Int]
        let length: Int
    }

    private var documents: [Document] = []
    private var documentFrequency: [String: Int] = [:]
    private var averageLength = 1.0

    init() {}

    init(projects: [HubProject], activity: [String: [ActivityEntry]], aliases: [String: String] = [:]) {
        for project in projects {
            for entry in activity[project.nome, default: []] {
                let item = entry.item
                var fields = [(key: String?, text: String)]()
                if let turn = entry.turn {
                    fields.append((nil, turn.texto))
                    if let task = entry.task { fields.append(("tarefa", task)) }
                } else {
                    fields = item.campos.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }
                    if let answer = item.resposta { fields.append(("resposta", answer)) }
                    fields.append((nil, item.texto))
                }
                fields.append(("arquivo", item.arquivo))
                let status = item.feito == true ? "Concluída"
                    : (item.kind == .necessidade || item.kind == .duvida) && item.status.isEmpty ? "Aberta" : item.status
                let date = entry.time.map { item.data + "T" + $0 } ?? item.data
                let kind = entry.turnIndex == nil ? item.kind?.singular ?? item.tipo : "Turno"
                let result = Result(location: HubLocation(entry), title: entry.title, kind: kind,
                                    status: status, date: date, snippet: "", field: nil)
                add(result, fields: fields, identifiers: [item.id, aliases[project.nome] ?? ""])
            }
            for thread in project.anotacoes {
                let item = project.itens.first { thread.alvo?.matches($0) == true }
                let title = item?.titulo ?? project.nome
                let initial = Result(location: HubLocation(project: project, thread: thread), title: title,
                                     kind: "Comentário", status: thread.estadoLabel, date: thread.t, snippet: "", field: nil)
                add(initial, fields: [(nil, thread.texto ?? ""), (nil, thread.alvo?.exato ?? "")], identifiers: [thread.id, aliases[project.nome] ?? ""])
                for message in thread.respostas {
                    let result = Result(location: HubLocation(project: project, thread: thread, messageID: message.id),
                                        title: title, kind: "Resposta", status: thread.estadoLabel,
                                        date: message.t, snippet: "", field: nil)
                    add(result, fields: [(nil, message.texto ?? "")], identifiers: [message.id, aliases[project.nome] ?? ""])
                }
            }
        }
        if !documents.isEmpty {
            averageLength = Double(documents.reduce(0) { $0 + $1.length }) / Double(documents.count)
        }
    }

    private mutating func add(_ result: Result, fields: [(key: String?, text: String)], identifiers: [String]) {
        let words = Self.terms(([result.title, result.location.project, result.kind, result.status]
                                + identifiers + fields.map(\.text)).joined(separator: " "))
        guard !words.isEmpty else { return }
        let frequencies = words.reduce(into: [String: Int]()) { $0[$1, default: 0] += 1 }
        for word in frequencies.keys { documentFrequency[word, default: 0] += 1 }
        documents.append(Document(result: result, fields: fields, frequencies: frequencies, length: words.count))
    }

    func search(_ query: String, project: String?) -> [Result] {
        let words = Set(Self.terms(query)).sorted()
        let literal = Self.fold(query.trimmingCharacters(in: .whitespacesAndNewlines))
        let prefixes = Dictionary(uniqueKeysWithValues: words.map { word in
            let variants = documentFrequency[word] != nil ? [word] : documentFrequency.keys.filter { $0.hasPrefix(word) }
            return (word, variants.map { variant in
                let frequency = Double(documentFrequency[variant, default: 0])
                let idf = log(1 + (Double(documents.count) - frequency + 0.5) / (frequency + 0.5))
                return (variant, idf)
            })
        })
        let ranked = documents.compactMap { doc -> (doc: Document, tier: Int, score: Double)? in
            let location = doc.result.location
            guard project == nil || location.project == project else { return nil }
            let id = location.messageID ?? location.threadID ?? location.itemID ?? ""
            let exactID = !literal.isEmpty && Self.fold(id) == literal
            let title = Self.fold(doc.result.title)
            let titleWords = Set(Self.terms(title))
            let tier = exactID ? 3 : !words.isEmpty && title.contains(literal) ? 2
                : !words.isEmpty && words.allSatisfy(titleWords.contains) ? 1 : 0
            let length = 1.2 * (0.25 + 0.75 * Double(doc.length) / averageLength)
            var score = 0.0
            for word in words {
                let best = prefixes[word, default: []].map { variant, idf in
                    let frequency = Double(doc.frequencies[variant, default: 0])
                    return idf * (frequency * 2.2) / (frequency + length)
                }.max() ?? 0
                guard best > 0 || exactID else { return nil }
                score += best
            }
            return (doc, tier, score)
        }.sorted {
            if $0.tier != $1.tier { return $0.tier > $1.tier }
            if $0.score != $1.score { return $0.score > $1.score }
            if $0.doc.result.date != $1.doc.result.date { return $0.doc.result.date > $1.doc.result.date }
            return $0.doc.result.title.localizedStandardCompare($1.doc.result.title) == .orderedAscending
        }

        return ranked.prefix(words.isEmpty ? 12 : ranked.count).map { match in
            let result = match.doc.result
            let missingFromTitle = words.filter { Self.coverage(result.title, words: [$0]) == 0 }
            let snippetTerms = missingFromTitle.isEmpty ? words : missingFromTitle
            let passage = match.doc.fields.flatMap { field in
                field.text.split(whereSeparator: \.isNewline).map { (field.key, String($0)) }
            }.max { a, b in
                let scoreA = (Self.coverage(a.1, words: snippetTerms), a.0 == nil ? 0 : 1,
                              Self.coverage(a.1, words: words))
                let scoreB = (Self.coverage(b.1, words: snippetTerms), b.0 == nil ? 0 : 1,
                              Self.coverage(b.1, words: words))
                return scoreA < scoreB
            }
            let content = passage?.1 ?? result.title
            let line = content.replacingOccurrences(of: #"^\s*(?:- feito:\s*|- \[[ xX]\]\s*|-\s+|#{1,6}\s+)"#,
                                                    with: "", options: .regularExpression)
            let snippet = Self.excerpt(line, words: snippetTerms)
            let field = passage.flatMap { key, text in
                Self.coverage(text, words: snippetTerms) > 0 ? key ?? "texto" : nil
            }
            return Result(location: result.location, title: result.title, kind: result.kind, status: result.status,
                          date: result.date, snippet: snippet, field: field)
        }
    }

    private static func coverage(_ text: String, words: [String]) -> Int {
        let terms = Self.terms(text)
        return words.filter { word in terms.contains { $0.hasPrefix(word) } }.count
    }

    private static func excerpt(_ text: String, words: [String]) -> String {
        let hit = words.compactMap { text.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive])?.lowerBound }.min()
        let start = hit.map { text.index($0, offsetBy: -42, limitedBy: text.startIndex) ?? text.startIndex } ?? text.startIndex
        let end = text.index(start, offsetBy: 200, limitedBy: text.endIndex) ?? text.endIndex
        return (start == text.startIndex ? "" : "…") + text[start..<end] + (end == text.endIndex ? "" : "…")
    }

    static func highlightTerms(_ query: String) -> [String] {
        let clean = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.range(of: #"^[A-Za-z]-[0-9][A-Za-z0-9-]*$"#, options: .regularExpression) != nil {
            return [clean]
        }
        return terms(clean)
    }

    static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "pt_BR")).lowercased()
    }

    static func terms(_ text: String) -> [String] {
        fold(text).split { !$0.isLetter && !$0.isNumber }.map(String.init)
    }
}

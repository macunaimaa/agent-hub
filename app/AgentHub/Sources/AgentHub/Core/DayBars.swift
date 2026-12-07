import Foundation

/// Um dia na faixa de atividade do projeto (últimos 30 dias).
struct DayBar: Identifiable, Hashable {
    enum Status { case none, ok, awaiting, alert }

    let id: String            // "AAAA-MM-DD"
    let records: Int          // decisões, dados, perguntas e necessidades do dia
    let sessions: Int         // conversas com log
    let awaiting: Int         // itens que esperam o dono
    let expired: Int
    let unlogged: Int         // sessões sem registro
    let unloggedWithWork: Int // ... que mexeram em arquivos

    var total: Int { records + sessions + unlogged }

    var status: Status {
        if unloggedWithWork > 0 || expired > 0 { return .alert }
        if awaiting > 0 || unlogged > 0 { return .awaiting }
        return total > 0 ? .ok : .none
    }

    /// Texto do balão e do VoiceOver.
    var summary: [String] {
        var lines: [String] = []
        if records > 0 { lines.append(plural(records, "registro", "registros")) }
        if sessions > 0 { lines.append(plural(sessions, "conversa", "conversas")) }
        if awaiting > 0 { lines.append(awaiting == 1 ? "1 espera por você" : "\(awaiting) esperam por você") }
        if expired > 0 { lines.append(plural(expired, "expirado", "expirados")) }
        if unlogged > 0 {
            lines.append(unloggedWithWork > 0
                         ? plural(unlogged, "sessão sem registro, com arquivos alterados", "sessões sem registro, com arquivos alterados")
                         : plural(unlogged, "sessão sem registro", "sessões sem registro"))
        }
        return lines.isEmpty ? ["Sem atividade"] : lines
    }

    static func bars(for project: HubProject, days: Int = 30, now: Date = Date(),
                     calendar: Calendar = .current) -> [DayBar] {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        let items = Dictionary(grouping: project.itens, by: \.data)
        let ghosts = Dictionary(grouping: project.sessoesSemRegistro ?? [], by: \.day)
        return (0..<days).reversed().compactMap { offset -> DayBar? in
            guard let date = calendar.date(byAdding: .day, value: -offset, to: now) else { return nil }
            let key = formatter.string(from: date)
            let dayItems = items[key] ?? []
            let missing = ghosts[key] ?? []
            let open = dayItems.filter { item in
                if let state = item.recordState { return state.needsYou && item.kind != .dado }
                return (item.kind == .duvida || item.kind == .necessidade) && item.feito == false
            }
            return DayBar(id: key,
                          records: dayItems.filter { $0.kind != .sessao && $0.kind != .viz }.count,
                          sessions: dayItems.filter { $0.kind == .sessao }.count,
                          awaiting: open.count,
                          expired: dayItems.filter(\.isExpired).count,
                          unlogged: missing.count,
                          unloggedWithWork: missing.filter { $0.trabalho == true }.count)
        }
    }
}

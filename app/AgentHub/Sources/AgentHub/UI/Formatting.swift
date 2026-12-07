import Foundation
import SwiftUI

/// Formatação de datas em pt-BR e helpers de texto usados pela UI.
enum Fmt {
    /// O hub grava datas ISO sem fuso (hora local), às vezes com fuso. Tenta os dois.
    private static let isoLocal: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
        return f
    }()

    private static let isoZoned: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static let time: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "pt_BR")
        f.dateFormat = "HH:mm"
        return f
    }()

    static func date(_ iso: String?) -> Date? {
        guard let iso, !iso.isEmpty else { return nil }
        if let d = isoLocal.date(from: String(iso.prefix(19))) { return d }
        return isoZoned.date(from: iso)
    }
}

/// "2026-11-19" -> "19 nov 2026". Entrada inválida volta como veio.
func formatDay(_ day: String) -> String {
    let parts = day.split(separator: "-")
    guard parts.count == 3, let m = Int(parts[1]), (1...12).contains(m), let d = Int(parts[2]) else {
        return day.isEmpty ? "Sem data" : day
    }
    let months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
    return "\(d) \(months[m - 1]) \(parts[0])"
}

extension ProjectUpdate {
    private var displayDay: String { observedAt.map { String($0.prefix(10)) } ?? day }
    private var displayTime: String? { observedAt.map { formatTime($0) } ?? time }

    func compactStamp(today: String) -> String? {
        if displayDay == today, let displayTime { return displayTime }
        guard !displayDay.isEmpty else { return nil }
        let parts = formatDay(displayDay).split(separator: " ")
        return parts.count == 3 ? parts.prefix(2).joined(separator: " ") : displayDay
    }

    var stampDescription: String {
        guard !displayDay.isEmpty else { return "" }
        let stamp = [formatDay(displayDay), displayTime].compactMap { $0 }.joined(separator: " · ")
        return observedAt == nil ? stamp : "Atualização recebida em \(stamp)"
    }
}

/// ISO -> "14:32".
func formatTime(_ iso: String?) -> String {
    guard let date = Fmt.date(iso) else { return "" }
    return Fmt.time.string(from: date)
}

/// ISO -> "há 5 min", "há 2 h", "ontem", "há 3 dias", ou a data.
func relative(_ iso: String?, now: Date = Date()) -> String {
    guard let date = Fmt.date(iso) else { return "" }
    let seconds = now.timeIntervalSince(date)
    if seconds < 60 { return "agora" }
    let minutes = Int(seconds / 60)
    if minutes < 60 { return "há \(minutes) min" }
    let hours = minutes / 60
    if hours < 24 { return "há \(hours) h" }
    let days = hours / 24
    if days == 1 { return "ontem" }
    if days < 30 { return "há \(days) dias" }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    return formatDay(f.string(from: date))
}

/// Markdown simples (inline, preservando quebras). Se não der para interpretar, texto puro.
func markdown(_ text: String) -> AttributedString {
    let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
    // "~" costuma ser o diretório pessoal (~/hub), não riscado.
    let safe = text.replacingOccurrences(of: "~", with: "\\~")
    return (try? AttributedString(markdown: safe, options: options)) ?? AttributedString(text)
}

/// "formiga" -> "Você"; "agente:claude" -> "Agente (claude)".
func authorLabel(_ autor: String) -> String {
    if autor == "formiga" || autor == "dono" { return "Você" }
    if autor.hasPrefix("agente:") {
        let name = autor.dropFirst("agente:".count)
        return name.isEmpty ? "Agente" : "Agente (\(name))"
    }
    if autor == "agente" { return "Agente" }
    return autor
}

/// Cor da cápsula de estado de uma thread.
func estadoColor(_ estado: String) -> Color {
    switch estado {
    case "na_fila": return .orange
    case "respondida": return .green
    case "para_depois": return .blue
    case "arquivada": return .gray
    default: return .secondary
    }
}

/// Descrição curta do alvo de uma anotação ("D-004", "viz/x.html", "Projeto").
func targetLabel(_ alvo: AnnotationTarget?) -> String {
    guard let alvo else { return "Projeto" }
    switch alvo.tipo {
    case "item": return alvo.id ?? "Item"
    case "viz", "sessao": return alvo.arquivo ?? "Arquivo"
    default: return "Projeto"
    }
}

/// Rótulo de campo capitalizado ("revisitar se" -> "Revisitar se").
func fieldLabel(_ key: String) -> String {
    guard let first = key.first else { return key }
    return first.uppercased() + key.dropFirst()
}

struct EstadoCapsule: View {
    let thread: AnnotationThread

    var body: some View {
        Text(thread.estadoLabel)
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .foregroundStyle(estadoColor(thread.estado))
            .background(estadoColor(thread.estado).opacity(0.15), in: Capsule())
    }
}

/// Cabeçalho de dia estilo Todoist: "Hoje · qui, 19 nov", "Ontem · qua, 18 nov", "ter, 3 nov 2025".
func dayHeader(_ day: String, today: String) -> String {
    let parse = DateFormatter()
    parse.locale = Locale(identifier: "en_US_POSIX")
    parse.dateFormat = "yyyy-MM-dd"
    guard let date = parse.date(from: day), let ref = parse.date(from: today) else { return formatDay(day) }
    let weekday = DateFormatter()
    weekday.locale = Locale(identifier: "pt_BR")
    weekday.dateFormat = "EEE"
    let wd = weekday.string(from: date).replacingOccurrences(of: ".", with: "")
    let base = formatDay(day)
    let sameYear = day.prefix(4) == today.prefix(4)
    let short = sameYear ? String(base.dropLast(5)) : base
    let days = Calendar.current.dateComponents([.day], from: date, to: ref).day ?? 99
    switch days {
    case 0: return "Hoje · \(wd), \(short)"
    case 1: return "Ontem · \(wd), \(short)"
    default: return "\(wd), \(short)"
    }
}

/// Primeira linha útil de um texto (para a linha de metadados das listas).
func firstLine(_ text: String?, limit: Int = 140) -> String? {
    guard let text else { return nil }
    let line = text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.first { !$0.isEmpty }
    guard let line, !line.isEmpty else { return nil }
    return line.count > limit ? String(line.prefix(limit)) + "…" : line
}

/// "1 decisão", "3 decisões".
func plural(_ n: Int, _ one: String, _ many: String) -> String { "\(n) \(n == 1 ? one : many)" }

/// Saudação pelo horário. Com o nome do dono ("Bom dia, Ana."), sem ele ("Bom dia.").
func greeting(owner: String, now: Date = Date()) -> String {
    let hour = Calendar.current.component(.hour, from: now)
    let base = hour < 5 ? "Boa madrugada" : hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite"
    return owner == "você" ? base + "." : base + ", " + owner + "."
}

/// Prazo legível a partir de uma data ISO: "vence hoje", "vence em 3 dias", "venceu há 2 dias".
func dueLabel(_ iso: String?, today: String) -> (text: String, overdue: Bool)? {
    guard let iso, iso.count >= 10 else { return nil }
    let parse = DateFormatter()
    parse.locale = Locale(identifier: "en_US_POSIX")
    parse.dateFormat = "yyyy-MM-dd"
    guard let due = parse.date(from: String(iso.prefix(10))), let ref = parse.date(from: today) else { return nil }
    let days = Calendar.current.dateComponents([.day], from: ref, to: due).day ?? 0
    switch days {
    case ..<(-1): return ("venceu há \(-days) dias", true)
    case -1: return ("venceu ontem", true)
    case 0: return ("vence hoje", false)
    case 1: return ("vence amanhã", false)
    default: return ("vence em \(days) dias", false)
    }
}

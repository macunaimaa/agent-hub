import Foundation

/// Um turno de sessão lido como etapa: o que foi feito, quais arquivos mudaram e quais registros nasceram.
/// O texto do hub segue "- feito: …", "- arquivos: …", "- registros: D-004, R-003".
struct TurnStep: Equatable {
    var done: String?
    var files: [String] = []
    var records: [String] = []
    var other: [String] = []

    init(_ text: String) {
        for raw in text.split(whereSeparator: \.isNewline) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty { continue }
            if let value = Self.value(line, "feito") {
                done = [done, value].compactMap { $0 }.joined(separator: " ")
            } else if let value = Self.value(line, "arquivos") {
                files += Self.splitFiles(value)
            } else if let value = Self.value(line, "registros") {
                records += Self.recordIDs(in: value)
            } else {
                other.append(line.hasPrefix("- ") ? String(line.dropFirst(2)) : line)
            }
        }
    }

    private static func value(_ line: String, _ key: String) -> String? {
        let prefix = "- \(key):"
        guard line.hasPrefix(prefix) else { return nil }
        let rest = line.dropFirst(prefix.count).trimmingCharacters(in: .whitespaces)
        return rest.isEmpty ? nil : rest
    }

    /// Separa por vírgula seguida de espaço, preservando "make-icon.{swift,sh}" e notas entre parênteses.
    private static func splitFiles(_ value: String) -> [String] {
        value.components(separatedBy: ", ")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
    }

    /// IDs de registro citados: "D-004", "R-003" ou globais "projeto/D-004".
    static func recordIDs(in text: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: #"(?:[A-Za-z0-9._-]+/)?\b[DRNQ]-\d+\b"#) else { return [] }
        var seen = Set<String>()
        return regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap {
            Range($0.range, in: text).map { String(text[$0]) }
        }.filter { seen.insert($0).inserted }
    }

    var isEmpty: Bool { done == nil && files.isEmpty && records.isEmpty && other.isEmpty }
}

import Foundation

struct FocusDraft: Codable, Identifiable, Equatable {
    let id: UUID
    let location: HubLocation
    var text = ""
    var updatedAt = Date()
    var pinned = true

    var title: String {
        let line = text.split(whereSeparator: \.isNewline).first?
            .trimmingCharacters(in: CharacterSet(charactersIn: "#-* \t")) ?? ""
        return line.isEmpty ? "Rascunho" : String(line.prefix(100))
    }
}

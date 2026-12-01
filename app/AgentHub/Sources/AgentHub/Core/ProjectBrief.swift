import Foundation

struct ProjectBrief: Codable {
    let sinais: [ReviewSignal]
    let decisao: String?
    let dado: String?
}

struct ReviewSignal: Codable, Identifiable {
    let tipo: String
    let titulo: String
    let motivo: String
    let fontes: [String]
    var id: String { ([tipo, titulo] + fontes).joined(separator: "/") }
}

enum ReviewFilter: String, CaseIterable {
    case all, revisar, bloqueio, pendencia, contexto
    var title: String {
        switch self {
        case .all: return "Todos"
        case .revisar: return "Revisar"
        case .bloqueio: return "Bloqueios"
        case .pendencia: return "Pendências"
        case .contexto: return "Falta contexto"
        }
    }
    func matches(_ project: HubProject) -> Bool {
        self == .all || project.panorama?.sinais.contains { $0.tipo == rawValue } == true
    }
}

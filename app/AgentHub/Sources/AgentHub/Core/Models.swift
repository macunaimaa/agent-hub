import Foundation

// Contrato com `hub snapshot` (JSON gerado por ~/hub/hub.py). Não use keyDecodingStrategy:
// os nomes snake_case são mapeados aqui com CodingKeys explícitas.

struct HubSnapshot: Codable {
    let versao: Int
    let gerado: String
    let hub: String
    let ativo: String?
    let projetos: [HubProject]
    let precisaDeVoce: [PendingItem]
    let saude: [HealthIssue]
    let stats: HubStats

    enum CodingKeys: String, CodingKey {
        case versao, gerado, hub, ativo, projetos, saude, stats
        case precisaDeVoce = "precisa_de_voce"
    }
}

struct HubProject: Codable, Identifiable, Hashable {
    var id: String { nome }
    let nome: String
    let caminho: String
    let agora: [String: String]
    let agoraTexto: String
    let atividade: String?
    let itens: [HubItem]
    let anotacoes: [AnnotationThread]
    let filaAgente: [String]
    let panorama: ProjectBrief?
    let contagens: Counts

    enum CodingKeys: String, CodingKey {
        case nome, caminho, agora, atividade, itens, anotacoes, contagens, panorama
        case agoraTexto = "agora_texto"
        case filaAgente = "fila_agente"
    }

    static func == (a: HubProject, b: HubProject) -> Bool { a.nome == b.nome }
    func hash(into h: inout Hasher) { h.combine(nome) }

    /// Threads de anotação cujo alvo é este item.
    func threads(for item: HubItem) -> [AnnotationThread] {
        anotacoes.filter { $0.alvo?.matches(item) ?? false }
    }

    /// Threads sem item específico (alvo "projeto").
    var projectThreads: [AnnotationThread] {
        anotacoes.filter { ($0.alvo?.tipo ?? "projeto") == "projeto" }
    }
}

struct Counts: Codable, Hashable {
    let decisoes: Int
    let dados: Int
    let duvidasAbertas: Int
    let necessidadesAbertas: Int
    let viz: Int
    let sessoes: Int

    enum CodingKeys: String, CodingKey {
        case decisoes, dados, viz, sessoes
        case duvidasAbertas = "duvidas_abertas"
        case necessidadesAbertas = "necessidades_abertas"
    }
}

enum ItemKind: String, CaseIterable, Identifiable, Codable {
    case decisao, dado, necessidade, duvida, sessao, viz
    var id: String { rawValue }
    var label: String {
        switch self {
        case .decisao: return "Decisões"
        case .dado: return "Dados"
        case .necessidade: return "Necessidades"
        case .duvida: return "Dúvidas"
        case .sessao: return "Conversas"
        case .viz: return "Visualizações"
        }
    }
    var singular: String {
        switch self {
        case .decisao: return "Decisão"
        case .dado: return "Dado"
        case .necessidade: return "Necessidade"
        case .duvida: return "Dúvida"
        case .sessao: return "Conversa"
        case .viz: return "Visualização"
        }
    }
    var symbol: String {
        switch self {
        case .decisao: return "checkmark.seal"
        case .dado: return "number"
        case .necessidade: return "shippingbox"
        case .duvida: return "questionmark.bubble"
        case .sessao: return "text.bubble"
        case .viz: return "chart.xyaxis.line"
        }
    }
}

struct HubItem: Codable, Identifiable, Hashable {
    let id: String            // "D-004", "R-002", "N-001", "Q-003", "S:<arquivo>.md", "V:<arquivo>.html"
    let tipo: String          // ItemKind.rawValue
    let data: String          // "AAAA-MM-DD"
    let titulo: String
    let campos: [String: String]
    let status: String
    let arquivo: String       // relativo à pasta do projeto, ex.: "decisoes.md", "viz/x.html"
    let texto: String         // markdown bruto do bloco (vazio para viz)
    let ordem: Int
    let feito: Bool?          // necessidade/dúvida
    let resposta: String?     // dúvida: texto depois do →
    let dono: String?         // necessidade
    let caminho: String?      // viz: caminho absoluto do HTML
    let mtime: String?        // sessão/viz
    let turnos: [Turn]?       // sessão

    var kind: ItemKind? { ItemKind(rawValue: tipo) }
}

struct Turn: Codable, Hashable {
    let hora: String
    let texto: String
}

enum AnnotationKind: String, CaseIterable, Identifiable {
    case comentario, duvidaDepois = "duvida_depois", perguntarAgente = "perguntar_agente", entendi, naoEntendi = "nao_entendi"
    var id: String { rawValue }
    var label: String {
        switch self {
        case .comentario: return "Comentário"
        case .duvidaDepois: return "Dúvida para depois"
        case .perguntarAgente: return "Perguntar ao agente"
        case .entendi: return "Entendi"
        case .naoEntendi: return "Não entendi"
        }
    }
    var symbol: String {
        switch self {
        case .comentario: return "text.bubble"
        case .duvidaDepois: return "bookmark"
        case .perguntarAgente: return "paperplane"
        case .entendi: return "lightbulb"
        case .naoEntendi: return "questionmark.circle"
        }
    }
}

struct AnnotationTarget: Codable, Hashable {
    let tipo: String          // "item" | "viz" | "sessao" | "projeto"
    var id: String? = nil
    var arquivo: String? = nil
    var exato: String? = nil
    var prefixo: String? = nil
    var sufixo: String? = nil

    static func item(_ id: String) -> AnnotationTarget { .init(tipo: "item", id: id) }
    static func viz(arquivo: String, exato: String, prefixo: String, sufixo: String) -> AnnotationTarget {
        .init(tipo: "viz", arquivo: arquivo, exato: exato, prefixo: prefixo, sufixo: sufixo)
    }
    static func sessao(arquivo: String) -> AnnotationTarget { .init(tipo: "sessao", arquivo: arquivo) }
    static let projeto = AnnotationTarget(tipo: "projeto")

    /// Alvo para um item do feed: viz e sessão são alvos por arquivo; o resto por ID.
    static func forItem(_ item: HubItem) -> AnnotationTarget {
        switch item.kind {
        case .sessao: return .sessao(arquivo: item.arquivo)
        case .viz: return .init(tipo: "viz", arquivo: item.arquivo)
        default: return .item(item.id)
        }
    }

    func matches(_ item: HubItem) -> Bool {
        switch tipo {
        case "item": return id == item.id
        case "viz", "sessao": return arquivo == item.arquivo
        default: return false
        }
    }
}

struct AnnotationMessage: Codable, Identifiable, Hashable {
    let id: String
    let t: String
    let autor: String         // "formiga" | "agente:<nome>"
    let tipo: String
    let texto: String?
    let pai: String?

    var isAgent: Bool { autor.hasPrefix("agente") }
}

struct AnnotationThread: Codable, Identifiable, Hashable {
    let id: String
    let t: String
    let autor: String
    let tipo: String          // AnnotationKind.rawValue
    let alvo: AnnotationTarget?
    let texto: String?
    let respostas: [AnnotationMessage]
    let estado: String        // "nota" | "para_depois" | "na_fila" | "respondida" | "arquivada"
    let promovida: Bool
    let ultimaT: String?
    let ultimoAutor: String?

    enum CodingKeys: String, CodingKey {
        case id, t, autor, tipo, alvo, texto, respostas, estado, promovida
        case ultimaT = "ultima_t"
        case ultimoAutor = "ultimo_autor"
    }

    var kind: AnnotationKind? { AnnotationKind(rawValue: tipo) }
    var hasAgentReply: Bool { respostas.contains { $0.isAgent } }

    var estadoLabel: String {
        switch estado {
        case "na_fila": return "Na fila do agente"
        case "respondida": return "Respondida"
        case "para_depois": return "Para depois"
        case "arquivada": return "Arquivada"
        default: return "Nota"
        }
    }
}

struct PendingItem: Codable, Identifiable, Hashable {
    var id: String { projeto + "/" + itemID }
    let projeto: String
    let itemID: String
    let tipo: String          // "duvida" | "necessidade"
    let titulo: String
    let suposicao: String

    enum CodingKeys: String, CodingKey {
        case projeto, tipo, titulo, suposicao
        case itemID = "id"
    }
}

struct HealthIssue: Codable, Identifiable, Hashable {
    var id: String { projeto + gravidade + mensagem }
    let projeto: String
    let gravidade: String     // "erro" | "aviso" | "info"
    let mensagem: String
}

struct HubStats: Codable {
    let dias: Int
    let projetos: [String: StatRow]
}

struct StatRow: Codable, Hashable {
    let conversas: Int
    let comTrabalho: Int
    let registradas: Int
    let trabalhoSemRegistro: Int
    let cobrancas: Int
    let ignoradas: Int

    enum CodingKeys: String, CodingKey {
        case conversas, registradas, cobrancas, ignoradas
        case comTrabalho = "com_trabalho"
        case trabalhoSemRegistro = "trabalho_sem_registro"
    }
}

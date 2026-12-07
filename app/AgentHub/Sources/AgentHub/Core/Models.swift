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
    /// v2: nome configurado do dono (`hub config dono <nome>`). Ausente em snapshots v1.
    let dono: String?

    enum CodingKeys: String, CodingKey {
        case versao, gerado, hub, ativo, projetos, saude, stats, dono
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
    /// v2: sessões que mexeram em arquivos (ou não) e não deixaram log.
    let sessoesSemRegistro: [UnloggedSession]?

    enum CodingKeys: String, CodingKey {
        case nome, caminho, agora, atividade, itens, anotacoes, contagens, panorama
        case sessoesSemRegistro = "sessoes_sem_registro"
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

    // v2 (todos opcionais: snapshots v1 continuam válidos)
    let gid: String?                  // "agent-hub/D-004"
    let projeto: String?
    let projetoExplicito: Bool?
    let estado: String?               // ver RecordState
    let sensivel: Bool?
    let expirado: Bool?
    let vencido: Bool?                // prazo passou e o item segue aberto
    let commits: [ItemCommit]?
    let explicacao: ItemExplanation?
    /// Decisão: "" (não exigida), "falta", "rascunho" ou "pronta" (página de explicação visual).
    let explicacaoEstado: String?

    enum CodingKeys: String, CodingKey {
        case id, tipo, data, titulo, campos, status, arquivo, texto, ordem, feito, resposta, dono, caminho, mtime, turnos
        case gid, projeto, estado, sensivel, expirado, vencido, commits, explicacao
        case projetoExplicito = "projeto_explicito"
        case explicacaoEstado = "explicacao_estado"
    }

    var kind: ItemKind? { ItemKind(rawValue: tipo) }
    var recordState: RecordState? { estado.flatMap(RecordState.init(rawValue:)) }
    var isSensitive: Bool { sensivel == true }
    var isExpired: Bool { expirado == true }
    var isOverdue: Bool { vencido == true }
    /// Sessões e visualizações são identificadas por arquivo, não por ID de registro.
    var isRecord: Bool { !(id.hasPrefix("S:") || id.hasPrefix("V:")) }
}

enum RecordState: String, Codable {
    case proposta, aceita, substituida, pendente, respondida, resolvida
    case naoVerificada = "nao_verificada"

    var label: String {
        switch self {
        case .proposta: return "Proposta"
        case .aceita: return "Aceita"
        case .substituida: return "Substituída"
        case .pendente: return "Pendente"
        case .naoVerificada: return "Não verificada"
        case .respondida: return "Respondida"
        case .resolvida: return "Resolvida"
        }
    }

    var symbol: String {
        switch self {
        case .proposta: return "sparkle"
        case .aceita: return "checkmark.circle.fill"
        case .substituida: return "arrow.triangle.swap"
        case .pendente: return "hourglass"
        case .naoVerificada: return "questionmark.diamond"
        case .respondida: return "arrowshape.turn.up.left.fill"
        case .resolvida: return "checkmark.seal.fill"
        }
    }

    /// Estados que ainda pedem uma ação sua.
    var needsYou: Bool { self == .proposta || self == .pendente }
}

struct StatusChange: Equatable {
    let gid: String
    /// Rótulo gravado antes, como estava no markdown (ex.: "proposta", "aceita (Ana, 01/12: ok)").
    let previous: String
    let applied: RecordState
    var previousState: RecordState? {
        let word = previous.split(separator: " ").first.map(String.init)?.lowercased() ?? ""
        if word.hasPrefix("substitu") { return .substituida }
        if word.hasPrefix("não") || word.hasPrefix("nao") { return .naoVerificada }
        return RecordState(rawValue: word)
    }
}

struct ItemCommit: Codable, Hashable {
    let hash: String
    let titulo: String?
    let data: String?
    let repo: String?
}

struct ItemExplanation: Codable, Hashable {
    /// Uma frase sem jargão: o que muda para quem usa. "resumo não registrado" quando o agente não escreveu.
    let resumo: String?
    /// "alto" | "médio" | "baixo".
    let impacto: String?
    /// Caminho relativo à pasta do projeto, ex.: "viz/2026-12-07_D-022-trocar-o-banco.html".
    let explicacaoHtml: String?
    let porque: String?
    let alternativas: String?
    let suposicoes: String?
    let fonte: String?
    let prazo: String?
    let seNaoResponder: String?
    let responsavel: String?
    let agente: String?
    let expira: String?

    enum CodingKeys: String, CodingKey {
        case resumo, impacto, porque, alternativas, suposicoes, fonte, prazo, responsavel, agente, expira
        case seNaoResponder = "se_nao_responder"
        case explicacaoHtml = "explicacao_html"
    }

    static let missingWhy = "porquê não registrado"
    static let missingSummary = "resumo não registrado"
    var whyIsMissing: Bool {
        porque?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == Self.missingWhy
    }
}

struct UnloggedSession: Codable, Identifiable, Hashable {
    let sessao: String
    let agente: String?
    let inicio: String?
    let cwd: String?
    let trabalho: Bool?
    let arquivo: String?
    var id: String { sessao }
    var day: String { String((inicio ?? "").prefix(10)) }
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
    let tipo: String          // "duvida" | "necessidade" | "decisao" (v2, em proposta)
    let titulo: String
    let suposicao: String?
    // v2
    let gid: String?
    let estado: String?
    let expira: String?
    let prazo: String?
    let seNaoResponder: String?
    let responsavel: String?
    let vencido: Bool?
    let expirado: Bool?

    enum CodingKeys: String, CodingKey {
        case projeto, tipo, titulo, suposicao, gid, estado, expira, prazo, responsavel, vencido, expirado
        case itemID = "id"
        case seNaoResponder = "se_nao_responder"
    }

    var recordState: RecordState? { estado.flatMap(RecordState.init(rawValue:)) }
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

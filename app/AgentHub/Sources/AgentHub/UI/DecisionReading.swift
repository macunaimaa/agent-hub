import SwiftUI

// Leitura contextualizada de uma decisão: "Em resumo" (a frase simples) vem primeiro, depois o "Contexto"
// (por que foi preciso decidir) e só então a "Decisão". Este arquivo concentra o que o snapshot diz sobre isso,
// para a Home, o feed e o detalhe lerem as mesmas regras.

enum ExplanationState: String {
    case falta, rascunho, pronta
}

extension HubItem {
    private var rawSummary: String? { explicacao?.resumo.clean ?? campos["em resumo"].clean }

    /// A frase simples ("o que muda para quem usa"), com a primeira letra maiúscula. Nil quando não foi escrita.
    var summary: String? {
        guard kind == .decisao, let text = rawSummary, text.lowercased() != ItemExplanation.missingSummary else { return nil }
        return sentenceCase(text)
    }

    /// O agente registrou a decisão mas não escreveu o resumo (o hub grava "resumo não registrado").
    var summaryIsMissing: Bool {
        kind == .decisao && rawSummary?.lowercased() == ItemExplanation.missingSummary
    }

    /// Por que foi preciso decidir.
    var context: String? {
        guard kind == .decisao, let text = campos["contexto"].clean else { return nil }
        return sentenceCase(text)
    }

    var isHighImpact: Bool { kind == .decisao && (explicacao?.impacto ?? campos["impacto"])?.lowercased() == "alto" }

    var explanationState: ExplanationState? {
        guard kind == .decisao else { return nil }
        return explicacaoEstado.flatMap(ExplanationState.init(rawValue:))
    }

    /// ID da página de explicação entre as visualizações do projeto: "viz/x.html" vira "V:x.html".
    var explanationPageID: String? {
        guard kind == .decisao, let path = (explicacao?.explicacaoHtml ?? campos["explicação"]).clean else { return nil }
        return "V:" + (path.hasPrefix("viz/") ? String(path.dropFirst(4)) : path)
    }

    /// Quando o título passa a ser só o nome da decisão e a frase simples ocupa o destaque.
    var leadsWithSummary: Bool { summary != nil }
}

extension HubProject {
    /// A página de explicação visual de uma decisão, se o arquivo existe entre as visualizações.
    func explanationPage(for item: HubItem) -> HubItem? {
        guard let id = item.explanationPageID else { return nil }
        return itens.first { $0.id == id && $0.kind == .viz }
    }

    /// A decisão que uma página HTML explica: pelo vínculo no registro, ou por um "D-022" no nome do arquivo.
    func decision(explainedBy page: HubItem) -> (decision: HubItem, isExplanation: Bool)? {
        if let linked = itens.first(where: { $0.kind == .decisao && $0.explanationPageID == page.id }) {
            return (linked, true)
        }
        guard let id = Self.decisionID(in: page.arquivo),
              let decision = itens.first(where: { $0.kind == .decisao && $0.id == id }) else { return nil }
        return (decision, false)
    }

    private static let decisionPattern = try? NSRegularExpression(pattern: #"(?<![A-Za-z0-9])D-\d+(?![0-9])"#)

    static func decisionID(in fileName: String) -> String? {
        let name = (fileName as NSString).lastPathComponent
        guard let match = decisionPattern?.firstMatch(in: name, range: NSRange(name.startIndex..., in: name)),
              let range = Range(match.range, in: name) else { return nil }
        return String(name[range])
    }
}

private func sentenceCase(_ text: String) -> String {
    guard let first = text.first, first.isLowercase else { return text }
    return first.uppercased() + text.dropFirst()
}

extension Theme {
    static let impact = Color.adaptive(light: (0.76, 0.26, 0.02), dark: (1.0, 0.60, 0.34))
    /// Preenchimento do botão de explicação (precisa segurar texto branco nos dois temas).
    static let explanationFill = Color.adaptive(light: (0.0, 0.43, 0.48), dark: (0.0, 0.50, 0.56))
}

// MARK: - Selos

/// Selo em cápsula com símbolo e texto: a mesma forma de `StateBadge`, com cor própria.
struct TagBadge: View {
    let symbol: String
    let text: String
    let color: Color
    var compact = false

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: symbol).font(.system(size: compact ? 10 : 11, weight: .bold))
            Text(text)
        }
        .font(.system(size: compact ? 11 : 12, weight: .semibold))
        .foregroundStyle(color)
        .padding(.horizontal, 8).padding(.vertical, 3)
        .background(color.opacity(0.13), in: Capsule())
        .overlay(Capsule().strokeBorder(color.opacity(0.38), lineWidth: 1))
        .fixedSize()
    }
}

/// Os selos próprios de uma decisão: impacto alto e a situação da explicação visual.
struct DecisionBadges: View {
    let item: HubItem
    var compact = false

    var body: some View {
        if item.isHighImpact {
            TagBadge(symbol: "bolt.fill", text: "Impacto alto", color: Theme.impact, compact: compact)
        }
        switch item.explanationState {
        case .rascunho:
            TagBadge(symbol: "pencil.line", text: "Explicação em rascunho", color: StateWarning.color, compact: compact)
        case .falta:
            TagBadge(symbol: "doc.badge.ellipsis", text: "Explicação ausente", color: StateWarning.color, compact: compact)
        case .pronta, .none:
            EmptyView()
        }
    }
}

// MARK: - Texto

/// Aviso suave, em âmbar, para uma lacuna de registro ("resumo não registrado").
struct GapNote: View {
    let title: String
    var detail: String? = nil
    var compact = false

    var body: some View {
        if compact {
            Label(title, systemImage: "exclamationmark.triangle")
                .font(.system(size: 13)).foregroundStyle(StateWarning.color)
        } else {
            Label {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.system(size: 14, weight: .semibold))
                    if let detail {
                        Text(detail).font(.system(size: 13)).foregroundStyle(Theme.body2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            } icon: { Image(systemName: "exclamationmark.triangle") }
            .foregroundStyle(StateWarning.color)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(StateWarning.color.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
        }
    }
}

/// "Em resumo" em tamanho de manchete. Sem a frase, o aviso de lacuna ocupa o lugar.
struct DecisionSummary: View {
    let item: HubItem
    var size: CGFloat = 20
    var compact = false

    var body: some View {
        if let summary = item.summary {
            VStack(alignment: .leading, spacing: 3) {
                Text("EM RESUMO")
                    .font(.system(size: 10.5, weight: .bold)).tracking(0.9)
                    .foregroundStyle(ItemKind.decisao.textColor)
                Text(markdown(summary))
                    .font(.system(size: size, weight: .semibold))
                    .foregroundStyle(.primary)
                    .lineLimit(compact ? 3 : nil)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
            }
        } else if item.summaryIsMissing {
            GapNote(title: "resumo não registrado",
                    detail: compact ? nil : "O agente não escreveu, em uma frase simples, o que esta decisão muda para você. Peça nos comentários.",
                    compact: compact)
        }
    }
}

/// O botão que leva à página de explicação, dentro do leitor de HTML do app.
struct ExplanationButton: View {
    var title = "Abrir explicação visual"
    var action: () -> Void

    var body: some View {
        Button(action: action) { Label(title, systemImage: "doc.richtext") }
            .discoverButton(Theme.explanationFill, prominent: true)
            .help("Abre a página que mostra o antes e o depois, o fluxo e como desfazer")
    }
}

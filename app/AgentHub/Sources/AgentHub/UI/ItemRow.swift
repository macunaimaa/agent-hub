import AppKit
import SwiftUI

/// Uma entrada da atividade. Dia e contexto aparecem nos cabeçalhos da lista.
struct ItemRow: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let entry: ActivityEntry
    var isSelected = false
    var isUpdated = false
    var isPending = false
    var onFocus: (() -> Void)? = nil
    var onOpen: () -> Void

    @State private var hovering = false

    private var item: HubItem { entry.item }
    private var project: HubProject { entry.project }

    private var threads: [AnnotationThread] {
        project.threads(for: item).filter { $0.estado != "arquivada" }
    }

    private var needsAttention: Bool {
        threads.contains { store.isUnread($0) || $0.estado == "na_fila" }
    }

    private var hasUnread: Bool { threads.contains { store.isUnread($0) } }

    var body: some View {
        Button(action: onOpen) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                if !isPending {
                    HStack(spacing: 4) {
                        if isUpdated {
                            Circle().fill(accent).frame(width: 5, height: 5)
                                .accessibilityLabel("Atualização")
                        }
                        if let time = entry.time {
                            Text(time).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                        }
                    }
                    .frame(width: 56, alignment: .leading)
                }
                VStack(alignment: .leading, spacing: 3) {
                    if let kind = item.kind {
                        HStack(spacing: 5) {
                            Image(systemName: kind.symbol).accessibilityHidden(true)
                            Text(item.id.hasPrefix("S:") || item.id.hasPrefix("V:") ? kind.label : item.id)
                        }
                        .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    }
                    Text(markdown(entry.title))
                        .font(.system(size: 14, weight: .medium))
                        .lineLimit(2)
                        .strikethrough(item.feito == true, color: .secondary)
                    if let detail = detailText {
                        Text(markdown(detail))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(isPending ? 2 : 1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !threads.isEmpty {
                    HStack(spacing: 3) {
                        if hasUnread { Circle().fill(accent).frame(width: 6, height: 6) }
                        Image(systemName: "bubble.left")
                        Text("\(threads.count)")
                    }
                    .font(.caption)
                    .foregroundStyle(needsAttention ? accent : Color.secondary)
                    .help(needsAttention ? "Comentário na fila do agente ou resposta não lida" : "Comentários")
                }
            }
            .padding(.vertical, 9)
            .padding(.horizontal, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .background(
            RoundedRectangle(cornerRadius: Theme.rowCorner, style: .continuous)
                .fill(isSelected ? accent.opacity(0.11) : (hovering ? Color.primary.opacity(0.04) : .clear))
        )
        .overlay(alignment: .bottom) {
            if !isSelected && !hovering {
                Rectangle().fill(Color.primary.opacity(0.07)).frame(height: 1).padding(.leading, 76)
            }
        }
        .onHover { hovering = $0 }
        .contextMenu {
            Button("Abrir") { onOpen() }
            if let onFocus { Button("Focar neste registro", action: onFocus) }
            Button("Abrir o arquivo no editor") {
                NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho).appendingPathComponent(item.arquivo))
            }
            if !(item.id.hasPrefix("S:") || item.id.hasPrefix("V:")) {
                Button("Copiar ID") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(item.id, forType: .string)
                }
            }
        }
    }

    private var detailText: String? {
        if entry.turn != nil {
            return item.campos["agente"].map { fieldLabel($0) } ?? firstLine(item.titulo)
        }
        let c = item.campos
        switch item.kind {
        case .decisao: return firstLine(c["decisão"] ?? c["contexto"])
        case .dado: return firstLine(c["valor"])
        case .duvida: return firstLine(item.resposta) ?? firstLine(c["impacto se errado"] ?? c["suposição adotada"])
        case .necessidade:
            let fields = [item.dono.map { "Responsável: \($0)" }, c["bloqueia"].map { "Bloqueia: \($0)" }]
            return fields.compactMap { $0 }.joined(separator: " · ")
        case .sessao: return firstLine(c["pedido"]) ?? c["agente"]
        case .viz: return item.arquivo
        case .none: return nil
        }
    }
}

/// Navegação por ↑/↓ na ordem visual da lista.
struct ArrowKeyNavigation<ID: Hashable>: ViewModifier {
    let ids: [ID]
    let selection: ID?
    var onMove: (ID) -> Void

    func body(content: Content) -> some View {
        content
            .focusable()
            .focusEffectDisabled()
            .onKeyPress(.downArrow) { move(1) }
            .onKeyPress(.upArrow) { move(-1) }
    }

    private func move(_ delta: Int) -> KeyPress.Result {
        guard !ids.isEmpty else { return .ignored }
        let index = selection.flatMap { ids.firstIndex(of: $0) }
        let next = index.map { min(max($0 + delta, 0), ids.count - 1) } ?? (delta > 0 ? 0 : ids.count - 1)
        onMove(ids[next])
        return .handled
    }
}

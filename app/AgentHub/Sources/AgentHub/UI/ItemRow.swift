import AppKit
import SwiftUI

/// Linha de item estilo Todoist: marcador colorido, título, linha de metadados e contagem de comentários.
struct ItemRow: View {
    @EnvironmentObject var store: HubStore
    let item: HubItem
    let project: HubProject
    var showsProject = false
    var isSelected = false
    var onOpen: () -> Void

    @State private var hovering = false

    private var threads: [AnnotationThread] {
        project.threads(for: item).filter { $0.estado != "arquivada" }
    }

    private var needsAttention: Bool {
        threads.contains { store.isUnread($0) || $0.estado == "na_fila" }
    }

    private var hasUnread: Bool { threads.contains { store.isUnread($0) } }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            KindMarker(kind: item.kind)
                .padding(.top, 1)
            VStack(alignment: .leading, spacing: 3) {
                Text(item.titulo.isEmpty ? item.arquivo : item.titulo)
                    .font(.system(size: 13.5))
                    .foregroundStyle(.primary)
                    .lineLimit(2)
                    .strikethrough(item.feito == true, color: .secondary)
                metaLine
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 4) {
                if showsProject { ProjectTag(name: project.nome) }
                if !threads.isEmpty {
                    HStack(spacing: 3) {
                        if hasUnread { Circle().fill(Theme.accent).frame(width: 6, height: 6) }
                        Image(systemName: "bubble.left")
                        Text("\(threads.count)")
                    }
                    .font(.caption)
                    .foregroundStyle(needsAttention ? Theme.accent : Color.secondary)
                    .help(needsAttention ? "Comentário na fila do agente ou resposta não lida" : "Comentários")
                }
            }
        }
        .padding(.vertical, 9)
        .padding(.horizontal, 10)
        .background(
            RoundedRectangle(cornerRadius: Theme.rowCorner, style: .continuous)
                .fill(isSelected ? Theme.accent.opacity(0.11) : (hovering ? Color.primary.opacity(0.04) : .clear))
        )
        .overlay(alignment: .bottom) {
            if !isSelected && !hovering {
                Rectangle().fill(Color.primary.opacity(0.07)).frame(height: 1).padding(.leading, 44)
            }
        }
        .contentShape(Rectangle())
        .onHover { hovering = $0 }
        .onTapGesture(perform: onOpen)
        .contextMenu {
            Button("Abrir") { onOpen() }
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

    private var metaLine: some View {
        HStack(spacing: 6) {
            if !(item.id.hasPrefix("S:") || item.id.hasPrefix("V:")) {
                Text(item.id).foregroundStyle(item.kind?.color ?? .secondary).fontWeight(.medium)
            } else {
                Text(item.kind?.singular ?? item.tipo).foregroundStyle(item.kind?.color ?? .secondary).fontWeight(.medium)
            }
            if let status = statusText {
                Text(status)
            }
            if let detail = detailText {
                Text(detail).lineLimit(1).truncationMode(.tail)
            }
        }
        .font(.system(size: 11.5))
        .foregroundStyle(.secondary)
    }

    private var statusText: String? {
        if item.feito == true { return "feito" }
        if let r = item.resposta, !r.isEmpty { return "respondida" }
        if item.kind == .duvida { return "aberta" }
        return item.status.isEmpty ? nil : item.status
    }

    /// Uma informação de apoio por tipo (o "descrição" da tarefa no Todoist).
    private var detailText: String? {
        let c = item.campos
        switch item.kind {
        case .decisao: return firstLine(c["decisão"] ?? c["contexto"])
        case .dado: return firstLine(c["valor"])
        case .duvida: return firstLine(c["suposição adotada"]).map { "suposição: \($0)" }
        case .necessidade:
            let parts = [c["dono"].map { "dono: \($0)" }, c["bloqueia"].map { "bloqueia: \($0)" }].compactMap { $0 }
            return parts.isEmpty ? nil : parts.joined(separator: " · ")
        case .sessao: return firstLine(c["pedido"]) ?? c["agente"]
        case .viz: return item.arquivo
        case .none: return nil
        }
    }
}

/// Navegação por ↑/↓ numa lista de IDs (Return abre o inspetor via `onOpen`).
struct ArrowKeyNavigation: ViewModifier {
    let ids: [String]
    @Binding var selection: String?
    var onMove: (String) -> Void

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

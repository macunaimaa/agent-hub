import AppKit
import SwiftUI

/// Caixa de entrada de todas as threads: perguntas na fila, respostas dos agentes, dúvidas para depois.
struct ConversasView: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    @Binding var filter: Filter
    @Binding var position: HubLocation?
    var open: (HubLocation) -> Void

    enum Filter: String, CaseIterable, Identifiable {
        case todas, naoLidas, naFila, respondidas, paraDepois
        var id: String { rawValue }
        var label: String {
            switch self {
            case .todas: return "Todas"
            case .naoLidas: return "Não lidas"
            case .naFila: return "Na fila do agente"
            case .respondidas: return "Respondidas"
            case .paraDepois: return "Para depois"
            }
        }
    }

    private func accepts(_ thread: AnnotationThread) -> Bool { count(filter, thread) }

    var body: some View {
        let rows = store.allThreads.filter { accepts($0.thread) }
        ScrollView {
            ReadingColumn {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ViewTitle(title: "Conversas",
                              subtitle: "Seus comentários e as respostas dos agentes, de todos os projetos.")
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(Filter.allCases) { f in
                                let selected = filter == f
                                Button {
                                    withAnimation(.snappy) { filter = f }
                                } label: {
                                    HStack(spacing: 5) {
                                        Text(f.label)
                                        let n = store.allThreads.filter { count(f, $0.thread) }.count
                                        if n > 0 { Text("\(n)").foregroundStyle(.secondary).monospacedDigit() }
                                    }
                                    .font(.system(size: 12, weight: selected ? .semibold : .regular))
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 5)
                                    .glassCapsule(tint: selected ? accent : nil)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.vertical, 2)
                        .glassGroup(spacing: 6)
                    }
                    .padding(.top, 16)
                    .padding(.bottom, 8)

                    if rows.isEmpty {
                        EmptyHint(symbol: "bubble.left.and.bubble.right", title: "Nada aqui",
                                  message: "Comente qualquer item ou trecho de visualização. \u{201C}Perguntar ao agente\u{201D} entra na próxima conversa do projeto, e a resposta aparece aqui.")
                    }
                    ForEach(rows, id: \.thread.id) { row in
                        ConversationRow(project: row.project, thread: row.thread,
                                        isSelected: isSelected(row.project, row.thread)) {
                            if let project = store.project(named: row.project) {
                                open(HubLocation(project: project, thread: row.thread,
                                                 messageID: row.thread.respostas.last?.id))
                            }
                        }
                        .id(HubLocation(project: row.project, threadID: row.thread.id))
                    }
                }
                .scrollTargetLayout()
                .padding(.bottom, 40)
            }
        }
        .scrollPosition(id: $position, anchor: .top)
        .navigationTitle("Conversas")
    }

    private func count(_ f: Filter, _ thread: AnnotationThread) -> Bool {
        switch f {
        case .todas: return thread.estado != "arquivada"
        case .naoLidas: return store.isUnread(thread)
        case .naFila: return thread.estado == "na_fila"
        case .respondidas: return thread.estado == "respondida"
        case .paraDepois: return thread.estado == "para_depois"
        }
    }

    private func isSelected(_ project: String, _ thread: AnnotationThread) -> Bool {
        guard store.selectedProjectName == project else { return false }
        return store.selectedItemID == itemID(for: thread, in: project)
    }

    /// Converte o alvo da anotação no ID do item do feed (D-004, S:x.md, V:x.html); nil = nota do projeto.
    private func itemID(for thread: AnnotationThread, in projectName: String) -> String? {
        guard let alvo = thread.alvo, let project = store.project(named: projectName) else { return nil }
        return project.itens.first(where: { alvo.matches($0) })?.id
    }
}

private struct ConversationRow: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let project: String
    let thread: AnnotationThread
    let isSelected: Bool
    var onOpen: () -> Void

    @State private var hovering = false

    var body: some View {
        let last = thread.respostas.last
        let unread = store.isUnread(thread)
        HStack(alignment: .top, spacing: 12) {
            ZStack(alignment: .topTrailing) {
                Avatar(autor: last?.autor ?? thread.autor)
                if unread {
                    Circle().fill(accent).frame(width: 8, height: 8).offset(x: 2, y: -2)
                }
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(thread.texto ?? "")
                        .font(.system(size: 13.5, weight: unread ? .semibold : .regular))
                        .lineLimit(2)
                }
                if let last {
                    Text("\(authorLabel(last.autor)): \(last.texto ?? "")")
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                HStack(spacing: 6) {
                    if let kind = thread.kind {
                        Image(systemName: kind.symbol).foregroundStyle(kind.color)
                    }
                    Text(targetLabel(thread.alvo)).lineLimit(1).truncationMode(.middle)
                    Text(relative(thread.ultimaT ?? thread.t)).foregroundStyle(.tertiary)
                }
                .font(.system(size: 11.5))
                .foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 6) {
                ProjectTag(name: project)
                if thread.estado != "nota" {
                    Pill(text: thread.estadoLabel, color: estadoColor(thread.estado))
                }
            }
        }
        .padding(.vertical, 10)
        .padding(.horizontal, 10)
        .background(
            RoundedRectangle(cornerRadius: Theme.rowCorner, style: .continuous)
                .fill(isSelected ? accent.opacity(0.11) : (hovering ? Color.primary.opacity(0.04) : .clear))
        )
        .overlay(alignment: .bottom) {
            if !isSelected && !hovering {
                Rectangle().fill(Color.primary.opacity(0.07)).frame(height: 1).padding(.leading, 48)
            }
        }
        .contentShape(Rectangle())
        .onHover { hovering = $0 }
        .onTapGesture(perform: onOpen)
        .contextMenu {
            Button("Copiar texto") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(thread.texto ?? "", forType: .string)
            }
            if thread.estado == "para_depois" {
                Button("Enviar ao agente") { Task { await store.promote(threadID: thread.id, project: project) } }
            }
            if thread.estado != "arquivada" {
                Button("Arquivar") { Task { await store.archive(threadID: thread.id, project: project) } }
            }
        }
    }
}

import AppKit
import SwiftUI

/// Todas as threads de todos os projetos: dúvidas para depois, perguntas na fila e respostas dos agentes.
struct ParaDepoisView: View {
    @EnvironmentObject var store: HubStore
    @State private var filter: Filter = .todas
    @State private var selection: String?

    enum Filter: String, CaseIterable, Identifiable {
        case todas, naFila, respondidas, paraDepois
        var id: String { rawValue }
        var label: String {
            switch self {
            case .todas: return "Todas"
            case .naFila: return "Na fila"
            case .respondidas: return "Respondidas"
            case .paraDepois: return "Para depois"
            }
        }
        func accepts(_ estado: String) -> Bool {
            switch self {
            case .todas: return estado != "arquivada"
            case .naFila: return estado == "na_fila"
            case .respondidas: return estado == "respondida"
            case .paraDepois: return estado == "para_depois"
            }
        }
    }

    private var rows: [(project: String, thread: AnnotationThread)] {
        store.allThreads.filter { filter.accepts($0.thread.estado) }
    }

    var body: some View {
        VStack(spacing: 0) {
            Picker("Filtro", selection: $filter) {
                ForEach(Filter.allCases) { f in Text(f.label).tag(f) }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .padding(.horizontal, 12)
            .padding(.vertical, 8)

            if rows.isEmpty {
                ContentUnavailableView("Nada aqui", systemImage: "tray",
                                       description: Text("Comentários, dúvidas para depois e respostas dos agentes aparecem aqui."))
            } else {
                List(selection: $selection) {
                    ForEach(rows, id: \.thread.id) { row in
                        ThreadRow(project: row.project, thread: row.thread)
                            .tag(row.thread.id)
                    }
                }
            }
        }
        .navigationTitle("Para depois e conversas")
        .onChange(of: selection) { _, id in
            guard let id, let row = rows.first(where: { $0.thread.id == id }) else { return }
            store.select(project: row.project, itemID: itemID(for: row.thread, in: row.project))
        }
    }

    /// Converte o alvo da anotação no ID do item do feed (D-004, S:x.md, V:x.html).
    private func itemID(for thread: AnnotationThread, in projectName: String) -> String? {
        guard let alvo = thread.alvo,
              let project = store.projects.first(where: { $0.nome == projectName }) else { return nil }
        return project.itens.first(where: { alvo.matches($0) })?.id
    }
}

private struct ThreadRow: View {
    @EnvironmentObject var store: HubStore
    let project: String
    let thread: AnnotationThread

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                if store.isUnread(thread) {
                    Circle().fill(Color.accentColor).frame(width: 7, height: 7)
                        .help("Resposta não lida")
                }
                Text(project).font(.caption.weight(.semibold))
                Text(targetLabel(thread.alvo))
                    .font(.system(.caption, design: .monospaced))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer()
                EstadoCapsule(thread: thread)
            }
            Text(thread.texto ?? "")
                .lineLimit(3)
            if let last = thread.respostas.last {
                Text("\(authorLabel(last.autor)): \(last.texto ?? "")")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
            HStack {
                Text(relative(thread.ultimaT ?? thread.t))
                    .font(.caption)
                    .foregroundStyle(.tertiary)
                Spacer()
                Button("Copiar") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(thread.texto ?? "", forType: .string)
                }
                .buttonStyle(.link)
                .font(.caption)
            }
        }
        .padding(.vertical, 3)
    }
}

import SwiftUI

/// Folha para comentar um trecho selecionado numa visualização.
struct VizCommentSheet: View {
    let selection: VizSelection
    var onSave: (AnnotationKind, String) -> Void
    var onCancel: () -> Void

    @State private var kind: AnnotationKind = .comentario
    @State private var text: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Comentar trecho")
                .font(.headline)
            Text("\u{201C}\(selection.exato)\u{201D}")
                .italic()
                .foregroundStyle(.secondary)
                .lineLimit(4)
                .textSelection(.enabled)
            Picker("Tipo", selection: $kind) {
                ForEach(AnnotationKind.allCases) { option in
                    Text(option.label).tag(option)
                }
            }
            .pickerStyle(.menu)
            .fixedSize()
            TextEditor(text: $text)
                .font(.body)
                .frame(minHeight: 90)
                .overlay(
                    RoundedRectangle(cornerRadius: 6)
                        .stroke(Color.secondary.opacity(0.3))
                )
            HStack {
                Spacer()
                Button("Cancelar") {
                    onCancel()
                }
                .keyboardShortcut(.cancelAction)
                Button("Salvar") {
                    onSave(kind, text.trimmingCharacters(in: .whitespacesAndNewlines))
                }
                .keyboardShortcut(.defaultAction)
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(20)
        .frame(width: 440)
    }
}

/// Painel da visualização: HTML em cima, threads do item embaixo.
struct VizPane: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject
    let item: HubItem          // tipo viz, item.caminho = caminho absoluto, item.arquivo = "viz/x.html"

    @State private var pendingSelection: VizSelection?
    @State private var showComment = false
    @State private var highlightedThreadID: String?

    private var fileURL: URL? {
        item.caminho.map { URL(fileURLWithPath: $0) }
    }

    /// Marcas das anotações de viz deste arquivo (threads arquivadas não aparecem no HTML).
    private var highlights: [VizHighlight] {
        project.anotacoes.compactMap { thread -> VizHighlight? in
            guard thread.estado != "arquivada",
                  let alvo = thread.alvo,
                  alvo.tipo == "viz",
                  alvo.arquivo == item.arquivo,
                  let exato = alvo.exato,
                  !exato.isEmpty else { return nil }
            return VizHighlight(
                id: thread.id,
                exato: exato,
                prefixo: alvo.prefixo ?? "",
                sufixo: alvo.sufixo ?? "",
                estado: thread.estado
            )
        }
    }

    var body: some View {
        VSplitView {
            if let url = fileURL {
                VizWebView(
                    fileURL: url,
                    readAccessURL: URL(fileURLWithPath: project.caminho, isDirectory: true),
                    highlights: highlights,
                    onSelection: { selection in
                        pendingSelection = selection
                        showComment = true
                    },
                    onHighlightClick: { threadID in
                        highlightedThreadID = threadID
                    }
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .frame(minHeight: 240)
            } else {
                Text("Arquivo da visualização não encontrado.")
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            ThreadsPanel(item: item, highlightedThreadID: highlightedThreadID)
                .frame(minHeight: 220, idealHeight: 300)
        }
        .sheet(isPresented: $showComment) {
            if let selection = pendingSelection {
                VizCommentSheet(
                    selection: selection,
                    onSave: { kind, text in
                        showComment = false
                        let target = AnnotationTarget.viz(
                            arquivo: item.arquivo,
                            exato: selection.exato,
                            prefixo: selection.prefixo,
                            sufixo: selection.sufixo
                        )
                        Task {
                            _ = await store.annotate(kind: kind, text: text, target: target, project: project.nome)
                        }
                    },
                    onCancel: {
                        showComment = false
                    }
                )
            }
        }
    }
}

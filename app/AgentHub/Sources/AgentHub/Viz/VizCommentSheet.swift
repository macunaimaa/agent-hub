import AppKit
import SwiftUI

/// Folha para comentar um trecho selecionado numa visualização.
struct VizCommentSheet: View {
    let selection: VizSelection
    var onSave: (AnnotationKind, String) -> Void
    var onCancel: () -> Void

    @State private var kind: AnnotationKind = .comentario
    @State private var text: String = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Comentar trecho").font(.headline)
            HStack(spacing: 8) {
                RoundedRectangle(cornerRadius: 1.5).fill(Color.teal).frame(width: 3)
                Text(selection.exato)
                    .italic()
                    .foregroundStyle(.secondary)
                    .lineLimit(5)
                    .textSelection(.enabled)
            }
            .fixedSize(horizontal: false, vertical: true)

            TextField("Seu comentário ou pergunta", text: $text, axis: .vertical)
                .textFieldStyle(.plain)
                .font(.system(size: 14))
                .lineLimit(3...10)
                .focused($focused)
                .padding(10)
                .glassSurface(cornerRadius: 12)

            HStack(spacing: 6) {
                ForEach([AnnotationKind.comentario, .perguntarAgente, .duvidaDepois, .naoEntendi]) { k in
                    let selected = kind == k
                    Button { kind = k } label: {
                        Label(k.label, systemImage: k.symbol)
                            .font(.system(size: 11.5, weight: selected ? .semibold : .regular))
                            .foregroundStyle(selected ? k.color : .secondary)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .glassCapsule(tint: selected ? k.color : nil)
                    }
                    .buttonStyle(.plain)
                }
            }
            .glassGroup(spacing: 6)

            HStack {
                if kind == .perguntarAgente {
                    Text("A próxima conversa do agente neste projeto recebe a pergunta.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button("Cancelar", action: onCancel)
                    .keyboardShortcut(.cancelAction)
                    .secondaryButton()
                Button("Salvar") {
                    onSave(kind, text.trimmingCharacters(in: .whitespacesAndNewlines))
                }
                .keyboardShortcut(.return, modifiers: .command)
                .primaryButton()
                .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20)
        .frame(width: 500)
        .onAppear { focused = true }
    }
}

/// Visualização HTML ocupando a área de conteúdo. Os comentários ficam no inspetor ao lado.
struct VizReader: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject
    let item: HubItem          // tipo viz, item.caminho = caminho absoluto, item.arquivo = "viz/x.html"
    var fragment: String? = nil
    var backTitle = "Voltar"
    var onInspect: () -> Void = {}
    var openPage: (HubLocation) -> Void
    var onClose: () -> Void

    @State private var pendingSelection: VizSelection?

    private var fileURL: URL? { item.caminho.map { URL(fileURLWithPath: $0) } }

    /// Marcas das anotações de viz deste arquivo (threads arquivadas não aparecem no HTML).
    private var highlights: [VizHighlight] {
        project.anotacoes.compactMap { thread -> VizHighlight? in
            guard thread.estado != "arquivada",
                  let alvo = thread.alvo,
                  alvo.tipo == "viz",
                  alvo.arquivo == item.arquivo,
                  let exato = alvo.exato,
                  !exato.isEmpty else { return nil }
            return VizHighlight(id: thread.id, exato: exato, prefixo: alvo.prefixo ?? "",
                                sufixo: alvo.sufixo ?? "", estado: thread.estado)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            bar
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
            if let url = fileURL {
                VizWebView(
                    fileURL: url,
                    readAccessURL: URL(fileURLWithPath: project.caminho, isDirectory: true),
                    fragment: fragment, highlights: highlights,
                    onSelection: { pendingSelection = $0 },
                    onHighlightClick: { store.focusedThreadID = $0; onInspect() },
                    followPage: { url in
                        guard let page = project.htmlPage(at: url) else { return false }
                        openPage(HubLocation(project: project.nome, itemID: page.id, fragment: URLComponents(url: url, resolvingAgainstBaseURL: false)?.fragment))
                        return true
                    }
                )
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .padding([.horizontal, .bottom], 10)
            } else {
                EmptyHint(symbol: "questionmark.folder", title: "Arquivo não encontrado",
                          message: "A visualização \(item.arquivo) não existe mais na pasta do projeto.")
                Spacer()
            }
        }
        .navigationTitle(item.titulo.isEmpty ? item.arquivo : item.titulo)
        .sheet(item: Binding(get: { pendingSelection.map(IdentifiedSelection.init) },
                             set: { pendingSelection = $0?.selection })) { wrapped in
            VizCommentSheet(
                selection: wrapped.selection,
                onSave: { kind, text in
                    let selection = wrapped.selection
                    pendingSelection = nil
                    let target = AnnotationTarget.viz(arquivo: item.arquivo, exato: selection.exato,
                                                      prefixo: selection.prefixo, sufixo: selection.sufixo)
                    Task { _ = await store.annotate(kind: kind, text: text, target: target, project: project.nome) }
                },
                onCancel: { pendingSelection = nil }
            )
        }
    }

    /// Barra flutuante de vidro sobre o HTML.
    private var bar: some View {
        HStack(spacing: 10) {
            Button(action: onClose) {
                Label(backTitle, systemImage: "chevron.left")
            }
            .secondaryButton()
            .help("Voltar à lista (Esc)")
            VStack(alignment: .leading, spacing: 1) {
                Text(item.titulo.isEmpty ? item.arquivo : item.titulo)
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                Text("Selecione um trecho e clique em Comentar")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer()
            if let url = fileURL { OpenHTMLMenu(url: url) }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .glassSurface(cornerRadius: 18)
        .glassGroup()
    }
}

private struct IdentifiedSelection: Identifiable {
    let selection: VizSelection
    var id: String { selection.exato + "|" + selection.prefixo + "|" + selection.sufixo }
}

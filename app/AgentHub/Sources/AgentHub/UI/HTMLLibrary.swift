import AppKit
import SwiftUI
import UniformTypeIdentifiers

extension HubProject {
    func htmlPage(at url: URL) -> HubItem? {
        let path = url.standardizedFileURL.path
        return itens.first { page in
            page.kind == .viz && page.caminho.map { URL(fileURLWithPath: $0).standardizedFileURL.path } == path
        }
    }
}

struct HTMLLibrary: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject
    @Binding var filter: String?
    @Binding var position: String?
    var open: (HubItem) -> Void
    @State private var importing = false

    var body: some View {
        let pages = project.itens.filter { $0.kind == .viz }.sorted {
            ($0.mtime ?? $0.data, $0.arquivo) > ($1.mtime ?? $1.data, $1.arquivo)
        }
        let query = (filter ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let matches = pages.filter {
            query.isEmpty || ($0.titulo + " " + $0.arquivo).localizedStandardContains(query)
        }
        VStack(spacing: 0) {
            ReadingColumn {
                VStack(alignment: .leading, spacing: 12) {
                    ViewTitle(title: "Arquivos HTML", subtitle: store.projectTag(project.nome)) {
                        Button(action: pickImport) {
                            Label(importing ? "Importando…" : "Importar…", systemImage: "square.and.arrow.down")
                        }
                        .secondaryButton()
                        .disabled(importing)
                    }
                    if !pages.isEmpty {
                        HStack {
                            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                            TextField("Filtrar por título ou arquivo", text: Binding(
                                get: { filter ?? "" }, set: { filter = $0 }
                            )).textFieldStyle(.plain)
                            Text(plural(matches.count, "página", "páginas"))
                                .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                        }
                        .padding(8)
                        .background(.background.opacity(0.75), in: RoundedRectangle(cornerRadius: 7))
                    }
                }
                .padding(.bottom, 14)
            }
            Divider()
            ScrollView {
                ReadingColumn {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        if matches.isEmpty {
                            EmptyHint(symbol: "doc.richtext", title: pages.isEmpty ? "Nenhum HTML neste projeto" : "Nenhuma página encontrada",
                                      message: pages.isEmpty ? "Importe uma página ou peça ao agente para salvar o HTML em viz/ neste projeto." : "Tente outra parte do título ou do nome do arquivo.")
                        }
                        ForEach(matches) { page in
                            HStack(spacing: 10) {
                                Button { open(page) } label: {
                                    HStack(spacing: 12) {
                                        KindMarker(kind: .viz, size: 30)
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(page.titulo).font(.headline).lineLimit(2)
                                            Text(page.arquivo).font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(2)
                                        }
                                        Spacer(minLength: 3)
                                        Text(formatDay(String((page.mtime ?? page.data).prefix(10))))
                                            .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                                    }
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(HighlightOnHover())
                                if let path = page.caminho {
                                    OpenHTMLMenu(url: URL(fileURLWithPath: path))
                                }
                            }
                            .padding(.vertical, 7)
                            .id(page.id)
                            Divider()
                        }
                    }
                    .scrollTargetLayout()
                }
            }
            .scrollPosition(id: $position, anchor: .top)
        }
    }

    private func pickImport() {
        let picker = NSOpenPanel()
        picker.title = "Importar HTML em " + store.displayName(project.nome)
        picker.message = "Escolha uma página HTML ou a pasta de uma publicação com suas imagens, estilos e scripts. A pasta selecionada será copiada para o projeto."
        picker.allowedContentTypes = [.html]
        picker.canChooseDirectories = true
        picker.canChooseFiles = true
        picker.prompt = "Importar"
        let name = project.nome
        picker.selectURL { url in
            importing = true
            Task {
                defer { importing = false }
                do {
                    try await store.cli.importHTML(project: name, source: url)
                    filter = nil
                    await store.reload()
                } catch { store.lastError = error.localizedDescription }
            }
        }
    }
}

struct OpenHTMLMenu: View {
    @EnvironmentObject var store: HubStore
    let url: URL

    var body: some View {
        Menu {
            Button("Abrir no aplicativo padrão") {
                if !NSWorkspace.shared.open(url) { store.lastError = "O macOS não conseguiu abrir " + url.lastPathComponent }
            }
            Button("Escolher aplicativo…", action: chooseApplication)
            Divider()
            Button("Mostrar no Finder") { NSWorkspace.shared.activateFileViewerSelecting([url]) }
        } label: {
            Label("Abrir com", systemImage: "arrow.up.forward.app").labelStyle(.titleAndIcon)
        }
        .fixedSize()
        .accessibilityLabel("Abrir com")
        .help("Abrir " + url.lastPathComponent + " em outro aplicativo")
    }

    private func chooseApplication() {
        let panel = NSOpenPanel()
        panel.title = "Escolher aplicativo para " + url.lastPathComponent
        panel.directoryURL = URL(fileURLWithPath: "/Applications", isDirectory: true)
        panel.allowedContentTypes = [.applicationBundle]
        panel.prompt = "Abrir"
        panel.selectURL { application in
            NSWorkspace.shared.open([url], withApplicationAt: application, configuration: .init()) { _, error in
                if let error { Task { @MainActor in store.lastError = error.localizedDescription } }
            }
        }
    }
}

private extension NSOpenPanel {
    func selectURL(_ select: @escaping (URL) -> Void) {
        let finish: (NSApplication.ModalResponse) -> Void = { response in
            if response == .OK, let url = self.url { select(url) }
        }
        if let window = NSApp.keyWindow { beginSheetModal(for: window, completionHandler: finish) }
        else { begin(completionHandler: finish) }
    }
}

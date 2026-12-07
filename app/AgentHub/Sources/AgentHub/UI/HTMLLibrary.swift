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

enum LibraryLayout: String {
    case grid, list
}

/// Biblioteca de páginas HTML do projeto: galeria com foto de cada página, agrupada por época.
struct HTMLLibrary: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let project: HubProject
    @Binding var filter: String?
    @Binding var position: String?
    var open: (HubItem) -> Void
    var openDecision: (HubItem) -> Void
    @AppStorage("hub.library.layout") private var layout = LibraryLayout.grid
    @State private var importing = false

    private struct Entry: Identifiable {
        let page: HubItem
        let date: Date?
        let link: (decision: HubItem, isExplanation: Bool)?
        var id: String { page.id }
    }

    private struct Group: Identifiable {
        let title: String
        var entries: [Entry]
        var id: String { title }
    }

    private var entries: [Entry] {
        project.itens.filter { $0.kind == .viz }
            .map { Entry(page: $0, date: Fmt.date($0.mtime) ?? Fmt.date($0.data + "T00:00:00"), link: project.decision(explainedBy: $0)) }
            .sorted { ($0.page.mtime ?? $0.page.data, $0.page.arquivo) > ($1.page.mtime ?? $1.page.data, $1.page.arquivo) }
    }

    private func matches(_ entry: Entry, _ query: String) -> Bool {
        let decision = entry.link?.decision
        let haystack = [entry.page.titulo, entry.page.arquivo, decision?.id, decision?.titulo, decision?.summary]
            .compactMap { $0 }.joined(separator: " ")
        return haystack.localizedStandardContains(query)
    }

    private func groups(_ entries: [Entry]) -> [Group] {
        var result: [Group] = []
        let now = Date()
        for entry in entries {
            let title = Self.groupTitle(for: entry.date, now: now)
            if result.last?.title == title { result[result.count - 1].entries.append(entry) }
            else { result.append(Group(title: title, entries: [entry])) }
        }
        return result
    }

    private static let monthFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "pt_BR")
        f.dateFormat = "LLLL 'de' yyyy"
        return f
    }()

    private static func groupTitle(for date: Date?, now: Date) -> String {
        guard let date else { return "Sem data" }
        let calendar = Calendar.current
        if calendar.isDate(date, inSameDayAs: now) { return "Hoje" }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: now)).day ?? 0
        if (1..<7).contains(days) { return "Esta semana" }
        if calendar.isDate(date, equalTo: now, toGranularity: .month) { return "Este mês" }
        let month = monthFormatter.string(from: date)
        return month.prefix(1).uppercased() + month.dropFirst()
    }

    var body: some View {
        let all = entries
        let query = (filter ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let shown = query.isEmpty ? all : all.filter { matches($0, query) }
        VStack(spacing: 0) {
            GalleryColumn {
                VStack(alignment: .leading, spacing: 12) {
                    ViewTitle(title: "Arquivos HTML", subtitle: store.projectTag(project.nome)) {
                        HStack(spacing: 12) {
                            if !all.isEmpty { layoutPicker }
                            Button(action: pickImport) {
                                Label(importing ? "Importando…" : "Importar…", systemImage: "square.and.arrow.down")
                            }
                            .secondaryButton()
                            .disabled(importing)
                        }
                    }
                    if !all.isEmpty {
                        HStack {
                            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                            TextField("Filtrar por título, arquivo ou decisão", text: Binding(
                                get: { filter ?? "" }, set: { filter = $0 }
                            )).textFieldStyle(.plain)
                            Text(plural(shown.count, "página", "páginas"))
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
                GalleryColumn {
                    if shown.isEmpty {
                        EmptyHint(symbol: "doc.richtext", title: all.isEmpty ? "Nenhum HTML neste projeto" : "Nenhuma página encontrada",
                                  message: all.isEmpty ? "Importe uma página ou peça ao agente para salvar o HTML em viz/ neste projeto." : "Tente outra parte do título, do arquivo ou do ID da decisão.")
                    }
                    LazyVStack(alignment: .leading, spacing: 28) {
                        ForEach(groups(shown)) { group in
                            VStack(alignment: .leading, spacing: 12) {
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text(group.title).font(.system(size: 18, weight: .bold, design: .serif))
                                        .accessibilityAddTraits(.isHeader)
                                    Text("\(group.entries.count)").font(.system(size: 12.5, weight: .medium).monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                                if layout == .grid {
                                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 250, maximum: 340), spacing: 18, alignment: .top)],
                                              alignment: .leading, spacing: 18) {
                                        ForEach(group.entries) { entry in card(entry, grid: true) }
                                    }
                                    .scrollTargetLayout()
                                } else {
                                    LazyVStack(spacing: 8) {
                                        ForEach(group.entries) { entry in card(entry, grid: false) }
                                    }
                                    .scrollTargetLayout()
                                }
                            }
                        }
                    }
                    .padding(.top, 20).padding(.bottom, 40)
                    .animation(Motion.pick(Motion.spring, reduce: reduceMotion), value: layout)
                }
            }
            .scrollPosition(id: $position, anchor: .top)
        }
    }

    private func card(_ entry: Entry, grid: Bool) -> some View {
        PageCard(project: project, page: entry.page, link: entry.link, grid: grid,
                 open: { open(entry.page) }, openDecision: openDecision)
    }

    private var layoutPicker: some View {
        Picker("Exibição", selection: $layout) {
            Image(systemName: "square.grid.2x2").tag(LibraryLayout.grid).help("Galeria")
            Image(systemName: "list.bullet").tag(LibraryLayout.list).help("Lista")
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .frame(width: 84)
        .accessibilityLabel("Exibição")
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

/// Coluna mais larga que a de leitura: a galeria precisa de espaço para três cartões por linha.
private struct GalleryColumn<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        content()
            .frame(maxWidth: 1180, alignment: .leading)
            .padding(.horizontal, 28)
            .frame(maxWidth: .infinity)
    }
}

/// Um HTML da biblioteca, como cartão da galeria (miniatura em cima) ou linha da lista (miniatura à esquerda).
private struct PageCard: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.colorScheme) private var scheme
    let project: HubProject
    let page: HubItem
    let link: (decision: HubItem, isExplanation: Bool)?
    let grid: Bool
    var open: () -> Void
    var openDecision: (HubItem) -> Void
    @State private var hovering = false

    private var fileURL: URL? { page.caminho.map { URL(fileURLWithPath: $0) } }
    private var readAccess: URL { URL(fileURLWithPath: project.caminho, isDirectory: true) }
    private var isExplanation: Bool { link?.isExplanation == true }
    private var tint: Color { isExplanation ? Theme.explanationFill : store.color(for: project.nome) }

    /// Página de explicação leva o nome da decisão; as outras, o título da própria página.
    private var title: String {
        if isExplanation, let decision = link?.decision, !decision.titulo.isEmpty { return decision.titulo }
        return page.titulo.isEmpty ? page.arquivo : page.titulo
    }

    private var subtitle: String {
        if isExplanation, let summary = link?.decision.summary { return summary }
        return page.arquivo
    }

    var body: some View {
        Group {
            if grid { gridBody } else { listBody }
        }
        .background(scheme == .dark ? Color.white.opacity(hovering ? 0.075 : 0.045) : Color.white.opacity(hovering ? 0.95 : 0.78),
                    in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous)
            .strokeBorder(isExplanation ? tint.opacity(hovering ? 0.8 : 0.5) : Color.primary.opacity(hovering ? 0.22 : 0.10), lineWidth: isExplanation ? 1.5 : 1))
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .shadow(color: .black.opacity(hovering ? 0.16 : 0.05), radius: hovering ? 12 : 4, y: hovering ? 6 : 2)
        .onHover { hovering = $0 }
        .animation(Motion.snappy, value: hovering)
        .accessibilityElement(children: .contain)
    }

    private var gridBody: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button(action: open) {
                VStack(alignment: .leading, spacing: 0) {
                    thumbnail
                    VStack(alignment: .leading, spacing: 4) {
                        Text(title).font(.system(size: 14.5, weight: .semibold)).foregroundStyle(.primary)
                            .lineLimit(2).multilineTextAlignment(.leading)
                        subtitleText.lineLimit(2)
                    }
                    .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title)
            VStack(alignment: .leading, spacing: 8) {
                chips
                HStack(spacing: 6) {
                    Circle().fill(store.color(for: project.nome)).frame(width: 8, height: 8)
                    Text(dateText).font(.system(size: 12).monospacedDigit()).foregroundStyle(.secondary)
                    Spacer(minLength: 4)
                    if let url = fileURL { OpenHTMLMenu(url: url, compact: true) }
                }
            }
            .padding(.horizontal, 12).padding(.bottom, 10)
        }
    }

    private var listBody: some View {
        HStack(alignment: .center, spacing: 14) {
            Button(action: open) {
                HStack(alignment: .center, spacing: 14) {
                    thumbnail.frame(width: 132).clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    VStack(alignment: .leading, spacing: 4) {
                        if isExplanation, let decision = link?.decision {
                            Label("Explicação de " + decision.id, systemImage: "doc.richtext")
                                .font(.system(size: 11.5, weight: .bold)).foregroundStyle(Theme.explanationFill)
                        }
                        Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(.primary)
                            .lineLimit(2).multilineTextAlignment(.leading)
                        subtitleText.lineLimit(2)
                        chips
                    }
                    Spacer(minLength: 8)
                    Text(dateText).font(.system(size: 12.5).monospacedDigit()).foregroundStyle(.secondary)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title)
            if let url = fileURL { OpenHTMLMenu(url: url) }
        }
        .padding(10)
    }

    private var thumbnail: some View {
        PageThumbnail(file: fileURL, readAccess: readAccess)
            .overlay(alignment: .top) { Rectangle().fill(tint).frame(height: 3) }
            .overlay(alignment: .bottomLeading) {
                if grid, isExplanation, let decision = link?.decision {
                    Label("Explicação de " + decision.id, systemImage: "doc.richtext")
                        .font(.system(size: 11.5, weight: .bold))
                        .foregroundStyle(Color.white)
                        .padding(.horizontal, 9).padding(.vertical, 4)
                        .background(Theme.explanationFill, in: Capsule())
                        .overlay(Capsule().strokeBorder(Color.white.opacity(0.35), lineWidth: 1))
                        .padding(8)
                }
            }
    }

    private var subtitleText: some View {
        Group {
            if isExplanation, link?.decision.summary != nil {
                Text(subtitle).font(.system(size: 13)).foregroundStyle(Theme.body2)
            } else {
                Text(subtitle).font(.system(size: 11.5, design: .monospaced)).foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder
    private var chips: some View {
        if let decision = link?.decision {
            FlowLayout(spacing: 6, lineSpacing: 6) {
                RecordChip(kind: .decisao, label: decision.id) { openDecision(decision) }
                if let state = store.state(of: decision, in: project.nome) { StateBadge(state: state, compact: true) }
            }
        }
    }

    private var dateText: String { formatDay(String((page.mtime ?? page.data).prefix(10))) }
}

struct OpenHTMLMenu: View {
    @EnvironmentObject var store: HubStore
    let url: URL
    var compact = false

    var body: some View {
        Menu {
            Button("Abrir no aplicativo padrão") {
                if !NSWorkspace.shared.open(url) { store.lastError = "O macOS não conseguiu abrir " + url.lastPathComponent }
            }
            Button("Escolher aplicativo…", action: chooseApplication)
            Divider()
            Button("Mostrar no Finder") { NSWorkspace.shared.activateFileViewerSelecting([url]) }
        } label: {
            if compact {
                Label("Abrir com", systemImage: "arrow.up.forward.app").labelStyle(.iconOnly)
            } else {
                Label("Abrir com", systemImage: "arrow.up.forward.app").labelStyle(.titleAndIcon)
            }
        }
        .menuStyle(.borderlessButton)
        .menuIndicator(compact ? .hidden : .visible)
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

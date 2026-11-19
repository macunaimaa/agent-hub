import SwiftUI

struct FeedView: View {
    @EnvironmentObject var store: HubStore

    var body: some View {
        Group {
            if let project = store.selectedProject {
                VStack(spacing: 0) {
                    AgoraHeader(project: project)
                    Divider()
                    filterBar
                    feed
                }
                .navigationTitle(project.nome)
            } else {
                ContentUnavailableView("Nenhum projeto", systemImage: "folder",
                                       description: Text("Crie um projeto com `hub adotar <nome>` numa pasta de trabalho."))
            }
        }
        .searchable(text: $store.searchText, placement: .toolbar, prompt: "Buscar no projeto")
    }

    private var filterBar: some View {
        ViewThatFits(in: .horizontal) {
            kindPicker.pickerStyle(.segmented)
            kindPicker.pickerStyle(.menu).fixedSize()
        }
        .labelsHidden()
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    private var kindPicker: some View {
        Picker("Tipo", selection: $store.kindFilter) {
            Text("Tudo").tag(ItemKind?.none)
            ForEach(ItemKind.allCases) { kind in
                Text(kind.label).tag(ItemKind?.some(kind))
            }
        }
    }

    @ViewBuilder
    private var feed: some View {
        let items = store.feedItems
        if items.isEmpty {
            ContentUnavailableView(store.searchText.isEmpty ? "Nada registrado ainda" : "Nada encontrado",
                                   systemImage: "tray")
        } else {
            ScrollViewReader { proxy in
                List(selection: $store.selectedItemID) {
                    ForEach(groupByDay(items), id: \.day) { group in
                        Section(formatDay(group.day)) {
                            ForEach(group.items) { item in
                                FeedRow(item: item, threads: store.threads(for: item))
                                    .tag(item.id)
                                    .id(item.id)
                            }
                        }
                    }
                }
                // Seleção vinda de fora do feed (Precisa de você, Para depois): rola até o item.
                .onAppear { scrollToSelection(proxy) }
                .onChange(of: store.selectedItemID) { _, _ in scrollToSelection(proxy) }
            }
        }
    }

    private func scrollToSelection(_ proxy: ScrollViewProxy) {
        guard let id = store.selectedItemID else { return }
        DispatchQueue.main.async { proxy.scrollTo(id) }
    }

    /// Agrupa mantendo a ordem (já decrescente) do feed.
    private func groupByDay(_ items: [HubItem]) -> [(day: String, items: [HubItem])] {
        var groups: [(day: String, items: [HubItem])] = []
        for item in items {
            if let last = groups.indices.last, groups[last].day == item.data {
                groups[last].items.append(item)
            } else {
                groups.append((day: item.data, items: [item]))
            }
        }
        return groups
    }
}

private struct AgoraHeader: View {
    let project: HubProject

    private func value(_ key: String) -> String? {
        guard let v = project.agora[key]?.trimmingCharacters(in: .whitespaces), !v.isEmpty else { return nil }
        return v
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let bloqueio = value("bloqueado por"), bloqueio.lowercased() != "nada" {
                Label("Bloqueado por \(bloqueio)", systemImage: "exclamationmark.octagon.fill")
                    .font(.callout.weight(.semibold))
                    .foregroundStyle(.red)
            }
            if let proximo = value("próximo passo") {
                row("Próximo passo", proximo, emphasized: true)
            }
            if let onde = value("onde parei") {
                row("Onde parei", onde, emphasized: false)
            }
            if let atualizado = value("atualizado") {
                Text("AGORA atualizado: \(atualizado)")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
    }

    private func row(_ label: String, _ text: String, emphasized: Bool) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label.uppercased())
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.secondary)
            Text(markdown(text))
                .font(emphasized ? .body.weight(.medium) : .callout)
                .foregroundStyle(emphasized ? .primary : .secondary)
                .textSelection(.enabled)
        }
    }
}

private struct FeedRow: View {
    @EnvironmentObject var store: HubStore
    let item: HubItem
    let threads: [AnnotationThread]

    private var statusText: String? {
        if item.feito == true { return "feito" }
        if let resposta = item.resposta, !resposta.isEmpty { return "respondida" }
        return item.status.isEmpty ? nil : item.status
    }

    private var openThreads: [AnnotationThread] { threads.filter { $0.estado != "arquivada" } }

    private var highlight: Bool {
        openThreads.contains { store.isUnread($0) || $0.estado == "na_fila" }
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: item.kind?.symbol ?? "doc")
                .foregroundStyle(.secondary)
                .frame(width: 16)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(displayID)
                        .font(.system(.caption, design: .monospaced))
                        .foregroundStyle(.secondary)
                    if let statusText {
                        Text(statusText)
                            .font(.caption2)
                            .padding(.horizontal, 5)
                            .padding(.vertical, 1)
                            .background(.quaternary, in: Capsule())
                    }
                }
                Text(item.titulo.isEmpty ? item.arquivo : item.titulo)
                    .lineLimit(2)
            }
            Spacer(minLength: 4)
            if !openThreads.isEmpty {
                HStack(spacing: 2) {
                    Image(systemName: highlight ? "bubble.left.fill" : "bubble.left")
                    Text("\(openThreads.count)")
                }
                .font(.caption)
                .foregroundStyle(highlight ? Color.accentColor : Color.secondary)
                .help(highlight ? "Há comentários na fila ou respostas não lidas" : "Comentários")
            }
        }
        .padding(.vertical, 2)
    }

    /// "S:2026-11-19_x.md" e "V:..." são IDs internos; para o usuário basta o tipo.
    private var displayID: String {
        if item.id.hasPrefix("S:") || item.id.hasPrefix("V:") {
            return item.kind?.singular ?? item.tipo
        }
        return item.id
    }
}

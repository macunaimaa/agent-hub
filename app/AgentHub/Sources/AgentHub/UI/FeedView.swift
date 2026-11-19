import AppKit
import SwiftUI

/// Vista de um projeto: título, cartão AGORA, fichas de filtro e o feed agrupado por dia.
struct ProjectView: View {
    @EnvironmentObject var store: HubStore
    var open: (String, String?) -> Void
    var showNotes: () -> Void

    var body: some View {
        if let project = store.selectedProject {
            let items = store.feedItems
            ScrollViewReader { proxy in
                ScrollView {
                    ReadingColumn {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            header(project)
                            AgoraCard(project: project)
                                .padding(.top, 14)
                            FilterChips(project: project)
                                .padding(.top, 16)
                            if items.isEmpty {
                                EmptyHint(symbol: store.searchText.isEmpty ? "tray" : "magnifyingglass",
                                          title: store.searchText.isEmpty ? "Nada registrado ainda" : "Nada encontrado",
                                          message: store.searchText.isEmpty
                                            ? "Quando um agente registrar uma decisão, dado, dúvida ou conversa neste projeto, aparece aqui."
                                            : "Nenhum item com \u{201C}\(store.searchText)\u{201D} neste projeto.")
                            }
                            ForEach(groupByDay(items), id: \.day) { group in
                                SectionHeader(title: dayHeader(group.day, today: store.today), count: group.items.count)
                                ForEach(group.items) { item in
                                    ItemRow(item: item, project: project,
                                            isSelected: store.selectedItemID == item.id,
                                            onOpen: { open(project.nome, item.id) })
                                        .id(item.id)
                                }
                            }
                        }
                        .padding(.bottom, 40)
                    }
                }
                .modifier(ArrowKeyNavigation(ids: items.map(\.id), selection: $store.selectedItemID) { id in
                    open(project.nome, id)
                    withAnimation { proxy.scrollTo(id) }
                })
                .onChange(of: store.selectedItemID) { _, id in
                    guard let id else { return }
                    withAnimation { proxy.scrollTo(id) }
                }
            }
            .navigationTitle(project.nome)
            .searchable(text: $store.searchText, placement: .toolbar, prompt: "Filtrar neste projeto")
        } else {
            EmptyHint(symbol: "folder.badge.plus", title: "Nenhum projeto",
                      message: "Numa pasta de trabalho, peça ao agente para rodar `hub info` e seguir as instruções. O projeto aparece aqui sozinho.")
        }
    }

    private func header(_ project: HubProject) -> some View {
        ViewTitle(title: project.nome, subtitle: summary(project)) {
            HStack(spacing: 8) {
                let notes = project.projectThreads.filter { $0.estado != "arquivada" }.count
                Button(action: showNotes) {
                    Label(notes > 0 ? "Notas \(notes)" : "Notas", systemImage: "note.text")
                }
                .secondaryButton()
                .help("Notas gerais do projeto")
                Menu {
                    if store.snapshot?.ativo == project.nome {
                        Button("Deixar de ser o projeto ativo") { Task { await store.setActive(nil) } }
                    } else {
                        Button("Tornar projeto ativo") { Task { await store.setActive(project.nome) } }
                    }
                    Divider()
                    Button("Abrir a pasta no Finder") {
                        NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho, isDirectory: true))
                    }
                } label: {
                    Image(systemName: "ellipsis")
                }
                .menuIndicator(.hidden)
                .fixedSize()
                .secondaryButton()
            }
            .glassGroup()
        }
    }

    private func summary(_ project: HubProject) -> String {
        var parts: [String] = []
        if store.snapshot?.ativo == project.nome { parts.append("Projeto ativo") }
        let c = project.contagens
        parts.append(plural(c.decisoes, "decisão", "decisões"))
        if c.duvidasAbertas > 0 { parts.append(plural(c.duvidasAbertas, "dúvida aberta", "dúvidas abertas")) }
        if c.necessidadesAbertas > 0 { parts.append(plural(c.necessidadesAbertas, "necessidade", "necessidades")) }
        if let a = project.atividade { parts.append("última atividade \(relative(a))") }
        return parts.joined(separator: " · ")
    }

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

/// Estado atual do projeto (AGORA.md): bloqueio primeiro, depois próximo passo e onde parou.
private struct AgoraCard: View {
    let project: HubProject

    private func value(_ key: String) -> String? {
        guard let v = project.agora[key]?.trimmingCharacters(in: .whitespaces), !v.isEmpty,
              v != "(preencher)" else { return nil }
        return v
    }

    var body: some View {
        let bloqueio = value("bloqueado por").flatMap { $0.lowercased() == "nada" ? nil : $0 }
        let proximo = value("próximo passo")
        let onde = value("onde parei")
        let objetivo = value("objetivo")
        if bloqueio != nil || proximo != nil || onde != nil || objetivo != nil {
            VStack(alignment: .leading, spacing: 10) {
                if let bloqueio {
                    Label("Bloqueado por \(bloqueio)", systemImage: "exclamationmark.octagon.fill")
                        .font(.callout.weight(.semibold))
                        .foregroundStyle(.red)
                }
                if let proximo {
                    field("Próximo passo", proximo, strong: true)
                }
                HStack(alignment: .top, spacing: 24) {
                    if let onde { field("Onde parei", onde, strong: false) }
                    if let objetivo { field("Objetivo", objetivo, strong: false) }
                }
                if let atualizado = value("atualizado") {
                    Text("AGORA atualizado em \(atualizado)")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassSurface(cornerRadius: 16)
        }
    }

    private func field(_ label: String, _ text: String, strong: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label.uppercased())
                .font(.system(size: 10, weight: .semibold))
                .foregroundStyle(.secondary)
            Text(markdown(text))
                .font(strong ? .system(size: 14, weight: .medium) : .callout)
                .foregroundStyle(strong ? .primary : .secondary)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Fichas de filtro por tipo, com contagem (substituem o seletor segmentado que sumia num menu).
private struct FilterChips: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                chip(nil, label: "Tudo", count: project.itens.count)
                ForEach(ItemKind.allCases) { kind in
                    let n = project.itens.filter { $0.kind == kind }.count
                    if n > 0 { chip(kind, label: kind.label, count: n) }
                }
            }
            .padding(.vertical, 2)
            .glassGroup(spacing: 6)
        }
    }

    private func chip(_ kind: ItemKind?, label: String, count: Int) -> some View {
        let selected = store.kindFilter == kind
        return Button {
            withAnimation(.snappy) { store.kindFilter = kind }
        } label: {
            HStack(spacing: 5) {
                if let kind {
                    Image(systemName: kind.symbol).foregroundStyle(kind.color)
                }
                Text(label)
                Text("\(count)").foregroundStyle(.secondary).monospacedDigit()
            }
            .font(.system(size: 12, weight: selected ? .semibold : .regular))
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .glassCapsule(tint: selected ? Theme.accent : nil)
        }
        .buttonStyle(.plain)
    }
}

/// Tudo o que os agentes registraram hoje, em todos os projetos.
struct TodayView: View {
    @EnvironmentObject var store: HubStore
    var open: (String, String?) -> Void

    var body: some View {
        let groups = store.todayByProject
        let total = groups.reduce(0) { $0 + $1.items.count }
        let keys = groups.flatMap { g in g.items.map { g.project.nome + "|" + $0.id } }
        ScrollView {
            ReadingColumn {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ViewTitle(title: "Hoje",
                              subtitle: dayHeader(store.today, today: store.today).replacingOccurrences(of: "Hoje · ", with: "")
                                + (total > 0 ? " · \(total) registros em \(groups.count) \(groups.count == 1 ? "projeto" : "projetos")" : ""))
                    if groups.isEmpty {
                        EmptyHint(symbol: "sun.max", title: "Nada registrado hoje",
                                  message: "Decisões, dados, dúvidas e conversas que os agentes registrarem hoje aparecem aqui, de todos os projetos.")
                    }
                    ForEach(groups, id: \.project.nome) { group in
                        SectionHeader(title: group.project.nome, count: group.items.count)
                        ForEach(group.items) { item in
                            ItemRow(item: item, project: group.project,
                                    isSelected: store.selectedProjectName == group.project.nome && store.selectedItemID == item.id,
                                    onOpen: { open(group.project.nome, item.id) })
                        }
                    }
                }
                .padding(.bottom, 40)
            }
        }
        .modifier(ArrowKeyNavigation(ids: keys,
                                     selection: .constant(store.selectedProjectName.flatMap { p in store.selectedItemID.map { p + "|" + $0 } }),
                                     onMove: { key in
            let parts = key.split(separator: "|", maxSplits: 1).map(String.init)
            if parts.count == 2 { open(parts[0], parts[1]) }
        }))
        .navigationTitle("Hoje")
    }
}

/// Dúvidas e necessidades que só o usuário resolve, de todos os projetos.
struct PrecisaDeVoceView: View {
    @EnvironmentObject var store: HubStore
    var open: (String, String?) -> Void

    var body: some View {
        let pending = store.snapshot?.precisaDeVoce ?? []
        let health = store.snapshot?.saude ?? []
        ScrollView {
            ReadingColumn {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ViewTitle(title: "Precisa de você",
                              subtitle: "Dúvidas que os agentes deixaram e necessidades com você como dono. Responda no arquivo, depois do \u{2192}.")
                    if pending.isEmpty {
                        EmptyHint(symbol: "checkmark.circle", title: "Nada esperando por você",
                                  message: "Quando um agente registrar uma dúvida ou uma necessidade com dono Formiga, ela aparece aqui.")
                    } else {
                        let duvidas = pending.filter { $0.tipo == "duvida" }
                        let necessidades = pending.filter { $0.tipo != "duvida" }
                        if !duvidas.isEmpty {
                            SectionHeader(title: "Dúvidas", count: duvidas.count)
                            ForEach(duvidas) { p in row(p) }
                        }
                        if !necessidades.isEmpty {
                            SectionHeader(title: "Necessidades", count: necessidades.count)
                            ForEach(necessidades) { p in row(p) }
                        }
                    }
                    if !health.isEmpty {
                        DisclosureGroup {
                            VStack(alignment: .leading, spacing: 6) {
                                ForEach(health) { h in
                                    HStack(alignment: .top, spacing: 8) {
                                        Image(systemName: h.gravidade == "erro" ? "xmark.octagon" : "exclamationmark.circle")
                                            .foregroundStyle(h.gravidade == "erro" ? .red : .secondary)
                                        Text(h.mensagem).font(.callout)
                                        Spacer()
                                        ProjectTag(name: h.projeto)
                                    }
                                }
                            }
                            .padding(.top, 6)
                        } label: {
                            Text("Saúde do hub (\(health.count))").font(.system(size: 13, weight: .bold))
                        }
                        .padding(.top, 24)
                    }
                }
                .padding(.bottom, 40)
            }
        }
        .navigationTitle("Precisa de você")
    }

    @ViewBuilder
    private func row(_ p: PendingItem) -> some View {
        if let project = store.project(named: p.projeto),
           let item = project.itens.first(where: { $0.id == p.itemID }) {
            ItemRow(item: item, project: project, showsProject: true,
                    isSelected: store.selectedProjectName == p.projeto && store.selectedItemID == p.itemID,
                    onOpen: { open(p.projeto, p.itemID) })
        }
    }
}

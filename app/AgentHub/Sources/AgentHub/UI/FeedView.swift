import AppKit
import SwiftUI

/// Linha do tempo de um projeto: dias, tarefas e, em cada uma, registros e sessões contadas como história.
struct ActivityView: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let projectName: String
    var open: (ActivityEntry) -> Void
    var showNotes: () -> Void
    var openLocation: (HubLocation) -> Void = { _ in }
    var showState: Binding<Bool> = .constant(false)
    var openPending: () -> Void = {}
    var openLibrary: () -> Void = {}
    var editAppearance: () -> Void = {}
    var onFocus: ((ActivityEntry) -> Void)? = nil
    var homeRequest = 0

    @Binding var kindFilter: ItemKind?
    @Binding var searchText: String
    @Binding var position: ActivityEntry.ID?

    private var project: HubProject? { store.project(named: projectName) }

    private enum Block: Identifiable {
        case entry(ActivityEntry)
        case session([ActivityEntry])
        case ghost(UnloggedSession)

        var id: String {
            switch self {
            case .entry(let e): return "e/" + e.item.id + "/\(e.turnIndex ?? -1)"
            case .session(let list): return "s/" + (list.first?.item.id ?? "")
            case .ghost(let g): return "g/" + g.id
            }
        }
    }

    private struct Group: Identifiable {
        let id: String
        let header: String?
        let time: String
        let blocks: [Block]
    }

    private struct Day: Identifiable {
        let id: String
        let groups: [Group]
        var count: Int { groups.reduce(0) { $0 + $1.blocks.count } }
    }

    private func days(entries: [ActivityEntry], ghosts: [UnloggedSession]) -> [Day] {
        let byDay = Dictionary(uniqueKeysWithValues: ActivityDay.group(entries).map { ($0.id, $0) })
        let ghostsByDay = Dictionary(grouping: ghosts, by: \.day)
        let ids = Set(byDay.keys).union(ghostsByDay.keys.filter { !$0.isEmpty }).sorted(by: >)
        return ids.map { id in
            let contexts = byDay[id]?.contexts ?? []
            let busy = contexts.count > 1 || contexts.contains { $0.id.task != nil }
            var groups = contexts.map { context -> Group in
                Group(id: id + "/" + (context.id.task ?? "~"), header: busy ? (context.id.task ?? "Geral") : nil,
                      time: context.entries.first?.time ?? "", blocks: blocks(from: context.entries))
            }
            groups += (ghostsByDay[id] ?? []).map {
                Group(id: id + "/g/" + $0.id, header: nil, time: formatTime($0.inicio), blocks: [.ghost($0)])
            }
            groups.sort { $0.time > $1.time }
            return Day(id: id, groups: groups)
        }
    }

    /// Turnos da mesma sessão viram um cartão só.
    private func blocks(from entries: [ActivityEntry]) -> [Block] {
        var result: [Block] = []
        var sessionIndex: [String: Int] = [:]
        for entry in entries {
            if entry.item.kind == .sessao, entry.turnIndex != nil {
                if let index = sessionIndex[entry.item.id], case .session(let list) = result[index] {
                    result[index] = .session((list + [entry]).sorted { ($0.turnIndex ?? 0) < ($1.turnIndex ?? 0) })
                } else {
                    sessionIndex[entry.item.id] = result.count
                    result.append(.session([entry]))
                }
            } else {
                result.append(.entry(entry))
            }
        }
        return result
    }

    var body: some View {
        let entries = store.activityByProject[projectName] ?? []
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        let filtered = entries.filter { entry in
            (kindFilter == nil || entry.item.kind == kindFilter) && (query.isEmpty || entry.matches(query))
        }
        let ghosts = (kindFilter == nil || kindFilter == .sessao) && query.isEmpty ? (project?.sessoesSemRegistro ?? []) : []
        let feed = days(entries: filtered, ghosts: ghosts)
        let visibleEntries = feed.flatMap { $0.groups.flatMap { $0.blocks.flatMap(entriesOf) } }
        let entriesByID = Dictionary(visibleEntries.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let selected = selectedID(in: visibleEntries)
        let visiblePosition = Binding<ActivityEntry.ID?>(get: {
            position.flatMap { entriesByID[$0] == nil ? nil : $0 }
        }, set: { id in
            if let id, entriesByID[id] != nil { position = id }
        })
        let updates = (store.unseenUpdates[projectName] ?? store.visitUpdates[projectName] ?? [])
            .filter { $0.location.threadID == nil }
        let updatedIDs = Set(updates.compactMap { update -> ActivityEntry.ID? in
            guard let itemID = update.location.itemID else { return nil }
            return ActivityEntry.ID(project: update.location.project, item: itemID, turn: update.location.turnIndex)
        })
        let firstUpdate = visibleEntries.first { updatedIDs.contains($0.id) }?.id

        ScrollViewReader { proxy in
            ScrollView {
                ReadingColumn {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        header.id("inicio")
                        if let project {
                            activityStrip(project).id("faixa")
                            AgoraCard(project: project, isExpanded: showState, open: openLocation, openPending: openPending)
                                .id("estado")
                        }
                        timelineControls(entries).id("atividade")
                        if feed.isEmpty {
                            emptyState(isFiltered: kindFilter != nil || !query.isEmpty)
                        }
                        ForEach(feed) { day in
                            daySection(day)
                            ForEach(day.groups) { group in
                                if let title = group.header { contextHeader(title) }
                                ForEach(group.blocks) { block in
                                    row(block, selected: selected, updatedIDs: updatedIDs, firstUpdate: firstUpdate)
                                }
                            }
                        }
                    }
                    .scrollTargetLayout()
                    .padding(.bottom, 48)
                }
            }
            .modifier(ArrowKeyNavigation(ids: visibleEntries.map(\.id), selection: selected) { id in
                if let entry = entriesByID[id] { open(entry) }
            })
            .scrollPosition(id: visiblePosition, anchor: .top)
            .onChange(of: selected, initial: true) { previous, id in
                guard let id, previous != id || visiblePosition.wrappedValue == nil else { return }
                withAnimation(Motion.spring) { proxy.scrollTo(anchor(of: id, in: feed) ?? id) }
            }
            .onChange(of: kindFilter) { _, _ in
                position = visibleEntries.first?.id
                proxy.scrollTo("atividade", anchor: .top)
            }
            .onChange(of: homeRequest) { _, _ in proxy.scrollTo("inicio", anchor: .top) }
            .onChange(of: searchText) { _, _ in
                if visiblePosition.wrappedValue == nil { position = visibleEntries.first?.id }
            }
            .onChange(of: showState.wrappedValue, initial: true) { _, expanded in
                if expanded { proxy.scrollTo("estado") }
            }
        }
    }

    private func entriesOf(_ block: Block) -> [ActivityEntry] {
        switch block {
        case .entry(let e): return [e]
        case .session(let list): return list
        case .ghost: return []
        }
    }

    /// Cada turno de uma sessão vive dentro do cartão dela, que carrega o ID do primeiro turno.
    private func anchor(of id: ActivityEntry.ID, in feed: [Day]) -> ActivityEntry.ID? {
        for day in feed {
            for group in day.groups {
                for block in group.blocks {
                    if case .session(let list) = block, list.contains(where: { $0.id == id }) { return list.first?.id }
                }
            }
        }
        return nil
    }

    @ViewBuilder
    private func row(_ block: Block, selected: ActivityEntry.ID?,
                     updatedIDs: Set<ActivityEntry.ID>, firstUpdate: ActivityEntry.ID?) -> some View {
        switch block {
        case .entry(let entry):
            marker(entry.id, firstUpdate)
            ItemRow(entry: entry, isSelected: selected == entry.id, isUpdated: updatedIDs.contains(entry.id),
                    onFocus: onFocus.map { action in { action(entry) } }) { open(entry) }
                .id(entry.id)
        case .session(let list):
            marker(list.first?.id, firstUpdate, also: list.map(\.id))
            SessionCard(entries: list, selected: selected, updated: updatedIDs,
                        openSession: { openLocation(HubLocation(project: projectName, itemID: list[0].item.id)) },
                        openTurn: { open($0) }, openLocation: openLocation)
                .id(list.first?.id)
        case .ghost(let session):
            GhostSessionRow(session: session, project: projectName)
                .padding(.vertical, 3)
        }
    }

    @ViewBuilder
    private func marker(_ id: ActivityEntry.ID?, _ firstUpdate: ActivityEntry.ID?, also ids: [ActivityEntry.ID] = []) -> some View {
        if let firstUpdate, id == firstUpdate || ids.contains(firstUpdate) {
            Label("Novo desde sua última visita", systemImage: "circle.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(accent)
                .padding(.vertical, 6)
                .padding(.leading, 4)
        }
    }

    private func selectedID(in entries: [ActivityEntry]) -> ActivityEntry.ID? {
        guard let project = store.selectedProjectName, let item = store.selectedItemID else { return nil }
        return entries.first { entry in
            entry.id.project == project && entry.id.item == item
                && (store.selectedTurnIndex == nil || entry.turnIndex == store.selectedTurnIndex)
        }?.id
    }

    private func daySection(_ day: Day) -> some View {
        let title = dayHeader(day.id, today: store.today)
        let parts = title.components(separatedBy: " · ")
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(parts[0]).font(.system(size: 22, weight: .bold, design: .serif))
                if parts.count > 1 { Text(parts[1]).font(.system(size: 14)).foregroundStyle(.secondary) }
                Spacer()
                Text(plural(day.count, "item", "itens")).font(.system(size: 12.5)).foregroundStyle(.secondary)
            }
            Rectangle().fill(Color.primary.opacity(0.14)).frame(height: 1)
        }
        .padding(.top, 30)
        .padding(.bottom, 8)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    private func contextHeader(_ title: String) -> some View {
        HStack(spacing: 6) {
            Image(systemName: "tag").font(.system(size: 11, weight: .semibold))
            Text(title).font(.system(size: 13.5, weight: .semibold))
        }
        .foregroundStyle(Theme.body2)
        .padding(.top, 12).padding(.bottom, 4).padding(.leading, 4)
        .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder
    private var header: some View {
        if let project {
            HStack(alignment: .center, spacing: 12) {
                ProjectCode(project: project.nome)
                Text(store.displayName(project.nome))
                    .font(.system(size: 36, weight: .semibold, design: .serif))
                    .lineLimit(2)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 4)
                HStack(spacing: 8) {
                    Button(action: openLibrary) {
                        Label("Arquivos HTML", systemImage: "doc.richtext")
                    }
                    .secondaryButton()
                    Button(action: showNotes) {
                        Label("Notas", systemImage: "note.text")
                    }
                    .secondaryButton()
                    .help("Notas gerais do projeto")
                    projectMenu(project)
                }
                .fixedSize()
                .glassGroup()
            }
            .padding(.top, 27)
        }
    }

    private func activityStrip(_ project: HubProject) -> some View {
        let bars = DayBar.bars(for: project)
        let active = bars.filter { $0.status != .none }.count
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text("Atividade").font(.system(size: 14, weight: .semibold))
                Text(active == 0 ? "nenhum dia com registro" : "\(active) de \(bars.count) dias com registro")
                    .font(.system(size: 12.5)).foregroundStyle(.secondary)
            }
            StatusBars(bars: bars, height: 30, showsLegend: true)
        }
        .padding(.top, 18)
    }

    private func timelineControls(_ entries: [ActivityEntry]) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                Text("Linha do tempo")
                    .font(.system(size: 20, weight: .bold))
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                if !entries.isEmpty || kindFilter != nil || !searchText.isEmpty {
                    HStack(spacing: 6) {
                        Image(systemName: "magnifyingglass")
                            .foregroundStyle(.secondary)
                            .accessibilityHidden(true)
                        TextField("Filtrar", text: $searchText)
                            .textFieldStyle(.plain)
                    }
                    .font(.system(size: 14))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .frame(minWidth: 140, maxWidth: 220)
                    .background(.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 8))
                }
            }
            kindChips
        }
        .padding(.top, 28)
    }

    /// Filtros por tipo com contagem, sempre à vista (em vez de um menu escondido).
    @ViewBuilder
    private var kindChips: some View {
        if let project {
            let counts = Dictionary(grouping: project.itens.compactMap { $0.kind }, by: { $0 }).mapValues(\.count)
            FlowLayout(spacing: 7, lineSpacing: 7) {
                chip("Tudo", symbol: nil, count: project.itens.count, selected: kindFilter == nil, color: accent) { kindFilter = nil }
                ForEach(ItemKind.allCases.filter { counts[$0] != nil }) { kind in
                    chip(kind.label, symbol: kind.symbol, count: counts[kind] ?? 0, selected: kindFilter == kind, color: kind.textColor) {
                        withAnimation(Motion.spring) { kindFilter = kindFilter == kind ? nil : kind }
                    }
                }
            }
        }
    }

    private func chip(_ title: String, symbol: String?, count: Int, selected: Bool, color: Color,
                      action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let symbol { Image(systemName: symbol).font(.system(size: 11.5, weight: .semibold)) }
                Text(title).font(.system(size: 13.5, weight: .semibold))
                Text("\(count)").font(.system(size: 12.5, weight: .medium).monospacedDigit()).opacity(0.75)
            }
            .foregroundStyle(selected ? Color.white : color)
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(selected ? AnyShapeStyle(color) : AnyShapeStyle(color.opacity(0.11)), in: Capsule())
            .overlay(Capsule().strokeBorder(color.opacity(selected ? 0 : 0.30), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func projectMenu(_ project: HubProject) -> some View {
        Menu {
            Button("Nome e cor…", action: editAppearance)
            Divider()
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
        .accessibilityLabel("Opções do projeto")
    }

    @ViewBuilder
    private func emptyState(isFiltered: Bool) -> some View {
        if store.snapshot == nil, store.cli.isInstalled, store.lastError == nil {
            ProgressView()
                .frame(maxWidth: .infinity)
                .padding(.vertical, 50)
        } else if isFiltered {
            EmptyHint(symbol: "magnifyingglass", title: "Nenhum resultado",
                      message: "Altere a busca ou limpe os filtros.")
            Button("Limpar filtros") {
                kindFilter = nil
                searchText = ""
            }
            .frame(maxWidth: .infinity)
        } else {
            EmptyHint(symbol: "clock", title: "Nenhuma atividade registrada",
                      message: "Quando um agente trabalhar neste projeto, o que ele fez aparece aqui, dia a dia.")
        }
    }
}

private struct AgoraCard: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let project: HubProject
    @Binding var isExpanded: Bool
    var open: (HubLocation) -> Void
    var openPending: () -> Void

    private func value(_ key: String) -> String? {
        guard let value = project.agora[key]?.trimmingCharacters(in: .whitespacesAndNewlines),
              !value.isEmpty, value != "(preencher)" else { return nil }
        return value
    }

    var body: some View {
        let blocker = value("bloqueado por").flatMap { $0.lowercased() == "nada" ? nil : $0 }
        let pending = store.snapshot?.precisaDeVoce.filter { $0.projeto == project.nome }.count ?? 0
        let next = value("próximo passo")
        if next != nil || blocker != nil || pending > 0 || value("objetivo") != nil {
            SurfaceCard(accent: store.color(for: project.nome)) {
                VStack(alignment: .leading, spacing: 12) {
                    if pending > 0 {
                        Button(action: openPending) {
                            Label(plural(pending, "item espera por você", "itens esperam por você") + " neste projeto",
                                  systemImage: "arrow.right.circle.fill")
                        }
                        .discoverButton(accent, prominent: true)
                    }
                    if let next { stateLine("Próximo passo", symbol: "arrow.forward.circle", text: next) }
                    if let blocker {
                        stateLine("Bloqueado por", symbol: "hand.raised.fill", text: blocker).foregroundStyle(Theme.expired)
                    }
                    DisclosureGroup("Ver estado completo", isExpanded: $isExpanded) {
                        VStack(alignment: .leading, spacing: 10) {
                            if let objective = value("objetivo") { stateLine("Objetivo", symbol: "target", text: objective) }
                            if let progress = value("onde parei") { stateLine("Onde parei", symbol: "pause.circle", text: progress) }
                            if let updated = value("atualizado") { stateLine("Atualizado", symbol: "clock", text: updated) }
                            Button("Abrir AGORA.md") {
                                NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho).appendingPathComponent("AGORA.md"))
                            }
                            .buttonStyle(.link)
                        }
                        .padding(.top, 8)
                    }
                    .font(.system(size: 13.5))
                }
            }
            .padding(.top, 16)
        }
    }

    private func stateLine(_ label: String, symbol: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(label, systemImage: symbol).font(.system(size: 12.5, weight: .bold)).foregroundStyle(.secondary)
            Text(markdown(text)).font(.system(size: 15)).textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            ReferenceLinks(project: project, text: text, open: open)
        }
    }
}

import AppKit
import SwiftUI

struct ActivityView: View {
    enum Scope: Hashable {
        case project(String)
        case pending
    }

    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let scope: Scope
    var open: (ActivityEntry) -> Void
    var showNotes: () -> Void
    var openLocation: (HubLocation) -> Void = { _ in }
    var showState: Binding<Bool> = .constant(false)
    var openPending: () -> Void = {}
    var openLibrary: () -> Void = {}
    var editAppearance: () -> Void = {}
    var onFocus: ((ActivityEntry) -> Void)? = nil
    var homeRequest = 0
    var pendingProject: String? = nil

    @Binding var kindFilter: ItemKind?
    @Binding var searchText: String
    @Binding var position: ActivityEntry.ID?
    @Binding var categoriesExpanded: Bool

    private var project: HubProject? {
        guard case .project(let name) = scope else { return nil }
        return store.project(named: name)
    }

    private var title: String {
        switch scope {
        case .project(let name): return store.displayName(name)
        case .pending: return pendingProject.map { "Precisa de você · " + store.displayName($0) } ?? "Precisa de você"
        }
    }

    private var scopedEntries: [ActivityEntry] {
        switch scope {
        case .project(let name):
            return store.activityByProject[name] ?? []
        case .pending:
            let pending = Set((store.snapshot?.precisaDeVoce ?? []).map {
                ActivityEntry.ID(project: $0.projeto, item: $0.itemID)
            })
            let entries = pendingProject.map { store.activityByProject[$0] ?? [] }
                ?? store.activityByProject.values.flatMap { $0 }
            return entries.filter { pending.contains($0.id) }
        }
    }

    var body: some View {
        let entries = scopedEntries
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines)
        let filtered = entries.filter { entry in
            (kindFilter == nil || entry.item.kind == kindFilter) && (query.isEmpty || entry.matches(query))
        }
        let days = ActivityDay.group(filtered)
        let visibleEntries = days.flatMap { $0.contexts.flatMap(\.entries) }
        let entriesByID = Dictionary(visibleEntries.map { ($0.id, $0) },
                                     uniquingKeysWith: { first, _ in first })
        let selected = selectedID(in: visibleEntries)
        let visiblePosition = Binding<ActivityEntry.ID?>(get: {
            position.flatMap { entriesByID[$0] == nil ? nil : $0 }
        }, set: { id in
            if let id, entriesByID[id] != nil { position = id }
        })
        let updates = project.map { project in
            (store.unseenUpdates[project.nome] ?? store.visitUpdates[project.nome] ?? [])
                .filter { $0.location.threadID == nil }
        } ?? []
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
                            AgoraCard(project: project, isExpanded: showState, open: openLocation, openPending: openPending)
                                .id("estado")
                            ProjectBreakdown(project: project, kindFilter: $kindFilter,
                                             isExpanded: $categoriesExpanded, open: openLocation)
                        }
                        timelineControls(entries).id("atividade")
                        if days.isEmpty {
                            emptyState(isFiltered: kindFilter != nil || !query.isEmpty)
                        }
                        if scope == .pending {
                            pendingRows(filtered)
                        } else {
                            ForEach(days) { day in
                                SectionHeader(title: dayHeader(day.id, today: store.today))
                                    .accessibilityAddTraits(.isHeader)
                                ForEach(day.contexts) { context in
                                    contextHeader(context.id)
                                    ForEach(context.entries.filter { $0.time != nil }) { entry in
                                        activityRow(entry, selected: selected, updatedIDs: updatedIDs, firstUpdate: firstUpdate)
                                    }
                                    let dateOnly = context.entries.filter { $0.time == nil }
                                    if !dateOnly.isEmpty {
                                        Text("Registros do dia sem horário")
                                            .font(.caption.weight(.medium))
                                            .foregroundStyle(.secondary)
                                            .padding(.leading, 8)
                                            .padding(.top, 5)
                                        ForEach(dateOnly) { entry in
                                            activityRow(entry, selected: selected, updatedIDs: updatedIDs, firstUpdate: firstUpdate)
                                        }
                                    }
                                }
                            }
                        }
                        if scope == .pending, let health = store.snapshot?.saude, !health.isEmpty {
                            hubHealth(health)
                        }
                    }
                    .scrollTargetLayout()
                    .padding(.bottom, 40)
                }
            }
            .modifier(ArrowKeyNavigation(ids: visibleEntries.map(\.id), selection: selected) { id in
                if let entry = entriesByID[id] { open(entry) }
            })
            .scrollPosition(id: visiblePosition, anchor: .top)
            .onChange(of: selected, initial: true) { previous, id in
                guard let id, previous != id || visiblePosition.wrappedValue == nil else { return }
                proxy.scrollTo(id)
            }
            .onChange(of: kindFilter) { _, _ in
                guard scope != .pending else { return }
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

    @ViewBuilder
    private func activityRow(_ entry: ActivityEntry, selected: ActivityEntry.ID?,
                             updatedIDs: Set<ActivityEntry.ID>, firstUpdate: ActivityEntry.ID?) -> some View {
        if entry.id == firstUpdate {
            Label("Atualizações desde sua última visita", systemImage: "circle.fill")
                .font(.caption.weight(.semibold))
                .foregroundStyle(accent)
                .padding(.vertical, 5)
                .padding(.leading, 8)
        }
        ItemRow(entry: entry, isSelected: selected == entry.id, isUpdated: updatedIDs.contains(entry.id),
                onFocus: onFocus.map { action in { action(entry) } }) { open(entry) }
            .id(entry.id)
    }

    private func pendingRows(_ entries: [ActivityEntry]) -> some View {
        let projects = Dictionary(grouping: entries, by: { $0.project.nome })
        return ForEach(projects.keys.sorted(), id: \.self) { name in
            SectionHeader(title: store.displayName(name))
            ForEach(projects[name, default: []].sorted {
                let a = $0.item.kind == .necessidade && $0.item.campos["bloqueia"] != nil
                let b = $1.item.kind == .necessidade && $1.item.campos["bloqueia"] != nil
                if a != b { return a }
                return $0.item.data > $1.item.data
            }) { entry in
                ItemRow(entry: entry, isPending: true) { open(entry) }.id(entry.id)
            }
        }
    }

    private func selectedID(in entries: [ActivityEntry]) -> ActivityEntry.ID? {
        guard let project = store.selectedProjectName, let item = store.selectedItemID else { return nil }
        return entries.first { entry in
            entry.id.project == project && entry.id.item == item
                && (store.selectedTurnIndex == nil || entry.turnIndex == store.selectedTurnIndex)
        }?.id
    }

    @ViewBuilder
    private var header: some View {
        if let project {
            HStack(alignment: .center, spacing: 12) {
                ProjectCode(project: project.nome)
                Text(title)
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
        } else {
            ViewTitle(title: title, subtitle: "Abra uma dúvida para localizar o arquivo onde você pode responder.")
        }
    }

    private func timelineControls(_ entries: [ActivityEntry]) -> some View {
        HStack(spacing: 10) {
            if scope != .pending {
                Text("Linha do tempo")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
            }
            Spacer(minLength: 0)
            if !entries.isEmpty || kindFilter != nil || !searchText.isEmpty {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                        .accessibilityHidden(true)
                    TextField("Filtrar linha do tempo", text: $searchText)
                        .textFieldStyle(.plain)
                }
                .font(.callout)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .frame(minWidth: 120, maxWidth: 200)
                .background(.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 7))
                filterMenu(entries)
            }
        }
        .padding(.top, 20)
    }

    private func filterMenu(_ entries: [ActivityEntry]) -> some View {
        let kinds = Set(entries.compactMap { $0.item.kind })
        return Menu {
            Picker("Tipo de registro", selection: $kindFilter) {
                Text("Todos os tipos").tag(nil as ItemKind?)
                ForEach(ItemKind.allCases.filter { kinds.contains($0) || $0 == kindFilter }) { kind in
                    Label(kind.activityLabel, systemImage: kind.symbol).tag(Optional(kind))
                }
            }
            .pickerStyle(.inline)
        } label: {
            Label(kindFilter?.activityLabel ?? "Filtrar", systemImage: "line.3.horizontal.decrease")
                .lineLimit(1)
        }
        .menuIndicator(.hidden)
        .fixedSize()
        .secondaryButton()
        .help("Filtrar por tipo de registro")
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

    private func contextHeader(_ context: ActivityDay.Context.ID) -> some View {
        HStack(spacing: 8) {
            if project == nil {
                Text(store.displayName(context.project)).fontWeight(.semibold)
                if let task = context.task {
                    Image(systemName: "chevron.right")
                        .font(.system(size: 8, weight: .semibold))
                        .foregroundStyle(.tertiary)
                        .accessibilityHidden(true)
                    Text(task).foregroundStyle(.secondary)
                }
            } else {
                Text(context.task ?? "Geral").fontWeight(.semibold)
            }
        }
        .font(.callout)
        .padding(.top, 14)
        .padding(.bottom, 4)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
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
        } else if scope == .pending {
            EmptyHint(symbol: "checkmark.circle", title: "Nada esperando por você",
                      message: "Dúvidas e necessidades que dependem de você aparecem aqui.")
        } else {
            EmptyHint(symbol: "clock", title: "Nenhuma atividade registrada",
                      message: "Os registros dos agentes aparecem aqui quando são adicionados ao hub.")
        }
    }

    private func hubHealth(_ health: [HealthIssue]) -> some View {
        DisclosureGroup {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(health) { issue in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: issue.gravidade == "erro" ? "xmark.octagon" : "exclamationmark.circle")
                            .foregroundStyle(issue.gravidade == "erro" ? .red : .secondary)
                        Text(issue.mensagem).font(.callout)
                        Spacer()
                        Text(issue.projeto).font(.caption).foregroundStyle(.secondary)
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

private struct ProjectBreakdown: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject
    @Binding var kindFilter: ItemKind?
    @Binding var isExpanded: Bool
    var open: (HubLocation) -> Void

    var body: some View {
        let records = Dictionary(grouping: project.itens.compactMap { item in
            item.kind.map { ($0, item) }
        }, by: { $0.0 })
        if !records.isEmpty {
            DisclosureGroup(isExpanded: $isExpanded) {
                VStack(spacing: 0) {
                    ForEach(ItemKind.allCases) { kind in
                        if let items = records[kind] {
                            category(kind, items: items.map(\.1), update: store.categoryUpdates[project.nome]?[kind])
                        }
                    }
                }
                .padding(.top, 4)
            } label: {
                Text("Resumo por categoria")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
            }
            .padding(.top, 16)
        }
    }

    private func category(_ kind: ItemKind, items: [HubItem], update: ProjectUpdate?) -> some View {
        let selected = kindFilter == kind
        let tracksPending = kind == .necessidade || kind == .duvida
        let openCount = kind == .necessidade ? project.contagens.necessidadesAbertas : project.contagens.duvidasAbertas
        let count = tracksPending ? plural(openCount, "aberta", "abertas") : String(items.count)
        return VStack(spacing: 0) {
            Divider()
            HStack(spacing: 10) {
                Button {
                    kindFilter = selected ? nil : kind
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(kind.activityLabel).font(.callout.weight(.semibold))
                        Text(count).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                    }
                    .frame(width: 102, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(HighlightOnHover())
                .accessibilityAddTraits(selected ? .isSelected : [])
                if let update {
                    Button { open(update.location) } label: {
                        HStack(spacing: 10) {
                            Text(markdown(update.title))
                                .lineLimit(2)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            if let stamp = update.compactStamp(today: store.today) {
                                Text(stamp).font(.caption2.monospacedDigit()).foregroundStyle(.secondary).fixedSize()
                            }
                        }
                        .font(.callout)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(HighlightOnHover())
                    .help(update.title)
                }
            }
            .padding(.vertical, 3)
            .background(selected ? store.color(for: project.nome).opacity(0.10) : .clear)
        }
    }
}

private extension ItemKind {
    var activityLabel: String { self == .sessao ? "Sessões" : label }
}

struct PendingView: View {
    var project: String? = nil
    var open: (String, String?) -> Void
    @Binding var kindFilter: ItemKind?
    @Binding var searchText: String
    @Binding var position: ActivityEntry.ID?

    var body: some View {
        ActivityView(scope: .pending, open: { open($0.project.nome, $0.item.id) }, showNotes: {},
                     pendingProject: project, kindFilter: $kindFilter, searchText: $searchText, position: $position,
                     categoriesExpanded: .constant(false))
    }
}

private struct AgoraCard: View {
    @EnvironmentObject var store: HubStore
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
        VStack(alignment: .leading, spacing: 8) {
            if let next = value("próximo passo") {
                stateLine("Próximo passo", text: next)
            }
            if let blocker {
                stateLine("Bloqueado por", text: blocker).foregroundStyle(.red)
            }
            let pending = store.snapshot?.precisaDeVoce.filter { $0.projeto == project.nome }.count ?? 0
            if pending > 0 {
                Button(plural(pending, "pendência para você", "pendências para você"), action: openPending)
                    .buttonStyle(.link)
                    .font(.caption)
            }
            DisclosureGroup("Ver estado completo", isExpanded: $isExpanded) {
                VStack(alignment: .leading, spacing: 6) {
                    if let objective = value("objetivo") { stateLine("Objetivo", text: objective) }
                    if let progress = value("onde parei") { stateLine("Onde parei", text: progress) }
                    if let updated = value("atualizado") { stateLine("Atualizado", text: updated) }
                    Button("Abrir AGORA.md") {
                        NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho).appendingPathComponent("AGORA.md"))
                    }
                    .buttonStyle(.link)
                }
                .padding(.top, 6)
            }
            .font(.callout)
        }
        .font(.callout)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(13)
        .background(.background.opacity(0.72), in: RoundedRectangle(cornerRadius: 8))
        .overlay(alignment: .leading) {
            Capsule().fill(store.color(for: project.nome)).frame(width: 3).padding(.vertical, 9)
        }
        .padding(.top, 12)
    }

    private func stateLine(_ label: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption.weight(.semibold))
            Text(markdown(text)).textSelection(.enabled)
            ReferenceLinks(project: project, text: text, open: open)
        }
    }
}

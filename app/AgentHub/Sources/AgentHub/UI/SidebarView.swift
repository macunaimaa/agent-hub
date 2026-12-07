import AppKit
import SwiftUI

struct SidebarView: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.projectAccent) private var accent
    @Binding var position: HubLocation?
    let inOverview: Bool
    var onOverview: () -> Void
    var onSelect: (String) -> Void
    var onNewNote: () -> Void
    var onSearch: () -> Void
    var onConversations: () -> Void
    var onUpdate: (ProjectUpdate) -> Void
    var onUpdates: (String) -> Void
    var onAppearance: (String) -> Void
    var onFocus: (ProjectUpdate) -> Void

    private var projects: [HubProject] {
        store.projects.sorted { (store.appearances[$0.nome]?.number ?? 0) < (store.appearances[$1.nome]?.number ?? 0) }
    }

    var body: some View {
        GeometryReader { geometry in
            VStack(alignment: .leading, spacing: 0) {
                overviewButton
                    .padding(.horizontal, 12).padding(.top, 12)
                projectsHeader
                ScrollView {
                    LazyVStack(spacing: 3) {
                        ForEach(projects) { project in
                            ProjectRow(project: project, selected: !inOverview && store.selectedProjectName == project.nome, onOpen: { onSelect(project.nome) },
                                       onUpdates: { onUpdates(project.nome) })
                                .contextMenu { projectMenu(project) }
                        }
                    }
                    .padding(.horizontal, 10)
                }
                .frame(height: min(CGFloat(projects.count) * 40 + 8, geometry.size.height * 0.31))
                Divider().padding(.horizontal, 14)
                activityHeader
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(store.recentUpdates) { update in
                            GlobalUpdateRow(update: update) { onUpdate(update) }
                                .id(update.location)
                                .contextMenu { Button("Focar neste registro") { onFocus(update) } }
                        }
                    }
                    .scrollTargetLayout()
                    .padding(.horizontal, 10)
                }
                .scrollPosition(id: $position, anchor: .top)
                Divider().padding(.horizontal, 14)
                utilityActions
            }
        }
        .frame(width: Theme.workspaceWidth)
        .background {
            Theme.monitor(colorScheme)
                .overlay(accent.opacity(colorScheme == .dark ? 0.06 : 0.045))
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.22), value: accent)
        }
    }

    private var overviewButton: some View {
        let count = store.snapshot?.precisaDeVoce.count ?? 0
        return Button(action: onOverview) {
            HStack(spacing: 10) {
                Image(systemName: count > 0 ? "hand.raised.fill" : "checkmark")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 30, height: 30)
                    .background(count > 0 ? accent : Theme.barGreen, in: Circle())
                VStack(alignment: .leading, spacing: 1) {
                    Text("Precisa de você").font(.system(size: 15, weight: .bold))
                    Text(count > 0 ? "Comece por aqui" : "Tudo em dia").font(.system(size: 12)).foregroundStyle(.secondary)
                }
                Spacer(minLength: 4)
                if count > 0 {
                    Text("\(count)").font(.system(size: 13, weight: .bold).monospacedDigit())
                        .foregroundStyle(.white)
                        .padding(.horizontal, 8).padding(.vertical, 2)
                        .background(accent, in: Capsule())
                }
                Text("⌘1").font(.caption).foregroundStyle(.tertiary)
            }
            .padding(10)
            .background(accent.opacity(inOverview ? 0.20 : 0.10), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(accent.opacity(inOverview ? 0.6 : 0.25), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .keyboardShortcut("1", modifiers: .command)
        .accessibilityLabel("Precisa de você, \(count)")
        .accessibilityAddTraits(inOverview ? .isSelected : [])
    }

    private var projectsHeader: some View {
        HStack(spacing: 10) {
            Image(nsImage: NSApp.applicationIconImage)
                .resizable().frame(width: 26, height: 26).accessibilityHidden(true)
            Text("Projetos")
                .font(.system(size: 21, weight: .semibold, design: .serif))
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 4)
            iconButton("Buscar no hub", symbol: "magnifyingglass", action: onSearch)
            iconButton("Nova anotação", symbol: "square.and.pencil", action: onNewNote)
            if let project = store.selectedProjectName {
                iconButton("Nome e cor do projeto selecionado", symbol: "paintpalette") {
                    onAppearance(project)
                }
            }
        }
        .padding(.horizontal, 17)
        .padding(.top, 13)
        .padding(.bottom, 9)
    }

    private var activityHeader: some View {
        HStack(spacing: 6) {
            Text("Atividade geral")
                .font(.headline)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 3)
            Circle().fill(store.isWatching && !store.hasSyncError ? Color.green : Color.secondary)
                .frame(width: 6, height: 6).accessibilityHidden(true)
            Text(syncStatus)
                .font(.caption2).foregroundStyle(.secondary)
            if store.isLoading {
                ProgressView().controlSize(.mini)
            } else {
                iconButton("Recarregar projetos", symbol: "arrow.clockwise") {
                    Task { await store.reload() }
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 12)
        .padding(.bottom, 7)
    }

    private var syncStatus: String {
        if !store.cli.isInstalled { return "Hub não instalado" }
        if store.hasSyncError { return "Falha ao atualizar" }
        return store.isWatching ? "Ao vivo" : "Atualização manual"
    }

    private func iconButton(_ title: String, symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 12, weight: .medium))
                .frame(minWidth: 20, minHeight: 20)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(title)
        .accessibilityLabel(title)
    }

    private var utilityActions: some View {
        VStack(spacing: 2) {
            utilityButton("Conversas", symbol: "bubble.left.and.bubble.right",
                          count: store.unreadCount, action: onConversations)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
    }

    private func utilityButton(_ title: String, symbol: String, count: Int,
                               action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Label(title, systemImage: symbol)
                Spacer()
                if count > 0 {
                    Text("\(count)").font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(.secondary)
                }
            }
            .font(.callout)
            .padding(.vertical, 4)
            .padding(.horizontal, 7)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func projectMenu(_ project: HubProject) -> some View {
        Button("Nome e cor…") { onAppearance(project.nome) }
        Divider()
        if store.snapshot?.ativo == project.nome {
            Button("Deixar de ser o projeto ativo") { Task { await store.setActive(nil) } }
        } else {
            Button("Tornar projeto ativo") { Task { await store.setActive(project.nome) } }
        }
        Button("Abrir a pasta no Finder") {
            NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho, isDirectory: true))
        }
    }
}

private struct ProjectRow: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject
    let selected: Bool
    var onOpen: () -> Void
    var onUpdates: () -> Void

    private var color: Color { store.color(for: project.nome) }

    var body: some View {
        let count = store.unseenUpdates[project.nome]?.count ?? 0
        let canReview = count > 0 || !(store.visitUpdates[project.nome] ?? []).isEmpty
        HStack(spacing: 4) {
            Button(action: onOpen) {
                HStack(spacing: 8) {
                    ProjectCode(project: project.nome)
                    Text(store.displayName(project.nome))
                        .font(.body.weight(selected ? .bold : .medium))
                        .lineLimit(1)
                    if store.snapshot?.ativo == project.nome {
                        Image(systemName: "star.fill").font(.caption2).foregroundStyle(.secondary)
                            .accessibilityLabel("Projeto ativo do hub")
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(HighlightOnHover())
            .accessibilityAddTraits(selected ? .isSelected : [])
            if canReview {
            Button(action: onUpdates) {
                Text("\(count)")
                    .font(.caption2.weight(.semibold).monospacedDigit())
                    .foregroundStyle(count > 0 ? .primary : .secondary)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(color.opacity(count > 0 ? 0.28 : 0.08), in: Capsule())
            }
            .accessibilityLabel(plural(count, "nova atualização", "novas atualizações"))
            .accessibilityHint(canReview ? "Abre as atualizações do projeto" : "")
            .help(canReview ? "Ver atualizações de " + store.displayName(project.nome) : "Nenhuma atualização nova")
            .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 5)
        .frame(height: 37)
        .background(selected ? color.opacity(0.19) : .clear, in: RoundedRectangle(cornerRadius: 7))
        .overlay(alignment: .leading) {
            if selected { Capsule().fill(.primary).frame(width: 3, height: 17) }
        }
    }
}

private struct GlobalUpdateRow: View {
    @EnvironmentObject var store: HubStore
    let update: ProjectUpdate
    var open: () -> Void

    var body: some View {
        let project = update.location.project
        let color = store.color(for: project)
        Button(action: open) {
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 5) {
                    Text(store.projectTag(project))
                        .font(.caption.weight(.semibold))
                        .lineLimit(1)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(color.opacity(0.19), in: Capsule())
                    Spacer(minLength: 2)
                    Text(stamp).font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
                        .fixedSize()
                }
                Text(markdown(update.title))
                    .font(.callout)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 3)
            .padding(.vertical, 7)
            .contentShape(Rectangle())
        }
        .buttonStyle(HighlightOnHover())
        .help([update.title, update.stampDescription].filter { !$0.isEmpty }.joined(separator: "\n"))
        Divider().padding(.horizontal, 6)
    }

    private var stamp: String {
        if let observed = update.observedAt {
            return formatTime(observed)
        }
        if update.day == store.today, let time = update.time { return time }
        let date = update.compactStamp(today: store.today) ?? ""
        return [date, update.time ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

struct HighlightOnHover: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        HighlightedLabel(label: configuration.label, pressed: configuration.isPressed)
    }

    private struct HighlightedLabel<Label: View>: View {
        let label: Label
        let pressed: Bool
        @State private var hovering = false

        var body: some View {
            label
                .padding(3)
                .background(.primary.opacity(pressed ? 0.12 : hovering ? 0.06 : 0),
                            in: RoundedRectangle(cornerRadius: 5))
                .onHover { hovering = $0 }
        }
    }
}

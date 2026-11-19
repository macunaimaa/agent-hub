import AppKit
import SwiftUI

struct SidebarView: View {
    @EnvironmentObject var store: HubStore
    @Binding var selection: SidebarSelection?
    var onNewNote: () -> Void
    var onSearch: () -> Void

    var body: some View {
        List(selection: $selection) {
            Section {
                Button(action: onNewNote) {
                    Label {
                        Text("Nova anotação").fontWeight(.semibold)
                    } icon: {
                        Image(systemName: "plus.circle.fill").foregroundStyle(Theme.accent)
                    }
                    .foregroundStyle(Theme.accent)
                }
                .buttonStyle(.plain)
                .help("Nova anotação (⌘N)")

                Button(action: onSearch) {
                    Label("Buscar", systemImage: "magnifyingglass")
                }
                .buttonStyle(.plain)
                .help("Buscar em todos os projetos (⌘K)")

                SmartRow(title: "Hoje", symbol: "calendar", color: .green,
                         count: store.todayByProject.reduce(0) { $0 + $1.items.count }, urgent: false)
                    .tag(SidebarSelection.hoje)
                SmartRow(title: "Precisa de você", symbol: "hand.raised", color: .orange,
                         count: store.snapshot?.precisaDeVoce.count ?? 0, urgent: true)
                    .tag(SidebarSelection.precisaDeVoce)
                SmartRow(title: "Conversas", symbol: "bubble.left.and.bubble.right", color: .blue,
                         count: store.unreadCount, urgent: true)
                    .tag(SidebarSelection.conversas)
            }

            Section("Meus projetos") {
                if !store.cli.isInstalled {
                    NotInstalledNotice(path: store.cli.script.path)
                }
                ForEach(store.projects) { project in
                    ProjectRow(project: project, isActive: store.snapshot?.ativo == project.nome)
                        .tag(SidebarSelection.project(project.nome))
                        .contextMenu { projectMenu(project) }
                }
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .bottom, spacing: 0) { footer }
    }

    @ViewBuilder
    private func projectMenu(_ project: HubProject) -> some View {
        if store.snapshot?.ativo == project.nome {
            Button("Deixar de ser o projeto ativo") { Task { await store.setActive(nil) } }
        } else {
            Button("Tornar projeto ativo") { Task { await store.setActive(project.nome) } }
        }
        Divider()
        Button("Abrir a pasta no Finder") {
            NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho, isDirectory: true))
        }
    }

    private var footer: some View {
        HStack(spacing: 6) {
            if store.isLoading {
                ProgressView().controlSize(.mini)
            } else {
                Circle().fill(store.lastError == nil ? Color.green : Color.orange).frame(width: 6, height: 6)
            }
            Text(store.snapshot.map { "Atualizado \(relative($0.gerado))" } ?? "Sem dados")
                .font(.caption)
                .foregroundStyle(.secondary)
            Spacer()
            Button {
                Task { await store.reload() }
            } label: {
                Image(systemName: "arrow.clockwise")
            }
            .buttonStyle(.borderless)
            .help("Recarregar (⌘R)")
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }
}

private struct SmartRow: View {
    let title: String
    let symbol: String
    let color: Color
    let count: Int
    let urgent: Bool

    var body: some View {
        HStack {
            Label {
                Text(title)
            } icon: {
                Image(systemName: symbol).foregroundStyle(color)
            }
            Spacer()
            if count > 0 {
                Text("\(count)")
                    .font(.caption.weight(urgent ? .semibold : .regular))
                    .foregroundStyle(urgent ? Theme.accent : Color.secondary)
                    .monospacedDigit()
            }
        }
    }
}

private struct ProjectRow: View {
    let project: HubProject
    let isActive: Bool

    private var pending: Int { project.contagens.duvidasAbertas + project.contagens.necessidadesAbertas }

    var body: some View {
        HStack {
            Label {
                HStack(spacing: 4) {
                    Text(project.nome).lineLimit(1)
                    if isActive {
                        Image(systemName: "star.fill")
                            .font(.system(size: 9))
                            .foregroundStyle(.yellow)
                            .help("Projeto ativo: usado por conversas em pastas sem .hub")
                    }
                }
            } icon: {
                Image(systemName: "number").foregroundStyle(projectColor(project.nome))
            }
            Spacer()
            if !project.filaAgente.isEmpty {
                Image(systemName: "paperplane")
                    .font(.system(size: 10))
                    .foregroundStyle(.orange)
                    .help("\(project.filaAgente.count) comentário(s) na fila do agente")
            }
            if pending > 0 {
                Text("\(pending)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
                    .help("Dúvidas e necessidades abertas")
            }
        }
    }
}

private struct NotInstalledNotice: View {
    let path: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label("Hub não instalado", systemImage: "exclamationmark.triangle")
                .font(.headline)
            Text("Não encontrei \(path). No repositório do Agent Hub, rode:")
                .font(.caption)
            Text("python3 hub/hub.py install")
                .font(.system(.caption, design: .monospaced))
                .textSelection(.enabled)
        }
        .padding(.vertical, 4)
        .selectionDisabled()
    }
}

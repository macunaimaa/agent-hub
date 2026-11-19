import SwiftUI

struct SidebarView: View {
    @EnvironmentObject var store: HubStore
    @Binding var selection: SidebarSelection?

    var body: some View {
        List(selection: $selection) {
            if !store.cli.isInstalled {
                Section {
                    NotInstalledNotice(path: store.cli.script.path)
                }
            }

            Section("Projetos") {
                ForEach(store.projects) { project in
                    ProjectRow(project: project, isActive: store.snapshot?.ativo == project.nome)
                        .tag(SidebarSelection.project(project.nome))
                        .contextMenu {
                            if store.snapshot?.ativo == project.nome {
                                Button("Deixar de ser ativo") {
                                    Task { await store.setActive(nil) }
                                }
                            } else {
                                Button("Tornar projeto ativo") {
                                    Task { await store.setActive(project.nome) }
                                }
                            }
                        }
                }
            }

            Section("Você") {
                Label("Precisa de você", systemImage: "person.crop.circle.badge.exclamationmark")
                    .badge(store.snapshot?.precisaDeVoce.count ?? 0)
                    .tag(SidebarSelection.precisaDeVoce)
                Label("Para depois e conversas", systemImage: "tray.full")
                    .badge(store.unreadCount)
                    .tag(SidebarSelection.paraDepois)
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            footer
        }
    }

    private var footer: some View {
        HStack(spacing: 6) {
            if store.isLoading {
                ProgressView().controlSize(.small)
            }
            Text(store.snapshot.map { "Atualizado às \(formatTime($0.gerado))" } ?? "Sem dados")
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
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(.bar)
    }
}

private struct ProjectRow: View {
    let project: HubProject
    let isActive: Bool

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: isActive ? "star.fill" : "folder")
                .foregroundStyle(isActive ? Color.yellow : Color.secondary)
                .help(isActive ? "Projeto ativo" : "")
            Text(project.nome)
                .lineLimit(1)
        }
        .badge(project.contagens.duvidasAbertas)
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

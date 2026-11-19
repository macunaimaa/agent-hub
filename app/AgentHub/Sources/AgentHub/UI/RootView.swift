import SwiftUI

/// O que está selecionado na barra lateral.
enum SidebarSelection: Hashable {
    case project(String)
    case precisaDeVoce
    case paraDepois
}

struct RootView: View {
    @EnvironmentObject var store: HubStore
    @State private var sidebar: SidebarSelection?

    var body: some View {
        NavigationSplitView {
            SidebarView(selection: $sidebar)
                .navigationSplitViewColumnWidth(min: 220, ideal: 250, max: 320)
        } content: {
            content
                .navigationSplitViewColumnWidth(min: 380, ideal: 460, max: 640)
        } detail: {
            ItemDetailView()
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let error = store.lastError {
                ErrorBanner(message: error) { store.lastError = nil }
            }
        }
        .onChange(of: sidebar) { _, newValue in
            guard case .project(let name) = newValue, name != store.selectedProjectName else { return }
            store.select(project: name, itemID: nil)
        }
        .onChange(of: store.selectedProjectName) { _, newValue in
            syncSidebar(with: newValue)
        }
        .onAppear { syncSidebar(with: store.selectedProjectName) }
    }

    @ViewBuilder
    private var content: some View {
        switch sidebar {
        case .precisaDeVoce:
            PrecisaDeVoceView()
        case .paraDepois:
            ParaDepoisView()
        case .project, .none:
            FeedView()
        }
    }

    /// A barra lateral acompanha o projeto do store quando está mostrando um projeto (ou nada).
    private func syncSidebar(with project: String?) {
        guard let project else { return }
        switch sidebar {
        case .none:
            sidebar = .project(project)
        case .project(let current) where current != project:
            sidebar = .project(project)
        default:
            break
        }
    }
}

private struct ErrorBanner: View {
    let message: String
    var onDismiss: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(.orange)
            Text(message)
                .font(.callout)
                .textSelection(.enabled)
                .lineLimit(4)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Fechar", action: onDismiss)
                .buttonStyle(.borderless)
        }
        .padding(10)
        .background(.bar)
        .overlay(alignment: .top) { Divider() }
    }
}

/// Lista "Precisa de você": dúvidas sem resposta e necessidades com dono Formiga, de todos os projetos.
struct PrecisaDeVoceView: View {
    @EnvironmentObject var store: HubStore
    @State private var selection: String?

    private var pending: [PendingItem] { store.snapshot?.precisaDeVoce ?? [] }
    private var health: [HealthIssue] { store.snapshot?.saude ?? [] }

    var body: some View {
        Group {
            if pending.isEmpty && health.isEmpty {
                ContentUnavailableView("Nada esperando por você", systemImage: "checkmark.circle",
                                       description: Text("Dúvidas e necessidades abertas de todos os projetos aparecem aqui."))
            } else {
                List(selection: $selection) {
                    if !pending.isEmpty {
                        Section("Precisa de você") {
                            ForEach(pending) { p in
                                PendingRow(item: p).tag(p.id)
                            }
                        }
                    }
                    if !health.isEmpty {
                        Section("Saúde do hub") {
                            ForEach(health) { h in
                                HStack(alignment: .top) {
                                    Image(systemName: h.gravidade == "erro" ? "xmark.octagon" : "exclamationmark.circle")
                                        .foregroundStyle(h.gravidade == "erro" ? .red : .secondary)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(h.projeto).font(.caption).foregroundStyle(.secondary)
                                        Text(h.mensagem)
                                    }
                                }
                                .selectionDisabled()
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Precisa de você")
        .onChange(of: selection) { _, id in
            guard let id, let p = pending.first(where: { $0.id == id }) else { return }
            store.select(project: p.projeto, itemID: p.itemID)
        }
    }
}

private struct PendingRow: View {
    let item: PendingItem

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                Image(systemName: item.tipo == "duvida" ? ItemKind.duvida.symbol : ItemKind.necessidade.symbol)
                    .foregroundStyle(.secondary)
                Text(item.itemID).font(.system(.body, design: .monospaced))
                Text(item.projeto).font(.caption).foregroundStyle(.secondary)
            }
            Text(item.titulo)
            if !item.suposicao.isEmpty {
                Text("Suposição adotada: \(item.suposicao)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }
}

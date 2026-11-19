import SwiftUI

/// O que está selecionado na barra lateral.
enum SidebarSelection: Hashable {
    case hoje
    case precisaDeVoce
    case conversas
    case project(String)
}

/// Pedidos vindos do menu/atalhos para a janela principal.
extension Notification.Name {
    static let agentHubNewNote = Notification.Name("agentHubNewNote")
    static let agentHubSearch = Notification.Name("agentHubSearch")
}

struct RootView: View {
    @EnvironmentObject var store: HubStore
    @State private var sidebar: SidebarSelection?
    @State private var showInspector = false
    @State private var showCapture = false
    @State private var showSearch = false

    var body: some View {
        NavigationSplitView {
            SidebarView(selection: $sidebar,
                        onNewNote: { showCapture = true },
                        onSearch: { showSearch = true })
                .navigationSplitViewColumnWidth(min: 220, ideal: 250, max: 320)
        } detail: {
            content
                .inspector(isPresented: $showInspector) {
                    InspectorView(onClose: { showInspector = false })
                        .inspectorColumnWidth(min: 320, ideal: 390, max: 560)
                }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    showInspector.toggle()
                } label: {
                    Label(showInspector ? "Ocultar detalhes" : "Mostrar detalhes", systemImage: "sidebar.right")
                }
                .help("Detalhes e comentários")
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let error = store.lastError {
                ErrorBanner(message: error) { store.lastError = nil }
            }
        }
        .sheet(isPresented: $showCapture) {
            QuickCaptureView(style: .sheet, onDone: { showCapture = false })
                .environmentObject(store)
        }
        .sheet(isPresented: $showSearch) {
            SearchPalette(onPick: { project, itemID in
                showSearch = false
                open(project: project, itemID: itemID)
            }, onCancel: { showSearch = false })
            .environmentObject(store)
        }
        .onReceive(NotificationCenter.default.publisher(for: .agentHubNewNote)) { _ in showCapture = true }
        .onReceive(NotificationCenter.default.publisher(for: .agentHubSearch)) { _ in showSearch = true }
        .onChange(of: sidebar) { oldValue, newValue in
            if case .project(let name) = newValue, name != store.selectedProjectName {
                store.select(project: name, itemID: nil)
            }
            // Trocar de vista na barra lateral fecha a visualização aberta (não na sincronização inicial).
            if oldValue != nil, newValue != oldValue, store.selectedItem?.kind == .viz {
                store.selectedItemID = nil
            }
        }
        .onChange(of: store.selectedProjectName) { _, newValue in syncSidebar(with: newValue) }
        .onChange(of: store.selectedItemID) { _, id in
            if id != nil { showInspector = true }
        }
        .onAppear {
            // Para testes e capturas de tela: AGENTHUB_VIEW=hoje|precisa|conversas.
            switch ProcessInfo.processInfo.environment["AGENTHUB_VIEW"] {
            case "hoje": sidebar = .hoje
            case "precisa": sidebar = .precisaDeVoce
            case "conversas": sidebar = .conversas
            default: break
            }
            syncSidebar(with: store.selectedProjectName)
            if store.selectedItemID != nil { showInspector = true }
        }
        .onExitCommand {
            if store.selectedItem?.kind == .viz {
                store.selectedItemID = nil
            } else if showInspector {
                showInspector = false
            }
        }

    }

    @ViewBuilder
    private var content: some View {
        if let project = store.selectedProject, let item = store.selectedItem, item.kind == .viz {
            VizReader(project: project, item: item, onClose: { store.selectedItemID = nil })
        } else {
            switch sidebar {
            case .hoje:
                TodayView(open: open)
            case .precisaDeVoce:
                PrecisaDeVoceView(open: open)
            case .conversas:
                ConversasView(open: open)
            case .project, .none:
                ProjectView(open: open, showNotes: {
                    store.selectedItemID = nil
                    showInspector = true
                })
            }
        }
    }

    /// Seleciona um item (de qualquer projeto) e abre o inspetor, sem trocar a vista da barra lateral.
    private func open(project: String, itemID: String?) {
        store.select(project: project, itemID: itemID)
        showInspector = true
    }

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
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
            Text(message)
                .font(.callout)
                .textSelection(.enabled)
                .lineLimit(4)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Fechar", action: onDismiss).secondaryButton()
        }
        .padding(12)
        .glassSurface(cornerRadius: 14)
        .padding(12)
    }
}

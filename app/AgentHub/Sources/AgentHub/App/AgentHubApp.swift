import AppKit
import Carbon.HIToolbox
import SwiftUI

extension Notification.Name {
    /// Pedido para abrir a janela de captura rápida (atalho global ⌥⌘H).
    static let agentHubOpenCapture = Notification.Name("agentHubOpenCapture")
}

@main
struct AgentHubApp: App {
    @StateObject private var store = HubStore()

    init() {
        GlobalHotKey.shared.register(keyCode: UInt32(kVK_ANSI_H), modifiers: UInt32(optionKey | cmdKey)) {
            NSApp.activate(ignoringOtherApps: true)
            NotificationCenter.default.post(name: .agentHubOpenCapture, object: nil)
        }
    }

    var body: some Scene {
        WindowGroup("Agent Hub", id: "main") {
            RootView()
                .environmentObject(store)
                .registersWindowOpener()
                .frame(minWidth: 1_040, minHeight: 640)
                .task { store.start(); WindowShot.scheduleIfRequested(store: store) }
        }
        .defaultSize(width: 1_160, height: 760)
        .commands {
            CommandGroup(after: .toolbar) {
                Button("Recarregar") {
                    Task { await store.reload() }
                }
                .keyboardShortcut("r", modifiers: .command)
            }
            CommandGroup(replacing: .newItem) {
                Button("Nova anotação") {
                    NotificationCenter.default.post(name: .agentHubNewNote, object: nil)
                }
                .keyboardShortcut("n", modifiers: .command)
                Button("Buscar") {
                    NotificationCenter.default.post(name: .agentHubSearch, object: nil)
                }
                .keyboardShortcut("k", modifiers: .command)
                Divider()
                Button("Captura rápida (global)") {
                    WindowOpener.shared.openCapture()
                }
                .keyboardShortcut("h", modifiers: [.command, .option])
            }
            CommandGroup(replacing: .help) {
                Button("Atalhos do Agent Hub") {
                    NotificationCenter.default.post(name: .agentHubShortcuts, object: nil)
                }
                .keyboardShortcut("/", modifiers: .command)
            }
        }

        Window("Captura rápida", id: "capture") {
            QuickCaptureView(style: .window)
                .environmentObject(store)
                .task { store.start() }
        }
        .windowResizability(.contentSize)

        MenuBarExtra {
            QuickCaptureView(style: .menuBar)
                .environmentObject(store)
                .registersWindowOpener()
                .task { store.start() }
        } label: {
            MenuBarLabel()
        }
        .menuBarExtraStyle(.window)
    }
}

/// `openWindow` só funciona quando vem de uma view dentro de uma janela; o rótulo da barra de menus
/// recebe uma ação inócua. As janelas guardam aqui a ação delas, e quem atende o atalho usa esta.
@MainActor
final class WindowOpener {
    static let shared = WindowOpener()
    var action: OpenWindowAction?

    func openCapture() {
        action?(id: "capture")
        NSApp.activate(ignoringOtherApps: true)
    }
}

extension View {
    /// Registra o `openWindow` desta janela para uso fora das views (atalho global).
    func registersWindowOpener() -> some View { modifier(WindowOpenerRegistration()) }
}

private struct WindowOpenerRegistration: ViewModifier {
    @Environment(\.openWindow) private var openWindow
    func body(content: Content) -> some View {
        content.onAppear { WindowOpener.shared.action = openWindow }
    }
}

/// Rótulo da barra de menus. Fica vivo enquanto o app roda, por isso é quem atende o atalho global
/// mesmo com a janela principal fechada.
private struct MenuBarLabel: View {
    var body: some View {
        Image(systemName: "brain")
            .onReceive(NotificationCenter.default.publisher(for: .agentHubOpenCapture)) { _ in
                WindowOpener.shared.openCapture()
            }
    }
}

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
                .frame(minWidth: 1100, minHeight: 700)
                .task { store.start() }
        }
        .commands {
            CommandGroup(after: .toolbar) {
                Button("Recarregar") {
                    Task { await store.reload() }
                }
                .keyboardShortcut("r", modifiers: .command)
            }
            CommandGroup(after: .newItem) {
                Button("Captura rápida") {
                    NotificationCenter.default.post(name: .agentHubOpenCapture, object: nil)
                }
                .keyboardShortcut("h", modifiers: [.command, .option])
            }
        }

        Window("Captura rápida", id: "capture") {
            QuickCaptureView(showsOpenApp: false)
                .environmentObject(store)
                .frame(width: 360, height: 260)
                .task { store.start() }
        }
        .windowResizability(.contentSize)

        MenuBarExtra {
            QuickCaptureView(showsOpenApp: true)
                .environmentObject(store)
                .registersWindowOpener()
                .frame(width: 360, height: 260)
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

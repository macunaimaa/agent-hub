import AppKit

/// Ferramenta de verificação: com AGENTHUB_SHOT=/caminho.png o app grava a própria janela depois de
/// AGENTHUB_SHOT_DELAY segundos (padrão 4) e encerra. Não pede permissão de gravação de tela.
@MainActor
enum WindowShot {
    static func scheduleIfRequested(store: HubStore) {
        runActionIfRequested(store)
        if ProcessInfo.processInfo.environment["AGENTHUB_APPEARANCE"] == "dark" { NSApp.appearance = NSAppearance(named: .darkAqua) }
        let env = ProcessInfo.processInfo.environment
        guard let path = env["AGENTHUB_SHOT"], !path.isEmpty else { return }
        let delay = Double(env["AGENTHUB_SHOT_DELAY"] ?? "") ?? 4
        if let size = env["AGENTHUB_SHOT_SIZE"]?.split(separator: "x").compactMap({ Double($0) }), size.count == 2 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                NSApp.windows.first { $0.isVisible && $0.title == "Agent Hub" }?
                    .setFrame(NSRect(x: 40, y: 40, width: size[0], height: size[1]), display: true)
            }
        }
        if let offset = Double(env["AGENTHUB_SHOT_SCROLL"] ?? "") {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay - 1.5) {
                func scrollViews(_ view: NSView) -> [NSScrollView] {
                    (view as? NSScrollView).map { [$0] } ?? [] + view.subviews.flatMap(scrollViews)
                }
                guard let root = NSApp.windows.first(where: { $0.isVisible && $0.title == "Agent Hub" })?.contentView else { return }
                let main = scrollViews(root).filter { $0.frame.width > 500 }.max { $0.frame.height < $1.frame.height }
                main?.documentView?.scroll(NSPoint(x: 0, y: offset))
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            let window = NSApp.windows.first { $0.isVisible && $0.title == "Agent Hub" && $0.contentView != nil }
                ?? NSApp.windows.first { $0.isVisible && $0.contentView != nil }
            guard let view = window?.contentView?.superview ?? window?.contentView,
                  let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { exit(2) }
            view.cacheDisplay(in: view.bounds, to: rep)
            if let data = rep.representation(using: .png, properties: [:]) {
                try? data.write(to: URL(fileURLWithPath: path))
            }
            exit(0)
        }
    }
}

extension WindowShot {
    /// AGENTHUB_ACTION="aceita:projeto/D-004" aplica `hub status` na abertura (teste do circuito completo).
    static func runActionIfRequested(_ store: HubStore) {
        guard let raw = ProcessInfo.processInfo.environment["AGENTHUB_ACTION"] else { return }
        let parts = raw.split(separator: ":", maxSplits: 1).map(String.init)
        guard parts.count == 2, let state = RecordState(rawValue: parts[0]) else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) {
            Task { await store.setStatus(gid: parts[1], to: state) }
        }
    }
}

import AppKit
import CryptoKit
import SwiftUI
import WebKit

/// Miniaturas das páginas HTML: um WKWebView fora da tela carrega a página, tira uma foto do topo e a guarda
/// na memória e em disco (Caches/<bundle>/HTMLThumbnails). A chave é caminho + data de modificação + aparência,
/// então editar a página ou trocar entre claro e escuro gera uma foto nova e o resto vem do cache.
@MainActor
final class PageThumbnails {
    static let shared = PageThumbnails()

    /// Janela virtual da página: larga o bastante para o layout de computador aparecer.
    static let viewport = CGSize(width: 1200, height: 780)
    private static let pixelWidth: CGFloat = 640

    private let memory = NSCache<NSString, NSImage>()
    private var failures = Set<String>()
    private var inFlight: [String: Task<NSImage?, Never>] = [:]
    /// As fotos saem uma por vez: um único WebView é reaproveitado e a CPU não dispara com a biblioteca aberta.
    private var queue: Task<Void, Never> = Task {}
    private lazy var directory: URL = {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let url = base.appendingPathComponent(Bundle.main.bundleIdentifier ?? "AgentHub", isDirectory: true)
            .appendingPathComponent("HTMLThumbnails", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        Self.removeStale(in: url)
        return url
    }()

    /// Foto da página, do cache ou recém-tirada. Nil quando a página não abre (placeholder na interface).
    func image(for file: URL, readAccess: URL, dark: Bool) async -> NSImage? {
        guard let key = Self.key(for: file, dark: dark) else { return nil }
        if let hit = memory.object(forKey: key as NSString) { return hit }
        if failures.contains(key) { return nil }
        if let task = inFlight[key] { return await task.value }
        let diskURL = directory.appendingPathComponent(key + ".png")
        if let onDisk = NSImage(contentsOf: diskURL) {
            memory.setObject(onDisk, forKey: key as NSString)
            return onDisk
        }
        let previous = queue
        let task = Task { () -> NSImage? in
            await previous.value
            return await self.render(file: file, readAccess: readAccess, dark: dark)
        }
        queue = Task { _ = await task.value }
        inFlight[key] = task
        let image = await task.value
        inFlight[key] = nil
        if let image {
            memory.setObject(image, forKey: key as NSString)
            if let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
               let png = rep.representation(using: .png, properties: [:]) {
                try? png.write(to: diskURL, options: .atomic)
            }
        } else {
            failures.insert(key)
        }
        return image
    }

    private static func key(for file: URL, dark: Bool) -> String? {
        guard let modified = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date else { return nil }
        let raw = file.standardizedFileURL.path + "|" + String(Int(modified.timeIntervalSince1970)) + "|" + (dark ? "d" : "l")
        let digest = SHA256.hash(data: Data(raw.utf8)).prefix(12).map { String(format: "%02x", $0) }.joined()
        return digest + (dark ? "-dark" : "-light")
    }

    /// Fotos de páginas que mudaram ou sumiram ficam para trás; limpa as que têm mais de um mês.
    private static func removeStale(in directory: URL) {
        let limit = Date().addingTimeInterval(-30 * 86_400)
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
        for file in files {
            let values = try? file.resourceValues(forKeys: [.contentModificationDateKey])
            if let modified = values?.contentModificationDate, modified < limit { try? FileManager.default.removeItem(at: file) }
        }
    }

    // MARK: Renderização

    private var window: NSWindow?
    private var webView: WKWebView?

    private func render(file: URL, readAccess: URL, dark: Bool) async -> NSImage? {
        let web = surface()
        web.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        let loader = LoadWaiter()
        web.navigationDelegate = loader
        loader.expected = web.loadFileURL(file, allowingReadAccessTo: readAccess)
        guard await loader.finished(timeout: 8) else {
            web.stopLoading()
            return nil
        }
        // Fontes e imagens relativas chegam logo depois do didFinish; um respiro evita foto sem estilo.
        try? await Task.sleep(nanoseconds: 450_000_000)
        // Dois quadros de animação: garante que o WebKit já pintou antes da foto.
        _ = try? await web.evaluateJavaScript("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        let config = WKSnapshotConfiguration()
        config.rect = CGRect(origin: .zero, size: Self.viewport)
        config.snapshotWidth = NSNumber(value: Double(Self.pixelWidth))
        let image = try? await web.takeSnapshot(configuration: config)
        web.navigationDelegate = nil
        return image
    }

    /// WebView reaproveitado, preso a uma janela invisível (fora da tela): sem janela o WebKit não pinta.
    private func surface() -> WKWebView {
        if let webView { return webView }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: CGRect(origin: .zero, size: Self.viewport), configuration: configuration)
        let host = NSWindow(contentRect: CGRect(origin: CGPoint(x: -30_000, y: -30_000), size: Self.viewport),
                            styleMask: .borderless, backing: .buffered, defer: false)
        host.isReleasedWhenClosed = false
        host.ignoresMouseEvents = true
        host.hasShadow = false
        host.collectionBehavior = [.transient, .ignoresCycle, .stationary]
        host.contentView = web
        host.orderBack(nil)
        window = host
        webView = web
        return web
    }
}

/// Espera o fim do primeiro carregamento. Links clicados dentro da miniatura nunca navegam.
private final class LoadWaiter: NSObject, WKNavigationDelegate {
    private var continuation: CheckedContinuation<Bool, Never>?
    private var done = false
    /// Só o carregamento pedido conta: o fim de uma navegação antiga não pode liberar a foto antes da hora.
    var expected: WKNavigation?

    @MainActor
    func finished(timeout: Double) async -> Bool {
        await withCheckedContinuation { continuation in
            self.continuation = continuation
            DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in self?.finish(false) }
        }
    }

    private func finish(_ ok: Bool) {
        guard !done else { return }
        done = true
        continuation?.resume(returning: ok)
        continuation = nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if navigation === expected { finish(true) }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if navigation === expected { finish(false) }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if navigation === expected { finish(false) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.navigationType == .linkActivated ? .cancel : .allow)
    }
}

/// A miniatura de uma página, com espaço reservado enquanto a foto sai.
struct PageThumbnail: View {
    @Environment(\.colorScheme) private var scheme
    let file: URL?
    let readAccess: URL
    @State private var image: NSImage?
    @State private var failed = false

    var body: some View {
        ZStack {
            Rectangle().fill(scheme == .dark ? Color.white.opacity(0.06) : Color.black.opacity(0.045))
            if let image {
                Image(nsImage: image)
                    .resizable()
                    .aspectRatio(contentMode: .fill)
                    .transition(.opacity)
            } else {
                Image(systemName: failed ? "doc.richtext" : "photo")
                    .font(.system(size: 26, weight: .light))
                    .foregroundStyle(.tertiary)
                    .symbolEffect(.pulse, isActive: !failed)
            }
        }
        .aspectRatio(PageThumbnails.viewport.width / PageThumbnails.viewport.height, contentMode: .fit)
        .clipped()
        .task(id: (file?.path ?? "") + (scheme == .dark ? "d" : "l")) {
            guard let file else { failed = true; return }
            let loaded = await PageThumbnails.shared.image(for: file, readAccess: readAccess, dark: scheme == .dark)
            withAnimation(.easeOut(duration: 0.25)) {
                image = loaded
                failed = loaded == nil
            }
        }
    }
}

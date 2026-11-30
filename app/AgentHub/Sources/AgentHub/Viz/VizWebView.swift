import AppKit
import Foundation
import SwiftUI
import WebKit

/// Trecho selecionado numa visualização HTML (enviado pelo JS do AnnotatorScript).
struct VizSelection: Equatable {
    let exato: String
    let prefixo: String
    let sufixo: String
}

/// Marca a ser desenhada na visualização. Codificada em JSON e enviada a `window.__hubSetHighlights`.
struct VizHighlight: Codable, Equatable {
    let id: String
    let exato: String
    let prefixo: String
    let sufixo: String
    let estado: String
}

struct VizWebView: NSViewRepresentable {
    let fileURL: URL                     // HTML a exibir
    let readAccessURL: URL               // pasta do projeto (permite CSS/imagens relativas)
    var fragment: String? = nil
    let highlights: [VizHighlight]
    var onSelection: (VizSelection) -> Void
    var onHighlightClick: (String) -> Void   // id da anotação

    var followPage: ((URL) -> Bool)? = nil

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeNSView(context: Context) -> WKWebView {
        let controller = WKUserContentController()
        controller.addUserScript(
            WKUserScript(source: AnnotatorScript.source, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        )
        // WKUserContentController retém o handler; o proxy fraco evita ciclo com o Coordinator.
        controller.add(WeakMessageHandler(context.coordinator), name: "hub")

        let configuration = WKWebViewConfiguration()
        configuration.userContentController = controller

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        return webView
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        let coordinator = context.coordinator
        coordinator.followPage = followPage
        coordinator.onSelection = onSelection
        coordinator.onHighlightClick = onHighlightClick
        coordinator.highlights = highlights

        let mtime = modificationDate(of: fileURL)
        var components = URLComponents(url: fileURL, resolvingAgainstBaseURL: false)
        components?.fragment = fragment
        let requestedURL = components?.url ?? fileURL
        let needsLoad = coordinator.loadedURL != requestedURL || coordinator.loadedMTime != mtime
        if needsLoad {
            coordinator.loadedURL = requestedURL
            coordinator.loadedMTime = mtime
            coordinator.isLoaded = false
            coordinator.appliedJSON = nil
            webView.loadFileURL(requestedURL, allowingReadAccessTo: readAccessURL)
        } else {
            coordinator.applyHighlights(in: webView)
        }
    }

    static func dismantleNSView(_ nsView: WKWebView, coordinator: Coordinator) {
        nsView.configuration.userContentController.removeScriptMessageHandler(forName: "hub")
    }

    private func modificationDate(of url: URL) -> Date? {
        let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
        return attributes?[.modificationDate] as? Date
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var followPage: ((URL) -> Bool)?
        var onSelection: (VizSelection) -> Void = { _ in }
        var onHighlightClick: (String) -> Void = { _ in }
        var highlights: [VizHighlight] = []
        var loadedURL: URL?
        var loadedMTime: Date?
        var isLoaded = false
        var appliedJSON: String?

        /// Envia a lista atual de marcas ao JS, somente se mudou desde a última vez.
        func applyHighlights(in webView: WKWebView) {
            guard isLoaded else { return }
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.sortedKeys]
            guard let data = try? encoder.encode(highlights),
                  let json = String(data: data, encoding: .utf8) else { return }
            if json == appliedJSON { return }
            appliedJSON = json
            webView.evaluateJavaScript("window.__hubSetHighlights(\(json));", completionHandler: nil)
        }

        // MARK: WKScriptMessageHandler

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any],
                  let type = body["type"] as? String else { return }
            switch type {
            case "selection":
                let exato = Coordinator.text(body["exato"]).trimmingCharacters(in: .whitespacesAndNewlines)
                guard !exato.isEmpty else { return }
                let selection = VizSelection(
                    exato: exato,
                    prefixo: Coordinator.text(body["prefixo"]),
                    sufixo: Coordinator.text(body["sufixo"])
                )
                onSelection(selection)
            case "click":
                let id = Coordinator.text(body["id"])
                guard !id.isEmpty else { return }
                onHighlightClick(id)
            default:
                break
            }
        }

        private static func text(_ value: Any?) -> String {
            (value as? String) ?? ""
        }

        // MARK: WKNavigationDelegate

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            isLoaded = true
            appliedJSON = nil
            applyHighlights(in: webView)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url,
                  let scheme = url.scheme?.lowercased() else {
                decisionHandler(.allow)
                return
            }
            if url.isFileURL, navigationAction.navigationType == .linkActivated,
               navigationAction.targetFrame?.isMainFrame != false,
               url.standardizedFileURL.path != loadedURL?.standardizedFileURL.path,
               followPage?(url) == true {
                decisionHandler(.cancel)
                return
            }
            let isWeb = scheme == "http" || scheme == "https"
            if isWeb && (navigationAction.navigationType == .linkActivated || navigationAction.targetFrame == nil) {
                NSWorkspace.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }
    }
}

/// Proxy fraco para WKScriptMessageHandler: evita que o WKUserContentController mantenha o Coordinator vivo.
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?

    init(_ target: WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

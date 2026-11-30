import AppKit
import SwiftUI

/// Inspetor à direita: detalhe do item selecionado (ou notas do projeto) e comentários, com compositor fixo.
struct InspectorView: View {
    @EnvironmentObject var store: HubStore
    var onClose: () -> Void
    var open: (HubLocation) -> Void

    var body: some View {
        if let project = store.selectedProject {
            let item = store.selectedItem
            let threadCount = (item.map { project.threads(for: $0) } ?? project.projectThreads).count
            VStack(spacing: 0) {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 18) {
                            if let item {
                                ItemHeader(project: project, item: item)
                                if item.kind != .viz {
                                    ItemFields(project: project, item: item, open: open)
                                }
                            } else {
                                VStack(alignment: .leading, spacing: 4) {
                                    ProjectTag(name: project.nome)
                                    Text("Notas do projeto").font(.system(size: 20, weight: .bold))
                                }
                            }
                            Divider()
                            ThreadList(item: item)
                            Color.clear.frame(height: 1).id("fim")
                        }
                        .padding(20)
                    }
                    .onChange(of: store.focusedMessageID ?? store.focusedThreadID, initial: true) { _, id in
                        guard let id else { return }
                        proxy.scrollTo(id, anchor: .center)
                    }
                    .onChange(of: store.focusedField, initial: true) { _, field in
                        guard let field, store.selectedTurnIndex == nil, store.focusedThreadID == nil else { return }
                        proxy.scrollTo(FieldAnchor(key: field), anchor: .top)
                    }
                    .onChange(of: store.selectedTurnIndex, initial: true) { _, index in
                        guard let index else { return }
                        proxy.scrollTo(TurnAnchor(index: index), anchor: .top)
                    }
                    .onChange(of: threadCount) { _, _ in
                        withAnimation { proxy.scrollTo("fim", anchor: .bottom) }
                    }
                }
                Composer(target: item.map(AnnotationTarget.forItem) ?? .projeto,
                         project: project.nome,
                         placeholder: item == nil ? "Escreva uma nota do projeto" : "Escreva um comentário")
            }
            .id(project.nome + "|" + (item?.id ?? ""))
        } else {
            EmptyHint(symbol: "sidebar.right", title: "Nada selecionado",
                      message: "Escolha um item na lista para ver os detalhes e comentar.")
        }
    }
}

private struct ItemHeader: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let project: HubProject
    let item: HubItem

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                KindMarker(kind: item.kind, size: 20)
                Text(item.kind?.singular ?? item.tipo)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(item.kind?.color ?? .secondary)
                if !(item.id.hasPrefix("S:") || item.id.hasPrefix("V:")) {
                    Text(item.id).font(.caption.weight(.medium)).foregroundStyle(.secondary)
                }
                Spacer()
                ProjectTag(name: project.nome)
            }
            Text(highlighted(item.titulo.isEmpty ? item.arquivo : item.titulo, terms: store.findTerms, accent: accent))
                .font(.system(size: 19, weight: .bold))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 6) {
                MetaChip(symbol: "calendar", text: formatDay(item.data))
                if item.feito == true {
                    MetaChip(symbol: "checkmark", text: "feito")
                } else if !item.status.isEmpty {
                    MetaChip(symbol: "flag", text: item.status)
                } else if item.feito == false && item.resposta?.isEmpty != false {
                    MetaChip(symbol: "clock", text: "Aberta")
                }
                Button {
                    let url = item.caminho.map { URL(fileURLWithPath: $0) }
                        ?? URL(fileURLWithPath: project.caminho).appendingPathComponent(item.arquivo)
                    NSWorkspace.shared.open(url)
                } label: {
                    MetaChip(symbol: item.kind == .viz ? "safari" : "doc.text", text: item.arquivo)
                }
                .buttonStyle(.plain)
                .id(FieldAnchor(key: "arquivo"))
                .help(item.kind == .viz ? "Abrir no navegador" : "Abrir o arquivo no editor padrão")
            }
        }
    }
}

private struct MetaChip: View {
    let symbol: String
    let text: String

    var body: some View {
        Label(text, systemImage: symbol)
            .font(.caption)
            .lineLimit(1)
            .truncationMode(.middle)
            .foregroundStyle(.secondary)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(Color.primary.opacity(0.05), in: Capsule())
    }
}

private struct ItemFields: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let project: HubProject
    let item: HubItem
    var open: (HubLocation) -> Void

    /// Campos mais úteis primeiro; o resto em ordem alfabética. Status já aparece no cabeçalho.
    private static let preferredOrder = [
        "decisão", "contexto", "fonte", "evidência", "revisitar se", "alternativas", "substitui",
        "valor", "suposição adotada", "impacto se errado", "dono", "bloqueia", "resolvida",
        "pedido", "agente", "tarefa", "conversa", "sessão",
    ]

    private var fields: [(key: String, value: String)] {
        item.campos.filter { !$0.value.isEmpty && $0.key != "status" }
            .sorted { a, b in
                let ia = Self.preferredOrder.firstIndex(of: a.key) ?? Int.max
                let ib = Self.preferredOrder.firstIndex(of: b.key) ?? Int.max
                return ia == ib ? a.key < b.key : ia < ib
            }
            .map { (key: $0.key, value: $0.value) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let resposta = item.resposta, !resposta.isEmpty {
                field("Sua resposta", resposta).id(FieldAnchor(key: "resposta"))
            }
            ForEach(fields, id: \.key) { f in
                field(fieldLabel(f.key), f.value).id(FieldAnchor(key: f.key))
            }
            if item.kind == .sessao {
                turns
            } else if (fields.isEmpty || store.focusedField == "texto"), !item.texto.isEmpty {
                Text(highlighted(item.texto, terms: store.findTerms, accent: accent)).font(.callout).textSelection(.enabled)
                    .id(FieldAnchor(key: "texto"))
            }
            ReferenceLinks(project: project, text: item.texto, excluding: item.id, open: open)
        }
    }

    private func field(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.secondary)
            Text(highlighted(value, terms: store.findTerms, accent: accent))
                .font(.system(size: 13))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Turnos da conversa como linha do tempo.
    @ViewBuilder
    private var turns: some View {
        let list = item.turnos ?? []
        if list.isEmpty {
            Text(highlighted(item.texto, terms: store.findTerms, accent: accent)).font(.callout).textSelection(.enabled)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(list.enumerated()), id: \.offset) { index, turn in
                    HStack(alignment: .top, spacing: 10) {
                        VStack(spacing: 0) {
                            Circle().fill(ItemKind.sessao.color).frame(width: 7, height: 7).padding(.top, 5)
                            if index < list.count - 1 {
                                Rectangle().fill(Color.secondary.opacity(0.25)).frame(width: 1)
                            }
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            Text(turn.hora).font(.system(size: 12, weight: .semibold))
                            Text(highlighted(turn.texto, terms: store.findTerms, accent: accent))
                                .font(.system(size: 12.5))
                                .foregroundStyle(.secondary)
                                .textSelection(.enabled)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(8)
                        .background(index == store.selectedTurnIndex ? accent.opacity(0.11) : .clear,
                                    in: RoundedRectangle(cornerRadius: 8))
                        .padding(.bottom, 6)
                    }
                    .id(TurnAnchor(index: index))
                }
            }
        }
    }
}

private struct TurnAnchor: Hashable {
    let index: Int
}

private struct FieldAnchor: Hashable {
    let key: String
}

struct ReferenceLinks: View {
    let project: HubProject
    let text: String
    var excluding: String? = nil
    var open: (HubLocation) -> Void

    private var references: [HubItem] {
        let words = Set(text.split { !$0.isLetter && !$0.isNumber && $0 != "-" }.map(String.init))
        return project.itens.filter { item in
            item.id != excluding && (words.contains(item.id)
                || ((item.kind == .sessao || item.kind == .viz) && text.contains(item.arquivo)))
        }
    }

    private var files: [String] {
        let pattern = #"(?<![\w/])(?:AGORA\.md|(?:[\w.-]+/)+[\w.-]+\.[\w]+)(?![\w/])"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        let root = URL(fileURLWithPath: project.caminho).resolvingSymlinksInPath()
        let names = regex.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap {
            Range($0.range, in: text).map { String(text[$0]) }
        }
        var seen = Set<String>()
        let itemPaths = Set(references.map(\.arquivo))
        return names.filter { name in
            guard !itemPaths.contains(name), seen.insert(name).inserted else { return false }
            let url = root.appendingPathComponent(name).resolvingSymlinksInPath().standardizedFileURL
            return url.path.hasPrefix(root.path + "/") && FileManager.default.fileExists(atPath: url.path)
        }
    }

    var body: some View {
        let items = references
        let paths = files
        if !items.isEmpty || !paths.isEmpty {
            VStack(alignment: .leading, spacing: 5) {
                ForEach(items) { item in
                    Button {
                        open(HubLocation(project: project.nome, itemID: item.id))
                    } label: {
                        Label(item.kind == .sessao || item.kind == .viz ? item.titulo : item.id + " · " + item.titulo,
                              systemImage: "arrow.up.right")
                            .lineLimit(2)
                    }
                    .buttonStyle(.link)
                }
                ForEach(paths, id: \.self) { path in
                    Button {
                        NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho).appendingPathComponent(path))
                    } label: {
                        Label(path, systemImage: "doc.text").lineLimit(1)
                    }
                    .buttonStyle(.link)
                }
            }
            .font(.caption)
        }
    }
}

struct FocusSourceView: View {
    @EnvironmentObject var store: HubStore
    let location: HubLocation
    var open: (HubLocation) -> Void

    var body: some View {
        let project = store.project(named: location.project)
        let item = project?.itens.first { $0.id == location.itemID }
        if location.threadID == nil, item?.kind == .viz, let project, let path = item?.caminho {
            VizWebView(fileURL: URL(fileURLWithPath: path),
                       readAccessURL: URL(fileURLWithPath: project.caminho, isDirectory: true),
                       fragment: location.fragment, highlights: [], onSelection: { _ in }, onHighlightClick: { _ in },
                       followPage: { url in
                           guard let page = project.htmlPage(at: url) else { return false }
                           open(HubLocation(project: project.nome, itemID: page.id, fragment: URLComponents(url: url, resolvingAgainstBaseURL: false)?.fragment))
                           return true
                       })
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let project, let item {
                        ItemHeader(project: project, item: item)
                    }
                    if location.projectState == true, let project {
                        Text(markdown(project.agoraTexto)).textSelection(.enabled)
                        ReferenceLinks(project: project, text: project.agoraTexto, open: open)
                    } else if let id = location.threadID, let thread = project?.anotacoes.first(where: { $0.id == id }) {
                        focusedThread(thread)
                    } else if let project, let item {
                        if let index = location.turnIndex, let turns = item.turnos, turns.indices.contains(index) {
                            let turn = turns[index]
                            Text(turn.hora).font(.callout.weight(.semibold)).foregroundStyle(.secondary)
                            Text(markdown(turn.texto)).textSelection(.enabled)
                            ReferenceLinks(project: project, text: turn.texto, excluding: item.id, open: open)
                        } else {
                            ItemFields(project: project, item: item, open: open)
                        }
                    } else {
                        EmptyHint(symbol: "doc.questionmark", title: "Registro indisponível",
                                  message: "Seu rascunho continua disponível.")
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(22)
            }
        }
    }

    private func focusedThread(_ thread: AnnotationThread) -> some View {
        VStack(alignment: .leading, spacing: 15) {
            if let id = location.messageID, let reply = thread.respostas.first(where: { $0.id == id }) {
                message(reply.texto, author: reply.autor, date: reply.t)
                Divider()
            }
            message(thread.texto, author: thread.autor, date: thread.t)
            ForEach(thread.respostas.filter { $0.id != location.messageID }) { reply in
                Divider()
                message(reply.texto, author: reply.autor, date: reply.t)
            }
        }
    }

    private func message(_ text: String?, author: String, date: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(authorLabel(author) + " · " + formatDay(String(date.prefix(10))))
                .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            Text(markdown(text ?? "")).textSelection(.enabled)
        }
    }
}

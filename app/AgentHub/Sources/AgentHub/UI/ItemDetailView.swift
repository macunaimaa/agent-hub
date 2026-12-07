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
                        proxy.scrollTo(StoryAnchor(index: index), anchor: .top)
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
        let state = store.state(of: item, in: project.nome)
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                KindMarker(kind: item.kind, size: 26)
                Text(item.kind?.singular ?? item.tipo)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(item.kind?.textColor ?? .secondary)
                Spacer(minLength: 6)
                ProjectTag(name: project.nome)
            }
            if item.isRecord || state != nil || item.isExpired || item.isOverdue {
                FlowLayout(spacing: 8, lineSpacing: 6) {
                    if item.isRecord { GlobalID(project: project.nome, item: item, size: 13.5) }
                    if let state { StateBadge(state: state) }
                    if item.isExpired { ExpiredBadge() } else if item.isOverdue { ExpiredBadge(text: "Prazo vencido") }
                    if !item.isSensitive { DecisionBadges(item: item) }
                }
            }
            let demoted = item.leadsWithSummary && !item.isSensitive
            Text(highlighted(item.titulo.isEmpty ? item.arquivo : item.titulo, terms: store.findTerms, accent: accent))
                .font(.system(size: demoted ? 15 : 21, weight: demoted ? .semibold : .bold))
                .foregroundStyle(demoted ? Theme.body2 : Color.primary)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 6) {
                MetaChip(symbol: "calendar", text: formatDay(item.data))
                if item.feito == true {
                    MetaChip(symbol: "checkmark", text: "feito")
                } else if state == nil, !item.status.isEmpty {
                    MetaChip(symbol: "flag", text: item.status)
                } else if state == nil, item.feito == false && item.resposta?.isEmpty != false {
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
            .font(.system(size: 12.5))
            .lineLimit(1)
            .truncationMode(.middle)
            .foregroundStyle(Theme.body2)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(Color.primary.opacity(0.06), in: Capsule())
    }
}

/// Faixa de ação sobre uma decisão proposta (ou dado ainda não verificado).
private struct DecisionActions: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let project: HubProject
    let item: HubItem
    @State private var busy = false

    var body: some View {
        let state = store.state(of: item, in: project.nome)
        if item.kind == .decisao, state == .proposta {
            SurfaceCard(accent: RecordState.proposta.color, padding: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    Label("O agente propôs esta decisão", systemImage: RecordState.proposta.symbol)
                        .font(.system(size: 14.5, weight: .bold)).foregroundStyle(RecordState.proposta.color)
                    Text("Ela só vale depois que você aceitar. Se deixar pendente, ela sai da sua fila e continua registrada.")
                        .font(.system(size: 13.5)).foregroundStyle(Theme.body2).fixedSize(horizontal: false, vertical: true)
                    if let fallback = item.explicacao?.seNaoResponder.clean {
                        Label("Se você não responder: " + fallback, systemImage: "arrow.turn.down.right")
                            .font(.system(size: 13.5, weight: .semibold)).foregroundStyle(Theme.body2)
                    }
                    FlowLayout(spacing: 8, lineSpacing: 8) {
                        Button { set(.aceita) } label: { Label("Aceitar", systemImage: "checkmark") }
                            .discoverButton(RecordState.aceita.color, prominent: true)
                        Button { set(.pendente) } label: { Label("Deixar pendente", systemImage: "hourglass") }
                            .discoverButton(RecordState.pendente.color)
                    }
                    .disabled(busy)
                }
            }
        } else if item.kind == .decisao, let state {
            StateMenu(state: state, busy: busy, set: set)
        } else if item.kind == .dado, state == .naoVerificada {
            SurfaceCard(accent: RecordState.naoVerificada.color, padding: 14) {
                HStack {
                    Label("Este dado ainda não foi verificado", systemImage: RecordState.naoVerificada.symbol)
                        .font(.system(size: 14, weight: .semibold)).foregroundStyle(RecordState.naoVerificada.color)
                    Spacer()
                    Button { set(.aceita) } label: { Label("Marcar como verificado", systemImage: "checkmark") }
                        .discoverButton(RecordState.aceita.color)
                        .disabled(busy)
                }
            }
        }
    }

    private func set(_ state: RecordState) {
        busy = true
        Task {
            await store.setStatus(gid: store.gid(item, in: project.nome), to: state)
            busy = false
        }
    }
}

/// Qualquer decisão já decidida pode mudar de estado de novo: aceitar e deixar pendente nunca são finais.
private struct StateMenu: View {
    let state: RecordState
    let busy: Bool
    let set: (RecordState) -> Void
    private let options: [(RecordState, String)] = [(.aceita, "Aceitar"), (.pendente, "Deixar pendente"),
                                                    (.proposta, "Voltar para proposta"), (.naoVerificada, "Marcar como não verificada")]

    var body: some View {
        HStack(spacing: 10) {
            StateBadge(state: state)
            Spacer(minLength: 8)
            Menu("Mudar estado") {
                ForEach(options.filter { $0.0 != state }, id: \.0) { option in
                    Button(option.1) { set(option.0) }
                }
            }
            .menuStyle(.borderlessButton)
            .fixedSize()
            .help("Mudou de ideia? O estado pode ser trocado a qualquer momento.")
            .disabled(busy || state == .substituida)
        }
    }
}

/// Título pequeno + corpo legível. Cada pergunta ("Por quê?", "Quando?") tem o seu lugar.
private struct LabeledSection<Content: View>: View {
    let symbol: String
    let title: String
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Label(title, systemImage: symbol)
                .font(.system(size: 12.5, weight: .bold))
                .foregroundStyle(.secondary)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Texto com links reconhecidos (http, e-mail) clicáveis.
func linkified(_ text: String) -> AttributedString {
    var result = markdown(text)
    guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return result }
    let plain = String(result.characters)
    for match in detector.matches(in: plain, range: NSRange(plain.startIndex..., in: plain)) {
        guard let url = match.url, let range = Range(match.range, in: plain),
              let lower = result.characters.index(result.startIndex, offsetBy: plain.distance(from: plain.startIndex, to: range.lowerBound), limitedBy: result.endIndex),
              let upper = result.characters.index(result.startIndex, offsetBy: plain.distance(from: plain.startIndex, to: range.upperBound), limitedBy: result.endIndex) else { continue }
        result[lower..<upper].link = url
        result[lower..<upper].underlineStyle = .single
    }
    return result
}

private struct ItemFields: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let project: HubProject
    let item: HubItem
    var open: (HubLocation) -> Void
    @State private var revealed = false
    @State private var showMore = false

    /// Campos do registro que o bloco de explicação já cobre.
    private static let explained: Set<String> = [
        "alternativas", "fonte", "prazo", "expira", "se não responder", "responsável", "agente", "porque", "porquê",
        "suposição adotada", "suposições", "status", "projeto", "decisão", "valor", "pedido",
    ]

    /// Campos que uma decisão já mostra no alto (resumo, explicação visual, contexto).
    private static let decisionLead: Set<String> = ["contexto", "em resumo", "impacto", "explicação"]

    private static let preferredOrder = [
        "decisão", "contexto", "fonte", "evidência", "revisitar se", "alternativas", "substitui",
        "valor", "suposição adotada", "impacto se errado", "dono", "bloqueia", "resolvida",
        "pedido", "agente", "tarefa", "conversa", "sessão",
    ]

    private func sorted(_ campos: [String: String], excluding: Set<String> = []) -> [(key: String, value: String)] {
        campos.filter { !$0.value.isEmpty && !excluding.contains($0.key) && $0.key != "status" }
            .sorted { a, b in
                let ia = Self.preferredOrder.firstIndex(of: a.key) ?? Int.max
                let ib = Self.preferredOrder.firstIndex(of: b.key) ?? Int.max
                return ia == ib ? a.key < b.key : ia < ib
            }
            .map { (key: $0.key, value: $0.value) }
    }

    /// O que foi decidido / medido / pedido, em destaque.
    private var lead: (label: String, text: String)? {
        let c = item.campos
        switch item.kind {
        case .decisao: return c["decisão"].map { ("Decisão", $0) }
        case .dado: return c["valor"].map { ("Valor", $0) }
        default: return nil
        }
    }

    var body: some View {
        if item.kind == .sessao {
            SessionStoryView(project: project, item: item, selectedTurn: store.selectedTurnIndex, open: open)
        } else {
            let content = VStack(alignment: .leading, spacing: 18) {
                if item.kind == .decisao {
                    decisionReading
                } else {
                    DecisionActions(project: project, item: item)
                }
                if let resposta = item.resposta, !resposta.isEmpty {
                    LabeledSection(symbol: "arrowshape.turn.up.left", title: "Sua resposta") {
                        Text(highlighted(resposta, terms: store.findTerms, accent: accent)).font(.system(size: 15)).textSelection(.enabled)
                    }.id(FieldAnchor(key: "resposta"))
                }
                if item.kind != .decisao, let lead { leadSection(lead) }
                if let explanation = item.explicacao { explanationSections(explanation) }
                if !item.commits.isNilOrEmpty { commits }
                otherFields
                ReferenceLinks(project: project, text: item.texto, excluding: item.id, open: open)
            }
            if item.isSensitive && !revealed {
                content
                    .sensitiveBlur(true)
                    .overlay {
                        VStack(spacing: 10) {
                            Image(systemName: "lock.fill").font(.system(size: 22, weight: .semibold))
                            Text("Conteúdo sensível").font(.system(size: 15, weight: .semibold))
                            Button { withAnimation(Motion.spring) { revealed = true } } label: { Label("Mostrar", systemImage: "eye") }
                                .discoverButton(accent)
                        }
                    }
            } else {
                content
            }
        }
    }

    private func leadSection(_ lead: (label: String, text: String)) -> some View {
        section("checkmark.seal", lead.label, lead.text, big: true).id(FieldAnchor(key: lead.label.lowercased()))
    }

    /// Ordem de leitura de uma decisão: em resumo, explicação visual, contexto, decisão e só então a ação.
    @ViewBuilder
    private var decisionReading: some View {
        DecisionSummary(item: item, size: 21).id(FieldAnchor(key: "em resumo"))
        explanationCard
        if let context = item.context { section("text.alignleft", "Contexto", context).id(FieldAnchor(key: "contexto")) }
        if let lead { leadSection(lead) }
        DecisionActions(project: project, item: item)
    }

    @ViewBuilder
    private var explanationCard: some View {
        if let page = project.explanationPage(for: item) {
            SurfaceCard(accent: Theme.explanationFill, padding: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    ExplanationButton { open(HubLocation(project: project.nome, itemID: page.id)) }
                    Text("Antes e depois, fluxo e como desfazer, em uma página.")
                        .font(.system(size: 13)).foregroundStyle(Theme.body2)
                        .fixedSize(horizontal: false, vertical: true)
                    if item.explanationState == .rascunho {
                        Label("Em rascunho: o agente ainda não terminou de preencher esta página.", systemImage: "pencil.line")
                            .font(.system(size: 13, weight: .semibold)).foregroundStyle(StateWarning.color)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .id(FieldAnchor(key: "explicação"))
        } else if item.explanationState == .falta {
            GapNote(title: "Explicação visual ausente",
                    detail: "Esta decisão tem impacto alto e o agente ainda não criou a página que a explica. Peça nos comentários.")
        }
    }

    @ViewBuilder
    private func explanationSections(_ e: ItemExplanation) -> some View {
        if e.whyIsMissing {
            GapNote(title: "porquê não registrado", detail: "O agente não explicou o motivo desta decisão. Pergunte a ele nos comentários.")
                .id(FieldAnchor(key: "porque"))
        } else if let why = e.porque.clean {
            section("questionmark.circle", "Por quê", why).id(FieldAnchor(key: "porque"))
        }
        if let v = e.alternativas.clean { section("arrow.triangle.branch", "Alternativas", v).id(FieldAnchor(key: "alternativas")) }
        if let v = e.suposicoes.clean { section("lightbulb", "Suposições", v).id(FieldAnchor(key: "suposição adotada")) }
        if let v = e.fonte.clean { section("link", "Fonte", v).id(FieldAnchor(key: "fonte")) }
        if let v = e.prazo.clean { section("calendar", "Prazo", v + (dueLabel(e.expira.clean, today: store.today).map { " · " + $0.text } ?? "")) }
        else if let due = dueLabel(e.expira.clean, today: store.today) { section("calendar", "Prazo", due.text) }
        if let v = e.seNaoResponder.clean { section("arrow.turn.down.right", "Se você não responder", v) }
        if let v = e.responsavel.clean { section("person", "Responsável", v) }
        if let v = e.agente.clean { section("sparkles", "Agente", fieldLabel(v)) }
    }

    private var commits: some View {
        LabeledSection(symbol: "point.topleft.down.to.point.bottomright.curvepath", title: "Commits") {
            VStack(alignment: .leading, spacing: 7) {
                ForEach(item.commits ?? [], id: \.hash) { commit in
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        Button {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(commit.hash, forType: .string)
                        } label: {
                            Text(commit.hash.prefix(7))
                                .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                                .padding(.horizontal, 7).padding(.vertical, 2)
                                .background(Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 5))
                        }
                        .buttonStyle(.plain)
                        .help("Copiar o hash")
                        VStack(alignment: .leading, spacing: 1) {
                            Text(commit.titulo ?? "").font(.system(size: 14)).fixedSize(horizontal: false, vertical: true)
                            Text([commit.data, commit.repo.map { ($0 as NSString).lastPathComponent }]
                                .compactMap { $0 }.joined(separator: " · "))
                                .font(.system(size: 12)).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    /// Campos que a explicação não cobre. Sem explicação (hub antigo), todos aparecem como seções.
    @ViewBuilder
    private var otherFields: some View {
        let covered = item.explicacao == nil ? Set<String>() : Self.explained.union(item.kind == .decisao ? Self.decisionLead : [])
        let fields = sorted(item.campos, excluding: covered.union(lead == nil ? [] : [item.kind == .dado ? "valor" : "decisão"]))
        if item.explicacao == nil {
            ForEach(fields, id: \.key) { f in section(symbol(f.key), fieldLabel(f.key), f.value).id(FieldAnchor(key: f.key)) }
            if fields.isEmpty && lead == nil, !item.texto.isEmpty {
                Text(highlighted(item.texto, terms: store.findTerms, accent: accent)).font(.system(size: 14)).textSelection(.enabled)
                    .id(FieldAnchor(key: "texto"))
            }
        } else if !fields.isEmpty {
            DisclosureGroup(isExpanded: $showMore) {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach(fields, id: \.key) { f in section(symbol(f.key), fieldLabel(f.key), f.value).id(FieldAnchor(key: f.key)) }
                }
                .padding(.top, 10)
            } label: {
                Text("Mais detalhes").font(.system(size: 13, weight: .semibold))
            }
        }
    }

    private func symbol(_ key: String) -> String {
        switch key {
        case "contexto": return "text.alignleft"
        case "revisitar se": return "arrow.triangle.2.circlepath"
        case "alternativas": return "arrow.triangle.branch"
        case "fonte": return "link"
        case "bloqueia": return "hand.raised"
        case "tarefa": return "tag"
        case "sessão", "conversa": return "text.bubble"
        default: return "circle.fill"
        }
    }

    private func section(_ symbol: String, _ title: String, _ text: String, big: Bool = false) -> some View {
        LabeledSection(symbol: symbol, title: title) {
            Text(highlightedLinks(text))
                .font(.system(size: big ? 16 : 14.5, weight: big ? .medium : .regular))
                .tint(accent)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func highlightedLinks(_ text: String) -> AttributedString {
        store.findTerms.isEmpty ? linkified(text) : highlighted(text, terms: store.findTerms, accent: accent)
    }
}

extension Optional where Wrapped: Collection {
    var isNilOrEmpty: Bool { self?.isEmpty ?? true }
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

import AppKit
import SwiftUI

/// Uma coisa que espera pelo dono: decisão proposta, dúvida ou necessidade.
struct NeedItem: Identifiable {
    let pending: PendingItem
    let item: HubItem?
    let state: RecordState?
    let gid: String
    var id: String { gid }
    var project: String { pending.projeto }
    var isProposal: Bool { pending.tipo == "decisao" && state == .proposta }

    /// Quanto menor, mais urgente: expirado, prazo, proposta, bloqueio, resto.
    func urgency(today: String) -> Int {
        if item?.isExpired == true || pending.expirado == true || pending.vencido == true
            || dueLabel(pending.expira.clean, today: today)?.overdue == true { return 0 }
        if pending.expira.clean != nil || pending.prazo.clean != nil { return 1 }
        if isProposal { return 2 }
        if item?.kind == .necessidade, item?.campos["bloqueia"] != nil { return 3 }
        return 4
    }
}

enum HomeTab: String, CaseIterable {
    case agora = "Precisa de você"
    case panorama = "Panorama"
}

/// Primeira tela: o que precisa de você agora, o que ficou sem registro e a pulsação de cada projeto.
struct HomeView: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Binding var tab: HomeTab
    @Binding var projectFilter: String?
    @Binding var panoramaFilter: ReviewFilter
    @Binding var panoramaExpanded: String?
    @Binding var panoramaPosition: String?
    var open: (HubLocation) -> Void
    var openTimeline: (String) -> Void
    var showShortcuts: () -> Void

    @AppStorage("hub.welcomed") private var welcomed = false
    @State private var focused: String?
    @State private var toast: String?
    @State private var showAllQuestions = false
    @FocusState private var hasFocus: Bool

    private var needs: [NeedItem] {
        guard let snapshot = store.snapshot else { return [] }
        let today = store.today
        return snapshot.precisaDeVoce.compactMap { pending -> NeedItem? in
            let item = store.project(named: pending.projeto)?.itens.first { $0.id == pending.itemID }
            let gid = pending.gid ?? item?.gid ?? (pending.projeto + "/" + pending.itemID)
            let state = store.optimisticStates[gid] ?? pending.recordState ?? item?.recordState
            if pending.tipo == "decisao", let state, !state.needsYou || state == .pendente { return nil }
            if let filter = projectFilter, filter != pending.projeto { return nil }
            return NeedItem(pending: pending, item: item, state: state, gid: gid)
        }
        .sorted { a, b in
            let (ua, ub) = (a.urgency(today: today), b.urgency(today: today))
            return ua == ub ? (a.item?.data ?? "") > (b.item?.data ?? "") : ua < ub
        }
    }

    private func explanationPage(for need: NeedItem) -> HubItem? {
        guard let item = need.item else { return nil }
        return store.project(named: need.project)?.explanationPage(for: item)
    }

    private var ghosts: [(project: String, session: UnloggedSession)] {
        store.projects.flatMap { project in
            (project.sessoesSemRegistro ?? []).map { (project.nome, $0) }
        }
        .filter { projectFilter == nil || $0.project == projectFilter }
        .sorted { ($0.session.inicio ?? "") > ($1.session.inicio ?? "") }
    }

    var body: some View {
        let list = needs
        Group {
            if tab == .agora {
                ScrollView {
                    ReadingColumn {
                        VStack(alignment: .leading, spacing: 0) {
                            hero(count: list.count)
                            if !welcomed { firstRun.padding(.top, 22).transition(.scale(scale: 0.95).combined(with: .opacity)) }
                            tabs.padding(.top, 24)
                            agora(list)
                        }
                        .padding(.bottom, 44)
                    }
                }
            } else {
                VStack(spacing: 0) {
                    ReadingColumn { tabs.padding(.top, 26).padding(.bottom, 4) }
                    PanoramaView(filter: $panoramaFilter, expanded: $panoramaExpanded, position: $panoramaPosition,
                                 showsTitle: false, open: open, timeline: openTimeline)
                }
            }
        }
        .background(alignment: .topLeading) {
            // O foco fica num ponto invisível: se a própria rolagem fosse focável, o macOS a levaria até o foco.
            Color.clear.frame(width: 1, height: 1)
                .focusable()
                .focusEffectDisabled()
                .focused($hasFocus)
                .onKeyPress { press in handleKey(press, list: list) }
        }
        .onAppear { hasFocus = true }
        .overlay(alignment: .bottom) {
            if let toast {
                HStack(spacing: 14) {
                    Label(toast, systemImage: "checkmark.circle.fill")
                        .font(.system(size: 14, weight: .semibold))
                    if store.lastStatusChange != nil {
                        Button {
                            Task {
                                if await store.undoLastStatus() { flash("Desfeito", undoable: false) }
                            }
                        } label: {
                            Text("Desfazer").font(.system(size: 14, weight: .bold))
                        }
                        .buttonStyle(.link)
                        .keyboardShortcut("z", modifiers: .command)
                        .help("Volta ao estado anterior (⌘Z)")
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 10)
                .glassSurface(cornerRadius: 20)
                .padding(.bottom, 24)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
    }

    // MARK: Hero

    private func hero(count: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(greeting(owner: store.ownerName))
                .font(.system(size: 40, weight: .semibold, design: .serif))
                .accessibilityAddTraits(.isHeader)
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                if count > 0 {
                    CountUp(value: count)
                        .font(.system(size: 30, weight: .bold, design: .rounded))
                        .foregroundStyle(accent)
                    Text(count == 1 ? "coisa espera por você" : "coisas esperam por você")
                        .font(.system(size: 22, weight: .medium))
                } else {
                    Label("Tudo em dia", systemImage: "checkmark.circle.fill")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(Theme.barGreen)
                }
            }
            Text(summaryLine).font(.system(size: 14.5)).foregroundStyle(.secondary)
        }
        .padding(.top, 34)
    }

    private var summaryLine: String {
        let today = store.today
        let items = store.projects.flatMap(\.itens).filter { $0.data == today }
        let sessions = items.filter { $0.kind == .sessao }.count
        let records = items.filter { $0.kind != .sessao && $0.kind != .viz }.count
        let projects = plural(store.projects.count, "projeto acompanhado", "projetos acompanhados")
        if items.isEmpty { return projects + ". Hoje ainda não há registros." }
        return projects + ". Hoje: " + plural(records, "registro", "registros") + " e " + plural(sessions, "conversa", "conversas") + "."
    }

    private var tabs: some View {
        HStack(spacing: 8) {
            ForEach(HomeTab.allCases, id: \.self) { option in
                let selected = tab == option
                Button {
                    withAnimation(Motion.pick(Motion.spring, reduce: reduceMotion)) { tab = option }
                } label: {
                    HStack(spacing: 6) {
                        Text(option.rawValue)
                        if option == .agora, !needs.isEmpty {
                            Text("\(needs.count)").font(.system(size: 12, weight: .bold).monospacedDigit())
                                .padding(.horizontal, 6).padding(.vertical, 1)
                                .background(selected ? Color.white.opacity(0.28) : accent.opacity(0.18), in: Capsule())
                        }
                    }
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(selected ? Color.white : Color.primary)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                    .background(selected ? AnyShapeStyle(accent) : AnyShapeStyle(Color.primary.opacity(0.06)), in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
            Spacer()
            if let filter = projectFilter {
                Button { withAnimation(Motion.spring) { projectFilter = nil } } label: {
                    Label(store.displayName(filter), systemImage: "xmark.circle.fill")
                        .font(.system(size: 13, weight: .semibold))
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(store.color(for: filter).opacity(0.2), in: Capsule())
                }
                .buttonStyle(.plain)
                .help("Mostrar todos os projetos")
            }
        }
    }

    // MARK: Aba "Precisa de você"

    @ViewBuilder
    private func agora(_ list: [NeedItem]) -> some View {
        if list.isEmpty {
            allClear.padding(.top, 20)
        } else {
            let today = store.today
            let featured = list.filter { $0.isProposal || $0.urgency(today: today) <= 1 }
            let rest = list.filter { need in !featured.contains { $0.id == need.id } }
            VStack(spacing: 12) {
                ForEach(Array(featured.enumerated()), id: \.element.id) { index, need in
                    NeedCard(need: need, focused: focused == need.id,
                             explanation: explanationPage(for: need),
                             onFocus: { focused = need.id; hasFocus = true },
                             onOpen: { open(HubLocation(project: need.project, itemID: need.pending.itemID)) },
                             onOpenExplanation: { page in open(HubLocation(project: need.project, itemID: page.id)) },
                             onDecide: { state in decide(need, state, in: list) })
                        .entrance(index: index)
                        .transition(.asymmetric(insertion: .opacity,
                                                removal: .scale(scale: 0.94).combined(with: .opacity)))
                }
            }
            .padding(.top, 18)
            .animation(Motion.pick(Motion.spring, reduce: reduceMotion), value: list.map(\.id))
            if !rest.isEmpty {
                sectionTitle("Perguntas e necessidades", subtitle: "\(rest.count) esperam uma resposta sua. Abra uma para responder.")
                VStack(spacing: 6) {
                    ForEach(showAllQuestions ? rest : Array(rest.prefix(6))) { need in
                        NeedRow(need: need, focused: focused == need.id, onFocus: { focused = need.id; hasFocus = true },
                                onOpen: { open(HubLocation(project: need.project, itemID: need.pending.itemID)) })
                            .transition(.opacity)
                    }
                    if rest.count > 6 {
                        Button { withAnimation(Motion.spring) { showAllQuestions.toggle() } } label: {
                            Text(showAllQuestions ? "Mostrar menos" : "Mostrar as outras \(rest.count - 6)")
                                .font(.system(size: 13.5, weight: .semibold)).foregroundStyle(accent)
                        }
                        .buttonStyle(.plain).padding(.top, 8)
                    }
                }
                .padding(.top, 8)
            }
        }
        unlogged
        projectPulse
        health
        footer
    }

    private var allClear: some View {
        VStack(spacing: 14) {
            ZStack {
                PingRing(color: Theme.barGreen)
                Image(systemName: "checkmark")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundStyle(Color.white)
                    .frame(width: 74, height: 74)
                    .background(Theme.barGreen, in: Circle())
            }
            .frame(height: 110)
            Text("Nada espera por você").font(.system(size: 20, weight: .semibold))
            Text("Quando um agente propuser uma decisão ou tiver uma dúvida só sua, ela aparece aqui, no topo.")
                .font(.system(size: 14.5)).foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: 420)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 30)
        .entrance()
    }

    @ViewBuilder
    private var unlogged: some View {
        let missing = ghosts
        if !missing.isEmpty {
            sectionTitle("Sessões sem registro", subtitle: "O agente trabalhou, mas não deixou o log da conversa.")
            VStack(spacing: 8) {
                ForEach(missing.prefix(5), id: \.session.id) { entry in
                    GhostSessionRow(session: entry.session, project: entry.project, showProject: true)
                }
                if missing.count > 5 {
                    Text("e mais \(missing.count - 5) nos projetos").font(.system(size: 12.5)).foregroundStyle(.secondary)
                }
            }
        }
    }

    private var projectPulse: some View {
        let projects = store.projects.filter { projectFilter == nil || $0.nome == projectFilter }
            .sorted { (store.appearances[$0.nome]?.number ?? 0) < (store.appearances[$1.nome]?.number ?? 0) }
        return VStack(alignment: .leading, spacing: 0) {
            sectionTitle("Atividade dos projetos", subtitle: "Cada barra é um dia, dos últimos 30.")
            StatusBarsLegend()
            VStack(spacing: 8) {
                ForEach(Array(projects.enumerated()), id: \.element.nome) { index, project in
                    ProjectPulseRow(project: project) { openTimeline(project.nome) }
                        .entrance(index: index)
                        .zIndex(Double(projects.count - index))
                }
            }
            .padding(.top, 10)
        }
    }

    @ViewBuilder
    private var health: some View {
        if let issues = store.snapshot?.saude, !issues.isEmpty {
            DisclosureGroup {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(issues) { issue in
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: issue.gravidade == "erro" ? "xmark.octagon" : "exclamationmark.circle")
                                .foregroundStyle(issue.gravidade == "erro" ? Theme.expired : Color.secondary)
                            Text(issue.mensagem).font(.system(size: 13.5))
                            Spacer()
                            Text(issue.projeto).font(.system(size: 12)).foregroundStyle(.secondary)
                        }
                    }
                }
                .padding(.top, 8)
            } label: {
                Text("Saúde do hub (\(issues.count))").font(.system(size: 14, weight: .semibold))
            }
            .padding(.top, 28)
        }
    }

    private var footer: some View {
        HStack(spacing: 18) {
            KeyHint(keys: "↑ ↓", label: "navegar")
            KeyHint(keys: "A", label: "aceitar")
            KeyHint(keys: "P", label: "deixar pendente")
            KeyHint(keys: "↩", label: "abrir")
            KeyHint(keys: "⌘K", label: "buscar")
            Spacer()
            Button(action: showShortcuts) { Text("Todos os atalhos").font(.system(size: 12.5, weight: .medium)) }
                .buttonStyle(.link)
        }
        .padding(.top, 34)
    }

    private func sectionTitle(_ title: String, subtitle: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.system(size: 20, weight: .bold)).accessibilityAddTraits(.isHeader)
            Text(subtitle).font(.system(size: 13.5)).foregroundStyle(.secondary)
        }
        .padding(.top, 36)
    }

    // MARK: Primeiro uso

    private var firstRun: some View {
        HStack(spacing: 18) {
            Image(systemName: "sparkles").font(.system(size: 18, weight: .semibold)).foregroundStyle(accent)
            VStack(alignment: .leading, spacing: 3) {
                Text("Novo por aqui?").font(.system(size: 14.5, weight: .bold))
                Text("Decida com um clique. Leia cada sessão como uma história. Comente qualquer item e o agente responde.")
                    .font(.system(size: 13.5)).foregroundStyle(Theme.body2)
            }
            Spacer(minLength: 10)
            Button {
                withAnimation(Motion.pick(Motion.spring, reduce: reduceMotion)) { welcomed = true }
            } label: { Text("Entendi") }
            .discoverButton(accent)
        }
        .padding(.horizontal, 18).padding(.vertical, 12)
        .background(accent.opacity(0.09), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(accent.opacity(0.25), lineWidth: 1))
        .entrance()
    }

    // MARK: Ações e teclado

    private func decide(_ need: NeedItem, _ state: RecordState, in list: [NeedItem]) {
        let next = list.firstIndex { $0.id == need.id }.flatMap { index in
            list.indices.contains(index + 1) ? list[index + 1].id : (index > 0 ? list[index - 1].id : nil)
        }
        NSHapticFeedbackManager.defaultPerformer.perform(.levelChange, performanceTime: .default)
        withAnimation(Motion.pick(Motion.spring, reduce: reduceMotion)) { focused = next }
        Task {
            let ok = await store.setStatus(gid: need.gid, to: state)
            guard ok else { return }
            flash(state == .aceita ? "\(need.gid) aceita" : "\(need.gid) ficou pendente")
        }
    }

    /// Avisos com desfazer ficam mais tempo na tela: dá para perceber o clique errado e voltar.
    private func flash(_ text: String, undoable: Bool = true) {
        withAnimation(Motion.pick(Motion.spring, reduce: reduceMotion)) { toast = text }
        Task {
            try? await Task.sleep(nanoseconds: undoable ? 8_000_000_000 : 2_200_000_000)
            guard toast == text else { return }
            withAnimation(Motion.pick(Motion.spring, reduce: reduceMotion)) { toast = nil }
        }
    }

    private func handleKey(_ press: KeyPress, list: [NeedItem]) -> KeyPress.Result {
        guard tab == .agora, !list.isEmpty, press.modifiers.isEmpty else { return .ignored }
        let index = focused.flatMap { id in list.firstIndex { $0.id == id } }
        func move(_ delta: Int) -> KeyPress.Result {
            let next = index.map { min(max($0 + delta, 0), list.count - 1) } ?? (delta > 0 ? 0 : list.count - 1)
            withAnimation(Motion.pick(Motion.snappy, reduce: reduceMotion)) { focused = list[next].id }
            return .handled
        }
        switch press.key {
        case .downArrow: return move(1)
        case .upArrow: return move(-1)
        case .return:
            guard let index else { return move(1) }
            open(HubLocation(project: list[index].project, itemID: list[index].pending.itemID))
            return .handled
        default:
            guard let index, list[index].isProposal else { return .ignored }
            switch press.characters.lowercased() {
            case "a": decide(list[index], .aceita, in: list); return .handled
            case "p": decide(list[index], .pendente, in: list); return .handled
            default: return .ignored
            }
        }
    }
}

// MARK: - Cartão de pendência

private struct NeedCard: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let need: NeedItem
    let focused: Bool
    var explanation: HubItem?
    var onFocus: () -> Void
    var onOpen: () -> Void
    var onOpenExplanation: (HubItem) -> Void
    var onDecide: (RecordState) -> Void

    var body: some View {
        let kind = ItemKind(rawValue: need.pending.tipo)
        let due = dueLabel(need.pending.expira.clean ?? need.item?.explicacao?.expira.clean, today: store.today)
        let expired = need.item?.isExpired == true || need.pending.expirado == true || due?.overdue == true
        let overdue = need.pending.vencido == true || need.item?.isOverdue == true
        let sensitive = need.item?.isSensitive == true
        SurfaceCard(accent: kind?.color, padding: 18) {
            VStack(alignment: .leading, spacing: 11) {
                HStack(spacing: 9) {
                    KindMarker(kind: kind, size: 28)
                    idLabel(kind)
                    if let state = need.state, need.isProposal || state != .pendente { StateBadge(state: state) }
                    if expired { ExpiredBadge() } else if overdue { ExpiredBadge(text: "Prazo vencido") }
                    Spacer(minLength: 8)
                    HStack(spacing: 6) {
                        ProjectCode(project: need.project)
                        Text(store.displayName(need.project)).font(.system(size: 13, weight: .medium)).foregroundStyle(.secondary)
                    }
                }
                if let item = need.item, !sensitive, item.kind == .decisao {
                    FlowLayout(spacing: 8, lineSpacing: 6) { DecisionBadges(item: item) }
                }
                let demoted = need.item.map { $0.leadsWithSummary && !sensitive } ?? false
                Text(markdown(need.pending.titulo))
                    .font(.system(size: demoted ? 14.5 : 19, weight: .semibold))
                    .foregroundStyle(demoted ? Theme.body2 : Color.primary)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
                if let item = need.item, !sensitive { DecisionSummary(item: item, size: 21) }
                details(sensitive: sensitive, due: due, expired: expired)
                actions
            }
        }
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous)
            .strokeBorder(accent.opacity(focused ? 0.8 : 0), lineWidth: 2))
        .shadow(color: .black.opacity(focused ? 0.10 : 0), radius: 10, y: 4)
        .contentShape(Rectangle())
        .onTapGesture(perform: onFocus)
        .animation(Motion.snappy, value: focused)
    }

    @ViewBuilder
    private func idLabel(_ kind: ItemKind?) -> some View {
        if let item = need.item {
            GlobalID(project: need.project, item: item, size: 13)
        } else {
            Text(need.gid).font(.system(size: 13, weight: .semibold, design: .monospaced)).foregroundStyle(kind?.textColor ?? .secondary)
        }
    }

    @ViewBuilder
    private func details(sensitive: Bool, due: (text: String, overdue: Bool)?, expired: Bool) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            if sensitive {
                Label("Conteúdo sensível. Abra o registro e clique em Mostrar.", systemImage: "lock.fill")
                    .font(.system(size: 14)).foregroundStyle(.secondary)
            } else {
                if let context = need.item?.context { line("Contexto", context) }
                if need.item?.kind == .decisao, let decision = need.item?.campos["decisão"].clean { line("Decisão", decision) }
                if need.item?.explicacao?.whyIsMissing == true {
                    Label("porquê não registrado", systemImage: "exclamationmark.triangle")
                        .font(.system(size: 13.5)).foregroundStyle(StateWarning.color)
                } else if let why = need.item?.explicacao?.porque, !why.isEmpty {
                    line("Por quê", why)
                }
                if let assumption = need.pending.suposicao.clean { line("O agente assumiu", assumption) }
                if let fallback = need.pending.seNaoResponder.clean ?? need.item?.explicacao?.seNaoResponder.clean {
                    line("Se você não responder", fallback)
                }
            }
            if let due {
                Label((need.pending.prazo.clean ?? need.item?.explicacao?.prazo.clean).map { "Prazo " + $0 + " · " + due.text } ?? due.text,
                      systemImage: "calendar")
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(due.overdue ? Theme.expired : Theme.body2)
            } else if let deadline = need.pending.prazo.clean ?? need.item?.explicacao?.prazo.clean {
                Label("Prazo: " + deadline, systemImage: "calendar")
                    .font(.system(size: 13.5, weight: .semibold)).foregroundStyle(Theme.body2)
            }
        }
    }

    private func line(_ label: String, _ text: String) -> some View {
        (Text(label + ": ").font(.system(size: 14.5, weight: .semibold)) + Text(markdown(text)).font(.system(size: 14.5)))
            .foregroundStyle(Theme.body2)
            .lineLimit(3)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var actions: some View {
        HStack(spacing: 10) {
            if let explanation { ExplanationButton { onOpenExplanation(explanation) } }
            if need.isProposal {
                Button { onDecide(.aceita) } label: { Label("Aceitar", systemImage: "checkmark") }
                    .discoverButton(RecordState.aceita.color, prominent: true)
                Button { onDecide(.pendente) } label: { Label("Deixar pendente", systemImage: "hourglass") }
                    .discoverButton(RecordState.pendente.color)
                Button("Ver detalhes", action: onOpen).buttonStyle(.link).font(.system(size: 13.5))
            } else {
                Button(action: onOpen) {
                    Label(need.pending.tipo == "duvida" ? "Abrir e responder" : "Abrir", systemImage: "arrow.right")
                }
                .discoverButton(accent)
            }
            Spacer()
            if focused && need.isProposal {
                HStack(spacing: 10) {
                    KeyHint(keys: "A"); KeyHint(keys: "P"); KeyHint(keys: "↩")
                }
                .transition(.opacity)
            }
        }
        .padding(.top, 4)
    }
}

/// Linha compacta para dúvidas e necessidades: o título primeiro, a resposta no detalhe.
private struct NeedRow: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    @Environment(\.colorScheme) private var scheme
    let need: NeedItem
    let focused: Bool
    var onFocus: () -> Void
    var onOpen: () -> Void
    @State private var hovering = false

    var body: some View {
        let kind = ItemKind(rawValue: need.pending.tipo)
        Button(action: { onFocus(); onOpen() }) {
            HStack(alignment: .top, spacing: 12) {
                KindMarker(kind: kind, size: 28)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        Text(need.gid).font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                            .foregroundStyle(kind?.textColor ?? .secondary)
                        if need.pending.expirado == true || need.item?.isExpired == true { ExpiredBadge() }
                        Spacer(minLength: 6)
                        Text(store.displayName(need.project)).font(.system(size: 12.5)).foregroundStyle(.secondary)
                    }
                    Text(markdown(need.pending.titulo)).font(.system(size: 15, weight: .semibold))
                        .lineLimit(2).multilineTextAlignment(.leading)
                    if need.item?.isSensitive != true, let assumption = need.pending.suposicao.clean {
                        Text(markdown("O agente assumiu: " + assumption)).font(.system(size: 13.5)).foregroundStyle(Theme.body2)
                            .lineLimit(1)
                    }
                }
                Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(.tertiary).padding(.top, 8)
            }
            .padding(.vertical, 10).padding(.horizontal, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(focused ? accent.opacity(0.10) : hovering ? Color.primary.opacity(0.05)
                        : (scheme == .dark ? Color.white.opacity(0.035) : Color.white.opacity(0.62)),
                        in: RoundedRectangle(cornerRadius: 11, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous)
                .strokeBorder(focused ? accent.opacity(0.7) : Color.primary.opacity(0.08), lineWidth: focused ? 2 : 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering = $0 }
    }
}

// MARK: - Pulso dos projetos

private struct ProjectPulseRow: View {
    @EnvironmentObject var store: HubStore
    let project: HubProject
    var open: () -> Void
    @State private var hovering = false

    var body: some View {
        let waiting = store.snapshot?.precisaDeVoce.filter { $0.projeto == project.nome }.count ?? 0
        SurfaceCard(padding: 14) {
            HStack(spacing: 18) {
                Button(action: open) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 8) {
                            ProjectCode(project: project.nome)
                            Text(store.displayName(project.nome)).font(.system(size: 15.5, weight: .semibold)).lineLimit(1)
                        }
                        Text(subtitle(waiting)).font(.system(size: 12.5)).foregroundStyle(.secondary).lineLimit(1)
                    }
                    .frame(width: 200, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                StatusBars(bars: DayBar.bars(for: project), height: 32)
                Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(.tertiary)
            }
        }
    }

    private func subtitle(_ waiting: Int) -> String {
        if waiting > 0 { return plural(waiting, "item espera você", "itens esperam você") }
        if let next = project.agora["próximo passo"], !next.isEmpty, next != "(preencher)" { return next }
        return plural(project.itens.count, "registro", "registros")
    }
}

private struct StatusBarsLegend: View {
    var body: some View {
        HStack(spacing: 14) {
            dot(Theme.barGreen, "Registrado")
            dot(Theme.barAmber, "Espera por você")
            dot(Theme.barRed, "Sem registro ou expirado")
        }
        .padding(.top, 10)
    }

    private func dot(_ color: Color, _ text: String) -> some View {
        HStack(spacing: 5) {
            RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 8, height: 12)
            Text(text).font(.system(size: 12)).foregroundStyle(.secondary)
        }
    }
}

// MARK: - Peças de movimento

/// Número que sobe até o valor com transição numérica.
private struct CountUp: View {
    let value: Int
    @State private var shown = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Text("\(shown)")
            .contentTransition(.numericText())
            .onAppear {
                if reduceMotion { shown = value; return }
                withAnimation(.spring(response: 0.9, dampingFraction: 0.9).delay(0.15)) { shown = value }
            }
            .onChange(of: value) { _, new in
                withAnimation(Motion.pick(Motion.spring, reduce: reduceMotion)) { shown = new }
            }
    }
}

/// Anel que se expande e some, repetidamente (o "ping" do Obsidian UI).
struct PingRing: View {
    let color: Color
    @State private var on = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Circle().stroke(color, lineWidth: 2)
            .frame(width: 74, height: 74)
            .scaleEffect(on ? 1.7 : 1)
            .opacity(on ? 0 : 0.6)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.easeOut(duration: 1.8).repeatForever(autoreverses: false)) { on = true }
            }
    }
}

extension Optional where Wrapped == String {
    /// Texto sem espaços nas pontas; vazio vira nil (o CLI manda "" onde não há valor).
    var clean: String? {
        guard let text = self?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return text
    }
}

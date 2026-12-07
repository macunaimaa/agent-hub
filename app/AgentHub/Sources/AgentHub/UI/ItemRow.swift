import AppKit
import SwiftUI

/// Uma entrada da linha do tempo (registro, dado, dúvida, necessidade ou visualização).
/// Primeiro o ID e o estado, depois o título grande, depois a linha de apoio.
struct ItemRow: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    @Environment(\.colorScheme) private var scheme
    let entry: ActivityEntry
    var isSelected = false
    var isUpdated = false
    var showProject = false
    var onFocus: (() -> Void)? = nil
    var onOpen: () -> Void

    @State private var hovering = false

    private var item: HubItem { entry.item }
    private var project: HubProject { entry.project }

    private var threads: [AnnotationThread] {
        project.threads(for: item).filter { $0.estado != "arquivada" }
    }

    private var needsAttention: Bool {
        threads.contains { store.isUnread($0) || $0.estado == "na_fila" }
    }

    private var hasUnread: Bool { threads.contains { store.isUnread($0) } }

    var body: some View {
        let state = store.state(of: item, in: project.nome)
        Button(action: onOpen) {
            HStack(alignment: .top, spacing: 14) {
                KindMarker(kind: item.kind, size: 32)
                    .padding(.top, 1)
                VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 8) {
                        if item.isRecord {
                            GlobalID(project: project.nome, item: item)
                        } else if let kind = item.kind {
                            Text(kind.chipLabel).font(.system(size: 12.5, weight: .semibold)).foregroundStyle(kind.textColor)
                        }
                        if let state { StateBadge(state: state, compact: true) }
                        if item.isExpired { ExpiredBadge() } else if item.isOverdue { ExpiredBadge(text: "Prazo vencido") }
                        if !item.isSensitive { DecisionBadges(item: item, compact: true) }
                        Spacer(minLength: 8)
                        trailing
                    }
                    let readsSummary = item.leadsWithSummary && !item.isSensitive
                    Text(markdown(entry.title))
                        .font(.system(size: readsSummary ? 13.5 : 16, weight: .semibold))
                        .foregroundStyle(item.feito == true || state == .substituida || readsSummary ? Color.secondary : Color.primary)
                        .strikethrough(item.feito == true || state == .substituida, color: .secondary)
                        .lineLimit(readsSummary ? 1 : 3)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    detailView
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.vertical, 13)
            .padding(.horizontal, 14)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(isSelected ? accent.opacity(0.12)
                      : hovering ? Color.primary.opacity(0.05)
                      : (scheme == .dark ? Color.white.opacity(0.035) : Color.white.opacity(0.62)))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(isSelected ? accent.opacity(0.55) : Color.primary.opacity(scheme == .dark ? 0.09 : 0.08), lineWidth: 1)
        )
        .onHover { hovering = $0 }
        .padding(.vertical, 3)
        .contextMenu {
            Button("Abrir") { onOpen() }
            if let onFocus { Button("Focar neste registro", action: onFocus) }
            Button("Abrir o arquivo no editor") {
                NSWorkspace.shared.open(URL(fileURLWithPath: project.caminho).appendingPathComponent(item.arquivo))
            }
            if item.isRecord {
                Button("Copiar ID global") {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(store.gid(item, in: project.nome), forType: .string)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var trailing: some View {
        HStack(spacing: 10) {
            if !threads.isEmpty {
                HStack(spacing: 3) {
                    if hasUnread { Circle().fill(accent).frame(width: 6, height: 6) }
                    Image(systemName: "bubble.left")
                    Text("\(threads.count)")
                }
                .font(.system(size: 12.5))
                .foregroundStyle(needsAttention ? accent : Color.secondary)
                .help(needsAttention ? "Comentário na fila do agente ou resposta não lida" : "Comentários")
            }
            if isUpdated {
                Circle().fill(accent).frame(width: 7, height: 7).accessibilityLabel("Atualização")
            }
            if showProject {
                Text(store.displayName(project.nome)).font(.system(size: 12)).foregroundStyle(.secondary)
            }
            if let time = entry.time {
                Text(time).font(.system(size: 12.5, design: .monospaced)).foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder
    private var detailView: some View {
        if item.isSensitive {
            Label("Conteúdo sensível. Abra o registro e clique em Mostrar.", systemImage: "lock.fill")
                .font(.system(size: 13.5)).foregroundStyle(.secondary)
        } else if item.kind == .decisao, item.leadsWithSummary || item.summaryIsMissing {
            VStack(alignment: .leading, spacing: 5) {
                DecisionSummary(item: item, size: 16.5, compact: true)
                if let context = item.context {
                    (Text("Contexto: ").font(.system(size: 13.5, weight: .semibold)) + Text(markdown(context)).font(.system(size: 13.5)))
                        .foregroundStyle(Theme.body2)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        } else if item.kind == .decisao, item.explicacao?.whyIsMissing == true {
            Label("porquê não registrado", systemImage: "exclamationmark.triangle")
                .font(.system(size: 13)).foregroundStyle(StateWarning.color)
        } else if let detail = detailText {
            Text(markdown(detail))
                .font(.system(size: 14))
                .foregroundStyle(Theme.body2)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var detailText: String? {
        let c = item.campos
        switch item.kind {
        case .decisao:
            if let why = item.explicacao?.porque, !why.isEmpty { return "Por quê: " + (firstLine(why) ?? why) }
            return firstLine(c["decisão"] ?? c["contexto"])
        case .dado: return firstLine(c["valor"])
        case .duvida: return firstLine(item.resposta) ?? firstLine(c["impacto se errado"] ?? c["suposição adotada"])
        case .necessidade:
            let fields = [item.dono.map { "Responsável: \($0)" }, c["bloqueia"].map { "Bloqueia: \($0)" }]
            return fields.compactMap { $0 }.joined(separator: " · ")
        case .viz: return item.arquivo
        case .sessao, .none: return nil
        }
    }
}

enum StateWarning {
    /// Alerta suave (âmbar) para lacunas de registro, como "porquê não registrado".
    static let color = Color.adaptive(light: (0.66, 0.38, 0.0), dark: (1.0, 0.78, 0.40))
}

/// Cartão de uma sessão na linha do tempo: pedido, etapas e registros que ela criou.
struct SessionCard: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    @Environment(\.colorScheme) private var scheme
    let entries: [ActivityEntry]
    var selected: ActivityEntry.ID?
    var updated: Set<ActivityEntry.ID> = []
    var showProject = false
    var openSession: () -> Void
    var openTurn: (ActivityEntry) -> Void
    var openLocation: (HubLocation) -> Void
    @State private var hovering = false

    private var ordered: [ActivityEntry] { entries.sorted { ($0.turnIndex ?? 0) < ($1.turnIndex ?? 0) } }
    private let visibleSteps = 4

    var body: some View {
        let first = ordered[0]
        let item = first.item, project = first.project
        let steps = ordered.filter { $0.turn != nil }
        let records = recordReferences(steps: steps, project: project)
        let isSelected = entries.contains { $0.id == selected }
        VStack(alignment: .leading, spacing: 12) {
            Button(action: openSession) {
                HStack(alignment: .top, spacing: 12) {
                    SessionHeader(item: item, turnCount: steps.count)
                    Spacer(minLength: 0)
                    if showProject { Text(store.displayName(project.nome)).font(.system(size: 12)).foregroundStyle(.secondary) }
                    Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(.tertiary).padding(.top, 8)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if let request = item.campos["pedido"], !request.isEmpty {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "quote.opening").font(.system(size: 11, weight: .bold)).foregroundStyle(accent).padding(.top, 3)
                    Text(markdown(request)).font(.system(size: 14.5, weight: .medium)).lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if !steps.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(Array(steps.prefix(visibleSteps).enumerated()), id: \.element.id) { index, entry in
                        stepLine(entry, number: index + 1)
                    }
                    if steps.count > visibleSteps {
                        Button(action: openSession) {
                            Text("Ver as outras \(steps.count - visibleSteps) etapas")
                                .font(.system(size: 12.5, weight: .semibold)).foregroundStyle(accent)
                        }
                        .buttonStyle(.plain).padding(.leading, 34).padding(.top, 4)
                    }
                }
            }
            if !records.isEmpty {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("Registros").font(.system(size: 11.5, weight: .bold)).foregroundStyle(.secondary)
                    FlowLayout(spacing: 6, lineSpacing: 6) {
                        ForEach(records, id: \.self) { ref in
                            let found = resolveRecord(ref, in: project, store: store)
                            RecordChip(kind: found?.item.kind, label: ref, enabled: found != nil) {
                                if let found { openLocation(HubLocation(project: found.project, itemID: found.item.id)) }
                            }
                        }
                    }
                }
            }
        }
        .padding(14)
        .background(isSelected ? accent.opacity(0.10) : hovering ? Color.primary.opacity(0.04)
                    : (scheme == .dark ? Color.white.opacity(0.035) : Color.white.opacity(0.62)),
                    in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous)
            .strokeBorder(isSelected ? accent.opacity(0.55) : Color.primary.opacity(0.09), lineWidth: 1))
        .onHover { hovering = $0 }
        .padding(.vertical, 3)
    }

    private func stepLine(_ entry: ActivityEntry, number: Int) -> some View {
        let isSelected = selected == entry.id
        return Button { openTurn(entry) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text("\(number)")
                    .font(.system(size: 11, weight: .bold, design: .rounded))
                    .foregroundStyle(accent)
                    .frame(width: 20, height: 20)
                    .background(accent.opacity(0.14), in: Circle())
                Text(entry.time ?? "").font(.system(size: 12.5, design: .monospaced)).foregroundStyle(.secondary)
                    .frame(width: 42, alignment: .leading)
                Text(markdown(entry.title)).font(.system(size: 14)).lineLimit(2)
                    .foregroundStyle(Theme.body2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if updated.contains(entry.id) { Circle().fill(accent).frame(width: 6, height: 6) }
            }
            .padding(.vertical, 5).padding(.horizontal, 4)
            .background(isSelected ? accent.opacity(0.14) : .clear, in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func recordReferences(steps: [ActivityEntry], project: HubProject) -> [String] {
        var seen = Set<String>()
        return steps.flatMap { TurnStep($0.turn?.texto ?? "").records }.filter { seen.insert($0).inserted }
    }
}

/// Navegação por ↑/↓ na ordem visual da lista.
struct ArrowKeyNavigation<ID: Hashable>: ViewModifier {
    let ids: [ID]
    let selection: ID?
    var onMove: (ID) -> Void

    func body(content: Content) -> some View {
        content
            .focusable()
            .focusEffectDisabled()
            .onKeyPress(.downArrow) { move(1) }
            .onKeyPress(.upArrow) { move(-1) }
    }

    private func move(_ delta: Int) -> KeyPress.Result {
        guard !ids.isEmpty else { return .ignored }
        let index = selection.flatMap { ids.firstIndex(of: $0) }
        let next = index.map { min(max($0 + delta, 0), ids.count - 1) } ?? (delta > 0 ? 0 : ids.count - 1)
        onMove(ids[next])
        return .handled
    }
}

import SwiftUI

/// Resolve um ID citado num turno ("D-004" ou "projeto/D-004") para o registro e o projeto dele.
@MainActor func resolveRecord(_ reference: String, in project: HubProject, store: HubStore) -> (project: String, item: HubItem)? {
    if let slash = reference.firstIndex(of: "/") {
        let name = String(reference[..<slash]), id = String(reference[reference.index(after: slash)...])
        return store.project(named: name)?.itens.first { $0.id == id }.map { (name, $0) }
    }
    return project.itens.first { $0.id == reference }.map { (project.nome, $0) }
}

/// A sessão contada como história: pedido no topo e cada turno como uma etapa numerada.
struct SessionStoryView: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let project: HubProject
    let item: HubItem
    var selectedTurn: Int? = nil
    var open: (HubLocation) -> Void

    var body: some View {
        let turns = item.turnos ?? []
        VStack(alignment: .leading, spacing: 18) {
            SessionHeader(item: item, turnCount: turns.count)
            if let request = item.campos["pedido"], !request.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Label("Pedido", systemImage: "quote.opening")
                        .font(.system(size: 12, weight: .bold)).foregroundStyle(.secondary)
                    Text(markdown(request))
                        .font(.system(size: 15.5, weight: .medium))
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(accent.opacity(0.10), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(accent.opacity(0.25), lineWidth: 1))
            }
            if turns.isEmpty {
                Text(markdown(item.texto)).font(.system(size: 14)).textSelection(.enabled)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(turns.enumerated()), id: \.offset) { index, turn in
                        StepView(number: index + 1, isLast: index == turns.count - 1,
                                 turn: turn, project: project, selected: selectedTurn == index, open: open)
                            .id(StoryAnchor(index: index))
                    }
                }
            }
        }
    }
}

struct StoryAnchor: Hashable { let index: Int }

struct SessionHeader: View {
    let item: HubItem
    let turnCount: Int

    var body: some View {
        let agent = item.campos["agente"].map(fieldLabel) ?? "Agente"
        let hours = (item.turnos ?? []).map(\.hora)
        HStack(spacing: 10) {
            Avatar(autor: "agente:" + agent, size: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(agent).font(.system(size: 15, weight: .semibold))
                Text([formatDay(item.data),
                      hours.count > 1 ? "\(hours.first ?? "")–\(hours.last ?? "")" : hours.first,
                      turnCount > 0 ? plural(turnCount, "etapa", "etapas") : nil,
                      item.campos["tarefa"].flatMap { $0 == "(preencher)" ? nil : "tarefa " + $0 }]
                    .compactMap { $0 }.joined(separator: " · "))
                    .font(.system(size: 12.5)).foregroundStyle(.secondary)
            }
        }
    }
}

private struct StepView: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let number: Int
    let isLast: Bool
    let turn: Turn
    let project: HubProject
    let selected: Bool
    var open: (HubLocation) -> Void

    var body: some View {
        let step = TurnStep(turn.texto)
        HStack(alignment: .top, spacing: 12) {
            VStack(spacing: 0) {
                Text("\(number)")
                    .font(.system(size: 12, weight: .bold, design: .rounded))
                    .foregroundStyle(selected ? Color.white : accent)
                    .frame(width: 24, height: 24)
                    .background(selected ? accent : accent.opacity(0.14), in: Circle())
                if !isLast {
                    Rectangle().fill(accent.opacity(0.25)).frame(width: 2).frame(maxHeight: .infinity)
                }
            }
            VStack(alignment: .leading, spacing: 9) {
                Text(turn.hora).font(.system(size: 12.5, weight: .semibold, design: .monospaced)).foregroundStyle(.secondary)
                if let done = step.done {
                    VStack(alignment: .leading, spacing: 3) {
                        label("Feito")
                        Text(markdown(done)).font(.system(size: 14.5)).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                    }
                }
                ForEach(step.other, id: \.self) { line in
                    Text(markdown(line)).font(.system(size: 14)).foregroundStyle(Theme.body2)
                        .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                }
                if !step.files.isEmpty {
                    VStack(alignment: .leading, spacing: 5) {
                        label("Arquivos")
                        FlowLayout(spacing: 5, lineSpacing: 5) {
                            ForEach(step.files, id: \.self) { FileChip(name: $0) }
                        }
                    }
                }
                if !step.records.isEmpty {
                    VStack(alignment: .leading, spacing: 5) {
                        label("Registros criados ou citados")
                        FlowLayout(spacing: 6, lineSpacing: 6) {
                            ForEach(step.records, id: \.self) { ref in
                                let found = resolveRecord(ref, in: project, store: store)
                                RecordChip(kind: found?.item.kind, label: ref, enabled: found != nil) {
                                    if let found { open(HubLocation(project: found.project, itemID: found.item.id)) }
                                }
                            }
                        }
                    }
                }
            }
            .padding(.bottom, isLast ? 0 : 20)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(selected ? 8 : 0)
        .background(selected ? accent.opacity(0.08) : .clear, in: RoundedRectangle(cornerRadius: 10))
    }

    private func label(_ text: String) -> some View {
        Text(text).font(.system(size: 11.5, weight: .bold)).foregroundStyle(.secondary)
    }
}

/// Entrada fantasma: sessão que não deixou log. Nunca parece que nada aconteceu.
struct GhostSessionRow: View {
    let session: UnloggedSession
    let project: String
    var showProject = false
    @EnvironmentObject var store: HubStore

    var body: some View {
        let worked = session.trabalho == true
        let tone = worked ? Theme.expired : Color.secondary
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "text.badge.xmark")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(tone)
                .frame(width: 30, height: 30)
                .background(tone.opacity(0.12), in: Circle())
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text("Sem registro desta sessão").font(.system(size: 15, weight: .semibold))
                    if showProject { Text(store.displayName(project)).font(.system(size: 12.5)).foregroundStyle(.secondary) }
                }
                Text([session.agente.map(fieldLabel), showProject ? relative(session.inicio).nilIfEmpty : nil,
                      formatTime(session.inicio).nilIfEmpty,
                      worked ? "arquivos foram alterados" : "nenhum arquivo alterado"]
                    .compactMap { $0 }.joined(separator: " · "))
                    .font(.system(size: 13)).foregroundStyle(Theme.body2)
                if let cwd = session.cwd, !cwd.isEmpty {
                    Text(cwd).font(.system(size: 11.5, design: .monospaced)).foregroundStyle(.tertiary)
                        .lineLimit(1).truncationMode(.middle)
                }
            }
            Spacer(minLength: 0)
            if worked {
                Text("Trabalho sem log").font(.system(size: 11.5, weight: .semibold)).foregroundStyle(tone)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(tone.opacity(0.12), in: Capsule())
            }
        }
        .padding(14)
        .background(tone.opacity(0.05), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous)
            .strokeBorder(tone.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [5, 4])))
        .accessibilityElement(children: .combine)
    }
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}

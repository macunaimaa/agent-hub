import SwiftUI

struct PanoramaView: View {
    @EnvironmentObject var store: HubStore
    @Binding var filter: ReviewFilter
    @Binding var expanded: String?
    @Binding var position: String?
    var showsTitle = true
    var open: (HubLocation) -> Void
    var timeline: (String) -> Void
    @State private var question: ReviewQuestion?
    @State private var receipt: String?

    private var projects: [HubProject] {
        store.projects.sorted {
            let lhs = priority($0), rhs = priority($1)
            return lhs == rhs ? $0.nome < $1.nome : lhs < rhs
        }
    }

    private func priority(_ p: HubProject) -> Int {
        guard let first = p.panorama?.sinais.first else { return 9 }
        return ReviewFilter.allCases.firstIndex { $0.rawValue == first.tipo } ?? 8
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ReadingColumn {
                VStack(alignment: .leading, spacing: 10) {
                    if showsTitle {
                        Text("Panorama").font(.system(size: 37, weight: .semibold, design: .serif))
                            .accessibilityAddTraits(.isHeader)
                    }
                    Text("Selecione um projeto para conferir os sinais e suas fontes.")
                        .foregroundStyle(.secondary)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(ReviewFilter.allCases, id: \.self) { option in
                                let count = projects.filter(option.matches).count
                                Button {
                                    filter = option
                                    position = nil
                                } label: {
                                    HStack(spacing: 5) {
                                        Text(option.title)
                                        Text(String(count)).monospacedDigit().fontWeight(.bold)
                                    }
                                    .padding(.horizontal, 10).padding(.vertical, 6)
                                    .background(filter == option ? Color.primary.opacity(0.14) : .clear, in: Capsule())
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(option.title + ", " + plural(count, "projeto", "projetos"))
                                .accessibilityAddTraits(filter == option ? .isSelected : [])
                            }
                        }
                    }
                }
                .padding(.vertical, 19)
            }
            if let receipt { Label(receipt, systemImage: "paperplane.fill").font(.callout).padding(.horizontal, 28).padding(.bottom, 8) }
            Divider()
            let visible = projects.filter(filter.matches)
            ScrollView {
                ReadingColumn {
                    LazyVStack(alignment: .leading, spacing: 14) {
                        if visible.isEmpty {
                            EmptyHint(symbol: "tray", title: "Nenhum projeto neste filtro",
                                      message: "Escolha Todos para ver os projetos acompanhados.")
                        }
                        ForEach(visible) { project in
                            projectCard(project)
                                .id(project.nome)
                        }
                    }
                    .scrollTargetLayout()
                    .padding(.vertical, 18)
                }
            }
            .scrollPosition(id: $position, anchor: .top)
        }
        .sheet(item: $question) { request in
            ReviewQuestionSheet(question: request) {
                receipt = "Pergunta na fila da próxima conversa de " + store.displayName(request.project)
            }
        }
    }

    private func projectCard(_ p: HubProject) -> some View {
        let isOpen = expanded == p.nome
        let signals = (p.panorama?.sinais ?? []).filter { filter == .all || $0.tipo == filter.rawValue }
        return VStack(alignment: .leading, spacing: 9) {
            Button { expanded = isOpen ? nil : p.nome } label: {
                HStack(spacing: 9) {
                    ProjectCode(project: p.nome)
                    Text(store.displayName(p.nome)).font(.system(size: 21, weight: .semibold, design: .serif))
                    Spacer()
                    if let date = p.agora["atualizado"] {
                        Text(formatDay(String(date.prefix(10)))).font(.caption).foregroundStyle(.secondary)
                            .help("Data registrada em AGORA.md")
                    }
                    Image(systemName: isOpen ? "chevron.up" : "chevron.down")
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel((isOpen ? "Recolher " : "Examinar ") + store.displayName(p.nome))
            if let first = signals.first, !isOpen {
                Label(first.titulo, systemImage: symbol(first.tipo)).font(.headline)
                Text(first.motivo).lineLimit(2).foregroundStyle(.secondary)
            } else if signals.isEmpty {
                Text(p.panorama == nil ? "Atualize a CLI do hub para calcular os sinais." : "Nenhum sinal nas regras do panorama.")
                    .foregroundStyle(.secondary)
            }
            if let next = p.agora["próximo passo"], !next.isEmpty, next != "(preencher)" {
                Text("Próximo passo · " + next).font(.callout).lineLimit(isOpen ? nil : 2)
            }
            if isOpen {
                ForEach(signals) { signal in
                    Divider()
                    Label(signal.titulo, systemImage: symbol(signal.tipo)).font(.headline)
                    Text(signal.motivo).textSelection(.enabled)
                    ViewThatFits(in: .horizontal) {
                        HStack { sources(signal, p); Spacer(); askButton(signal, p) }
                        VStack(alignment: .leading) { sources(signal, p); askButton(signal, p) }
                    }
                }
                Divider()
                if let brief = p.panorama {
                    ForEach([brief.decisao, brief.dado].compactMap { $0 }, id: \.self) { id in
                        if let item = p.itens.first(where: { $0.id == id }) {
                            Button { open(HubLocation(project: p.nome, itemID: id)) } label: {
                                Label((item.kind == .decisao ? "Decisão aceita" : "Último dado") + " · " + id + " · " + item.titulo,
                                      systemImage: item.kind?.symbol ?? "doc")
                            }.buttonStyle(.link)
                        }
                    }
                }
                Button("Abrir linha do tempo") { timeline(p.nome) }.secondaryButton()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(.background.opacity(0.78), in: RoundedRectangle(cornerRadius: 10))
        .overlay(alignment: .leading) {
            Capsule().fill(store.color(for: p.nome)).frame(width: 3).padding(.vertical, 12)
        }
    }

    private func symbol(_ type: String) -> String {
        switch type {
        case "revisar": return "arrow.triangle.2.circlepath"
        case "bloqueio": return "hand.raised"
        case "pendencia": return "questionmark.bubble"
        default: return "doc.text"
        }
    }

    private func sources(_ signal: ReviewSignal, _ p: HubProject) -> some View {
        HStack {
            ForEach(signal.fontes, id: \.self) { source in
                Button(source) {
                    open(source == "AGORA.md" ? HubLocation(project: p.nome, projectState: true)
                         : HubLocation(project: p.nome, itemID: source))
                }.buttonStyle(.link).font(.callout.monospaced())
            }
        }
    }

    private func askButton(_ signal: ReviewSignal, _ p: HubProject) -> some View {
        Button("Perguntar ao agente…") {
            question = ReviewQuestion(project: p.nome, signal: signal)
        }.secondaryButton()
    }
}

private struct ReviewQuestion: Identifiable {
    let id = UUID()
    let project: String
    let signal: ReviewSignal
}

private struct ReviewQuestionSheet: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.dismiss) private var dismiss
    let question: ReviewQuestion
    let sent: () -> Void
    @State private var text: String
    @State private var sending = false
    @State private var failed = false

    init(question: ReviewQuestion, sent: @escaping () -> Void) {
        self.sent = sent
        self.question = question
        _text = State(initialValue: question.signal.motivo + "\n\n" + "Qual é o próximo passo considerando " +
                      question.signal.fontes.joined(separator: " e ") + "?")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Perguntar ao agente").font(.title2.bold())
            Text("Próxima conversa de " + store.displayName(question.project)).font(.headline)
            Text(question.signal.fontes.joined(separator: " · ")).font(.callout.monospaced())
            TextEditor(text: $text).frame(minHeight: 100).accessibilityLabel("Pergunta")
            if failed { Text(store.lastError ?? "Falha ao enviar. Tente novamente.").foregroundStyle(.red) }
            HStack {
                Spacer()
                Button("Cancelar") { dismiss() }.disabled(sending)
                Button(sending ? "Enviando…" : "Enviar pergunta") {
                    sending = true
                    let id = question.signal.fontes.first { $0 != "AGORA.md" }
                    Task {
                        if await store.annotate(kind: .perguntarAgente, text: text,
                                                target: id.map(AnnotationTarget.item) ?? .projeto, project: question.project) {
                            sent()
                            dismiss()
                        } else { failed = true }
                        sending = false
                    }
                }.disabled(sending || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20).frame(width: 460).interactiveDismissDisabled(sending)
    }
}

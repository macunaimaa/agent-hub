import SwiftUI

/// Conversa sobre um item (ou sobre o projeto, com `item == nil`), no estilo chat: mais nova embaixo.
struct ThreadsPanel: View {
    @EnvironmentObject var store: HubStore
    let item: HubItem?
    var highlightedThreadID: String? = nil

    @State private var kind: AnnotationKind = .comentario
    @State private var draft = ""
    @State private var saving = false
    @State private var showArchived = false

    init(item: HubItem?, highlightedThreadID: String? = nil) {
        self.item = item
        self.highlightedThreadID = highlightedThreadID
    }

    private var allThreads: [AnnotationThread] {
        let list: [AnnotationThread]
        if let item {
            list = store.threads(for: item)
        } else {
            list = store.selectedProject?.projectThreads ?? []
        }
        return list.sorted { $0.t < $1.t }
    }

    private var visibleThreads: [AnnotationThread] {
        showArchived ? allThreads : allThreads.filter { $0.estado != "arquivada" }
    }

    private var archivedCount: Int { allThreads.filter { $0.estado == "arquivada" }.count }

    var body: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        if archivedCount > 0 {
                            Toggle("Mostrar arquivadas (\(archivedCount))", isOn: $showArchived)
                                .toggleStyle(.checkbox)
                                .font(.caption)
                        }
                        if visibleThreads.isEmpty {
                            Text(item == nil
                                 ? "Nenhuma nota do projeto. Escreva abaixo."
                                 : "Nenhum comentário neste item. Escreva abaixo; \"Perguntar ao agente\" entra na fila da próxima conversa.")
                                .font(.callout)
                                .foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity, alignment: .center)
                                .padding(.vertical, 16)
                        }
                        ForEach(visibleThreads) { thread in
                            ThreadCard(thread: thread, isHighlighted: thread.id == highlightedThreadID)
                                .id(thread.id)
                        }
                        Color.clear.frame(height: 1).id("fim")
                    }
                    .padding(12)
                }
                .onAppear {
                    markAnsweredRead()
                    proxy.scrollTo("fim", anchor: .bottom)
                }
                .onChange(of: allThreads.count) { _, _ in
                    withAnimation { proxy.scrollTo("fim", anchor: .bottom) }
                }
                .onChange(of: highlightedThreadID) { _, id in
                    guard let id else { return }
                    withAnimation { proxy.scrollTo(id, anchor: .center) }
                }
            }
            Divider()
            composer
        }
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Picker("Tipo", selection: $kind) {
                    ForEach(AnnotationKind.allCases) { k in
                        Label(k.label, systemImage: k.symbol).tag(k)
                    }
                }
                .labelsHidden()
                .fixedSize()
                if kind == .perguntarAgente {
                    Text("vai para a próxima conversa do agente neste projeto")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
            }
            HStack(alignment: .bottom, spacing: 8) {
                TextEditor(text: $draft)
                    .font(.body)
                    .frame(height: 54)
                    .scrollContentBackground(.hidden)
                    .padding(4)
                    .background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.3)))
                Button(saving ? "Salvando" : "Salvar") { save() }
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(saving || draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .help("Salvar (⌘↩)")
            }
        }
        .padding(10)
    }

    private func save() {
        let text = draft
        let target = item.map(AnnotationTarget.forItem) ?? .projeto
        let chosen = kind
        saving = true
        Task {
            let ok = await store.annotate(kind: chosen, text: text, target: target)
            saving = false
            if ok {
                draft = ""
                kind = .comentario
            }
        }
    }

    private func markAnsweredRead() {
        for thread in allThreads where store.isUnread(thread) {
            store.markRead(thread)
        }
    }
}

private struct ThreadCard: View {
    @EnvironmentObject var store: HubStore
    let thread: AnnotationThread
    let isHighlighted: Bool

    @State private var replying = false
    @State private var reply = ""
    @State private var sending = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            if thread.alvo?.tipo == "viz", let exato = thread.alvo?.exato, !exato.isEmpty {
                Text("\u{201C}\(exato)\u{201D}")
                    .italic()
                    .foregroundStyle(.secondary)
                    .lineLimit(3)
            }
            MessageBubble(autor: thread.autor, t: thread.t, texto: thread.texto ?? "")
            ForEach(thread.respostas) { r in
                MessageBubble(autor: r.autor, t: r.t, texto: r.texto ?? "")
            }
            if replying {
                HStack(alignment: .bottom) {
                    TextField("Responder", text: $reply, axis: .vertical)
                        .lineLimit(1...5)
                        .textFieldStyle(.roundedBorder)
                        .onSubmit(send)
                    Button("Enviar", action: send)
                        .disabled(sending || reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    Button("Cancelar") { replying = false; reply = "" }
                }
            }
            actions
        }
        .padding(10)
        .background(
            RoundedRectangle(cornerRadius: 8)
                .fill(Color.secondary.opacity(isHighlighted ? 0.16 : 0.06))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(isHighlighted ? Color.accentColor : Color.clear, lineWidth: 1.5)
        )
        .opacity(thread.estado == "arquivada" ? 0.6 : 1)
        .contentShape(Rectangle())
        .onTapGesture {
            if store.isUnread(thread) { store.markRead(thread) }
        }
    }

    private var header: some View {
        HStack(spacing: 6) {
            Image(systemName: thread.kind?.symbol ?? "text.bubble")
                .foregroundStyle(.secondary)
            Text(thread.kind?.label ?? thread.tipo)
                .font(.caption.weight(.semibold))
            EstadoCapsule(thread: thread)
            if store.isUnread(thread) {
                Text("Nova resposta")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(Color.accentColor)
            }
            Spacer()
            Text(relative(thread.ultimaT ?? thread.t))
                .font(.caption)
                .foregroundStyle(.tertiary)
        }
    }

    private var actions: some View {
        HStack(spacing: 12) {
            if !replying && thread.estado != "arquivada" {
                Button("Responder") { replying = true }
            }
            if thread.estado == "para_depois" {
                Button("Enviar ao agente") {
                    Task { await store.promote(threadID: thread.id) }
                }
                .help("Coloca esta dúvida na fila da próxima conversa do agente")
            }
            if thread.estado != "arquivada" {
                Button("Arquivar") {
                    Task { await store.archive(threadID: thread.id) }
                }
            }
        }
        .buttonStyle(.link)
        .font(.caption)
    }

    private func send() {
        let text = reply
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        sending = true
        Task {
            let ok = await store.reply(threadID: thread.id, text: text)
            sending = false
            if ok {
                reply = ""
                replying = false
            }
        }
    }
}

private struct MessageBubble: View {
    let autor: String
    let t: String
    let texto: String

    private var isAgent: Bool { autor.hasPrefix("agente") }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                Text(authorLabel(autor))
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(isAgent ? Color.accentColor : Color.secondary)
                Text(formatTime(t))
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
            }
            Text(markdown(texto))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 6)
                .fill(isAgent ? Color.accentColor.opacity(0.12) : Color(nsColor: .textBackgroundColor))
        )
    }
}

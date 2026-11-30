import AppKit
import SwiftUI

/// Comentários de um item (ou do projeto, com `item == nil`), estilo Todoist: mais antigo em cima.
struct ThreadList: View {
    @EnvironmentObject var store: HubStore
    let item: HubItem?
    @State private var showArchived = false

    private var allThreads: [AnnotationThread] {
        guard let project = store.selectedProject else { return [] }
        var list = item.map { store.threads(for: $0) } ?? project.projectThreads
        if item == nil, let id = store.focusedThreadID, !list.contains(where: { $0.id == id }),
           let focused = project.anotacoes.first(where: { $0.id == id }) {
            list.append(focused)
        }
        return list.sorted { $0.t < $1.t }
    }

    var body: some View {
        let visible = showArchived ? allThreads : allThreads.filter { $0.estado != "arquivada" || $0.id == store.focusedThreadID }
        let archived = allThreads.count - allThreads.filter { $0.estado != "arquivada" }.count
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("Comentários").font(.system(size: 13, weight: .bold))
                if !visible.isEmpty {
                    Text("\(visible.count)").font(.caption).foregroundStyle(.tertiary)
                }
                Spacer()
                if archived > 0 {
                    Button(showArchived ? "Ocultar arquivados" : "Arquivados (\(archived))") {
                        withAnimation { showArchived.toggle() }
                    }
                    .buttonStyle(.link)
                    .font(.caption)
                }
            }
            if visible.isEmpty {
                Text(item == nil
                     ? "Notas gerais sobre o projeto. Use \u{201C}Perguntar ao agente\u{201D} para que a próxima conversa responda."
                     : "Comente, marque que entendeu ou pergunte ao agente: a pergunta entra na próxima conversa do projeto.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 6)
            }
            ForEach(visible) { thread in
                ThreadCard(thread: thread, isFocused: store.focusedThreadID == thread.id)
                    .id(thread.id)
            }
        }
        .onAppear(perform: markAnsweredRead)
    }

    private func markAnsweredRead() {
        for thread in allThreads where store.isUnread(thread) {
            store.markRead(thread)
        }
    }
}

private struct ThreadCard: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let thread: AnnotationThread
    let isFocused: Bool

    @State private var hovering = false
    @State private var replying = false
    @State private var reply = ""
    @State private var sending = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if thread.alvo?.tipo == "viz", let exato = thread.alvo?.exato, !exato.isEmpty {
                HStack(spacing: 8) {
                    RoundedRectangle(cornerRadius: 1.5).fill(Color.teal).frame(width: 3)
                    Text(exato)
                        .italic()
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .lineLimit(4)
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            Message(autor: thread.autor, t: thread.t, texto: thread.texto ?? "") {
                HStack(spacing: 6) {
                    if let kind = thread.kind, kind != .comentario {
                        Label(kind.label, systemImage: kind.symbol)
                            .font(.system(size: 10.5, weight: .medium))
                            .foregroundStyle(kind.color)
                            .labelStyle(.titleAndIcon)
                    }
                    if thread.estado != "nota" {
                        Pill(text: thread.estadoLabel, color: estadoColor(thread.estado))
                    }
                    if store.isUnread(thread) {
                        Pill(text: "Nova resposta", color: accent)
                    }
                }
            }
            ForEach(thread.respostas) { r in
                Message(autor: r.autor, t: r.t, texto: r.texto ?? "") { EmptyView() }
                    .padding(5)
                    .background(store.focusedMessageID == r.id ? accent.opacity(0.12) : .clear,
                                in: RoundedRectangle(cornerRadius: 6))
                    .padding(.leading, 29)
                    .id(r.id)
            }
            if replying {
                replyField.padding(.leading, 34)
            }
        }
        .padding(10)
        .overlay(alignment: .topTrailing) {
            if (hovering || isFocused) && !replying {
                actions
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .glassSurface(cornerRadius: 8)
                    .padding(6)
                    .transition(.opacity)
            }
        }
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(isFocused ? accent.opacity(0.08) : (hovering ? Color.primary.opacity(0.03) : .clear))
        )
        .opacity(thread.estado == "arquivada" ? 0.55 : 1)
        .onHover { hovering = $0 }
        .onTapGesture { if store.isUnread(thread) { store.markRead(thread) } }
        .contextMenu {
            if thread.estado != "arquivada" { Button("Responder") { replying = true } }
            if thread.estado == "para_depois" {
                Button("Enviar ao agente") { Task { await store.promote(threadID: thread.id) } }
            }
            Button("Copiar texto") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(thread.texto ?? "", forType: .string)
            }
            if thread.estado != "arquivada" {
                Button("Arquivar") { Task { await store.archive(threadID: thread.id) } }
            }
        }
    }

    private var actions: some View {
        HStack(spacing: 2) {
            if thread.estado != "arquivada" {
                Button { replying = true } label: { Image(systemName: "arrowshape.turn.up.left") }
                    .help("Responder")
            }
            if thread.estado == "para_depois" {
                Button { Task { await store.promote(threadID: thread.id) } } label: { Image(systemName: "paperplane") }
                    .help("Enviar ao agente: entra na próxima conversa do projeto")
            }
            if thread.estado != "arquivada" {
                Button { Task { await store.archive(threadID: thread.id) } } label: { Image(systemName: "archivebox") }
                    .help("Arquivar")
            }
        }
        .buttonStyle(.borderless)
        .controlSize(.small)
    }

    private var replyField: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField("Responder", text: $reply, axis: .vertical)
                .textFieldStyle(.plain)
                .lineLimit(1...6)
                .onSubmit(send)
                .padding(8)
                .glassSurface(cornerRadius: 10)
            Button("Cancelar") { replying = false; reply = "" }
                .buttonStyle(.borderless)
            Button("Enviar", action: send)
                .primaryButton()
                .disabled(sending || reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
    }

    private func send() {
        let text = reply
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        sending = true
        Task {
            let ok = await store.reply(threadID: thread.id, text: text)
            sending = false
            if ok { reply = ""; replying = false }
        }
    }
}

/// Uma mensagem: avatar, nome, hora e texto (comentário do Todoist).
private struct Message<Badges: View>: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let autor: String
    let t: String
    let texto: String
    @ViewBuilder var badges: () -> Badges

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Avatar(autor: autor)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(authorLabel(autor)).font(.system(size: 12.5, weight: .semibold))
                    Text(relative(t)).font(.caption).foregroundStyle(.tertiary)
                        .help(formatTime(t))
                }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 6) { badges() }.fixedSize()
                    VStack(alignment: .leading, spacing: 4) { badges() }.fixedSize()
                }
                Text(highlighted(texto, terms: store.findTerms, accent: accent))
                    .font(.system(size: 13))
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
    }
}

/// Compositor estilo Todoist: uma linha que cresce; tipo como ficha; Return envia (⌥Return quebra linha).
struct Composer: View {
    @EnvironmentObject var store: HubStore
    let target: AnnotationTarget
    var project: String? = nil
    var placeholder = "Escreva um comentário"

    @State private var kind: AnnotationKind = .comentario
    @State private var draft = ""
    @State private var saving = false
    @FocusState private var focused: Bool

    private var canSend: Bool { !saving && !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextField(placeholder, text: $draft, axis: .vertical)
                .textFieldStyle(.plain)
                .font(.system(size: 13))
                .lineLimit(1...8)
                .focused($focused)
                .onSubmit(save)
            HStack(spacing: 8) {
                Menu {
                    ForEach(AnnotationKind.allCases) { k in
                        Button { kind = k } label: { Label(k.label, systemImage: k.symbol) }
                    }
                } label: {
                    Label(kind.label, systemImage: kind.symbol)
                        .font(.caption.weight(.medium))
                        .foregroundStyle(kind == .comentario ? Color.secondary : kind.color)
                }
                .menuStyle(.borderlessButton)
                .menuIndicator(.visible)
                .fixedSize()
                if kind == .perguntarAgente {
                    Text("o agente responde na próxima conversa")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                        .lineLimit(1)
                }
                Spacer()
                Button(action: save) {
                    Image(systemName: saving ? "ellipsis" : "arrow.up")
                        .font(.system(size: 12, weight: .bold))
                        .frame(width: 16, height: 16)
                }
                .primaryButton()
                .buttonBorderShape(.circle)
                .disabled(!canSend)
                .keyboardShortcut(.return, modifiers: .command)
                .help("Enviar (Return ou ⌘↩)")
            }
        }
        .padding(12)
        .glassSurface(cornerRadius: 16)
        .padding(12)
    }

    private func save() {
        guard canSend else { return }
        let text = draft
        let chosen = kind
        saving = true
        Task {
            let ok = await store.annotate(kind: chosen, text: text, target: target, project: project)
            saving = false
            if ok { draft = ""; kind = .comentario }
        }
    }
}

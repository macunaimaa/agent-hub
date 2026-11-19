import AppKit
import SwiftUI

/// Captura rápida estilo "adição rápida" do Todoist: uma linha grande de texto e fichas embaixo.
/// Usada na barra de menus, na janela do atalho ⌥⌘H e como folha dentro do app (⌘N).
struct QuickCaptureView: View {
    enum Style { case menuBar, window, sheet }

    @EnvironmentObject var store: HubStore
    @Environment(\.openWindow) private var openWindow
    var style: Style = .menuBar
    var onDone: (() -> Void)? = nil

    @State private var project: String = ""
    @State private var kind: AnnotationKind = .duvidaDepois
    @State private var text = ""
    @State private var saved = false
    @State private var saving = false
    @FocusState private var focused: Bool

    private var canSave: Bool {
        !saving && !project.isEmpty && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if style != .menuBar {
                Text("Nova anotação").font(.headline)
            }
            TextField("O que você quer lembrar, comentar ou perguntar?", text: $text, axis: .vertical)
                .textFieldStyle(.plain)
                .font(.system(size: 15))
                .lineLimit(2...8)
                .focused($focused)
                .onSubmit(save)

            HStack(spacing: 6) {
                Menu {
                    ForEach(store.projects) { p in
                        Button(p.nome) { project = p.nome }
                    }
                } label: {
                    chipLabel(symbol: "number", text: project.isEmpty ? "Projeto" : project,
                              color: project.isEmpty ? .secondary : projectColor(project))
                }
                .menuStyle(.borderlessButton)
                .fixedSize()

                Menu {
                    ForEach(AnnotationKind.allCases) { k in
                        Button { kind = k } label: { Label(k.label, systemImage: k.symbol) }
                    }
                } label: {
                    chipLabel(symbol: kind.symbol, text: kind.label, color: kind.color)
                }
                .menuStyle(.borderlessButton)
                .fixedSize()
                Spacer()
            }
            .glassGroup(spacing: 6)

            if kind == .perguntarAgente {
                Text("Entra na fila: a próxima conversa do agente neste projeto recebe a pergunta.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Divider()

            HStack {
                if saved {
                    Label("Salvo", systemImage: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                        .transition(.opacity)
                } else if let error = store.lastError {
                    Text(error).font(.caption).foregroundStyle(.red).lineLimit(2)
                } else if style == .menuBar {
                    Button("Abrir Agent Hub") {
                        openWindow(id: "main")
                        NSApp.activate(ignoringOtherApps: true)
                    }
                    .buttonStyle(.link)
                    .font(.caption)
                }
                Spacer()
                if style != .menuBar {
                    Button("Cancelar") { onDone?() ; closeWindowIfNeeded() }
                        .keyboardShortcut(.cancelAction)
                        .secondaryButton()
                }
                Button(saving ? "Salvando" : "Salvar", action: save)
                    .keyboardShortcut(.return, modifiers: .command)
                    .primaryButton()
                    .disabled(!canSave)
            }
        }
        .padding(16)
        .frame(width: style == .sheet ? 480 : 380)
        .onAppear {
            pickDefaultProject()
            focused = true
        }
        .onChange(of: store.projects.map(\.nome)) { _, _ in pickDefaultProject() }
    }

    private func chipLabel(symbol: String, text: String, color: Color) -> some View {
        HStack(spacing: 4) {
            Image(systemName: symbol).foregroundStyle(color)
            Text(text).foregroundStyle(.primary)
        }
        .font(.system(size: 12))
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .glassCapsule()
    }

    private func pickDefaultProject() {
        let names = store.projects.map(\.nome)
        if names.contains(project) { return }
        if let selected = store.selectedProjectName, names.contains(selected), style == .sheet {
            project = selected
        } else if let active = store.snapshot?.ativo, names.contains(active) {
            project = active
        } else if let selected = store.selectedProjectName, names.contains(selected) {
            project = selected
        } else {
            project = names.first ?? ""
        }
    }

    private func save() {
        guard canSave else { return }
        let body = text
        saving = true
        Task {
            let ok = await store.annotate(kind: kind, text: body, target: .projeto, project: project)
            saving = false
            guard ok else { return }
            text = ""
            withAnimation { saved = true }
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            withAnimation { saved = false }
            if style == .sheet { onDone?() }
        }
    }

    private func closeWindowIfNeeded() {
        if style == .window { NSApp.keyWindow?.close() }
    }
}

/// Paleta de busca (⌘K) em todos os projetos.
struct SearchPalette: View {
    @EnvironmentObject var store: HubStore
    var onPick: (String, String) -> Void
    var onCancel: () -> Void

    @State private var query = ""
    @State private var highlighted = 0
    @FocusState private var focused: Bool

    private var results: [(project: HubProject, item: HubItem)] {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else {
            // Sem busca: os mais recentes.
            return store.projects.flatMap { p in p.itens.map { (project: p, item: $0) } }
                .sorted { ($0.item.data, $0.item.ordem) > ($1.item.data, $1.item.ordem) }
                .prefix(8).map { $0 }
        }
        func hit(_ s: String) -> Bool { s.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        return store.projects.flatMap { p in
            p.itens.filter { hit($0.titulo) || hit($0.id) || hit($0.texto) }.map { (project: p, item: $0) }
        }
        .sorted { ($0.item.data, $0.item.ordem) > ($1.item.data, $1.item.ordem) }
        .prefix(30).map { $0 }
    }

    var body: some View {
        let list = results
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("Buscar decisões, dados, dúvidas, conversas…", text: $query)
                    .textFieldStyle(.plain)
                    .font(.system(size: 16))
                    .focused($focused)
                    .onSubmit { pick(list) }
                    .onKeyPress(.downArrow) { highlighted = min(highlighted + 1, max(list.count - 1, 0)); return .handled }
                    .onKeyPress(.upArrow) { highlighted = max(highlighted - 1, 0); return .handled }
            }
            .padding(14)
            Divider()
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 2) {
                        if query.isEmpty {
                            Text("Recentes").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                                .padding(.horizontal, 10).padding(.top, 8)
                        }
                        if list.isEmpty {
                            Text("Nada encontrado.").foregroundStyle(.secondary).padding(14)
                        }
                        ForEach(Array(list.enumerated()), id: \.offset) { index, r in
                            HStack(spacing: 10) {
                                KindMarker(kind: r.item.kind, size: 18)
                                Text(r.item.titulo.isEmpty ? r.item.arquivo : r.item.titulo).lineLimit(1)
                                Spacer()
                                ProjectTag(name: r.project.nome)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 7)
                            .background(RoundedRectangle(cornerRadius: 7)
                                .fill(index == highlighted ? Theme.accent.opacity(0.13) : .clear))
                            .contentShape(Rectangle())
                            .onTapGesture { onPick(r.project.nome, r.item.id) }
                            .id(index)
                        }
                    }
                    .padding(6)
                }
                .onChange(of: highlighted) { _, i in proxy.scrollTo(i) }
            }
            .frame(height: 320)
        }
        .frame(width: 560)
        .onAppear { focused = true }
        .onChange(of: query) { _, _ in highlighted = 0 }
        .onExitCommand(perform: onCancel)
    }

    private func pick(_ list: [(project: HubProject, item: HubItem)]) {
        guard list.indices.contains(highlighted) else { return }
        onPick(list[highlighted].project.nome, list[highlighted].item.id)
    }
}

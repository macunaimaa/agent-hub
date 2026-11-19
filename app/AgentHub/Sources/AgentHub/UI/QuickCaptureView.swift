import AppKit
import SwiftUI

/// Captura rápida: anotação geral num projeto (barra de menus e janela do atalho ⌥⌘H).
struct QuickCaptureView: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.openWindow) private var openWindow
    var showsOpenApp: Bool = true

    @State private var project: String = ""
    @State private var kind: AnnotationKind = .duvidaDepois
    @State private var text = ""
    @State private var saved = false
    @State private var saving = false
    @FocusState private var editorFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Picker("Projeto", selection: $project) {
                    ForEach(store.projects) { p in
                        Text(p.nome).tag(p.nome)
                    }
                }
                Picker("Tipo", selection: $kind) {
                    ForEach(AnnotationKind.allCases) { k in Text(k.label).tag(k) }
                }
                .labelsHidden()
                .fixedSize()
            }
            TextEditor(text: $text)
                .font(.body)
                .focused($editorFocused)
                .scrollContentBackground(.hidden)
                .padding(4)
                .background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.3)))
            HStack {
                if saved {
                    Label("Salvo", systemImage: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                        .transition(.opacity)
                } else if let error = store.lastError {
                    Text(error).font(.caption).foregroundStyle(.red).lineLimit(2)
                }
                Spacer()
                Button(saving ? "Salvando" : "Salvar", action: save)
                    .keyboardShortcut(.return, modifiers: .command)
                    .buttonStyle(.borderedProminent)
                    .disabled(saving || project.isEmpty || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            if showsOpenApp {
                Divider()
                Button("Abrir Agent Hub") {
                    openWindow(id: "main")
                    NSApp.activate(ignoringOtherApps: true)
                }
                .buttonStyle(.link)
            }
        }
        .padding(12)
        .onAppear {
            pickDefaultProject()
            editorFocused = true
        }
        .onChange(of: store.projects.map(\.nome)) { _, _ in pickDefaultProject() }
    }

    private func pickDefaultProject() {
        let names = store.projects.map(\.nome)
        if names.contains(project) { return }
        if let active = store.snapshot?.ativo, names.contains(active) {
            project = active
        } else if let selected = store.selectedProjectName, names.contains(selected) {
            project = selected
        } else {
            project = names.first ?? ""
        }
    }

    private func save() {
        let body = text
        saving = true
        Task {
            let ok = await store.annotate(kind: kind, text: body, target: .projeto, project: project)
            saving = false
            guard ok else { return }
            text = ""
            withAnimation { saved = true }
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            withAnimation { saved = false }
        }
    }
}

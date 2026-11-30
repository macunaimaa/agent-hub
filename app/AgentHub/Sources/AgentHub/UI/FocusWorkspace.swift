import AppKit
import SwiftUI

struct FocusWorkspace: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let location: HubLocation
    let draftID: UUID
    @Binding var overviewMuted: Bool
    var open: (HubLocation) -> Void
    var newDraft: () -> Void

    @State private var text: String
    @State private var showSource = true

    init(location: HubLocation, draftID: UUID, initialText: String, overviewMuted: Binding<Bool>,
         open: @escaping (HubLocation) -> Void, newDraft: @escaping () -> Void) {
        self.location = location
        self.draftID = draftID
        _text = State(initialValue: initialText)
        _overviewMuted = overviewMuted
        self.open = open
        self.newDraft = newDraft
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            Divider()
            if showSource {
                HSplitView {
                    FocusSourceView(location: location, open: open)
                        .frame(minWidth: 242, idealWidth: 350, maxWidth: 550)
                        .background(accent.opacity(0.045))
                    editor.frame(minWidth: 355)
                }
            } else {
                editor.frame(maxWidth: 900)
                    .frame(maxWidth: .infinity)
            }
        }
    }

    private var header: some View {
        let title = store.title(for: location)
        return HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(store.projectTag(location.project))
                    .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                Text(markdown(title))
                    .font(.system(size: 21, weight: .semibold, design: .serif))
                    .lineLimit(2)
                    .help(title)
                    .accessibilityAddTraits(.isHeader)
            }
            Spacer(minLength: 4)
            HStack(spacing: 9) {
                Button {
                    showSource.toggle()
                } label: {
                    Label(showSource ? "Ocultar registro" : "Mostrar registro", systemImage: "doc.text")
                        .labelStyle(.iconOnly)
                }
                .help(showSource ? "Ocultar registro" : "Mostrar registro")
                .accessibilityLabel(showSource ? "Ocultar registro" : "Mostrar registro")
                Button {
                    overviewMuted.toggle()
                } label: {
                    Label(overviewMuted ? "Mostrar visão geral" : "Silenciar visão geral",
                          systemImage: overviewMuted ? "sidebar.left" : "bell.slash")
                        .labelStyle(.iconOnly)
                }
                .help(overviewMuted ? "Mostrar visão geral" : "Silenciar visão geral")
                .accessibilityLabel(overviewMuted ? "Mostrar visão geral" : "Silenciar visão geral")
            }
            .buttonStyle(.borderless)
        }
        .padding(.horizontal, 22)
        .padding(.vertical, 14)
    }

    private var editor: some View {
        VStack(spacing: 0) {
            HStack(spacing: 9) {
                Text("Rascunho").font(.headline)
                Spacer(minLength: 5)
                if let draft = store.draft(draftID) {
                    Text("Salvo neste Mac").font(.caption).foregroundStyle(.secondary)
                    Button {
                        store.toggleDraftPin(draftID)
                    } label: {
                        Image(systemName: draft.pinned ? "pin.fill" : "pin")
                    }
                    .buttonStyle(.borderless)
                    .help(draft.pinned ? "Desafixar rascunho" : "Fixar rascunho")
                    .accessibilityLabel(draft.pinned ? "Desafixar rascunho" : "Fixar rascunho")
                }
                Menu {
                    Button("Novo rascunho", action: newDraft)
                    Button("Copiar Markdown") {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(text, forType: .string)
                    }
                    .disabled(text.isEmpty)
                } label: {
                    Label("Ações do rascunho", systemImage: "ellipsis")
                }
                .menuIndicator(.hidden)
                .labelStyle(.iconOnly)
                .fixedSize()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            Divider()
            FocusMarkdownEditor(text: Binding(get: { text }, set: {
                text = $0
                store.editDraft(draftID, location: location, text: $0)
            }))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

struct DraftsButton: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    @State private var isOpen = false
    var open: (FocusDraft) -> Void

    private var pinnedCount: Int { store.drafts.filter(\.pinned).count }

    var body: some View {
        Button {
            isOpen.toggle()
        } label: {
            HStack(spacing: 4) {
                Label("Rascunhos", systemImage: "pin").labelStyle(.titleAndIcon)
                if pinnedCount > 0 {
                    Text("\(pinnedCount)")
                        .font(.caption2.weight(.semibold).monospacedDigit())
                }
            }
        }
        .help("Rascunhos")
        .accessibilityLabel(pinnedCount > 0 ? "Rascunhos, " + plural(pinnedCount, "fixado", "fixados") : "Rascunhos")
        .popover(isPresented: $isOpen, arrowEdge: .top) {
            let drafts = store.drafts.sorted { $0.updatedAt > $1.updatedAt }
            VStack(alignment: .leading, spacing: 0) {
                Text("Rascunhos").font(.headline).padding(14)
                Divider()
                if drafts.isEmpty {
                    Text("Os rascunhos do Modo Foco aparecem aqui.")
                        .font(.callout).foregroundStyle(.secondary).padding(14)
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 2) {
                            draftSection("Fixados", drafts: drafts.filter(\.pinned))
                            draftSection("Recentes", drafts: drafts.filter { !$0.pinned })
                        }
                        .padding(8)
                    }
                    .frame(maxHeight: 380)
                }
            }
            .frame(width: 338)
        }
    }

    @ViewBuilder
    private func draftSection(_ title: String, drafts: [FocusDraft]) -> some View {
        if !drafts.isEmpty {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                .padding(.leading, 7).padding(.top, 6)
            ForEach(drafts) { draft in
                HStack(spacing: 4) {
                    Button {
                        isOpen = false
                        open(draft)
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(draft.title).font(.callout.weight(.medium)).lineLimit(1)
                            HStack(spacing: 5) {
                                Circle().fill(store.color(for: draft.location.project)).frame(width: 5, height: 5)
                                Text(store.displayName(draft.location.project))
                                Text("·")
                                Text(store.title(for: draft.location)).lineLimit(1)
                            }
                            .font(.caption).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(HighlightOnHover())
                    Button {
                        store.toggleDraftPin(draft.id)
                    } label: {
                        Image(systemName: draft.pinned ? "pin.fill" : "pin")
                            .foregroundStyle(draft.pinned ? accent : Color.secondary)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(draft.pinned ? "Desafixar " + draft.title : "Fixar " + draft.title)
                    .help(draft.pinned ? "Desafixar" : "Fixar")
                }
                .padding(.horizontal, 3)
            }
        }
    }
}

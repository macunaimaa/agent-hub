import SwiftUI

/// Um caminho para subir de nível e um histórico separado para retomar a origem exata.
struct WorkspaceTrail: View {
    @Environment(\.projectAccent) private var accent
    let previous: String?
    let origin: String?
    let project: String
    let location: String?
    let leaf: String?
    let back: () -> Void
    let toOrigin: () -> Void
    let toProject: () -> Void
    let toRecord: () -> Void

    var body: some View {
        HStack(spacing: 9) {
            Button(action: back) {
                Image(systemName: "chevron.backward").frame(width: 24, height: 24)
            }
            .keyboardShortcut("[", modifiers: .command)
            .disabled(previous == nil)
            .help(previous.map { "Voltar para " + $0 + " (⌘[)" } ?? "Voltar (⌘[)")
            .accessibilityLabel(previous.map { "Voltar para " + $0 } ?? "Voltar")
            Divider().frame(height: 16)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 7) {
                    if let origin {
                        Button(origin, action: toOrigin)
                        separator
                    }
                    Button(action: toProject) {
                        HStack(spacing: 5) {
                            RoundedRectangle(cornerRadius: 2).fill(accent).frame(width: 8, height: 12)
                            Text(project)
                        }
                    }
                    separator
                    if let location, leaf != nil {
                        Button(location, action: toRecord)
                        separator
                    }
                    current
                }
                .fixedSize(horizontal: true, vertical: false)
                HStack(spacing: 7) {
                    Menu {
                        if let origin { Button(origin, action: toOrigin) }
                        Button(project, action: toProject)
                        if let location, leaf != nil { Button(location, action: toRecord) }
                    } label: {
                        Image(systemName: "ellipsis")
                    }
                    .menuIndicator(.hidden)
                    .fixedSize()
                    .accessibilityLabel("Níveis de navegação")
                    separator
                    current
                }
            }
            Spacer(minLength: 0)
        }
        .font(.callout)
        .foregroundStyle(.secondary)
        .buttonStyle(.plain)
        .padding(.horizontal, 16)
        .padding(.vertical, 3)
        .background(.background.opacity(0.55))
        .overlay(alignment: .bottom) { Divider() }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Caminho de navegação")
    }

    private var current: some View {
        Text(leaf ?? location ?? project)
            .fontWeight(.semibold)
            .foregroundStyle(.primary)
            .lineLimit(1)
            .help(leaf ?? location ?? project)
    }

    private var separator: some View {
        Image(systemName: "chevron.right")
            .font(.system(size: 8, weight: .semibold)).accessibilityHidden(true)
    }
}

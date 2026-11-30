import AppKit
import SwiftUI

struct ProjectAppearanceView: View {
    let project: String
    var onSave: (String, UInt32?) -> Void
    var onCancel: () -> Void

    @State private var name: String
    @State private var color: Color
    @State private var customColor: Bool

    init(project: String, appearance: ProjectAppearance?, color: Color,
         onSave: @escaping (String, UInt32?) -> Void, onCancel: @escaping () -> Void) {
        self.project = project
        self.onSave = onSave
        self.onCancel = onCancel
        _name = State(initialValue: appearance?.name ?? project)
        _color = State(initialValue: color)
        _customColor = State(initialValue: appearance?.rgb != nil)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Nome e cor do projeto").font(.title2.weight(.semibold))
            Form {
                TextField("Nome de exibição", text: $name)
                ColorPicker("Cor do projeto", selection: Binding(
                    get: { color },
                    set: { color = $0; customColor = true }
                ), supportsOpacity: false)
            }
            .formStyle(.grouped)
            .scrollDisabled(true)
            HStack {
                Button("Restaurar padrão") {
                    name = project
                    color = projectColor(project)
                    customColor = false
                }
                Spacer()
                Button("Cancelar", action: onCancel).keyboardShortcut(.cancelAction)
                Button("Salvar") { onSave(name, customColor ? rgb : nil) }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(20)
        .frame(width: 440, height: 224)
        .tint(color)
    }

    private var rgb: UInt32? {
        guard let value = NSColor(color).usingColorSpace(.sRGB) else { return nil }
        let channels = [value.redComponent, value.greenComponent, value.blueComponent]
        return channels.reduce(UInt32(0)) { ($0 << 8) | UInt32((min(max($1, 0), 1) * 255).rounded()) }
    }
}

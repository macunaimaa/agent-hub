import AppKit
import SwiftUI

/// Primeira execução: hub ausente ou ainda sem projetos. Ensina o próximo passo com o comando pronto para copiar.
struct WelcomeView: View {
    @Environment(\.projectAccent) private var accent
    let installed: Bool
    @State private var copied = false

    private var command: String { installed ? "hub adotar" : "python3 hub/hub.py install" }

    var body: some View {
        ScrollView {
            ReadingColumn {
                VStack(spacing: 22) {
                    Image(nsImage: NSApp.applicationIconImage)
                        .resizable().frame(width: 92, height: 92)
                        .entrance()
                    VStack(spacing: 8) {
                        Text("Bem-vindo ao Agent Hub").font(.system(size: 34, weight: .semibold, design: .serif))
                        Text(installed
                             ? "O hub está pronto, mas ainda não há projetos. Peça a um agente para registrar o trabalho e ele aparece aqui."
                             : "Este app lê o hub: a pasta onde os agentes registram decisões, dados e conversas. Falta instalar o hub neste Mac.")
                            .font(.system(size: 16)).foregroundStyle(.secondary)
                            .multilineTextAlignment(.center).frame(maxWidth: 520)
                    }
                    .entrance(index: 1)
                    VStack(alignment: .leading, spacing: 14) {
                        stepRow(1, installed ? "Entre na pasta do projeto" : "Abra o Terminal na pasta do Agent Hub")
                        stepRow(2, installed ? "Peça ao agente para rodar o comando abaixo" : "Rode o comando abaixo uma vez")
                        HStack {
                            Text(command).font(.system(size: 14, weight: .medium, design: .monospaced)).textSelection(.enabled)
                            Spacer()
                            Button {
                                NSPasteboard.general.clearContents()
                                NSPasteboard.general.setString(command, forType: .string)
                                withAnimation(Motion.spring) { copied = true }
                            } label: {
                                Label(copied ? "Copiado" : "Copiar", systemImage: copied ? "checkmark" : "doc.on.doc")
                            }
                            .discoverButton(accent)
                        }
                        .padding(14)
                        .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
                        stepRow(3, "Volte aqui. O que precisar de você aparece na primeira tela.")
                    }
                    .frame(maxWidth: 520, alignment: .leading)
                    .entrance(index: 2)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 64)
            }
        }
    }

    private func stepRow(_ number: Int, _ text: String) -> some View {
        HStack(spacing: 12) {
            Text("\(number)").font(.system(size: 13, weight: .bold, design: .rounded)).foregroundStyle(accent)
                .frame(width: 26, height: 26).background(accent.opacity(0.14), in: Circle())
            Text(text).font(.system(size: 15))
        }
    }
}

/// Lista de atalhos, aberta por ⌘/ ou pelo rodapé da tela inicial.
struct ShortcutsSheet: View {
    var onClose: () -> Void

    private let groups: [(String, [(String, String)])] = [
        ("Navegar", [("⌘1", "Precisa de você (início)"), ("⌘K", "Buscar no hub"), ("↑ ↓", "Percorrer a lista"),
                     ("↩", "Abrir o item selecionado"), ("Esc", "Fechar o painel ou voltar"), ("⌘[", "Voltar um passo")]),
        ("Decidir", [("A", "Aceitar a decisão proposta"), ("P", "Deixar a decisão pendente")]),
        ("Escrever", [("⌘N", "Nova anotação"), ("⌥⌘H", "Captura rápida, de qualquer app"), ("⇧⌘F", "Modo Foco")]),
        ("Outros", [("⌘R", "Recarregar o hub"), ("⌘/", "Mostrar estes atalhos")]),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Atalhos").font(.system(size: 22, weight: .bold))
            ForEach(groups, id: \.0) { group in
                VStack(alignment: .leading, spacing: 8) {
                    Text(group.0).font(.system(size: 12, weight: .bold)).foregroundStyle(.secondary)
                    ForEach(group.1, id: \.0) { key, text in
                        HStack(spacing: 12) {
                            KeyHint(keys: key).frame(width: 70, alignment: .leading)
                            Text(text).font(.system(size: 14))
                        }
                    }
                }
            }
            HStack { Spacer(); Button("Fechar", action: onClose).keyboardShortcut(.cancelAction) }
        }
        .padding(24)
        .frame(width: 420)
    }
}

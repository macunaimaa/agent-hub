import AppKit
import SwiftUI

/// Linguagem visual do app (ver docs/estudo-ux.md, seção 3).
enum Theme {
    /// Coral quente: ação principal, seleção, não lidos e contagens que pedem ação.
    static let accent = Color(red: 0.86, green: 0.30, blue: 0.24)
    /// Largura máxima da coluna de leitura.
    static let contentWidth: CGFloat = 760
    static let rowCorner: CGFloat = 8

    static let projectPalette: [Color] = [
        Color(red: 0.86, green: 0.30, blue: 0.24),
        Color(red: 0.95, green: 0.55, blue: 0.15),
        Color(red: 0.20, green: 0.62, blue: 0.35),
        Color(red: 0.16, green: 0.55, blue: 0.75),
        Color(red: 0.45, green: 0.36, blue: 0.80),
        Color(red: 0.78, green: 0.30, blue: 0.62),
        Color(red: 0.10, green: 0.60, blue: 0.60),
        Color(red: 0.55, green: 0.45, blue: 0.30),
    ]
}

extension ItemKind {
    var color: Color {
        switch self {
        case .decisao: return .purple
        case .dado: return .blue
        case .necessidade: return .orange
        case .duvida: return .pink
        case .sessao: return .gray
        case .viz: return .teal
        }
    }
}

extension AnnotationKind {
    var color: Color {
        switch self {
        case .comentario: return .secondary
        case .duvidaDepois: return .blue
        case .perguntarAgente: return .orange
        case .entendi: return .green
        case .naoEntendi: return .pink
        }
    }
}

/// Cor estável por projeto (soma dos escalares do nome; não muda entre execuções).
func projectColor(_ name: String) -> Color {
    let sum = name.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }
    return Theme.projectPalette[sum % Theme.projectPalette.count]
}

// MARK: - Vidro (Liquid Glass no macOS 26+, material antes disso)

extension View {
    /// Superfície de vidro com cantos arredondados. Só para controles e camadas flutuantes, nunca para conteúdo.
    @ViewBuilder
    func glassSurface(cornerRadius: CGFloat = 12, interactive: Bool = false) -> some View {
        if #available(macOS 26.0, *) {
            self.glassEffect(interactive ? .regular.interactive() : .regular,
                             in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        } else {
            self.background(.regularMaterial, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(Color.primary.opacity(0.08)))
        }
    }

    @ViewBuilder
    func glassCapsule(tint: Color? = nil) -> some View {
        if #available(macOS 26.0, *) {
            self.glassEffect(tint.map { Glass.regular.tint($0.opacity(0.35)).interactive() } ?? .regular.interactive(),
                             in: Capsule())
        } else {
            self.background(tint.map { AnyShapeStyle($0.opacity(0.18)) } ?? AnyShapeStyle(.regularMaterial), in: Capsule())
                .overlay(Capsule().strokeBorder(Color.primary.opacity(0.08)))
        }
    }

    /// Botão principal (coral). Vidro proeminente no macOS 26+.
    @ViewBuilder
    func primaryButton() -> some View {
        if #available(macOS 26.0, *) {
            self.buttonStyle(.glassProminent).tint(Theme.accent)
        } else {
            self.buttonStyle(.borderedProminent).tint(Theme.accent)
        }
    }

    /// Botão secundário. Vidro no macOS 26+.
    @ViewBuilder
    func secondaryButton() -> some View {
        if #available(macOS 26.0, *) {
            self.buttonStyle(.glass)
        } else {
            self.buttonStyle(.bordered)
        }
    }

    /// Container que agrupa vários elementos de vidro próximos (recomendação da HIG).
    @ViewBuilder
    func glassGroup(spacing: CGFloat = 8) -> some View {
        if #available(macOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) { self }
        } else {
            self
        }
    }
}

// MARK: - Peças pequenas

/// Marcador circular do tipo do item (o lugar do círculo de tarefa do Todoist).
struct KindMarker: View {
    let kind: ItemKind?
    var size: CGFloat = 22

    var body: some View {
        let color = kind?.color ?? .secondary
        ZStack {
            Circle().fill(color.opacity(0.14))
            Circle().strokeBorder(color.opacity(0.55), lineWidth: 1)
            Image(systemName: kind?.symbol ?? "doc")
                .font(.system(size: size * 0.46, weight: .semibold))
                .foregroundStyle(color)
        }
        .frame(width: size, height: size)
    }
}

/// "#" colorido do projeto + nome (ficha usada em listas que misturam projetos).
struct ProjectTag: View {
    let name: String

    var body: some View {
        HStack(spacing: 3) {
            Text(name).lineLimit(1)
            Image(systemName: "number")
                .font(.system(size: 9, weight: .bold))
                .foregroundStyle(projectColor(name))
        }
        .font(.caption)
        .foregroundStyle(.secondary)
    }
}

struct Pill: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.system(size: 10.5, weight: .semibold))
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .foregroundStyle(color)
            .background(color.opacity(0.13), in: Capsule())
    }
}

struct Avatar: View {
    let autor: String
    var size: CGFloat = 26

    private var isAgent: Bool { autor.hasPrefix("agente") }

    var body: some View {
        ZStack {
            Circle().fill(isAgent ? Theme.accent.opacity(0.15) : Color.secondary.opacity(0.18))
            if isAgent {
                Image(systemName: "sparkles")
                    .font(.system(size: size * 0.45, weight: .semibold))
                    .foregroundStyle(Theme.accent)
            } else {
                Text(String(authorLabel(autor).prefix(1)).uppercased())
                    .font(.system(size: size * 0.45, weight: .semibold))
                    .foregroundStyle(.secondary)
            }
        }
        .frame(width: size, height: size)
    }
}

/// Cabeçalho de seção estilo Todoist: texto em negrito, contagem cinza e fio embaixo.
struct SectionHeader: View {
    let title: String
    var count: Int? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(title).font(.system(size: 13, weight: .bold))
                if let count { Text("\(count)").font(.system(size: 12)).foregroundStyle(.tertiary) }
            }
            Divider()
        }
        .padding(.top, 18)
        .padding(.bottom, 2)
    }
}

/// Título grande da vista + subtítulo.
struct ViewTitle<Accessory: View>: View {
    let title: String
    var subtitle: String? = nil
    @ViewBuilder var accessory: () -> Accessory

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.system(size: 26, weight: .bold))
                if let subtitle {
                    Text(subtitle).font(.callout).foregroundStyle(.secondary)
                }
            }
            Spacer()
            accessory()
        }
        .padding(.top, 28)
    }
}

extension ViewTitle where Accessory == EmptyView {
    init(title: String, subtitle: String? = nil) {
        self.init(title: title, subtitle: subtitle) { EmptyView() }
    }
}

/// Estado vazio que ensina o próximo passo.
struct EmptyHint: View {
    let symbol: String
    let title: String
    let message: String

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: symbol)
                .font(.system(size: 34, weight: .light))
                .foregroundStyle(Theme.accent.opacity(0.7))
            Text(title).font(.headline)
            Text(message)
                .font(.callout)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 380)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 60)
    }
}

/// Coluna de leitura centralizada com largura máxima.
struct ReadingColumn<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        content()
            .frame(maxWidth: Theme.contentWidth, alignment: .leading)
            .padding(.horizontal, 28)
            .frame(maxWidth: .infinity)
    }
}

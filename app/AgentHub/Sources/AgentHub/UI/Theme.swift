import AppKit
import SwiftUI

/// Linguagem visual do app (ver docs/estudo-ux.md, seção 3).
enum Theme {
    /// Coral quente: ação principal, seleção, não lidos e contagens que pedem ação.
    static let accent = Color(red: 0.86, green: 0.30, blue: 0.24)
    /// Largura máxima da coluna de leitura.
    static let contentWidth: CGFloat = 820
    static let rowCorner: CGFloat = 8
    static let workspaceWidth: CGFloat = 292

    static func workspace(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(red: 0.08, green: 0.09, blue: 0.10)
            : Color(red: 0.99, green: 0.98, blue: 0.96)
    }

    static func monitor(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(red: 0.12, green: 0.13, blue: 0.15)
            : Color(red: 0.94, green: 0.94, blue: 0.92)
    }

    /// Mantém o matiz escolhido nos controles, mesmo com branco sobre o papel ou preto no escuro.
    static func readableAccent(_ color: Color, in scheme: ColorScheme) -> Color {
        guard let rgb = NSColor(color).usingColorSpace(.sRGB),
              let surface = NSColor(workspace(scheme)).usingColorSpace(.sRGB) else { return color }
        func luminance(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> CGFloat {
            func linear(_ channel: CGFloat) -> CGFloat {
                channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
        }
        let background = luminance(surface.redComponent, surface.greenComponent, surface.blueComponent)
        var (r, g, b) = (rgb.redComponent, rgb.greenComponent, rgb.blueComponent)
        let target: CGFloat = scheme == .dark ? 1 : 0
        for _ in 0..<24 {
            let ink = luminance(r, g, b)
            if (max(ink, background) + 0.05) / (min(ink, background) + 0.05) >= 5 { break }
            r += (target - r) * 0.12
            g += (target - g) * 0.12
            b += (target - b) * 0.12
        }
        return Color(red: r, green: g, blue: b)
    }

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

extension Color {
    /// Cor que muda com a aparência: tons escuros no claro (texto legível), tons claros no escuro.
    static func adaptive(light: (Double, Double, Double), dark: (Double, Double, Double)) -> Color {
        Color(nsColor: NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
            let c = isDark ? dark : light
            return NSColor(srgbRed: c.0, green: c.1, blue: c.2, alpha: 1)
        })
    }
}

extension RecordState {
    /// Cor do estado. Cada estado tem cor, símbolo e texto próprios (não depende só da cor).
    var color: Color {
        switch self {
        case .proposta: return .adaptive(light: (0.33, 0.27, 0.80), dark: (0.70, 0.66, 1.00))
        case .aceita, .resolvida: return .adaptive(light: (0.08, 0.48, 0.24), dark: (0.46, 0.86, 0.56))
        case .substituida: return .adaptive(light: (0.38, 0.38, 0.42), dark: (0.70, 0.70, 0.74))
        case .pendente: return .adaptive(light: (0.70, 0.36, 0.00), dark: (1.00, 0.75, 0.32))
        case .naoVerificada: return .adaptive(light: (0.08, 0.38, 0.70), dark: (0.52, 0.76, 1.00))
        case .respondida: return .adaptive(light: (0.00, 0.43, 0.48), dark: (0.42, 0.86, 0.92))
        }
    }
}

extension Theme {
    static let expired = Color.adaptive(light: (0.76, 0.12, 0.14), dark: (1.00, 0.52, 0.48))
    /// Barras de atividade (oklch aproximado): verde, âmbar, vermelho.
    static let barGreen = Color(red: 0.25, green: 0.74, blue: 0.45)
    static let barAmber = Color(red: 0.96, green: 0.68, blue: 0.18)
    static let barRed = Color(red: 0.92, green: 0.32, blue: 0.30)
    /// Texto secundário com contraste mais forte que `.secondary` no papel claro.
    static let body2 = Color.primary.opacity(0.74)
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

/// Cor estável por projeto, inclusive ao trocar a ordem da lista ou reiniciar o app.
func projectColor(_ name: String) -> Color {
    let hash = name.utf8.reduce(UInt64(14_695_981_039_346_656_037)) {
        ($0 ^ UInt64($1)) &* 1_099_511_628_211
    }
    return Theme.projectPalette[Int((hash >> 32) % UInt64(Theme.projectPalette.count))]
}

private struct ProjectAccentKey: EnvironmentKey {
    static let defaultValue = Theme.accent
}

extension EnvironmentValues {
    var projectAccent: Color {
        get { self[ProjectAccentKey.self] }
        set { self[ProjectAccentKey.self] = newValue }
    }
}

extension HubStore {
    func color(for project: String) -> Color {
        guard let rgb = appearances[project]?.rgb else { return projectColor(project) }
        return Color(red: Double((rgb >> 16) & 255) / 255,
                     green: Double((rgb >> 8) & 255) / 255,
                     blue: Double(rgb & 255) / 255)
    }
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

    func primaryButton() -> some View {
        modifier(ProjectPrimaryButton())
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

private struct ProjectPrimaryButton: ViewModifier {
    @Environment(\.projectAccent) private var accent

    func body(content: Content) -> some View {
        if #available(macOS 26.0, *) {
            content.buttonStyle(.glassProminent).tint(accent)
        } else {
            content.buttonStyle(.borderedProminent).tint(accent)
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
struct ProjectCode: View {
    @EnvironmentObject var store: HubStore
    let project: String

    var body: some View {
        let number = store.appearances[project]?.number
        Text(number.map { "P" + String($0) } ?? "P")
            .font(.caption.weight(.bold).monospacedDigit())
            .foregroundStyle(.primary)
            .padding(.horizontal, 6).padding(.vertical, 4)
            .background(store.color(for: project).opacity(0.23), in: RoundedRectangle(cornerRadius: 5))
            .fixedSize()
    }
}

struct ProjectTag: View {
    @EnvironmentObject var store: HubStore
    let name: String

    var body: some View {
        HStack(spacing: 3) {
            Text(store.displayName(name)).lineLimit(1)
            Image(systemName: "number")
                .font(.system(size: 9, weight: .bold))
                .foregroundStyle(store.color(for: name))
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
    @Environment(\.projectAccent) private var accent
    let autor: String
    var size: CGFloat = 26

    private var isAgent: Bool { autor.hasPrefix("agente") }

    var body: some View {
        ZStack {
            Circle().fill(isAgent ? accent.opacity(0.15) : Color.secondary.opacity(0.18))
            if isAgent {
                Image(systemName: "sparkles")
                    .font(.system(size: size * 0.45, weight: .semibold))
                    .foregroundStyle(accent)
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
                Text(title).font(.system(size: 15, weight: .semibold, design: .serif))
                if let count { Text("\(count)").font(.system(size: 12)).foregroundStyle(.secondary) }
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
    @Environment(\.projectAccent) private var accent
    let symbol: String
    let title: String
    let message: String

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: symbol)
                .font(.system(size: 34, weight: .light))
                .foregroundStyle(accent.opacity(0.7))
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

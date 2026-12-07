import AppKit
import SwiftUI

// Peças visuais compartilhadas. Linguagem: superfícies calmas e espaçosas (tokens temáticos, como o Astryx),
// vidro fosco, bordas de 1 px e movimento com curva própria (como o Obsidian UI).

enum Motion {
    /// Curva do botão "Discover" do Obsidian UI: cubic-bezier(0.65, 0, 0.076, 1) em 480 ms.
    static let discover = Animation.timingCurve(0.65, 0, 0.076, 1, duration: 0.48)
    static let spring = Animation.spring(response: 0.38, dampingFraction: 0.82)
    static let snappy = Animation.spring(response: 0.28, dampingFraction: 0.78)

    static func pick(_ animation: Animation, reduce: Bool) -> Animation? { reduce ? nil : animation }
}

// MARK: - Selos de estado

struct StateBadge: View {
    let state: RecordState
    var compact = false

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: state.symbol).font(.system(size: compact ? 10 : 11, weight: .bold))
            Text(state.label)
        }
        .font(.system(size: compact ? 11 : 12, weight: .semibold))
        .foregroundStyle(state.color)
        .padding(.horizontal, 8).padding(.vertical, 3)
        .background(state.color.opacity(0.13), in: Capsule())
        .overlay(Capsule().strokeBorder(state.color.opacity(0.38), lineWidth: 1))
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Estado: " + state.label)
    }
}

struct ExpiredBadge: View {
    var text = "Expirado"

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: "clock.badge.exclamationmark").font(.system(size: 11, weight: .bold))
            Text(text)
        }
        .font(.system(size: 12, weight: .semibold))
        .foregroundStyle(Theme.expired)
        .padding(.horizontal, 8).padding(.vertical, 3)
        .background(Theme.expired.opacity(0.13), in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.expired.opacity(0.4), lineWidth: 1))
        .fixedSize()
    }
}

/// ID global "projeto/D-004" com o projeto em tom menor e o ID em destaque.
struct GlobalID: View {
    @EnvironmentObject var store: HubStore
    let project: String
    let item: HubItem
    var size: CGFloat = 12.5

    var body: some View {
        let gid = store.gid(item, in: project)
        let parts = gid.split(separator: "/", maxSplits: 1).map(String.init)
        HStack(spacing: 0) {
            if parts.count == 2 {
                Text(parts[0] + "/").foregroundStyle(.secondary)
                Text(parts[1]).foregroundStyle(item.kind?.textColor ?? .secondary)
            } else {
                Text(gid).foregroundStyle(item.kind?.textColor ?? .secondary)
            }
        }
        .font(.system(size: size, weight: .semibold, design: .monospaced))
        .lineLimit(1)
        .help("ID global: " + gid)
    }
}

extension ItemKind {
    /// Versão da cor do tipo com contraste de texto nos dois temas.
    var textColor: Color {
        switch self {
        case .decisao: return .adaptive(light: (0.42, 0.22, 0.72), dark: (0.78, 0.62, 1.0))
        case .dado: return .adaptive(light: (0.10, 0.36, 0.76), dark: (0.55, 0.75, 1.0))
        case .necessidade: return .adaptive(light: (0.68, 0.34, 0.00), dark: (1.0, 0.72, 0.36))
        case .duvida: return .adaptive(light: (0.76, 0.16, 0.46), dark: (1.0, 0.55, 0.78))
        case .sessao: return .adaptive(light: (0.34, 0.34, 0.38), dark: (0.74, 0.74, 0.78))
        case .viz: return .adaptive(light: (0.00, 0.42, 0.46), dark: (0.40, 0.85, 0.88))
        }
    }

    var chipLabel: String { self == .sessao ? "Sessão" : singular }
}

// MARK: - Botão "Discover" (Obsidian UI)

/// Pílula com borda de 1 px a 30 % de branco, fundo fosco e preenchimento que cresce no hover
/// (480 ms, cubic-bezier(0.65, 0, 0.076, 1)). Sem animação quando o Mac pede menos movimento.
struct DiscoverButtonStyle: ButtonStyle {
    var tint: Color
    var prominent = false

    func makeBody(configuration: Configuration) -> some View {
        DiscoverLabel(label: configuration.label, pressed: configuration.isPressed, tint: tint, prominent: prominent)
    }

    private struct DiscoverLabel<Label: View>: View {
        let label: Label
        let pressed: Bool
        let tint: Color
        let prominent: Bool
        @State private var hovering = false
        @State private var appeared = false
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        @Environment(\.colorScheme) private var scheme
        @Environment(\.isEnabled) private var enabled

        var body: some View {
            let filled = hovering || prominent
            label
                .font(.system(size: 13.5, weight: .semibold))
                .lineLimit(1)
                .fixedSize()
                .foregroundStyle(filled ? Color.white : Color.primary)
                .padding(.horizontal, 16).padding(.vertical, 8)
                .background {
                    ZStack(alignment: .leading) {
                        Capsule().fill(.ultraThinMaterial)
                        Capsule().fill(tint)
                            .scaleEffect(x: filled ? 1 : 0.001, anchor: .leading)
                            .opacity(prominent && !hovering ? 0.92 : 1)
                    }
                    .clipShape(Capsule())
                }
                .overlay(Capsule().strokeBorder(scheme == .dark ? Color.white.opacity(0.30) : Color.black.opacity(0.16), lineWidth: 1))
                .scaleEffect(pressed ? 0.97 : (appeared ? 1 : 0.9))
                .opacity((appeared ? 1 : 0) * (enabled ? 1 : 0.45))
                .animation(Motion.pick(Motion.discover, reduce: reduceMotion), value: hovering)
                .animation(Motion.pick(Motion.snappy, reduce: reduceMotion), value: pressed)
                .onHover { hovering = $0 }
                .onAppear {
                    withAnimation(Motion.pick(.easeOut(duration: 0.32), reduce: reduceMotion)) { appeared = true }
                }
        }
    }
}

extension View {
    func discoverButton(_ tint: Color, prominent: Bool = false) -> some View {
        buttonStyle(DiscoverButtonStyle(tint: tint, prominent: prominent))
    }

    /// Entrada em cascata: surge com fade e escala de 0,9 para 1.
    func entrance(index: Int = 0) -> some View {
        modifier(EntranceModifier(index: index))
    }

    /// Esconde o conteúdo sensível (borrado) até o clique em "Mostrar".
    func sensitiveBlur(_ hidden: Bool) -> some View {
        modifier(SensitiveMask(hidden: hidden))
    }
}

/// Borra e troca o texto por barras neutras: o conteúdo sensível não fica nem na árvore de acessibilidade.
private struct SensitiveMask: ViewModifier {
    let hidden: Bool

    func body(content: Content) -> some View {
        content
            .redacted(reason: hidden ? .placeholder : [])
            .blur(radius: hidden ? 5 : 0)
            .accessibilityHidden(hidden)
            .allowsHitTesting(!hidden)
    }
}

private struct EntranceModifier: ViewModifier {
    let index: Int
    @State private var shown = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .scaleEffect(shown || reduceMotion ? 1 : 0.9)
            .onAppear {
                guard !shown else { return }
                if reduceMotion { shown = true; return }
                withAnimation(Motion.spring.delay(Double(min(index, 8)) * 0.05)) { shown = true }
            }
    }
}

// MARK: - Cartão de superfície

struct SurfaceCard<Content: View>: View {
    var accent: Color? = nil
    var padding: CGFloat = 16
    @ViewBuilder var content: () -> Content
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        content()
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(scheme == .dark ? Color.white.opacity(0.045) : Color.white.opacity(0.78),
                        in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Color.primary.opacity(scheme == .dark ? 0.10 : 0.09), lineWidth: 1))
            .overlay(alignment: .leading) {
                if let accent { Capsule().fill(accent).frame(width: 3.5).padding(.vertical, 14).padding(.leading, 0) }
            }
    }
}

// MARK: - Atalho de teclado visível

struct KeyHint: View {
    let keys: String
    var label: String? = nil

    var body: some View {
        HStack(spacing: 5) {
            Text(keys)
                .font(.system(size: 11, weight: .semibold, design: .rounded))
                .padding(.horizontal, 6).padding(.vertical, 2)
                .background(Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 5))
                .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(Color.primary.opacity(0.12), lineWidth: 1))
            if let label { Text(label).font(.system(size: 12)).foregroundStyle(.secondary) }
        }
    }
}

// MARK: - Layout em linha com quebra (fichas)

struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    var lineSpacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        return arrange(width: width, subviews: subviews).size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let result = arrange(width: bounds.width, subviews: subviews)
        for (index, origin) in result.origins.enumerated() {
            subviews[index].place(at: CGPoint(x: bounds.minX + origin.x, y: bounds.minY + origin.y), proposal: .unspecified)
        }
    }

    private func arrange(width: CGFloat, subviews: Subviews) -> (size: CGSize, origins: [CGPoint]) {
        var origins: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0, maxX: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width {
                x = 0
                y += rowHeight + lineSpacing
                rowHeight = 0
            }
            origins.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            maxX = max(maxX, x - spacing)
            rowHeight = max(rowHeight, size.height)
        }
        return (CGSize(width: maxX, height: y + rowHeight), origins)
    }
}

// MARK: - Ficha de registro citado

/// Ficha clicável que abre o registro citado (ID global, tipo na cor).
struct RecordChip: View {
    let kind: ItemKind?
    let label: String
    var enabled = true
    var action: () -> Void = {}
    @State private var hovering = false

    var body: some View {
        let color = kind?.textColor ?? .secondary
        Button(action: action) {
            HStack(spacing: 5) {
                Image(systemName: kind?.symbol ?? "questionmark").font(.system(size: 10.5, weight: .bold))
                Text(label).font(.system(size: 12, weight: .semibold, design: .monospaced))
                if enabled { Image(systemName: "arrow.up.right").font(.system(size: 8.5, weight: .bold)).opacity(hovering ? 1 : 0.5) }
            }
            .foregroundStyle(color)
            .padding(.horizontal, 9).padding(.vertical, 4)
            .background(color.opacity(hovering ? 0.22 : 0.12), in: Capsule())
            .overlay(Capsule().strokeBorder(color.opacity(0.35), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .onHover { hovering = $0 }
        .help(enabled ? "Abrir " + label : label + " (registro não encontrado)")
    }
}

struct FileChip: View {
    let name: String

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: "doc").font(.system(size: 10))
            Text(name).font(.system(size: 11.5, design: .monospaced)).lineLimit(1).truncationMode(.middle)
        }
        .foregroundStyle(Theme.body2)
        .padding(.horizontal, 7).padding(.vertical, 3)
        .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 6))
        .frame(maxWidth: 260, alignment: .leading)
    }
}

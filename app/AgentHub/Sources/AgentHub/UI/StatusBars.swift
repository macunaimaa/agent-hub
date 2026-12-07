import SwiftUI

/// Faixa de barras finas, uma por dia (porte do "Status Bars" do Obsidian UI).
/// Verde: tudo registrado. Âmbar: algo espera você. Vermelho: trabalho sem registro ou item expirado.
/// Ao passar o mouse, as outras barras vão a 35 %, a ativa cresce 1,08 e um balão aparece com mola.
struct StatusBars: View {
    let bars: [DayBar]
    var height: CGFloat = 32
    var showsLegend = false
    var onSelect: ((DayBar) -> Void)? = nil

    @State private var hovered: String?
    @State private var ping = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme

    private func color(_ bar: DayBar) -> Color {
        switch bar.status {
        case .none: return Color.primary.opacity(scheme == .dark ? 0.16 : 0.12)
        case .ok: return Theme.barGreen
        case .awaiting: return Theme.barAmber
        case .alert: return Theme.barRed
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            GeometryReader { geo in
                let gap: CGFloat = 3
                let count = CGFloat(max(bars.count, 1))
                let barWidth = max((geo.size.width - gap * (count - 1)) / count, 2)
                HStack(spacing: gap) {
                    ForEach(bars) { bar in
                        let isHot = hovered == bar.id
                        let isToday = bar.id == bars.last?.id
                        RoundedRectangle(cornerRadius: barWidth / 2.2, style: .continuous)
                            .fill(color(bar))
                            .opacity(hovered == nil || isHot ? 1 : 0.35)
                            .scaleEffect(isHot ? 1.08 : 1)
                            .overlay {
                                if isToday && bar.status != .none && !reduceMotion {
                                    RoundedRectangle(cornerRadius: barWidth / 2.2, style: .continuous)
                                        .stroke(color(bar), lineWidth: 1.5)
                                        .scaleEffect(ping ? 1.9 : 1)
                                        .opacity(ping ? 0 : 0.7)
                                        .allowsHitTesting(false)
                                }
                            }
                            .frame(width: barWidth, height: height)
                            .overlay(alignment: tooltipAlignment(for: bar)) {
                                if isHot {
                                    tooltip(bar)
                                        .fixedSize()
                                        .offset(y: -(height + 10))
                                        .transition(.scale(scale: 0.88, anchor: .bottom).combined(with: .opacity))
                                        .allowsHitTesting(false)
                                }
                            }
                            .zIndex(isHot ? 1 : 0)
                            .contentShape(Rectangle())
                            .onHover { inside in
                                withAnimation(Motion.pick(Motion.snappy, reduce: reduceMotion)) {
                                    hovered = inside ? bar.id : (hovered == bar.id ? nil : hovered)
                                }
                            }
                            .onTapGesture { onSelect?(bar) }
                            .accessibilityElement(children: .ignore)
                            .accessibilityLabel(dayHeader(bar.id, today: bars.last?.id ?? bar.id) + ": " + bar.summary.joined(separator: ", "))
                    }
                }
            }
            .frame(height: height)
            if showsLegend {
                HStack(spacing: 14) {
                    legend(Theme.barGreen, "Registrado")
                    legend(Theme.barAmber, "Espera por você")
                    legend(Theme.barRed, "Sem registro ou expirado")
                    Spacer()
                    Text("últimos \(bars.count) dias").font(.system(size: 11.5)).foregroundStyle(.secondary)
                }
            }
        }
        .zIndex(2)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeOut(duration: 1.7).repeatForever(autoreverses: false)) { ping = true }
        }
    }

    /// Centrado na barra; nas pontas, encostado nela para não sair da faixa.
    private func tooltipAlignment(for bar: DayBar) -> Alignment {
        guard let index = bars.firstIndex(where: { $0.id == bar.id }) else { return .bottom }
        if index < 4 { return .bottomLeading }
        if index > bars.count - 5 { return .bottomTrailing }
        return .bottom
    }

    private func tooltip(_ bar: DayBar) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(dayHeader(bar.id, today: bars.last?.id ?? bar.id))
                .font(.system(size: 12, weight: .bold))
            ForEach(bar.summary, id: \.self) { line in
                Text(line).font(.system(size: 11.5)).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(Color(nsColor: .windowBackgroundColor).opacity(0.94), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).strokeBorder(Color.primary.opacity(0.12), lineWidth: 1))
        .shadow(color: .black.opacity(0.18), radius: 8, y: 3)
    }

    private func legend(_ color: Color, _ text: String) -> some View {
        HStack(spacing: 5) {
            RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 8, height: 12)
            Text(text).font(.system(size: 11.5)).foregroundStyle(.secondary)
        }
    }
}

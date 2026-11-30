import SwiftUI

func highlighted(_ value: String, terms: [String], accent: Color = Theme.accent) -> AttributedString {
    var text = markdown(value)
    for term in terms where !term.isEmpty {
        if let range = text.range(of: term, options: [.caseInsensitive, .diacriticInsensitive]) {
            text[range].backgroundColor = accent.opacity(0.22)
        }
    }
    return text
}

struct HubSearchResults: View {
    @EnvironmentObject var store: HubStore
    @Environment(\.projectAccent) private var accent
    let results: [HubSearchIndex.Result]
    let query: String
    let selected: HubLocation?
    @Binding var position: HubLocation?
    var open: (HubSearchIndex.Result) -> Void
    var focus: (HubSearchIndex.Result) -> Void

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                ReadingColumn {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ViewTitle(title: query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                  ? "Registros recentes" : plural(results.count, "resultado", "resultados"))
                        if results.isEmpty {
                            EmptyHint(symbol: "magnifyingglass", title: "Nenhum resultado",
                                      message: "Tente um ID, palavras do registro ou outro alcance.")
                        }
                        ForEach(results) { result in
                            Button {
                                open(result)
                            } label: {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(highlighted(result.title, terms: HubSearchIndex.highlightTerms(query), accent: accent))
                                        .font(.callout.weight(.semibold))
                                        .lineLimit(2)
                                    Text(highlighted(metadata(result), terms: HubSearchIndex.highlightTerms(query), accent: accent))
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                    if !result.snippet.isEmpty && result.snippet != result.title {
                                        Text(highlighted(result.snippet, terms: HubSearchIndex.highlightTerms(query), accent: accent))
                                            .font(.callout)
                                            .lineLimit(2)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(11)
                                .background(result.location == selected ? accent.opacity(0.13) : .clear,
                                            in: RoundedRectangle(cornerRadius: 8))
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(result.location == selected ? .isSelected : [])
                            .contextMenu { Button("Focar neste registro") { focus(result) } }
                            .id(result.location)
                            Divider()
                        }
                    }
                    .scrollTargetLayout()
                    .padding(.bottom, 30)
                }
            }
            .scrollPosition(id: $position, anchor: .top)
            .onChange(of: selected) { _, id in
                if let id { proxy.scrollTo(id) }
            }
        }
    }

    private func metadata(_ result: HubSearchIndex.Result) -> String {
        let id = result.location.threadID ?? result.location.itemID ?? ""
        let shortID = id.hasPrefix("S:") || id.hasPrefix("V:") ? "" : id
        let time = result.date.count >= 16 ? String(result.date.dropFirst(11).prefix(5)) : ""
        return [store.displayName(result.location.project), result.kind, shortID, result.status,
                formatDay(String(result.date.prefix(10))), time].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

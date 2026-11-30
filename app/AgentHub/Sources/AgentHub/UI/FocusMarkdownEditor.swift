import AppKit
import SwiftUI

struct FocusMarkdownEditor: View {
    @Binding var text: String
    @Environment(\.projectAccent) private var accent
    @StateObject private var document = MarkdownSource()
    @State private var mode: Mode = .source

    private enum Mode: String, CaseIterable, Identifiable {
        case source = "Editar"
        case split = "Lado a lado"
        case preview = "Prévia"

        var id: Self { self }
    }

    var body: some View {
        VStack(spacing: 0) {
            ViewThatFits(in: .horizontal) {
                HStack {
                    if mode != .preview { tools.fixedSize() }
                    Spacer(minLength: 8)
                    modePicker
                }
                VStack(alignment: .leading, spacing: 5) {
                    if mode != .preview { tools }
                    modePicker
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8)

            Divider()

            HSplitView {
                if mode != .preview {
                    MarkdownSourceView(text: $text, document: document)
                        .frame(minWidth: 175, maxWidth: .infinity, maxHeight: .infinity)
                }
                if mode != .source {
                    MarkdownPreview(source: text)
                        .frame(minWidth: 175, maxWidth: .infinity, maxHeight: .infinity)
                }
            }
        }
        .controlSize(.small)
        .tint(accent)
        .background(Color(nsColor: .textBackgroundColor))
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .overlay {
            RoundedRectangle(cornerRadius: 8)
                .strokeBorder(.quaternary)
                .allowsHitTesting(false)
        }
    }

    private var modePicker: some View {
        Picker("Exibição do Markdown", selection: $mode) {
            ForEach(Mode.allCases) { Text($0.rawValue).tag($0) }
        }
        .labelsHidden()
        .pickerStyle(.segmented)
        .fixedSize()
    }

    private var tools: some View {
        HStack(spacing: 8) {
            Menu {
                ForEach(1...6, id: \.self) { level in
                    Button("Título \(level)") { document.format(.heading(level)) }
                }
            } label: {
                Image(systemName: "textformat.size")
            }
            .accessibilityLabel("Títulos")
            .help("Títulos")

            button("Negrito", "bold", .bold, help: "Negrito (⌘B)")
            button("Itálico", "italic", .italic, help: "Itálico (⌘I)")
            button("Link", "link", .link, help: "Link (⌘K)")

            Menu {
                Button("Lista com marcadores") { document.format(.bullet) }
                Button("Lista numerada") { document.format(.numbered) }
                Button("Lista de tarefas") { document.format(.task) }
                Divider()
                Button("Citação") { document.format(.quote) }
                Button("Código em linha") { document.format(.inlineCode) }
                Button("Bloco de código") { document.format(.codeBlock) }
                Button("Linha divisória") { document.format(.rule) }
            } label: {
                Image(systemName: "list.bullet")
            }
            .accessibilityLabel("Listas e blocos")
            .help("Listas e blocos")

            Button {
                document.undo()
            } label: {
                Image(systemName: "arrow.uturn.backward")
            }
            .disabled(!document.canUndo)
            .accessibilityLabel("Desfazer")
            .help("Desfazer (⌘Z)")

            Button {
                document.redo()
            } label: {
                Image(systemName: "arrow.uturn.forward")
            }
            .disabled(!document.canRedo)
            .accessibilityLabel("Refazer")
            .help("Refazer (⇧⌘Z)")
        }
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .buttonStyle(.borderless)
    }

    private func button(_ title: String, _ icon: String, _ format: MarkdownFormat, help: String) -> some View {
        Button {
            document.format(format)
        } label: {
            Image(systemName: icon)
        }
        .accessibilityLabel(title)
        .help(help)
    }
}

private enum MarkdownFormat {
    case bold, italic, link, bullet, numbered, task, quote, inlineCode, codeBlock, rule
    case heading(Int)
}

private struct MarkdownSourceView: NSViewRepresentable {
    @Binding var text: String
    let document: MarkdownSource

    func makeNSView(context: Context) -> NSScrollView {
        document.scrollView
    }

    func updateNSView(_ view: NSScrollView, context: Context) {
        document.update(source: text, onChange: { text = $0 })
    }
}

private final class MarkdownTextView: NSTextView {
    var format: ((MarkdownFormat) -> Void)?

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        guard window?.firstResponder === self,
              event.modifierFlags.intersection(.deviceIndependentFlagsMask).subtracting(.capsLock) == .command
        else { return super.performKeyEquivalent(with: event) }

        switch event.charactersIgnoringModifiers?.lowercased() {
        case "b": format?(.bold)
        case "i": format?(.italic)
        case "k": format?(.link)
        default: return super.performKeyEquivalent(with: event)
        }
        return true
    }
}

private final class MarkdownSource: NSObject, ObservableObject, NSTextViewDelegate {
    @Published private(set) var canUndo = false
    @Published private(set) var canRedo = false

    private let history = UndoManager()
    private let storage = NSTextStorage()
    private var onChange: ((String) -> Void)?

    private lazy var editor: MarkdownTextView = {
        let layout = NSLayoutManager()
        let container = NSTextContainer(size: NSSize(width: 0, height: CGFloat.greatestFiniteMagnitude))
        storage.addLayoutManager(layout)
        layout.addTextContainer(container)
        container.widthTracksTextView = true
        let editor = MarkdownTextView(frame: .zero, textContainer: container)
        editor.isVerticallyResizable = true
        editor.isHorizontallyResizable = false
        editor.autoresizingMask = [.width]
        editor.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        editor.delegate = self
        editor.format = { [weak self] in self?.format($0) }
        editor.isRichText = false
        editor.importsGraphics = false
        editor.allowsUndo = true
        editor.isAutomaticQuoteSubstitutionEnabled = false
        editor.isAutomaticDashSubstitutionEnabled = false
        editor.isAutomaticTextReplacementEnabled = false
        editor.isAutomaticLinkDetectionEnabled = false
        editor.isAutomaticSpellingCorrectionEnabled = false
        editor.font = .monospacedSystemFont(ofSize: 14, weight: .regular)
        editor.textColor = .textColor
        editor.insertionPointColor = .textColor
        editor.textContainerInset = NSSize(width: 14, height: 12)
        editor.setAccessibilityLabel("Texto Markdown")
        editor.drawsBackground = false
        return editor
    }()

    lazy var scrollView: NSScrollView = {
        let scroll = NSScrollView()
        scroll.borderType = .noBorder
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.documentView = editor
        return scroll
    }()

    func update(source: String, onChange: @escaping (String) -> Void) {
        self.onChange = onChange
        guard editor.string != source else { return }
        let selection = editor.selectedRange()
        editor.breakUndoCoalescing()
        editor.string = source
        let length = (source as NSString).length
        var location = min(selection.location, length)
        if location < length {
            location = (source as NSString).rangeOfComposedCharacterSequence(at: location).location
        }
        let clamped = NSRange(location: location, length: min(selection.length, length - location))
        let safeRange = clamped.length == 0 ? clamped : (source as NSString).rangeOfComposedCharacterSequences(for: clamped)
        editor.setSelectedRange(safeRange)
        history.removeAllActions()
        refreshHistory()
    }

    func undoManager(for view: NSTextView) -> UndoManager? { history }

    func textDidChange(_ notification: Notification) {
        onChange?(editor.string)
        refreshHistory()
    }

    func undo() {
        editor.window?.makeFirstResponder(editor)
        editor.breakUndoCoalescing()
        history.undo()
        refreshHistory()
    }

    func redo() {
        editor.window?.makeFirstResponder(editor)
        history.redo()
        refreshHistory()
    }

    private func refreshHistory() {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            if self.canUndo != self.history.canUndo { self.canUndo = self.history.canUndo }
            if self.canRedo != self.history.canRedo { self.canRedo = self.history.canRedo }
        }
    }

    func format(_ format: MarkdownFormat) {
        let source = editor.string as NSString
        let selection = editor.selectedRange()
        guard selection.location <= source.length,
              selection.length <= source.length - selection.location
        else { return }
        let selected = source.substring(with: selection)
        switch format {
        case .bold:
            wrap("**", "**", in: source, selection: selection)
        case .italic:
            wrap("*", "*", in: source, selection: selection, isItalic: true)
        case .inlineCode:
            let longest = selected.split(whereSeparator: { $0 != "`" }).map(\.count).max() ?? 0
            let fence = String(repeating: "`", count: longest + 1)
            let padding = selected.hasPrefix("`") || selected.hasSuffix("`") ? " " : ""
            wrap(fence + padding, padding + fence, in: source, selection: selection)
        case .link:
            let label = selected.isEmpty ? "texto do link" : selected
            let url = "https://"
            replace(selection, with: "[\(label)](\(url))", selecting: NSRange(
                location: selection.location + (label as NSString).length + 3,
                length: url.count
            ))
        case .heading(let level):
            let prefix = String(repeating: "#", count: level) + " "
            prefixLines(in: source, selection: selection, removing: #"^#{1,6}[ \t]+"#) { _ in prefix }
        case .bullet:
            prefixLines(in: source, selection: selection, removing: Self.listPrefix) { _ in "- " }
        case .numbered:
            prefixLines(in: source, selection: selection, removing: Self.listPrefix) { "\($0 + 1). " }
        case .task:
            prefixLines(in: source, selection: selection, removing: Self.listPrefix) { _ in "- [ ] " }
        case .quote:
            prefixLines(in: source, selection: selection, removing: #"^>[ \t]?"#) { _ in "> " }
        case .codeBlock:
            let lineRange = selectedLines(in: source, selection: selection)
            let content = source.substring(with: lineRange)
            let longest = content.split(whereSeparator: { $0 != "`" }).map(\.count).max() ?? 0
            let fence = String(repeating: "`", count: max(3, longest + 1))
            replace(lineRange, with: "\(fence)\n\(content)\n\(fence)", selecting: NSRange(
                location: selection.location + fence.count + 1,
                length: selection.length
            ))
        case .rule:
            let lineRange = selectedLines(in: source, selection: selection)
            let addition = lineRange.length == 0 ? "---\n" : "\n\n---\n"
            let end = NSMaxRange(lineRange)
            replace(NSRange(location: end, length: 0), with: addition,
                    selecting: NSRange(location: end + addition.count, length: 0))
        }
    }

    private static let listPrefix = #"^(?:[-+*]|[0-9]+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?"#

    private func wrap(
        _ left: String,
        _ right: String,
        in source: NSString,
        selection: NSRange,
        isItalic: Bool = false
    ) {
        let leftLength = (left as NSString).length
        let rightLength = (right as NSString).length
        let end = NSMaxRange(selection)
        let body = source.substring(with: selection)
        if selection.location >= leftLength, end + rightLength <= source.length {
            let before = NSRange(location: selection.location - leftLength, length: leftLength)
            let after = NSRange(location: end, length: rightLength)
            if source.substring(with: before) == left, source.substring(with: after) == right,
               !isItalic || hasItalicDelimiters(in: source, around: selection) {
                replace(NSUnionRange(before, after), with: body,
                        selecting: NSRange(location: before.location, length: selection.length))
                return
            }
        }
        replace(selection, with: left + body + right,
                selecting: NSRange(location: selection.location + leftLength, length: selection.length))
    }

    private func hasItalicDelimiters(in source: NSString, around range: NSRange) -> Bool {
        let asterisk: unichar = 42
        var start = range.location
        while start > 0, source.character(at: start - 1) == asterisk { start -= 1 }
        let end = NSMaxRange(range)
        var closing = end
        while closing < source.length, source.character(at: closing) == asterisk { closing += 1 }
        return (range.location - start).isMultiple(of: 2) == false && (closing - end).isMultiple(of: 2) == false
    }

    private func selectedLines(in source: NSString, selection: NSRange) -> NSRange {
        let covered = NSRange(location: selection.location, length: max(0, selection.length - 1))
        var range = source.lineRange(for: covered)
        while range.length > 0,
              let last = UnicodeScalar(source.character(at: NSMaxRange(range) - 1)),
              CharacterSet.newlines.contains(last) {
            range.length -= 1
        }
        return range
    }

    private func prefixLines(
        in source: NSString,
        selection: NSRange,
        removing pattern: String,
        prefix: (Int) -> String
    ) {
        let range = selectedLines(in: source, selection: selection)
        let lines = source.substring(with: range).components(separatedBy: "\n")
        let decorated = lines.enumerated().map { index, line in
            let indentation = String(line.prefix { $0 == " " || $0 == "\t" })
            let body = String(line.dropFirst(indentation.count))
            let remainder = body.replacingOccurrences(of: pattern, with: "", options: .regularExpression)
            return (indentation, body, remainder, prefix(index))
        }
        let remove = decorated.allSatisfy { $0.1.hasPrefix($0.3) }
        let result = decorated.map { $0.0 + (remove ? "" : $0.3) + $0.2 }.joined(separator: "\n")
        let resultLength = (result as NSString).length
        let location = selection.length == 0 ? range.location + resultLength : range.location
        replace(range, with: result, selecting: NSRange(
            location: location,
            length: selection.length == 0 ? 0 : resultLength
        ))
    }

    private func replace(_ range: NSRange, with replacement: String, selecting selection: NSRange) {
        editor.window?.makeFirstResponder(editor)
        editor.breakUndoCoalescing()
        editor.insertText(replacement, replacementRange: range)
        editor.setSelectedRange(selection)
        editor.scrollRangeToVisible(selection)
        editor.breakUndoCoalescing()
    }
}

private struct MarkdownPreview: View {
    var source: String
    @Environment(\.projectAccent) private var accent

    var body: some View {
        ScrollView {
            if source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Text("A prévia aparece aqui enquanto você escreve.")
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(18)
            } else {
                LazyVStack(alignment: .leading, spacing: 10) {
                    ForEach(MarkdownPreviewBlock.parse(source)) { block in
                        blockView(block)
                    }
                }
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(18)
            }
        }
        .accessibilityLabel("Prévia do Markdown")
        .font(.system(size: 14))
        .tint(accent)
    }

    @ViewBuilder
    private func blockView(_ block: MarkdownPreviewBlock) -> some View {
        if let table = block.table {
            ScrollView(.horizontal) {
                Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 8) {
                    ForEach(table.indices, id: \.self) { row in
                        GridRow {
                            ForEach(table[row].indices, id: \.self) { column in
                                Text(table[row][column])
                                    .fontWeight(row == 0 ? .semibold : .regular)
                            }
                        }
                    }
                }
                .padding(10)
                .background(.quaternary.opacity(0.45), in: RoundedRectangle(cornerRadius: 6))
            }
        } else if block.isRule {
            Divider()
        } else if block.isCode {
            ScrollView(.horizontal) {
                Text(block.text)
                    .font(.system(size: 12, design: .monospaced))
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(.quaternary.opacity(0.45), in: RoundedRectangle(cornerRadius: 6))
        } else if let level = block.heading {
            Text(block.text)
                .font(.system(size: level == 1 ? 26 : level == 2 ? 21 : 17, weight: .semibold))
                .accessibilityAddTraits(.isHeader)
        } else {
            HStack(alignment: .top, spacing: 8) {
                if block.quoteDepth > 0 {
                    ForEach(0..<block.quoteDepth, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: 1.5)
                            .fill(accent.opacity(0.5))
                            .frame(width: 3)
                    }
                }
                if let marker = block.marker {
                    Text(marker)
                        .foregroundStyle(.secondary)
                        .monospacedDigit()
                }
                Text(block.text)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .fixedSize(horizontal: false, vertical: true)
            .padding(.leading, CGFloat(max(0, block.listDepth - 1)) * 16)
        }
    }
}

private struct MarkdownPreviewBlock: Identifiable {
    let id: Int
    var text = AttributedString()
    var heading: Int?
    var marker: String?
    var listDepth = 0
    var quoteDepth = 0
    var isRule = false
    var isCode = false
    var table: [[AttributedString]]?

    static func parse(_ source: String) -> [Self] {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .full)
        guard let parsed = try? AttributedString(markdown: source, options: options) else {
            return [Self(id: 0, text: AttributedString(source))]
        }
        var blocks: [Self] = []
        var tableRowID: Int?
        var tableCellID: Int?
        var displayedListItems = Set<Int>()
        for run in parsed.runs {
            let content = AttributedString(parsed[run.range])
            guard let intent = run.presentationIntent, let component = intent.components.first else {
                if blocks.last?.id == -1 {
                    blocks[blocks.count - 1].text.append(content)
                } else {
                    blocks.append(Self(id: -1, text: content))
                }
                continue
            }

            if let table = intent.components.first(where: {
                if case .table = $0.kind { return true }
                return false
            }), let row = intent.components.first(where: {
                switch $0.kind {
                case .tableHeaderRow, .tableRow: return true
                default: return false
                }
            }) {
                if blocks.last?.id != table.identity {
                    blocks.append(Self(id: table.identity, table: []))
                    tableRowID = nil
                    tableCellID = nil
                }
                let index = blocks.count - 1
                if tableRowID != row.identity {
                    blocks[index].table?.append([])
                    tableRowID = row.identity
                    tableCellID = nil
                }
                guard case .tableCell(let column) = component.kind,
                      let rowIndex = blocks[index].table?.indices.last
                else { continue }
                if tableCellID != component.identity {
                    while (blocks[index].table?[rowIndex].count ?? 0) <= column {
                        blocks[index].table?[rowIndex].append(AttributedString())
                    }
                    tableCellID = component.identity
                }
                blocks[index].table?[rowIndex][column].append(content)
                continue
            }

            if blocks.last?.id == component.identity {
                blocks[blocks.count - 1].text.append(content)
                continue
            }

            var block = Self(id: component.identity, text: content)
            switch component.kind {
            case .header(let level): block.heading = level
            case .codeBlock: block.isCode = true
            case .thematicBreak: block.isRule = true
            default: break
            }

            var listItem: (id: Int, ordinal: Int)?
            for parent in intent.components.dropFirst() {
                switch parent.kind {
                case .blockQuote:
                    block.quoteDepth += 1
                case .listItem(let ordinal):
                    block.listDepth += 1
                    if listItem == nil { listItem = (parent.identity, ordinal) }
                case .orderedList, .unorderedList:
                    if let item = listItem, displayedListItems.insert(item.id).inserted {
                        if case .orderedList = parent.kind {
                            block.marker = "\(item.ordinal)."
                        } else {
                            block.marker = "•"
                        }
                    }
                default:
                    break
                }
            }
            blocks.append(block)
        }

        for index in blocks.indices where blocks[index].marker == "•" {
            let value = String(blocks[index].text.characters)
            if value.hasPrefix("[ ] ") || value.hasPrefix("[x] ") || value.hasPrefix("[X] ") {
                let unchecked = value.hasPrefix("[ ] ")
                blocks[index].marker = unchecked ? "☐" : "☑"
                let content = blocks[index].text
                let start = content.characters.index(content.startIndex, offsetBy: 4)
                blocks[index].text = AttributedString(content[start...])
            }
        }
        return blocks
    }
}

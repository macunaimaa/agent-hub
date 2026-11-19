import AppKit
import SwiftUI

/// Inspetor à direita: detalhe do item selecionado (ou notas do projeto) e comentários, com compositor fixo.
struct InspectorView: View {
    @EnvironmentObject var store: HubStore
    var onClose: () -> Void

    var body: some View {
        if let project = store.selectedProject {
            let item = store.selectedItem
            let threadCount = (item.map { project.threads(for: $0) } ?? project.projectThreads).count
            VStack(spacing: 0) {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 18) {
                            if let item {
                                ItemHeader(project: project, item: item)
                                if item.kind != .viz {
                                    ItemFields(item: item)
                                }
                            } else {
                                VStack(alignment: .leading, spacing: 4) {
                                    ProjectTag(name: project.nome)
                                    Text("Notas do projeto").font(.system(size: 20, weight: .bold))
                                }
                            }
                            Divider()
                            ThreadList(item: item)
                            Color.clear.frame(height: 1).id("fim")
                        }
                        .padding(20)
                    }
                    .onChange(of: store.focusedThreadID) { _, id in
                        guard let id else { return }
                        withAnimation { proxy.scrollTo(id, anchor: .center) }
                    }
                    .onChange(of: threadCount) { _, _ in
                        withAnimation { proxy.scrollTo("fim", anchor: .bottom) }
                    }
                }
                Composer(target: item.map(AnnotationTarget.forItem) ?? .projeto,
                         project: project.nome,
                         placeholder: item == nil ? "Escreva uma nota do projeto" : "Escreva um comentário")
            }
            .id(project.nome + "|" + (item?.id ?? ""))
        } else {
            EmptyHint(symbol: "sidebar.right", title: "Nada selecionado",
                      message: "Escolha um item na lista para ver os detalhes e comentar.")
        }
    }
}

private struct ItemHeader: View {
    let project: HubProject
    let item: HubItem

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                KindMarker(kind: item.kind, size: 20)
                Text(item.kind?.singular ?? item.tipo)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(item.kind?.color ?? .secondary)
                if !(item.id.hasPrefix("S:") || item.id.hasPrefix("V:")) {
                    Text(item.id).font(.caption.weight(.medium)).foregroundStyle(.secondary)
                }
                Spacer()
                ProjectTag(name: project.nome)
            }
            Text(item.titulo.isEmpty ? item.arquivo : item.titulo)
                .font(.system(size: 19, weight: .bold))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 6) {
                MetaChip(symbol: "calendar", text: formatDay(item.data))
                if item.feito == true {
                    MetaChip(symbol: "checkmark", text: "feito")
                } else if !item.status.isEmpty {
                    MetaChip(symbol: "flag", text: item.status)
                }
                Button {
                    let url = item.caminho.map { URL(fileURLWithPath: $0) }
                        ?? URL(fileURLWithPath: project.caminho).appendingPathComponent(item.arquivo)
                    NSWorkspace.shared.open(url)
                } label: {
                    MetaChip(symbol: item.kind == .viz ? "safari" : "doc.text", text: item.arquivo)
                }
                .buttonStyle(.plain)
                .help(item.kind == .viz ? "Abrir no navegador" : "Abrir o arquivo no editor padrão")
            }
        }
    }
}

private struct MetaChip: View {
    let symbol: String
    let text: String

    var body: some View {
        Label(text, systemImage: symbol)
            .font(.caption)
            .lineLimit(1)
            .truncationMode(.middle)
            .foregroundStyle(.secondary)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(Color.primary.opacity(0.05), in: Capsule())
    }
}

private struct ItemFields: View {
    let item: HubItem

    /// Campos mais úteis primeiro; o resto em ordem alfabética. Status já aparece no cabeçalho.
    private static let preferredOrder = [
        "contexto", "decisão", "alternativas", "revisitar se", "substitui",
        "valor", "fonte", "suposição adotada", "impacto se errado", "dono", "bloqueia", "resolvida",
        "pedido", "agente", "tarefa", "conversa", "sessão",
    ]

    private var fields: [(key: String, value: String)] {
        item.campos.filter { !$0.value.isEmpty && $0.key != "status" }
            .sorted { a, b in
                let ia = Self.preferredOrder.firstIndex(of: a.key) ?? Int.max
                let ib = Self.preferredOrder.firstIndex(of: b.key) ?? Int.max
                return ia == ib ? a.key < b.key : ia < ib
            }
            .map { (key: $0.key, value: $0.value) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let resposta = item.resposta, !resposta.isEmpty {
                field("Sua resposta", resposta)
            }
            ForEach(fields, id: \.key) { f in
                field(fieldLabel(f.key), f.value)
            }
            if item.kind == .sessao {
                turns
            } else if fields.isEmpty, !item.texto.isEmpty {
                Text(markdown(item.texto)).font(.callout).textSelection(.enabled)
            }
        }
    }

    private func field(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.secondary)
            Text(markdown(value))
                .font(.system(size: 13))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Turnos da conversa como linha do tempo.
    @ViewBuilder
    private var turns: some View {
        let list = item.turnos ?? []
        if list.isEmpty {
            Text(markdown(item.texto)).font(.callout).textSelection(.enabled)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(list.enumerated()), id: \.offset) { index, turn in
                    HStack(alignment: .top, spacing: 10) {
                        VStack(spacing: 0) {
                            Circle().fill(ItemKind.sessao.color).frame(width: 7, height: 7).padding(.top, 5)
                            if index < list.count - 1 {
                                Rectangle().fill(Color.secondary.opacity(0.25)).frame(width: 1)
                            }
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            Text(turn.hora).font(.system(size: 12, weight: .semibold))
                            Text(markdown(turn.texto))
                                .font(.system(size: 12.5))
                                .foregroundStyle(.secondary)
                                .textSelection(.enabled)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(.bottom, 14)
                    }
                }
            }
        }
    }
}

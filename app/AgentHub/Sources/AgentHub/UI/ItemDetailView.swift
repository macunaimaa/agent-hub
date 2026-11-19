import AppKit
import SwiftUI

struct ItemDetailView: View {
    @EnvironmentObject var store: HubStore

    var body: some View {
        if let project = store.selectedProject {
            if let item = store.selectedItem {
                if item.kind == .viz {
                    VStack(spacing: 0) {
                        VizBar(project: project, item: item)
                        Divider()
                        VizPane(project: project, item: item)
                    }
                    .id(item.id)
                } else {
                    VSplitView {
                        ItemBody(project: project, item: item)
                            .frame(minHeight: 200)
                        ThreadsPanel(item: item)
                            .frame(minHeight: 220, idealHeight: 320)
                    }
                    .id(item.id)
                }
            } else {
                VStack(spacing: 0) {
                    HStack {
                        Text("Notas do projeto")
                            .font(.title3.weight(.semibold))
                        Spacer()
                    }
                    .padding(12)
                    Divider()
                    ThreadsPanel(item: nil)
                }
                .id(project.nome)
            }
        } else {
            ContentUnavailableView("Selecione um projeto", systemImage: "sidebar.left")
        }
    }
}

private struct VizBar: View {
    let project: HubProject
    let item: HubItem

    var body: some View {
        HStack {
            Image(systemName: ItemKind.viz.symbol)
                .foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 0) {
                Text(item.titulo.isEmpty ? item.arquivo : item.titulo)
                    .font(.headline)
                    .lineLimit(1)
                Text("\(formatDay(item.data)) · \(item.arquivo) · selecione um trecho para comentar")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer()
            Button("Abrir no navegador") {
                if let path = item.caminho {
                    NSWorkspace.shared.open(URL(fileURLWithPath: path))
                }
            }
            .disabled(item.caminho == nil)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }
}

private struct ItemBody: View {
    let project: HubProject
    let item: HubItem

    /// Campos mais úteis primeiro; o resto em ordem alfabética.
    private static let preferredOrder = [
        "status", "tarefa", "contexto", "decisão", "alternativas", "revisitar se", "substitui",
        "valor", "fonte", "suposição adotada", "impacto se errado", "dono", "bloqueia", "resolvida",
        "agente", "conversa", "pedido", "sessão",
    ]

    private var fields: [(key: String, value: String)] {
        // status já aparece na linha de metadados
        let pairs = item.campos.filter { !$0.value.isEmpty && $0.key != "status" }
        return pairs.sorted { a, b in
            let ia = Self.preferredOrder.firstIndex(of: a.key) ?? Int.max
            let ib = Self.preferredOrder.firstIndex(of: b.key) ?? Int.max
            return ia == ib ? a.key < b.key : ia < ib
        }.map { (key: $0.key, value: $0.value) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(item.titulo.isEmpty ? item.arquivo : item.titulo)
                    .font(.title2.weight(.semibold))
                    .textSelection(.enabled)

                metadata

                if let resposta = item.resposta, !resposta.isEmpty {
                    fieldRow("Sua resposta", resposta)
                }
                if let dono = item.dono, !dono.isEmpty, item.campos["dono"] == nil {
                    fieldRow("Dono", dono)
                }

                if !fields.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(fields, id: \.key) { field in
                            fieldRow(fieldLabel(field.key), field.value)
                        }
                    }
                }

                if item.kind == .sessao {
                    sessionTurns
                } else if fields.isEmpty, !item.texto.isEmpty {
                    Text(markdown(item.texto))
                        .textSelection(.enabled)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
        }
    }

    private var metadata: some View {
        HStack(spacing: 10) {
            if !(item.id.hasPrefix("S:") || item.id.hasPrefix("V:")) {
                Text(item.id).font(.system(.body, design: .monospaced))
            }
            Text(item.kind?.singular ?? item.tipo)
            Text(formatDay(item.data))
            if item.feito == true {
                Text("feito")
            } else if !item.status.isEmpty {
                Text(item.status)
            }
            Button {
                let url = URL(fileURLWithPath: project.caminho).appendingPathComponent(item.arquivo)
                NSWorkspace.shared.open(url)
            } label: {
                Label(item.arquivo, systemImage: "doc.text")
            }
            .buttonStyle(.link)
            .help("Abrir o arquivo no editor padrão")
        }
        .font(.callout)
        .foregroundStyle(.secondary)
    }

    private func fieldRow(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
            Text(markdown(value))
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder
    private var sessionTurns: some View {
        let turns = item.turnos ?? []
        if turns.isEmpty {
            Text(markdown(item.texto))
                .textSelection(.enabled)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(turns.enumerated()), id: \.offset) { _, turn in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(turn.hora).font(.headline)
                        Text(markdown(turn.texto))
                            .textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
    }
}

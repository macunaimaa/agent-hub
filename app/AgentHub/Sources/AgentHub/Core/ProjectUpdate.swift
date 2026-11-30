import CryptoKit
import Foundation

struct ProjectUpdate: Identifiable {
    let location: HubLocation
    let kind: ItemKind?
    let title: String
    let day: String
    let time: String?
    let fingerprint: String
    var observedAt: String?

    var id: HubLocation { location }

    static func records(in project: HubProject, entries: [ActivityEntry]) -> [Self] {
        var updates = entries.map { entry in
            let item = entry.item
            let contents: [String]
            if let turn = entry.turn {
                contents = [turn.hora, turn.texto, entry.task ?? ""]
            } else {
                contents = [item.texto, item.mtime ?? "", item.status, item.resposta ?? "", String(describing: item.feito)]
                    + item.campos.sorted { $0.key < $1.key }.flatMap { [$0.key, $0.value] }
            }
            return Self(location: HubLocation(entry), kind: item.kind,
                        title: entry.title, day: item.data, time: entry.time,
                        fingerprint: digest([entry.title, item.data] + contents))
        }
        for thread in project.anotacoes where thread.estado != "arquivada" {
            let title = thread.texto ?? "Comentário"
            updates.append(annotation(HubLocation(project: project, thread: thread), title: title,
                                      stamp: thread.t, contents: [thread.alvo?.exato ?? ""]))
            for reply in thread.respostas {
                updates.append(annotation(HubLocation(project: project, thread: thread, messageID: reply.id),
                                          title: reply.texto ?? "Resposta", stamp: reply.t, contents: [reply.autor]))
            }
        }
        if !project.agoraTexto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            updates.append(Self(location: HubLocation(project: project.nome, projectState: true), kind: nil,
                                title: project.agora["próximo passo"] ?? "Estado do projeto atualizado",
                                day: String((project.agora["atualizado"] ?? "").prefix(10)), time: nil,
                                fingerprint: digest([project.agoraTexto])))
        }
        return updates
    }

    static func newestFirst(_ a: Self, _ b: Self) -> Bool {
        let timeA = a.observedAt ?? a.day + "T" + (a.time ?? "")
        let timeB = b.observedAt ?? b.day + "T" + (b.time ?? "")
        if timeA != timeB { return timeA > timeB }
        if a.day != b.day { return a.day > b.day }
        if a.time != b.time { return (a.time ?? "") > (b.time ?? "") }
        if a.kind == nil && b.kind != nil { return false }
        if b.kind == nil && a.kind != nil { return true }
        return a.title.localizedStandardCompare(b.title) == .orderedAscending
    }

    private static func annotation(_ location: HubLocation, title: String, stamp: String, contents: [String]) -> Self {
        Self(location: location, kind: nil, title: title, day: String(stamp.prefix(10)),
             time: stamp.count >= 16 ? String(stamp.dropFirst(11).prefix(5)) : nil,
             fingerprint: digest([title, stamp] + contents))
    }

    private static func digest(_ contents: [String]) -> String {
        let data = (try? JSONEncoder().encode(contents)) ?? Data()
        return Data(SHA256.hash(data: data)).base64EncodedString()
    }
}

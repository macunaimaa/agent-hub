import Foundation

/// Wrapper do CLI do hub (`python3 <HUB>/hub.py <args>`). Toda saída é JSON em stdout;
/// erro = exit code diferente de zero e mensagem em stderr.
struct HubCLI {
    let hubDir: URL          // HUB_DIR ou ~/hub
    let python: URL          // /usr/bin/python3

    init() {
        let env = ProcessInfo.processInfo.environment
        if let raw = env["HUB_DIR"], !raw.isEmpty {
            hubDir = URL(fileURLWithPath: (raw as NSString).expandingTildeInPath, isDirectory: true)
        } else {
            hubDir = FileManager.default.homeDirectoryForCurrentUser
                .appendingPathComponent("hub", isDirectory: true)
        }
        python = URL(fileURLWithPath: "/usr/bin/python3")
    }

    var script: URL { hubDir.appendingPathComponent("hub.py") }

    var isInstalled: Bool { FileManager.default.fileExists(atPath: script.path) }

    /// Executa `python3 hub.py <args>` fora da main thread e devolve stdout.
    /// Texto livre do usuário deve vir por `stdin`, nunca como argumento.
    func run(_ args: [String], stdin: String? = nil) async throws -> Data {
        guard isInstalled else {
            throw HubCLIError.notInstalled(script.path)
        }
        let pythonURL = python
        let arguments = [script.path] + args
        let hubPath = hubDir.path
        return try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Data, Error>) in
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let data = try HubCLI.runProcess(
                        python: pythonURL,
                        arguments: arguments,
                        hubPath: hubPath,
                        stdin: stdin
                    )
                    continuation.resume(returning: data)
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }

    func snapshot() async throws -> HubSnapshot {
        let data = try await run(["snapshot"])
        return try JSONDecoder().decode(HubSnapshot.self, from: data)
    }

    func importHTML(project: String, source: URL) async throws {
        _ = try await run(["importar-html", project, source.path])
    }

    func annotate(project: String, kind: AnnotationKind, text: String, target: AnnotationTarget) async throws {
        var args = ["anotar", project, "--tipo", kind.rawValue]
        switch target.tipo {
        case "item":
            args += ["--alvo-item", target.id ?? ""]
        case "viz":
            // Campos de texto livre (trecho selecionado) vão no formato --campo=valor para que o
            // argparse não interprete um trecho que começa com "-" como opção.
            args += ["--alvo-viz", target.arquivo ?? ""]
            args.append("--exato=\(target.exato ?? "")")
            args.append("--prefixo=\(target.prefixo ?? "")")
            args.append("--sufixo=\(target.sufixo ?? "")")
        case "sessao":
            args += ["--alvo-sessao", target.arquivo ?? ""]
        default:
            break   // "projeto": sem alvo
        }
        args += ["--texto", "-"]
        _ = try await run(args, stdin: text)
    }

    func reply(project: String, threadID: String, text: String) async throws {
        _ = try await run(["responder", project, threadID, "--autor", "dono", "--texto", "-"], stdin: text)
    }

    func promote(project: String, threadID: String) async throws {
        _ = try await run(["promover", project, threadID])
    }

    func archive(project: String, threadID: String) async throws {
        _ = try await run(["arquivar", project, threadID])
    }

    /// `hub status <gid> <estado>`; devolve o rótulo exato que estava gravado antes (para desfazer).
    func setStatus(gid: String, state: String) async throws -> String {
        let data = try await run(["status", gid, state])
        let reply = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        return reply?["anterior"] as? String ?? ""
    }

    func setActive(_ project: String?) async throws {
        if let project {
            _ = try await run(["ativar", project])
        } else {
            _ = try await run(["ativar", "--nenhum"])
        }
    }

    // MARK: - Process

    private static func runProcess(python: URL, arguments: [String], hubPath: String, stdin: String?) throws -> Data {
        let process = Process()
        process.executableURL = python
        process.arguments = arguments
        var environment = ProcessInfo.processInfo.environment
        environment["HUB_DIR"] = hubPath
        process.environment = environment

        let outPipe = Pipe()
        let errPipe = Pipe()
        process.standardOutput = outPipe
        process.standardError = errPipe

        let stdinPipe: Pipe? = stdin == nil ? nil : Pipe()
        if let stdinPipe {
            process.standardInput = stdinPipe
        } else {
            process.standardInput = FileHandle.nullDevice
        }

        // Só começa a ler depois do launch: se run() falhar, nada fica pendurado no pipe.
        try process.run()

        let outBox = DataBox()
        let errBox = DataBox()
        let group = DispatchGroup()

        group.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            outBox.data = outPipe.fileHandleForReading.readDataToEndOfFile()
            group.leave()
        }

        group.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            errBox.data = errPipe.fileHandleForReading.readDataToEndOfFile()
            group.leave()
        }

        if let stdinPipe, let text = stdin {
            group.enter()
            DispatchQueue.global(qos: .userInitiated).async {
                let handle = stdinPipe.fileHandleForWriting
                try? handle.write(contentsOf: Data(text.utf8))
                try? handle.close()
                group.leave()
            }
        }

        process.waitUntilExit()
        group.wait()

        let code = process.terminationStatus
        guard code == 0 else {
            let message = String(decoding: errBox.data, as: UTF8.self)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            throw HubCLIError.failed(code: code, stderr: message)
        }
        return outBox.data
    }
}

/// Caixa mutável usada para devolver o resultado de leitura de pipe entre threads.
/// A escrita acontece antes de `group.leave()` e a leitura depois de `group.wait()`.
private final class DataBox: @unchecked Sendable {
    var data = Data()
}

enum HubCLIError: LocalizedError {
    case notInstalled(String)
    case failed(code: Int32, stderr: String)

    var errorDescription: String? {
        switch self {
        case .notInstalled(let path):
            return "O hub não foi encontrado em \(path). Rode: python3 hub/hub.py install"
        case .failed(let code, let stderr):
            return stderr.isEmpty ? "O comando do hub falhou (código \(code))." : stderr
        }
    }
}

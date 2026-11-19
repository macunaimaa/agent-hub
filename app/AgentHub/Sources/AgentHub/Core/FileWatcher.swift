import Foundation
import CoreServices

/// Observa uma pasta recursivamente com FSEvents e chama `onChange` na main queue,
/// no máximo uma vez por `latency`. Eventos só de `index.html` são ignorados
/// (o próprio hub regenera esse arquivo).
final class FileWatcher {
    private let path: String
    private let latency: TimeInterval
    private let onChange: () -> Void
    private var stream: FSEventStreamRef?
    private var lastFire: Date?
    private var pendingFire: DispatchWorkItem?

    init(path: String, latency: TimeInterval = 0.3, onChange: @escaping () -> Void) {
        self.path = path
        self.latency = latency
        self.onChange = onChange
    }

    deinit {
        stop()
    }

    func start() {
        guard stream == nil else { return }

        // Não retém self: stop() (chamado no deinit) libera o stream antes de self sumir.
        var context = FSEventStreamContext(
            version: 0,
            info: Unmanaged.passUnretained(self).toOpaque(),
            retain: nil,
            release: nil,
            copyDescription: nil
        )
        let pathsToWatch = [path] as CFArray
        let flags = UInt32(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagNoDefer)

        guard let newStream = FSEventStreamCreate(
            kCFAllocatorDefault,
            fileWatcherCallback,
            &context,
            pathsToWatch,
            FSEventStreamEventId(kFSEventStreamEventIdSinceNow),
            latency,
            flags
        ) else {
            return
        }

        FSEventStreamSetDispatchQueue(newStream, DispatchQueue.main)
        FSEventStreamStart(newStream)
        stream = newStream
    }

    func stop() {
        pendingFire?.cancel()
        pendingFire = nil
        guard let current = stream else { return }
        stream = nil
        FSEventStreamStop(current)
        FSEventStreamInvalidate(current)
        FSEventStreamRelease(current)
    }

    /// Debounce: dispara já se passou `latency` desde o último disparo; senão agenda
    /// um único disparo no fim da janela (assim a última mudança nunca se perde).
    fileprivate func handleEvent() {
        let now = Date()
        if let last = lastFire, now.timeIntervalSince(last) < latency {
            if pendingFire == nil {
                let delay = latency - now.timeIntervalSince(last)
                let work = DispatchWorkItem { [weak self] in
                    guard let self else { return }
                    self.pendingFire = nil
                    self.fire()
                }
                pendingFire = work
                DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
            }
            return
        }
        fire()
    }

    private func fire() {
        lastFire = Date()
        onChange()
    }
}

/// Callback C do FSEvents. Sem captura; recupera a instância pelo ponteiro `info`.
/// Com `kFSEventStreamCreateFlagFileEvents` (sem UseCFTypes) `eventPaths` é `char **`.
private let fileWatcherCallback: FSEventStreamCallback = { _, info, count, rawPaths, _, _ in
    guard let info else { return }
    let watcher = Unmanaged<FileWatcher>.fromOpaque(info).takeUnretainedValue()
    let cPaths = rawPaths.assumingMemoryBound(to: UnsafeMutablePointer<CChar>.self)

    var relevant = false
    for i in 0..<count {
        let path = String(cString: cPaths[i])
        if !path.hasSuffix("index.html") {
            relevant = true
            break
        }
    }
    if relevant {
        watcher.handleEvent()
    }
}

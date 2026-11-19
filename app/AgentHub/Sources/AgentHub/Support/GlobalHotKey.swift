import Carbon.HIToolbox
import Foundation

/// Atalho global via Carbon (RegisterEventHotKey). Não exige permissão de acessibilidade.
/// O callback C não captura contexto: as ações ficam numa tabela estática indexada pelo id da hot key.
final class GlobalHotKey {
    static let shared = GlobalHotKey()

    private static let signature: OSType = 0x41484B59   // 'AHKY'
    private static var handlers: [UInt32: () -> Void] = [:]
    private static var hotKeyRefs: [UInt32: EventHotKeyRef] = [:]
    private static var nextID: UInt32 = 1
    private static var eventHandlerRef: EventHandlerRef?

    private init() {}

    func register(keyCode: UInt32, modifiers: UInt32, handler: @escaping () -> Void) {
        GlobalHotKey.installEventHandlerIfNeeded()

        let id = GlobalHotKey.nextID
        GlobalHotKey.nextID += 1
        let hotKeyID = EventHotKeyID(signature: GlobalHotKey.signature, id: id)

        var ref: EventHotKeyRef?
        let status = RegisterEventHotKey(keyCode, modifiers, hotKeyID, GetApplicationEventTarget(), 0, &ref)
        guard status == noErr, let registered = ref else {
            NSLog("AgentHub: não foi possível registrar o atalho global (status %d)", status)
            return
        }
        GlobalHotKey.handlers[id] = handler
        GlobalHotKey.hotKeyRefs[id] = registered
    }

    private static func installEventHandlerIfNeeded() {
        guard eventHandlerRef == nil else { return }
        var eventType = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )
        var ref: EventHandlerRef?
        let status = InstallEventHandler(
            GetApplicationEventTarget(),
            { _, event, _ -> OSStatus in
                guard let event = event else { return OSStatus(eventNotHandledErr) }
                var hotKeyID = EventHotKeyID()
                let status = GetEventParameter(
                    event,
                    EventParamName(kEventParamDirectObject),
                    EventParamType(typeEventHotKeyID),
                    nil,
                    MemoryLayout<EventHotKeyID>.size,
                    nil,
                    &hotKeyID
                )
                guard status == noErr else { return status }
                GlobalHotKey.handlers[hotKeyID.id]?()
                return noErr
            },
            1,
            &eventType,
            nil,
            &ref
        )
        if status == noErr {
            eventHandlerRef = ref
        } else {
            NSLog("AgentHub: não foi possível instalar o handler de atalhos (status %d)", status)
        }
    }
}

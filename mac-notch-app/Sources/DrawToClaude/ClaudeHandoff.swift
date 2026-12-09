import AppKit
import ApplicationServices
import Carbon.HIToolbox

enum SendTarget: String {
    case app, web
}

/// The paste rule: a synthetic ⌘V only goes out while the app we opened is
/// the frontmost app. Anything else (still launching, the user switched away,
/// unknown) means no keystroke.
enum PasteGuard {
    static func mayPaste(expected: String?, frontmost: String?) -> Bool {
        guard let expected, !expected.isEmpty, let frontmost else { return false }
        return expected == frontmost
    }
}

/// Gets the drawing into Claude. There's no API for this, so it goes through
/// the clipboard: copy, bring Claude forward, paste. Auto-paste needs the
/// Accessibility permission; without it the user presses ⌘V.
@MainActor
final class ClaudeHandoff {
    static let claudeBundleID = "com.anthropic.claudefordesktop"
    static let claudeWebURL = URL(string: "https://claude.ai/new")!

    private(set) var pendingText: String?
    private let restorer = ClipboardRestorer()

    var autoPaste: Bool {
        get { UserDefaults.standard.object(forKey: "autoPaste") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "autoPaste") }
    }

    static var claudeAppURL: URL? {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier: claudeBundleID)
    }

    func send(image: EncodedImage, text: String, target: SendTarget) async -> String {
        var target = target
        if target == .app && Self.claudeAppURL == nil { target = .web }
        let willPaste = target == .app && autoPaste && AXIsProcessTrusted()

        let pb = NSPasteboard.general
        // Only a confirmed auto-paste puts the old clipboard back, so it's only
        // read then, and before we overwrite it.
        let previous = willPaste ? restorer.take(pb) : nil
        Clipboard.writeImage(image, transient: true, to: pb)
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)

        switch target {
        case .app:
            let config = NSWorkspace.OpenConfiguration()
            config.activates = true
            if let url = Self.claudeAppURL {
                _ = try? await NSWorkspace.shared.openApplication(at: url, configuration: config)
            }
            if await waitForFrontmost(Self.claudeBundleID) {
                try? await Task.sleep(for: .milliseconds(500))
            }
            if willPaste {
                return await pasteIntoClaude(words: words, previous: previous, pb: pb)
            }
        case .web:
            // Opened in the browser that handles claude.ai links. No auto-paste
            // here: D2C can't see which tab is in front or whether the page has
            // loaded, and a paste that lands in the address bar would hand the
            // words to the search engine's suggestions. The user pastes.
            if let browser = NSWorkspace.shared.urlForApplication(toOpen: Self.claudeWebURL) {
                let config = NSWorkspace.OpenConfiguration()
                config.activates = true
                _ = try? await NSWorkspace.shared.open([Self.claudeWebURL], withApplicationAt: browser, configuration: config)
            } else {
                NSWorkspace.shared.open(Self.claudeWebURL)
            }
        }
        return manual(words)
    }

    /// Pastes the image, then the words, each only after checking that Claude
    /// is still the frontmost app. Falls back to manual paste otherwise.
    private func pasteIntoClaude(words: String, previous: Clipboard.Snapshot?, pb: NSPasteboard) async -> String {
        guard claudeIsFrontmost() else { return manual(words) }
        Self.pressCommandV()
        if !words.isEmpty {
            try? await Task.sleep(for: .milliseconds(700))
            guard claudeIsFrontmost() else {
                pendingText = words
                return "Drawing pasted. Press ⌃⌥V, then ⌘V in Claude for your words."
            }
            Clipboard.writeText(words, transient: true, to: pb)
            guard claudeIsFrontmost() else {
                pendingText = nil
                return "Words copied. Click Claude's message box and press ⌘V."
            }
            Self.pressCommandV()
        }
        pendingText = nil
        // Put the old clipboard back; if it couldn't or shouldn't be kept, just take ours off.
        restorer.schedule(previous ?? [], to: pb, ifChangeCount: pb.changeCount, after: .seconds(2))
        return "Pasted into Claude. Check it, then press Return to send."
    }

    private func manual(_ words: String) -> String {
        pendingText = words.isEmpty ? nil : words
        return words.isEmpty
            ? "Drawing copied. Click Claude's message box and press ⌘V."
            : "Drawing copied. Press ⌘V in Claude, then ⌃⌥V and ⌘V again for your words."
    }

    private func claudeIsFrontmost() -> Bool {
        PasteGuard.mayPaste(expected: Self.claudeBundleID,
                            frontmost: NSWorkspace.shared.frontmostApplication?.bundleIdentifier)
    }

    /// ⌃⌥V: swap the waiting words onto the clipboard.
    func copyPendingText() -> String {
        guard let text = pendingText else { return "No words waiting to paste." }
        Clipboard.writeText(text, transient: true)
        pendingText = nil
        return "Words copied. Press ⌘V."
    }

    /// "Copy image" on the review sheet: an ordinary copy the user asked for.
    static func writeImage(_ image: EncodedImage) {
        Clipboard.writeImage(image, transient: false)
    }

    static func pressCommandV() {
        let source = CGEventSource(stateID: .combinedSessionState)
        let key = commandVKeyCode()
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down)
            event?.flags = .maskCommand
            event?.post(tap: .cghidEventTap)
        }
    }

    /// The key that types "v" with ⌘ held on the current layout (Dvorak,
    /// AZERTY, "Dvorak - QWERTY ⌘"…), falling back to the ASCII-capable
    /// layout for non-Latin ones, then to the ANSI V key.
    static func commandVKeyCode() -> CGKeyCode {
        if let src = TISCopyCurrentKeyboardLayoutInputSource()?.takeRetainedValue(),
           let code = keyCode(producing: "v", in: src) { return code }
        if let src = TISCopyCurrentASCIICapableKeyboardLayoutInputSource()?.takeRetainedValue(),
           let code = keyCode(producing: "v", in: src) { return code }
        return CGKeyCode(kVK_ANSI_V)
    }

    static func keyCode(producing target: String, in source: TISInputSource) -> CGKeyCode? {
        guard let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return nil }
        let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue()
        guard let bytes = CFDataGetBytePtr(data) else { return nil }
        let layout = UnsafeRawPointer(bytes).assumingMemoryBound(to: UCKeyboardLayout.self)
        let modifiers = UInt32((cmdKey >> 8) & 0xFF)
        var chars = [UniChar](repeating: 0, count: 4)
        for code in 0..<128 {
            var dead: UInt32 = 0
            var length = 0
            let status = UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDown), modifiers,
                                        UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysMask),
                                        &dead, chars.count, &length, &chars)
            if status == noErr, length == 1,
               String(utf16CodeUnits: chars, count: length).lowercased() == target {
                return CGKeyCode(code)
            }
        }
        return nil
    }

    static func requestAccessibility() {
        let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        _ = AXIsProcessTrustedWithOptions([key: true] as CFDictionary)
    }

    /// Waits up to `timeout` seconds for the app with this bundle ID to come to the front.
    private func waitForFrontmost(_ bundleID: String, timeout: Double = 4) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if NSWorkspace.shared.frontmostApplication?.bundleIdentifier == bundleID { return true }
            try? await Task.sleep(for: .milliseconds(80))
        }
        return false
    }
}

/// Clipboard writes for Send. They're marked transient and auto-generated
/// (nspasteboard.org) so clipboard managers skip them, and kept off other
/// devices (no Universal Clipboard). Explicit "Copy image" is a normal copy.
@MainActor
enum Clipboard {
    typealias Snapshot = [[(type: NSPasteboard.PasteboardType, data: Data)]]

    static let transientType = NSPasteboard.PasteboardType("org.nspasteboard.TransientType")
    static let autoGeneratedType = NSPasteboard.PasteboardType("org.nspasteboard.AutoGeneratedType")
    static let concealedType = NSPasteboard.PasteboardType("org.nspasteboard.ConcealedType")
    /// A clipboard carrying any of these is never put back: passwords
    /// (concealed), and writes that asked not to be kept, D2C's own included.
    static let neverRestore: Set<NSPasteboard.PasteboardType> = [concealedType, transientType, autoGeneratedType]
    /// Past this, don't hold the old clipboard in memory to put it back.
    nonisolated static let snapshotLimit = 32 * 1024 * 1024

    static func writeImage(_ image: EncodedImage, transient: Bool, to pb: NSPasteboard = .general) {
        prepare(pb, transient: transient)
        let item = NSPasteboardItem()
        item.setData(image.png, forType: .png)
        if let tiff = image.tiff { item.setData(tiff, forType: .tiff) }
        if transient { mark(item) }
        pb.writeObjects([item])
    }

    static func writeText(_ text: String, transient: Bool, to pb: NSPasteboard = .general) {
        prepare(pb, transient: transient)
        let item = NSPasteboardItem()
        item.setString(text, forType: .string)
        if transient { mark(item) }
        pb.writeObjects([item])
    }

    private static func prepare(_ pb: NSPasteboard, transient: Bool) {
        if transient { pb.prepareForNewContents(with: .currentHostOnly) } else { pb.clearContents() }
    }

    private static func mark(_ item: NSPasteboardItem) {
        item.setData(Data(), forType: transientType)
        item.setData(Data(), forType: autoGeneratedType)
    }

    /// Reading the clipboard is something newer macOS versions may ask the
    /// user about. Only read it where that can't happen: before macOS 15.4,
    /// or when the user set D2C to "always allow". Otherwise there's nothing
    /// to put back, and a confirmed auto-paste empties the clipboard instead.
    static func mayRead(_ pb: NSPasteboard) -> Bool {
        if #available(macOS 15.4, *) { return pb.accessBehavior == .alwaysAllow }
        return true
    }

    /// Every type of every item, or nil if it can't be read or is too big to
    /// hold. Empty (nothing to put back) if it holds a password or a
    /// transient write. Types are checked before any data is loaded, and
    /// loading stops as soon as the running total passes `limit`.
    static func snapshot(_ pb: NSPasteboard, limit: Int = snapshotLimit) -> Snapshot? {
        guard mayRead(pb) else { return nil }
        let items = pb.pasteboardItems ?? []
        if items.contains(where: { !neverRestore.isDisjoint(with: $0.types) }) { return [] }
        var total = 0
        var out: Snapshot = []
        for item in items {
            var entry: [(type: NSPasteboard.PasteboardType, data: Data)] = []
            for type in item.types {
                guard let data = item.data(forType: type) else { continue }
                total += data.count
                if total > limit { return nil }
                entry.append((type, data))
            }
            if !entry.isEmpty { out.append(entry) }
        }
        return out
    }

    /// Puts the old clipboard back now, but only if nothing else has written
    /// to it since (`changeCount` still ours). An empty snapshot leaves the
    /// clipboard empty.
    @discardableResult
    static func restoreNow(_ snapshot: Snapshot, to pb: NSPasteboard, ifChangeCount ours: Int) -> Bool {
        guard pb.changeCount == ours else { return false }
        pb.prepareForNewContents(with: .currentHostOnly)
        let items = snapshot.map { entry -> NSPasteboardItem in
            let item = NSPasteboardItem()
            for (type, data) in entry { item.setData(data, forType: type) }
            return item
        }
        if !items.isEmpty { pb.writeObjects(items) }
        return true
    }
}

/// Puts the clipboard back after a confirmed auto-paste, once nothing else
/// has written to it. One restore waits at a time. A second Send inside the
/// wait takes over the waiting snapshot (the user's real clipboard) rather
/// than snapshotting D2C's own words, as long as the clipboard still holds
/// what D2C left there.
@MainActor
final class ClipboardRestorer {
    private struct Pending {
        let id: Int
        let snapshot: Clipboard.Snapshot
        let changeCount: Int
        let task: Task<Void, Never>
    }
    private var pending: Pending?
    private var nextID = 0

    var isWaiting: Bool { pending != nil }

    /// What to put back after this Send.
    func take(_ pb: NSPasteboard) -> Clipboard.Snapshot? {
        if let p = pending {
            p.task.cancel()
            pending = nil
            if pb.changeCount == p.changeCount { return p.snapshot }
        }
        return Clipboard.snapshot(pb)
    }

    /// After `delay`, puts `snapshot` back if the clipboard's change count is
    /// still `ours`. An empty snapshot just takes D2C's content off.
    func schedule(_ snapshot: Clipboard.Snapshot, to pb: NSPasteboard, ifChangeCount ours: Int, after delay: Duration) {
        pending?.task.cancel()
        nextID += 1
        let id = nextID
        let task = Task { @MainActor [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            Clipboard.restoreNow(snapshot, to: pb, ifChangeCount: ours)
            if self?.pending?.id == id { self?.pending = nil }
        }
        pending = Pending(id: id, snapshot: snapshot, changeCount: ours, task: task)
    }
}

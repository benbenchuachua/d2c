import AppKit
import ApplicationServices

enum SendTarget: String {
    case app, web
}

/// Gets the drawing into Claude. There's no API for this, so it goes through
/// the clipboard: copy, bring Claude forward, paste. Auto-paste needs the
/// Accessibility permission; without it the user presses ⌘V.
@MainActor
final class ClaudeHandoff {
    static let claudeBundleID = "com.anthropic.claudefordesktop"
    static let claudeWebURL = URL(string: "https://claude.ai/new")!

    private(set) var pendingText: String?

    var autoPaste: Bool {
        get { UserDefaults.standard.object(forKey: "autoPaste") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "autoPaste") }
    }

    static var claudeAppURL: URL? {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier: claudeBundleID)
    }

    func send(png: Data, text: String, target: SendTarget) async -> String {
        Self.writeImage(png)
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)

        var target = target
        if target == .app && Self.claudeAppURL == nil { target = .web }

        switch target {
        case .app:
            let config = NSWorkspace.OpenConfiguration()
            config.activates = true
            if let url = Self.claudeAppURL {
                _ = try? await NSWorkspace.shared.openApplication(at: url, configuration: config)
            }
            await waitForFrontmost { $0 == Self.claudeBundleID }
            try? await Task.sleep(for: .milliseconds(500))
        case .web:
            NSWorkspace.shared.open(Self.claudeWebURL)
            await waitForFrontmost { $0 != Bundle.main.bundleIdentifier }
            try? await Task.sleep(for: .seconds(3)) // let the page load and focus its message box
        }

        if autoPaste && AXIsProcessTrusted() {
            Self.pressCommandV()
            if !words.isEmpty {
                try? await Task.sleep(for: .milliseconds(700))
                Self.writeText(words)
                Self.pressCommandV()
            }
            pendingText = nil
            return "Pasted into Claude. Check it, then press Return to send."
        }

        pendingText = words.isEmpty ? nil : words
        return words.isEmpty
            ? "Drawing copied. Click Claude's message box and press ⌘V."
            : "Drawing copied. Press ⌘V in Claude, then ⌃⌥V and ⌘V again for your words."
    }

    /// ⌃⌥V: swap the waiting words onto the clipboard.
    func copyPendingText() -> String {
        guard let text = pendingText else { return "No words waiting to paste." }
        Self.writeText(text)
        pendingText = nil
        return "Words copied. Press ⌘V."
    }

    static func writeImage(_ png: Data) {
        let pb = NSPasteboard.general
        pb.clearContents()
        let item = NSPasteboardItem()
        item.setData(png, forType: .png)
        if let tiff = NSImage(data: png)?.tiffRepresentation { item.setData(tiff, forType: .tiff) }
        pb.writeObjects([item])
    }

    static func writeText(_ text: String) {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(text, forType: .string)
    }

    static func pressCommandV() {
        let source = CGEventSource(stateID: .combinedSessionState)
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: 9, keyDown: down) // V on ANSI layouts
            event?.flags = .maskCommand
            event?.post(tap: .cghidEventTap)
        }
    }

    static func requestAccessibility() {
        let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        _ = AXIsProcessTrustedWithOptions([key: true] as CFDictionary)
    }

    private func waitForFrontmost(timeout: Double = 4, _ matches: (String?) -> Bool) async {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if matches(NSWorkspace.shared.frontmostApplication?.bundleIdentifier) { return }
            try? await Task.sleep(for: .milliseconds(80))
        }
    }
}

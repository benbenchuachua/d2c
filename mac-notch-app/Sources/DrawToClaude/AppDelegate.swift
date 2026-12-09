import AppKit
import Carbon.HIToolbox

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var statusItem: NSStatusItem!
    private var notch: NotchController!
    private let handoff = ClaudeHandoff()
    private lazy var overlay = OverlayController(handoff: handoff)

    private var targetAppItem: NSMenuItem!
    private var targetWebItem: NSMenuItem!
    private var autoPasteItem: NSMenuItem!
    private var fullScreenItem: NSMenuItem!

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Test modes return before anything goes on screen: the notch
        // controller they get has no panel, and there's no overlay controller
        // (or audio engine), capture, mic, speech, hotkeys or menu bar item.
        let args = CommandLine.arguments
        if let i = args.firstIndex(of: "--selftest"), i + 1 < args.count {
            let notch = NotchController(onScreen: false)
            Task { await SelfTest.run(outDir: args[i + 1], notch: notch) }
            return
        }
        if let i = args.firstIndex(of: "--render"), i + 1 < args.count {
            let notch = NotchController(onScreen: false)
            Task { await SelfTest.renderViews(outDir: args[i + 1], notch: notch) }
            return
        }

        notch = NotchController()
        notch.onMarkup = { [weak self] in self?.startOverlay(.screen) }
        notch.onCanvas = { [weak self] in self?.startOverlay(.blank) }
        notch.onMenu = { [weak self] in self?.statusItem.button?.performClick(nil) }

        overlay.onStatus = { [weak self] message in self?.notch.flash(message) }

        setUpStatusItem()

        let mods = controlKey | optionKey
        let ok = HotKeys.shared.register(keyCode: kVK_ANSI_D, modifiers: mods) { [weak self] in self?.startOverlay(.screen) }
            && HotKeys.shared.register(keyCode: kVK_ANSI_B, modifiers: mods) { [weak self] in self?.startOverlay(.blank) }
            && HotKeys.shared.register(keyCode: kVK_ANSI_V, modifiers: mods) { [weak self] in self?.copyWaitingWords() }
        if !ok { notch.flash("Another app is using ⌃⌥D, ⌃⌥B or ⌃⌥V. Use the notch or menu bar instead.") }

        if !UserDefaults.standard.bool(forKey: "welcomed") {
            UserDefaults.standard.set(true, forKey: "welcomed")
            let hint = notch.hasNotch ? "Hover the notch" : "Hover this pill"
            notch.flash("\(hint) or press ⌃⌥D to draw on your screen.", seconds: 7)
        }
    }

    private func startOverlay(_ mode: OverlayMode) {
        guard !overlay.isOpen else { return }
        notch.collapseNow()
        notch.suspended = true
        Task {
            await overlay.open(mode)
            // Wake the island back up once the overlay is gone.
            while overlay.isOpen { try? await Task.sleep(for: .milliseconds(200)) }
            notch.suspended = false
        }
    }

    private func copyWaitingWords() {
        notch.flash(handoff.copyPendingText())
    }

    // MARK: Menu bar

    private func setUpStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.button?.image = NSImage(systemSymbolName: "pencil.and.scribble", accessibilityDescription: "Draw to Claude")

        let menu = NSMenu()
        menu.delegate = self
        menu.addItem(item("Mark up screen", #selector(markUp), key: "d"))
        menu.addItem(item("Blank canvas", #selector(blankCanvas), key: "b"))
        menu.addItem(item("Copy waiting words", #selector(copyWords), key: "v"))
        menu.addItem(.separator())
        targetAppItem = item("Send to the Claude app", #selector(targetApp))
        targetWebItem = item("Send to claude.ai in the browser", #selector(targetWeb))
        // claude.ai is never auto-pasted into (D2C can't see the tab), so the
        // item names the one target it applies to.
        autoPasteItem = item("Paste automatically (Claude app)", #selector(toggleAutoPaste))
        menu.addItem(targetAppItem)
        menu.addItem(targetWebItem)
        menu.addItem(autoPasteItem)
        fullScreenItem = item("Show over full-screen apps", #selector(toggleFullScreen))
        menu.addItem(fullScreenItem)
        menu.addItem(.separator())
        menu.addItem(item("Allow Screen Recording…", #selector(openScreenRecording)))
        menu.addItem(item("Allow Accessibility (for auto-paste)…", #selector(openAccessibility)))
        menu.addItem(.separator())
        menu.addItem(item("Quit D2C", #selector(quit), key: "q", plainCommand: true))
        statusItem.menu = menu
    }

    private func item(_ title: String, _ action: Selector, key: String = "", plainCommand: Bool = false) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: action, keyEquivalent: key)
        it.target = self
        if !key.isEmpty && !plainCommand { it.keyEquivalentModifierMask = [.control, .option] }
        return it
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        let target = UserDefaults.standard.string(forKey: "sendTarget") ?? SendTarget.app.rawValue
        targetAppItem.state = target == SendTarget.app.rawValue ? .on : .off
        targetWebItem.state = target == SendTarget.web.rawValue ? .on : .off
        targetAppItem.isEnabled = ClaudeHandoff.claudeAppURL != nil
        autoPasteItem.state = handoff.autoPaste ? .on : .off
        autoPasteItem.title = AXIsProcessTrusted() || !handoff.autoPaste
            ? "Paste automatically (Claude app)"
            : "Paste automatically (Claude app, needs Accessibility)"
        fullScreenItem.state = FullScreen.showOver() ? .on : .off
    }

    @objc private func markUp() { startOverlay(.screen) }
    @objc private func blankCanvas() { startOverlay(.blank) }
    @objc private func copyWords() { copyWaitingWords() }
    @objc private func targetApp() { UserDefaults.standard.set(SendTarget.app.rawValue, forKey: "sendTarget") }
    @objc private func targetWeb() { UserDefaults.standard.set(SendTarget.web.rawValue, forKey: "sendTarget") }
    @objc private func toggleAutoPaste() {
        handoff.autoPaste.toggle()
        if handoff.autoPaste && !AXIsProcessTrusted() { ClaudeHandoff.requestAccessibility() }
    }
    @objc private func toggleFullScreen() {
        FullScreen.setShowOver(!FullScreen.showOver())
        notch.refreshFullScreen()
    }
    @objc private func openScreenRecording() {
        ScreenCapture.requestPermission()
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
            NSWorkspace.shared.open(url)
        }
    }
    @objc private func openAccessibility() { ClaudeHandoff.requestAccessibility() }
    @objc private func quit() { NSApp.terminate(nil) }
}

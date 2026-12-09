import AppKit
import SwiftUI

/// Borderless windows can't become key by default; the overlay needs keys.
final class OverlayWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

enum OverlayMode { case screen, blank }

@MainActor
final class OverlayController {
    let model = DrawingModel()
    private let speech = SpeechCapture()
    private let handoff: ClaudeHandoff
    private var window: OverlayWindow?
    private var keyMonitor: Any?
    private var previousApp: NSRunningApplication?
    private var pushToTalk = false
    /// Bumped by each startMic, so a slow start that finishes late can tell
    /// it has been replaced.
    private var micRequest = 0
    var onStatus: ((String) -> Void)?

    var isOpen: Bool { window != nil }

    init(handoff: ClaudeHandoff) {
        self.handoff = handoff
        speech.onText = { [weak self] text in self?.model.updateLive(text) }
        speech.onEnd = { [weak self] in
            self?.model.commitLive()
            self?.model.meter.reset()
        }
        speech.onLevel = { [weak self] rms in self?.model.meter.feed(rms: rms) }
        speech.onError = { [weak self] message in
            self?.model.listening = false
            self?.showToast(message, error: true)
        }
    }

    func open(_ mode: OverlayMode) async {
        guard window == nil else { return }
        let screen = Self.screenUnderMouse()
        var shot: CGImage?
        if mode == .screen {
            if ScreenCapture.hasPermission {
                do { shot = try await ScreenCapture.capture(screen) } catch {
                    onStatus?("Screen capture failed, opened a blank canvas.")
                }
            } else {
                ScreenCapture.requestPermission()
                onStatus?("Allow Screen Recording in System Settings, then reopen the app. Blank canvas for now.")
            }
        }

        model.reset(screenshot: shot, size: screen.frame.size, scale: screen.backingScaleFactor,
                    safeTop: screen.safeAreaInsets.top)

        let actions = OverlayActions(
            done: { [weak self] in self?.openPreview() },
            cancel: { [weak self] in self?.close(restoreFocus: true) },
            toggleMic: { [weak self] in self?.toggleMic() },
            send: { [weak self] in self?.send() },
            copyImage: { [weak self] in self?.copyImage() },
            closePreview: { [weak self] in self?.model.previewOpen = false },
            toggleKeys: { [weak self] in self?.toggleKeys() }
        )

        let win = OverlayWindow(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: false)
        win.isOpaque = false
        win.backgroundColor = .clear
        win.level = .screenSaver
        win.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        win.isReleasedWhenClosed = false
        win.hasShadow = false
        win.contentView = NSHostingView(rootView: OverlayView(model: model, actions: actions))
        win.setFrame(screen.frame, display: true)
        window = win

        previousApp = NSWorkspace.shared.frontmostApplication
        NSApp.activate(ignoringOtherApps: true)
        win.makeKeyAndOrderFront(nil)
        installKeyMonitor()
        // First run: show the shortcuts once so they're easy to find.
        if !UserDefaults.standard.bool(forKey: "seenKeys") {
            UserDefaults.standard.set(true, forKey: "seenKeys")
            model.keysOpen = true
        }
    }

    private func toggleKeys(_ force: Bool? = nil) {
        model.keysOpen = force ?? !model.keysOpen
    }

    func close(restoreFocus: Bool) {
        speech.cancel()
        model.listening = false
        if let keyMonitor { NSEvent.removeMonitor(keyMonitor) }
        keyMonitor = nil
        window?.orderOut(nil)
        window = nil
        model.clear() // screenshot, ink, words, preview: gone with the overlay
        if restoreFocus { previousApp?.activate() }
    }

    // MARK: Keys

    private func installKeyMonitor() {
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .keyUp]) { [weak self] event in
            guard let self else { return event }
            return self.handle(event)
        }
    }

    private func handle(_ event: NSEvent) -> NSEvent? {
        let cmd = event.modifierFlags.contains(.command)
        let shift = event.modifierFlags.contains(.shift)

        if model.previewOpen {
            if event.type == .keyDown && event.keyCode == 53 { model.previewOpen = false; return nil } // Esc
            return event // let typing and ⌘Return reach the sheet
        }

        if event.type == .keyUp {
            if event.keyCode == 49 && pushToTalk { // Space released
                pushToTalk = false
                stopMic()
            }
            return nil
        }

        if event.characters == "?" { toggleKeys(); return nil }
        let key = event.charactersIgnoringModifiers?.lowercased() ?? ""
        switch event.keyCode {
        case 53:                                            // Esc: close the sheet first
            if model.keysOpen { toggleKeys(false) } else { close(restoreFocus: true) }
            return nil
        case 36, 76:                                        // Return, Enter
            if model.keysOpen { toggleKeys(false) } else { openPreview() }
            return nil
        case 49:                                            // Space: push to talk
            if !event.isARepeat && !model.listening { pushToTalk = true; startMic() }
            return nil
        default: break
        }
        if cmd {
            if key == "z" { shift ? model.redo() : model.undo(); return nil }
            if key == "y" { model.redo(); return nil }
            return event
        }
        switch key {
        case "p": model.tool = .pen
        case "h": model.tool = .highlighter
        case "a": model.tool = .arrow
        case "b", "r": model.tool = .rect
        case "e": model.tool = .eraser
        case "g":
            model.cycleBackground()
            showToast("Background: \(model.background.label)", seconds: 1.4)
        case "m": toggleMic()
        case "n":
            model.showNumbers.toggle()
            showToast(model.showNumbers ? "Numbers on" : "Numbers off", seconds: 1.4)
        case "1", "2", "3", "4":
            model.colorIndex = Int(key)! - 1
            if model.tool == .eraser { model.tool = .pen }
        default: break
        }
        return nil
    }

    // MARK: Speech

    private func toggleMic() {
        model.listening ? stopMic() : startMic()
    }

    private func startMic() {
        guard !model.listening else { return }
        model.listening = true
        model.meter.reset()
        micRequest += 1
        let request = micRequest
        Task {
            let ok = await speech.start()
            guard request == micRequest else { return } // a newer start owns the mic now
            if !ok { model.listening = false; return }
            // Closed, or listening turned off, while permission was pending.
            if !isOpen || !model.listening { speech.cancel() }
        }
    }

    private func stopMic() {
        guard model.listening else { return }
        model.listening = false
        speech.stop() // final words arrive via onEnd
    }

    // MARK: Preview + send

    private func openPreview() {
        guard !model.previewOpen else { return }
        let wasListening = model.listening
        stopMic()
        Task {
            if wasListening { await speech.waitUntilFinished(timeout: 1.2) }
            guard isOpen else { return } // closed while the last words came in
            if !model.liveText.isEmpty { model.commitLive() }
            model.draftText = model.transcript()
            model.cropToDrawing = !model.strokes.isEmpty
            // Also starts the PNG encode off the main actor, ready for Copy/Send.
            model.previewImage = Exporter.export(model, crop: model.cropToDrawing)?.image
            model.previewOpen = true
        }
    }

    private func copyImage() {
        guard let entry = Exporter.export(model, crop: model.cropToDrawing) else {
            flashCopied(false)
            return
        }
        Task {
            guard let encoded = await entry.encoded.value else { flashCopied(false); return }
            ClaudeHandoff.writeImage(encoded)
            flashCopied(true)
        }
    }

    /// The Copy button itself says whether it worked, then settles back.
    private func flashCopied(_ ok: Bool) {
        model.copied = ok
        Task {
            try? await Task.sleep(for: .seconds(1.8))
            if model.copied == ok { model.copied = nil }
        }
    }

    private func send() {
        guard let entry = Exporter.export(model, crop: model.cropToDrawing) else {
            showToast("Couldn't make the image. Try again.", error: true)
            return
        }
        let text = model.draftText
        let target = SendTarget(rawValue: UserDefaults.standard.string(forKey: "sendTarget") ?? "") ?? .app
        close(restoreFocus: false) // clears the model; `entry` and `text` are all Send needs
        Task {
            guard let encoded = await entry.encoded.value else {
                onStatus?("Couldn't make the image. Try again.")
                return
            }
            let status = await handoff.send(image: encoded, text: text, target: target)
            onStatus?(status)
        }
    }

    private func showToast(_ message: String, error: Bool = false, seconds: Double = 4) {
        model.toastIsError = error
        model.toast = message
        Task {
            try? await Task.sleep(for: .seconds(seconds))
            if model.toast == message { model.toast = nil }
        }
    }

    static func screenUnderMouse() -> NSScreen {
        let mouse = NSEvent.mouseLocation
        return NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main ?? NSScreen.screens[0]
    }
}

import AppKit
import SwiftUI

/// `DrawToClaude --selftest <dir>` draws a scripted sketch with speech, renders
/// the overlay, the review sheet, the exported image and the island to PNGs
/// in <dir>, prints the transcript, and quits. Needs no screen permissions.
@MainActor
enum SelfTest {
    static func run(outDir: String, notch: NotchController) async {
        try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
        let size = CGSize(width: 1280, height: 800)
        await logicChecks(size: size)
        let model = DrawingModel()
        model.reset(screenshot: sampleScreenshot(size: size), size: size, scale: 2, safeTop: 32)

        scriptSketch(model)

        let transcript = model.transcript()
        print("TRANSCRIPT: \(transcript)")
        print("STROKES: \(model.strokes.count) UNDO: \(model.canUndo)")

        let noop = OverlayActions(done: {}, cancel: {}, toggleMic: {}, send: {}, copyImage: {}, closePreview: {})
        await snapshot(OverlayView(model: model, actions: noop), size: size, to: "\(outDir)/overlay.png")

        model.keysOpen = true
        await snapshot(OverlayView(model: model, actions: noop), size: size, to: "\(outDir)/keys.png")
        model.keysOpen = false

        model.draftText = transcript
        model.cropToDrawing = true
        model.previewImage = Exporter.image(from: model, crop: true)
        model.previewOpen = true
        await snapshot(OverlayView(model: model, actions: noop), size: size, to: "\(outDir)/review.png")

        if let img = Exporter.image(from: model, crop: true), let png = Exporter.png(img) {
            try? png.write(to: URL(fileURLWithPath: "\(outDir)/export.png"))
            print("EXPORT: \(img.width)x\(img.height)")
        }

        notch.suspended = true // keep the hover timer from folding it while we render
        notch.setExpanded(true)
        await snapshot(NotchView(controller: notch), size: CGSize(width: notch.expandedWidth, height: notch.expandedHeight),
                       to: "\(outDir)/island-idle.png")
        notch.hover("Quit D2C", true)
        await snapshot(NotchView(controller: notch), size: CGSize(width: notch.expandedWidth, height: notch.expandedHeight),
                       to: "\(outDir)/island-hover.png")
        notch.hover("Quit D2C", false)
        notch.flash("Pasted into Claude. Check it, then press Return to send.")
        await snapshot(NotchView(controller: notch), size: CGSize(width: notch.expandedWidth, height: notch.expandedHeight),
                       to: "\(outDir)/island.png")
        watchWindows()
        check("no window on screen during the run", !windowShown)
        try? await Task.sleep(for: .milliseconds(300))
        watchWindows()
        check("no window on screen after the run", !windowShown)
        if failures > 0 {
            print("SELFTEST: FAILED (\(failures))")
            exit(1)
        }
        print("SELFTEST: PASS")
        NSApp.terminate(nil)
    }

    // MARK: - Logic checks (no capture, mic, speech, accessibility or general clipboard)

    private static var failures = 0
    private static var windowShown = false

    /// Test modes must never put a window on screen; renders stay offscreen.
    private static func watchWindows() {
        if NSApp.windows.contains(where: { $0.isVisible || $0.occlusionState.contains(.visible) }) {
            windowShown = true
        }
    }

    private static func check(_ name: String, _ ok: Bool) {
        if !ok { failures += 1 }
        print("CHECK \(ok ? "PASS" : "FAIL"): \(name)")
    }

    private static func logicChecks(size: CGSize) async {
        // SEC-MAC-1: ⌘V only while the app we opened is in front.
        let claude = ClaudeHandoff.claudeBundleID
        check("paste guard: Claude frontmost", PasteGuard.mayPaste(expected: claude, frontmost: claude))
        check("paste guard: other app frontmost", !PasteGuard.mayPaste(expected: claude, frontmost: "com.google.Chrome"))
        check("paste guard: no frontmost app", !PasteGuard.mayPaste(expected: claude, frontmost: nil))
        check("paste guard: no expected app", !PasteGuard.mayPaste(expected: "", frontmost: ""))
        let vKey = ClaudeHandoff.commandVKeyCode()
        print("VKEY: \(vKey)")
        check("⌘V key code in range", vKey < 128)

        // SEC-MAC-2: stop/cancel while start() waits on permission.
        var gate = StartGate()
        let t1 = gate.begin()
        check("gate: fresh start allowed", gate.allows(t1))
        gate.withdraw()
        check("gate: stop during start blocks it", !gate.allows(t1))
        let t2 = gate.begin()
        let t3 = gate.begin()
        check("gate: newer start supersedes older", !gate.allows(t2) && gate.allows(t3))
        gate.withdraw()
        check("gate: cancel blocks the newest too", !gate.allows(t3))

        // MAC-1: one export per drawing state; PNG/TIFF encoded off the main actor and reused.
        // NEW-MAC-3: the PNG starts right away, the TIFF only once Copy/Send asks.
        let model = DrawingModel()
        model.reset(screenshot: sampleScreenshot(size: size), size: size, scale: 2, safeTop: 32)
        scriptSketch(model)
        let e1 = Exporter.export(model, crop: true), e2 = Exporter.export(model, crop: true)
        check("export reused when unchanged", e1 != nil && e1?.image === e2?.image)
        let crop = Exporter.export(model, crop: false)
        check("crop toggle has its own export", crop != nil && crop?.image !== e1?.image
              && Exporter.export(model, crop: true)?.image === e1?.image)
        let earlyPNG = await e1?.png.value
        check("PNG encoded without TIFF until Copy/Send", earlyPNG != nil && e1?.tiffStarted == false
              && crop?.tiffStarted == false)
        let enc1 = await e1?.encoded(), enc2 = await e2?.encoded()
        let sig = Data([0x89, 0x50, 0x4E, 0x47])
        check("encoded PNG + TIFF", enc1?.png.prefix(4) == sig && (enc1?.tiff?.count ?? 0) > 0
              && e1?.tiffStarted == true && crop?.tiffStarted == false)
        check("encode shared between Copy and Send", enc1?.png == enc2?.png && enc1?.tiff == enc2?.tiff
              && enc1?.png == earlyPNG)
        model.showNumbers = false
        check("export rebuilt after a change", Exporter.export(model, crop: true)?.image !== e1?.image)
        model.showNumbers = true

        // MAC-3: erasing repaints the committed layer only.
        var full = 0, committed = 0
        model.redraw = { full += 1 }
        model.redrawCommitted = { committed += 1 }
        let before = model.strokes.count
        model.tool = .eraser
        model.begin(InkPoint(x: 900, y: 180, pressure: 0.5), tablet: false) // on the arrow's tip
        check("eraser repaints committed layer only", committed == 1 && full == 0 && model.strokes.count == before - 1)
        model.end()
        model.undo()
        check("undo restores erased stroke", model.strokes.count == before)
        model.redraw = nil
        model.redrawCommitted = nil
        model.tool = .pen

        // SEC-MAC-4: Send's clipboard writes are transient; restore only if untouched.
        // A private pasteboard, never the user's clipboard.
        let pb = NSPasteboard.withUniqueName()
        pb.clearContents()
        pb.setString("previous", forType: .string)
        let snap = Clipboard.snapshot(pb)
        check("snapshot of previous clipboard", snap?.first?.contains { $0.type == .string } == true)
        if let enc1 {
            Clipboard.writeImage(enc1, transient: true, to: pb)
            let types = pb.types ?? []
            check("send write marked transient + auto-generated",
                  types.contains(Clipboard.transientType) && types.contains(Clipboard.autoGeneratedType) && types.contains(.png))
            let ours = pb.changeCount
            check("no restore after someone else wrote", !Clipboard.restoreNow(snap ?? [], to: pb, ifChangeCount: ours - 1))
            check("restore when untouched", Clipboard.restoreNow(snap ?? [], to: pb, ifChangeCount: ours)
                  && pb.string(forType: .string) == "previous" && !(pb.types ?? []).contains(Clipboard.transientType))
            Clipboard.writeText("words", transient: true, to: pb)
            check("unreadable old clipboard: ours is emptied", Clipboard.restoreNow([], to: pb, ifChangeCount: pb.changeCount)
                  && (pb.pasteboardItems ?? []).isEmpty)
            Clipboard.writeImage(enc1, transient: false, to: pb)
            check("Copy image is a normal copy", !(pb.types ?? []).contains(Clipboard.transientType)
                  && (pb.types ?? []).contains(.png))
        }

        // NEW-MAC-1: passwords and transient writes (D2C's own too) are never put back.
        for (name, type) in [("concealed", Clipboard.concealedType), ("transient", Clipboard.transientType),
                             ("auto-generated", Clipboard.autoGeneratedType)] {
            pb.clearContents()
            let item = NSPasteboardItem()
            item.setString("hunter2", forType: .string)
            item.setData(Data(), forType: type)
            pb.writeObjects([item])
            let s = Clipboard.snapshot(pb)
            Clipboard.writeText("words", transient: true, to: pb)
            check("\(name) clipboard: nothing kept, ours emptied on restore", s != nil && s!.isEmpty
                  && Clipboard.restoreNow(s ?? [], to: pb, ifChangeCount: pb.changeCount)
                  && (pb.pasteboardItems ?? []).isEmpty)
        }
        Clipboard.writeText("words", transient: true, to: pb)
        check("D2C's own words are not snapshotted", Clipboard.snapshot(pb)?.isEmpty == true)

        // NEW-MAC-1: a second Send inside the restore window keeps the first snapshot.
        pb.clearContents()
        pb.setString("user's own", forType: .string)
        let restorer = ClipboardRestorer()
        let first = restorer.take(pb)
        Clipboard.writeText("send 1", transient: true, to: pb)
        restorer.schedule(first ?? [], to: pb, ifChangeCount: pb.changeCount, after: .milliseconds(300))
        let second = restorer.take(pb)
        check("second Send keeps the waiting snapshot", !restorer.isWaiting
              && second?.first?.first { $0.type == .string }?.data == Data("user's own".utf8))
        Clipboard.writeText("send 2", transient: true, to: pb)
        restorer.schedule(second ?? [], to: pb, ifChangeCount: pb.changeCount, after: .milliseconds(100))
        try? await Task.sleep(for: .milliseconds(500))
        check("user's clipboard back after two Sends", pb.string(forType: .string) == "user's own"
              && !(pb.types ?? []).contains(Clipboard.transientType) && !restorer.isWaiting)
        // Someone else wrote during the window: take a fresh snapshot, not the old one.
        Clipboard.writeText("send 3", transient: true, to: pb)
        restorer.schedule(second ?? [], to: pb, ifChangeCount: pb.changeCount, after: .seconds(5))
        pb.clearContents()
        pb.setString("copied meanwhile", forType: .string)
        let fresh = restorer.take(pb)
        check("clipboard changed meanwhile: fresh snapshot",
              fresh?.first?.first { $0.type == .string }?.data == Data("copied meanwhile".utf8))

        // NEW-MAC-3: loading stops at the size cap.
        pb.clearContents()
        let big = NSPasteboardItem()
        big.setData(Data(count: 600), forType: NSPasteboard.PasteboardType("com.example.d2c.a"))
        big.setData(Data(count: 600), forType: NSPasteboard.PasteboardType("com.example.d2c.b"))
        pb.writeObjects([big])
        check("snapshot over the cap is dropped", Clipboard.snapshot(pb, limit: 1000) == nil
              && Clipboard.snapshot(pb, limit: 2000)?.first?.count == 2)
        pb.releaseGlobally()

        // Full screen: "Show over full-screen apps" is off by default and
        // toggles (a throwaway defaults suite, never the app's own; one fixed
        // name, emptied afterwards, so runs don't pile up files).
        let suite = "app.drawtoclaude.selftest"
        if let defaults = UserDefaults(suiteName: suite) {
            check("show over full screen: off by default", !FullScreen.showOver(defaults))
            FullScreen.setShowOver(true, defaults)
            let on = FullScreen.showOver(defaults)
            FullScreen.setShowOver(false, defaults)
            check("show over full screen: toggles", on && !FullScreen.showOver(defaults))
            defaults.removePersistentDomain(forName: suite)
        }
        check("full screen + off: hidden", FullScreen.hidesIsland(showOverFullScreen: false, frontmostFullScreen: true))
        check("full screen + on: shown", !FullScreen.hidesIsland(showOverFullScreen: true, frontmostFullScreen: true))
        check("panel: in normally, out when hidden, in for a message",
              FullScreen.panelVisible(hiddenForFullScreen: false, showingMessage: false)
              && FullScreen.panelVisible(hiddenForFullScreen: false, showingMessage: true)
              && !FullScreen.panelVisible(hiddenForFullScreen: true, showingMessage: false)
              && FullScreen.panelVisible(hiddenForFullScreen: true, showingMessage: true))
        check("not full screen: shown", !FullScreen.hidesIsland(showOverFullScreen: false, frontmostFullScreen: false)
              && !FullScreen.hidesIsland(showOverFullScreen: true, frontmostFullScreen: false))
        // A 1512x982 notched primary screen (32pt strip) and a 1920x1080
        // screen above-right of it, in window-list (top-left) coordinates.
        let primaryH: CGFloat = 982
        let notchScreen = CGRect(x: 0, y: 0, width: 1512, height: 982)
        let other = CGRect(x: 1512, y: 400, width: 1920, height: 1080)
        let cg = { (r: CGRect) in FullScreen.cocoaRect(fromCG: r, primaryHeight: primaryH) }
        check("window-list rect converts to screen coordinates",
              cg(CGRect(x: 0, y: 32, width: 1512, height: 950)) == CGRect(x: 0, y: 0, width: 1512, height: 950)
              && cg(CGRect(x: 1512, y: -498, width: 1920, height: 1080)) == other)
        let belowNotch = cg(CGRect(x: 0, y: 32, width: 1512, height: 950))
        let menuBar = cg(CGRect(x: 0, y: 0, width: 1512, height: 32))
        let isFull = { (w: [CGRect], m: [CGRect]) in
            FullScreen.isFullScreen(windows: w, menuBars: m, screen: notchScreen, topStrip: 32)
        }
        check("full screen below the notch, menu bar hidden", isFull([belowNotch], []))
        check("zoomed window under a visible menu bar is not full screen", !isFull([belowNotch], [menuBar]))
        check("window over the whole screen is full screen", isFull([notchScreen], [menuBar]))
        check("ordinary window is not full screen", !isFull([cg(CGRect(x: 100, y: 120, width: 900, height: 600))], []))
        check("full screen on another screen doesn't count", !isFull([other], []))

        // SEC-MAC-5: closing drops the session.
        model.draftText = "words"
        model.previewImage = Exporter.export(model, crop: true)?.image
        model.clear()
        check("close clears screenshot, ink, words, preview",
              model.screenshot == nil && model.strokes.isEmpty && !model.canUndo && model.transcript().isEmpty
              && model.draftText.isEmpty && model.previewImage == nil && model.exportCache.isEmpty
              && model.placedBadges.isEmpty)
    }

    /// "make this [1] bigger and move this [2] over here", drawn while talking.
    private static func scriptSketch(_ model: DrawingModel) {
        model.listening = true
        model.updateLive("Make this")
        model.begin(InkPoint(x: 420, y: 250, pressure: 0.5), tablet: false)
        for i in 0...36 {
            let t = Double(i) / 36 * 2 * .pi
            model.extend(InkPoint(x: 330 + 110 * cos(t), y: 250 + 50 * sin(t), pressure: 0.5))
        }
        model.end()
        model.updateLive("Make this bigger and move this")
        model.tool = .arrow
        model.begin(InkPoint(x: 360, y: 330, pressure: 0.5), tablet: false)
        model.extend(InkPoint(x: 900, y: 180, pressure: 0.5))
        model.end()
        model.updateLive("Make this bigger and move this over here.")
        model.commitLive()
        model.listening = false
        model.tool = .rect
        model.colorIndex = 1
        model.begin(InkPoint(x: 860, y: 130, pressure: 0.5), tablet: false)
        model.extend(InkPoint(x: 1180, y: 300, pressure: 0.5))
        model.end()
        model.tool = .highlighter
        model.colorIndex = 2
        model.begin(InkPoint(x: 240, y: 520, pressure: 0.5), tablet: false)
        for x in stride(from: 240, through: 700, by: 20) { model.extend(InkPoint(x: CGFloat(x), y: 522, pressure: 0.5)) }
        model.end()
        // Starts where stroke 1 started: its badge must not land on top of badge 1.
        model.tool = .pen
        model.colorIndex = 3
        model.begin(InkPoint(x: 420, y: 250, pressure: 0.5), tablet: false)
        for i in 1...12 { model.extend(InkPoint(x: 420 + CGFloat(i) * 6, y: 250 + CGFloat(i) * 9, pressure: 0.5)) }
        model.end()
        model.tool = .pen
        model.colorIndex = 0

    }

    // MARK: - Design renders

    /// `DrawToClaude --render <dir>` renders the overlay pieces to PNGs for
    /// design review: tray (idle, listening, tooltip), shortcut sheet, review
    /// sheet, blank board and the notch capsule. Like --selftest it draws on a
    /// fake page and never touches screen capture, the mic or speech.
    static func renderViews(outDir: String, notch: NotchController) async {
        try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
        let size = CGSize(width: 1280, height: 800)
        let noop = OverlayActions(done: {}, cancel: {}, toggleMic: {}, send: {}, copyImage: {}, closePreview: {})

        let model = DrawingModel()
        model.reset(screenshot: sampleScreenshot(size: size), size: size, scale: 2, safeTop: 32)
        scriptSketch(model)
        let page = Exporter.image(from: model, crop: false)

        // Tray, idle, with the words that came in.
        await render(stage(page, size: size, crop: 260) {
            VStack(spacing: 10) {
                StatusPill(model: model)
                Tray(model: model, actions: noop, tips: TipCenter())
            }
        }, to: "\(outDir)/mac-tray.png")

        // Tooltip over the pen.
        let penTip = TipCenter(showing: .init(id: "pen", label: "Pen", keys: ["P"]))
        await render(stage(page, size: size, crop: 260, tips: penTip) {
            VStack(spacing: 10) {
                StatusPill(model: model)
                Tray(model: model, actions: noop, tips: penTip)
            }
        }, to: "\(outDir)/mac-tooltip.png")

        // Shortcut sheet above the tray.
        await render(stage(page, size: size, crop: 480) {
            VStack(spacing: 10) {
                KeysSheet()
                Tray(model: model, actions: noop, tips: TipCenter())
            }
        }, to: "\(outDir)/mac-shortcuts.png")

        // Listening: a mark tied to "this", words still coming in, bars up.
        let live = DrawingModel()
        live.reset(screenshot: sampleScreenshot(size: size), size: size, scale: 2, safeTop: 32)
        live.listening = true
        live.updateLive("Make this")
        live.begin(InkPoint(x: 420, y: 250, pressure: 0.5), tablet: false)
        for i in 0...36 {
            let t = Double(i) / 36 * 2 * .pi
            live.extend(InkPoint(x: 330 + 110 * cos(t), y: 250 + 50 * sin(t), pressure: 0.5))
        }
        live.end()
        live.commitLive()
        live.updateLive("bigger and move this")
        live.meter.set([0.62, 0.9, 0.75, 0.4])
        await render(stage(Exporter.image(from: live, crop: false), size: size, crop: 260) {
            VStack(spacing: 10) {
                StatusPill(model: live)
                Tray(model: live, actions: noop, tips: TipCenter())
            }
        }, to: "\(outDir)/mac-listening.png")

        // Review sheet: the whole overlay, so AppKit controls draw too.
        model.draftText = "Make this [1] bigger and move this [2] over here."
        model.cropToDrawing = true
        model.previewImage = Exporter.image(from: model, crop: true)
        model.previewOpen = true
        await snapshot(OverlayView(model: model, actions: noop), size: size, to: "\(outDir)/mac-review.png")

        // Blank board with the dot grid.
        let board = DrawingModel()
        board.reset(screenshot: nil, size: size, scale: 2, safeTop: 32)
        scriptSketch(board)
        board.background = .dots
        await snapshot(OverlayView(model: board, actions: noop), size: size, to: "\(outDir)/mac-board.png")

        // Notch capsule, with a hovered button's name under it.
        notch.suspended = true
        notch.setExpanded(true)
        notch.hover("Draw on screen", true)
        let island = CGSize(width: max(notch.expandedWidth, notch.notchSize.width), height: notch.expandedHeight)
        await render(desk(size: island) { NotchView(controller: notch) }, to: "\(outDir)/mac-capsule.png")
        notch.hover("Draw on screen", false)
        notch.flash("Pasted into Claude. Check it, then press Return to send.")
        await render(desk(size: island) { NotchView(controller: notch) }, to: "\(outDir)/mac-capsule-message.png")
        NSApp.terminate(nil)
    }

    /// The bottom of a fake page with the overlay controls on it, as they sit
    /// on screen: bottom 20, centred.
    private static func stage<V: View>(_ page: CGImage?, size: CGSize, crop: CGFloat, tips: TipCenter? = nil,
                                       @ViewBuilder _ content: () -> V) -> some View {
        ZStack(alignment: .bottom) {
            if let page {
                Image(decorative: page, scale: 2).resizable().frame(width: size.width, height: size.height)
            } else {
                Ledge.board
            }
            content().padding(.bottom, 20).modifier(LedgeCover(tips: tips ?? TipCenter()))
        }
        .frame(width: size.width, height: size.height)
        .frame(height: crop, alignment: .bottom)
        .clipped()
        .environment(\.colorScheme, .light)
    }

    /// A light desktop under a menu bar, for the notch capsule.
    private static func desk<V: View>(size: CGSize, @ViewBuilder _ content: () -> V) -> some View {
        ZStack(alignment: .top) {
            LinearGradient(colors: [Color(hex: 0xE9ECEF), Color(hex: 0xDCE3EA)], startPoint: .top, endPoint: .bottom)
            Color.white.opacity(0.55).frame(height: 32)
            content()
        }
        .frame(width: size.width + 80, height: size.height + 20, alignment: .top)
    }

    private static func render<V: View>(_ view: V, to path: String) async {
        let renderer = ImageRenderer(content: view)
        renderer.scale = 2
        // First pass lays out and publishes frames (the pill cover reads
        // them); the second draws with that state.
        _ = renderer.cgImage
        try? await Task.sleep(for: .milliseconds(150))
        watchWindows()
        guard let img = renderer.cgImage, let png = Exporter.png(img) else {
            print("FAILED: \(path)")
            return
        }
        try? png.write(to: URL(fileURLWithPath: path))
        print("WROTE: \(path)")
    }

    private static func snapshot<V: View>(_ view: V, size: CGSize, to path: String) async {
        let host = NSHostingView(rootView: view.frame(width: size.width, height: size.height))
        host.frame = CGRect(origin: .zero, size: size)
        // Hosts the view for layout only; it is never ordered on screen.
        let window = NSWindow(contentRect: host.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        try? await Task.sleep(for: .milliseconds(1200)) // let SwiftUI settle and the springs finish
        host.layoutSubtreeIfNeeded()
        guard let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { return }
        host.cacheDisplay(in: host.bounds, to: rep)
        watchWindows()
        try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
        print("WROTE: \(path)")
    }

    /// A fake app window to draw on, so the test needs no Screen Recording.
    private static func sampleScreenshot(size: CGSize) -> CGImage? {
        let w = Int(size.width * 2), h = Int(size.height * 2)
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.translateBy(x: 0, y: CGFloat(h))
        ctx.scaleBy(x: 2, y: -2)
        ctx.setFillColor(CGColor(srgbRed: 0.98, green: 0.98, blue: 0.97, alpha: 1))
        ctx.fill(CGRect(origin: .zero, size: size))
        ctx.setFillColor(.white)
        ctx.fill(CGRect(x: 0, y: 0, width: size.width, height: 64))
        let card = { (r: CGRect) in
            ctx.setFillColor(.white)
            ctx.addPath(CGPath(roundedRect: r, cornerWidth: 12, cornerHeight: 12, transform: nil))
            ctx.fillPath()
            ctx.setStrokeColor(CGColor(srgbRed: 0.9, green: 0.9, blue: 0.88, alpha: 1))
            ctx.addPath(CGPath(roundedRect: r, cornerWidth: 12, cornerHeight: 12, transform: nil))
            ctx.strokePath()
        }
        card(CGRect(x: 200, y: 140, width: 560, height: 220))
        card(CGRect(x: 200, y: 400, width: 560, height: 220))
        card(CGRect(x: 800, y: 140, width: 420, height: 480))
        ctx.setFillColor(CGColor(srgbRed: 0.85, green: 0.85, blue: 0.83, alpha: 1))
        ctx.fill(CGRect(x: 240, y: 230, width: 180, height: 40))   // a "button"
        ctx.fill(CGRect(x: 240, y: 510, width: 460, height: 22))   // a "text line"
        return ctx.makeImage()
    }
}

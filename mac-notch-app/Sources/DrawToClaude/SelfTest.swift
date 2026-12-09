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
        let model = DrawingModel()
        model.reset(screenshot: sampleScreenshot(size: size), size: size, scale: 2, safeTop: 32)

        // "make this [1] bigger and move this [2] over here", drawn while talking.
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
        NSApp.terminate(nil)
    }

    private static func snapshot<V: View>(_ view: V, size: CGSize, to path: String) async {
        let host = NSHostingView(rootView: view.frame(width: size.width, height: size.height))
        host.frame = CGRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        try? await Task.sleep(for: .milliseconds(600)) // let SwiftUI settle and animations finish
        host.layoutSubtreeIfNeeded()
        guard let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { return }
        host.cacheDisplay(in: host.bounds, to: rep)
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

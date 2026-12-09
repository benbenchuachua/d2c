import AppKit
import ImageIO
import UniformTypeIdentifiers

/// Draws ink and backgrounds into a y-down (flipped) CGContext in view points.
/// The canvas view and the exporter share it, so what you see is what Claude gets.
enum Renderer {
    static func drawBackground(_ bg: Background, screenshot: CGImage?, size: CGSize, in ctx: CGContext) {
        if bg == .screen, let img = screenshot {
            ctx.saveGState()
            ctx.translateBy(x: 0, y: size.height)
            ctx.scaleBy(x: 1, y: -1)
            ctx.interpolationQuality = .high
            ctx.draw(img, in: CGRect(origin: .zero, size: size))
            ctx.restoreGState()
            return
        }
        ctx.setFillColor(Palette.board.cgColor)
        ctx.fill(CGRect(origin: .zero, size: size))
        let step: CGFloat = 24
        switch bg {
        case .grid:
            ctx.setStrokeColor(NSColor(srgbRed: 0.894, green: 0.898, blue: 0.882, alpha: 1).cgColor)
            ctx.setLineWidth(1)
            var x: CGFloat = 0
            while x <= size.width { ctx.move(to: CGPoint(x: x + 0.5, y: 0)); ctx.addLine(to: CGPoint(x: x + 0.5, y: size.height)); x += step }
            var y: CGFloat = 0
            while y <= size.height { ctx.move(to: CGPoint(x: 0, y: y + 0.5)); ctx.addLine(to: CGPoint(x: size.width, y: y + 0.5)); y += step }
            ctx.strokePath()
        case .dots:
            ctx.setFillColor(Palette.dots.cgColor)
            // One path, one fill: thousands of separate fills are slow.
            let dots = CGMutablePath()
            var x: CGFloat = 0
            while x <= size.width {
                var y: CGFloat = 0
                while y <= size.height {
                    dots.addEllipse(in: CGRect(x: x - 1.2, y: y - 1.2, width: 2.4, height: 2.4))
                    y += step
                }
                x += step
            }
            ctx.addPath(dots)
            ctx.fillPath()
        default:
            break
        }
    }

    /// Draws strokes and their badges. Returns where the badges went.
    @discardableResult
    static func drawInk(_ strokes: [Stroke], live: Stroke?, numbers: Bool, size: CGSize, in ctx: CGContext) -> [CGPoint] {
        for s in strokes { drawStroke(s, in: ctx) }
        if let live { drawStroke(live, in: ctx) }
        let placed = Geometry.badgePositions(strokes, in: size)
        guard numbers else { return placed }
        for (i, s) in strokes.enumerated() { drawBadge(s, number: i + 1, at: placed[i], in: ctx) }
        if let live {
            drawBadge(live, number: strokes.count + 1, at: Geometry.placeBadge(live, avoiding: placed, in: size), in: ctx)
        }
        return placed
    }

    static func drawStroke(_ s: Stroke, in ctx: CGContext) {
        // Read the points in place: this runs on every live-stroke repaint, so
        // no per-draw array of CGPoints.
        let pts = s.points
        guard !pts.isEmpty else { return }
        ctx.saveGState()
        defer { ctx.restoreGState() }
        ctx.setAlpha(s.alpha)
        ctx.setStrokeColor(s.color.cgColor)
        ctx.setFillColor(s.color.cgColor)
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)
        ctx.setLineWidth(s.width)

        switch s.tool {
        case .rect:
            guard pts.count == 2 else { return }
            let r = CGRect(x: min(pts[0].x, pts[1].x), y: min(pts[0].y, pts[1].y),
                           width: abs(pts[1].x - pts[0].x), height: abs(pts[1].y - pts[0].y))
            let radius = min(6, r.width / 2, r.height / 2)
            ctx.addPath(CGPath(roundedRect: r, cornerWidth: radius, cornerHeight: radius, transform: nil))
            ctx.strokePath()
        case .arrow:
            guard pts.count == 2 else { return }
            let a = pts[0].cg, b = pts[1].cg
            let angle = atan2(b.y - a.y, b.x - a.x)
            let head = max(14, s.width * 4)
            ctx.move(to: a)
            ctx.addLine(to: CGPoint(x: b.x - cos(angle) * head * 0.6, y: b.y - sin(angle) * head * 0.6))
            ctx.strokePath()
            ctx.move(to: b)
            ctx.addLine(to: CGPoint(x: b.x - head * cos(angle - 0.45), y: b.y - head * sin(angle - 0.45)))
            ctx.addLine(to: CGPoint(x: b.x - head * cos(angle + 0.45), y: b.y - head * sin(angle + 0.45)))
            ctx.closePath()
            ctx.fillPath()
        default:
            if pts.count == 1 {
                ctx.fillEllipse(in: CGRect(x: pts[0].x - s.width / 2, y: pts[0].y - s.width / 2,
                                           width: s.width, height: s.width))
            } else if s.usesPressure && s.tool == .pen {
                // Stylus: width follows pressure. Segments of similar width
                // share one path, so a long stroke is a few draw calls.
                var w: CGFloat = -1
                ctx.move(to: pts[0].cg)
                for i in 1..<pts.count {
                    let nw = (s.width * (0.35 + pts[i].pressure * 1.3) * 2).rounded() / 2
                    if nw != w && w >= 0 {
                        ctx.setLineWidth(w)
                        ctx.strokePath()
                        ctx.move(to: pts[i - 1].cg)
                    }
                    w = nw
                    ctx.addLine(to: pts[i].cg)
                }
                ctx.setLineWidth(w)
                ctx.strokePath()
            } else {
                // One smoothed path, so highlighter overlaps don't darken.
                ctx.move(to: pts[0].cg)
                if pts.count > 2 {
                    for i in 1..<(pts.count - 1) {
                        let mid = CGPoint(x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2)
                        ctx.addQuadCurve(to: mid, control: pts[i].cg)
                    }
                }
                ctx.addLine(to: pts[pts.count - 1].cg)
                ctx.strokePath()
            }
        }
    }

    /// A round magnet: ink-coloured face, white number, soft shadow underneath.
    static func drawBadge(_ s: Stroke, number: Int, at c: CGPoint, in ctx: CGContext) {
        let r = Geometry.badgeRadius
        ctx.saveGState()
        defer { ctx.restoreGState() }
        let circle = CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2)
        let face = s.tool == .highlighter ? Palette.graphite : s.color
        // Shadow offsets are in device space (y up), so negative is down.
        ctx.setShadow(offset: CGSize(width: 0, height: -1.5), blur: 4,
                      color: NSColor(srgbRed: 0.063, green: 0.067, blue: 0.075, alpha: 0.32).cgColor)
        ctx.setFillColor(face.cgColor)
        ctx.fillEllipse(in: circle)
        ctx.setShadow(offset: .zero, blur: 0, color: nil)
        // Darker rim along the bottom edge.
        ctx.setStrokeColor(NSColor.black.withAlphaComponent(0.2).cgColor)
        ctx.setLineWidth(1.5)
        ctx.addArc(center: c, radius: r - 0.75, startAngle: 0.15 * .pi, endAngle: 0.85 * .pi, clockwise: false)
        ctx.strokePath()

        let label = NSAttributedString(string: "\(number)", attributes: [
            .font: NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .semibold),
            .foregroundColor: NSColor.white
        ])
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
        let ls = label.size()
        label.draw(at: CGPoint(x: c.x - ls.width / 2, y: c.y - ls.height / 2))
        NSGraphicsContext.restoreGraphicsState()
    }
}

/// The exported image, encoded for the clipboard.
struct EncodedImage: @unchecked Sendable {
    let png: Data
    let tiff: Data?
}

/// One export: the flattened image (made on the main actor) and its
/// encodings, which run off the main actor. The PNG starts right away; the
/// TIFF only when Copy or Send first asks for it. Copy, Send and the crop
/// toggle share both until the drawing changes.
@MainActor
final class ExportEntry {
    let image: CGImage
    let png: Task<Data?, Never>
    private var tiff: Task<Data?, Never>?

    init(image: CGImage) {
        self.image = image
        let box = ImageBox(image)
        png = Task.detached(priority: .userInitiated) { Exporter.png(box.image) }
    }

    var tiffStarted: Bool { tiff != nil }

    /// PNG + TIFF for the clipboard.
    func encoded() async -> EncodedImage? {
        let tiffTask: Task<Data?, Never>
        if let tiff { tiffTask = tiff } else {
            let box = ImageBox(image)
            tiffTask = Task.detached(priority: .userInitiated) { Exporter.tiff(box.image) }
            tiff = tiffTask
        }
        guard let png = await png.value else { return nil }
        return EncodedImage(png: png, tiff: await tiffTask.value)
    }
}

/// Flattens background + ink into one image, optionally cropped to the drawing.
@MainActor
enum Exporter {
    static let maxPixels: CGFloat = 1_500_000
    static let maxSide: CGFloat = 2000
    static let pad: CGFloat = 48

    static func image(from model: DrawingModel, crop: Bool) -> CGImage? {
        let W = model.viewSize.width, H = model.viewSize.height
        guard W > 0, H > 0 else { return nil }
        var area = CGRect(x: 0, y: 0, width: W, height: H)
        if crop, let b = bounds(of: model) {
            var x0 = max(0, b.minX - pad), y0 = max(0, b.minY - pad)
            var x1 = min(W, b.maxX + pad), y1 = min(H, b.maxY + pad)
            if x1 - x0 < 360 { let g = (360 - (x1 - x0)) / 2; x0 = max(0, x0 - g); x1 = min(W, x1 + g) }
            if y1 - y0 < 240 { let g = (240 - (y1 - y0)) / 2; y0 = max(0, y0 - g); y1 = min(H, y1 + g) }
            area = CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
        }
        var scale = model.backingScale
        if area.width * area.height * scale * scale > maxPixels { scale = sqrt(maxPixels / (area.width * area.height)) }
        if max(area.width, area.height) * scale > maxSide { scale = maxSide / max(area.width, area.height) }
        let pw = max(1, Int((area.width * scale).rounded())), ph = max(1, Int((area.height * scale).rounded()))

        guard let ctx = CGContext(data: nil, width: pw, height: ph, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        // Flip to y-down, then map view points into the crop.
        ctx.translateBy(x: 0, y: CGFloat(ph))
        ctx.scaleBy(x: 1, y: -1)
        ctx.scaleBy(x: scale, y: scale)
        ctx.translateBy(x: -area.minX, y: -area.minY)
        Renderer.drawBackground(model.background, screenshot: model.screenshot, size: model.viewSize, in: ctx)
        Renderer.drawInk(model.strokes, live: nil, numbers: model.showNumbers, size: model.viewSize, in: ctx)
        return ctx.makeImage()
    }

    static func bounds(of model: DrawingModel) -> CGRect? {
        let list = model.strokes
        guard !list.isEmpty else { return nil }
        var x0 = CGFloat.infinity, y0 = CGFloat.infinity, x1 = -CGFloat.infinity, y1 = -CGFloat.infinity
        for s in list {
            for p in s.points { x0 = min(x0, p.x); y0 = min(y0, p.y); x1 = max(x1, p.x); y1 = max(y1, p.y) }
        }
        if model.showNumbers {
            let r = Geometry.badgeRadius + 4
            for c in Geometry.badgePositions(list, in: model.viewSize) {
                x0 = min(x0, c.x - r); y0 = min(y0, c.y - r); x1 = max(x1, c.x + r); y1 = max(y1, c.y + r)
            }
        }
        return CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
    }

    /// The image for the current drawing, built once per change of the ink,
    /// background or numbers; its PNG encode starts in the background right
    /// away and is reused by Copy and Send.
    static func export(_ model: DrawingModel, crop: Bool) -> ExportEntry? {
        if model.exportRevision != model.inkRevision {
            model.exportCache = [:]
            model.exportRevision = model.inkRevision
        }
        if let hit = model.exportCache[crop] { return hit }
        guard let img = image(from: model, crop: crop) else { return nil }
        let entry = ExportEntry(image: img)
        model.exportCache[crop] = entry
        return entry
    }

    nonisolated static func png(_ image: CGImage) -> Data? { data(image, type: .png) }
    nonisolated static func tiff(_ image: CGImage) -> Data? { data(image, type: .tiff) }

    nonisolated private static func data(_ image: CGImage, type: UTType) -> Data? {
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return out as Data
    }
}

/// CGImage is immutable; this carries one into the encoding task.
private struct ImageBox: @unchecked Sendable {
    let image: CGImage
    init(_ image: CGImage) { self.image = image }
}

// The D2C logo: an orange swirl, one and a third turns that tighten inward,
// like circling something on a whiteboard. One definition, every output:
//
//   swift make_icon.swift iconset <out.iconset>   Mac app icon (on a board-white tile)
//   swift make_icon.swift chrome <dir>            Chrome icons 16/32/48/128 (swirl only)
//   swift make_icon.swift svg <file.svg>          Vector mark for web pages
import AppKit

let ORANGE = CGColor(srgbRed: 0xD9 / 255.0, green: 0x62 / 255.0, blue: 0x2B / 255.0, alpha: 1)
let BOARD = CGColor(srgbRed: 0xFB / 255.0, green: 0xFB / 255.0, blue: 0xF9 / 255.0, alpha: 1)

// A logarithmic spiral. Angles are counter-clockwise as you look at it; it starts
// near the top, sweeps left and around, then curls in and stops just left of centre.
let startDeg = 80.0, sweepDeg = 480.0, endRatio = 0.34
let b = log(1 / endRatio) / (sweepDeg * .pi / 180)
let strokeRatio = 0.2 // stroke width as a share of the outer radius

/// Spiral points for outer radius 1 around (0,0), y pointing down.
func spiral(steps: Int = 240) -> [CGPoint] {
    (0...steps).map { i in
        let t = Double(i) / Double(steps) * sweepDeg * .pi / 180
        let phi = startDeg * .pi / 180 + t, r = exp(-b * t)
        return CGPoint(x: r * cos(phi), y: -r * sin(phi))
    }
}

/// Fit the spiral (with its stroke) into `box`; returns points and the stroke width.
func fitted(in box: CGRect, minStroke: CGFloat = 0) -> ([CGPoint], CGFloat) {
    let pts = spiral()
    let pad = strokeRatio / 2
    let minX = pts.map(\.x).min()! - pad, maxX = pts.map(\.x).max()! + pad
    let minY = pts.map(\.y).min()! - pad, maxY = pts.map(\.y).max()! + pad
    let scale = min(box.width / (maxX - minX), box.height / (maxY - minY))
    let ox = box.midX - (minX + maxX) / 2 * scale, oy = box.midY - (minY + maxY) / 2 * scale
    return (pts.map { CGPoint(x: ox + $0.x * scale, y: oy + $0.y * scale) }, max(minStroke, strokeRatio * scale))
}

func png(_ size: Int, tile: Bool) -> Data? {
    guard let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpace(name: CGColorSpace.sRGB)!,
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    let s = CGFloat(size)
    // Flip so y points down, like the spiral's coordinates.
    ctx.translateBy(x: 0, y: s); ctx.scaleBy(x: 1, y: -1)
    let box: CGRect
    if tile {
        // macOS icon grid: the tile sits inside a ~10% margin, with a soft shadow.
        let t = CGRect(x: s * 0.1, y: s * 0.1, width: s * 0.8, height: s * 0.8)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: s * 0.012), blur: s * 0.03, color: CGColor(gray: 0, alpha: 0.28))
        ctx.addPath(CGPath(roundedRect: t, cornerWidth: s * 0.18, cornerHeight: s * 0.18, transform: nil))
        ctx.setFillColor(BOARD)
        ctx.fillPath()
        ctx.restoreGState()
        box = t.insetBy(dx: s * 0.15, dy: s * 0.15)
    } else {
        // Chrome: artwork fills the square, with a little room at small sizes.
        box = CGRect(x: 0, y: 0, width: s, height: s).insetBy(dx: s * 0.06, dy: s * 0.06)
    }
    let (pts, w) = fitted(in: box, minStroke: size <= 16 ? 2.1 : 0)
    ctx.setStrokeColor(ORANGE)
    ctx.setLineWidth(w)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    ctx.addLines(between: pts)
    ctx.strokePath()
    guard let img = ctx.makeImage() else { return nil }
    return NSBitmapImageRep(cgImage: img).representation(using: .png, properties: [:])
}

let args = CommandLine.arguments
let mode = args.count > 1 ? args[1] : "iconset"
let out = args.count > 2 ? args[2] : "AppIcon.iconset"

switch mode {
case "chrome":
    try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
    for size in [16, 32, 48, 128] {
        try? png(size, tile: false)?.write(to: URL(fileURLWithPath: out).appendingPathComponent("icon\(size).png"))
    }
case "svg":
    let (pts, w) = fitted(in: CGRect(x: 0, y: 0, width: 100, height: 100))
    let d = pts.enumerated().map { i, p in (i == 0 ? "M" : "L") + String(format: "%.2f %.2f", p.x, p.y) }.joined(separator: " ")
    let svg = """
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><path d="\(d)" stroke="#D9622B" stroke-width="\(String(format: "%.2f", w))" stroke-linecap="round" stroke-linejoin="round"/></svg>

    """
    try? svg.write(toFile: out, atomically: true, encoding: .utf8)
default:
    try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
    for base in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            let name = scale == 1 ? "icon_\(base)x\(base).png" : "icon_\(base)x\(base)@2x.png"
            try? png(base * scale, tile: true)?.write(to: URL(fileURLWithPath: out).appendingPathComponent(name))
        }
    }
}
print("wrote \(out)")

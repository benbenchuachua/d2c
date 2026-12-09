import AppKit

enum Tool: String, CaseIterable {
    case pen, highlighter, arrow, rect, eraser

    var width: CGFloat {
        switch self {
        case .pen, .arrow: return 4
        case .highlighter: return 20
        case .rect: return 3.5
        case .eraser: return 0
        }
    }
    var alpha: CGFloat { self == .highlighter ? 0.32 : 1 }
    var isTwoPoint: Bool { self == .arrow || self == .rect }
}

enum Background: String, CaseIterable {
    case screen, white, grid, dots
    var label: String {
        switch self {
        case .screen: return "Screen"
        case .white: return "Blank"
        case .grid: return "Grid"
        case .dots: return "Dots"
        }
    }
}

enum Palette {
    /// Marker inks. Keys 1-4 pick them in this order.
    static let colors: [NSColor] = [
        NSColor(srgbRed: 0.851, green: 0.227, blue: 0.227, alpha: 1), // red    #D93A3A
        NSColor(srgbRed: 0.184, green: 0.357, blue: 0.827, alpha: 1), // blue   #2F5BD3
        NSColor(srgbRed: 0.137, green: 0.518, blue: 0.353, alpha: 1), // green  #23845A
        NSColor(srgbRed: 0.110, green: 0.125, blue: 0.141, alpha: 1)  // black  #1C2024
    ]
    static let names = ["red", "blue", "green", "black"]
    /// Face of a highlighter stroke's badge. Badges are in the image Claude
    /// receives, so this stays put when the overlay chrome changes (see Ledge).
    static let graphite = NSColor(srgbRed: 0.169, green: 0.176, blue: 0.192, alpha: 1) // #2B2D31
    /// Whiteboard white, for the blank board.
    static let board = NSColor(srgbRed: 0.984, green: 0.984, blue: 0.976, alpha: 1) // #FBFBF9
    /// Dot grid on the blank board.
    static let dots = NSColor(srgbRed: 0.839, green: 0.843, blue: 0.827, alpha: 1) // #D6D7D3
}

/// Mic level for the listening bars, fed from the speech tap's RMS. Kept out
/// of DrawingModel so 40 updates a second redraw only the bars.
@MainActor
final class LevelMeter: ObservableObject {
    /// Newest first: the bars read a short history so they ripple.
    @Published private(set) var history: [Double] = [0, 0, 0, 0]
    private var smooth = 0.0

    func feed(rms: Float) {
        let db = 20 * log10(Double(max(rms, 0.000_001)))
        let x = max(0, min(1, (db + 52) / 38)) // about -52 dB (room) to -14 dB (close voice)
        smooth += (x - smooth) * (x > smooth ? 0.55 : 0.2) // quick to rise, slow to fall
        history = [smooth] + history.prefix(3)
    }

    func set(_ levels: [Double]) { history = levels }

    func reset() {
        smooth = 0
        if history != [0, 0, 0, 0] { history = [0, 0, 0, 0] }
    }
}

struct InkPoint {
    var x: CGFloat
    var y: CGFloat
    var pressure: CGFloat
    var cg: CGPoint { CGPoint(x: x, y: y) }
}

struct Stroke: Identifiable {
    let id: Int
    var tool: Tool
    var color: NSColor
    var width: CGFloat
    var alpha: CGFloat
    var usesPressure: Bool
    var points: [InkPoint]
}

enum TranscriptPart {
    case text(String)
    case mark(Int)
}

@MainActor
final class DrawingModel: ObservableObject {
    // Tools
    @Published var tool: Tool = .pen
    @Published var colorIndex = 0
    @Published var showNumbers = true { didSet { inkRevision += 1; redraw?() } }
    @Published var background: Background = .white { didSet { inkRevision += 1 } }

    // Strokes, with an undo history of whole stroke lists.
    @Published private(set) var history: [[Stroke]] = [[]]
    @Published private(set) var historyIndex = 0
    var live: Stroke?
    var erasing: [Stroke]?

    // Speech
    @Published var listening = false
    let meter = LevelMeter()
    @Published private(set) var parts: [TranscriptPart] = []
    @Published private(set) var liveText = ""
    private var pendingMarks: [(id: Int, offset: Int)] = []

    // Preview
    @Published var previewOpen = false
    @Published var draftText = ""
    @Published var cropToDrawing = true
    @Published var previewImage: CGImage?
    @Published var sendTarget = UserDefaults.standard.string(forKey: "sendTarget") ?? SendTarget.app.rawValue {
        didSet { UserDefaults.standard.set(sendTarget, forKey: "sendTarget") }
    }

    @Published var toast: String?
    @Published var toastIsError = false

    /// True while ink is going down: the tray sinks out of the way.
    @Published var inking = false
    /// The shortcut cheatsheet above the tray.
    @Published var keysOpen = false
    /// Copy button feedback on the review sheet: nil, copied, or failed.
    @Published var copied: Bool?

    var screenshot: CGImage?
    var viewSize: CGSize = .zero
    var backingScale: CGFloat = 2
    var safeTop: CGFloat = 0
    /// Redraw everything (committed ink changed).
    var redraw: (() -> Void)?
    /// Redraw only part of the live stroke layer.
    var redrawLive: ((CGRect) -> Void)?
    /// Redraw only the committed layer (the eraser leaves the live stroke alone).
    var redrawCommitted: (() -> Void)?
    /// Badge spots for the committed strokes, reused while drawing.
    var placedBadges: [CGPoint] = []
    /// Bumped whenever something that shows in the exported image changes.
    private(set) var inkRevision = 0
    /// Exported image + its PNG, per crop setting, valid for `exportRevision`.
    var exportCache: [Bool: ExportEntry] = [:]
    var exportRevision = -1
    private var nextId = 1

    var strokes: [Stroke] { erasing ?? history[historyIndex] }
    var canUndo: Bool { historyIndex > 0 }
    var canRedo: Bool { historyIndex < history.count - 1 }
    var color: NSColor { Palette.colors[colorIndex] }

    func reset(screenshot: CGImage?, size: CGSize, scale: CGFloat, safeTop: CGFloat) {
        self.screenshot = screenshot
        viewSize = size
        backingScale = scale
        self.safeTop = safeTop
        background = screenshot == nil ? .white : .screen
        history = [[]]
        historyIndex = 0
        live = nil
        erasing = nil
        parts = []
        liveText = ""
        pendingMarks = []
        listening = false
        meter.reset()
        previewOpen = false
        draftText = ""
        previewImage = nil
        toast = nil
        inking = false
        keysOpen = false
        copied = nil
        sendTarget = UserDefaults.standard.string(forKey: "sendTarget") ?? SendTarget.app.rawValue
        placedBadges = []
        exportCache = [:]
        inkRevision += 1
    }

    /// The overlay closed: drop the screenshot, ink, words and preview so
    /// nothing from the session stays in memory. Send has already taken the
    /// image and text it needs.
    func clear() {
        reset(screenshot: nil, size: viewSize, scale: backingScale, safeTop: safeTop)
    }

    func cycleBackground() {
        let options = Background.allCases.filter { $0 != .screen || screenshot != nil }
        let i = options.firstIndex(of: background) ?? 0
        background = options[(i + 1) % options.count]
    }

    // MARK: History

    private func commit(_ list: [Stroke]) {
        history = Array(history[0...historyIndex]) + [list]
        historyIndex += 1
        inkRevision += 1
        redraw?()
    }

    func undo() {
        guard canUndo else { return }
        historyIndex -= 1
        inkRevision += 1
        redraw?()
    }

    func redo() {
        guard canRedo else { return }
        historyIndex += 1
        inkRevision += 1
        redraw?()
    }

    // MARK: Pointer input

    func begin(_ p: InkPoint, tablet: Bool) {
        inking = true
        if keysOpen { keysOpen = false }
        if tool == .eraser {
            erasing = history[historyIndex]
            erase(at: p)
            return
        }
        let s = Stroke(id: nextId, tool: tool, color: color, width: tool.width, alpha: tool.alpha,
                       usesPressure: tablet, points: [p])
        nextId += 1
        live = s
        markSpeech(s.id)
        redrawLive?(CGRect(x: p.x, y: p.y, width: 0, height: 0).insetBy(dx: -40, dy: -40))
    }

    func extend(_ p: InkPoint) {
        if erasing != nil {
            erase(at: p)
            return
        }
        guard let s = live else { return }
        // Mutate in place. Copying the stroke out and back would copy every
        // point on every mouse move.
        if s.tool.isTwoPoint {
            let a = s.points[0]
            let old = s.points.count > 1 ? s.points[1] : a
            if s.points.count == 1 { live!.points.append(p) } else { live!.points[1] = p }
            // Box, arrow and the badge can all move: redraw what the shape covers.
            let x0 = min(a.x, old.x, p.x), y0 = min(a.y, old.y, p.y)
            let r = CGRect(x: x0, y: y0, width: max(a.x, old.x, p.x) - x0, height: max(a.y, old.y, p.y) - y0)
            redrawLive?(r.insetBy(dx: -40, dy: -40))
        } else if let last = s.points.last, hypot(p.x - last.x, p.y - last.y) >= 1 {
            live!.points.append(p)
            // The smoothed curve only changes around the last three points.
            let n = live!.points.count
            var x0 = p.x, y0 = p.y, x1 = p.x, y1 = p.y
            for q in live!.points[max(0, n - 3)..<n] {
                x0 = min(x0, q.x); y0 = min(y0, q.y); x1 = max(x1, q.x); y1 = max(y1, q.y)
            }
            let r = CGRect(x: x0, y: y0, width: x1 - x0, height: y1 - y0)
            redrawLive?(r.insetBy(dx: -(s.width * 1.2 + 4), dy: -(s.width * 1.2 + 4)))
        }
    }

    func end() {
        inking = false
        if let working = erasing {
            erasing = nil
            if working.count != history[historyIndex].count { commit(working) } else { redraw?() }
            return
        }
        guard let s = live else { return }
        live = nil
        if s.tool.isTwoPoint {
            guard s.points.count == 2,
                  hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y) >= 6 else {
                unmark(s.id)
                redraw?()
                return
            }
        }
        commit(history[historyIndex] + [s])
    }

    private func erase(at p: InkPoint) {
        guard let working = erasing else { return }
        let keep = working.filter { !Geometry.hit($0, p) }
        if keep.count != working.count {
            erasing = keep
            inkRevision += 1
            (redrawCommitted ?? redraw)?() // only committed ink changed
        }
    }

    // MARK: Speech ↔ strokes

    /// A stroke started: tie it to the words being spoken right now.
    private func markSpeech(_ id: Int) {
        guard listening else { return }
        if liveText.trimmingCharacters(in: .whitespaces).isEmpty {
            parts.append(.mark(id))
        } else {
            pendingMarks.append((id, liveText.count))
        }
    }

    private func unmark(_ id: Int) {
        parts.removeAll { if case .mark(let m) = $0 { return m == id } else { return false } }
        pendingMarks.removeAll { $0.id == id }
    }

    func updateLive(_ text: String) {
        liveText = text
    }

    /// The recognizer finished a session: fold its words and marks into the transcript.
    func commitLive() {
        let text = liveText.trimmingCharacters(in: .whitespacesAndNewlines)
        let marks = pendingMarks.sorted { $0.offset < $1.offset }
        pendingMarks = []
        liveText = ""
        guard !text.isEmpty else {
            parts += marks.map { .mark($0.id) }
            return
        }
        let chars = Array(text)
        var cursor = 0
        for m in marks {
            var at = min(m.offset, chars.count)
            while at < chars.count && (chars[at].isLetter || chars[at].isNumber || "'’-".contains(chars[at])) {
                at += 1 // end of the word, before any punctuation
            }
            if at > cursor { parts.append(.text(String(chars[cursor..<at]))) }
            parts.append(.mark(m.id))
            cursor = at
        }
        if cursor < chars.count { parts.append(.text(String(chars[cursor...]))) }
    }

    var displayNumbers: [Int: Int] {
        var map: [Int: Int] = [:]
        for (i, s) in strokes.enumerated() { map[s.id] = i + 1 }
        return map
    }

    /// Transcript with [n] references to the numbered marks.
    func transcript() -> String {
        let nums = displayNumbers
        var out = ""
        func add(_ piece: String) {
            if !out.isEmpty && !(out.last?.isWhitespace ?? true) { out += " " }
            out += piece
        }
        for p in parts {
            switch p {
            case .text(let t): add(t.trimmingCharacters(in: .whitespaces))
            case .mark(let id): if showNumbers, let n = nums[id] { add("[\(n)]") }
            }
        }
        return out.replacingOccurrences(of: #"\s+([,.!?])"#, with: "$1", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var hasWords: Bool {
        !liveText.isEmpty || parts.contains { if case .text = $0 { return true } else { return false } }
    }
}

enum Geometry {
    static func hit(_ s: Stroke, _ p: InkPoint) -> Bool {
        let tol = max(10, s.width / 2 + 6)
        let pts = s.points // no copy: points are read in place
        let q = p.cg
        if s.tool == .rect, pts.count == 2 {
            let r = CGRect(x: min(pts[0].x, pts[1].x), y: min(pts[0].y, pts[1].y),
                           width: abs(pts[1].x - pts[0].x), height: abs(pts[1].y - pts[0].y))
            let corners = [CGPoint(x: r.minX, y: r.minY), CGPoint(x: r.maxX, y: r.minY),
                           CGPoint(x: r.maxX, y: r.maxY), CGPoint(x: r.minX, y: r.maxY)]
            return (0..<4).contains { distance(q, corners[$0], corners[($0 + 1) % 4]) <= tol }
        }
        if pts.count == 1 { return hypot(q.x - pts[0].x, q.y - pts[0].y) <= tol }
        for i in 1..<pts.count where distance(q, pts[i - 1].cg, pts[i].cg) <= tol { return true }
        return false
    }

    static func distance(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint) -> CGFloat {
        let dx = b.x - a.x, dy = b.y - a.y
        let len2 = dx * dx + dy * dy
        var t = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0
        t = max(0, min(1, t))
        return hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
    }

    static let badgeRadius: CGFloat = 11

    /// Places a badge near the start of its stroke. When two strokes start in
    /// the same spot (a box redrawn from its corner), later badges step outward
    /// so no number hides another.
    static func placeBadge(_ s: Stroke, avoiding placed: [CGPoint], in size: CGSize) -> CGPoint {
        let r = badgeRadius, gap = r * 2 + 3
        func cx(_ x: CGFloat) -> CGFloat { max(r + 2, min(size.width - r - 2, x)) }
        func cy(_ y: CGFloat) -> CGFloat { max(r + 2, min(size.height - r - 2, y)) }
        let a = badgeAnchor(s)
        let bx = a.x - 14, by = a.y - 14
        for ring in 0...5 {
            let steps = ring == 0 ? 1 : 8
            for k in 0..<steps {
                let ang = CGFloat.pi + CGFloat(k) / CGFloat(steps) * 2 * .pi
                let p = CGPoint(x: cx(bx + cos(ang) * CGFloat(ring) * gap), y: cy(by + sin(ang) * CGFloat(ring) * gap))
                if placed.allSatisfy({ hypot($0.x - p.x, $0.y - p.y) >= gap }) { return p }
            }
        }
        return CGPoint(x: cx(bx), y: cy(by))
    }

    static func badgePositions(_ list: [Stroke], in size: CGSize) -> [CGPoint] {
        var placed: [CGPoint] = []
        for s in list { placed.append(placeBadge(s, avoiding: placed, in: size)) }
        return placed
    }

    static func badgeAnchor(_ s: Stroke) -> CGPoint {
        let a = s.points[0]
        if s.tool == .rect, s.points.count == 2 {
            let b = s.points[1]
            return CGPoint(x: min(a.x, b.x), y: min(a.y, b.y))
        }
        return CGPoint(x: a.x, y: a.y)
    }
}

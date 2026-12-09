import AppKit
import SwiftUI

/// "Ledge": the shared overlay tokens. The Chrome extension uses the same
/// numbers in px; these are pt. Change both together.
enum Ledge {
    // Colour
    static let graphite = Color(hex: 0x1E1F22)          // tray, sheets, toasts (at 96%)
    static let tooltip = Color(hex: 0x111214)
    static let onGraphite = Color(hex: 0xF4F4F2)        // primary text, selected/hover icons
    static let onGraphite2 = Color(hex: 0xA9ADB4)       // secondary text, keycaps in tooltips
    static let iconIdle = Color(hex: 0xC9CCD1)
    static let board = Color(hex: 0xFBFBF9)
    static let paper = Color.white
    static let imagePane = Color(hex: 0xEEEEEA)
    static let ink = Color(hex: 0x1C2024)
    static let muted = Color(hex: 0x6B6E75)
    static let hairline = Color(hex: 0xE2E2DE)
    static let ghostHover = Color(hex: 0xF4F4F1)
    static let ghostPressed = Color(hex: 0xECECE8)
    static let accent = Color(hex: 0xC2531F)
    static let accentHover = Color(hex: 0xAD4818)
    static let accentPressed = Color(hex: 0x9C4115)
    static let brand = Color(hex: 0xD9622B)             // listening dot only
    static let idleDot = Color(hex: 0xB8BAB5)
    static let success = Color(hex: 0x23845A)
    static let error = Color(hex: 0xB42318)
    static let shadowInk = Color(hex: 0x101113)
    static let backdrop = Color(hex: 0x161719).opacity(0.42)

    // Fill states on graphite
    static let fillHover = Color.white.opacity(0.08)
    static let fillSelected = Color.white.opacity(0.13)
    static let fillPressed = Color.white.opacity(0.18)

    // Type
    static let body = Font.system(size: 13)
    static let label = Font.system(size: 13, weight: .medium)
    static let strong = Font.system(size: 13, weight: .semibold)
    static let title = Font.system(size: 15, weight: .semibold)
    static let keyGlyph = Font.system(size: 11.5, weight: .semibold)
    static let tip = Font.system(size: 12, weight: .medium)

    // Motion: one spring, one ease, one exit.
    static let spring = Animation.spring(response: 0.42, dampingFraction: 0.82)
    static let ease = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.2)
    static let exit = Animation.easeIn(duration: 0.16)
    /// Reduced motion: fades only, at most 120ms.
    static let fade = Animation.easeOut(duration: 0.12)

    static func spring(_ reduce: Bool) -> Animation { reduce ? fade : spring }
    static func ease(_ reduce: Bool) -> Animation { reduce ? fade : ease }
    static func exit(_ reduce: Bool) -> Animation { reduce ? fade : exit }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255,
                  opacity: opacity)
    }
}

extension View {
    /// shadow-float: hairline ring, a close contact shadow and a soft lift.
    func ledgeFloat<S: InsettableShape>(_ shape: S, fill: Color) -> some View {
        background {
            shape.fill(fill)
                .background(shape.inset(by: -1).fill(Ledge.shadowInk.opacity(0.10)))
                .shadow(color: Ledge.shadowInk.opacity(0.10), radius: 2, y: 2)
                .shadow(color: Ledge.shadowInk.opacity(0.22), radius: 16, y: 12)
        }
    }

    /// shadow-sheet: hairline ring and one deep lift.
    func ledgeSheet<S: InsettableShape>(_ shape: S, fill: Color) -> some View {
        background {
            shape.fill(fill)
                .background(shape.inset(by: -1).fill(Ledge.shadowInk.opacity(0.08)))
                .shadow(color: Ledge.shadowInk.opacity(0.32), radius: 32, y: 24)
        }
    }

    /// graphite edge: a 7% inner ring plus a 6% highlight along the top edge.
    func graphiteEdge<S: InsettableShape>(_ shape: S) -> some View {
        overlay {
            ZStack {
                shape.strokeBorder(Color.white.opacity(0.07), lineWidth: 1)
                shape.fill(Color.white.opacity(0.06))
                    .mask {
                        ZStack {
                            shape.fill(Color.black)
                            shape.fill(Color.black).offset(y: 1).blendMode(.destinationOut)
                        }
                        .compositingGroup()
                    }
            }
            .allowsHitTesting(false)
        }
    }
}

/// A keycap: white 10% with a darker bottom lip.
struct Keycap: View {
    let key: String
    var compact = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: compact ? 4 : 5, style: .continuous)
        Text(key)
            .font(Ledge.keyGlyph)
            .foregroundStyle(compact ? Ledge.onGraphite2 : Ledge.onGraphite)
            .monospacedDigit()
            .padding(.horizontal, compact ? 5 : 6)
            .frame(minWidth: compact ? 18 : 22, minHeight: compact ? 18 : 22)
            .background(Color.white.opacity(compact ? 0.08 : 0.10), in: shape)
            .overlay {
                // The dark bottom lip is for full keycaps only (overlay.js .tip .cap has none).
                shape.fill(Color.black.opacity(compact ? 0 : 0.4))
                    .mask {
                        ZStack {
                            shape.fill(Color.black)
                            shape.fill(Color.black).offset(y: -1).blendMode(.destinationOut)
                        }
                        .compositingGroup()
                    }
            }
    }
}

// MARK: - Tooltips

/// Custom tooltips: the first one waits 600ms, then neighbours open at once
/// for 300ms after one closes. Never while ink is going down.
@MainActor
final class TipCenter: ObservableObject {
    struct Tip: Equatable {
        var id: String
        var label: String
        var keys: [String] = []
    }

    @Published private(set) var tip: Tip?
    private var pending: DispatchWorkItem?
    private var pendingId: String?
    private var warmUntil = Date.distantPast
    var suppressed = false { didSet { if suppressed { dismiss() } } }

    init(showing: Tip? = nil) { tip = showing }

    func enter(_ t: Tip) {
        cancelPending()
        guard !suppressed else { return }
        if tip != nil || Date() < warmUntil {
            tip = t
            return
        }
        let work = DispatchWorkItem { [weak self] in
            MainActor.assumeIsolated {
                guard let self, self.pendingId == t.id else { return }
                self.pending = nil
                self.pendingId = nil
                if !self.suppressed { self.tip = t }
            }
        }
        pending = work
        pendingId = t.id
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: work)
    }

    func leave(_ id: String) {
        if pendingId == id { cancelPending() }
        if tip?.id == id { close() }
    }

    func dismiss() {
        cancelPending()
        if tip != nil { close() }
    }

    private func close() {
        tip = nil
        warmUntil = Date().addingTimeInterval(0.3)
    }

    private func cancelPending() {
        pending?.cancel()
        pending = nil
        pendingId = nil
    }
}

struct TipAnchors: PreferenceKey {
    static let defaultValue: [String: Anchor<CGRect>] = [:]
    static func reduce(value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]) {
        value.merge(nextValue()) { $1 }
    }
}

struct TipBubble: View {
    let tip: TipCenter.Tip
    static let height: CGFloat = 26

    var body: some View {
        HStack(spacing: 6) {
            Text(tip.label).font(Ledge.tip).foregroundStyle(Ledge.onGraphite)
            if !tip.keys.isEmpty {
                HStack(spacing: 2) {
                    ForEach(Array(tip.keys.enumerated()), id: \.offset) { _, k in Keycap(key: k, compact: true) }
                }
            }
        }
        .lineLimit(1)
        .fixedSize()
        .padding(.horizontal, 8)
        .frame(height: Self.height)
        .background(Ledge.tooltip, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
        .shadow(color: Ledge.shadowInk.opacity(0.18), radius: 4, y: 2)
    }
}

extension View {
    /// Report hover to the tooltip centre and publish this control's frame.
    func trayTip(_ tip: TipCenter.Tip, _ tips: TipCenter) -> some View {
        self
            .onHover { inside in inside ? tips.enter(tip) : tips.leave(tip.id) }
            .anchorPreference(key: TipAnchors.self, value: .bounds) { [tip.id: $0] }
            .accessibilityLabel(tip.label)
    }
}

// MARK: - Pill cover

/// The status pill steps aside while a tooltip would sit on top of it, like
/// Chrome's `.status.covered`: only when the two overlap horizontally.
struct LedgeFrames: PreferenceKey {
    static let defaultValue: [String: CGRect] = [:]
    static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
        value.merge(nextValue()) { $1 }
    }
}

private struct LedgeCoveredKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var ledgeCovered: Bool {
        get { self[LedgeCoveredKey.self] }
        set { self[LedgeCoveredKey.self] = newValue }
    }
}

final class FrameStore: ObservableObject {
    @Published var frames: [String: CGRect] = [:]
}

/// Put on the stack that holds the pill and the tray.
struct LedgeCover: ViewModifier {
    @ObservedObject var tips: TipCenter
    @StateObject private var store = FrameStore()

    func body(content: Content) -> some View {
        var covered = false
        if tips.tip != nil, let t = store.frames["tip"], let p = store.frames["pill"] {
            covered = t.minX < p.maxX && t.maxX > p.minX
        }
        let store = self.store
        return content
            .environment(\.ledgeCovered, covered)
            .coordinateSpace(name: "ledge")
            .onPreferenceChange(LedgeFrames.self) { frames in
                MainActor.assumeIsolated { if store.frames != frames { store.frames = frames } }
            }
    }
}

extension View {
    /// Publish this view's frame in the ledge stack under `key`.
    func ledgeFrame(_ key: String) -> some View {
        background(GeometryReader { g in
            Color.clear.preference(key: LedgeFrames.self, value: [key: g.frame(in: .named("ledge"))])
        })
    }
}

// MARK: - Icons

/// The tray icons, ported one for one from the `ICON` map in
/// chrome-extension/overlay.js (24-unit viewBox). Stroke them at 1.5 in an
/// 18pt frame with round caps and joins so both apps draw the same glyphs.
struct LedgeIcon: Shape {
    enum Glyph { case pen, highlighter, arrow, rect, eraser, mic, close, keys, screen, white, grid, dots }
    let glyph: Glyph

    func path(in rect: CGRect) -> Path {
        var p = Path()
        func poly(_ pts: [(CGFloat, CGFloat)], close: Bool = false) {
            p.move(to: CGPoint(x: pts[0].0, y: pts[0].1))
            for q in pts.dropFirst() { p.addLine(to: CGPoint(x: q.0, y: q.1)) }
            if close { p.closeSubpath() }
        }
        func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat) {
            p.addRoundedRect(in: CGRect(x: x, y: y, width: w, height: h), cornerSize: CGSize(width: r, height: r))
        }
        func dot(_ x: CGFloat, _ y: CGFloat) { poly([(x, y), (x + 0.01, y)]) } // "h.01": a round cap
        switch glyph {
        case .pen:
            poly([(4, 20), (8, 19), (19, 8), (16, 5), (5, 16), (4, 20)], close: true)
            poly([(14, 6), (17, 9)])
        case .highlighter:
            poly([(9, 15), (5, 19), (11, 19), (12, 18)])
            poly([(8, 13), (14, 4), (20, 8), (14, 17)], close: true)
        case .arrow:
            poly([(5, 19), (19, 5)])
            poly([(10, 5), (19, 5), (19, 14)])
        case .rect:
            box(4, 6, 16, 12, 2)
        case .eraser:
            poly([(7, 20), (18, 20)])
            poly([(4.5, 13.5), (12.5, 5.5), (18.5, 11.5), (10.5, 19.5), (8, 19.5)], close: true)
            poly([(9, 9), (15, 15)])
        case .mic:
            box(9, 3, 6, 11, 3)
            // "M5 11a7 7 0 0014 0": the cup under the capsule.
            p.move(to: CGPoint(x: 5, y: 11))
            p.addArc(center: CGPoint(x: 12, y: 11), radius: 7, startAngle: .degrees(180), endAngle: .degrees(0),
                     clockwise: true)
            poly([(12, 18), (12, 21)])
        case .close:
            poly([(7, 7), (17, 17)])
            poly([(17, 7), (7, 17)])
        case .keys:
            box(3, 6, 18, 12, 2)
            dot(7, 10); dot(11, 10); dot(15, 10)
            poly([(7, 14), (17, 14)])
        case .screen:
            box(3, 4, 18, 13, 2)
            poly([(9, 21), (15, 21)])
            poly([(12, 17), (12, 21)])
        case .white:
            box(4, 4, 16, 16, 2)
        case .grid:
            box(4, 4, 16, 16, 2)
            poly([(4, 12), (20, 12)])
            poly([(12, 4), (12, 20)])
        case .dots:
            box(4, 4, 16, 16, 2)
            dot(9, 9); dot(15, 9); dot(9, 15); dot(15, 15)
        }
        let k = rect.width / 24
        return p.applying(CGAffineTransform(a: k, b: 0, c: 0, d: k, tx: rect.minX, ty: rect.minY))
    }
}

extension LedgeIcon.Glyph {
    /// 18pt, stroke 1.5 (2 in Chrome's 24 viewBox scaled to 18).
    var view: some View {
        LedgeIcon(glyph: self)
            .stroke(style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
            .frame(width: 18, height: 18)
    }
}

// MARK: - Checkbox

/// The crop checkbox, as in overlay.js: paper with a grey border, ink when
/// checked, never the accent. The whole row toggles.
struct InkCheckboxStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        InkCheckboxBody(configuration: configuration)
    }
}

private struct InkCheckboxBody: View {
    let configuration: ToggleStyle.Configuration
    @Environment(\.isEnabled) private var enabled

    var body: some View {
        let on = configuration.isOn
        let shape = RoundedRectangle(cornerRadius: 4, style: .continuous)
        Button { configuration.isOn.toggle() } label: {
            HStack(spacing: 8) {
                ZStack {
                    shape.fill(on ? Ledge.ink : Ledge.paper)
                    shape.strokeBorder(on ? Ledge.ink : Color(hex: 0xB9BBB6), lineWidth: 1)
                    Path { c in
                        c.move(to: CGPoint(x: 4.4, y: 8.2))
                        c.addLine(to: CGPoint(x: 6.8, y: 10.6))
                        c.addLine(to: CGPoint(x: 11.6, y: 5.8))
                    }
                    .stroke(Color.white, style: StrokeStyle(lineWidth: 2, lineCap: .square, lineJoin: .miter))
                    .opacity(on ? 1 : 0)
                }
                .frame(width: 16, height: 16)
                .opacity(enabled ? 1 : 0.5)
                configuration.label
                    .foregroundStyle(enabled ? Ledge.ink : Ledge.muted)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .animation(Ledge.ease, value: on)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

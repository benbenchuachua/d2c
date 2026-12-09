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
            .padding(.horizontal, compact ? 4 : 6)
            .frame(minWidth: compact ? 16 : 22, minHeight: compact ? 16 : 22)
            .background(Color.white.opacity(compact ? 0.08 : 0.10), in: shape)
            .overlay {
                shape.fill(Color.black.opacity(0.4))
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

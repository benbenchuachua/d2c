import AppKit
import SwiftUI

struct OverlayActions {
    var done: () -> Void
    var cancel: () -> Void
    var toggleMic: () -> Void
    var send: () -> Void
    var copyImage: () -> Void
    var closePreview: () -> Void
    var toggleKeys: () -> Void = {}
}

/// View-local flags. SwiftUI's @State is a macro the Command Line Tools
/// can't expand, so small observable objects stand in for it.
final class Flags: ObservableObject {
    @Published var on = false
    @Published var tray = false
    @Published var pill = false
}

/// Ledge: every control sits on one floating graphite bar at the bottom,
/// with a quiet status pill above it. Tokens live in Ledge.swift.
struct OverlayView: View {
    @ObservedObject var model: DrawingModel
    let actions: OverlayActions
    @StateObject private var tips = TipCenter()
    @StateObject private var entrance = Flags()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            backgroundLayer
            CanvasRepresentable(model: model)
            // A thin frame so you can tell the overlay is up.
            Rectangle()
                .strokeBorder(Ledge.graphite.opacity(0.42), lineWidth: 3)
                .overlay(Rectangle().strokeBorder(Color.white.opacity(0.55), lineWidth: 1))
                .allowsHitTesting(false)

            VStack(spacing: 10) {
                Spacer()
                if let toast = model.toast {
                    ToastView(text: toast, error: model.toastIsError)
                        .id(toast)
                        .transition(sheetTransition)
                }
                Group {
                    if model.keysOpen {
                        KeysSheet()
                            .transition(sheetTransition)
                    } else {
                        StatusPill(model: model, reduceMotion: reduceMotion)
                            .opacity(model.inking ? 0.55 : 1)
                            .animation(inkAnimation, value: model.inking)
                            .transition(.opacity)
                    }
                }
                .opacity(entrance.pill ? 1 : 0)
                .offset(y: entrance.pill || reduceMotion ? 0 : 16)
                Tray(model: model, actions: actions, tips: tips)
                    .opacity(model.inking ? 0.16 : 1)
                    .offset(y: model.inking && !reduceMotion ? 12 : 0)
                    .allowsHitTesting(!model.inking)
                    .animation(inkAnimation, value: model.inking)
                    .opacity(entrance.tray ? 1 : 0)
                    .offset(y: entrance.tray || reduceMotion ? 0 : 16)
            }
            .padding(.bottom, 20)
            .modifier(LedgeCover(tips: tips))
            .animation(model.keysOpen ? Ledge.spring(reduceMotion) : Ledge.exit(reduceMotion), value: model.keysOpen)
            .animation(model.toast != nil ? Ledge.spring(reduceMotion) : Ledge.exit(reduceMotion), value: model.toast)
            .opacity(model.previewOpen ? 0 : 1)
            .animation(Ledge.ease(reduceMotion), value: model.previewOpen)

            if model.previewOpen {
                Ledge.backdrop
                    .ignoresSafeArea()
                    .onTapGesture(perform: actions.closePreview)
                    .transition(.opacity.animation(reduceMotion ? Ledge.fade : .easeOut(duration: 0.2)))
                PreviewSheet(model: model, actions: actions)
                    .transition(sheetTransition)
            }
        }
        .animation(model.previewOpen ? Ledge.spring(reduceMotion) : Ledge.exit(reduceMotion), value: model.previewOpen)
        .ignoresSafeArea()
        .environment(\.colorScheme, .light)
        .onChange(of: model.inking) { _, inking in tips.suppressed = inking }
        .onAppear {
            withAnimation(Ledge.spring(reduceMotion)) { entrance.tray = true }
            withAnimation(Ledge.spring(reduceMotion).delay(0.04)) { entrance.pill = true }
        }
    }

    /// Down fast and out of the way; back up on the spring.
    private var inkAnimation: Animation {
        if reduceMotion { return Ledge.fade }
        return model.inking ? .easeOut(duration: 0.16) : Ledge.spring
    }

    /// Sheets: scale .98 to 1, rise 8, fade. Reduced motion: fade only.
    private var sheetTransition: AnyTransition {
        reduceMotion ? .opacity
            : .asymmetric(insertion: .opacity.combined(with: .scale(scale: 0.98, anchor: .bottom))
                            .combined(with: .offset(y: 8)),
                          removal: .opacity)
    }

    @ViewBuilder private var backgroundLayer: some View {
        if model.background == .screen, let shot = model.screenshot {
            Image(decorative: shot, scale: 1)
                .resizable()
                .interpolation(.high)
        } else {
            PatternRepresentable(background: model.background)
        }
    }
}

// MARK: - Tray

struct Tray: View {
    @ObservedObject var model: DrawingModel
    let actions: OverlayActions
    @ObservedObject var tips: TipCenter
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private let shape = RoundedRectangle(cornerRadius: 18, style: .continuous)

    var body: some View {
        HStack(spacing: 0) {
            HStack(spacing: 2) {
                ForEach(0..<Palette.colors.count, id: \.self) { i in marker(i) }
            }
            .padding(.horizontal, 2)
            separator
            HStack(spacing: 2) {
                tool(.pen, .pen, "Pen", "P")
                tool(.highlighter, .highlighter, "Highlighter", "H")
                tool(.arrow, .arrow, "Arrow", "A")
                tool(.rect, .rect, "Box", "B")
                tool(.eraser, .eraser, "Eraser", "E")
            }
            separator
            HStack(spacing: 2) {
                // Live is the outline mic on the accent fill.
                icon(.mic,
                     .init(id: "mic", label: model.listening ? "Stop talking" : "Talk",
                           keys: [model.listening ? "M" : "Space"]),
                     selected: model.listening, live: model.listening, action: actions.toggleMic)
                icon(backgroundGlyph, .init(id: "bg", label: "Whiteboard: \(model.background.label)", keys: ["G"])) {
                    model.cycleBackground()
                }
                icon(.keys, .init(id: "keys", label: "Shortcuts", keys: ["?"]),
                     selected: model.keysOpen, action: actions.toggleKeys)
                // Leaving should never be a guess: the close button says its key.
                Button {
                    tips.dismiss()
                    actions.cancel()
                } label: {
                    HStack(spacing: 6) {
                        LedgeIcon.Glyph.close.view
                        Keycap(key: "Esc")
                    }
                    .padding(.leading, 10).padding(.trailing, 7)
                }
                .buttonStyle(TrayIconStyle(wide: true))
                .trayTip(.init(id: "close", label: "Close D2C"), tips)
            }
            Button {
                tips.dismiss()
                actions.done()
            } label: {
                HStack(spacing: 6) {
                    Text("Review")
                    Text("↵").opacity(0.75)
                }
            }
            .buttonStyle(TrayPrimaryStyle())
            .padding(.leading, 8)
            .trayTip(.init(id: "review", label: "Review", keys: ["↵"]), tips)
        }
        .padding(8)
        .frame(height: 52)
        .ledgeFloat(shape, fill: Ledge.graphite.opacity(reduceTransparency ? 1 : 0.96))
        .graphiteEdge(shape)
        .font(Ledge.body)
        .foregroundStyle(Ledge.iconIdle)
        .overlayPreferenceValue(TipAnchors.self) { anchors in
            GeometryReader { proxy in
                if let tip = tips.tip, let anchor = anchors[tip.id] {
                    let r = proxy[anchor]
                    TipBubble(tip: tip)
                        .ledgeFrame("tip")
                        .position(x: r.midX, y: -10 - TipBubble.height / 2)
                        .id(tip.id)
                        .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: 2)))
                }
            }
            .allowsHitTesting(false)
            .animation(reduceMotion ? Ledge.fade : .easeOut(duration: 0.14), value: tips.tip)
        }
    }

    private var backgroundGlyph: LedgeIcon.Glyph {
        switch model.background {
        case .screen: return .screen
        case .white: return .white
        case .grid: return .grid
        case .dots: return .dots
        }
    }

    private var separator: some View {
        Rectangle().fill(Color.white.opacity(0.10)).frame(width: 1, height: 20).padding(.horizontal, 6)
    }

    /// Marker pens on the ledge. The chosen one lifts, with a small dot under
    /// it like the Dock's "this one".
    private func marker(_ i: Int) -> some View {
        let selected = model.colorIndex == i && model.tool != .eraser
        let pen = UnevenRoundedRectangle(topLeadingRadius: 4, bottomLeadingRadius: 3,
                                         bottomTrailingRadius: 3, topTrailingRadius: 4, style: .continuous)
        let name = Palette.names[i].capitalized
        return Button {
            tips.dismiss()
            model.colorIndex = i
            if model.tool == .eraser { model.tool = .pen }
        } label: {
            ZStack {
                pen.fill(Color(nsColor: Palette.colors[i]))
                    .overlay(alignment: .bottom) { Rectangle().fill(Color.black.opacity(0.2)).frame(height: 6) }
                    .overlay(alignment: .top) { Rectangle().fill(Color.white.opacity(0.2)).frame(height: 1) }
                    .overlay { if !selected { Color.black.opacity(0.1) } } // brightness 90%
                    .clipShape(pen)
                    .overlay { if i == 3 { pen.strokeBorder(Color.white.opacity(0.18), lineWidth: 1) } }
                    .frame(width: 14, height: 28)
                    .offset(y: selected ? -6 : 3)
                Circle()
                    .fill(Ledge.onGraphite)
                    .frame(width: 4, height: 4)
                    .offset(y: 14 + 5)
                    .opacity(selected ? 1 : 0)
                    .scaleEffect(selected || reduceMotion ? 1 : 0.4)
            }
            .frame(width: 22, height: 36)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .animation(Ledge.spring(reduceMotion), value: selected)
        .trayTip(.init(id: "marker\(i)", label: "\(name) marker", keys: ["\(i + 1)"]), tips)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func tool(_ t: Tool, _ glyph: LedgeIcon.Glyph, _ label: String, _ key: String) -> some View {
        icon(glyph, .init(id: t.rawValue, label: label, keys: [key]), selected: model.tool == t) { model.tool = t }
    }

    private func icon(_ glyph: LedgeIcon.Glyph, _ tip: TipCenter.Tip, selected: Bool = false, live: Bool = false,
                      action: @escaping () -> Void) -> some View {
        Button {
            tips.dismiss()
            action()
        } label: {
            glyph.view
        }
        .buttonStyle(TrayIconStyle(selected: selected, live: live))
        .trayTip(tip, tips)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// 36pt icon button on graphite: hover 8%, selected 13%, pressed 18%.
struct TrayIconStyle: ButtonStyle {
    var selected = false
    var live = false
    var wide = false
    func makeBody(configuration: Configuration) -> some View {
        TrayIconBody(configuration: configuration, selected: selected, live: live, wide: wide)
    }
}

private struct TrayIconBody: View {
    let configuration: ButtonStyle.Configuration
    let selected: Bool
    let live: Bool
    let wide: Bool
    @StateObject private var hover = Flags()

    var body: some View {
        let pressed = configuration.isPressed
        let hovered = hover.on
        let fill: Color = live ? (pressed ? Ledge.accentPressed : hovered ? Ledge.accentHover : Ledge.accent)
            : pressed ? Ledge.fillPressed
            : selected ? Ledge.fillSelected
            : hovered ? Ledge.fillHover : .clear
        configuration.label
            .foregroundStyle(live ? Color.white : (selected || hovered ? Ledge.onGraphite : Ledge.iconIdle))
            .frame(minWidth: 36, maxWidth: wide ? nil : 36, minHeight: 36, maxHeight: 36)
            .background(fill, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape(Rectangle())
            .onHover { hover.on = $0 }
            .animation(Ledge.ease, value: hover.on)
            .animation(Ledge.ease, value: selected)
            .animation(Ledge.ease, value: live)
    }
}

/// The one prominent action on the tray.
private struct TrayPrimaryStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        AccentBody(configuration: configuration, height: 36)
    }
}

private struct AccentBody: View {
    let configuration: ButtonStyle.Configuration
    let height: CGFloat
    @StateObject private var hover = Flags()

    var body: some View {
        configuration.label
            .font(Ledge.strong)
            .lineLimit(1)
            .fixedSize()
            .foregroundStyle(.white)
            .padding(.horizontal, 14)
            .frame(height: height)
            .background(configuration.isPressed ? Ledge.accentPressed : hover.on ? Ledge.accentHover : Ledge.accent,
                        in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape(Rectangle())
            .onHover { hover.on = $0 }
            .animation(Ledge.ease, value: hover.on)
    }
}

// MARK: - Status pill

/// Your words as they come in, otherwise only the next thing to do.
struct StatusPill: View {
    @ObservedObject var model: DrawingModel
    var reduceMotion = false
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.ledgeCovered) private var covered

    var body: some View {
        HStack(spacing: 8) {
            if model.listening {
                HStack(spacing: 6) {
                    Circle().fill(Ledge.brand).frame(width: 6, height: 6)
                    LevelBars(meter: model.meter, still: reduceMotion)
                }
                .transition(.opacity)
            } else {
                Circle().fill(Ledge.idleDot).frame(width: 6, height: 6)
                    .transition(.opacity)
            }
            content
                .font(Ledge.body)
                .foregroundStyle(Ledge.ink)
                .lineLimit(1)
                .truncationMode(.head)
        }
        .animation(Ledge.ease(reduceMotion), value: model.listening)
        .padding(.leading, 12).padding(.trailing, 14)
        .frame(height: 32)
        .frame(maxWidth: 720)
        .fixedSize(horizontal: true, vertical: false)
        .ledgeFloat(Capsule(), fill: Ledge.board.opacity(reduceTransparency ? 1 : 0.96))
        .ledgeFrame("pill")
        .opacity(covered ? 0 : 1) // a tooltip is over it
        .animation(Ledge.ease(reduceMotion), value: covered)
        .allowsHitTesting(false)
        .accessibilityElement(children: .combine)
    }

    private var content: Text {
        guard model.hasWords else {
            if model.listening { return Text("Listening. Talk while you draw.").foregroundColor(Ledge.muted) }
            if model.strokes.isEmpty {
                return Text("Hold ").foregroundColor(Ledge.muted) + Text("Space").fontWeight(.semibold)
                    + Text(" to talk while you draw").foregroundColor(Ledge.muted)
            }
            return Text("Press ").foregroundColor(Ledge.muted) + Text("↵").fontWeight(.semibold)
                + Text(" to review").foregroundColor(Ledge.muted)
        }
        var t = Text("")
        var first = true
        let nums = model.displayNumbers
        let byId = Dictionary(uniqueKeysWithValues: model.strokes.map { ($0.id, $0) })
        for p in model.parts {
            switch p {
            case .text(let s):
                let piece = s.trimmingCharacters(in: .whitespaces)
                let glued = first || (piece.first.map { ",.!?;:".contains($0) } ?? false)
                t = t + Text((glued ? "" : " ") + piece)
            case .mark(let id):
                if model.showNumbers, let n = nums[id], let s = byId[id] {
                    // Same magnet as on the drawing, in the stroke's ink.
                    let face = s.tool == .highlighter ? Color(nsColor: Palette.graphite) : Color(nsColor: s.color)
                    let symbol = n <= 50 ? "\(n).circle.fill" : "circle.fill"
                    t = t + Text(first ? "" : " ")
                        + Text(Image(systemName: symbol)).font(.system(size: 20)).foregroundColor(face)
                        .baselineOffset(-3)
                }
            }
            first = false
        }
        if !model.liveText.isEmpty { t = t + Text((first ? "" : " ") + model.liveText).foregroundColor(Ledge.muted) }
        return t
    }
}

/// Four bars that sit flat in silence and rise with your voice.
struct LevelBars: View {
    @ObservedObject var meter: LevelMeter
    var still = false
    /// Bar i reads the level from a few buffers back, so the bars ripple.
    private static let taps = [2, 0, 1, 3]
    private static let gain = [0.7, 1.0, 0.85, 0.6]

    var body: some View {
        HStack(alignment: .center, spacing: 2) {
            ForEach(0..<4, id: \.self) { i in
                let level = meter.history[Self.taps[i]] * Self.gain[i]
                RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                    .fill(Ledge.accent)
                    .frame(width: 3, height: still ? 8 : 4 + 10 * min(1, level))
            }
        }
        .frame(height: 14)
        .animation(still ? nil : .linear(duration: 0.08), value: meter.history)
        .accessibilityHidden(true)
    }
}

// MARK: - Toast

private struct ToastView: View {
    let text: String
    let error: Bool
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    var body: some View {
        Text(text)
            .font(Ledge.label)
            .foregroundStyle(error ? Color.white : Ledge.onGraphite)
            .lineLimit(1)
            .padding(.horizontal, 14)
            .frame(height: 32)
            .ledgeFloat(Capsule(), fill: error ? Ledge.error : Ledge.graphite.opacity(reduceTransparency ? 1 : 0.96))
            .graphiteEdge(Capsule())
            .allowsHitTesting(false)
    }
}

// MARK: - Shortcut sheet

struct KeysSheet: View {
    private let rows: [(String, [String])] = [
        ("Pen", ["P"]), ("Highlighter", ["H"]), ("Arrow", ["A"]), ("Box", ["B"]), ("Eraser", ["E"]),
        ("Marker colours", ["1", "–", "4"]),
        ("Talk while drawing", ["Space"]), ("Mic on / off", ["M"]),
        ("Whiteboard", ["G"]), ("Numbers on / off", ["N"]),
        ("Undo", ["⌘", "Z"]), ("Redo", ["⇧", "⌘", "Z"]),
        ("Review", ["↵"]), ("Send to Claude", ["⌘", "↵"]),
        ("Close", ["Esc"]), ("This sheet", ["?"]),
        ("Open D2C on screen", ["⌃", "⌥", "D"]), ("Open a blank canvas", ["⌃", "⌥", "B"])
    ]
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    private let shape = RoundedRectangle(cornerRadius: 18, style: .continuous)

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Text("Shortcuts").font(Ledge.strong).foregroundStyle(Ledge.onGraphite)
                Spacer()
                Text("? to close").foregroundStyle(Ledge.onGraphite2)
            }
            .padding(.bottom, 8)
            Grid(horizontalSpacing: 32, verticalSpacing: 0) {
                ForEach(0..<(rows.count / 2), id: \.self) { r in
                    GridRow {
                        row(rows[r * 2])
                        row(rows[r * 2 + 1])
                    }
                }
            }
        }
        .font(Ledge.body)
        .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 16)
        .frame(width: 560)
        .ledgeSheet(shape, fill: Ledge.graphite.opacity(reduceTransparency ? 1 : 0.96))
        .graphiteEdge(shape)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Keyboard shortcuts")
    }

    private func row(_ item: (String, [String])) -> some View {
        HStack {
            Text(item.0).foregroundStyle(Ledge.onGraphite)
            Spacer(minLength: 8)
            HStack(spacing: 3) {
                ForEach(Array(item.1.enumerated()), id: \.offset) { _, k in
                    if k == "–" {
                        Text("–").foregroundStyle(Ledge.onGraphite2)
                    } else {
                        Keycap(key: k)
                    }
                }
            }
        }
        .frame(height: 30)
        .overlay(alignment: .top) { Rectangle().fill(Color.white.opacity(0.06)).frame(height: 1) }
    }
}

// MARK: - Review sheet

struct PreviewSheet: View {
    @ObservedObject var model: DrawingModel
    let actions: OverlayActions
    @FocusState private var editing: Bool
    private let shape = RoundedRectangle(cornerRadius: 18, style: .continuous)

    var body: some View {
        HStack(spacing: 0) {
            ZStack {
                Ledge.imagePane
                if let img = model.previewImage {
                    let frame = RoundedRectangle(cornerRadius: 8, style: .continuous)
                    Image(decorative: img, scale: 1)
                        .resizable()
                        .scaledToFit()
                        .background(Color.white)
                        .clipShape(frame)
                        .overlay(frame.strokeBorder(Ledge.hairline, lineWidth: 1))
                        .shadow(color: Ledge.shadowInk.opacity(0.08), radius: 4, y: 2)
                        .padding(28)
                }
            }
            .frame(minWidth: 420, maxWidth: .infinity, minHeight: 320)

            VStack(alignment: .leading, spacing: 0) {
                Text("Review").font(Ledge.title)
                Text(model.showNumbers && !model.strokes.isEmpty
                     ? "Each [n] points at the matching number in the drawing."
                     : "This text goes in the message with the drawing.")
                    .foregroundStyle(Ledge.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
                editor.padding(.top, 14)
                Toggle("Crop to the drawing", isOn: $model.cropToDrawing)
                    .toggleStyle(InkCheckboxStyle())
                    .disabled(model.strokes.isEmpty)
                    .padding(.top, 14)
                HStack(spacing: 10) {
                    Text("Send to").foregroundStyle(Ledge.muted)
                    Picker("Send to", selection: $model.sendTarget) {
                        Text("Claude app").tag(SendTarget.app.rawValue)
                        Text("claude.ai").tag(SendTarget.web.rawValue)
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                }
                .padding(.top, 12)
                HStack(spacing: 8) {
                    Spacer(minLength: 0)
                    Button("Back", action: actions.closePreview)
                        .buttonStyle(GhostStyle())
                        .help("Keep drawing (Esc)")
                    Button(action: actions.copyImage) {
                        Text(model.copied == true ? "Copied" : model.copied == false ? "Copy failed" : "Copy image")
                    }
                    .buttonStyle(GhostStyle(state: model.copied))
                    Button(action: actions.send) {
                        HStack(spacing: 6) {
                            Text("Send to Claude")
                            Text("⌘↵").opacity(0.75)
                        }
                    }
                    .buttonStyle(SendStyle())
                    .keyboardShortcut(.return, modifiers: .command)
                }
                .padding(.top, 18)
            }
            .font(Ledge.body)
            .foregroundStyle(Ledge.ink)
            .padding(.horizontal, 20).padding(.top, 20).padding(.bottom, 20)
            .frame(width: 380)
        }
        .background(Ledge.board)
        .clipShape(shape)
        .ledgeSheet(shape, fill: Ledge.board)
        .frame(maxWidth: 1040, maxHeight: 620)
        .padding(40)
        .onChange(of: model.cropToDrawing) { _, crop in
            model.previewImage = Exporter.export(model, crop: crop)?.image
        }
    }

    private var editor: some View {
        let field = RoundedRectangle(cornerRadius: 12, style: .continuous)
        return TextEditor(text: $model.draftText)
            .font(Ledge.body)
            .lineSpacing(3)
            .scrollContentBackground(.hidden)
            .focused($editing)
            .padding(.horizontal, 9).padding(.vertical, 10)
            .frame(minHeight: 150)
            .background(Ledge.paper, in: field)
            .overlay(field.strokeBorder(editing ? Ledge.accent : Ledge.hairline, lineWidth: 1))
            .background(field.inset(by: -3).fill(Ledge.accent.opacity(editing ? 0.22 : 0)))
            .animation(Ledge.ease, value: editing)
            .tint(Ledge.accent)
            .accessibilityLabel("Message to Claude")
    }
}

/// Back and Copy image: white with a hairline. Copy turns green or red to say
/// whether it worked.
private struct GhostStyle: ButtonStyle {
    var state: Bool? = nil
    func makeBody(configuration: Configuration) -> some View {
        GhostBody(configuration: configuration, state: state)
    }
}

private struct GhostBody: View {
    let configuration: ButtonStyle.Configuration
    let state: Bool?
    @StateObject private var hover = Flags()

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        let hovered = hover.on
        let fill: Color = state == true ? Ledge.success
            : state == false ? Ledge.error
            : configuration.isPressed ? Ledge.ghostPressed
            : hovered ? Ledge.ghostHover : .white
        configuration.label
            .font(Ledge.label)
            .lineLimit(1)
            .fixedSize()
            .foregroundStyle(state != nil ? Color.white : Ledge.ink)
            .padding(.horizontal, 14)
            .frame(height: 36)
            .background(fill, in: shape)
            .overlay(shape.strokeBorder(state != nil ? Color.clear : Ledge.hairline, lineWidth: 1))
            .contentShape(Rectangle())
            .onHover { hover.on = $0 }
            .animation(Ledge.ease, value: hover.on)
            .animation(Ledge.ease, value: state)
    }
}

private struct SendStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        AccentBody(configuration: configuration, height: 36)
    }
}

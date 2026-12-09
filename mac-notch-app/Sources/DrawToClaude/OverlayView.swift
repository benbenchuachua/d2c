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

/// Whiteboard Tray: every control sits in one graphite tray on the bottom
/// edge. One text size (13pt); weight carries rank.
private enum Ink {
    static let accent = Color(nsColor: Palette.accent)
    static let accentPressed = Color(red: 0.604, green: 0.271, blue: 0.141) // #9A4524
    static let graphite = Color(nsColor: Palette.graphite)
    static let aluminium = Color(nsColor: Palette.aluminium)
    static let board = Color(nsColor: Palette.board)
    static let ink = Color(red: 0.110, green: 0.125, blue: 0.141)          // #1C2024
    static let muted = Color(red: 0.420, green: 0.431, blue: 0.459)        // #6B6E75
    static let hairline = Color(red: 0.847, green: 0.851, blue: 0.839)     // #D8D9D6
    static let success = Color(nsColor: Palette.colors[2])
    static let error = Color(red: 0.706, green: 0.137, blue: 0.094)        // #B42318
    static let ease = Animation.timingCurve(0.16, 1, 0.3, 1, duration: 0.26)
    static let font = Font.system(size: 13)
}

struct OverlayView: View {
    @ObservedObject var model: DrawingModel
    let actions: OverlayActions

    var body: some View {
        ZStack {
            backgroundLayer
            CanvasRepresentable(model: model)
            // A thin frame so you can tell the overlay is up.
            Rectangle()
                .strokeBorder(Ink.graphite.opacity(0.42), lineWidth: 3)
                .overlay(Rectangle().strokeBorder(Color.white.opacity(0.55), lineWidth: 1))
                .allowsHitTesting(false)

            VStack(spacing: 12) {
                Spacer()
                if model.keysOpen {
                    KeysSheet()
                        .transition(.opacity.combined(with: .offset(y: 8)))
                } else {
                    StatusLine(model: model)
                        .opacity(model.inking ? 0.55 : 1)
                        .offset(y: model.inking ? 6 : 0)
                }
                Tray(model: model, actions: actions)
                    .opacity(model.inking ? 0.16 : 1)
                    .offset(y: model.inking ? 12 : 0)
                    .allowsHitTesting(!model.inking)
            }
            .padding(.bottom, 18)
            .animation(Ink.ease, value: model.inking)
            .animation(Ink.ease, value: model.keysOpen)
            .opacity(model.previewOpen ? 0 : 1)

            if let toast = model.toast {
                VStack {
                    Spacer()
                    Text(toast)
                        .font(Ink.font.weight(.medium))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 13).padding(.vertical, 8)
                        .background(model.toastIsError ? Ink.error : Ink.graphite,
                                    in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        .shadow(color: .black.opacity(0.25), radius: 12, y: 8)
                        .padding(.bottom, 128)
                }
                .allowsHitTesting(false)
                .transition(.opacity.combined(with: .offset(y: 8)))
            }

            if model.previewOpen {
                PreviewSheet(model: model, actions: actions)
                    .transition(.opacity)
            }
        }
        .animation(Ink.ease, value: model.toast)
        .animation(.easeOut(duration: 0.18), value: model.previewOpen)
        .ignoresSafeArea()
        .environment(\.colorScheme, .light)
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

private struct Tray: View {
    @ObservedObject var model: DrawingModel
    let actions: OverlayActions

    var body: some View {
        HStack(spacing: 2) {
            HStack(alignment: .bottom, spacing: 4) {
                ForEach(0..<Palette.colors.count, id: \.self) { i in marker(i) }
            }
            .frame(height: 50, alignment: .bottom)
            .padding(.bottom, 14)
            separator
            tool(.pen, "pencil", "Pen (P)")
            tool(.highlighter, "highlighter", "Highlighter (H)")
            tool(.arrow, "arrow.up.right", "Arrow (A)")
            tool(.rect, "rectangle", "Box (B)")
            tool(.eraser, "eraser", "Eraser (E)")
            separator
            icon(model.listening ? "mic.fill" : "mic", model.listening ? "Stop listening (M)" : "Talk while you draw (hold Space, or M)",
                 pressed: model.listening, live: model.listening, action: actions.toggleMic)
            icon(backgroundSymbol, "Background: \(model.background.label) (G)") { model.cycleBackground() }
            icon("keyboard", "Shortcuts (?)", pressed: model.keysOpen, action: actions.toggleKeys)
            // Leaving should never be a guess: the close button says its key.
            Button(action: actions.cancel) {
                HStack(spacing: 6) {
                    Image(systemName: "xmark").font(.system(size: 13, weight: .medium))
                    Text("Esc")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Ink.board)
                        .padding(.horizontal, 5)
                        .frame(height: 18)
                        .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 5, style: .continuous))
                }
                .padding(.horizontal, 8)
            }
            .buttonStyle(TrayIconStyle(pressed: false, wide: true))
            .help("Close D2C (Esc)")
            .accessibilityLabel("Close D2C")
            Button(action: actions.done) {
                HStack(spacing: 6) {
                    Text("Review").fontWeight(.semibold)
                    Text("↵").opacity(0.75)
                }
            }
            .buttonStyle(TrayPrimaryStyle())
            .padding(.leading, 6)
            .help("Review and send (Return)")
        }
        .padding(.leading, 10).padding(.trailing, 7)
        .frame(height: 50)
        .background(Ink.graphite, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous)
            .strokeBorder(Color.white.opacity(0.07), lineWidth: 1).mask(alignment: .top) { Rectangle().frame(height: 2) })
        .shadow(color: Color(red: 0.063, green: 0.067, blue: 0.075).opacity(0.22), radius: 14, y: 10)
        .shadow(color: Color(red: 0.063, green: 0.067, blue: 0.075).opacity(0.18), radius: 3, y: 2)
        .font(Ink.font)
        .foregroundStyle(Ink.aluminium)
    }

    private var backgroundSymbol: String {
        switch model.background {
        case .screen: return "display"
        case .white: return "square"
        case .grid: return "square.grid.3x3"
        case .dots: return "circle.grid.3x3"
        }
    }

    private var separator: some View {
        Rectangle().fill(Color.white.opacity(0.13)).frame(width: 1, height: 24).padding(.horizontal, 7)
    }

    /// The chosen marker lifts out of its slot.
    private func marker(_ i: Int) -> some View {
        let selected = model.colorIndex == i && model.tool != .eraser
        return Button {
            model.colorIndex = i
            if model.tool == .eraser { model.tool = .pen }
        } label: {
            RoundedRectangle(cornerRadius: 3.5, style: .continuous)
                .fill(Color(nsColor: Palette.colors[i]))
                .overlay(alignment: .bottom) {
                    Rectangle().fill(Color.black.opacity(0.18)).frame(height: 5)
                }
                .clipShape(RoundedRectangle(cornerRadius: 3.5, style: .continuous))
                .frame(width: 12, height: 26)
                .background {
                    if selected {
                        RoundedRectangle(cornerRadius: 6, style: .continuous)
                            .strokeBorder(Ink.board, lineWidth: 1.5)
                            .padding(-3.5)
                    }
                }
                .offset(y: selected ? -8 : 0)
                .frame(width: 22, height: 36, alignment: .bottom)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .animation(Ink.ease, value: selected)
        .help("\(Palette.names[i].capitalized) marker (\(i + 1))")
        .accessibilityLabel("\(Palette.names[i].capitalized) marker")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func tool(_ t: Tool, _ symbol: String, _ help: String) -> some View {
        icon(symbol, help, pressed: model.tool == t) { model.tool = t }
    }

    private func icon(_ symbol: String, _ help: String, pressed: Bool = false, live: Bool = false,
                      action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 15, weight: .regular))
                .frame(width: 18, height: 18)
        }
        .buttonStyle(TrayIconStyle(pressed: pressed, live: live))
        .help(help)
        .accessibilityLabel(help)
        .accessibilityAddTraits(pressed ? .isSelected : [])
    }
}

private struct TrayIconStyle: ButtonStyle {
    var pressed: Bool
    var live: Bool = false
    var wide: Bool = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(live || pressed ? Color.white : Ink.aluminium)
            .frame(minWidth: 34, maxWidth: wide ? nil : 34, minHeight: 34, maxHeight: 34)
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous).fill(
                    live ? Ink.accent
                        : pressed ? Color.white.opacity(0.14)
                        : configuration.isPressed ? Color.white.opacity(0.08) : Color.clear)
            )
            .contentShape(Rectangle())
    }
}

private struct TrayPrimaryStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(.white)
            .padding(.horizontal, 12)
            .frame(height: 34)
            .background(configuration.isPressed ? Ink.accentPressed : Ink.accent,
                        in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            .contentShape(Rectangle())
    }
}

// MARK: - Status line

/// Your words as they come in, otherwise only the next thing to do.
private struct StatusLine: View {
    @ObservedObject var model: DrawingModel

    var body: some View {
        content
            .font(Ink.font)
            .foregroundStyle(Ink.ink)
            .lineLimit(1)
            .truncationMode(.head)
            .padding(.horizontal, 12).padding(.vertical, 7)
            .frame(maxWidth: 720)
            .fixedSize(horizontal: true, vertical: false)
            .background(Ink.board.opacity(0.96), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).strokeBorder(Ink.graphite.opacity(0.12)))
            .shadow(color: .black.opacity(0.1), radius: 7, y: 4)
            .allowsHitTesting(false)
    }

    private var content: Text {
        var t = Text("")
        if model.listening {
            t = Text(Image(systemName: "circle.fill")).font(.system(size: 7)).foregroundColor(Ink.accent) + Text("  ")
        }
        guard model.hasWords else {
            if model.listening { return t + Text("Listening. Talk while you draw.").foregroundColor(Ink.muted) }
            if model.strokes.isEmpty {
                return t + Text("Hold ").foregroundColor(Ink.muted) + Text("Space").fontWeight(.semibold)
                    + Text(" to talk while you draw").foregroundColor(Ink.muted)
            }
            return t + Text("Press ").foregroundColor(Ink.muted) + Text("↵").fontWeight(.semibold)
                + Text(" to review").foregroundColor(Ink.muted)
        }
        let nums = model.displayNumbers
        let byId = Dictionary(uniqueKeysWithValues: model.strokes.map { ($0.id, $0) })
        for p in model.parts {
            switch p {
            case .text(let s):
                let piece = s.trimmingCharacters(in: .whitespaces)
                let glued = piece.first.map { ",.!?;:".contains($0) } ?? false
                t = t + Text((glued ? "" : " ") + piece)
            case .mark(let id):
                if model.showNumbers, let n = nums[id], let s = byId[id] {
                    // Same magnet as on the drawing, in the stroke's ink.
                    let face = s.tool == .highlighter ? Ink.graphite : Color(nsColor: s.color)
                    let symbol = n <= 50 ? "\(n).circle.fill" : "circle.fill"
                    t = t + Text(" ") + Text(Image(systemName: symbol)).font(.system(size: 17)).foregroundColor(face)
                }
            }
        }
        if !model.liveText.isEmpty { t = t + Text(" " + model.liveText).foregroundColor(Ink.muted) }
        return t
    }
}

// MARK: - Shortcut cheatsheet

private struct KeysSheet: View {
    private let rows: [(String, [String])] = [
        ("Pen", ["P"]), ("Highlighter", ["H"]), ("Arrow", ["A"]), ("Box", ["B"]), ("Eraser", ["E"]),
        ("Marker colours", ["1", "–", "4"]),
        ("Talk while drawing", ["Space"]), ("Mic on / off", ["M"]),
        ("Background", ["G"]), ("Numbers on / off", ["N"]),
        ("Undo", ["⌘", "Z"]), ("Redo", ["⇧", "⌘", "Z"]),
        ("Review", ["↵"]), ("Send to Claude", ["⌘", "↵"]),
        ("Close", ["Esc"]), ("This sheet", ["?"]),
        ("Open D2C on screen", ["⌃", "⌥", "D"]), ("Open a blank canvas", ["⌃", "⌥", "B"])
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Shortcuts").fontWeight(.semibold).foregroundStyle(Ink.board)
                Spacer()
                Text("? to close").foregroundStyle(Color(red: 0.561, green: 0.576, blue: 0.604))
            }
            .padding(.bottom, 8)
            Grid(horizontalSpacing: 28, verticalSpacing: 0) {
                ForEach(0..<(rows.count / 2), id: \.self) { r in
                    GridRow {
                        row(rows[r * 2])
                        row(rows[r * 2 + 1])
                    }
                }
            }
        }
        .font(Ink.font)
        .foregroundStyle(Ink.aluminium)
        .padding(.horizontal, 16).padding(.top, 14).padding(.bottom, 12)
        .frame(width: 560)
        .background(Ink.graphite, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
        .shadow(color: .black.opacity(0.28), radius: 20, y: 16)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Keyboard shortcuts")
    }

    private func row(_ item: (String, [String])) -> some View {
        HStack {
            Text(item.0)
            Spacer(minLength: 8)
            HStack(spacing: 3) {
                ForEach(Array(item.1.enumerated()), id: \.offset) { _, k in
                    Text(k)
                        .fontWeight(.semibold)
                        .foregroundStyle(Ink.board)
                        .padding(.horizontal, 5)
                        .frame(minWidth: 20, minHeight: 20)
                        .background(Color.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 5, style: .continuous))
                }
            }
        }
        .padding(.vertical, 4)
        .overlay(alignment: .top) { Rectangle().fill(Color.white.opacity(0.07)).frame(height: 1) }
    }
}

// MARK: - Review sheet

private struct PreviewSheet: View {
    @ObservedObject var model: DrawingModel
    let actions: OverlayActions

    var body: some View {
        ZStack {
            Color(red: 0.086, green: 0.090, blue: 0.098).opacity(0.46)
                .onTapGesture(perform: actions.closePreview)
            HStack(spacing: 0) {
                ZStack {
                    Color(red: 0.933, green: 0.933, blue: 0.918) // #EEEEEA
                    if let img = model.previewImage {
                        Image(decorative: img, scale: 1)
                            .resizable()
                            .scaledToFit()
                            .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                            .shadow(color: .black.opacity(0.16), radius: 1.5, y: 1)
                            .shadow(color: .black.opacity(0.08), radius: 9, y: 6)
                            .padding(20)
                    }
                }
                .frame(minWidth: 420, maxWidth: .infinity, minHeight: 320)

                VStack(alignment: .leading, spacing: 12) {
                    Text("Review").fontWeight(.semibold)
                    Text(model.showNumbers && !model.strokes.isEmpty
                         ? "Each [n] points at the matching number in the drawing."
                         : "This text goes in the message with the drawing.")
                        .foregroundStyle(Color(red: 0.373, green: 0.384, blue: 0.416))
                    TextEditor(text: $model.draftText)
                        .font(Ink.font)
                        .lineSpacing(3)
                        .scrollContentBackground(.hidden)
                        .padding(8)
                        .frame(minHeight: 150)
                        .background(Color.white, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).strokeBorder(Ink.hairline, lineWidth: 1))
                        .tint(Ink.accent)
                        .accessibilityLabel("Message to Claude")
                    Toggle("Crop to the drawing", isOn: $model.cropToDrawing)
                        .toggleStyle(.checkbox)
                        .tint(Ink.accent)
                        .disabled(model.strokes.isEmpty)
                    HStack(spacing: 8) {
                        Text("Send to").foregroundStyle(Color(red: 0.373, green: 0.384, blue: 0.416))
                        Picker("Send to", selection: $model.sendTarget) {
                            Text("Claude app").tag(SendTarget.app.rawValue)
                            Text("claude.ai").tag(SendTarget.web.rawValue)
                        }
                        .pickerStyle(.segmented)
                        .labelsHidden()
                    }
                    HStack(spacing: 8) {
                        Spacer()
                        Button("Back", action: actions.closePreview)
                            .buttonStyle(SheetStyle())
                            .help("Keep drawing (Esc)")
                        Button(action: actions.copyImage) {
                            Text(model.copied == true ? "Copied" : model.copied == false ? "Copy failed" : "Copy image")
                        }
                        .buttonStyle(SheetStyle(state: model.copied))
                        Button(action: actions.send) {
                            HStack(spacing: 6) {
                                Text("Send to Claude").fontWeight(.semibold)
                                Text("⌘↵").opacity(0.75)
                            }
                        }
                        .buttonStyle(SheetStyle(primary: true))
                        .keyboardShortcut(.return, modifiers: .command)
                    }
                }
                .font(Ink.font)
                .foregroundStyle(Ink.ink)
                .padding(18)
                .frame(width: 380)
            }
            .background(Ink.board, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .shadow(color: .black.opacity(0.35), radius: 32, y: 24)
            .shadow(color: .black.opacity(0.15), radius: 4, y: 2)
            .frame(maxWidth: 1040, maxHeight: 620)
            .padding(40)
        }
        .onChange(of: model.cropToDrawing) { _, crop in
            model.previewImage = Exporter.image(from: model, crop: crop)
        }
    }
}

private struct SheetStyle: ButtonStyle {
    var primary = false
    var state: Bool? = nil
    func makeBody(configuration: Configuration) -> some View {
        let fill: Color = primary ? (configuration.isPressed ? Ink.accentPressed : Ink.accent)
            : state == true ? Ink.success
            : state == false ? Ink.error
            : configuration.isPressed ? Color(red: 0.945, green: 0.945, blue: 0.933) : .white
        let filled = primary || state != nil
        return configuration.label
            .foregroundStyle(filled ? Color.white : Ink.ink)
            .padding(.horizontal, 12)
            .frame(height: 34)
            .background(fill, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(filled ? Color.clear : Ink.hairline, lineWidth: 1))
            .contentShape(Rectangle())
            .animation(.easeOut(duration: 0.15), value: state)
    }
}

import AppKit
import SwiftUI

/// The island. Over the MacBook notch sits a black shape the same size as the
/// hardware, so it's invisible. Hovering it drops a small graphite capsule out
/// of the notch with round buttons; a name for whatever you point at appears
/// underneath. Macs without a notch get a small pill in the menu bar instead.
///
/// Hover is event-driven: the app only wakes when the mouse moves, instead of
/// polling the pointer on a timer.
@MainActor
final class NotchController: ObservableObject {
    @Published private(set) var expanded = false
    @Published private(set) var message: String?
    /// The name of the button under the pointer, shown under the capsule.
    @Published private(set) var hoverLabel: String?

    private(set) var notchSize = CGSize(width: 180, height: 24)
    let expandedWidth: CGFloat = 320
    var expandedHeight: CGFloat { notchSize.height + Self.dropHeight }
    /// Gap + capsule + gap + caption (two lines of 13pt) + room for the shadow.
    static let dropHeight: CGFloat = 8 + 48 + 8 + 50 + 18

    var onMarkup: () -> Void = {}
    var onCanvas: () -> Void = {}
    var onMenu: () -> Void = {}
    var onQuit: () -> Void = { NSApp.terminate(nil) }

    private var panel: NSPanel!
    private var notchRect = CGRect.zero     // screen coordinates
    private var expandedRect = CGRect.zero  // screen coordinates
    private var monitors: [Any] = []
    private var collapseWork: DispatchWorkItem?
    private var messageTask: Task<Void, Never>?
    var suspended = false { // true while the drawing overlay is up
        didSet { if !suspended { pointerMoved() } }
    }
    /// Set by Hide: stay folded until the pointer has left the notch once,
    /// so hiding doesn't spring straight back open under the cursor.
    private var hiddenByUser = false

    init() {
        panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        panel.isFloatingPanel = true
        panel.level = NSWindow.Level(rawValue: NSWindow.Level.mainMenu.rawValue + 3)
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        panel.ignoresMouseEvents = true
        panel.contentView = NSHostingView(rootView: NotchView(controller: self))
        layout()
        panel.orderFrontRegardless()

        // Mouse moves elsewhere arrive through the global monitor; moves over
        // our own panel (once it takes clicks) through the local one.
        let mask: NSEvent.EventTypeMask = [.mouseMoved, .leftMouseDragged]
        if let m = NSEvent.addGlobalMonitorForEvents(matching: mask, handler: { [weak self] _ in
            MainActor.assumeIsolated { self?.pointerMoved() }
        }) { monitors.append(m) }
        if let m = NSEvent.addLocalMonitorForEvents(matching: mask, handler: { [weak self] event in
            MainActor.assumeIsolated { self?.pointerMoved() }
            return event
        }) { monitors.append(m) }

        NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification,
                                               object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.layout() }
        }
    }

    var hasNotch: Bool { Self.notchScreen()?.safeAreaInsets.top ?? 0 > 0 }

    static func notchScreen() -> NSScreen? {
        NSScreen.screens.first { $0.safeAreaInsets.top > 0 }
    }

    private func layout() {
        let screen = Self.notchScreen() ?? NSScreen.main ?? NSScreen.screens[0]
        let f = screen.frame
        if screen.safeAreaInsets.top > 0, let left = screen.auxiliaryTopLeftArea, let right = screen.auxiliaryTopRightArea {
            let w = f.width - left.width - right.width
            let h = screen.safeAreaInsets.top
            notchSize = CGSize(width: w, height: h)
            notchRect = CGRect(x: f.minX + left.width, y: f.maxY - h, width: w, height: h)
        } else {
            let h = NSStatusBar.system.thickness
            notchSize = CGSize(width: 180, height: h)
            notchRect = CGRect(x: f.midX - 90, y: f.maxY - h, width: 180, height: h)
        }
        let width = max(expandedWidth, notchSize.width)
        expandedRect = CGRect(x: notchRect.midX - width / 2, y: f.maxY - expandedHeight,
                              width: width, height: expandedHeight)
        panel.setFrame(expandedRect, display: true)
        objectWillChange.send()
    }

    /// The area that keeps the capsule open: the notch plus the capsule itself,
    /// with a little slack so a quick flick past the edge doesn't fold it.
    private var keepOpenRect: CGRect {
        let capsuleBottom = expandedRect.maxY - notchSize.height - 8 - 48
        return CGRect(x: expandedRect.minX, y: capsuleBottom,
                      width: expandedRect.width, height: expandedRect.maxY - capsuleBottom)
            .insetBy(dx: -14, dy: -14)
    }

    private func pointerMoved() {
        guard !suspended else { return }
        let mouse = NSEvent.mouseLocation
        if !expanded {
            let over = notchRect.insetBy(dx: -6, dy: -6).contains(mouse)
            if hiddenByUser {
                if !over { hiddenByUser = false }
                return
            }
            if over { setExpanded(true) }
            return
        }
        if keepOpenRect.contains(mouse) || message != nil {
            cancelCollapse()
        } else {
            scheduleCollapse()
        }
    }

    private func scheduleCollapse() {
        guard collapseWork == nil else { return }
        let work = DispatchWorkItem { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.collapseWork = nil
                if self.message == nil && !self.keepOpenRect.contains(NSEvent.mouseLocation) {
                    self.setExpanded(false)
                }
            }
        }
        collapseWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: work)
    }

    private func cancelCollapse() {
        collapseWork?.cancel()
        collapseWork = nil
    }

    func setExpanded(_ value: Bool) {
        cancelCollapse()
        guard expanded != value else { return }
        expanded = value
        if !value, hoverLabel != nil { hoverLabel = nil }
        panel.ignoresMouseEvents = !value
    }

    /// Buttons report hover here; only publish real changes.
    func hover(_ label: String, _ inside: Bool) {
        let next = inside ? label : (hoverLabel == label ? nil : hoverLabel)
        if next != hoverLabel { hoverLabel = next }
    }

    /// Drop the island down with a status line for a few seconds.
    func flash(_ text: String, seconds: Double = 5) {
        message = text
        setExpanded(true)
        messageTask?.cancel()
        messageTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self else { return }
            self.message = nil
            self.pointerMoved() // fold if the pointer isn't on it
        }
    }

    func collapseNow() {
        message = nil
        messageTask?.cancel()
        setExpanded(false)
    }

    /// The Hide button: fold away now and ignore the hover until the pointer leaves.
    func hide() {
        hiddenByUser = true
        collapseNow()
    }
}

// MARK: - View

struct NotchView: View {
    @ObservedObject var controller: NotchController
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let c = controller
        VStack(spacing: 8) {
            // Invisible over the hardware notch; a small pill on Macs without one.
            UnevenRoundedRectangle(bottomLeadingRadius: 10, bottomTrailingRadius: 10, style: .continuous)
                .fill(Color.black)
                .frame(width: c.notchSize.width, height: c.notchSize.height)

            if c.expanded {
                IslandCapsule(controller: c)
                    .transition(reduceMotion ? .opacity : .asymmetric(
                        insertion: .scale(scale: 0.55, anchor: .top).combined(with: .opacity),
                        removal: .scale(scale: 0.9, anchor: .top).combined(with: .opacity)))

                if let message = c.message {
                    // A status line: the same toast as in the overlay.
                    Text(message)
                        .font(Ledge.label)
                        .foregroundStyle(Ledge.onGraphite)
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 14).padding(.vertical, 7)
                        .ledgeFloat(RoundedRectangle(cornerRadius: 16, style: .continuous), fill: Ledge.graphite)
                        .graphiteEdge(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .frame(maxWidth: c.expandedWidth - 16)
                        .id(message)
                        .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : -4)))
                } else if let label = c.hoverLabel {
                    // The hovered button's name: the same tooltip as on the tray.
                    TipBubble(tip: .init(id: label, label: label, keys: IslandCapsule.keys[label] ?? []))
                        .id(label)
                        .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : -2)))
                }
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(c.expanded ? Ledge.spring(reduceMotion) : Ledge.exit(reduceMotion), value: c.expanded)
        .animation(reduceMotion ? Ledge.fade : .easeOut(duration: 0.14), value: c.message ?? c.hoverLabel)
        .environment(\.colorScheme, .dark)
    }
}

/// The capsule: two round draw buttons, then the small round utilities.
private struct IslandCapsule: View {
    @ObservedObject var controller: NotchController
    static let keys = ["Draw on screen": ["⌃", "⌥", "D"], "Blank board": ["⌃", "⌥", "B"]]

    var body: some View {
        HStack(spacing: 6) {
            RoundButton(symbol: "pencil.and.scribble", label: "Draw on screen", primary: true,
                        controller: controller, action: controller.onMarkup)
            RoundButton(symbol: "square.and.pencil", label: "Blank board", primary: true,
                        controller: controller, action: controller.onCanvas)
            Rectangle().fill(Color.white.opacity(0.10)).frame(width: 1, height: 20).padding(.horizontal, 4)
            RoundButton(symbol: "gearshape", label: "Settings", controller: controller, action: controller.onMenu)
            RoundButton(symbol: "chevron.up", label: "Hide", controller: controller, action: controller.hide)
            RoundButton(symbol: "power", label: "Quit D2C", controller: controller, action: controller.onQuit)
        }
        .padding(6)
        .ledgeFloat(SwiftUI.Capsule(), fill: Ledge.graphite)
        .graphiteEdge(SwiftUI.Capsule())
    }
}

private struct RoundButton: View {
    let symbol: String
    let label: String
    var primary = false
    let controller: NotchController
    let action: () -> Void

    var body: some View {
        let hot = controller.hoverLabel == label
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: primary ? 15 : 13, weight: .medium))
                .foregroundStyle(primary ? Ledge.graphite : (hot ? Ledge.onGraphite : Ledge.iconIdle))
                .frame(width: 36, height: 36)
                .background(Circle().fill(
                    primary ? Ledge.board.opacity(hot ? 1 : 0.9)
                        : hot ? Ledge.fillSelected : Color.white.opacity(0.06)))
                .contentShape(Circle())
        }
        .buttonStyle(PressStyle())
        .onHover { controller.hover(label, $0) }
        .animation(Ledge.ease, value: hot)
        .accessibilityLabel(label)
    }
}

private struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .brightness(configuration.isPressed ? -0.06 : 0)
            .animation(Ledge.ease, value: configuration.isPressed)
    }
}

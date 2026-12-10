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

    /// Nil in --selftest / --render: those never put a window on screen.
    private var panel: NSPanel?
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
    /// Set while a full-screen app is in front and "Show over full-screen
    /// apps" is off: the panel is ordered out and hover does nothing.
    private(set) var hiddenForFullScreen = false
    private var fullScreenRecheck: DispatchWorkItem?

    /// `onScreen: false` (test modes) builds no panel and listens to nothing.
    init(onScreen: Bool = true) {
        guard onScreen else {
            layout()
            return
        }
        let panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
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
        self.panel = panel
        layout()
        refreshFullScreen()
        updatePanel()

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
            MainActor.assumeIsolated {
                self?.layout()
                self?.fullScreenMayHaveChanged()
            }
        }
        // Full screen comes and goes with a Space change or another app
        // coming forward; nothing is polled.
        let ws = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.activeSpaceDidChangeNotification, NSWorkspace.didActivateApplicationNotification] {
            ws.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.fullScreenMayHaveChanged() }
            }
        }
    }

    /// Checks now, and once more after the full-screen animation has settled.
    private func fullScreenMayHaveChanged() {
        refreshFullScreen()
        fullScreenRecheck?.cancel()
        let work = DispatchWorkItem { [weak self] in
            MainActor.assumeIsolated { self?.refreshFullScreen() }
        }
        fullScreenRecheck = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8, execute: work)
    }

    /// Hides or shows the island for the app in front. Also called when the
    /// setting changes.
    func refreshFullScreen() {
        guard let panel else { return }
        let front = NSWorkspace.shared.frontmostApplication
        // D2C itself in front (the overlay): keep whatever was decided for
        // the app underneath.
        if front?.processIdentifier == ProcessInfo.processInfo.processIdentifier { return }
        let screen = Self.notchScreen() ?? NSScreen.main ?? NSScreen.screens[0]
        let show = FullScreen.showOver()
        let full = !show && front.map { FullScreen.isFrontmostFullScreen(pid: $0.processIdentifier, on: screen) } == true
        let hide = FullScreen.hidesIsland(showOverFullScreen: show, frontmostFullScreen: full)
        guard hide != hiddenForFullScreen else { return }
        hiddenForFullScreen = hide
        // Start clean either way: no hover label, not dropped down unless a
        // status line is still showing.
        cancelCollapse()
        hiddenByUser = false
        hoverLabel = nil
        if message == nil { setExpanded(false) }
        panel.ignoresMouseEvents = !expanded || hide
        updatePanel()
    }

    /// On screen unless hidden for a full-screen app; even then, in for as
    /// long as a status line shows.
    private func updatePanel() {
        guard let panel else { return }
        let want = FullScreen.panelVisible(hiddenForFullScreen: hiddenForFullScreen, showingMessage: message != nil)
        if want, !panel.isVisible {
            panel.orderFrontRegardless()
        } else if !want, panel.isVisible {
            panel.orderOut(nil)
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
        panel?.setFrame(expandedRect, display: true)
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
        guard !suspended, !hiddenForFullScreen else { cancelExpand(); return }
        let mouse = NSEvent.mouseLocation
        if !expanded {
            let over = isOverNotch(mouse)
            if hiddenByUser {
                if !over { hiddenByUser = false }
                return
            }
            if over { scheduleExpand() } else { cancelExpand() }
            return
        }
        if keepOpenRect.contains(mouse) || message != nil {
            cancelCollapse()
        } else {
            scheduleCollapse()
        }
    }

    private func isOverNotch(_ point: NSPoint) -> Bool {
        notchRect.insetBy(dx: -6, dy: -6).contains(point)
    }

    /// How long the pointer has to rest on the notch before the island drops
    /// down, so passing over it on the way to the menu bar opens nothing.
    static let hoverDelay: TimeInterval = 0.2
    private var expandWork: DispatchWorkItem?

    private func scheduleExpand() {
        guard expandWork == nil else { return }
        let work = DispatchWorkItem { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.expandWork = nil
                guard !self.expanded, !self.suspended, !self.hiddenForFullScreen, !self.hiddenByUser,
                      self.isOverNotch(NSEvent.mouseLocation) else { return }
                self.setExpanded(true)
            }
        }
        expandWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.hoverDelay, execute: work)
    }

    private func cancelExpand() {
        expandWork?.cancel()
        expandWork = nil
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
        cancelExpand()
        guard expanded != value else { return }
        expanded = value
        if !value, hoverLabel != nil { hoverLabel = nil }
        // Over a full-screen app it's only a notice: no clicks.
        panel?.ignoresMouseEvents = !value || hiddenForFullScreen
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
        updatePanel() // in briefly, even over a full-screen app
        messageTask?.cancel()
        messageTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled, let self else { return }
            self.message = nil
            if self.hiddenForFullScreen {
                self.setExpanded(false)
                self.updatePanel()
            } else {
                self.pointerMoved() // fold if the pointer isn't on it
            }
        }
    }

    func collapseNow() {
        message = nil
        messageTask?.cancel()
        setExpanded(false)
        updatePanel()
    }

    /// The Hide button: fold away now and ignore the hover until the pointer leaves.
    func hide() {
        hiddenByUser = true
        collapseNow()
    }
}

// MARK: - Full screen

/// "Show over full-screen apps" (off by default) and the check behind it.
/// Uses only window bounds, layers and owner pids from the window list: no
/// window titles or pixels, so no Screen Recording or Accessibility prompt.
enum FullScreen {
    static let key = "showOverFullScreen"

    static func showOver(_ defaults: UserDefaults = .standard) -> Bool { defaults.bool(forKey: key) }
    static func setShowOver(_ value: Bool, _ defaults: UserDefaults = .standard) { defaults.set(value, forKey: key) }

    /// The whole decision: hide only when the setting is off and a
    /// full-screen app is in front.
    static func hidesIsland(showOverFullScreen: Bool, frontmostFullScreen: Bool) -> Bool {
        !showOverFullScreen && frontmostFullScreen
    }

    /// Whether the island's panel is on screen: always, except while hidden
    /// for a full-screen app, and then only while a status line shows.
    static func panelVisible(hiddenForFullScreen: Bool, showingMessage: Bool) -> Bool {
        !hiddenForFullScreen || showingMessage
    }

    /// Window-list bounds have a top-left origin on the primary display;
    /// screen frames have a bottom-left one.
    static func cocoaRect(fromCG r: CGRect, primaryHeight: CGFloat) -> CGRect {
        CGRect(x: r.minX, y: primaryHeight - r.maxY, width: r.width, height: r.height)
    }

    /// Full screen on `screen`: a window covering all of it, or covering all
    /// but the top strip (the notch / menu bar height, where full-screen
    /// windows sit on notched Macs) while that screen's menu bar is hidden.
    /// The menu bar check keeps an ordinary zoomed window from counting.
    /// All rects in screen (bottom-left) coordinates.
    static func isFullScreen(windows: [CGRect], menuBars: [CGRect], screen s: CGRect, topStrip: CGFloat) -> Bool {
        let slack: CGFloat = 1
        func spans(_ w: CGRect, top: CGFloat) -> Bool {
            w.minX <= s.minX + slack && w.maxX >= s.maxX - slack
                && w.minY <= s.minY + slack && w.maxY >= top - slack
        }
        if windows.contains(where: { spans($0, top: s.maxY) }) { return true }
        let menuBarShown = menuBars.contains {
            $0.height > 0 && $0.intersects(s) && $0.maxY >= s.maxY - slack
        }
        return !menuBarShown && windows.contains { spans($0, top: s.maxY - topStrip) }
    }

    /// Reads the window list once: layer-0 windows of `pid`, and the menu bar.
    static func isFrontmostFullScreen(pid: pid_t, on screen: NSScreen) -> Bool {
        guard let primary = NSScreen.screens.first,
              let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                    kCGNullWindowID) as? [[String: Any]] else { return false }
        let menuLayer = Int(CGWindowLevelForKey(.mainMenuWindow))
        var windows: [CGRect] = [], menuBars: [CGRect] = []
        for info in list {
            guard let layer = info[kCGWindowLayer as String] as? Int,
                  let dict = info[kCGWindowBounds as String] as? NSDictionary,
                  let cg = CGRect(dictionaryRepresentation: dict as CFDictionary) else { continue }
            let rect = cocoaRect(fromCG: cg, primaryHeight: primary.frame.height)
            if layer == 0, info[kCGWindowOwnerPID as String] as? pid_t == pid {
                windows.append(rect)
            } else if layer == menuLayer {
                menuBars.append(rect)
            }
        }
        let strip = max(screen.safeAreaInsets.top, NSStatusBar.system.thickness)
        return isFullScreen(windows: windows, menuBars: menuBars, screen: screen.frame, topStrip: strip)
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

import AppKit
import SwiftUI

/// The ink, as two layers: committed strokes (redrawn only when they change)
/// and the stroke under the pointer (redrawn in small pieces as it grows).
/// Transparent, so the background view shows through.
final class CanvasNSView: NSView {
    weak var model: DrawingModel?
    private let committedView = InkLayerView(kind: .committed)
    private let liveView = InkLayerView(kind: .live)

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        for v in [committedView, liveView] {
            v.frame = bounds
            v.autoresizingMask = [.width, .height]
            addSubview(v)
        }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    func attach(_ model: DrawingModel) {
        self.model = model
        committedView.model = model
        liveView.model = model
        model.redraw = { [weak self] in
            self?.committedView.needsDisplay = true
            self?.liveView.needsDisplay = true
        }
        model.redrawLive = { [weak self] rect in self?.liveView.setNeedsDisplay(rect) }
        model.redrawCommitted = { [weak self] in self?.committedView.needsDisplay = true }
    }

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? {
        // Mouse events land here, not on the layer views.
        frame.contains(point) ? self : nil
    }

    override func resetCursorRects() {
        let tool = MainActor.assumeIsolated { model?.tool }
        addCursorRect(bounds, cursor: tool == .eraser ? .disappearingItem : .crosshair)
    }

    private func point(_ event: NSEvent) -> (InkPoint, Bool) {
        let p = convert(event.locationInWindow, from: nil)
        let tablet = event.subtype == .tabletPoint
        return (InkPoint(x: p.x, y: p.y, pressure: tablet ? CGFloat(event.pressure) : 0.5), tablet)
    }

    override func mouseDown(with event: NSEvent) {
        let (p, tablet) = point(event)
        MainActor.assumeIsolated {
            guard let model, !model.previewOpen else { return }
            model.begin(p, tablet: tablet)
        }
    }

    override func mouseDragged(with event: NSEvent) {
        let (p, _) = point(event)
        MainActor.assumeIsolated { model?.extend(p) }
    }

    override func mouseUp(with event: NSEvent) {
        MainActor.assumeIsolated { model?.end() }
    }
}

final class InkLayerView: NSView {
    enum Kind { case committed, live }
    let kind: Kind
    weak var model: DrawingModel?

    init(kind: Kind) {
        self.kind = kind
        super.init(frame: .zero)
        wantsLayer = true
        layerContentsRedrawPolicy = .onSetNeedsDisplay
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { false }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        MainActor.assumeIsolated {
            guard let model else { return }
            switch kind {
            case .committed:
                model.placedBadges = Renderer.drawInk(model.strokes, live: nil, numbers: model.showNumbers,
                                                      size: bounds.size, in: ctx)
            case .live:
                guard let live = model.live else { return }
                Renderer.drawStroke(live, in: ctx)
                if model.showNumbers {
                    let spot = Geometry.placeBadge(live, avoiding: model.placedBadges, in: bounds.size)
                    Renderer.drawBadge(live, number: model.strokes.count + 1, at: spot, in: ctx)
                }
            }
        }
    }
}

struct CanvasRepresentable: NSViewRepresentable {
    @ObservedObject var model: DrawingModel

    func makeNSView(context: Context) -> CanvasNSView {
        let view = CanvasNSView(frame: .zero)
        view.attach(model)
        return view
    }

    func updateNSView(_ view: CanvasNSView, context: Context) {
        // Ink redraws itself through model.redraw; SwiftUI updates (speech
        // text, tray state) shouldn't repaint it.
        view.window?.invalidateCursorRects(for: view)
    }
}

/// Plain backgrounds (blank, grid, dots) drawn once, under the ink.
final class PatternNSView: NSView {
    var background: Background = .white { didSet { if oldValue != background { needsDisplay = true } } }
    override var isFlipped: Bool { true }
    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        Renderer.drawBackground(background, screenshot: nil, size: bounds.size, in: ctx)
    }
}

struct PatternRepresentable: NSViewRepresentable {
    var background: Background
    func makeNSView(context: Context) -> PatternNSView {
        let v = PatternNSView()
        v.background = background
        v.needsDisplay = true
        return v
    }
    func updateNSView(_ view: PatternNSView, context: Context) { view.background = background }
}

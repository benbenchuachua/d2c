import AppKit
import AVFoundation
import ScreenCaptureKit
import Speech

// MARK: - Screen capture

enum ScreenCapture {
    enum Failure: Error { case noDisplay }

    static var hasPermission: Bool { CGPreflightScreenCaptureAccess() }
    static func requestPermission() { CGRequestScreenCaptureAccess() }

    /// Grabs the given screen, leaving out this app's own windows (the notch).
    static func capture(_ screen: NSScreen) async throws -> CGImage {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        let displayID = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID
        guard let display = content.displays.first(where: { $0.displayID == displayID }) ?? content.displays.first else {
            throw Failure.noDisplay
        }
        let pid = ProcessInfo.processInfo.processIdentifier
        let mine = content.windows.filter { $0.owningApplication?.processID == pid }
        let filter = SCContentFilter(display: display, excludingWindows: mine)
        let config = SCStreamConfiguration()
        let scale = screen.backingScaleFactor
        config.width = Int(CGFloat(display.width) * scale)
        config.height = Int(CGFloat(display.height) * scale)
        config.showsCursor = false
        return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    }
}

// MARK: - Speech (on-device when the Mac supports it)

/// Decides whether a start() that was waiting on permission may still turn
/// the mic on. Every start takes a token; stop/cancel (or a newer start)
/// makes older tokens stale.
struct StartGate {
    private(set) var generation = 0
    private(set) var wanted = false

    mutating func begin() -> Int {
        generation &+= 1
        wanted = true
        return generation
    }

    mutating func withdraw() {
        generation &+= 1
        wanted = false
    }

    func allows(_ token: Int) -> Bool { wanted && token == generation }
}

@MainActor
final class SpeechCapture {
    var onText: ((String) -> Void)?
    var onEnd: (() -> Void)?
    var onError: ((String) -> Void)?
    /// RMS of each mic buffer, for the level bars. Same tap the recognizer reads.
    var onLevel: ((Float) -> Void)?

    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var session = 0
    private var gate = StartGate()
    private(set) var active = false

    /// Returns false if the mic didn't start, including when stop() or
    /// cancel() arrived while it was waiting for permission.
    func start() async -> Bool {
        let token = gate.begin()
        if active { // a new start replaces any session still running
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
            request?.endAudio()
            task?.cancel()
            finish()
        }
        let auth = await withCheckedContinuation { (c: CheckedContinuation<SFSpeechRecognizerAuthorizationStatus, Never>) in
            SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) }
        }
        guard gate.allows(token) else { return false }
        guard auth == .authorized else {
            onError?("Speech recognition is off. Turn it on in System Settings › Privacy & Security.")
            return false
        }
        let micAllowed = await AVCaptureDevice.requestAccess(for: .audio)
        guard gate.allows(token) else { return false }
        guard micAllowed else {
            onError?("Microphone access is off. Turn it on in System Settings › Privacy & Security.")
            return false
        }
        guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else {
            onError?("Speech recognition isn't available right now.")
            return false
        }

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.addsPunctuation = true
        if recognizer.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }

        let input = engine.inputNode
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0), block: Self.tap(for: req, owner: self))
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            onError?("Couldn't start the microphone.")
            return false
        }

        session += 1
        request = req
        active = true
        task = recognizer.recognitionTask(with: req, resultHandler: Self.handler(session: session, owner: self))
        return true
    }

    /// Stop listening. The recognizer still delivers the last words, then onEnd fires.
    func stop() {
        gate.withdraw() // a start() still waiting on permission won't turn the mic on
        guard active else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
    }

    /// Stop and drop anything still in flight.
    func cancel() {
        gate.withdraw()
        guard active else { return }
        stop()
        task?.cancel()
        finish()
    }

    func waitUntilFinished(timeout: Double) async {
        let deadline = Date().addingTimeInterval(timeout)
        while active && Date() < deadline { try? await Task.sleep(for: .milliseconds(50)) }
        if active { task?.finish(); finish() }
    }

    fileprivate func deliver(session s: Int, text: String?, done: Bool) {
        guard s == session, active else { return }
        if let text { onText?(text) }
        if done { finish() }
    }

    private func finish() {
        guard active else { return }
        active = false
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        task = nil
        request = nil
        onEnd?()
    }

    // Built outside the main actor: these run on audio / recognizer threads.
    nonisolated private static func tap(for req: SFSpeechAudioBufferRecognitionRequest,
                                        owner: SpeechCapture) -> AVAudioNodeTapBlock {
        { [weak owner] buffer, _ in
            req.append(buffer)
            guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
            let n = Int(buffer.frameLength)
            var sum: Float = 0
            for i in 0..<n { sum += samples[i] * samples[i] }
            let rms = (sum / Float(n)).squareRoot()
            DispatchQueue.main.async {
                MainActor.assumeIsolated { owner?.level(rms) }
            }
        }
    }

    fileprivate func level(_ rms: Float) {
        guard active else { return }
        onLevel?(rms)
    }

    nonisolated private static func handler(session: Int, owner: SpeechCapture) -> (SFSpeechRecognitionResult?, Error?) -> Void {
        { [weak owner] result, error in
            let text = result?.bestTranscription.formattedString
            let done = (result?.isFinal ?? false) || error != nil
            DispatchQueue.main.async {
                MainActor.assumeIsolated { owner?.deliver(session: session, text: text, done: done) }
            }
        }
    }
}

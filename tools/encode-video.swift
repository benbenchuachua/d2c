// Encodes a list of image frames into an H.264 .mp4 with Apple's AVFoundation,
// so making the demo video needs no ffmpeg. With an audio file, it is muxed
// alongside as AAC (48 kHz stereo, 128 kbps) and trimmed to the video's length.
//
//   swift tools/encode-video.swift <frames.txt> <out.mp4> <fps> <width> <height> [audio.wav]
//
// frames.txt has one image path per output frame (paths may repeat).

import AVFoundation
import CoreGraphics
import Foundation
import ImageIO

let args = CommandLine.arguments
guard args.count == 6 || args.count == 7, let fps = Int32(args[3]), let width = Int(args[4]), let height = Int(args[5]) else {
    print("usage: encode-video.swift <frames.txt> <out.mp4> <fps> <width> <height> [audio.wav]")
    exit(2)
}
let frames = try String(contentsOfFile: args[1], encoding: .utf8).split(separator: "\n").map(String.init)
let outURL = URL(fileURLWithPath: args[2])
try? FileManager.default.removeItem(at: outURL)
let length = CMTime(value: CMTimeValue(frames.count), timescale: fps)

let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true // index first, so the site can start playing before it all loads
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: width,
    AVVideoHeightKey: height,
    AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: 6_000_000,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel
    ]
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32ARGB,
    kCVPixelBufferWidthKey as String: width,
    kCVPixelBufferHeightKey as String: height
])
writer.add(input)

// Audio: read the file as 16-bit interleaved PCM and hand it to an AAC input.
var audio: (input: AVAssetWriterInput, reader: AVAssetReader, output: AVAssetReaderTrackOutput)?
if args.count == 7 {
    let asset = AVURLAsset(url: URL(fileURLWithPath: args[6]))
    guard let track = try await asset.loadTracks(withMediaType: .audio).first else {
        print("failed: no audio track in \(args[6])")
        exit(1)
    }
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false
    ])
    reader.add(output)
    let audioInput = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 48_000,
        AVNumberOfChannelsKey: 2,
        AVEncoderBitRateKey: 128_000
    ])
    audioInput.expectsMediaDataInRealTime = false
    writer.add(audioInput)
    reader.startReading()
    audio = (audioInput, reader, output)
}

writer.startWriting()
writer.startSession(atSourceTime: .zero)

var cache: (path: String, image: CGImage)?
func image(_ path: String) -> CGImage? {
    if let cache, cache.path == path { return cache.image }
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
    cache = (path, img)
    return img
}

// Each input pulls its own data when the writer is ready, so the two tracks
// interleave instead of one waiting on the other.
let group = DispatchGroup()
var next = 0
group.enter()
input.requestMediaDataWhenReady(on: DispatchQueue(label: "video")) {
    while input.isReadyForMoreMediaData {
        guard next < frames.count else {
            input.markAsFinished()
            group.leave()
            return
        }
        let i = next
        next += 1
        guard let img = image(frames[i]), let pool = adaptor.pixelBufferPool else { continue }
        var buffer: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
        guard let pb = buffer else { continue }
        CVPixelBufferLockBaseAddress(pb, [])
        let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb), width: width, height: height, bitsPerComponent: 8,
                            bytesPerRow: CVPixelBufferGetBytesPerRow(pb), space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue)
        ctx?.interpolationQuality = .high
        ctx?.draw(img, in: CGRect(x: 0, y: 0, width: width, height: height))
        CVPixelBufferUnlockBaseAddress(pb, [])
        adaptor.append(pb, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: fps))
    }
}
if let audio {
    group.enter()
    audio.input.requestMediaDataWhenReady(on: DispatchQueue(label: "audio")) {
        while audio.input.isReadyForMoreMediaData {
            guard let sample = audio.output.copyNextSampleBuffer(),
                  CMTimeCompare(CMSampleBufferGetPresentationTimeStamp(sample), length) < 0 else {
                audio.input.markAsFinished()
                group.leave()
                return
            }
            audio.input.append(sample)
        }
    }
}
group.wait()

// Both tracks end exactly where the last frame ends.
writer.endSession(atSourceTime: length)
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
if writer.status == .completed {
    print("wrote \(outURL.path) (\(frames.count) frames at \(fps) fps\(audio == nil ? "" : ", AAC audio"))")
} else {
    print("failed: \(writer.error?.localizedDescription ?? "unknown")")
    exit(1)
}

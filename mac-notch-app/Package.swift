// swift-tools-version:5.10
import PackageDescription

let package = Package(
    name: "DrawToClaude",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "DrawToClaude",
            path: "Sources/DrawToClaude",
            linkerSettings: [
                .linkedFramework("Carbon"),
                .linkedFramework("ScreenCaptureKit"),
                .linkedFramework("Speech"),
                .linkedFramework("AVFoundation")
            ]
        )
    ]
)

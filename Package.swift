// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "JsonUI",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
    ],
    products: [
        .library(name: "JsonUI", targets: ["JsonUI"]),
        .library(name: "JsonUICore", targets: ["JsonUICore"]),
        // SVG の画像を描く任意の部品（#679）。入れたいアプリだけが使う。読むのも描くのも同じパッケージの MiniSVG（外部の依存なし）。
        .library(name: "JsonUISVG", targets: ["JsonUISVG"]),
        // SVG の読み手 MiniSVG（JsonUI に依存しない独立した部品。置き場所は svg/）。
        .library(name: "MiniSVG", targets: ["MiniSVG"]),
    ],
    targets: [
        // UI 非依存のコア（値・パス・Store・式言語・画面ドキュメント）。Linux でもテストできる。
        .target(
            name: "JsonUICore",
            path: "swift/Sources/JsonUICore"
        ),
        // SwiftUI のレンダラ。
        .target(
            name: "JsonUI",
            dependencies: ["JsonUICore"],
            path: "swift/Sources/JsonUI",
            // 理由の要る API（起動からの時間 systemUptime）を使うことの宣言。アプリの審査で要る。使う API を増やしたらここも足す。
            resources: [.copy("PrivacyInfo.xcprivacy")]
        ),
        // SVG を描く命令の木に読む（Foundation だけ。Linux でもテストできる）。いつでも別のパッケージに移せるように svg/ に置く。
        .target(
            name: "MiniSVG",
            path: "svg/swift/Sources/MiniSVG"
        ),
        // SVG の画像を CGImage に描く（MiniSVG のつなぎ）。見分け（isSVG）は Linux でも使え、描く所は CoreGraphics のある OS だけ。
        .target(
            name: "JsonUISVG",
            dependencies: ["MiniSVG"],
            path: "swift/Sources/JsonUISVG"
        ),
        .testTarget(
            name: "JsonUISVGTests",
            dependencies: ["JsonUISVG"],
            path: "swift/Tests/JsonUISVGTests"
        ),
        .testTarget(
            name: "MiniSVGTests",
            dependencies: ["MiniSVG"],
            path: "svg/swift/Tests/MiniSVGTests"
        ),
        .testTarget(
            name: "JsonUICoreTests",
            dependencies: ["JsonUICore"],
            path: "swift/Tests/JsonUICoreTests"
        ),
        .testTarget(
            name: "JsonUITests",
            dependencies: ["JsonUI"],
            path: "swift/Tests/JsonUITests"
        ),
    ]
)

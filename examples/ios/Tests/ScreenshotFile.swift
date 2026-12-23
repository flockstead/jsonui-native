import UIKit
import XCTest

/// 画面を画像にして、前に撮った画像（`examples/ios/screenshots`）と比べる。依存を足さず、UIKit だけで撮る。
///
/// - 撮るのは窓（`UIWindow`）の中身全体（シート・タブのバー・上のバーを含む。端末の状態のバーは含まない）。
/// - 色は sRGB の 8 ビットに固め、画素ごとに比べる。ガラスの見た目の OS の部品（浮いたタブのバー・丸い戻るボタン）は、
///   同じシミュレータでも描くたびに色が 1 チャンネルあたり ±2 ほどゆらぐので、差が ``tolerance`` 以下の画素は同じとみなす
///   （文字や部品の位置が変われば、差はこれよりずっと大きい）。さらに、差が ``tolerance`` を超える画素が
///   ``allowedPixels`` 個までなら同じとみなす（文字の縁の数画素のゆらぎ。1 pt ずれれば数百画素が変わる）。
/// - OS が描くガラスのバー（下のタブのバー・上のバー）の上だけは、色の差を ``barTolerance`` まで同じとみなす。ガラスは下を通る
///   中身をぼかして映し、同じ画面でも run ごとに 2 通りの色（1 チャンネルあたり数〜10 ほどの差）で描かれる（#286。浮いたタブのバーの
///   上で 1754 画素・4134 画素がそろって違った）。バーの場所は窓の中の `UITabBar`・`UINavigationBar` から取る（``barFrames(_:)``）。
///   iOS 26 の全画面でないシートのガラスの地も同じに扱う（``glassSheetFrames(_:)``）。
/// - 撮り直すのは、環境変数 `JSONUI_RECORD_SCREENSHOTS=1` のとき（`xcodebuild test` には
///   `TEST_RUNNER_JSONUI_RECORD_SCREENSHOTS=1` で渡す）。撮り直すときも先に比べ、許す差の中なら期待画像を書き換えない
///   （ゆらぎだけで画像のファイルが変わり、関係の無い画像が差分に出ないように）。書き換えないときは更新日時だけを今にする
///   （`scripts/ci-ios-screenshots.sh --record` が、今回の run で触らなかった古い画像を消す目印にする）。
///   違ったときは、比べるときと同じく窓から作り直して撮り直し、それでも違うときだけ書き換える（#299）。書き換えた理由は
///   `rewritten.txt` に残す（台本が CI のログに出す）。
/// - 違ったときは、今の画像を `JSONUI_SCREENSHOT_FAILURES`（無ければ一時フォルダ）の下に同じ名前で置く（CI が上げる）。
/// - OS のガラスのタブのバーは、選んだタブの下の光（丸い板）を、run ごとに 2 通りのどちらかで描く（バイトまで同じ 2 枚の間で
///   入れ替わる。同じ run の中では作り直しても同じ方。#299）。違いが OS のバーの上だけの絵は、2 つ目の期待画像
///   （`<名前>.bar.png`。``barVariantSuffix``）として持ち、どちらかと同じなら通す。撮り直すときに、期待画像との違いが
///   バーの上だけ（バーの外で違う画素が ``allowedPixels`` 個まで）で 2 つ目がまだ無ければ 2 つ目として書き、ほかで違う・
///   2 つ目ともまた違う（3 通り目）なら期待画像を書き換えて 2 つ目を消す。
enum ScreenshotFile {
    static let directory = SampleScreens.repository.appendingPathComponent("examples/ios/screenshots")

    static var recording: Bool { ProcessInfo.processInfo.environment["JSONUI_RECORD_SCREENSHOTS"] == "1" }

    /// 配置の段（幅 320・幅 768・いちばん大きい文字）を回すか。CI が見本・描き方の変わらない PR で `false` を渡す
    /// （`scripts/ci-changes.sh` の `ios_layout`。#1573）。渡されなければ回す（手元・main への push）。
    static var layoutPasses: Bool { ProcessInfo.processInfo.environment["JSONUI_LAYOUT_PASSES"] != "false" }

    static var failures: URL {
        ProcessInfo.processInfo.environment["JSONUI_SCREENSHOT_FAILURES"].map { URL(fileURLWithPath: $0) }
            ?? FileManager.default.temporaryDirectory.appendingPathComponent("jsonui-screenshot-failures")
    }

    /// 同じとみなす、1 チャンネルあたりの色の差（0〜255 のうち）。ゆらぎの最大の 2 に少し余裕を持たせる。
    static let tolerance = 3

    /// 同じとみなす、``tolerance`` を超えて違う画素の数（16 個まで）。画像は約 80 万〜140 万画素で、文字や部品が
    /// 1 pt（2 画素）ずれる・色が変わると数百画素以上が変わるので、本当の変化はこれを大きく超える。
    static let allowedPixels = 16

    /// ``differingPixels(_:_:)`` の結果を、同じとみなすか（-1 は大きさが違う）。
    static func accepts(_ difference: Int) -> Bool {
        difference >= 0 && difference <= allowedPixels
    }

    /// OS のガラスのバーの上で同じとみなす、1 チャンネルあたりの色の差。ガラスは run ごとに 2 通りの絵に分かれ、24 では
    /// 選んだタブの光の所が足りなかった（#299。`catalog-accessibility` の dark・xxxLarge で、24 を超えた画素の差は平均 24〜36。
    /// 同じ期待画像で、通る run と、同じ 53 画素・607 画素だけ違う run があった）。タブの文字・アイコンの色が変わったとき
    /// （白・黒の地に濃い色で、差は 100 以上）は見逃さない大きさにする。
    static let barTolerance = 64

    /// OS のバーの上だけ違う、2 つ目の期待画像の名前の後ろに付ける文字（`<名前>.bar.png`）。
    static let barVariantSuffix = ".bar"

    /// ``barFrames(_:)`` の四角を広げる幅（pt）。ガラスの影・縁の光はバーの枠の少し外まで描かれる。
    static let barMargin: CGFloat = 8

    /// 撮る画像の倍率（端末の倍率によらず 2 倍に固める。画像を小さく保つ）。
    static let scale: CGFloat = 2

    /// 窓の中身を画像にする。
    @MainActor
    static func capture(_ window: UIWindow) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = true
        format.preferredRange = .standard
        return UIGraphicsImageRenderer(bounds: window.bounds, format: format).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
    }

    /// 窓の中の OS のバー（`UITabBar`・`UINavigationBar`）の場所（窓の座標、pt）。``barMargin`` だけ広げる。
    /// 隠れているバーは入れない。
    @MainActor
    static func barFrames(_ window: UIWindow) -> [CGRect] {
        var frames: [CGRect] = []
        var pending: [UIView] = [window]
        while let view = pending.popLast() {
            guard !view.isHidden, view.alpha > 0 else { continue }
            if view is UITabBar || view is UINavigationBar {
                frames.append(view.convert(view.bounds, to: window).insetBy(dx: -barMargin, dy: -barMargin))
                continue
            }
            pending.append(contentsOf: view.subviews)
        }
        frames.append(contentsOf: glassSheetFrames(window))
        return frames
    }

    /// 窓の上に出ている、中身の高さのシート（`sheet` の止まり位置が全画面でないもの）の場所（窓の座標、pt）。
    /// iOS 26 からは、全画面でないシートの地もガラスで、後ろの画面（ガラスのタブのバーを含む）をぼかして映すので、
    /// バーと同じく run ごとに色がゆらぐ（`catalog-panel-sheet` で、シートの上の 8000〜11000 画素が平均 3〜7 だけ違った）。
    @MainActor
    static func glassSheetFrames(_ window: UIWindow) -> [CGRect] {
        guard #available(iOS 26.0, *) else { return [] }
        var frames: [CGRect] = []
        var presented = window.rootViewController?.presentedViewController
        while let controller = presented {
            if controller.modalPresentationStyle == .pageSheet || controller.modalPresentationStyle == .formSheet,
               let view = controller.presentationController?.presentedView ?? controller.view, view.window === window,
               view.convert(view.bounds, to: window).height < window.bounds.height - 1 {
                frames.append(view.convert(view.bounds, to: window).insetBy(dx: -barMargin, dy: -barMargin))
            }
            presented = controller.presentedViewController
        }
        return frames
    }

    /// 作り直して撮り直したら期待画像と同じになった画面を、``failures`` の `retried.txt` に 1 行ずつ足す
    /// （`scripts/ci-ios-screenshots.sh` が警告に出す）。書けなくてもテストは落とさない（比べた結果は同じなので）。
    static func noteRetried(_ name: String, attempts: Int) {
        appendNote("retried.txt", "\(name)（\(attempts) 回目で期待画像と同じ）")
    }

    /// ``failures`` の `file` に 1 行足す（`scripts/ci-ios-screenshots.sh` が CI のログに出す）。書けなくてもテストは落とさない。
    static func appendNote(_ name: String, _ text: String) {
        let file = failures.appendingPathComponent(name)
        let line = Data("\(text)\n".utf8)
        do {
            try FileManager.default.createDirectory(at: failures, withIntermediateDirectories: true)
            if let handle = FileHandle(forWritingAtPath: file.path) {
                defer { try? handle.close() }
                try handle.seekToEnd()
                try handle.write(contentsOf: line)
            } else {
                try line.write(to: file)
            }
        } catch {
            print("\(name) を書けない: \(error)")
        }
    }

    /// 期待画像があるか。
    static func hasExpected(name: String) -> Bool {
        FileManager.default.fileExists(atPath: directory.appendingPathComponent("\(name).png").path)
    }

    /// `name`（`<アプリ>/<画面>` など。拡張子なし）の期待画像と比べる。撮り直すときは書き込む。
    /// `bars` は OS のバーの場所（``barFrames(_:)``。そこだけ色の差を ``barTolerance`` まで許す）。
    static func verify(
        _ image: UIImage, name: String, bars: [CGRect] = [], file: StaticString = #filePath, line: UInt = #line
    ) {
        let expected = directory.appendingPathComponent("\(name).png")
        let variant = directory.appendingPathComponent("\(name)\(barVariantSuffix).png")
        if recording {
            do {
                if matches(image, name: name, bars: bars) {
                    // 2 つ目の期待画像も、今回の run で使ったものとして残す（台本が触らなかった画像を消すので）。
                    for url in [expected, variant] where FileManager.default.fileExists(atPath: url.path) {
                        try FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
                    }
                    return
                }
                // 期待画像との違いが OS のバーの上だけなら、2 つ目の期待画像として書く（ガラスの 2 通りの絵。#299）。
                // 2 つ目が既にあってどちらとも違うなら、3 通り目なのでバーの見た目が本当に変わったとみなし、下で期待画像を書き換える
                // （バーの見た目を変えた PR で、古い絵が 2 つ目として残って通り続けないように）。
                if !bars.isEmpty, !FileManager.default.fileExists(atPath: variant.path), let reference = expectedImage(name: name), let actual = pixels(image),
                   accepts(differingPixels(actual, reference.pixels, bars: bars, barLimit: .max)) {
                    guard let png = image.pngData() else {
                        XCTFail("\(name): PNG にできない", file: file, line: line)
                        return
                    }
                    print("撮り直し: \(name) の OS のバーの上だけ違う絵を、2 つ目の期待画像として書く")
                    appendNote("rewritten.txt", "\(name)（OS のバーの上だけ違う。2 つ目の期待画像 \(name)\(barVariantSuffix).png に書く）")
                    try png.write(to: variant)
                    try FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: expected.path)
                    references.forget(name + barVariantSuffix)
                    return
                }
                // 書き換える理由（何画素がどこで違ったか）をログに出す。揺れで書き換わる画像が増えたら、場所から原因を探せるように（#299）
                if let reference = expectedImage(name: name), let actual = pixels(image) {
                    let difference = differingPixels(actual, reference.pixels, bars: bars)
                    let count = difference < 0 ? "大きさ" : "\(difference) 画素"
                    let place = difference < 0 ? "" : "\n" + describeDifference(image, reference.image, bars: bars)
                    print("撮り直し: \(name) を書き換える（期待画像と\(count)が違う）\(place)")
                    appendNote("rewritten.txt", "\(name)（期待画像と\(count)が違う）\(place.replacingOccurrences(of: "\n", with: " / "))")
                }
                // PNG にするのは書くときだけ（150 枚ほど撮るので、比べるだけの画面で毎回作らない）
                guard let png = image.pngData() else {
                    XCTFail("\(name): PNG にできない", file: file, line: line)
                    return
                }
                try FileManager.default.createDirectory(at: expected.deletingLastPathComponent(), withIntermediateDirectories: true)
                try png.write(to: expected)
                // 期待画像を書き換えたら、前の絵に合わせた 2 つ目の期待画像は使えないので消す。
                if FileManager.default.fileExists(atPath: variant.path) { try FileManager.default.removeItem(at: variant) }
                references.forget(name)
                references.forget(name + barVariantSuffix)
            } catch {
                XCTFail("\(name): 書き込めない: \(error)", file: file, line: line)
            }
            return
        }
        // 比べるとき（CI）は、期待画像が無ければ落とす（見本に画面を足して撮り直し忘れたまま、比べずに通さない）。
        guard let reference = expectedImage(name: name) else {
            XCTFail("\(name): 期待画像 \(expected.path) が無い（TEST_RUNNER_JSONUI_RECORD_SCREENSHOTS=1 で撮る）", file: file, line: line)
            return
        }
        let difference = pixels(image).map { differingPixels($0, reference.pixels, bars: bars) } ?? -1
        if !accepts(difference), !matchesVariant(image, name: name, bars: bars) {
            let actual = failures.appendingPathComponent("\(name).png")
            try? FileManager.default.createDirectory(at: actual.deletingLastPathComponent(), withIntermediateDirectories: true)
            if let png = image.pngData() {
                try? png.write(to: actual)
            }
            let count = difference < 0 ? "大きさ" : "\(difference) 画素"
            // 画像を落とさずに場所が分かるよう、違う画素を囲む四角（pt）と、粗い地図をログに出す（#286）。
            let place = difference < 0 ? "" : "\n" + describeDifference(image, reference.image, bars: bars)
            XCTFail("\(name): 期待画像と\(count)が違う（今の画像: \(actual.path)）\(place)", file: file, line: line)
        }
    }

    /// 期待画像があり、許す差の中で同じか。
    static func matches(_ image: UIImage, name: String, bars: [CGRect] = []) -> Bool {
        guard let reference = expectedImage(name: name), let actual = pixels(image) else { return false }
        return accepts(differingPixels(actual, reference.pixels, bars: bars)) || matchesVariant(image, name: name, bars: bars)
    }

    /// OS のバーの上だけ違う 2 つ目の期待画像（`<名前>.bar.png`）があり、許す差の中で同じか。
    static func matchesVariant(_ image: UIImage, name: String, bars: [CGRect]) -> Bool {
        guard !bars.isEmpty, let variant = expectedImage(name: name + barVariantSuffix), let actual = pixels(image) else { return false }
        return accepts(differingPixels(actual, variant.pixels, bars: bars))
    }

    /// 期待画像（PNG を読んで画素の並びにしたもの）。無ければ `nil`。
    /// 1 枚を撮るあいだに同じ期待画像と何度も比べる（撮り直しの判定・作り直しの判定・``verify(_:name:bars:file:line:)``）ので、
    /// 最後に読んだ 2 枚（期待画像と 2 つ目）だけを覚えておく（全部を覚えると 1 枚 5 MB ほどが 150 枚を超える）。
    private static func expectedImage(name: String) -> (image: UIImage, pixels: Pixels)? {
        if let cached = references.get(name) { return cached }
        let expected = directory.appendingPathComponent("\(name).png")
        guard let data = try? Data(contentsOf: expected), let image = UIImage(data: data), let decoded = pixels(image) else {
            return nil
        }
        references.set(name, (image, decoded))
        return (image, decoded)
    }

    private static let references = ReferenceCache()

    /// 色の差が許す差（``tolerance``。`bars` の上は ``barTolerance``）を超える画素の数。大きさが違えば -1。
    static func differingPixels(_ a: UIImage, _ b: UIImage, bars: [CGRect] = []) -> Int {
        guard let left = pixels(a), let right = pixels(b) else { return -1 }
        return differingPixels(left, right, bars: bars)
    }

    /// 画像どうしの ``differingPixels(_:_:bars:)`` の、画素の並びにしたものどうしの版（落ち着くのを待つあいだ、前の絵を並びのまま持つ）。
    /// `barLimit` は `bars` の上で許す色の差（既定は ``barTolerance``。`UInt8.max` ならバーの上は比べない）。
    static func differingPixels(_ left: Pixels, _ right: Pixels, bars: [CGRect] = [], barLimit: UInt8 = UInt8(barTolerance)) -> Int {
        guard left.width == right.width, left.height == right.height else { return -1 }
        // 落ち着くのを待つあいだの続けて撮った絵や、ゆらぎの無い画面は、バイトまで同じことが多い。画素ごとの比べを飛ばす
        if left.bytes == right.bytes { return 0 }
        let limits = toleranceMap(width: left.width, height: left.height, bars: bars, barLimit: barLimit)
        var count = 0
        left.bytes.withUnsafeBufferPointer { l in
            right.bytes.withUnsafeBufferPointer { r in
                limits.withUnsafeBufferPointer { t in
                    var i = 0
                    while i < l.count {
                        let limit = Int(t[i / 4])
                        if abs(Int(l[i]) - Int(r[i])) > limit || abs(Int(l[i + 1]) - Int(r[i + 1])) > limit
                            || abs(Int(l[i + 2]) - Int(r[i + 2])) > limit || abs(Int(l[i + 3]) - Int(r[i + 3])) > limit {
                            count += 1
                        }
                        i += 4
                    }
                }
            }
        }
        return count
    }

    /// 画素ごとの許す色の差（`width`×`height`。`bars`（pt）の上は ``barTolerance``、ほかは ``tolerance``）。
    static func toleranceMap(width: Int, height: Int, bars: [CGRect], barLimit: UInt8 = UInt8(barTolerance)) -> [UInt8] {
        var limits = [UInt8](repeating: UInt8(tolerance), count: width * height)
        for bar in bars {
            let pixels = CGRect(x: bar.minX * scale, y: bar.minY * scale, width: bar.width * scale, height: bar.height * scale)
                .intersection(CGRect(x: 0, y: 0, width: width, height: height))
            guard !pixels.isNull, !pixels.isEmpty else { continue }
            let minX = Int(pixels.minX.rounded(.down)), maxX = Int(pixels.maxX.rounded(.up))
            let minY = Int(pixels.minY.rounded(.down)), maxY = Int(pixels.maxY.rounded(.up))
            for y in minY..<maxY {
                for x in minX..<maxX { limits[y * width + x] = barLimit }
            }
        }
        return limits
    }

    /// 違う画素の場所の説明: 囲む四角（pt）・違う画素の平均の色（期待 → 今）・粗い地図（1 マスは 20 pt 四方、`#` が違うマス）。
    static func describeDifference(_ actual: UIImage, _ expected: UIImage, bars: [CGRect] = []) -> String {
        guard let a = pixels(actual), let e = pixels(expected), a.width == e.width, a.height == e.height else { return "" }
        let limits = toleranceMap(width: a.width, height: a.height, bars: bars)
        let cell = Int(20 * scale)
        let columns = (a.width + cell - 1) / cell
        let rows = (a.height + cell - 1) / cell
        var marked = [Bool](repeating: false, count: columns * rows)
        var minX = Int.max, minY = Int.max, maxX = -1, maxY = -1
        var sumA = [0, 0, 0], sumE = [0, 0, 0], count = 0
        for y in 0..<a.height {
            for x in 0..<a.width {
                let i = (y * a.width + x) * 4
                var differs = false
                for c in 0..<4 where abs(Int(a.bytes[i + c]) - Int(e.bytes[i + c])) > Int(limits[i / 4]) { differs = true }
                guard differs else { continue }
                minX = min(minX, x); minY = min(minY, y); maxX = max(maxX, x); maxY = max(maxY, y)
                marked[(y / cell) * columns + x / cell] = true
                for c in 0..<3 {
                    sumA[c] += Int(a.bytes[i + c])
                    sumE[c] += Int(e.bytes[i + c])
                }
                count += 1
            }
        }
        guard count > 0 else { return "" }
        let s = Int(scale)
        let hex = { (sum: [Int]) in sum.map { String(format: "%02X", $0 / count) }.joined() }
        var lines = [
            "違う画素を囲む四角（pt）: x \(minX / s)〜\(maxX / s)、y \(minY / s)〜\(maxY / s)（画面 \(a.width / s)×\(a.height / s)）",
            "違う画素の平均の色: 期待 #\(hex(sumE)) → 今 #\(hex(sumA))",
            "OS のバーとして色の差を緩めた四角（pt）: "
                + (bars.isEmpty ? "なし" : bars.map { "x \(Int($0.minX))〜\(Int($0.maxX))、y \(Int($0.minY))〜\(Int($0.maxY))" }.joined(separator: " / ")),
            "地図（1 マス 20 pt、# が違う）:",
        ]
        for row in 0..<rows {
            lines.append(String((0..<columns).map { marked[row * columns + $0] ? "#" : "." }))
        }
        return lines.joined(separator: "\n")
    }

    /// 画像の sRGB の RGBA 8 ビットの画素の並び。
    struct Pixels: Sendable {
        let width: Int
        let height: Int
        let bytes: [UInt8]
    }

    /// sRGB の RGBA 8 ビットの画素の並び（PNG の読み書きで色の空間が変わっても、同じ物差しで比べる）。
    static func pixels(_ image: UIImage) -> Pixels? {
        guard let cgImage = image.cgImage, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        let width = cgImage.width
        let height = cgImage.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        let drawn = bytes.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(
                data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            context.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
            return true
        }
        return drawn ? Pixels(width: width, height: height, bytes: bytes) : nil
    }
}

/// 最後に読んだ期待画像 2 枚（期待画像と、OS のバーの上だけ違う 2 つ目。``ScreenshotFile`` の中だけで使う。どのスレッドから
/// 呼ばれても壊れないよう、鍵で守る）。
private final class ReferenceCache: @unchecked Sendable {
    private let lock = NSLock()
    private var recent: [(name: String, image: UIImage, pixels: ScreenshotFile.Pixels)] = []

    func get(_ name: String) -> (image: UIImage, pixels: ScreenshotFile.Pixels)? {
        lock.lock()
        defer { lock.unlock() }
        guard let found = recent.first(where: { $0.name == name }) else { return nil }
        return (found.image, found.pixels)
    }

    func set(_ name: String, _ value: (image: UIImage, pixels: ScreenshotFile.Pixels)) {
        lock.lock()
        defer { lock.unlock() }
        recent.removeAll { $0.name == name }
        recent.append((name, value.image, value.pixels))
        if recent.count > 2 { recent.removeFirst() }
    }

    /// 期待画像を書き換えたら忘れる（次に比べるときに読み直す）。
    func forget(_ name: String) {
        lock.lock()
        defer { lock.unlock() }
        recent.removeAll { $0.name == name }
    }
}

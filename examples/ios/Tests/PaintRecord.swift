import Foundation
import SduiNative
import SduiNativeCore

/// 描画の記録（Android の `PaintRecord` と同じ）。見本の画面で、部品が実際に使った大きさ・位置・塗り・角丸・枠線・
/// 余白・文字の見た目を、絵でなく文字で書き出し、前に書き出したもの（`examples/ios/paint/<アプリ>/<画面>.txt`）と比べる。
/// どの部品の何が変わったかがそのまま差分に出て、画素のゆらぎで落ちない。
///
/// ノード 1 つに 1 行（場所の順）：`<場所>[<項目のキー>] <type>[ #id] @<x>,<y> <幅>x<高さ>` に、レンダラがその枠に掛けたスタイル
/// （``SduiLayoutRecorder/Frame/style``）と文字の見た目（``SduiLayoutRecorder/Frame/textStyle``）のうち書いたものを足す
/// （Android と同じ書き方。大きさは OS の文字の幅で違うので、比べるのは同じ OS の記録どうし）。SwiftUI は描いた文字の見た目を
/// 外から読めないので、Android の `text "…"` の行は無い。
///
/// 長さは pt（四捨五入）。位置と大きさ（`@x,y`・`幅x高さ`）は 1 までの違いを同じとみなす（丸めのゆらぎ）。ほかの値は文字どおりに比べる。
/// 書き出すのはスクショを撮り直すとき（`SDUI_RECORD_SCREENSHOTS=1`。PR のラベル `record-screenshots`）。違うときだけ書き換える。
enum PaintRecord {
    static let directory = SampleScreens.repository.appendingPathComponent("examples/ios/paint")

    /// 画面の記録。[pixels] は窓の絵（倍率 [scale]。nil なら塗りの色を絵から読まない）。
    @MainActor
    static func lines(_ recorder: SduiLayoutRecorder, pixels: ScreenshotFile.Pixels?, scale: CGFloat, hidden: [CGRect] = []) -> [String] {
        let frames = recorder.frames
        let lazy = frames.filter { lazyTypes.contains($0.type) }.map { Placed(location: $0.location, itemKeys: $0.itemKeys, bounds: $0.bounds) }
        return frames
            .filter { !outsideLazyContainer(Placed(location: $0.location, itemKeys: $0.itemKeys, bounds: $0.bounds), lazy) }
            .map { frame in
                let painted = pixels.map { drawn(frame, frames, $0, scale: scale, hidden: hidden) } ?? ""
                return (key: [frame.location, frame.itemKeys.joined(separator: ",")], line: painted.isEmpty ? node(frame) : node(frame) + " " + painted)
            }
            .sorted { ($0.key[0], $0.key[1]) < ($1.key[0], $1.key[1]) }
            .map(\.line)
    }

    /// 項目を前もって・遅れて作る部品（SwiftUI の LazyVStack・LazyVGrid）。作っておく項目の数が run ごとに揺れる。
    static let lazyTypes: Set<String> = ["list", "grid"]

    /// 記録の判定に使う枠（場所・項目のキー・外枠）。
    struct Placed {
        let location: String
        let itemKeys: [String]
        let bounds: CGRect
    }

    /// [frame] が、囲む `list`・`grid`（[containers]）の枠とまったく重ならない項目の中のノードか。SwiftUI は見えている所の外の
    /// 項目も前もって作り、その数が run ごとに揺れる（チャットの一覧で、上に外れた 2 項目が出たり出なかったりした）ので、
    /// 記録から外す。見える所に少しでもかかる項目は残す。
    static func outsideLazyContainer(_ frame: Placed, _ containers: [Placed]) -> Bool {
        guard !frame.itemKeys.isEmpty else { return false }
        return containers.contains { list in
            guard frame.location.hasPrefix(list.location + "."), frame.itemKeys.count > list.itemKeys.count,
                  Array(frame.itemKeys.prefix(list.itemKeys.count)) == list.itemKeys else { return false }
            let shared = list.bounds.intersection(frame.bounds)
            return shared.isNull || shared.width <= 0 || shared.height <= 0
        }
    }

    /// ノード 1 つの行。
    static func node(_ frame: SduiLayoutRecorder.Frame) -> String {
        var line = frame.location
        if !frame.itemKeys.isEmpty { line += "[" + frame.itemKeys.joined(separator: ",") + "]" }
        line += " " + frame.type
        if let id = frame.id { line += " #" + id }
        line += " @\(round(frame.bounds.minX)),\(round(frame.bounds.minY)) \(round(frame.bounds.width))x\(round(frame.bounds.height))"
        if let style = frame.style.map(style), !style.isEmpty { line += " " + style }
        if let text = frame.textStyle.map(textStyle), !text.isEmpty { line += " | " + text }
        return line
    }

    /// 塗り・枠線を書いたノードの、描いた絵から読んだ色（実際に描かれた色。Android の `PaintRecord.drawn` と同じ）。`fill=` は枠の中
    /// （縁 2px と、中のノードの枠を除く）でいちばん多い色、`tl=` は左上の角から 1px 内の色（角丸なら外の地の色）、`edge=` は
    /// 枠線を書いたとき上の辺の真ん中の線の色。絵の外にはみ出したノードは読まない。
    /// OS のバー（[hidden]、pt）の上の画素は読まない（ガラスのバーは run ごとに 2 通りに描き、下のノードの色でもない）。文字は
    /// バーにかかれば読まない。
    static func drawn(
        _ frame: SduiLayoutRecorder.Frame, _ frames: [SduiLayoutRecorder.Frame], _ pixels: ScreenshotFile.Pixels, scale: CGFloat,
        hidden: [CGRect] = []
    ) -> String {
        if frame.type == "text" {
            return hidden.contains(where: { $0.intersects(frame.bounds) }) ? "" : ink(frame, pixels, scale: scale)
        }
        func covered(_ x: Int, _ y: Int) -> Bool {
            let point = CGPoint(x: (CGFloat(x) + 0.5) / scale, y: (CGFloat(y) + 0.5) / scale)
            return hidden.contains { $0.contains(point) }
        }
        guard let style = frame.style, style.background != nil || style.border != nil else { return "" }
        let b = frame.bounds
        let left = Int((b.minX * scale).rounded())
        let top = Int((b.minY * scale).rounded())
        let right = Int((b.maxX * scale).rounded())
        let bottom = Int((b.maxY * scale).rounded())
        guard inside(left, top, right, bottom, pixels, scale: scale) else { return "" }
        let inner = frames.filter { other in
            other.location != frame.location || other.itemKeys != frame.itemKeys
        }.map(\.bounds).filter { $0.width > 0 && $0.minX >= b.minX && $0.minY >= b.minY && $0.maxX <= b.maxX && $0.maxY <= b.maxY }
        var parts: [String] = []
        if style.background != nil {
            var colors: [UInt32] = []
            // 2 px おき（@2x の絵で 1pt に 1 つ）に読む。
            for y in stride(from: top + 2, to: bottom - 2, by: 2) {
                for x in stride(from: left + 2, to: right - 2, by: 2) {
                    let point = CGPoint(x: (CGFloat(x) + 0.5) / scale, y: (CGFloat(y) + 0.5) / scale)
                    if !inner.contains(where: { $0.contains(point) }), !hidden.contains(where: { $0.contains(point) }) {
                        colors.append(pixels.rgb(x, y))
                    }
                }
            }
            if colors.count >= 16 { parts.append("fill=\(rgb(ContrastCheck.mode(colors)))") }
        }
        if !covered(left + 1, top + 1) { parts.append("tl=\(rgb(pixels.rgb(left + 1, top + 1)))") }
        if let border = style.border {
            let inset = max(0, Int(CGFloat(border.width) * scale / 2))
            let edge = (x: (left + right) / 2, y: min(top + inset, bottom - 1))
            if !covered(edge.x, edge.y) { parts.append("edge=\(rgb(pixels.rgb(edge.x, edge.y)))") }
        }
        return parts.joined(separator: " ")
    }

    /// 文字のノードの、描いた文字の色（`ink=`。枠の中でいちばん多い色＝地から、いちばん離れた画素の色）。SwiftUI は描いた文字の
    /// 見た目を外から読めないので、絵から読む（Android は Text に渡った色を `text` の行に書く）。塗りも書いていれば塗りの色も書く。
    private static func ink(_ frame: SduiLayoutRecorder.Frame, _ pixels: ScreenshotFile.Pixels, scale: CGFloat) -> String {
        guard let text = frame.text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return "" }
        let b = frame.bounds
        let left = Int((b.minX * scale).rounded())
        let top = Int((b.minY * scale).rounded())
        let right = Int((b.maxX * scale).rounded())
        let bottom = Int((b.maxY * scale).rounded())
        guard inside(left, top, right, bottom, pixels, scale: scale) else { return "" }
        var colors: [UInt32] = []
        for y in top..<bottom {
            for x in left..<right { colors.append(pixels.rgb(x, y)) }
        }
        let background = ContrastCheck.mode(colors)
        func distance(_ c: UInt32) -> Int {
            abs(Int(c >> 16 & 0xFF) - Int(background >> 16 & 0xFF)) + abs(Int(c >> 8 & 0xFF) - Int(background >> 8 & 0xFF))
                + abs(Int(c & 0xFF) - Int(background & 0xFF))
        }
        var far = background
        var farthest = -1
        for c in colors {
            let d = distance(c)
            if d > farthest { far = c; farthest = d }
        }
        var parts: [String] = []
        if frame.style?.background != nil { parts.append("fill=\(rgb(background))") }
        parts.append("ink=\(rgb(far))")
        return parts.joined(separator: " ")
    }

    /// 枠が絵の内にあり、窓の端から ``edgeMargin`` pt 以上離れ、4px 以上の大きさか（端ちょうどのノードで色の項目があったり
    /// 無かったりしないように）。
    private static func inside(_ left: Int, _ top: Int, _ right: Int, _ bottom: Int, _ pixels: ScreenshotFile.Pixels, scale: CGFloat) -> Bool {
        let margin = Int(edgeMargin * scale)
        return left >= margin && top >= margin && right <= pixels.width - margin && bottom <= pixels.height - margin
            && right - left >= 4 && bottom - top >= 4
    }

    /// 色を読まない窓の端の幅（pt）。
    static let edgeMargin: CGFloat = 2

    private static func rgb(_ value: UInt32) -> String { String(format: "#%06X", value & 0xFFFFFF) }

    /// スタイルのうち書いたもの（Android の `PaintRecord.style` と同じ書き方）。
    static func style(_ style: SduiStyle) -> String {
        var parts: [String] = []
        if let p = style.padding { parts.append("pad=\(num(p.top)),\(num(p.end)),\(num(p.bottom)),\(num(p.start))") }
        if let w = style.width { parts.append("w=\(size(w))") }
        if let h = style.height { parts.append("h=\(size(h))") }
        if let r = style.aspectRatio { parts.append("ratio=\(num(r))") }
        if let bg = style.background { parts.append("bg=\(hex(bg))") }
        if let g = style.backgroundGradient { parts.append("bg=\(gradient(g))") }
        if let r = style.cornerRadii {
            parts.append(r.isUniform ? "r=\(num(r.topStart))" : "r=\(num(r.topStart)),\(num(r.topEnd)),\(num(r.bottomEnd)),\(num(r.bottomStart))")
        }
        if let b = style.border { parts.append("border=\(num(b.width))\(hex(b.color))") }
        if let o = style.opacity { parts.append("opacity=\(num(o))") }
        if let s = style.shadow { parts.append("shadow=\(num(s.x)),\(num(s.y)),\(num(s.blur))\(hex(s.color))") }
        if let b = style.blur { parts.append("blur=\(num(b))") }
        if let m = style.material { parts.append("material=\(m.rawValue)") }
        if let o = style.offset { parts.append("offset=\(num(o.x)),\(num(o.y))") }
        if let e = style.ignoresSafeArea { parts.append("ignoresSafeArea=\(e.rawValue)") }
        if let e = style.backgroundIgnoresSafeArea { parts.append("backgroundIgnoresSafeArea=\(e.rawValue)") }
        return parts.joined(separator: " ")
    }

    /// 文字の見た目のうち書いたもの（Android の `PaintRecord.textStyle` と同じ書き方）。
    static func textStyle(_ style: SduiTextStyle) -> String {
        var parts: [String] = []
        if let v = style.fontSize { parts.append("font=\(num(v))") }
        if let v = style.fontWeight { parts.append("weight=\(v)") }
        if let v = style.fontFamily { parts.append("family=\(v.rawValue)") }
        if style.italic == true { parts.append("italic") }
        if let g = style.colorGradient {
            parts.append("color=\(gradient(g))")
        } else if let c = style.color {
            parts.append("color=\(hex(c))")
        }
        if let v = style.textAlign { parts.append("align=\(v.rawValue)") }
        if let v = style.maxLines { parts.append("maxLines=\(v)") }
        if let v = style.lineHeight { parts.append("lh=\(num(v))") }
        if let v = style.letterSpacing { parts.append("ls=\(num(v))") }
        if let v = style.textDecoration { parts.append("deco=\(v.rawValue)") }
        if let v = style.minimumScaleFactor { parts.append("minScale=\(num(v))") }
        if style.clipsOverflow { parts.append("clip") }
        return parts.joined(separator: " ")
    }

    /// 記録 [expected] と今の記録 [actual] の違い（1 件 1 行。同じなら空）。
    static func differences(_ expected: [String], _ actual: [String]) -> [String] {
        var out: [String] = []
        for i in 0..<max(expected.count, actual.count) {
            let e = i < expected.count ? expected[i] : nil
            let a = i < actual.count ? actual[i] : nil
            if let e, let a, same(e, a) { continue }
            out.append("\(i + 1) 行目 前: \(e ?? "（無い）") / 今: \(a ?? "（無い）")")
            if out.count >= 20 {
                out.append("（ほかにも違いがある。前と今の行の数 \(expected.count) / \(actual.count)）")
                break
            }
        }
        return out
    }

    /// 2 行が同じか。位置（`@x,y`）と大きさ（`幅x高さ`）の数は 1 までの違いを許す。
    static func same(_ expected: String, _ actual: String) -> Bool {
        if expected == actual { return true }
        let e = expected.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        let a = actual.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        guard e.count == a.count else { return false }
        return zip(e, a).allSatisfy { $0 == $1 || near($0, $1) }
    }

    private static func near(_ e: String, _ a: String) -> Bool {
        // 絵から読んだ色（fill・tl・edge・ink）は 1 チャンネルあたり 3 までの違いを許す（画素のゆらぎ。スクショの比べと同じ）。
        for name in ["fill=#", "tl=#", "edge=#", "ink=#"] where e.hasPrefix(name) {
            guard a.hasPrefix(name), let x = UInt32(e.dropFirst(name.count), radix: 16), let y = UInt32(a.dropFirst(name.count), radix: 16),
                  e.count == name.count + 6, a.count == name.count + 6 else { return false }
            // 角の色は角丸の縁のにじみの画素なので、後ろの色のわずかな違いで揺れる（動きの見本で 4 揺れた。Android と同じ 12 まで）。
            let tolerance = name == "tl=#" ? 12 : 3
            return [16, 8, 0].allSatisfy { abs(Int(x >> UInt32($0) & 0xFF) - Int(y >> UInt32($0) & 0xFF)) <= tolerance }
        }
        func pair(_ token: String) -> (Int, Int, Bool)? {
            let position = token.hasPrefix("@")
            let body = position ? String(token.dropFirst()) : token
            let parts = body.split(separator: position ? "," : "x", omittingEmptySubsequences: false)
            guard parts.count == 2, let x = Int(parts[0]), let y = Int(parts[1]) else { return nil }
            return (x, y, position)
        }
        guard let pe = pair(e), let pa = pair(a), pe.2 == pa.2 else { return false }
        return abs(pe.0 - pa.0) <= 1 && abs(pe.1 - pa.1) <= 1
    }

    /// `<アプリ>/<名前>` の記録と比べ、違いを返す（撮り直しなら、違うときだけ書き換えて空を返す）。
    static func verify(_ name: String, _ actual: [String]) -> [String] {
        let file = directory.appendingPathComponent("\(name).txt")
        let expected = (try? String(contentsOf: file, encoding: .utf8)).map {
            $0.split(separator: "\n", omittingEmptySubsequences: true).map(String.init)
        }
        if ScreenshotFile.recording {
            if let expected, differences(expected, actual).isEmpty {
                // 今回の run で確かめたものとして残す（台本が触らなかった記録を消すので）。
                do {
                    try FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: file.path)
                } catch {
                    return ["描画の記録 \(file.path) の更新日時を書けない: \(error)"]
                }
                return []
            }
            do {
                try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                try Data((actual.joined(separator: "\n") + "\n").utf8).write(to: file)
            } catch {
                return ["描画の記録 \(file.path) を書けない: \(error)"]
            }
            return []
        }
        guard let expected else { return ["描画の記録 \(file.path) が無い（PR にラベル record-screenshots を付けて書き出す）"] }
        return differences(expected, actual).map { "描画の記録 \(name): \($0)" }
    }

    private static func round(_ value: CGFloat) -> Int { value.isFinite && abs(value) < 1e9 ? Int(value.rounded()) : 0 }

    private static func size(_ size: SduiSize) -> String {
        switch size {
        case let .fixed(value): num(value)
        case .fill: "fill"
        }
    }

    private static func gradient(_ gradient: SduiGradient) -> String {
        (gradient.radial != nil ? "radial(" : "linear(") + gradient.stops.map { hex($0.color) }.joined(separator: ">") + ")"
    }

    /// 数（整数なら小数点なし、ほかは小数 2 桁まで。Android と同じ）。
    static func num(_ value: Double) -> String {
        guard value.isFinite, abs(value) < 1e15 else { return String(value) }
        if value == value.rounded() { return String(Int(value)) }
        var text = String(format: "%.2f", locale: Locale(identifier: "en_US_POSIX"), value)
        while text.hasSuffix("0") { text.removeLast() }
        if text.hasSuffix(".") { text.removeLast() }
        return text
    }

    static func hex(_ color: SduiColor) -> String {
        String(format: "#%02X%02X%02X", color.red, color.green, color.blue) + (color.alpha == 255 ? "" : String(format: "%02X", color.alpha))
    }
}

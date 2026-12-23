import Foundation

/// パスのデータ（`d`）と基本図形を、絶対座標の `move`・`line`・`cubic`・`close` に直す。Kotlin の `SvgPathData` と同じ。
enum SVGPathData {
    typealias Segment = SVGDocument.PathSegment

    /// 円を 4 つの 3 次曲線で近似するときの、制御点までの長さの割合。
    static let kappa = 0.5522847498307936

    /// `parse` の結果。読めない所があれば、そこまでの区切りと `ok = false`（SVG の規則どおり、読めた所までは描く）。
    struct Result {
        let segments: [Segment]
        let ok: Bool
    }

    private static let commands = Set("MmLlHhVvCcSsQqTtAaZz".utf8)

    private static func isLetter(_ c: UInt8) -> Bool { (c >= 0x61 && c <= 0x7A) || (c >= 0x41 && c <= 0x5A) }

    private static func isLower(_ c: UInt8) -> Bool { c >= 0x61 && c <= 0x7A }

    private static func upper(_ c: UInt8) -> UInt8 { isLower(c) ? c - 0x20 : c }

    static func parse(_ d: String) -> Result {
        var sc = SVGScanner(d)
        var out: [Segment] = []
        var cx = 0.0, cy = 0.0
        var startX = 0.0, startY = 0.0
        // 直前の 3 次曲線の 2 つ目の制御点と、2 次曲線の制御点（S・T の折り返しに使う）。
        var lastCubic: (Double, Double)?
        var lastQuad: (Double, Double)?
        var command: UInt8?
        var closed = false

        func moveIfClosed() {
            if closed {
                out.append(.move(x: startX, y: startY))
                closed = false
            }
        }

        sc.skipSpace()
        while !sc.atEnd {
            guard let c = sc.peek() else { break }
            // 数の始まりでない文字はすべて命令として読む（ASCII でない文字は Kotlin の isLetter と違っても、どちらも読めない）。
            let isNumberStart = SVGScanner.isDigit(c) || c == UInt8(ascii: "+") || c == UInt8(ascii: "-") || c == UInt8(ascii: ".")
            if isLetter(c) || (!isNumberStart && c >= 0x80) {
                guard commands.contains(c) else { return Result(segments: out, ok: false) }
                command = c
                sc.i += 1
                sc.skipSpace()
                if c == UInt8(ascii: "Z") || c == UInt8(ascii: "z") {
                    if !out.isEmpty {
                        out.append(.close)
                        cx = startX
                        cy = startY
                        closed = true
                    }
                    lastCubic = nil
                    lastQuad = nil
                    sc.skipSpace()
                    continue
                }
            } else if command == nil || command == UInt8(ascii: "Z") || command == UInt8(ascii: "z") {
                return Result(segments: out, ok: false)
            }
            guard let cmd = command else { return Result(segments: out, ok: false) }
            if out.isEmpty && cmd != UInt8(ascii: "M") && cmd != UInt8(ascii: "m") { return Result(segments: out, ok: false) }
            let before = out.count
            let relative = isLower(cmd)
            let ox = relative ? cx : 0
            let oy = relative ? cy : 0
            switch upper(cmd) {
            case UInt8(ascii: "M"):
                guard let x = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let y = sc.number() else { return Result(segments: out, ok: false) }
                cx = ox + x
                cy = oy + y
                startX = cx
                startY = cy
                out.append(.move(x: cx, y: cy))
                closed = false
                lastCubic = nil
                lastQuad = nil
                // 続く数の組は直線（m なら相対の直線）。
                command = relative ? UInt8(ascii: "l") : UInt8(ascii: "L")
            case UInt8(ascii: "L"), UInt8(ascii: "H"), UInt8(ascii: "V"):
                moveIfClosed()
                let up = upper(cmd)
                if up == UInt8(ascii: "L") {
                    guard let x = sc.number() else { return Result(segments: out, ok: false) }
                    sc.skipCommaSpace()
                    guard let y = sc.number() else { return Result(segments: out, ok: false) }
                    cx = ox + x
                    cy = oy + y
                } else if up == UInt8(ascii: "H") {
                    guard let x = sc.number() else { return Result(segments: out, ok: false) }
                    cx = ox + x
                } else {
                    guard let y = sc.number() else { return Result(segments: out, ok: false) }
                    cy = oy + y
                }
                out.append(.line(x: cx, y: cy))
                lastCubic = nil
                lastQuad = nil
            case UInt8(ascii: "C"), UInt8(ascii: "S"):
                moveIfClosed()
                let x1: Double, y1: Double
                if upper(cmd) == UInt8(ascii: "C") {
                    guard let a = sc.number() else { return Result(segments: out, ok: false) }
                    sc.skipCommaSpace()
                    guard let b = sc.number() else { return Result(segments: out, ok: false) }
                    sc.skipCommaSpace()
                    x1 = ox + a
                    y1 = oy + b
                } else if let last = lastCubic {
                    x1 = 2 * cx - last.0
                    y1 = 2 * cy - last.1
                } else {
                    x1 = cx
                    y1 = cy
                }
                guard let a2 = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let b2 = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let a3 = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let b3 = sc.number() else { return Result(segments: out, ok: false) }
                let x2 = ox + a2, y2 = oy + b2, x = ox + a3, y = oy + b3
                out.append(.cubic(x1: x1, y1: y1, x2: x2, y2: y2, x: x, y: y))
                cx = x
                cy = y
                lastCubic = (x2, y2)
                lastQuad = nil
            case UInt8(ascii: "Q"), UInt8(ascii: "T"):
                moveIfClosed()
                let qx: Double, qy: Double
                if upper(cmd) == UInt8(ascii: "Q") {
                    guard let a = sc.number() else { return Result(segments: out, ok: false) }
                    sc.skipCommaSpace()
                    guard let b = sc.number() else { return Result(segments: out, ok: false) }
                    sc.skipCommaSpace()
                    qx = ox + a
                    qy = oy + b
                } else if let last = lastQuad {
                    qx = 2 * cx - last.0
                    qy = 2 * cy - last.1
                } else {
                    qx = cx
                    qy = cy
                }
                guard let a = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let b = sc.number() else { return Result(segments: out, ok: false) }
                let x = ox + a, y = oy + b
                out.append(quad(cx, cy, qx, qy, x, y))
                cx = x
                cy = y
                lastQuad = (qx, qy)
                lastCubic = nil
            case UInt8(ascii: "A"):
                moveIfClosed()
                guard let rx = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let ry = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let angle = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let large = sc.flag() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let sweep = sc.flag() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let a = sc.number() else { return Result(segments: out, ok: false) }
                sc.skipCommaSpace()
                guard let b = sc.number() else { return Result(segments: out, ok: false) }
                let x = ox + a, y = oy + b
                arc(&out, cx, cy, rx, ry, angle, large, sweep, x, y)
                cx = x
                cy = y
                lastCubic = nil
                lastQuad = nil
            default:
                return Result(segments: out, ok: false)
            }
            // 相対の命令の足し算などで無限になったら、その命令は描かずに止める（描き手に数でない座標を渡さない）。
            if !cx.isFinite || !cy.isFinite || !finite(out, from: before) {
                out.removeLast(out.count - before)
                return Result(segments: out, ok: false)
            }
            sc.skipCommaSpace()
            if out.count > SVGDocument.maxSegments { return Result(segments: out, ok: false) }
        }
        return Result(segments: out, ok: true)
    }

    /// `from` から後の区切りの座標がすべて有限か。
    private static func finite(_ segments: [Segment], from: Int) -> Bool {
        for k in from..<segments.count {
            switch segments[k] {
            case let .move(x, y), let .line(x, y):
                if !x.isFinite || !y.isFinite { return false }
            case let .cubic(x1, y1, x2, y2, x, y):
                if ![x1, y1, x2, y2, x, y].allSatisfy(\.isFinite) { return false }
            case .close:
                break
            }
        }
        return true
    }

    /// 2 次曲線を同じ形の 3 次曲線に直す。
    private static func quad(_ x0: Double, _ y0: Double, _ qx: Double, _ qy: Double, _ x: Double, _ y: Double) -> Segment {
        .cubic(
            x1: x0 + 2.0 / 3.0 * (qx - x0), y1: y0 + 2.0 / 3.0 * (qy - y0),
            x2: x + 2.0 / 3.0 * (qx - x), y2: y + 2.0 / 3.0 * (qy - y),
            x: x, y: y
        )
    }

    /// 円弧を 90 度以下に分けた 3 次曲線にする（SVG の実装の手引き B.2.4・B.2.5）。半径が 0 なら直線、端点が同じなら何も足さない。
    /// 半径や中心の計算があふれて数でなくなったら（1e200 の半径・1e300 の端点など）直線にする。
    private static func arc(
        _ out: inout [Segment], _ x1: Double, _ y1: Double, _ rx0: Double, _ ry0: Double, _ angle: Double,
        _ large: Bool, _ sweep: Bool, _ x2: Double, _ y2: Double
    ) {
        if x1 == x2 && y1 == y2 { return }
        var rx = abs(rx0)
        var ry = abs(ry0)
        if rx == 0 || ry == 0 {
            out.append(.line(x: x2, y: y2))
            return
        }
        let phi = angle.truncatingRemainder(dividingBy: 360.0) * Double.pi / 180.0
        let cosPhi = cos(phi)
        let sinPhi = sin(phi)
        let dx = (x1 - x2) / 2.0
        let dy = (y1 - y2) / 2.0
        let x1p = cosPhi * dx + sinPhi * dy
        let y1p = -sinPhi * dx + cosPhi * dy
        let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
        if lambda > 1 {
            let k = lambda.squareRoot()
            rx *= k
            ry *= k
        }
        let num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
        let den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
        // 数でない比（あふれ）は 0 とみなす。Swift の max と Kotlin の maxOf は NaN の扱いが違うので、先に見る。
        let ratio = num / den
        var coef = den == 0 || !ratio.isFinite ? 0 : max(0, ratio).squareRoot()
        if large == sweep { coef = -coef }
        let cxp = coef * (rx * y1p / ry)
        let cyp = coef * (-ry * x1p / rx)
        let cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2.0
        let cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2.0
        let theta1 = vectorAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
        var delta = vectorAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
        if !sweep && delta > 0 { delta -= 2 * Double.pi }
        if sweep && delta < 0 { delta += 2 * Double.pi }
        guard rx.isFinite, ry.isFinite, cx.isFinite, cy.isFinite, theta1.isFinite, delta.isFinite, delta != 0, rx > 0, ry > 0 else {
            out.append(.line(x: x2, y: y2))
            return
        }
        let count = max(1, Int((abs(delta) / (Double.pi / 2) - 1e-9).rounded(.up)))
        let step = delta / Double(count)
        let t = 4.0 / 3.0 * tan(step / 4.0)
        var a = theta1
        // 単位円の上の制御点を、楕円の半径・傾き・中心へ写す。
        func px(_ ux: Double, _ uy: Double) -> Double { cosPhi * rx * ux - sinPhi * ry * uy + cx }
        func py(_ ux: Double, _ uy: Double) -> Double { sinPhi * rx * ux + cosPhi * ry * uy + cy }
        for n in 0..<count {
            let b = a + step
            let cosA = cos(a), sinA = sin(a), cosB = cos(b), sinB = sin(b)
            let e1x = cosA - t * sinA, e1y = sinA + t * cosA
            let e2x = cosB + t * sinB, e2y = sinB - t * cosB
            let last = n == count - 1
            out.append(.cubic(
                x1: px(e1x, e1y), y1: py(e1x, e1y), x2: px(e2x, e2y), y2: py(e2x, e2y),
                x: last ? x2 : px(cosB, sinB), y: last ? y2 : py(cosB, sinB)
            ))
            a = b
        }
    }

    private static func vectorAngle(_ ux: Double, _ uy: Double, _ vx: Double, _ vy: Double) -> Double {
        let sign: Double = ux * vy - uy * vx < 0 ? -1 : 1
        let dot = ux * vx + uy * vy
        let len = (ux * ux + uy * uy).squareRoot() * (vx * vx + vy * vy).squareRoot()
        if len == 0 { return 0 }
        let cosine = dot / len
        // あふれて数でなければ NaN を返し、呼び出し側が直線にする（Swift の min・max と Kotlin の coerceIn は NaN の扱いが違う）。
        if !cosine.isFinite { return .nan }
        return sign * acos(min(max(cosine, -1), 1))
    }

    // MARK: - 基本図形

    /// `rect`。角の丸み rx・ry は 0 以上で、幅・高さの半分まで。
    static func rect(_ x: Double, _ y: Double, _ w: Double, _ h: Double, _ rx0: Double, _ ry0: Double) -> [Segment] {
        let rx = min(rx0, w / 2)
        let ry = min(ry0, h / 2)
        if rx <= 0 || ry <= 0 {
            return [.move(x: x, y: y), .line(x: x + w, y: y), .line(x: x + w, y: y + h), .line(x: x, y: y + h), .close]
        }
        let kx = rx * kappa
        let ky = ry * kappa
        return [
            .move(x: x + rx, y: y),
            .line(x: x + w - rx, y: y),
            .cubic(x1: x + w - rx + kx, y1: y, x2: x + w, y2: y + ry - ky, x: x + w, y: y + ry),
            .line(x: x + w, y: y + h - ry),
            .cubic(x1: x + w, y1: y + h - ry + ky, x2: x + w - rx + kx, y2: y + h, x: x + w - rx, y: y + h),
            .line(x: x + rx, y: y + h),
            .cubic(x1: x + rx - kx, y1: y + h, x2: x, y2: y + h - ry + ky, x: x, y: y + h - ry),
            .line(x: x, y: y + ry),
            .cubic(x1: x, y1: y + ry - ky, x2: x + rx - kx, y2: y, x: x + rx, y: y),
            .close,
        ]
    }

    /// `circle`・`ellipse`。右端から時計回り（y が下向きの画面で）に 4 つの曲線。
    static func ellipse(_ cx: Double, _ cy: Double, _ rx: Double, _ ry: Double) -> [Segment] {
        let kx = rx * kappa
        let ky = ry * kappa
        return [
            .move(x: cx + rx, y: cy),
            .cubic(x1: cx + rx, y1: cy + ky, x2: cx + kx, y2: cy + ry, x: cx, y: cy + ry),
            .cubic(x1: cx - kx, y1: cy + ry, x2: cx - rx, y2: cy + ky, x: cx - rx, y: cy),
            .cubic(x1: cx - rx, y1: cy - ky, x2: cx - kx, y2: cy - ry, x: cx, y: cy - ry),
            .cubic(x1: cx + kx, y1: cy - ry, x2: cx + rx, y2: cy - ky, x: cx + rx, y: cy),
            .close,
        ]
    }

    /// `polyline`・`polygon`（`close` が `true`）。
    static func poly(_ points: [Double], close: Bool) -> [Segment] {
        guard points.count >= 2 else { return [] }
        var out: [Segment] = [.move(x: points[0], y: points[1])]
        var i = 2
        while i + 1 < points.count {
            out.append(.line(x: points[i], y: points[i + 1]))
            i += 2
        }
        if close { out.append(.close) }
        return out
    }

    // MARK: - 外接の四角

    /// 形の外接の四角（線の太さを含まない。曲線は極値まで見る）。区切りが無ければ `nil`。
    static func bounds(_ path: [Segment]) -> SVGDocument.Rect? {
        var minX = Double.infinity, minY = Double.infinity
        var maxX = -Double.infinity, maxY = -Double.infinity
        func add(_ x: Double, _ y: Double) {
            if x < minX { minX = x }
            if x > maxX { maxX = x }
            if y < minY { minY = y }
            if y > maxY { maxY = y }
        }
        var px = 0.0, py = 0.0, sx = 0.0, sy = 0.0
        for seg in path {
            switch seg {
            case let .move(x, y):
                add(x, y)
                px = x
                py = y
                sx = x
                sy = y
            case let .line(x, y):
                add(x, y)
                px = x
                py = y
            case let .cubic(x1, y1, x2, y2, x, y):
                add(x, y)
                for t in extrema(px, x1, x2, x) { add(cubicAt(px, x1, x2, x, t), cubicAt(py, y1, y2, y, t)) }
                for t in extrema(py, y1, y2, y) { add(cubicAt(px, x1, x2, x, t), cubicAt(py, y1, y2, y, t)) }
                px = x
                py = y
            case .close:
                px = sx
                py = sy
            }
        }
        if minX > maxX { return nil }
        return SVGDocument.Rect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
    }

    private static func cubicAt(_ p0: Double, _ p1: Double, _ p2: Double, _ p3: Double, _ t: Double) -> Double {
        let u = 1 - t
        return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
    }

    /// 3 次曲線の 1 つの軸の、0 < t < 1 にある極値の t。
    private static func extrema(_ p0: Double, _ p1: Double, _ p2: Double, _ p3: Double) -> [Double] {
        let a = -p0 + 3 * p1 - 3 * p2 + p3
        let b = 2 * (p0 - 2 * p1 + p2)
        let c = p1 - p0
        var roots: [Double] = []
        if abs(a) < 1e-12 {
            if abs(b) > 1e-12 { roots.append(-c / b) }
        } else {
            let disc = b * b - 4 * a * c
            if disc >= 0 {
                let r = disc.squareRoot()
                roots.append((-b + r) / (2 * a))
                roots.append((-b - r) / (2 * a))
            }
        }
        return roots.filter { $0 > 0 && $0 < 1 }
    }
}

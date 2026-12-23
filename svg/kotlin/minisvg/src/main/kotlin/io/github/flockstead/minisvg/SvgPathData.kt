package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.PathSegment
import io.github.flockstead.minisvg.SvgDocument.PathSegment.Close
import io.github.flockstead.minisvg.SvgDocument.PathSegment.CubicTo
import io.github.flockstead.minisvg.SvgDocument.PathSegment.LineTo
import io.github.flockstead.minisvg.SvgDocument.PathSegment.MoveTo
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * パスのデータ（`d`）と基本図形を、絶対座標の [MoveTo]・[LineTo]・[CubicTo]・[Close] に直す。Swift の `SVGPathData` と同じ。
 */
internal object SvgPathData {
    /** 円を 4 つの 3 次曲線で近似するときの、制御点までの長さの割合。 */
    const val KAPPA: Double = 0.5522847498307936

    /** [parse] の結果。読めない所があれば、そこまでの区切りと `ok = false`（SVG の規則どおり、読めた所までは描く）。 */
    class Result(
        val segments: List<PathSegment>,
        val ok: Boolean,
    )

    fun parse(d: String): Result {
        val sc = SvgScanner(d)
        val out = ArrayList<PathSegment>()
        var cx = 0.0
        var cy = 0.0
        var startX = 0.0
        var startY = 0.0
        // 直前の 3 次曲線の 2 つ目の制御点と、2 次曲線の制御点（S・T の折り返しに使う）。
        var lastCubic: Pair<Double, Double>? = null
        var lastQuad: Pair<Double, Double>? = null
        var command: Char? = null
        var closed = false

        fun moveIfClosed() {
            if (closed) {
                out.add(MoveTo(startX, startY))
                closed = false
            }
        }

        sc.skipSpace()
        while (!sc.atEnd) {
            val c = sc.peek() ?: break
            if (c.isLetter()) {
                if (c !in "MmLlHhVvCcSsQqTtAaZz") return Result(out, false)
                command = c
                sc.i++
                sc.skipSpace()
                if (c == 'Z' || c == 'z') {
                    if (out.isNotEmpty()) {
                        out.add(Close)
                        cx = startX
                        cy = startY
                        closed = true
                    }
                    lastCubic = null
                    lastQuad = null
                    sc.skipSpace()
                    continue
                }
            } else if (command == null || command == 'Z' || command == 'z') {
                return Result(out, false)
            }
            val cmd = command
            if (out.isEmpty() && cmd != 'M' && cmd != 'm') return Result(out, false)
            val before = out.size
            val relative = cmd.isLowerCase()
            val ox = if (relative) cx else 0.0
            val oy = if (relative) cy else 0.0
            when (cmd.uppercaseChar()) {
                'M' -> {
                    val x = sc.number() ?: return Result(out, false)
                    sc.skipCommaSpace()
                    val y = sc.number() ?: return Result(out, false)
                    cx = ox + x
                    cy = oy + y
                    startX = cx
                    startY = cy
                    out.add(MoveTo(cx, cy))
                    closed = false
                    lastCubic = null
                    lastQuad = null
                    // 続く数の組は直線（m なら相対の直線）。
                    command = if (relative) 'l' else 'L'
                }
                'L', 'H', 'V' -> {
                    moveIfClosed()
                    val up = cmd.uppercaseChar()
                    if (up == 'L') {
                        val x = sc.number() ?: return Result(out, false)
                        sc.skipCommaSpace()
                        val y = sc.number() ?: return Result(out, false)
                        cx = ox + x
                        cy = oy + y
                    } else if (up == 'H') {
                        cx = ox + (sc.number() ?: return Result(out, false))
                    } else {
                        cy = oy + (sc.number() ?: return Result(out, false))
                    }
                    out.add(LineTo(cx, cy))
                    lastCubic = null
                    lastQuad = null
                }
                'C', 'S' -> {
                    moveIfClosed()
                    val x1: Double
                    val y1: Double
                    if (cmd.uppercaseChar() == 'C') {
                        x1 = ox + (sc.number() ?: return Result(out, false))
                        sc.skipCommaSpace()
                        y1 = oy + (sc.number() ?: return Result(out, false))
                        sc.skipCommaSpace()
                    } else {
                        val last = lastCubic
                        x1 = if (last != null) 2 * cx - last.first else cx
                        y1 = if (last != null) 2 * cy - last.second else cy
                    }
                    val x2 = ox + (sc.number() ?: return Result(out, false))
                    sc.skipCommaSpace()
                    val y2 = oy + (sc.number() ?: return Result(out, false))
                    sc.skipCommaSpace()
                    val x = ox + (sc.number() ?: return Result(out, false))
                    sc.skipCommaSpace()
                    val y = oy + (sc.number() ?: return Result(out, false))
                    out.add(CubicTo(x1, y1, x2, y2, x, y))
                    cx = x
                    cy = y
                    lastCubic = x2 to y2
                    lastQuad = null
                }
                'Q', 'T' -> {
                    moveIfClosed()
                    val qx: Double
                    val qy: Double
                    if (cmd.uppercaseChar() == 'Q') {
                        qx = ox + (sc.number() ?: return Result(out, false))
                        sc.skipCommaSpace()
                        qy = oy + (sc.number() ?: return Result(out, false))
                        sc.skipCommaSpace()
                    } else {
                        val last = lastQuad
                        qx = if (last != null) 2 * cx - last.first else cx
                        qy = if (last != null) 2 * cy - last.second else cy
                    }
                    val x = ox + (sc.number() ?: return Result(out, false))
                    sc.skipCommaSpace()
                    val y = oy + (sc.number() ?: return Result(out, false))
                    out.add(quad(cx, cy, qx, qy, x, y))
                    cx = x
                    cy = y
                    lastQuad = qx to qy
                    lastCubic = null
                }
                'A' -> {
                    moveIfClosed()
                    val rx = sc.number() ?: return Result(out, false)
                    sc.skipCommaSpace()
                    val ry = sc.number() ?: return Result(out, false)
                    sc.skipCommaSpace()
                    val angle = sc.number() ?: return Result(out, false)
                    sc.skipCommaSpace()
                    val large = sc.flag() ?: return Result(out, false)
                    sc.skipCommaSpace()
                    val sweep = sc.flag() ?: return Result(out, false)
                    sc.skipCommaSpace()
                    val x = ox + (sc.number() ?: return Result(out, false))
                    sc.skipCommaSpace()
                    val y = oy + (sc.number() ?: return Result(out, false))
                    arc(out, cx, cy, rx, ry, angle, large, sweep, x, y)
                    cx = x
                    cy = y
                    lastCubic = null
                    lastQuad = null
                }
            }
            // 相対の命令の足し算などで無限になったら、その命令は描かずに止める（描き手に数でない座標を渡さない）。
            if (!cx.isFinite() || !cy.isFinite() || !finite(out, before)) {
                while (out.size > before) out.removeAt(out.size - 1)
                return Result(out, false)
            }
            sc.skipCommaSpace()
            if (out.size > SvgDocument.MAX_SEGMENTS) return Result(out, false)
        }
        return Result(out, true)
    }

    /** [from] から後の区切りの座標がすべて有限か。 */
    private fun finite(
        segments: List<PathSegment>,
        from: Int,
    ): Boolean {
        for (k in from until segments.size) {
            val ok = when (val seg = segments[k]) {
                is MoveTo -> seg.x.isFinite() && seg.y.isFinite()
                is LineTo -> seg.x.isFinite() && seg.y.isFinite()
                is CubicTo -> seg.x1.isFinite() && seg.y1.isFinite() && seg.x2.isFinite() && seg.y2.isFinite() && seg.x.isFinite() && seg.y.isFinite()
                Close -> true
            }
            if (!ok) return false
        }
        return true
    }

    /** 2 次曲線を同じ形の 3 次曲線に直す。 */
    private fun quad(
        x0: Double,
        y0: Double,
        qx: Double,
        qy: Double,
        x: Double,
        y: Double,
    ) = CubicTo(
        x0 + 2.0 / 3.0 * (qx - x0),
        y0 + 2.0 / 3.0 * (qy - y0),
        x + 2.0 / 3.0 * (qx - x),
        y + 2.0 / 3.0 * (qy - y),
        x,
        y,
    )

    /**
     * 円弧を 90 度以下に分けた 3 次曲線にする（SVG の実装の手引き B.2.4・B.2.5）。半径が 0 なら直線、端点が同じなら何も足さない。
     * 半径や中心の計算があふれて数でなくなったら（1e200 の半径・1e300 の端点など）直線にする。
     */
    private fun arc(
        out: MutableList<PathSegment>,
        x1: Double,
        y1: Double,
        rx0: Double,
        ry0: Double,
        angle: Double,
        large: Boolean,
        sweep: Boolean,
        x2: Double,
        y2: Double,
    ) {
        if (x1 == x2 && y1 == y2) return
        var rx = abs(rx0)
        var ry = abs(ry0)
        if (rx == 0.0 || ry == 0.0) {
            out.add(LineTo(x2, y2))
            return
        }
        val phi = (angle % 360.0) * PI / 180.0
        val cosPhi = cos(phi)
        val sinPhi = sin(phi)
        val dx = (x1 - x2) / 2.0
        val dy = (y1 - y2) / 2.0
        val x1p = cosPhi * dx + sinPhi * dy
        val y1p = -sinPhi * dx + cosPhi * dy
        val lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
        if (lambda > 1) {
            val k = sqrt(lambda)
            rx *= k
            ry *= k
        }
        val num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
        val den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
        // 数でない比（あふれ）は 0 とみなす。maxOf と Swift の max は NaN の扱いが違うので、先に見る。
        val ratio = num / den
        var coef = if (den == 0.0 || !ratio.isFinite()) 0.0 else sqrt(maxOf(0.0, ratio))
        if (large == sweep) coef = -coef
        val cxp = coef * (rx * y1p / ry)
        val cyp = coef * (-ry * x1p / rx)
        val cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2.0
        val cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2.0
        val theta1 = vectorAngle(1.0, 0.0, (x1p - cxp) / rx, (y1p - cyp) / ry)
        var delta = vectorAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
        if (!sweep && delta > 0) delta -= 2 * PI
        if (sweep && delta < 0) delta += 2 * PI
        if (!(rx.isFinite() && ry.isFinite() && cx.isFinite() && cy.isFinite() && theta1.isFinite() && delta.isFinite() && delta != 0.0 && rx > 0 && ry > 0)) {
            out.add(LineTo(x2, y2))
            return
        }
        val count = maxOf(1, ceil(abs(delta) / (PI / 2) - 1e-9).toInt())
        val step = delta / count
        val t = 4.0 / 3.0 * tan(step / 4.0)
        var a = theta1
        for (n in 0 until count) {
            val b = a + step
            val cosA = cos(a)
            val sinA = sin(a)
            val cosB = cos(b)
            val sinB = sin(b)

            // 単位円の上の制御点を、楕円の半径・傾き・中心へ写す。
            fun px(
                ux: Double,
                uy: Double,
            ) = cosPhi * rx * ux - sinPhi * ry * uy + cx

            fun py(
                ux: Double,
                uy: Double,
            ) = sinPhi * rx * ux + cosPhi * ry * uy + cy
            val e1x = cosA - t * sinA
            val e1y = sinA + t * cosA
            val e2x = cosB + t * sinB
            val e2y = sinB - t * cosB
            val last = n == count - 1
            out.add(
                CubicTo(
                    px(e1x, e1y),
                    py(e1x, e1y),
                    px(e2x, e2y),
                    py(e2x, e2y),
                    if (last) x2 else px(cosB, sinB),
                    if (last) y2 else py(cosB, sinB),
                ),
            )
            a = b
        }
    }

    private fun vectorAngle(
        ux: Double,
        uy: Double,
        vx: Double,
        vy: Double,
    ): Double {
        val sign = if (ux * vy - uy * vx < 0) -1.0 else 1.0
        val dot = ux * vx + uy * vy
        val len = sqrt(ux * ux + uy * uy) * sqrt(vx * vx + vy * vy)
        if (len == 0.0) return 0.0
        val cos = dot / len
        // あふれて数でなければ NaN を返し、呼び出し側が直線にする（coerceIn と Swift の min・max は NaN の扱いが違う）。
        if (!cos.isFinite()) return Double.NaN
        return sign * kotlin.math.acos(cos.coerceIn(-1.0, 1.0))
    }

    // ---- 基本図形 ----

    /** `rect`。角の丸み rx・ry は 0 以上で、幅・高さの半分まで。 */
    fun rect(
        x: Double,
        y: Double,
        w: Double,
        h: Double,
        rx0: Double,
        ry0: Double,
    ): List<PathSegment> {
        val rx = minOf(rx0, w / 2)
        val ry = minOf(ry0, h / 2)
        if (rx <= 0 || ry <= 0) {
            return listOf(MoveTo(x, y), LineTo(x + w, y), LineTo(x + w, y + h), LineTo(x, y + h), Close)
        }
        val kx = rx * KAPPA
        val ky = ry * KAPPA
        return listOf(
            MoveTo(x + rx, y),
            LineTo(x + w - rx, y),
            CubicTo(x + w - rx + kx, y, x + w, y + ry - ky, x + w, y + ry),
            LineTo(x + w, y + h - ry),
            CubicTo(x + w, y + h - ry + ky, x + w - rx + kx, y + h, x + w - rx, y + h),
            LineTo(x + rx, y + h),
            CubicTo(x + rx - kx, y + h, x, y + h - ry + ky, x, y + h - ry),
            LineTo(x, y + ry),
            CubicTo(x, y + ry - ky, x + rx - kx, y, x + rx, y),
            Close,
        )
    }

    /** `circle`・`ellipse`。右端から時計回り（y が下向きの画面で）に 4 つの曲線。 */
    fun ellipse(
        cx: Double,
        cy: Double,
        rx: Double,
        ry: Double,
    ): List<PathSegment> {
        val kx = rx * KAPPA
        val ky = ry * KAPPA
        return listOf(
            MoveTo(cx + rx, cy),
            CubicTo(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
            CubicTo(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
            CubicTo(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
            CubicTo(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
            Close,
        )
    }

    /** `polyline`・`polygon`（[close] が `true`）。 */
    fun poly(
        points: List<Double>,
        close: Boolean,
    ): List<PathSegment> {
        if (points.size < 2) return emptyList()
        val out = ArrayList<PathSegment>()
        out.add(MoveTo(points[0], points[1]))
        var i = 2
        while (i + 1 < points.size) {
            out.add(LineTo(points[i], points[i + 1]))
            i += 2
        }
        if (close) out.add(Close)
        return out
    }

    // ---- 外接の四角 ----

    /** 形の外接の四角（線の太さを含まない。曲線は極値まで見る）。区切りが無ければ `null`。 */
    fun bounds(path: List<PathSegment>): SvgDocument.Rect? {
        var minX = Double.POSITIVE_INFINITY
        var minY = Double.POSITIVE_INFINITY
        var maxX = Double.NEGATIVE_INFINITY
        var maxY = Double.NEGATIVE_INFINITY
        fun add(
            x: Double,
            y: Double,
        ) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
        }
        var px = 0.0
        var py = 0.0
        var sx = 0.0
        var sy = 0.0
        for (seg in path) {
            when (seg) {
                is MoveTo -> {
                    add(seg.x, seg.y)
                    px = seg.x
                    py = seg.y
                    sx = px
                    sy = py
                }
                is LineTo -> {
                    add(seg.x, seg.y)
                    px = seg.x
                    py = seg.y
                }
                is CubicTo -> {
                    add(seg.x, seg.y)
                    for (t in extrema(px, seg.x1, seg.x2, seg.x)) add(cubicAt(px, seg.x1, seg.x2, seg.x, t), cubicAt(py, seg.y1, seg.y2, seg.y, t))
                    for (t in extrema(py, seg.y1, seg.y2, seg.y)) add(cubicAt(px, seg.x1, seg.x2, seg.x, t), cubicAt(py, seg.y1, seg.y2, seg.y, t))
                    px = seg.x
                    py = seg.y
                }
                Close -> {
                    px = sx
                    py = sy
                }
            }
        }
        if (minX > maxX) return null
        return SvgDocument.Rect(minX, minY, maxX - minX, maxY - minY)
    }

    private fun cubicAt(
        p0: Double,
        p1: Double,
        p2: Double,
        p3: Double,
        t: Double,
    ): Double {
        val u = 1 - t
        return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
    }

    /** 3 次曲線の 1 つの軸の、0 < t < 1 にある極値の t。 */
    private fun extrema(
        p0: Double,
        p1: Double,
        p2: Double,
        p3: Double,
    ): List<Double> {
        val a = -p0 + 3 * p1 - 3 * p2 + p3
        val b = 2 * (p0 - 2 * p1 + p2)
        val c = p1 - p0
        val roots = ArrayList<Double>(2)
        if (abs(a) < 1e-12) {
            if (abs(b) > 1e-12) roots.add(-c / b)
        } else {
            val disc = b * b - 4 * a * c
            if (disc >= 0) {
                val r = sqrt(disc)
                roots.add((-b + r) / (2 * a))
                roots.add((-b - r) / (2 * a))
            }
        }
        return roots.filter { it > 0 && it < 1 }
    }
}

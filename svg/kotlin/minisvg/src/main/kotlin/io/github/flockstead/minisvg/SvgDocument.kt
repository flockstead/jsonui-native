package io.github.flockstead.minisvg

/**
 * SVG の画像を、描く命令の木に読んだもの。
 *
 * [parse] が XML を読み、スタイルの継承・`use`・グラデーションの参照・基本図形をすべて解いて、パス（[PathSegment]）と
 * 塗り（[Paint]）だけの木にする。描き手（iOS の CoreGraphics・Android の Canvas）はこの木をなぞるだけでよい。
 * Swift の `SVGDocument` と同じ形で、同じ入力から同じ木を返す（`svg/tables` の表で比べる）。
 *
 * 座標は SVG の利用者空間（y が下向き）。[viewportTransform] で描く先の大きさに合わせる。
 */
public class SvgDocument internal constructor(
    /** 画像のもとの幅（CSS の px）。`width`・`height`・`viewBox` から決める。 */
    public val width: Double,
    /** 画像のもとの高さ（CSS の px）。 */
    public val height: Double,
    /** `viewBox`。無ければ `null`。 */
    public val viewBox: Rect?,
    /** `preserveAspectRatio`。 */
    public val preserveAspectRatio: AspectRatio,
    /** 描くもの。前から順に描く。 */
    public val children: List<Node>,
) {
    /**
     * 利用者空間を、幅 [width]・高さ [height] の描く先へ写す行列。
     *
     * `viewBox` があれば `preserveAspectRatio` に従って合わせ、無ければもとの大きさから縦横それぞれに伸ばす（画像として
     * 倍率を上げて描くため）。大きさが 0 以下・数でなければ単位行列。
     */
    public fun viewportTransform(width: Double, height: Double): Matrix {
        val box = viewBox ?: Rect(0.0, 0.0, this.width, this.height)
        val align = if (viewBox == null) Align.NONE else preserveAspectRatio.align
        return SvgValues.fit(box, AspectRatio(align, preserveAspectRatio.slice), width, height)
    }

    /** 四角。 */
    public data class Rect(
        val x: Double,
        val y: Double,
        val width: Double,
        val height: Double,
    )

    /** `preserveAspectRatio` の値。 */
    public data class AspectRatio(
        /** 寄せ方。 */
        val align: Align,
        /** `slice`（はみ出してでも埋める）なら `true`、`meet`（収める）なら `false`。 */
        val slice: Boolean,
    )

    /** `preserveAspectRatio` の寄せ方。[x]・[y] は余りのうち前に置く割合。 */
    public enum class Align(
        public val rawValue: String,
        internal val x: Double,
        internal val y: Double,
    ) {
        NONE("none", 0.0, 0.0),
        X_MIN_Y_MIN("xMinYMin", 0.0, 0.0),
        X_MID_Y_MIN("xMidYMin", 0.5, 0.0),
        X_MAX_Y_MIN("xMaxYMin", 1.0, 0.0),
        X_MIN_Y_MID("xMinYMid", 0.0, 0.5),
        X_MID_Y_MID("xMidYMid", 0.5, 0.5),
        X_MAX_Y_MID("xMaxYMid", 1.0, 0.5),
        X_MIN_Y_MAX("xMinYMax", 0.0, 1.0),
        X_MID_Y_MAX("xMidYMax", 0.5, 1.0),
        X_MAX_Y_MAX("xMaxYMax", 1.0, 1.0),
    }

    /** 2 次元のアフィン変換。点 (x, y) を (a·x + c·y + e, b·x + d·y + f) へ写す（SVG の `matrix(a b c d e f)` と同じ並び）。 */
    public data class Matrix(
        val a: Double,
        val b: Double,
        val c: Double,
        val d: Double,
        val e: Double,
        val f: Double,
    ) {
        /** [other] を先に当て、そのあとこの行列を当てる行列。 */
        public operator fun times(other: Matrix): Matrix = Matrix(
            a * other.a + c * other.b,
            b * other.a + d * other.b,
            a * other.c + c * other.d,
            b * other.c + d * other.d,
            a * other.e + c * other.f + e,
            b * other.e + d * other.f + f,
        )

        /** 単位行列か（-0.0 も 0 とみなす）。 */
        public val isIdentity: Boolean get() = a == 1.0 && b == 0.0 && c == 0.0 && d == 1.0 && e == 0.0 && f == 0.0

        public companion object {
            /** 単位行列。 */
            public val IDENTITY: Matrix = Matrix(1.0, 0.0, 0.0, 1.0, 0.0, 0.0)
        }
    }

    /** パスの 1 区切り。読み手は相対の命令・H/V・2 次曲線・円弧をすべて絶対座標の直線と 3 次曲線に直す。 */
    public sealed class PathSegment {
        /** 新しい小道を始める。 */
        public data class MoveTo(
            val x: Double,
            val y: Double,
        ) : PathSegment()

        /** 直線。 */
        public data class LineTo(
            val x: Double,
            val y: Double,
        ) : PathSegment()

        /** 3 次ベジェ曲線。 */
        public data class CubicTo(
            val x1: Double,
            val y1: Double,
            val x2: Double,
            val y2: Double,
            val x: Double,
            val y: Double,
        ) : PathSegment()

        /** 小道を閉じる。 */
        public data object Close : PathSegment()
    }

    /** 描くもの。 */
    public sealed class Node

    /** まとめて描くもの（`g`・`use`・入れ子の `svg`）。変換・不透明度・切り抜きのどれかがあるときだけ作る。 */
    public data class Group(
        /** 親の座標から見た変換。 */
        val transform: Matrix,
        /** まとめて描いてから掛ける不透明度（0〜1）。 */
        val opacity: Double,
        /** 切り抜き。座標は [transform] を当てたあとのもの。 */
        val clip: Clip?,
        /** 中身。 */
        val children: List<Node>,
    ) : Node()

    /** 1 つの図形。 */
    public data class Shape(
        /** 形。 */
        val path: List<PathSegment>,
        /** 親の座標から見た変換。 */
        val transform: Matrix,
        /** 塗り。無ければ塗らない。 */
        val fill: Fill?,
        /** 線。無ければ引かない。 */
        val stroke: Stroke?,
        /** 塗りと線を描いてから掛ける不透明度（0〜1）。 */
        val opacity: Double,
        /** 切り抜き。座標は [transform] を当てたあとのもの。 */
        val clip: Clip?,
    ) : Node()

    /** 塗りの規則。 */
    public enum class FillRule(
        public val rawValue: String,
    ) {
        NON_ZERO("nonzero"),
        EVEN_ODD("evenodd"),
    }

    /** 線の端。 */
    public enum class LineCap(
        public val rawValue: String,
    ) {
        BUTT("butt"),
        ROUND("round"),
        SQUARE("square"),
    }

    /** 線の角。 */
    public enum class LineJoin(
        public val rawValue: String,
    ) {
        MITER("miter"),
        ROUND("round"),
        BEVEL("bevel"),
    }

    /** 塗り。 */
    public data class Fill(
        val paint: Paint,
        /** 0〜1。0 のときは読み手が塗りを作らない。 */
        val opacity: Double,
        val rule: FillRule,
    )

    /** 線。 */
    public data class Stroke(
        val paint: Paint,
        /** 0〜1。0 のときは読み手が線を作らない。 */
        val opacity: Double,
        /** 太さ（0 より大きい）。 */
        val width: Double,
        val cap: LineCap,
        val join: LineJoin,
        val miterLimit: Double,
        /** 点線の長さの並び（偶数個、どれも 0 以上で合計が 0 より大きい）。空なら実線。 */
        val dashes: List<Double>,
        val dashOffset: Double,
    )

    /** 色。各 0〜255（sRGB）。範囲の外の値は 0〜255 に収める（Swift の `UInt8` と同じ範囲）。 */
    public class Color(
        red: Int,
        green: Int,
        blue: Int,
        alpha: Int,
    ) {
        public val red: Int = red.coerceIn(0, 255)
        public val green: Int = green.coerceIn(0, 255)
        public val blue: Int = blue.coerceIn(0, 255)
        public val alpha: Int = alpha.coerceIn(0, 255)

        override fun equals(other: Any?): Boolean =
            other is Color && red == other.red && green == other.green && blue == other.blue && alpha == other.alpha

        override fun hashCode(): Int = ((red * 256 + green) * 256 + blue) * 256 + alpha

        /** `#RRGGBBAA`（大文字）。表はこの形で比べる。 */
        override fun toString(): String =
            "#" + listOf(red, green, blue, alpha).joinToString("") { HEX[it shr 4].toString() + HEX[it and 0xF] }

        private companion object {
            const val HEX = "0123456789ABCDEF"
        }
    }

    /** 塗りに使うもの。 */
    public sealed class Paint {
        /** 1 色。 */
        public data class Solid(
            val color: Color,
        ) : Paint()

        /**
         * 線形のグラデーション。(x1, y1) から (x2, y2) へ色を変える。座標はグラデーションの空間のもので、図形の座標へは
         * [transform] で写す（`objectBoundingBox` の枠と `gradientTransform` を読み手が畳んだもの）。
         */
        public data class LinearGradient(
            val x1: Double,
            val y1: Double,
            val x2: Double,
            val y2: Double,
            /** 2 つ以上、位置の小さい順。 */
            val stops: List<GradientStop>,
            val spread: Spread,
            val transform: Matrix,
        ) : Paint()

        /** 放射状のグラデーション。焦点 (fx, fy)・半径 fr の円から、中心 (cx, cy)・半径 r の円へ色を変える。 */
        public data class RadialGradient(
            val cx: Double,
            val cy: Double,
            val r: Double,
            val fx: Double,
            val fy: Double,
            val fr: Double,
            val stops: List<GradientStop>,
            val spread: Spread,
            val transform: Matrix,
        ) : Paint()
    }

    /** グラデーションの色と位置（0〜1）。 */
    public data class GradientStop(
        val offset: Double,
        val color: Color,
    )

    /** グラデーションの外側の塗り方。 */
    public enum class Spread(
        public val rawValue: String,
    ) {
        PAD("pad"),
        REFLECT("reflect"),
        REPEAT("repeat"),
    }

    /** 切り抜き。[paths] を合わせた形の内側だけを描く。 */
    public data class Clip(
        /** 1 つ以上。 */
        val paths: List<ClipPath>,
    )

    /** 切り抜きの 1 つの形。 */
    public data class ClipPath(
        val path: List<PathSegment>,
        /** 切り抜く要素の座標から見た変換。 */
        val transform: Matrix,
        val rule: FillRule,
    )

    /** 読めなかった・描かないものの報告。描ける所は描く。 */
    public data class Issue(
        val code: Code,
        /** 要素の場所（`svg/g[1]/path[0]`。数は親の中の要素の番号）。 */
        val location: String,
        /** 何が。要素の名前・属性の名前など。 */
        val detail: String,
    ) {
        /** 報告の種類。 */
        public enum class Code(
            public val rawValue: String,
        ) {
            /** XML として読めない。文書は `null`。 */
            INVALID_XML("invalidXml"),

            /** 一番外の要素が `svg` でない。文書は `null`。 */
            NOT_SVG("notSvg"),

            /** 大きすぎる（バイト数・要素の数・入れ子・描くものの数・パスの区切りの数）。読めた所までで止める。 */
            TOO_LARGE("tooLarge"),

            /** 値が読めない。その値は無いものとして扱う。 */
            INVALID_VALUE("invalidValue"),

            /** 描かない要素・指定（文字・画像・マスク・フィルタなど）。 */
            UNSUPPORTED("unsupported"),

            /** `url(#…)`・`href` の行き先が無い、または使えない。 */
            BROKEN_REFERENCE("brokenReference"),
        }
    }

    /** [parse] の結果。 */
    public class ParseResult internal constructor(
        /** 読めた文書。読めなければ `null`。 */
        public val document: SvgDocument?,
        /** 報告（同じ種類・同じ [Issue.detail] は最初の 1 つだけ）。 */
        public val issues: List<Issue>,
    )

    public companion object {
        /** 読むバイト数の上限。 */
        public const val MAX_BYTES: Int = 4 * 1024 * 1024

        /** 要素の数の上限。 */
        public const val MAX_ELEMENTS: Int = 10_000

        /** 要素の入れ子の深さの上限。 */
        public const val MAX_DEPTH: Int = 64

        /** 作る [Node] の数の上限（`use` で増えるものを含む）。 */
        public const val MAX_NODES: Int = 20_000

        /** パスの区切りの数の上限（文書全体）。 */
        public const val MAX_SEGMENTS: Int = 500_000

        /**
         * SVG のバイト列を読みます。UTF-8（BOM があれば UTF-16 も）。外部の entity・DTD は読みません。
         *
         * @param currentColor `currentColor` の色（`color` の指定が無いとき）。既定は黒。
         */
        public fun parse(
            bytes: ByteArray,
            currentColor: Color = Color(0, 0, 0, 255),
        ): ParseResult = SvgBuilder.parse(bytes, currentColor)
    }
}

package io.github.flockstead.jsonui.core.style

import kotlin.math.max
import kotlin.math.min

/**
 * ノードの `appear`（仕様 1.1 節「出現の動き」）の、純粋な判定。レンダラはノードの枠と窓を測って [reached] に渡し、
 * 真になった最初の 1 回だけ [start] の見た目から元の見た目へ動かす。
 * 窓のうちノードを見せている範囲（スクロールの見えている範囲など）は [viewport] で決める。表は `schema/samples/appear/visibility.json`。
 */
public object JsonUIAppear {
    /** 見えたとみなす割合。縦・横それぞれで、窓に入っている長さが「枠の長さと窓の長さの小さい方」のこの割合以上なら見えた。 */
    public const val THRESHOLD: Double = 0.2

    /** `slide` で動き始める位置の、元の位置からの距離（pt / dp）。 */
    public const val SLIDE_DISTANCE: Double = 24.0

    /** `scale` で動き始める倍率。 */
    public const val START_SCALE: Double = 0.8

    /** 見えている部分の端が枠の端からこれ以上内側なら、祖先に切られたとみなす（pt / dp。測り方の丸めの差を切られたとみなさない）。 */
    public const val CLIP_TOLERANCE: Double = 0.5

    /** 窓の座標の四角（pt / dp）。 */
    public data class Rect(
        val x: Double,
        val y: Double,
        val width: Double,
        val height: Double,
    )

    /** 動き始めの見た目。[offsetX] は書き始め側から終わり側へ向かう向きが正（右から左の画面ではレンダラが左右を入れ替える）、[offsetY] は下が正。 */
    public data class Pose(
        val opacity: Double,
        val offsetX: Double,
        val offsetY: Double,
        val scale: Double,
    ) {
        public companion object {
            /** 元の見た目（動き終わり）。 */
            public val IDENTITY: Pose = Pose(1.0, 0.0, 0.0, 1.0)
        }
    }

    /**
     * ノードの枠 [frame] が窓 [window]（同じ座標）の中で見えたか。縦・横の両方で、窓に入っている長さが
     * [THRESHOLD] ×（枠の長さと窓の長さの小さい方）以上で、0 より長ければ見えた。長さが 0 の向きは、枠の位置が窓の範囲（端を含む）にあれば見えた。
     * 数でない・無限大の値、負の長さ、長さが 0 以下の窓は見えていない。
     */
    public fun reached(
        frame: Rect,
        window: Rect,
    ): Boolean = axisReached(frame.x, frame.width, window.x, window.width) && axisReached(frame.y, frame.height, window.y, window.height)

    /**
     * ノードを見せている範囲。[visible] は枠 [frame] のうち、祖先（スクロールなど）に切り取られずに見えている部分（同じ座標。無ければ `null`）。
     * 縦・横それぞれで、[visible] の端が枠の端より内側（[CLIP_TOLERANCE] を越えて）にあれば、そこで切られたとみなしてその端を、
     * そうでなければ窓の端を使い、窓と重ねる。[visible] が `null` なら窓のまま。長さ 0 の向き（長さ 0 の枠）は窓の範囲のまま。
     * 長さのある向きで見えている部分が無い・重なりが無い・数でない値なら、長さ 0 の範囲（[reached] が偽になる）。
     * タブのバーの裏やスクロールの外に隠れている間に、窓の中だからと動き始めないようにする。
     */
    public fun viewport(
        frame: Rect,
        visible: Rect?,
        window: Rect,
    ): Rect {
        if (visible == null) return window
        val x = axisViewport(frame.x, frame.width, visible.x, visible.width, window.x, window.width)
        val y = axisViewport(frame.y, frame.height, visible.y, visible.height, window.y, window.height)
        if (x == null || y == null) return Rect(0.0, 0.0, 0.0, 0.0)
        return Rect(x.first, y.first, x.second, y.second)
    }

    private fun axisViewport(
        start: Double,
        length: Double,
        visibleStart: Double,
        visibleLength: Double,
        windowStart: Double,
        windowLength: Double,
    ): Pair<Double, Double>? {
        val finite = start.isFinite() && length.isFinite() && visibleStart.isFinite() && visibleLength.isFinite() &&
            windowStart.isFinite() && windowLength.isFinite()
        if (!finite || length < 0 || windowLength <= 0) return null
        val windowEnd = windowStart + windowLength
        if (length == 0.0) return windowStart to windowLength
        if (visibleLength <= 0) return null
        val end = start + length
        val visibleEnd = visibleStart + visibleLength
        val lower = max(if (visibleStart > start + CLIP_TOLERANCE) visibleStart else windowStart, windowStart)
        val upper = min(if (visibleEnd < end - CLIP_TOLERANCE) visibleEnd else windowEnd, windowEnd)
        if (upper <= lower) return null
        return lower to (upper - lower)
    }

    private fun axisReached(
        start: Double,
        length: Double,
        windowStart: Double,
        windowLength: Double,
    ): Boolean {
        // 数でない値は先に外す（min・max の NaN の扱いは Swift と Kotlin で違う）。
        if (!start.isFinite() || !length.isFinite() || !windowStart.isFinite() || !windowLength.isFinite()) return false
        if (length < 0 || windowLength <= 0) return false
        val windowEnd = windowStart + windowLength
        if (length == 0.0) return start >= windowStart && start <= windowEnd
        val shown = min(start + length, windowEnd) - max(start, windowStart)
        return shown > 0 && shown >= THRESHOLD * min(length, windowLength)
    }

    /** `appear` の動き始めの見た目。`fade` は透明、`slide` は辺の側へ [SLIDE_DISTANCE] ずらして透明、`scale` は [START_SCALE] 倍で透明。 */
    public fun start(appear: JsonUITransition): Pose =
        when (appear.kind) {
            JsonUITransitionKind.FADE -> Pose(0.0, 0.0, 0.0, 1.0)
            JsonUITransitionKind.SCALE -> Pose(0.0, 0.0, 0.0, START_SCALE)
            JsonUITransitionKind.SLIDE -> when (appear.edge) {
                JsonUIEdge.TOP -> Pose(0.0, 0.0, -SLIDE_DISTANCE, 1.0)
                JsonUIEdge.BOTTOM -> Pose(0.0, 0.0, SLIDE_DISTANCE, 1.0)
                JsonUIEdge.START -> Pose(0.0, -SLIDE_DISTANCE, 0.0, 1.0)
                JsonUIEdge.END -> Pose(0.0, SLIDE_DISTANCE, 0.0, 1.0)
            }
        }
}

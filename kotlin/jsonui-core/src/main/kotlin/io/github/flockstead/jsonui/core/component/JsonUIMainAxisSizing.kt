package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.style.JsonUISize
import io.github.flockstead.jsonui.core.style.JsonUIStyle

// `column` / `row` の中で子の大きさをどう決めるかの判定（仕様 13 節）。両方のレンダラが描く前にこれで決める
// （Swift の `JsonUIMainAxisSizing.swift` と同じ。表は `schema/samples/layout/sizing.json`、模型は `formal/layout`）。

private fun JsonUIStyle.main(axis: JsonUIAxis): JsonUISize? = if (axis == JsonUIAxis.HORIZONTAL) width else height

private fun JsonUIStyle.cross(axis: JsonUIAxis): JsonUISize? = if (axis == JsonUIAxis.HORIZONTAL) height else width

/**
 * `column` / `row`（並べる向き [axis]）の中で、ほかの子を測った残りを分け合うか（主軸の `fill`・`spacer` など）。
 *
 * 主軸に固定の大きさがあれば分け合わない。`spacer`・中身のある `list`・`grid`・`pager`・`swipeCards`・`scroll` は分け合い、
 * 入力系と `divider`・`markdown`・`marquee`・バーの `progress`・円でない `skeleton` は `row` の中で分け合い、`column` の中では
 * `height` が `fill` のときに分け合う。`column` の中の `height` の無い `pager` に `aspectRatio` があれば、比で高さが決まるので分け合わない
 * （14.3 節）。それ以外は主軸の大きさが `fill` のときだけ。交わる向きの `scroll`（`column` の中の横・`row` の中の縦）は主軸が `fill` のときだけ。
 *
 * [mainUnbounded] は親の主軸の大きさに上限が無い（外側の `scroll` の向き）か。`scroll`・`list`・`grid`・`marquee` と、空の並びの
 * `empty` による分け合いは、上限が無ければ中身の大きさを取る（`weight` の子は上限の無い向きで 0 になるため。SwiftUI の
 * 並べ方は上限の無い向きでは分け合う子も中身の大きさで測るので `false` を渡す）。[emptyFills] は、項目の無い `list`・`grid`・`pager`
 * で `empty` の主軸が `fill` か（主軸の大きさが無いときだけ呼ぶ。#554）。
 */
public fun JsonUIComponent.stretches(
    style: JsonUIStyle,
    axis: JsonUIAxis,
    mainUnbounded: Boolean = false,
    emptyFills: () -> Boolean = { false },
): Boolean {
    val main = style.main(axis)
    if (main is JsonUISize.Fixed) return false
    if (this is JsonUIComponent.Pager && axis == JsonUIAxis.VERTICAL && main == null && style.aspectRatio != null) return false
    // emptyFills は empty の props を評価するので、主軸の大きさが無く、空の並びのときだけ呼ぶ。
    val emptyShares by lazy(LazyThreadSafetyMode.NONE) {
        !mainUnbounded && (main == JsonUISize.Fill || (main == null && emptyFills()))
    }
    val horizontal = axis == JsonUIAxis.HORIZONTAL
    val fill = main == JsonUISize.Fill
    return when (this) {
        is JsonUIComponent.Spacer -> true
        is JsonUIComponent.Scroll -> !mainUnbounded && (this.axis == axis || fill)
        is JsonUIComponent.List -> !mainUnbounded && (entries.isNotEmpty() || emptyShares)
        is JsonUIComponent.Grid -> !mainUnbounded && (entries.isNotEmpty() || emptyShares)
        is JsonUIComponent.Pager -> entries.isNotEmpty() || emptyShares
        is JsonUIComponent.SwipeCards -> entries.isNotEmpty()
        is JsonUIComponent.Marquee -> !mainUnbounded && (horizontal || fill)
        is JsonUIComponent.Divider, is JsonUIComponent.Markdown, is JsonUIComponent.Table, is JsonUIComponent.Chart, is JsonUIComponent.TextField, is JsonUIComponent.Toggle,
        is JsonUIComponent.Picker, is JsonUIComponent.DatePicker, is JsonUIComponent.Calendar, is JsonUIComponent.Slider,
        -> horizontal || fill
        is JsonUIComponent.Progress -> if (shape == JsonUIProgressShape.BAR) horizontal || fill else fill
        is JsonUIComponent.Skeleton -> if (shape == JsonUISkeletonShape.CIRCLE) fill else horizontal || fill
        else -> fill
    }
}

/**
 * `column` の中の横の `scroll`・`row` の中の縦の `scroll` で、主軸の長さ（`row` の中なら `width`）が無いか。
 * そのときは残りを分け合わず、中身の大きさを取る（仕様 13 節）。
 */
public fun JsonUIComponent.hugsCrossAxis(
    style: JsonUIStyle,
    axis: JsonUIAxis,
): Boolean = this is JsonUIComponent.Scroll && this.axis != axis && style.main(axis) == null

/**
 * 交わる向きの長さの決まっていない `column` / `row`（並べる向き [axis]）の中で、交わる向き（`row` の中なら高さ）を
 * ほかの子に合わせるか（仕様 13 節の「交わる向きをほかの子に合わせる子」）。交わる向きの長さが親に従うもの（項目のある
 * `list`・`grid`・`pager`・`swipeCards`、`scroll`、交わる向きが `fill` の子）で、交わる向きの固定の長さと `aspectRatio` の無いもの。
 * 親がそういう並べ方かは呼ぶ側が確かめる。
 */
public fun JsonUIComponent.followsCrossAxis(
    style: JsonUIStyle,
    axis: JsonUIAxis,
): Boolean {
    if (style.aspectRatio != null) return false
    val cross = style.cross(axis)
    if (cross == JsonUISize.Fill) return true
    // 固定の長さ（と今後増えうる指定）があれば、それを取る。
    if (cross != null) return false
    return when (this) {
        is JsonUIComponent.List -> entries.isNotEmpty()
        is JsonUIComponent.Grid -> entries.isNotEmpty()
        is JsonUIComponent.Pager -> entries.isNotEmpty()
        is JsonUIComponent.SwipeCards -> entries.isNotEmpty()
        is JsonUIComponent.Scroll -> true
        else -> false
    }
}

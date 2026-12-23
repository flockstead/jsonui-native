package io.github.flockstead.sdui.core.style

import io.github.flockstead.sdui.core.JsonValue

/** 動きの速さの変わり方（仕様 12 節の `animation`・`transition`）。 */
public enum class SduiAnimationCurve(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** ゆっくり始まりゆっくり終わる（3 次ベジェ 0.42, 0, 0.58, 1）。 */
    EASE_IN_OUT("easeInOut"),

    /** ゆっくり始まる（0.42, 0, 1, 1）。 */
    EASE_IN("easeIn"),

    /** ゆっくり終わる（0, 0, 0.58, 1）。 */
    EASE_OUT("easeOut"),

    /** 一定の速さ。 */
    LINEAR("linear"),

    /** ばね（減衰比 0.825。`duration` はばねの周期）。 */
    SPRING("spring"),
}

/** 値が変わったときの動き（仕様 12 節の `animation`）。 */
public data class SduiAnimation(
    /** 長さ（ミリ秒。0 以上 10000 以下）。 */
    val duration: Double = DEFAULT_DURATION,
    /** 速さの変わり方。 */
    val curve: SduiAnimationCurve = SduiAnimationCurve.EASE_IN_OUT,
) {
    public companion object {
        /** 既定の長さ（ミリ秒）。 */
        public const val DEFAULT_DURATION: Double = 300.0

        /** 長さの上限（ミリ秒）。 */
        public const val MAX_DURATION: Double = 10000.0
    }
}

/** 出入りの動きの種類（仕様 1.1 節の `transition`）。 */
public enum class SduiTransitionKind(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 透明から現れ、透明になって消える。 */
    FADE("fade"),

    /** 辺（`edge`）の側から自分の大きさだけ滑って現れ、そちらへ滑って消える（透明にもなる）。 */
    SLIDE("slide"),

    /** 0.8 倍から元の大きさになって現れ、0.8 倍に縮んで消える（透明にもなる）。 */
    SCALE("scale"),
}

/** 枠の辺。`start` / `end` は画面の向きで左右を決める。 */
public enum class SduiEdge(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /** 上。 */
    TOP("top"),

    /** 下。 */
    BOTTOM("bottom"),

    /** 書き始め側（左から右の画面では左）。 */
    START("start"),

    /** 書き終わり側（左から右の画面では右）。 */
    END("end"),
}

/** `visible` が変わって出入りするときの動き（仕様 1.1 節の `transition`）。 */
public data class SduiTransition(
    /** 動きの種類。 */
    val kind: SduiTransitionKind,
    /** `slide` で滑ってくる辺。 */
    val edge: SduiEdge = SduiEdge.BOTTOM,
    /** 長さと速さの変わり方。 */
    val animation: SduiAnimation = SduiAnimation(),
)

private const val CURVES = "easeInOut, easeIn, easeOut, linear or spring"
private const val KINDS = "fade, slide or scale"

/** `{duration, curve}` を読む。省略・`null`・読めない値（報告する）は既定値。[extra] は動きのほかに読むキー。 */
internal fun PropReader.animationFields(fields: Map<String, JsonValue>, at: String, extra: Set<String> = emptySet()): SduiAnimation {
    reportUnknownKeysAt(fields, at, setOf("duration", "curve") + extra, "unknown animation key")
    val duration = readAt(fields["duration"], "$at.duration", "a number of milliseconds from 0 to 10000") { v ->
        v.numberValue?.takeIf { it >= 0 && it <= SduiAnimation.MAX_DURATION }?.let { if (it == 0.0) 0.0 else it }
    }
    val curve = readAt(fields["curve"], "$at.curve", CURVES) { v -> SduiAnimationCurve.entries.firstOrNull { it.rawValue == v.stringValue } }
    return SduiAnimation(duration ?: SduiAnimation.DEFAULT_DURATION, curve ?: SduiAnimationCurve.EASE_IN_OUT)
}

/** スタイルの `animation`（`{duration, curve}`）。オブジェクトでなければ報告して動かさない。 */
internal fun PropReader.animation(key: String): SduiAnimation? {
    val value = props[key]
    if (value == null || value.isNull) return null
    val fields = value.objectValue ?: run {
        reportIssue("$propsLocation.$key", "expected {duration, curve}")
        return null
    }
    return animationFields(fields, "$propsLocation.$key")
}

/** ノードの `transition`。名前だけ（`"fade"`）か `{type, edge, duration, curve}`。読めなければ報告して動かさない。 */
internal fun PropReader.transition(key: String): SduiTransition? {
    val at = "$propsLocation.$key"
    val value = props[key]
    if (value == null || value.isNull) return null
    if (value.stringValue != null) {
        return readAt(value, at, KINDS) { v -> SduiTransitionKind.entries.firstOrNull { it.rawValue == v.stringValue } }?.let { SduiTransition(it) }
    }
    val fields = value.objectValue ?: run {
        reportIssue(at, "expected fade, slide, scale or {type, edge, duration, curve}")
        return null
    }
    val animation = animationFields(fields, at, setOf("type", "edge"))
    val edge = readAt(fields["edge"], "$at.edge", "top, bottom, start or end") { v -> SduiEdge.entries.firstOrNull { it.rawValue == v.stringValue } }
    val type = fields["type"]
    val kind = readAt(type, "$at.type", KINDS) { v -> SduiTransitionKind.entries.firstOrNull { it.rawValue == v.stringValue } } ?: run {
        if (type == null || type.isNull) reportIssue("$at.type", "$key needs a type")
        return null
    }
    return SduiTransition(kind, edge ?: SduiEdge.BOTTOM, animation)
}

package io.github.flockstead.jsonui.core.component

/** `icon` の絵をどこから引くか（仕様 13.5 節）。 */
public enum class JsonUIIconSource(
    /** 共有の表での書き方。 */
    public val rawValue: String,
) {
    /** アプリが登録した絵。 */
    APP("app"),

    /** 組み込みの絵（iOS は SF Symbols、Android は同梱の Material Symbols）。 */
    BUILT_IN("builtIn"),

    /** どちらにも無い名前。大きさぶん空けて、`props.name` に報告する。 */
    MISSING("missing"),

    /** 名前が無い（`null`・読めない値）。大きさぶん空け、ここでは報告しない（読むときに報告済み）。 */
    UNSET("unset"),
}

/**
 * 絵をどこから引くかを決める。アプリの絵が組み込みより勝つ。名前は正規化せず、コードポイントの並びで比べる
 * （[hasApp]・[hasBuiltIn] もそう比べること）。`heart` を登録しても `heart.fill` は覆わない。
 */
public fun JsonUIComponent.Icon.source(hasApp: (String) -> Boolean, hasBuiltIn: (String) -> Boolean): JsonUIIconSource {
    val name = name ?: return JsonUIIconSource.UNSET
    return when {
        hasApp(name) -> JsonUIIconSource.APP
        hasBuiltIn(name) -> JsonUIIconSource.BUILT_IN
        else -> JsonUIIconSource.MISSING
    }
}

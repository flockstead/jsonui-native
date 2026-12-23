package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.geometry.Rect
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle

/**
 * 描いた各ノードの配置を集める記録係（見本の画面の配置の検査。#1075）。[JsonUILayoutRecording] の中で描いた [JsonUIView] が、
 * 置いたノードごとに 1 つずつ [Frame] を残す（同じノードを置き直したら最後のもの。描かなくなったノードは消す）。
 *
 * テストのためのもので、アプリの描画には使わない（記録係が無ければ何も測らない）。SwiftUI は同じ名前の `JsonUILayoutRecorder`
 * （文字の切れを `truncated` で持つ）。
 */
public class JsonUILayoutRecorder {
    /**
     * 1 つのノードの配置。座標は根の px。
     *
     * @property location ノードの場所（`body.children.0`）。
     * @property itemKeys 囲む `list` / `grid` などの項目のキー（外側から順）。同じテンプレートの項目を見分ける。
     * @property type ノードの `type`（部品を使うノードは展開した中身の `type`）。
     * @property id ノードの `id`（無ければ `null`）。
     * @property bounds 置いた外枠（padding・背景を含む。親の枠の外へはみ出した分も含む）。
     * @property visibleBounds [bounds] を先祖の枠で切った、見えている所。
     * @property maxLines JSON の `props.maxLines`（書いていなければ `null`）。
     * @property text 評価した `props` の `text`（無ければ `title`、それも無ければ `label`）。文字でなければ `null`。
     */
    public class Frame(
        public val location: String,
        public val itemKeys: List<String>,
        public val type: String,
        public val id: String?,
        public val bounds: Rect,
        public val visibleBounds: Rect,
        public val maxLines: Int?,
        public val text: String?,
    ) {
        /**
         * 塗りの色（`props.background` の 1 色。テーマ・見た目の明暗を通した後）。書いていない・グラデーションなら `null`
         * （塗った部品が地に溶けていないかの検査。#1107）。
         */
        public var background: JsonUIColor? = null

        /**
         * レンダラが解いたこのノードのスタイル（名前付きのスタイル・テーマ・部品ごとの直し・値の動きを通した後。list・grid の
         * padding をスクロールの内側へ移すといった、枠に掛ける前の付け替えは含まない）。描画の記録（部品が使った塗り・角丸・余白などを
         * 文字で書き出して比べる検査。#1107）が読む。
         */
        public var style: JsonUIStyle? = null

        /** レンダラがこのノードの文字に使う見た目（名前付きのスタイル・テーマを通した後。描画の記録が読む。#1107）。 */
        public var textStyle: JsonUITextStyle? = null

        /**
         * 評価した `props`（名前付きのスタイルを重ねた後）。揃え・大きさの指定と描いた枠を比べる検査（#1075）が読む。
         */
        public var props: Map<String, JsonValue> = emptyMap()

        override fun toString(): String = "Frame($type at $location$itemKeys${id?.let { " #$it" } ?: ""}: $bounds)"
    }

    private val recorded = LinkedHashMap<String, Frame>()

    /** 記録した配置（初めて置いた順）。 */
    public val frames: List<Frame> get() = recorded.values.toList()

    internal fun record(frame: Frame) {
        recorded[key(frame.location, frame.itemKeys)] = frame
    }

    /** [location]・[itemKeys] のノードの記録（無ければ `null`）。 */
    internal fun frame(location: String, itemKeys: List<String>): Frame? = recorded[key(location, itemKeys)]

    internal fun forget(location: String, itemKeys: List<String>) {
        recorded.remove(key(location, itemKeys))
    }

    private fun key(location: String, itemKeys: List<String>): String = "$location\u0000${itemKeys.joinToString("\u0000")}"
}

/** [content] の中で描いた [JsonUIView] のノードの配置を [recorder] に集める。 */
@Composable
public fun JsonUILayoutRecording(recorder: JsonUILayoutRecorder, content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalJsonUILayoutRecorder provides recorder, content = content)
}

internal val LocalJsonUILayoutRecorder = staticCompositionLocalOf<JsonUILayoutRecorder?> { null }

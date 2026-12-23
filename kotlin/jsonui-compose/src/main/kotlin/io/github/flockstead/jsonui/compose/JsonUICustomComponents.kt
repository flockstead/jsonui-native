package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.Composable
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.JsonUIProps
import io.github.flockstead.jsonui.core.document.JsonUINode

/**
 * アプリが登録したコンポーネント（仕様 13.3 節）を描く Composable。共通のスタイル（`padding`・`background`・`width` など）・
 * `onAppear`・`visible` はライブラリが受け持つので、ここでは中身だけを描く。中身は 1 つの Composable にまとめる
 * （ライブラリは左上揃えの `Box` に入れるので、複数を出すと重なる）。
 */
public typealias JsonUIComponentBuilder = @Composable (node: JsonUICustomNode) -> Unit

/**
 * 組み込みでない `type` → 描く Composable の表（SwiftUI の `JsonUIComponents` と同じ）。
 *
 * ```kotlin
 * val rating: JsonUIComponentBuilder = { node -> StarRating(node.props.integer("value", 0..5) ?: 0) }
 * JsonUIConfiguration(components = JsonUIComponents(mapOf("rating" to rating))) {
 *     JsonUIView(document)
 * }
 * ```
 *
 * `type` は正規化せず、コードポイントの並びで比べる。組み込みの `type`（`text` など）は登録しても使わない（組み込みが優先する）。
 */
public class JsonUIComponents(builders: Map<String, JsonUIComponentBuilder> = emptyMap()) {
    private val builders: Map<String, JsonUIComponentBuilder> = builders.toMap()

    /** [type] を [builder] で描く登録を足したもの（同じ `type` は [builder] が優先する。SwiftUI の `register` に当たる）。 */
    public fun with(type: String, builder: JsonUIComponentBuilder): JsonUIComponents = this + JsonUIComponents(mapOf(type to builder))

    /** [type] に登録したもの。無ければ `null`。 */
    public fun builder(type: String): JsonUIComponentBuilder? = builders[type]

    /** [inner] の登録を足したもの（同じ `type` は [inner] が優先する）。 */
    public operator fun plus(inner: JsonUIComponents): JsonUIComponents = when {
        inner.builders.isEmpty() -> this
        builders.isEmpty() -> inner
        else -> JsonUIComponents(builders + inner.builders)
    }
}

/**
 * アプリが登録したコンポーネントに渡す、描くノード（SwiftUI の `JsonUICustomNode` と同じ）。
 *
 * [props] は評価済みで、[JsonUIProps] の読み方で読む（読めない値は報告に流れ、画面ごとに同じ報告は 1 回）。
 * 子・スロットはライブラリが描き、イベントは [fire] で実行する。
 *
 * - [fire] はイベントのコールバック（`onClick` など）からだけ呼ぶ（描画の中で呼ぶと、描き直しのたびに実行される）。
 * - [Child] / [Slot] は、同じ番号・名前で 1 回だけ呼ぶ（2 回呼ぶと同じノードが 2 つになり、`onAppear` も 2 回実行される）。
 * - 子・スロットは `stack` の中と同じ扱いで描く（`spacer` は `minLength` の大きさだけを取る）。
 */
public class JsonUICustomNode internal constructor(
    /** ノードの `type`。 */
    public val type: String,
    /** ノードの `id`。 */
    public val id: String?,
    /** 評価済みの `props`（名前付きのスタイル（仕様 15.1 節）を重ねた後のもの。スタイルのキーも含む）。 */
    public val props: JsonUIProps,
    private val node: JsonUINode,
    private val location: String,
    private val locals: Map<String, JsonValue>,
    private val itemKeys: List<String>,
    private val context: JsonUIRenderContext,
    private val fireEvent: (String) -> Unit,
) {
    /** `children` の数。 */
    public val childCount: Int get() = node.children.size

    /** [index] 番目の子を描く。範囲の外なら何も描かない。 */
    @Composable
    public fun Child(index: Int) {
        val child = node.children.getOrNull(index) ?: return
        JsonUINodeView(child, "$location.children.$index", locals, itemKeys, context)
    }

    /** スロット（ノードを値に持つ、共通でないキー）の名前。UTF-16 の順。 */
    public val slotNames: List<String> get() = node.slots.keys.sorted()

    /** [name] のスロットがあるか。 */
    public fun hasSlot(name: String): Boolean = node.slots.containsKey(name)

    /** [name] のスロットを描く。無ければ何も描かない。 */
    @Composable
    public fun Slot(name: String) {
        val slot = node.slots[name] ?: return
        JsonUINodeView(slot, "$location.$name", locals, itemKeys, context)
    }

    /** [event]（`onTap` など）のアクション列があるか。 */
    public fun hasEvent(event: String): Boolean = node.events[event]?.isEmpty == false

    /** [event] のアクション列を実行する（連打の扱いは組み込みのイベントと同じ。仕様 10 節）。無ければ何もしない。 */
    public fun fire(event: String) {
        fireEvent(event)
    }
}

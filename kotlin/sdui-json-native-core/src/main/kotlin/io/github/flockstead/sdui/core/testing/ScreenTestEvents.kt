package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.parseStatePath

/**
 * ノードに書いてあっても描画では走らないイベントの判定（仕様 `docs/spec/screen-tests.md` の「走らないイベント」）。
 * 画面のテストは手順の失敗にし、状態をたどる検査は手にしない。Swift の `ScreenTestEvents`・エディタの `screen-test-events.ts` と同じ。
 */
internal object ScreenTestEvents {
    private val PRESSABLE = setOf("button", "text", "image", "icon", "column", "row", "stack")
    private val PAGED = setOf("list", "grid")

    /** `bind` に書く操作の後に走るイベント（組み込みの部品だけ）。 */
    private val WRITING = setOf("onChange", "onSubmit", "onBlur", "onDismiss")

    /** イベントが走る組み込みの部品。載せていないイベント（`onAppear`・`onExpire` など）は、どの部品でも走る。 */
    private val TYPES: Map<String, Set<String>> = mapOf(
        "onTap" to PRESSABLE,
        "onLongPress" to PRESSABLE,
        "onChange" to setOf("textField", "toggle", "picker", "datePicker", "calendar", "slider", "pager", "table", "panel"),
        "onSubmit" to setOf("textField"),
        "onBlur" to setOf("textField"),
        "onRefresh" to setOf("list", "grid", "scroll"),
        "onEndReached" to PAGED,
        "onStartReached" to PAGED,
        "onReorder" to setOf("list"),
        "onDismiss" to setOf("panel"),
        "onLink" to setOf("text", "markdown", "html"),
        "onPinTap" to setOf("map"),
        "onRowTap" to setOf("table"),
        "onSwipeLeft" to setOf("swipeCards"),
        "onSwipeRight" to setOf("swipeCards"),
    )

    /** [type] の部品で [event] が走りうるか（props を見ない）。組み込みでない部品は、どのイベントも自分で走らせられる。 */
    fun runs(event: String, type: String): Boolean {
        val types = TYPES[event] ?: return true
        return type in types || SduiComponent.resolve(type, emptyMap(), "", report = null) is SduiComponent.Unknown
    }

    /** 評価した [props] の [type] の部品で、[event] が走らないか。 */
    fun isSilent(event: String, type: String, props: Map<String, JsonValue>): Boolean {
        if (!runs(event, type)) return true
        if (type !in TYPES[event].orEmpty()) return false
        return when {
            type == "image" && (event == "onTap" || event == "onLongPress") -> props["zoomable"] == JsonValue.Bool(true)
            (type == "list" || type == "scroll") && event == "onRefresh" -> props["axis"]?.stringValue == "horizontal"
            type == "list" && event == "onReorder" ->
                (SduiComponent.resolve(type, props, "", report = null) as? SduiComponent.List)?.reorder == null
            // 書く先（bind）の読めない入力は使えず、panel は開かない。
            event in WRITING && props["bind"]?.stringValue?.let(::parseStatePath) == null -> true
            type == "table" && event == "onChange" ->
                (SduiComponent.resolve(type, props, "", report = null) as? SduiComponent.Table)?.columns?.none { it.sortable } == true
            type == "textField" && event == "onSubmit" ->
                (SduiComponent.resolve(type, props, "", report = null) as? SduiComponent.TextField)?.returnInsertsNewline == true
            else -> false
        }
    }
}

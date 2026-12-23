package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiTemplate

/**
 * `button`・`icon` に書くメニュー（ノードの `menu`。仕様 13 節）の 1 項目。一覧の行を払うと出すボタン（[SduiSwipeActions]）も同じ形。
 *
 * 押すとメニューが開き、項目を選ぶと [onTap] を実行します。並びは JSON の順です。
 */
@ConsistentCopyVisibility
public data class SduiMenuItem internal constructor(
    /** 項目の文字（`${}` を書ける。描くときに評価する）。 */
    val label: SduiBinding,
    /** 項目に添えるアイコンの名前（仕様 13.5 節）。無ければ文字だけ。 */
    val icon: String?,
    /** 項目の役割。既定は [Role.DEFAULT]。 */
    val role: Role,
    /** 選ばれたときに実行するアクション列。 */
    val onTap: SduiActionList,
) {
    /** 項目の役割。見た目（赤など）を決める。 */
    public enum class Role(public val rawValue: String) {
        /** ふつうの項目。 */
        DEFAULT("default"),

        /** 削除など、元に戻せない操作。 */
        DESTRUCTIVE("destructive"),
    }

    /**
     * 項目の文字を評価して、表示する文字列にします。数値・bool は `${}` の埋め込みと同じ形にし、
     * 配列・オブジェクトは `<location>.label` に `invalidProp` を報告して空文字にします。
     * [location] はこの項目の場所（`body.menu.0` など）。
     */
    public fun title(scope: SduiScope, report: SduiIssueReporter? = null, location: String): String =
        when (val value = label.evaluate(scope, report)) {
            is JsonValue.Array, is JsonValue.Object -> {
                report?.invoke(
                    SduiIssue(SduiIssue.Code.INVALID_PROP, "$location.label", "menu item 'label' must be a string, number or bool"),
                )
                ""
            }
            else -> SduiTemplate.embed(value)
        }

    internal companion object {
        /**
         * ノードの `menu`（と `swipeActions` の `leading`・`trailing`）を読みます。読めない項目は報告して読み飛ばし、残りを詰めます。
         * `null`・キーが無いときは空。配列でなければ [location] に報告して空。[kind] は報告の文言で使う名前。
         */
        fun parseList(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
            kind: String = "menu",
        ): List<SduiMenuItem> {
            if (value == null || value == JsonValue.Null) return emptyList()
            fun invalid(at: String, message: String) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NODE, at, message)
            }
            if (value !is JsonValue.Array) {
                invalid(location, "$kind must be an array")
                return emptyList()
            }
            val items = mutableListOf<SduiMenuItem>()
            value.items.forEachIndexed { i, entry ->
                val at = "$location.$i"
                val f = entry.objectValue
                if (f == null) {
                    invalid(at, "$kind item must be an object")
                    return@forEachIndexed
                }
                val rawLabel = f["label"]
                if (rawLabel == null || rawLabel == JsonValue.Null) {
                    invalid(at, "$kind item needs 'label'")
                    return@forEachIndexed
                }
                val label = SduiBinding.compile(rawLabel, "$at.label") { issues += it }

                var icon: String? = null
                f["icon"]?.takeIf { it != JsonValue.Null }?.let { v ->
                    val s = v.stringValue
                    if (!s.isNullOrEmpty()) icon = s else invalid("$at.icon", "$kind item 'icon' must be a non-empty string")
                }

                var role = Role.DEFAULT
                f["role"]?.takeIf { it != JsonValue.Null }?.let { v ->
                    val parsed = Role.entries.firstOrNull { it.rawValue == v.stringValue }
                    if (parsed != null) role = parsed else invalid("$at.role", "$kind item 'role' must be 'default' or 'destructive'")
                }

                val onTap = SduiActionList.parse(f["onTap"], "$at.onTap", issues)
                items += SduiMenuItem(label, icon, role, onTap)
            }
            return items
        }
    }
}

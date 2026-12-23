package io.github.flockstead.sdui.core.testing

import io.github.flockstead.sdui.core.JsonKeys
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.component.parseStatePath
import io.github.flockstead.sdui.core.data.SduiDataSourceState
import io.github.flockstead.sdui.core.document.SduiNode
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.valueAt

/**
 * 木の中のノード 1 つ。[path] はルートから自分まで（自分を含む）、[viaTemplate] は [path] の各ノードが親の `template`・`sectionHeader` か。
 * 項目の中のノードは、親の `items` の 1 件目を `item`（`index` は 0）として評価する（0 件なら出ていない）。
 */
internal class ExploreNode(
    val node: SduiNode,
    val location: String,
    val path: List<SduiNode>,
    val viaTemplate: List<Boolean>,
    /** 道のノードごとの、親のどのスロットに入っているか（子・本文なら `null`）。`async` のスロットを選ぶのに使う。 */
    val slotKeys: List<String?>,
    /** 道のノードごとの、そこから見える先祖のノードの `data`（名前 → 読み込む前の値。内側が優先。仕様 11.1 節）。 */
    val nodeData: List<Map<String, JsonValue>>,
) {
    val inTemplate: Boolean get() = viaTemplate.any { it }

    /** 囲む `template` の段の数（`sectionHeader` は数えない）。 */
    val templateDepth: Int get() = location.split('.').count { it == "template" }

    /** `sectionHeader` の中か。 */
    val inSectionHeader: Boolean get() = location.split('.').any { it == "sectionHeader" }

    /** 囲む部品の使う側の `id`（`id` の無い使う側は飛ばす）と自分の `id` を `/` でつないだ名前。部品の中でなければ `null`。 */
    val scopedId: String? get() {
        val id = node.id ?: return null
        val uses = path.dropLast(1).filter { it.componentArgs != null }.mapNotNull { it.id }
        return if (uses.isEmpty()) null else (uses + id).joinToString("/")
    }

    /**
     * 出ていれば一時スコープ（部品の `args`・項目の `item`・`index`）を、どこかの visible が偽・項目が 0 件なら `null`。
     * [upTo] は道の先頭から何個のノードまで見るか（行の持ち主の `list` のスコープを取るときは行の手前まで）、[ownArgs] が偽なら
     * 自分（部品を使うノード）の `args` は入れない（使う側に書いた `swipeActions` は使う側のスコープで実行する）。
     */
    fun locals(
        scope: SduiScope,
        report: ((SduiIssue) -> Unit)? = null,
        ownArgs: Boolean = true,
        upTo: Int = path.size,
    ): Map<String, JsonValue>? {
        var locals = emptyMap<String, JsonValue>()
        for ((i, n) in path.take(upTo).withIndex()) {
            if (viaTemplate[i]) {
                val owner = path[i - 1]
                val here = if (locals.isEmpty()) scope else scope.adding(locals)
                val items = owner.propsBinding.evaluate(here, null)["items"]?.arrayValue
                val first = items?.firstOrNull() ?: return null
                locals = locals + mapOf("item" to first, "index" to JsonValue.Number(0.0))
            }
            // async の中は、今の data.<source> で描くスロット（14.2 節）の中だけが出ている（#1503）。
            if (i > 0 && path[i - 1].type == "async") {
                // ノードの data はたどらないので決めない（どのスロットの中も出ているものとして見る）。
                val hidden = path[i - 1].fields["source"]?.stringValue in nodeData[i - 1]
                val drawn = asyncSlot(path[i - 1], scope).takeUnless { hidden }
                if (drawn != null && slotKeys[i] != drawn) return null
            }
            val outside = if (locals.isEmpty()) scope else scope.adding(locals)
            // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている。#1534）。
            // bind は部品の args も足したスコープで評価する（レンダラ・画面のテストと同じ）。
            if (i > 0 && path[i - 1].type == "panel" && slotKeys[i] == null && !panelOpen(path[i - 1], outside)) return null
            val data = dataVisibleAt(i, scope)
            if (data != null) locals = locals + (SduiStore.DATA_SCOPE to data)
            val here = if (locals.isEmpty()) scope else scope.adding(locals)
            if (n.visible?.evaluate(here, report)?.isTruthy == false) return null
            if (ownArgs || i < path.size - 1) {
                n.componentArgs?.let {
                    locals = it.locals(here, report)
                    if (data != null) locals = locals + (SduiStore.DATA_SCOPE to data)
                }
            }
        }
        return locals
    }

    /**
     * 道の [i] 番目のノードから見える `data`。先祖のノードの `data` はたどらないので、読み込む前の値で画面の `data` に重ねる（読んでも
     * 「無い」にならず、同じ名前の画面の `data` は隠れる）。先祖に `data` が無ければ `null`（画面の `data` のまま）。
     */
    fun dataVisibleAt(i: Int, scope: SduiScope): JsonValue? {
        if (nodeData[i].isEmpty()) return null
        val fields = LinkedHashMap(scope.values[SduiStore.DATA_SCOPE]?.objectValue.orEmpty())
        for ((name, value) in nodeData[i]) {
            // 正規等価な外側のキーを外してから入れる（綴りは内側のものにする）。
            JsonKeys.existing(fields, name)?.let { fields.remove(it) }
            fields[name] = value
        }
        return JsonValue.Object(fields)
    }

    companion object {
        /** 壊れた入力でも止まる深さ（[SduiScreenTest] と同じ）。 */
        const val MAX_DEPTH = 512

        /**
         * `async` が今描くスロットの名前（`SduiAsyncPhase.of`）。`source` が画面の `data` の名前でない（ノードの `data` はたどらない）
         * ときは決めない（`null`。どのスロットも出ているものとして見る）。
         */
        fun asyncSlot(node: SduiNode, scope: SduiScope): String? {
            val source = node.fields["source"]?.stringValue ?: return null
            val data = scope.values["data"] as? JsonValue.Object ?: return null
            if (source !in data.fields) return null
            return SduiAsyncPhase.of(data.fields[source]).rawValue
        }

        /** `panel` が開いているか（[scope] で評価した props の `bind` の先の `state` が `true`）。 */
        fun panelOpen(node: SduiNode, scope: SduiScope): Boolean {
            val bind = node.propsBinding.evaluate(scope, null)["bind"]?.stringValue?.let(::parseStatePath) ?: return false
            return scope.values[SduiStore.STATE_SCOPE]?.valueAt(bind) == JsonValue.Bool(true)
        }

        /** [provided] は `given.data` に値を書いた、画面の `data` に無い名前（ノードの `data` をその値で描く。重ねて隠さない）。 */
        fun collect(root: SduiNode, provided: Set<String>): List<ExploreNode> {
            val out = mutableListOf<ExploreNode>()
            fun visit(
                node: SduiNode,
                location: String,
                ancestors: List<SduiNode>,
                via: List<Boolean>,
                slots: List<String?>,
                data: List<Map<String, JsonValue>>,
                depth: Int,
            ) {
                if (depth > MAX_DEPTH) return
                val path = ancestors + node
                out += ExploreNode(node, location, path, via, slots, data)
                // 自分の data は子孫からだけ見える。
                val inner = data.last() + (node.data - provided).mapValues { (_, source) -> SduiDataSourceState(source).published }
                node.children.forEachIndexed { i, child -> visit(child, "$location.children.$i", path, via + false, slots + null, data + inner, depth + 1) }
                // sectionHeader も、かたまりの先頭の項目の item で描くので、項目の中として 1 件目で評価する。
                for ((key, slot) in node.slots) {
                    visit(slot, "$location.$key", path, via + (key == "template" || key == "sectionHeader"), slots + key, data + inner, depth + 1)
                }
            }
            visit(root, "body", emptyList(), listOf(false), listOf(null), listOf(emptyMap()), 0)
            return out
        }
    }
}

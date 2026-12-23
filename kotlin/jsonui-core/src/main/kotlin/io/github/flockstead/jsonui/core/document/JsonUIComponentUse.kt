package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.style.PropReader
import io.github.flockstead.jsonui.core.style.transition

/**
 * 画面の `components` に書いた部品を使うノード（`{"type": "@component/名前", "args": {…}}`）の引数（仕様 1.6 節）。
 *
 * パースのときに部品の `body` を使う場所に展開し、展開したノードの [JsonUINode.componentArgs] に入れます。
 * 描くときは、使う側のスコープで [locals] を評価し、部品の中ではその結果だけを一時スコープ（`args`）にします
 * （使う側の `item`・`index` などは部品の中から見えない。`state`・`data`・`env` は画面のものが見える）。Swift と同じ。
 */
@ConsistentCopyVisibility
public data class JsonUIComponentArgs internal constructor(
    /** 部品の名前（`@component/` の後ろ）。描き方には使わない（報告・道具で部品を見分けるため）。 */
    val name: String,
    /** 使う側が書いた `args`（宣言に無いキーは除いたもの）を構文解析したもの。使う側のスコープで評価する。 */
    internal val binding: JsonUIBinding,
    /** 部品が宣言した引数の既定値。使う側が書かなかった引数に入れる。式は評価しない。 */
    internal val defaults: Map<String, JsonValue>,
) {
    /** 部品の中の一時スコープ（`mapOf("args" to {…})`）。[scope] は使う側のスコープ（使う側の一時スコープを含む）。 */
    public fun locals(scope: JsonUIScope, report: JsonUIIssueReporter?): Map<String, JsonValue> {
        val args = LinkedHashMap(binding.evaluate(scope, report).objectValue ?: emptyMap())
        for ((key, value) in defaults) {
            if (key !in args) args[key] = value
        }
        return mapOf("args" to JsonValue.Object(args))
    }
}

/** 部品の展開の上限（仕様 1.6 節）。 */
internal object JsonUIComponentLimits {
    /** 部品の中で部品を使う入れ子の深さの上限（画面から使った部品が 1）。超えた使い方は報告して読み飛ばす。 */
    const val MAX_DEPTH: Int = 8

    /** 1 つの画面で部品を展開する回数の上限。超えた使い方は報告して読み飛ばす。 */
    const val MAX_EXPANSIONS: Int = 1000

    /**
     * 1 つの画面で、部品を展開して作るノードの数の上限（中身が大きい部品を何度も使っても木が膨らみすぎないように）。
     * 超えたノードは読み飛ばし、最初の 1 つだけを報告する。
     */
    const val MAX_EXPANDED_NODES: Int = 10_000

    /**
     * 部品を展開したあとの木の、ノードの深さの上限（根が 1。部品の使い方は中身のルートに置き換わるので数えない）。
     * 手で書いた JSON が入れ子の上限（512）で届く深さを超えないように。超えたノードは読み飛ばし、最初の 1 つだけを報告する。
     */
    const val MAX_TREE_DEPTH: Int = 512
}

/**
 * 画面の `components` の表（と、アプリが渡した部品の束 [JsonUIComponentLibrary] の部品）と、展開の途中の状態。
 * パースは 1 スレッドで同期的に行う。
 */
internal class JsonUIComponentTable {
    class Definition(
        /** 宣言した引数と既定値。 */
        val args: Map<String, JsonValue>,
        /** 部品の中身。読めなければ `null`（定義の場所に報告済み。使う所では黙って読み飛ばす）。 */
        var body: JsonValue?,
        /** 部品の束の部品か。束の部品の中で使う部品は、束の中だけから探す。 */
        val fromLibrary: Boolean = false,
        /** 中身が `env.now` を読むか（束の部品だけ使う。画面の部品は画面の JSON ごと調べる）。 */
        val readsNow: Boolean = false,
    )

    /** 展開している部品。名前と、部品の束の部品か。 */
    data class Expanding(val name: String, val fromLibrary: Boolean)

    val definitions = linkedMapOf<String, Definition>()

    /** 部品の束の部品。画面の `components` に同じ名前が無いときに使う（仕様 1.6 節）。 */
    var library: Map<String, Definition> = emptyMap()

    /** 展開した束の部品のどれかが `env.now` を読むか。 */
    var libraryReadsNow = false

    /**
     * [name] の部品の定義。束の部品の中では束だけから、それ以外では画面の `components` を先に、無ければ束から探す
     * （画面の部品は束の同じ名前の部品より優先する。束の部品は、使う画面によって中身が変わらない）。
     */
    fun definition(name: String): Definition? =
        if (stack.lastOrNull()?.fromLibrary == true) library[name] else definitions[name] ?: library[name]

    /** 定義の中身を確かめているところ（入れ子の部品は展開せずに、名前と引数だけを確かめる）。 */
    var checkingOnly = false

    /** 展開している部品（外側から順）。循環と深さを見る。 */
    val stack = mutableListOf<Expanding>()
    var expansions = 0

    /** 展開して作ったノードの数（[JsonUIComponentLimits.MAX_EXPANDED_NODES] まで）。 */
    var expandedNodes = 0

    /** 展開の中で作るノードを 1 つ数える。上限を超えたら（最初の 1 回だけ）報告して `false`。 */
    fun countExpandedNode(location: String): Boolean {
        if (stack.isEmpty() || checkingOnly) return true
        expandedNodes += 1
        if (expandedNodes <= JsonUIComponentLimits.MAX_EXPANDED_NODES) return true
        if (expandedNodes == JsonUIComponentLimits.MAX_EXPANDED_NODES + 1) {
            expansionIssues += JsonUIIssue(
                JsonUIIssue.Code.INVALID_NODE, location, "components expand to more than ${JsonUIComponentLimits.MAX_EXPANDED_NODES} nodes",
            )
        }
        return false
    }

    /** 今読んでいるノードの深さ（根が 1。部品の使い方は数えない）。 */
    var depth = 0

    /** 深さの上限を超えたことを報告したか（最初の 1 回だけ報告する）。 */
    private var reportedDepth = false

    /** 深さ [depth] のノードを読んでよいか。展開の中で [JsonUIComponentLimits.MAX_TREE_DEPTH] を超えたら（最初の 1 回だけ）報告して `false`。 */
    fun allowsDepth(depth: Int, location: String): Boolean {
        if (stack.isEmpty() || checkingOnly || depth <= JsonUIComponentLimits.MAX_TREE_DEPTH) return true
        if (!reportedDepth) {
            reportedDepth = true
            expansionIssues += JsonUIIssue(
                JsonUIIssue.Code.INVALID_NODE, location, "components expand deeper than ${JsonUIComponentLimits.MAX_TREE_DEPTH} levels",
            )
        }
        return false
    }

    /** 展開そのものの報告（循環・深さ・回数）。展開の中の報告は捨てるので、別にためて最後に足す。 */
    val expansionIssues = mutableListOf<JsonUIIssue>()

    companion object {
        const val PREFIX = "@component/"
        val USAGE_KEYS = setOf("type", "args", "id", "visible", "sticky", "transition", "appear", "swipeActions", "scrollEffect")

        /** `@component/名前` なら名前（空もある）、そうでなければ `null`。 */
        fun nameOf(type: String): String? = if (type.startsWith(PREFIX)) type.substring(PREFIX.length) else null

        /**
         * ルートの `components` を読み、各定義の中身を確かめる。報告は `components.<名前>…` に出す。
         * [library] は部品の束の部品（画面の部品の中身からも使える。中身は束をパースしたときに確かめてある）。
         */
        fun parse(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
            library: Map<String, Definition> = emptyMap(),
        ): JsonUIComponentTable {
            fun invalid(at: String, message: String) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, at, message)
            }
            val table = JsonUIComponentTable()
            table.library = library
            if (value == null || value == JsonValue.Null) return table
            val entries = (value as? JsonValue.Object)?.fields ?: run {
                invalid("components", "components must be an object")
                return table
            }
            val names = entries.keys.sorted()
            for (name in names) {
                table.definitions[name] = parseDefinition(entries.getValue(name), "components.$name", issues) ?: continue
            }
            table.checkBodies(names, issues)
            return table
        }

        /**
         * 1 つの定義（`args` と `body`）を読む。オブジェクトでなければ報告して `null`。
         * `body` が無い・別の部品を使うなら報告して中身の無い定義にする（使う所で展開しない）。
         */
        private fun parseDefinition(value: JsonValue, at: String, issues: MutableList<JsonUIIssue>): Definition? {
            fun invalid(where: String, message: String) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, where, message)
            }
            val f = (value as? JsonValue.Object)?.fields ?: run {
                invalid(at, "a component must be an object with 'body'")
                return null
            }
            for (key in f.keys.sorted()) {
                if (key != "args" && key != "body") invalid("$at.$key", "unknown component key '$key'")
            }
            var args: Map<String, JsonValue> = emptyMap()
            f["args"]?.takeIf { it != JsonValue.Null }?.let { a ->
                if (a is JsonValue.Object) args = a.fields else invalid("$at.args", "args must be an object of default values")
            }
            var body = f["body"]?.takeIf { it != JsonValue.Null }
            val bodyType = ((body as? JsonValue.Object)?.fields?.get("type") as? JsonValue.Str)?.value
            if (body == null) {
                invalid("$at.body", "a component needs a 'body' node")
            } else if (bodyType != null && nameOf(bodyType) != null) {
                invalid("$at.body.type", "a component's body can't be another component")
                body = null
            }
            return Definition(args, body)
        }
    }

    /** 各定義の中身を 1 回だけ確かめる（使う所では同じ報告を出さない）。読めない中身は消す。 */
    private fun checkBodies(names: List<String>, issues: MutableList<JsonUIIssue>) {
        checkingOnly = true
        for (name in names) {
            val definition = definitions[name] ?: continue
            val body = definition.body ?: continue
            val at = "components.$name.body"
            val checked = (body as? JsonValue.Object)?.fields?.let { b ->
                for (key in listOf("visible", "sticky", "swipeActions")) {
                    if (b[key] != null && b[key] != JsonValue.Null) {
                        issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$at.$key", "write '$key' on the node that uses the component")
                    }
                }
                // 書けないキーの式は確かめない（同じ場所に 2 つ報告しない）。
                JsonValue.Object(b - "visible" - "sticky" - "swipeActions")
            } ?: body
            if (JsonUINode.parse(checked, at, issues, this) == null) definition.body = null
        }
        checkingOnly = false
    }
}

/** 部品を使うノードを読む。定義を確かめているときは名前と引数だけを見て、中身の無いノードを返す。 */
internal fun parseComponentUse(
    f: Map<String, JsonValue>,
    type: String,
    name: String,
    location: String,
    issues: MutableList<JsonUIIssue>,
    table: JsonUIComponentTable,
): JsonUINode? {
    fun invalid(at: String, message: String) {
        issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, at, message)
    }
    for (key in f.keys.sorted()) {
        if (key !in JsonUIComponentTable.USAGE_KEYS) {
            invalid("$location.$key", "a component use takes only type, args, id, visible, sticky, transition, appear, swipeActions and scrollEffect")
        }
    }
    val definition = table.definition(name) ?: run {
        invalid("$location.type", "no component named '$name' in components")
        return null
    }
    val given = parseGivenArgs(f["args"], name, definition, location, issues)
    val collected = mutableListOf<JsonUIIssue>()
    val args = JsonUIComponentArgs(name, JsonUIBinding.compile(JsonValue.Object(given), "$location.args") { collected += it }, definition.args)
    var id: String? = null
    f["id"]?.takeIf { it != JsonValue.Null }?.let { i ->
        if (i is JsonValue.Str) id = i.value else invalid("$location.id", "id must be a string")
    }
    val visible = f["visible"]?.takeIf { it != JsonValue.Null }?.let { JsonUIBinding.compile(it, "$location.visible") { collected += it } }
    val sticky = f["sticky"]?.takeIf { it != JsonValue.Null }?.let { JsonUIBinding.compile(it, "$location.sticky") { collected += it } }
    val transitionReader = PropReader(f, location, { issues += it }, code = JsonUIIssue.Code.INVALID_NODE)
    val transition = transitionReader.transition("transition")
    val appear = transitionReader.transition("appear")
    val swipeActions = JsonUISwipeActions.parse(f["swipeActions"], "$location.swipeActions", issues)
    val scrollEffect = JsonUIScrollEffect.parse(f["scrollEffect"], "$location.scrollEffect", issues)
    issues += collected

    if (table.checkingOnly) {
        return JsonUINode(
            type, id, JsonValue.Object(emptyMap()), JsonUIBinding.Constant(JsonValue.Object(emptyMap())), emptyList(), visible,
            emptyMap(), emptyMap(), emptyMap(), emptyMap(), transition, sticky, componentArgs = args, swipeActions = swipeActions,
            scrollEffect = scrollEffect,
            appear = appear,
        )
    }
    val body = definition.body ?: return null
    expansionLimit(name, definition, table)?.let { message ->
        table.expansionIssues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.type", message)
        return null
    }
    val node = expand(body, name, definition, location, table) ?: return null
    return node.copy(
        id = id ?: node.id,
        visible = visible,
        sticky = sticky,
        transition = transition ?: node.transition,
        appear = appear ?: node.appear,
        componentArgs = args,
        swipeActions = swipeActions,
        scrollEffect = scrollEffect ?: node.scrollEffect,
    )
}

/** 使う所の `args`。オブジェクトでなければ報告して空。定義に無い引数は報告して除く。 */
private fun parseGivenArgs(
    value: JsonValue?,
    name: String,
    definition: JsonUIComponentTable.Definition,
    location: String,
    issues: MutableList<JsonUIIssue>,
): Map<String, JsonValue> {
    val given = linkedMapOf<String, JsonValue>()
    value?.takeIf { it != JsonValue.Null }?.let { a ->
        if (a is JsonValue.Object) {
            given.putAll(a.fields)
        } else {
            issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.args", "args must be an object")
        }
    }
    for (key in given.keys.sorted()) {
        if (key !in definition.args) {
            issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, "$location.args.$key", "component '$name' has no arg '$key'")
            given.remove(key)
        }
    }
    return given
}

/** 展開すると止まらない・大きくなりすぎるときの理由（自分を使う・入れ子が深すぎる・展開の回数が多すぎる）。展開してよければ `null`。 */
private fun expansionLimit(name: String, definition: JsonUIComponentTable.Definition, table: JsonUIComponentTable): String? = when {
    JsonUIComponentTable.Expanding(name, definition.fromLibrary) in table.stack -> "component '$name' uses itself"
    table.stack.size >= JsonUIComponentLimits.MAX_DEPTH -> "components are nested more than ${JsonUIComponentLimits.MAX_DEPTH} levels"
    table.expansions >= JsonUIComponentLimits.MAX_EXPANSIONS ->
        "a screen expands components more than ${JsonUIComponentLimits.MAX_EXPANSIONS} times"
    else -> null
}

/** 定義の中身を展開する。中身の報告は定義の場所に出したので、ここでは捨てる。 */
private fun expand(
    body: JsonValue,
    name: String,
    definition: JsonUIComponentTable.Definition,
    location: String,
    table: JsonUIComponentTable,
): JsonUINode? {
    table.expansions += 1
    if (definition.readsNow) table.libraryReadsNow = true
    table.stack += JsonUIComponentTable.Expanding(name, definition.fromLibrary)
    val expanded = JsonUINode.parse(body, location, mutableListOf(), table)
    table.stack.removeAt(table.stack.lastIndex)
    return expanded
}

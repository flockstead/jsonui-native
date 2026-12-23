package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.ExpressionNode
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIBuiltinFunctions
import io.github.flockstead.jsonui.core.expression.JsonUITemplate

/**
 * ノードを描くときに読む `state` の範囲（仕様 2.2 節「描き直す範囲」）。`state` が変わったとき、レンダラは画面全体ではなく、
 * 変わったキーを読むノードだけを描き直す（Swift の `JsonUIStateReads` と同じ）。
 *
 * - 範囲は `state` のすぐ下のキー（`state.cart.items` なら `cart`）の集まりで持つ。それより深くは見ない（同じキーの下の別の値が
 *   変わっても描き直す。多めに描き直すのは見た目を変えない）。
 * - `state` を丸ごと使う式・式の添字で引く式（`state[key]`）は、どのキーも読むものとみなす（[all]）。
 * - 入力の `bind`（`state` の下のパス）は、レンダラが Store から直に読むので、そのキーを読むものとみなす。`bind` が式なら [all]。
 * - 構文エラーの式は読まないものとみなす（評価しても `null`）。
 * - キーはコードポイントの並びで比べる（NFC と NFD は別のキー）。
 *
 * 同じ形で、ノードが読む `data` のすぐ下のキー（データソースの名前）と `env` のすぐ下のキーも表す（[JsonUINode.dataReads]・
 * [JsonUINode.envReads]。[of] の `scope`）。
 */
public class JsonUIStateReads internal constructor(
    /** 読む `state` のすぐ下のキー（[all] なら空）。 */
    private val keySet: Set<String>,
    /** どのキーも読むかもしれない（`state` を丸ごと・式の添字で引く）。 */
    public val all: Boolean,
) {
    override fun equals(other: Any?): Boolean = other is JsonUIStateReads && all == other.all && keySet == other.keySet

    override fun hashCode(): Int = 31 * all.hashCode() + keySet.hashCode()

    override fun toString(): String = if (all) "JsonUIStateReads(all)" else "JsonUIStateReads($keys)"

    /** 読む `state` のすぐ下のキー（UTF-16 の順。[all] なら空）。 */
    public val keys: List<String> get() = keySet.sorted()

    /** 何も読まないか。 */
    public val isEmpty: Boolean get() = !all && keySet.isEmpty()

    internal fun union(other: JsonUIStateReads): JsonUIStateReads = when {
        all || other.all -> EVERYTHING
        keySet.containsAll(other.keySet) -> this
        keySet.isEmpty() -> other
        else -> JsonUIStateReads(keySet + other.keySet, false)
    }

    /** [changed]（[changedKeys]）のキーが変わったとき、描き直すか。 */
    public fun isAffectedBy(changed: List<String>): Boolean {
        if (changed.isEmpty()) return false
        return all || changed.any { it in keySet }
    }

    public companion object {
        /** 何も読まない。 */
        public val NONE: JsonUIStateReads = JsonUIStateReads(emptySet(), false)

        /** どのキーも読むかもしれない。 */
        public val EVERYTHING: JsonUIStateReads = JsonUIStateReads(emptySet(), true)

        private fun key(name: String) = JsonUIStateReads(setOf(name), false)

        /** 文言を引く `t` が読むとみなす `env` のキー（仕様 2.2 節・16 節）。 */
        internal const val LOCALE_KEY: String = "locale"

        /**
         * アプリが渡す `env` が [old] から [new] に変わったときに描き直すもの（仕様 2.2 節・5.4 節）。どちらかがオブジェクトでなければ `null`（画面ごと描き直す）。
         * `now` だけが変わったときは `now` を読むノード（[JsonUINode.readsNow]）だけを描き直し（`keys` は空）、ほかも変わったときは、
         * 変わったキー（[changedKeys]）を読むノードと、`now` も変わっていれば `now` を読むノードを描き直す。表は `state-reads.json` の `envChanges`。
         */
        public fun envChange(old: JsonValue, new: JsonValue): JsonUIEnvChange? {
            if (JsonUINowClock.onlyNowChanged(old, new)) {
                // 何も変わっていなければ `now` も描き直さない（オブジェクトでない同士は比べられないので、時刻が進んだとみなす）。
                return JsonUIEnvChange(now = changedKeys(old, new)?.isNotEmpty() ?: true, keys = emptyList())
            }
            val changed = changedKeys(old, new) ?: return null
            return JsonUIEnvChange(now = JsonUINowClock.KEY in changed, keys = changed)
        }

        /**
         * `state`（または画面の `data`）が [old] から [new] に変わったときの、変わったすぐ下のキー（UTF-16 の順。増えた・消えたキーを含む）。比べ方は式の `==`
         * （[JsonValue.strictlyEquals]。NFC と NFD は別、数は値で比べる）。どちらかがオブジェクトでなければ `null`（画面ごと描き直す）。
         */
        public fun changedKeys(old: JsonValue, new: JsonValue): List<String>? {
            if (old !is JsonValue.Object || new !is JsonValue.Object) return null
            val changed = LinkedHashSet<String>()
            for ((key, value) in old.fields) {
                val other = new.fields[key]
                if (other == null || !other.strictlyEquals(value)) changed += key
            }
            for (key in new.fields.keys) if (key !in old.fields) changed += key
            return changed.sorted()
        }

        /**
         * ノードの `data` の置き場所（Store の `nodeData`。`{ 持ち主: { 名前: 値 } }`）が [old] から [new] に変わったときの、変わった
         * データソースの名前（どの持ち主のものも合わせる。UTF-16 の順で重なりなし）。持ち主ごとに [changedKeys] と同じに比べ、
         * 片方にだけある持ち主は空のオブジェクトと比べる。`nodeData`、または変わった持ち主の値（片方にだけある持ち主を含む）がオブジェクトでなければ `null`（画面ごと描き直す）。
         *
         * 名前だけを返すので、同じ名前を読むノードは、どの持ち主のものかに関わらず描き直す（画面の `data` の同じ名前を読むノードも。
         * 多めに描き直すのは見た目を変えない）。持ち主まで分けないのは、ノードの読む範囲（[JsonUINode.dataReads]）が名前で決まるため。
         */
        public fun changedNodeDataNames(old: JsonValue, new: JsonValue): List<String>? {
            if (old !is JsonValue.Object || new !is JsonValue.Object) return null
            val changed = HashSet<String>()
            val empty = JsonValue.Object(emptyMap())
            fun merge(owner: JsonValue?, other: JsonValue?): Boolean {
                if (owner != null && other != null && (owner === other || owner.strictlyEquals(other))) return true
                val keys = changedKeys(owner ?: empty, other ?: empty) ?: return false
                changed += keys
                return true
            }
            for ((owner, value) in old.fields) if (!merge(value, new.fields[owner])) return null
            for ((owner, value) in new.fields) if (owner !in old.fields && !merge(null, value)) return null
            return changed.sorted()
        }

        /**
         * [node] を描くときに読む `state` の範囲（[JsonUINode.stateReads]）。[scope] が `data` なら、読む `data` のすぐ下のキー
         * （[JsonUINode.dataReads]。仕様 2.2 節）、`env` なら読む `env` のすぐ下のキー（[JsonUINode.envReads]）。
         *
         * 見るのは [JsonUINowClock.reads] と同じ所（そのノードの `props`・`visible`・`sticky`・`menu` と `swipeActions` の見出し・ほかのキー・
         * 部品の `args` と、子とスロットの `visible`・`sticky`）と、締め切りのイベントを持つノードの `expiresAt`（描いている間に判定する）。
         * `state` なら `props` の `bind`、`data` なら `source`（`async` がその名前のデータソースの値で描くスロットを決める）も見る。
         * イベントのアクション列と `data` の `request` は描くときに評価しないので見ない。
         */
        public fun of(node: JsonUINode): JsonUIStateReads = of(node, JsonUIStore.STATE_SCOPE)

        /** [node] を描くときに読む [scope]（`state`・`data`・`env`。ほかの値は `state` とみなす）のすぐ下のキー（[of] の説明を見る）。 */
        internal fun of(node: JsonUINode, scope: String): JsonUIStateReads {
            var reads = of(node.propsBinding, scope)
            if (scope == JsonUIStore.STATE_SCOPE) {
                reads = reads.union(bindReads(node.propsBinding))
            } else if (scope == JsonUIStore.DATA_SCOPE && node.type == "async") {
                (node.fields["source"] as? JsonValue.Str)?.let { reads = reads.union(key(it.value)) }
            }
            node.visible?.let { reads = reads.union(of(it, scope)) }
            node.sticky?.let { reads = reads.union(of(it, scope)) }
            if (JsonUIExpiry.watches(node)) node.expiresAt?.let { reads = reads.union(of(it, scope)) }
            for (item in node.menu + node.swipeActions?.buttons.orEmpty()) reads = reads.union(of(item.label, scope))
            for (value in node.fields.values) reads = reads.union(of(value, scope))
            node.componentArgs?.let { reads = reads.union(of(it.binding, scope)) }
            for (child in node.children + node.slots.values) {
                child.visible?.let { reads = reads.union(of(it, scope)) }
                child.sticky?.let { reads = reads.union(of(it, scope)) }
            }
            // 空の並びは empty の主軸の大きさで残りを分け合うかを決めるので、empty の props・部品の args も読む（仕様 14.1 節。#554）。
            node.slots["empty"]?.let { empty ->
                reads = reads.union(of(empty.propsBinding, scope))
                empty.componentArgs?.let { reads = reads.union(of(it.binding, scope)) }
            }
            return reads
        }

        /** `props` の `bind`（入力が Store から直に読む `state` の下のパス）のすぐ下のキー。 */
        private fun bindReads(props: JsonUIBinding): JsonUIStateReads {
            val bind = when (props) {
                is JsonUIBinding.Constant -> (props.value as? JsonValue.Object)?.fields?.get("bind")?.let { JsonUIBinding.Constant(it) }
                is JsonUIBinding.Object -> props.fields["bind"]
                else -> null
            } ?: return NONE
            if (bind !is JsonUIBinding.Constant) return EVERYTHING
            val text = (bind.value as? JsonValue.Str)?.value ?: return NONE
            val first = JsonPath.parse(text)?.segments?.firstOrNull() ?: return NONE
            return key(first)
        }

        private fun of(binding: JsonUIBinding, scope: String): JsonUIStateReads = when (binding) {
            is JsonUIBinding.Constant -> NONE
            is JsonUIBinding.Template -> of(binding.template, scope)
            is JsonUIBinding.Array -> binding.items.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
            is JsonUIBinding.Object -> binding.fields.values.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
        }

        private fun of(template: JsonUITemplate, scope: String): JsonUIStateReads = when (scope) {
            JsonUIStore.DATA_SCOPE -> template.dataReads
            JsonUIStore.ENV_SCOPE -> template.envReads
            else -> template.stateReads
        }

        /**
         * テンプレートの部分が読む [scope]（`state`・`data`・`env`）の範囲（[JsonUITemplate.stateReads]・[JsonUITemplate.dataReads]・
         * [JsonUITemplate.envReads]）。
         * 式ごとに範囲を作ってつなぐと `${}` の多い文字列で遅いので、キーを集めてから 1 回で作る（#543。Swift と同じ）。
         */
        internal fun of(parts: List<JsonUITemplate.Part>, scope: String = JsonUIStore.STATE_SCOPE): JsonUIStateReads {
            val keys = HashSet<String>()
            for (part in parts) {
                val node = (part as? JsonUITemplate.Part.Expression)?.expression?.node ?: continue
                if (!node.collectReads(scope, keys)) return EVERYTHING
            }
            return if (keys.isEmpty()) NONE else JsonUIStateReads(keys, false)
        }

        /** この式が読む [scope] のすぐ下のキーを [keys] に足す。[scope] を丸ごと使う・式の添字で引くなら `false`。 */
        private fun ExpressionNode.collectReads(scope: String, keys: MutableSet<String>): Boolean = when (this) {
            is ExpressionNode.Literal -> true
            is ExpressionNode.Identifier -> name != scope
            is ExpressionNode.Member -> if ((base as? ExpressionNode.Identifier)?.name == scope) keys.add(name).let { true } else base.collectReads(scope, keys)
            is ExpressionNode.Index -> {
                val literal = (index as? ExpressionNode.Literal)?.value as? JsonValue.Str
                if ((base as? ExpressionNode.Identifier)?.name == scope && literal != null) {
                    keys.add(literal.value)
                    true
                } else {
                    base.collectReads(scope, keys) && index.collectReads(scope, keys)
                }
            }
            is ExpressionNode.Call -> {
                // `t` はアプリの文言の表を引き、言語を切り替えるアプリは `env.locale` を変えて描き直す（仕様 16 節）。`env.locale` を読むとみなす。
                if (name == JsonUIBuiltinFunctions.TRANSLATE && scope == JsonUIStore.ENV_SCOPE) keys.add(LOCALE_KEY)
                args.all { it.collectReads(scope, keys) }
            }
            is ExpressionNode.Unary -> operand.collectReads(scope, keys)
            is ExpressionNode.Binary -> left.collectReads(scope, keys) && right.collectReads(scope, keys)
            is ExpressionNode.Conditional ->
                condition.collectReads(scope, keys) && then.collectReads(scope, keys) && otherwise.collectReads(scope, keys)
        }

        private fun of(value: JsonValue, scope: String): JsonUIStateReads = when (value) {
            is JsonValue.Str -> JsonUITemplate.parse(value.value) { _, _ -> }?.let { of(it, scope) } ?: NONE
            is JsonValue.Array -> value.items.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
            is JsonValue.Object -> value.fields.values.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
            else -> NONE
        }
    }
}

/** アプリが渡す `env` が変わったときに描き直すもの（[JsonUIStateReads.envChange]）。 */
public data class JsonUIEnvChange(
    /** `now` を読むノード（[JsonUINode.readsNow]。締め切りのイベントを持つノードを含む）を描き直すか。 */
    val now: Boolean,
    /** 変わったすぐ下のキー（UTF-16 の順。`now` を含むことがある）。このキーを読むノード（[JsonUINode.envReads]）を描き直す。 */
    val keys: List<String>,
)

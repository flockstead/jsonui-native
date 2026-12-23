package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.expression.ExpressionNode
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiBuiltinFunctions
import io.github.flockstead.sdui.core.expression.SduiTemplate

/**
 * ノードを描くときに読む `state` の範囲（仕様 2.2 節「描き直す範囲」）。`state` が変わったとき、レンダラは画面全体ではなく、
 * 変わったキーを読むノードだけを描き直す（Swift の `SduiStateReads` と同じ）。
 *
 * - 範囲は `state` のすぐ下のキー（`state.cart.items` なら `cart`）の集まりで持つ。それより深くは見ない（同じキーの下の別の値が
 *   変わっても描き直す。多めに描き直すのは見た目を変えない）。
 * - `state` を丸ごと使う式・式の添字で引く式（`state[key]`）は、どのキーも読むものとみなす（[all]）。
 * - 入力の `bind`（`state` の下のパス）は、レンダラが Store から直に読むので、そのキーを読むものとみなす。`bind` が式なら [all]。
 * - 構文エラーの式は読まないものとみなす（評価しても `null`）。
 * - キーはコードポイントの並びで比べる（NFC と NFD は別のキー）。
 *
 * 同じ形で、ノードが読む `data` のすぐ下のキー（データソースの名前）と `env` のすぐ下のキーも表す（[SduiNode.dataReads]・
 * [SduiNode.envReads]。[of] の `scope`）。
 */
public class SduiStateReads internal constructor(
    /** 読む `state` のすぐ下のキー（[all] なら空）。 */
    private val keySet: Set<String>,
    /** どのキーも読むかもしれない（`state` を丸ごと・式の添字で引く）。 */
    public val all: Boolean,
) {
    override fun equals(other: Any?): Boolean = other is SduiStateReads && all == other.all && keySet == other.keySet

    override fun hashCode(): Int = 31 * all.hashCode() + keySet.hashCode()

    override fun toString(): String = if (all) "SduiStateReads(all)" else "SduiStateReads($keys)"

    /** 読む `state` のすぐ下のキー（UTF-16 の順。[all] なら空）。 */
    public val keys: List<String> get() = keySet.sorted()

    /** 何も読まないか。 */
    public val isEmpty: Boolean get() = !all && keySet.isEmpty()

    internal fun union(other: SduiStateReads): SduiStateReads = when {
        all || other.all -> EVERYTHING
        keySet.containsAll(other.keySet) -> this
        keySet.isEmpty() -> other
        else -> SduiStateReads(keySet + other.keySet, false)
    }

    /** [changed]（[changedKeys]）のキーが変わったとき、描き直すか。 */
    public fun isAffectedBy(changed: List<String>): Boolean {
        if (changed.isEmpty()) return false
        return all || changed.any { it in keySet }
    }

    public companion object {
        /** 何も読まない。 */
        public val NONE: SduiStateReads = SduiStateReads(emptySet(), false)

        /** どのキーも読むかもしれない。 */
        public val EVERYTHING: SduiStateReads = SduiStateReads(emptySet(), true)

        private fun key(name: String) = SduiStateReads(setOf(name), false)

        /** 文言を引く `t` が読むとみなす `env` のキー（仕様 2.2 節・16 節）。 */
        internal const val LOCALE_KEY: String = "locale"

        /**
         * アプリが渡す `env` が [old] から [new] に変わったときに描き直すもの（仕様 2.2 節・5.4 節）。どちらかがオブジェクトでなければ `null`（画面ごと描き直す）。
         * `now` だけが変わったときは `now` を読むノード（[SduiNode.readsNow]）だけを描き直し（`keys` は空）、ほかも変わったときは、
         * 変わったキー（[changedKeys]）を読むノードと、`now` も変わっていれば `now` を読むノードを描き直す。表は `state-reads.json` の `envChanges`。
         */
        public fun envChange(old: JsonValue, new: JsonValue): SduiEnvChange? {
            if (SduiNowClock.onlyNowChanged(old, new)) {
                // 何も変わっていなければ `now` も描き直さない（オブジェクトでない同士は比べられないので、時刻が進んだとみなす）。
                return SduiEnvChange(now = changedKeys(old, new)?.isNotEmpty() ?: true, keys = emptyList())
            }
            val changed = changedKeys(old, new) ?: return null
            return SduiEnvChange(now = SduiNowClock.KEY in changed, keys = changed)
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
         * 多めに描き直すのは見た目を変えない）。持ち主まで分けないのは、ノードの読む範囲（[SduiNode.dataReads]）が名前で決まるため。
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
         * [node] を描くときに読む `state` の範囲（[SduiNode.stateReads]）。[scope] が `data` なら、読む `data` のすぐ下のキー
         * （[SduiNode.dataReads]。仕様 2.2 節）、`env` なら読む `env` のすぐ下のキー（[SduiNode.envReads]）。
         *
         * 見るのは [SduiNowClock.reads] と同じ所（そのノードの `props`・`visible`・`sticky`・`menu` と `swipeActions` の見出し・ほかのキー・
         * 部品の `args` と、子とスロットの `visible`・`sticky`）と、締め切りのイベントを持つノードの `expiresAt`（描いている間に判定する）。
         * `state` なら `props` の `bind`、`data` なら `source`（`async` がその名前のデータソースの値で描くスロットを決める）も見る。
         * イベントのアクション列と `data` の `request` は描くときに評価しないので見ない。
         */
        public fun of(node: SduiNode): SduiStateReads = of(node, SduiStore.STATE_SCOPE)

        /** [node] を描くときに読む [scope]（`state`・`data`・`env`。ほかの値は `state` とみなす）のすぐ下のキー（[of] の説明を見る）。 */
        internal fun of(node: SduiNode, scope: String): SduiStateReads {
            var reads = of(node.propsBinding, scope)
            if (scope == SduiStore.STATE_SCOPE) {
                reads = reads.union(bindReads(node.propsBinding))
            } else if (scope == SduiStore.DATA_SCOPE && node.type == "async") {
                (node.fields["source"] as? JsonValue.Str)?.let { reads = reads.union(key(it.value)) }
            }
            node.visible?.let { reads = reads.union(of(it, scope)) }
            node.sticky?.let { reads = reads.union(of(it, scope)) }
            if (SduiExpiry.watches(node)) node.expiresAt?.let { reads = reads.union(of(it, scope)) }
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
        private fun bindReads(props: SduiBinding): SduiStateReads {
            val bind = when (props) {
                is SduiBinding.Constant -> (props.value as? JsonValue.Object)?.fields?.get("bind")?.let { SduiBinding.Constant(it) }
                is SduiBinding.Object -> props.fields["bind"]
                else -> null
            } ?: return NONE
            if (bind !is SduiBinding.Constant) return EVERYTHING
            val text = (bind.value as? JsonValue.Str)?.value ?: return NONE
            val first = JsonPath.parse(text)?.segments?.firstOrNull() ?: return NONE
            return key(first)
        }

        private fun of(binding: SduiBinding, scope: String): SduiStateReads = when (binding) {
            is SduiBinding.Constant -> NONE
            is SduiBinding.Template -> of(binding.template, scope)
            is SduiBinding.Array -> binding.items.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
            is SduiBinding.Object -> binding.fields.values.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
        }

        private fun of(template: SduiTemplate, scope: String): SduiStateReads = when (scope) {
            SduiStore.DATA_SCOPE -> template.dataReads
            SduiStore.ENV_SCOPE -> template.envReads
            else -> template.stateReads
        }

        /**
         * テンプレートの部分が読む [scope]（`state`・`data`・`env`）の範囲（[SduiTemplate.stateReads]・[SduiTemplate.dataReads]・
         * [SduiTemplate.envReads]）。
         * 式ごとに範囲を作ってつなぐと `${}` の多い文字列で遅いので、キーを集めてから 1 回で作る（#543。Swift と同じ）。
         */
        internal fun of(parts: List<SduiTemplate.Part>, scope: String = SduiStore.STATE_SCOPE): SduiStateReads {
            val keys = HashSet<String>()
            for (part in parts) {
                val node = (part as? SduiTemplate.Part.Expression)?.expression?.node ?: continue
                if (!node.collectReads(scope, keys)) return EVERYTHING
            }
            return if (keys.isEmpty()) NONE else SduiStateReads(keys, false)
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
                if (name == SduiBuiltinFunctions.TRANSLATE && scope == SduiStore.ENV_SCOPE) keys.add(LOCALE_KEY)
                args.all { it.collectReads(scope, keys) }
            }
            is ExpressionNode.Unary -> operand.collectReads(scope, keys)
            is ExpressionNode.Binary -> left.collectReads(scope, keys) && right.collectReads(scope, keys)
            is ExpressionNode.Conditional ->
                condition.collectReads(scope, keys) && then.collectReads(scope, keys) && otherwise.collectReads(scope, keys)
        }

        private fun of(value: JsonValue, scope: String): SduiStateReads = when (value) {
            is JsonValue.Str -> SduiTemplate.parse(value.value) { _, _ -> }?.let { of(it, scope) } ?: NONE
            is JsonValue.Array -> value.items.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
            is JsonValue.Object -> value.fields.values.fold(NONE) { reads, item -> reads.union(of(item, scope)) }
            else -> NONE
        }
    }
}

/** アプリが渡す `env` が変わったときに描き直すもの（[SduiStateReads.envChange]）。 */
public data class SduiEnvChange(
    /** `now` を読むノード（[SduiNode.readsNow]。締め切りのイベントを持つノードを含む）を描き直すか。 */
    val now: Boolean,
    /** 変わったすぐ下のキー（UTF-16 の順。`now` を含むことがある）。このキーを読むノード（[SduiNode.envReads]）を描き直す。 */
    val keys: List<String>,
)

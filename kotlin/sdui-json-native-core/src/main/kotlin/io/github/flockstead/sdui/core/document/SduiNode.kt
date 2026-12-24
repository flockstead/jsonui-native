package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.component.SduiMarkdown
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.style.PropReader
import io.github.flockstead.sdui.core.style.SduiAppear
import io.github.flockstead.sdui.core.style.SduiStyle
import io.github.flockstead.sdui.core.style.SduiTheme
import io.github.flockstead.sdui.core.style.SduiTransition
import io.github.flockstead.sdui.core.style.transition

/**
 * UI のノード。
 *
 * 共通のキー（`type`・`id`・`props`・`children`・`visible`・`transition`・`appear`・`sticky`・`expiresAt`・`data`・`menu`・`swipeActions`・`scrollEffect`・`on*`）以外に、
 * ノードを値に持つキー（`async` の `content`・`loading`・`error` など）は「スロット」として読みます。
 * それ以外のキーは [fields] にそのまま残します。
 */
@ConsistentCopyVisibility
public data class SduiNode internal constructor(
    val type: String,
    val id: String?,
    /** コンポーネント固有のプロパティ（JSON のまま）。 */
    val props: JsonValue,
    /** [props] の `${}` を構文解析したもの。 */
    val propsBinding: SduiBinding,
    val children: List<SduiNode>,
    /** 表示するか（式を書ける）。省略時は表示する。 */
    val visible: SduiBinding?,
    /** イベント名（`onTap` など）→ アクション列。 */
    val events: Map<String, SduiActionList>,
    /** このノードの子孫から参照できるデータソース。 */
    val data: Map<String, SduiDataSource>,
    /** ノードを値に持つ、共通でないキー。 */
    val slots: Map<String, SduiNode>,
    /** 上のどれにも当たらないキー（`async` の `source` など）。 */
    val fields: Map<String, JsonValue>,
    /** `visible` が変わって出入りするときの動き（仕様 1.1 節）。無ければ動かさずに出し入れする。 */
    val transition: SduiTransition? = null,
    /**
     * 縦の `scroll` の中で上に貼り付くか（式を書ける。仕様 1.1 節）。省略時は貼り付かない。
     * 読むのは親の `scroll` で、区切り方は [io.github.flockstead.sdui.core.component.SduiScrollSection.sections] が決める。
     */
    val sticky: SduiBinding? = null,
    /** 押すと開くメニュー（`button`・`icon` だけ。仕様 13 節）。空ならメニューは無い。 */
    val menu: List<SduiMenuItem> = emptyList(),
    /**
     * 画面の `components` の部品を展開したノードなら、その引数（仕様 1.6 節）。描くときは使う側のスコープで
     * [SduiComponentArgs.locals] を評価し、このノードから下はその一時スコープだけで描く。
     * `visible`・`sticky` は使う側に書いたもので、使う側のスコープで評価する。
     */
    val componentArgs: SduiComponentArgs? = null,
    /** 一覧の行を横に払うと出すボタン（仕様 14.1 節）。効くのは縦の `list` の `template` のルートだけ。部品を使うノードでは使う側に書いたもの。無ければ `null`。 */
    val swipeActions: SduiSwipeActions? = null,
    /**
     * スクロールの位置に合わせて見た目を変える効果（仕様 13.9 節）。効くのは自分でスクロールする縦の `scroll` のすぐ中の子だけ。
     * 部品を使うノードでは、使う側に書いたものが中身のルートのものに代わる。無ければ `null`。
     */
    val scrollEffect: SduiScrollEffect? = null,
    /**
     * 締め切り（式を書ける。仕様 1.1 節「締め切りのイベント」）。達したら `onExpire` を 1 回だけ走らせる（判定は [SduiExpiry]）。
     * 省略・`null` なら締め切りは無い。
     */
    val expiresAt: SduiBinding? = null,
    /**
     * 初めて画面の見える範囲に入ったときに一度だけ動かす、出てくるときの動き（仕様 1.1 節「出現の動き」。判定は [SduiAppear]）。
     * 書き方は `transition` と同じ。無ければ動かさない。
     */
    val appear: SduiTransition? = null,
) {
    /**
     * 描くときに評価する式が `env.now` を読むか（[SduiNowClock.reads]）。`env.now` だけが進んだときは、これが真のノードだけを
     * 描き直す（仕様 5.4 節）。初めて読んだときに求めて覚える。
     */
    public val readsNow: Boolean by lazy(LazyThreadSafetyMode.PUBLICATION) { SduiNowClock.reads(this) }

    /** スロット `template` を `props.items` の数だけ繰り返す `row`・`column` か（このとき `children` は描かない。仕様 13 節「並びの繰り返し」）。 */
    public val repeatsTemplate: Boolean get() = (type == "row" || type == "column") && "template" in slots

    /**
     * 描くときに読む `state` の範囲（[SduiStateReads.of]）。`state` が変わったときは、変わったキーを読むノードだけを描き直す
     * （仕様 2.2 節）。初めて読んだときに求めて覚える。
     */
    public val stateReads: SduiStateReads by lazy(LazyThreadSafetyMode.PUBLICATION) { SduiStateReads.of(this) }

    /**
     * 描くときに読む `data` のすぐ下のキー（データソースの名前。[SduiStateReads.of] の `scope`）。画面の `data` が変わったときは、
     * 変わったキーを読むノードだけを描き直す（仕様 2.2 節）。
     */
    public val dataReads: SduiStateReads by lazy(LazyThreadSafetyMode.PUBLICATION) { SduiStateReads.of(this, SduiStore.DATA_SCOPE) }

    /**
     * 描くときに読む `env` のすぐ下のキー（[SduiStateReads.of] の `scope`）。アプリが `env` を変えたときは、変わったキーを読む
     * ノードだけを描き直す（仕様 2.2 節。`now` だけが変わったときは [readsNow] のノードだけ）。
     */
    public val envReads: SduiStateReads by lazy(LazyThreadSafetyMode.PUBLICATION) { SduiStateReads.of(this, SduiStore.ENV_SCOPE) }

    /**
     * 描くときの `props`: [propsBinding] を [scope] で評価し、テーマの名前付きのスタイル（`props.style` と型ごとの既定）を
     * 重ねたもの（仕様 3・15.1 節）。[location] は `props` の場所（`body.children.0.props`）。
     *
     * `text` で、重ねた後の `format` が `markdown` なら、`text` の `${}` で埋め込んだ値の記号に印を付け、記法として読ませない形にする
     * （装飾するのは画面の作者が書いた部分だけ。仕様 13.6 節）。式は 1 回だけ評価する。Swift の `resolvedProps` と同じ。
     */
    public fun resolvedProps(scope: SduiScope, location: String, theme: SduiTheme?, report: SduiIssueReporter?): Map<String, JsonValue> {
        val binding = propsBinding
        val textBinding = (binding as? SduiBinding.Object)?.fields?.get("text") as? SduiBinding.Template
        var markedText: JsonValue? = null
        // format は名前付きのスタイルに書けない（仕様 15.1 節）ので、props に format の無い text は印を付けた文字を作らない。
        val marks = type == "text" && binding is SduiBinding.Object && "format" in binding.fields && textBinding != null
        val evaluated: Map<String, JsonValue> = if (marks && binding is SduiBinding.Object && textBinding != null) {
            val out = LinkedHashMap<String, JsonValue>()
            for ((k, v) in binding.fields) {
                if (k == "text") {
                    val (value, withMarks) = textBinding.template.evaluateMarkingValues(scope, report, textBinding.location, SduiMarkdown::markValue)
                    out[k] = value
                    markedText = withMarks
                } else {
                    out[k] = v.evaluate(scope, report)
                }
            }
            out
        } else {
            binding.evaluate(scope, report).objectValue ?: emptyMap()
        }
        val props = SduiStyle.expand(evaluated, type, location, theme, report)
        val marked = markedText ?: return props
        if (props["format"]?.stringValue != "markdown") return props
        return props + ("text" to marked)
    }

    internal companion object {
        private val COMMON_KEYS = setOf(
            "type", "id", "props", "children", "visible", "transition", "appear", "sticky", "expiresAt", "data", "menu", "swipeActions", "scrollEffect",
        )

        /** `on` の後ろが大文字で始まるキーをイベントとみなす（`onTap`、`onAppear`）。 */
        fun isEventKey(key: String): Boolean = key.length > 2 && key.startsWith("on") && key[2] in 'A'..'Z'

        fun looksLikeNode(value: JsonValue): Boolean = value is JsonValue.Object && value.fields["type"] is JsonValue.Str

        /**
         * ノードをパースします。読めない形なら報告して `null`（親はこのノードを読み飛ばす）。
         * `@component/…` のノードは `components` の部品を展開する（無ければ部品は無いものとして報告する）。
         */
        fun parse(value: JsonValue, location: String, issues: MutableList<SduiIssue>, components: SduiComponentTable? = null): SduiNode? {
            fun invalid(at: String, message: String) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NODE, at, message)
            }
            val f = value.objectValue ?: run {
                invalid(location, "node must be an object")
                return null
            }
            val type = f["type"]?.stringValue?.takeIf { it.isNotEmpty() } ?: run {
                invalid(location, "node needs a string 'type'")
                return null
            }
            SduiComponentTable.nameOf(type)?.let { name ->
                return parseComponentUse(f, type, name, location, issues, components ?: SduiComponentTable())
            }
            if (components == null) return parseObject(f, type, location, issues, null)
            if (!components.allowsDepth(components.depth + 1, location) || !components.countExpandedNode(location)) return null
            components.depth += 1
            try {
                return parseObject(f, type, location, issues, components)
            } finally {
                components.depth -= 1
            }
        }

        /** 部品の使い方でないノード（[parse] が形と上限を確かめた後）。 */
        private fun parseObject(
            f: Map<String, JsonValue>,
            type: String,
            location: String,
            issues: MutableList<SduiIssue>,
            components: SduiComponentTable?,
        ): SduiNode {
            // 式のコンパイルの報告（collected）は、ノードのほかの報告のあとにまとめて足す。
            val collected = mutableListOf<SduiIssue>()
            val id = parseId(f["id"], location, issues)
            val props = parseProps(f["props"], location, issues)
            val propsBinding = SduiBinding.compile(props, "$location.props") { collected += it }
            val children = parseChildren(f["children"], location, issues, components)
            val visible = compileIfPresent(f["visible"], "$location.visible", collected)
            val sticky = compileIfPresent(f["sticky"], "$location.sticky", collected)
            val expiresAt = compileIfPresent(f["expiresAt"], "$location.expiresAt", collected)

            val transitionReader = PropReader(f, location, { issues += it }, code = SduiIssue.Code.INVALID_NODE)
            val transition = transitionReader.transition("transition")
            val appear = transitionReader.transition("appear")

            val data = SduiDataSource.parseTable(f["data"], "$location.data", issues)

            val (events, slots, fields) = parseOtherKeys(f, location, issues, components)
            val menu = parseMenu(f["menu"], type, events, location, issues)
            val swipeActions = SduiSwipeActions.parse(f["swipeActions"], "$location.swipeActions", issues)
            val scrollEffect = SduiScrollEffect.parse(f["scrollEffect"], "$location.scrollEffect", issues)
            checkRequired(type, slots, fields, location, issues)
            checkRepeat(type, slots, children, location, issues)
            issues += collected
            return SduiNode(
                type, id, props, propsBinding, children, visible, events, data, slots, fields, transition, sticky, menu,
                swipeActions = swipeActions,
                scrollEffect = scrollEffect,
                expiresAt = expiresAt,
                appear = appear,
            )
        }

        /** `id`（文字列）。無い・`null` なら `null`、文字列でなければ報告して `null`。 */
        private fun parseId(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): String? {
            if (value == null || value == JsonValue.Null) return null
            if (value is JsonValue.Str) return value.value
            issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.id", "id must be a string")
            return null
        }

        /** `props`（オブジェクト）。無い・`null` なら空のオブジェクト、オブジェクトでなければ報告して空のオブジェクト。 */
        private fun parseProps(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): JsonValue {
            if (value == null || value == JsonValue.Null) return JsonValue.Object(emptyMap())
            if (value is JsonValue.Object) return value
            issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.props", "props must be an object")
            return JsonValue.Object(emptyMap())
        }

        /** `children`（ノードの配列）。読めない子は読み飛ばす（報告はその子の parse がする）。配列でなければ報告して空。 */
        private fun parseChildren(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
            components: SduiComponentTable?,
        ): List<SduiNode> {
            if (value == null || value == JsonValue.Null) return emptyList()
            if (value !is JsonValue.Array) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.children", "children must be an array")
                return emptyList()
            }
            val children = mutableListOf<SduiNode>()
            value.items.forEachIndexed { i, item -> parse(item, "$location.children.$i", issues, components)?.let { children += it } }
            return children
        }

        /** 書いてあれば（`null` でなければ）式としてコンパイルする。 */
        private fun compileIfPresent(
            value: JsonValue?,
            location: String,
            collected: MutableList<SduiIssue>,
        ): SduiBinding? = value?.takeIf { it != JsonValue.Null }?.let { v -> SduiBinding.compile(v, location) { collected += it } }

        /** 共通のキー以外を、イベント（`on…`）・スロット（ノードの形の値）・そのほかの値に振り分けたもの。 */
        private data class OtherKeys(
            val events: Map<String, SduiActionList>,
            val slots: Map<String, SduiNode>,
            val fields: Map<String, JsonValue>,
        )

        /** 共通のキー（[COMMON_KEYS]）以外のキーを振り分ける。キーは UTF-16 の順に読む（報告の順を決めるため）。 */
        private fun parseOtherKeys(
            f: Map<String, JsonValue>,
            location: String,
            issues: MutableList<SduiIssue>,
            components: SduiComponentTable?,
        ): OtherKeys {
            val events = linkedMapOf<String, SduiActionList>()
            val slots = linkedMapOf<String, SduiNode>()
            val fields = linkedMapOf<String, JsonValue>()
            for (key in f.keys.sorted()) {
                if (key in COMMON_KEYS) continue
                val v = f.getValue(key)
                when {
                    isEventKey(key) -> events[key] = SduiActionList.parse(v, "$location.$key", issues)
                    looksLikeNode(v) -> parse(v, "$location.$key", issues, components)?.let { slots[key] = it }
                    else -> fields[key] = v
                }
            }
            return OtherKeys(events, slots, fields)
        }

        /**
         * `menu` を読む。書けるのは `button`・`icon` だけで、ほかの種類では報告して読まない。
         * 項目のあるメニューを持つノードの `onTap`・`onLongPress` は走らないので、書いてあれば報告する（列は残す）。
         */
        fun parseMenu(
            value: JsonValue?,
            type: String,
            events: Map<String, SduiActionList>,
            location: String,
            issues: MutableList<SduiIssue>,
        ): List<SduiMenuItem> {
            if (value == null || value == JsonValue.Null) return emptyList()
            if (type != "button" && type != "icon") {
                issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.menu", "menu works only on button and icon; ignored")
                return emptyList()
            }
            val menu = SduiMenuItem.parseList(value, "$location.menu", issues)
            if (menu.isNotEmpty()) {
                for (event in listOf("onLongPress", "onTap")) {
                    if (events[event]?.isEmpty == false) {
                        issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.$event", "$event is ignored on a node with a menu")
                    }
                }
            }
            return menu
        }

        /** `template` を書いた `row`・`column` は子を描かないので、子も書いてあれば報告する（仕様 13 節「並びの繰り返し」）。 */
        fun checkRepeat(type: String, slots: Map<String, SduiNode>, children: List<SduiNode>, location: String, issues: MutableList<SduiIssue>) {
            if ((type == "row" || type == "column") && "template" in slots && children.isNotEmpty()) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.children", "children are ignored on a $type with a 'template'")
            }
        }

        /** 組み込みのノードに要るスロット・キーを確かめる。無くてもノードは読み、描くときはそこを空にする。 */
        fun checkRequired(type: String, slots: Map<String, SduiNode>, fields: Map<String, JsonValue>, location: String, issues: MutableList<SduiIssue>) {
            when (type) {
                "list", "grid", "pager", "swipeCards" -> if ("template" !in slots) {
                    issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.template", "$type needs a 'template' node")
                }
                "async" -> {
                    if (fields["source"]?.stringValue.isNullOrEmpty()) {
                        issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.source", "async needs a data source name in 'source'")
                    }
                    if ("content" !in slots) {
                        issues += SduiIssue(SduiIssue.Code.INVALID_NODE, "$location.content", "async needs a 'content' node")
                    }
                }
            }
        }
    }
}

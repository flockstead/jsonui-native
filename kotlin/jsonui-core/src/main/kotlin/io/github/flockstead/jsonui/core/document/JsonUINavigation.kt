package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.component.STATE_PATH_EXPECTATION
import io.github.flockstead.jsonui.core.component.parseStatePath
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.expression.JsonUITemplate
import io.github.flockstead.jsonui.core.style.JsonUIAppearance
import io.github.flockstead.jsonui.core.valueAt

/**
 * 画面ドキュメントの `navigation`（仕様 1.4 節）。画面のタイトルと、ナビゲーションバーの出し方・右側のボタンを書く。
 *
 * ```json
 * "navigation": {
 *   "title": "${state.name}",
 *   "bar": "visible",
 *   "back": "auto",
 *   "actions": [{ "id": "share", "label": "共有", "icon": "share", "onTap": [{ "type": "shareSheet", "text": "…" }] },
 *               { "id": "cart", "label": "カート", "icon": "cart", "badge": "${'$'}{env.cartCount}", "onTap": [{ "type": "navigate", "route": "cart" }] }]
 * }
 * ```
 *
 * 描くのはアプリのナビゲーション（Compose の TopAppBar、SwiftUI の `navigationTitle`・`toolbar`）。
 * ライブラリはここで、式を評価した値（[JsonUINavigationBar]）を出すだけにする。Swift の `JsonUINavigation` と同じ。
 */
@ConsistentCopyVisibility
public data class JsonUINavigation internal constructor(
    internal val title: JsonUIBinding?,
    public val bar: Bar,
    public val back: Back,
    internal val actions: List<Action>,
    /** バーの背景の出し方。 */
    public val barStyle: BarStyle = BarStyle.AUTOMATIC,
    /** この画面を出している間の見た目（`system` なら固定しない。仕様 1.4 節）。 */
    public val appearance: JsonUIAppearance = JsonUIAppearance.SYSTEM,
    /** タイトルの出し方。 */
    public val titleDisplay: TitleDisplay = TitleDisplay.INLINE,
    internal val search: Search? = null,
) {
    /** バーの検索欄（評価する前）。アプリは [resolve] の結果（[JsonUINavigationBar.Search]）を使う。 */
    internal data class Search(
        /** 入力を書く Store のパス（`state.` から始まる）。 */
        val bind: JsonPath,
        val placeholder: JsonUIBinding?,
        val onChange: JsonUIActionList,
        val onSubmit: JsonUIActionList,
        val onCancel: JsonUIActionList,
    )

    /** バーを出すか。 */
    public enum class Bar(public val rawValue: String) {
        /** 出す（既定）。 */
        VISIBLE("visible"),

        /** 出さない（画面の中で自分で描く）。 */
        HIDDEN("hidden"),
    }

    /** 戻るボタン（←・‹）を出すか。押したときは `back` アクションと同じ。 */
    public enum class Back(public val rawValue: String) {
        /** 戻れる画面があれば出す（既定）。 */
        AUTO("auto"),

        /** 出さない。 */
        HIDDEN("hidden"),
    }

    /** バーの背景の出し方（仕様 1.4 節）。画像を敷いた画面で、バーを透かすのに使う。 */
    public enum class BarStyle(public val rawValue: String) {
        /** OS・アプリの既定（既定。書かないときと同じ）。 */
        AUTOMATIC("automatic"),

        /** いつも背景を付ける（端まで巻き戻しても透けない）。 */
        STANDARD("standard"),

        /** いつも透かす（背景を付けない）。 */
        TRANSPARENT("transparent"),

        /** スクロールの先頭では透かし、中身が下に潜ったら背景を付ける。 */
        SCROLL_EDGE("scrollEdge"),
    }

    /** タイトルの出し方（仕様 1.4 節）。 */
    public enum class TitleDisplay(public val rawValue: String) {
        /** バーの中の小さなタイトル（既定。書かないときと同じ。両 OS で同じ出し方にするため、OS・アプリの既定には任せない）。 */
        INLINE("inline"),

        /** バーの下に大きなタイトルを出し、中身を上へスクロールするとバーの中の小さなタイトルに縮む。 */
        LARGE("large"),
    }

    /** バーの右側のボタン（評価する前）。アプリは [resolve] の結果（[JsonUINavigationBar.Item]）を使う。 */
    internal data class Action(
        val id: String,
        val label: JsonUIBinding,
        val icon: JsonUIBinding?,
        val badge: JsonUIBinding?,
        val onTap: JsonUIActionList,
        /** 元の JSON の添字（報告の場所に使う）。 */
        val index: Int,
    )

    /**
     * 式を [scope] で評価して、バーに描く値にします。描き直すたびに呼んでよいが、評価の誤りはそのたびに報告します。
     *
     * [scope] は画面の本文と同じもの（`state`・`data`・`env` と、アプリの関数・文言の表）を渡す。
     * 報告の場所は `navigation.…`（ドキュメントのルートの `navigation`）。
     *
     * - タイトル: 文字列・数値・bool は `${}` の埋め込みと同じ形。`null` はタイトル無し。配列・オブジェクトは報告してタイトル無し。
     * - ボタンの文字: 同じ形。`null` は空文字。配列・オブジェクトは報告して空文字。
     * - アイコン: アイコンの名前の形の文字列だけ。それ以外は報告してアイコン無し（文字で描く）。`null` は報告せずにアイコン無し。
     * - バッジ: タブのバッジと同じ（[JsonUIAppDocument.resolve]）。`null`・`false`・空文字・1 未満の数・整数でない数は出さない。
     *   `true` は印だけ（[JsonUINavigationBar.Item.badge] が空文字）。1 以上の整数は数字（99 を超えたら `99+`）、文字列はそのまま。
     *   配列・オブジェクトは報告して出さない。
     * - 検索欄の文字: `bind` の値。文字列はそのまま、`null`・無いは空、数値・bool は `${'$'}{}` の埋め込みと同じ形。配列・オブジェクトは
     *   報告して空。案内の文字（`placeholder`）はタイトルと同じ形（`null` は空）。
     */
    public fun resolve(scope: JsonUIScope, report: JsonUIIssueReporter? = null): JsonUINavigationBar {
        var resolvedTitle: String? = null
        if (title != null) {
            when (val v = title.evaluate(scope, report)) {
                JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "navigation.title", "title must be a string, number or bool"))
                else -> resolvedTitle = JsonUITemplate.embed(v)
            }
        }
        val items = actions.map { action ->
            val at = "navigation.actions.${action.index}"
            val label = when (val v = action.label.evaluate(scope, report)) {
                is JsonValue.Array, is JsonValue.Object -> {
                    report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$at.label", "label must be a string, number or bool"))
                    ""
                }
                else -> JsonUITemplate.embed(v)
            }
            var icon: String? = null
            if (action.icon != null) {
                val v = action.icon.evaluate(scope, report)
                val s = v.stringValue
                when {
                    v == JsonValue.Null -> Unit
                    s != null && isIconName(s) -> icon = s
                    else -> report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$at.icon", ICON_MESSAGE))
                }
            }
            val badge = action.badge?.let { binding ->
                JsonUIBadge.text(binding.evaluate(scope, report)) {
                    report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$at.badge", JsonUIBadge.MESSAGE))
                }
            }
            JsonUINavigationBar.Item(action.id, label, icon, action.onTap, "$at.onTap", badge)
        }
        return JsonUINavigationBar(resolvedTitle, bar, back, items, barStyle, appearance, titleDisplay, search?.let { resolveSearch(it, scope, report) })
    }

    private fun resolveSearch(search: Search, scope: JsonUIScope, report: JsonUIIssueReporter?): JsonUINavigationBar.Search {
        val at = JsonUINavigationBar.Search.LOCATION
        val text = JsonUINavigationBar.Search.text(JsonValue.Object(scope.values).valueAt(search.bind) ?: JsonValue.Null) ?: run {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$at.bind", "a search field shows a string, number or bool"))
            ""
        }
        var placeholder = ""
        if (search.placeholder != null) {
            when (val v = search.placeholder.evaluate(scope, report)) {
                JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$at.placeholder", "placeholder must be a string, number or bool"))
                else -> placeholder = JsonUITemplate.embed(v)
            }
        }
        return JsonUINavigationBar.Search(search.bind, text, placeholder, search.onChange, search.onSubmit, search.onCancel)
    }

    internal companion object {
        private const val ICON_MESSAGE = "icon must be an icon name like 'share' or 'heart.fill'"
        private const val FILL = ".fill"

        /** アイコンの名前の形（`share`・`heart.fill`）。名前があるかは描く側が決める（`schema/icons.json`）。 */
        fun isIconName(s: String): Boolean {
            val body = if (s.length > FILL.length && s.endsWith(FILL)) s.dropLast(FILL.length) else s
            if (body.isEmpty() || body[0] !in 'a'..'z') return false
            return body.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' }
        }

        /** `${'$'}{` を含む文字列は式として扱い、名前の形かは評価してから確かめる（`$${'$'}{` の文字そのものも含む。仕様 1.4 節）。 */
        private fun hasExpression(s: String): Boolean = s.contains("\${")

        /** 無い・`null` なら `null`。形の誤りは `invalidNavigation` を報告して、その部分を既定値にする。 */
        fun parse(value: JsonValue?, location: String, issues: MutableList<JsonUIIssue>): JsonUINavigation? {
            if (value == null || value == JsonValue.Null) return null
            val f = (value as? JsonValue.Object)?.fields
            if (f == null) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, location, "navigation must be an object")
                return null
            }

            var title: JsonUIBinding? = null
            when (val t = f["title"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$location.title", "title must be a string, number or bool")
                else -> title = JsonUIBinding.compile(t, "$location.title") { issues += it }
            }

            val bar = choice(f["bar"], Bar.VISIBLE, Bar.entries.map { it to it.rawValue }, "$location.bar", issues)
            val back = choice(f["back"], Back.AUTO, Back.entries.map { it to it.rawValue }, "$location.back", issues)
            val barStyle = choice(f["barStyle"], BarStyle.AUTOMATIC, BarStyle.entries.map { it to it.rawValue }, "$location.barStyle", issues)
            val appearance =
                choice(f["appearance"], JsonUIAppearance.SYSTEM, JsonUIAppearance.entries.map { it to it.rawValue }, "$location.appearance", issues)
            val titleDisplay =
                choice(f["titleDisplay"], TitleDisplay.INLINE, TitleDisplay.entries.map { it to it.rawValue }, "$location.titleDisplay", issues)

            val actions = mutableListOf<Action>()
            when (val a = f["actions"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Array -> {
                    val seen = mutableListOf<String>()
                    a.items.forEachIndexed { i, item ->
                        parseAction(item, i, "$location.actions.$i", seen, issues)?.let { actions += it }
                    }
                }
                else -> issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$location.actions", "actions must be an array")
            }
            val search = parseSearch(f["search"], "$location.search", issues)
            return JsonUINavigation(title, bar, back, actions, barStyle, appearance, titleDisplay, search)
        }

        /**
         * `search`（仕様 1.4 節）。無い・`null` なら `null`。オブジェクトでない・`bind` が読めないときは報告して `null`（検索欄を出さない）。
         * `placeholder` は `title` と同じ形（配列・オブジェクトは報告して無し）。
         */
        private fun parseSearch(value: JsonValue?, location: String, issues: MutableList<JsonUIIssue>): Search? {
            if (value == null || value == JsonValue.Null) return null
            val f = (value as? JsonValue.Object)?.fields
            if (f == null) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, location, "search must be an object")
                return null
            }
            // `${'$'}{}` は書けない（バーの検索欄は画面に 1 つで、組み立てる要が無い。式のまま読むとパスの綴りになってしまう）。
            val bind = f["bind"]?.stringValue?.takeUnless(::hasExpression)?.let(::parseStatePath)
            if (bind == null) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$location.bind", "search needs 'bind' ($STATE_PATH_EXPECTATION, without \${})")
                return null
            }
            var placeholder: JsonUIBinding? = null
            when (val p = f["placeholder"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, "$location.placeholder", "placeholder must be a string, number or bool")
                else -> placeholder = JsonUIBinding.compile(p, "$location.placeholder") { issues += it }
            }
            return Search(
                bind = JsonPath(listOf(JsonUIStore.STATE_SCOPE) + bind.segments),
                placeholder = placeholder,
                onChange = JsonUIActionList.parse(f["onChange"], "$location.onChange", issues),
                onSubmit = JsonUIActionList.parse(f["onSubmit"], "$location.onSubmit", issues),
                onCancel = JsonUIActionList.parse(f["onCancel"], "$location.onCancel", issues),
            )
        }

        private fun parseAction(
            item: JsonValue,
            index: Int,
            at: String,
            seen: MutableList<String>,
            issues: MutableList<JsonUIIssue>,
        ): Action? {
            fun invalid(where: String, message: String): Action? {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NAVIGATION, where, message)
                return null
            }
            val a = (item as? JsonValue.Object)?.fields ?: return invalid(at, "an action must be an object")
            val id = a["id"]?.stringValue
            if (id.isNullOrEmpty()) return invalid("$at.id", "an action needs a non-empty string 'id'")
            // 読み上げに要るので必須。重なりより先に見る（形の誤りは、重なっていてもその場所に報告する）。
            val l = a["label"]?.takeIf { it is JsonValue.Str || it is JsonValue.Number || it is JsonValue.Bool }
                ?: return invalid("$at.label", "an action needs a 'label' (string, number or bool)")
            // 同じ id は先のものを使う（正規化せず、UTF-16 の並びで比べる。コードポイントの並びと同じ結果）。
            if (id in seen) return invalid("$at.id", "duplicate action id '$id'")
            val label = JsonUIBinding.compile(l, "$at.label") { issues += it }
            var icon: JsonUIBinding? = null
            when (val i = a["icon"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Str ->
                    if (isIconName(i.value) || hasExpression(i.value)) {
                        icon = JsonUIBinding.compile(i, "$at.icon") { issues += it }
                    } else {
                        invalid("$at.icon", ICON_MESSAGE)
                    }
                else -> invalid("$at.icon", ICON_MESSAGE)
            }
            var badge: JsonUIBinding? = null
            when (val b = a["badge"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object -> invalid("$at.badge", JsonUIBadge.MESSAGE)
                else -> badge = JsonUIBinding.compile(b, "$at.badge") { issues += it }
            }
            seen += id
            val onTap = JsonUIActionList.parse(a["onTap"], "$at.onTap", issues)
            return Action(id, label, icon, badge, onTap, index)
        }

        private fun <T> choice(
            value: JsonValue?,
            fallback: T,
            cases: List<Pair<T, String>>,
            location: String,
            issues: MutableList<JsonUIIssue>,
        ): T {
            if (value == null || value == JsonValue.Null) return fallback
            val s = value.stringValue
            cases.firstOrNull { it.second == s }?.let { return it.first }
            issues += JsonUIIssue(
                JsonUIIssue.Code.INVALID_NAVIGATION,
                location,
                "must be one of ${cases.joinToString(", ") { it.second }}",
            )
            return fallback
        }
    }
}

/**
 * [JsonUINavigation] の式を評価した、バーに描く値。Swift の `JsonUINavigationBar` と同じ。
 *
 * 項目が増えてもバイナリの互換を保てるよう、作るのはコアだけにする（構築子と `copy` は internal）。
 */
@ConsistentCopyVisibility
public data class JsonUINavigationBar internal constructor(
    /** 画面のタイトル。`null` なら出さない。 */
    val title: String? = null,
    val bar: JsonUINavigation.Bar = JsonUINavigation.Bar.VISIBLE,
    val back: JsonUINavigation.Back = JsonUINavigation.Back.AUTO,
    val items: List<Item> = emptyList(),
    /** バーの背景の出し方（[JsonUINavigation.BarStyle.AUTOMATIC] は OS・アプリの既定）。 */
    val barStyle: JsonUINavigation.BarStyle = JsonUINavigation.BarStyle.AUTOMATIC,
    /**
     * この画面を出している間の見た目（`light`・`dark`。`system` なら固定しない）。中の既定の色・バー・状態バーの文字を
     * この見た目にする（仕様 1.4 節）。
     */
    val appearance: JsonUIAppearance = JsonUIAppearance.SYSTEM,
    /** タイトルの出し方（既定は [JsonUINavigation.TitleDisplay.INLINE]）。 */
    val titleDisplay: JsonUINavigation.TitleDisplay = JsonUINavigation.TitleDisplay.INLINE,
    /** バーの検索欄。`null` なら出さない。 */
    val search: Search? = null,
) {
    /** バーの検索欄（仕様 1.4 節の `search`）。入力は [bind] に書き、その後で [onChange] を実行する（`textField` と同じ）。 */
    @ConsistentCopyVisibility
    public data class Search internal constructor(
        /** 入力を書く Store のパス（`state.` から始まる）。 */
        val bind: JsonPath,
        /** 今の欄の文字（[bind] の値）。 */
        val text: String = "",
        /** 空のときに出す文字。 */
        val placeholder: String = "",
        /** 入力のたびに（[bind] に書いた後で）実行するアクション列。 */
        val onChange: JsonUIActionList = JsonUIActionList.EMPTY,
        /** キーボードの確定キー（検索）で実行するアクション列。 */
        val onSubmit: JsonUIActionList = JsonUIActionList.EMPTY,
        /** 打ち消し（iOS のキャンセル、Android の ←）で、欄を空にした後に実行するアクション列。 */
        val onCancel: JsonUIActionList = JsonUIActionList.EMPTY,
    ) {
        public companion object {
            /** 報告・アクションの場所の頭（`navigation.search`）。`onChange` は `navigation.search.onChange` の場所・ゲートで実行する。 */
            public const val LOCATION: String = "navigation.search"

            /**
             * `bind` の値から欄の文字を作ります。文字列はそのまま、`null` は空、数値・bool は `${'$'}{}` の埋め込みと同じ形。
             * 配列・オブジェクトは `null`（[JsonUINavigation.resolve] は報告して空にする）。
             */
            public fun text(value: JsonValue): String? = when (value) {
                JsonValue.Null -> ""
                is JsonValue.Str -> value.value
                is JsonValue.Array, is JsonValue.Object -> null
                else -> JsonUITemplate.embed(value)
            }

            /**
             * 欄に打たれた [input] を `bind` に書くか。今の文字 [current]（`bind` の今の値を [text] にしたもの）と同じ
             * （コードポイントの並びで比べる。UTF-16 の並びで比べても同じ）なら `null`（書かず、`onChange` も実行しない）。
             * それ以外は [input] をそのまま書く（正規化・前後の空白の除去はしない）。
             */
            public fun edit(input: String, current: String): String? = if (input == current) null else input
        }
    }

    /**
     * ルートの背景で状態バーの帯を塗る画面か（仕様 1.4 節）。上のバーを隠し（`bar: hidden`）、透かさない（`barStyle` が
     * `transparent`・`scrollEdge` でない）画面。中の縦のスクロールを安全領域の上の線で切るのは、バーを隠した画面すべて
     * （`barStyle` によらない。Compose のスクロールは自分の枠で切る）。
     */
    public val paintsStatusBarBand: Boolean
        get() = bar == JsonUINavigation.Bar.HIDDEN &&
            barStyle != JsonUINavigation.BarStyle.TRANSPARENT && barStyle != JsonUINavigation.BarStyle.SCROLL_EDGE

    /** バーの右側のボタン。 */
    @ConsistentCopyVisibility
    public data class Item internal constructor(
        /** 同じ画面の中で一意の名前。 */
        val id: String,
        /** ボタンの文字。アイコンで描くときは読み上げに使う。 */
        val label: String,
        /** アイコンの名前（`share`・`heart.fill`）。`null` なら文字で描く。 */
        val icon: String? = null,
        /** 押したときに実行するアクション列。 */
        val onTap: JsonUIActionList = JsonUIActionList.EMPTY,
        /** [onTap] の場所（`navigation.actions.<元の添字>.onTap`）。`JsonUIActionRunner` に渡すと、実行時の報告がパースと同じ場所になる。 */
        val onTapLocation: String = "",
        /** バッジ。`null` は出さない、空文字は印（点）だけ、それ以外はその文字（タブの [JsonUIAppTab.badge] と同じ）。 */
        val badge: String? = null,
    )
}

package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.SduiStore
import io.github.flockstead.sdui.core.component.STATE_PATH_EXPECTATION
import io.github.flockstead.sdui.core.component.parseStatePath
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.SduiAppearance
import io.github.flockstead.sdui.core.valueAt

/**
 * 画面ドキュメントの `navigation`（仕様 1.4 節）。画面のタイトルと、ナビゲーションバーの出し方・左右のボタンを書く。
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
 * ライブラリはここで、式を評価した値（[SduiNavigationBar]）を出すだけにする。Swift の `SduiNavigation` と同じ。
 */
@ConsistentCopyVisibility
public data class SduiNavigation internal constructor(
    internal val title: SduiBinding?,
    public val bar: Bar,
    public val back: Back,
    internal val actions: List<Action>,
    /** バーの背景の出し方。 */
    public val barStyle: BarStyle = BarStyle.AUTOMATIC,
    /** この画面を出している間の見た目（`system` なら固定しない。仕様 1.4 節）。 */
    public val appearance: SduiAppearance = SduiAppearance.SYSTEM,
    /** タイトルの出し方。`titleImage` のある画面はいつも `inline`。 */
    public val titleDisplay: TitleDisplay = TitleDisplay.INLINE,
    internal val search: Search? = null,
    internal val titleImage: TitleImage? = null,
    internal val leadingActions: List<Action> = emptyList(),
) {
    /** 左右のボタンすべて（右側が先）。画面のテスト・たどる検査が使う。 */
    internal val buttons: List<Action> get() = actions + leadingActions

    /** 題の代わりに出す画像（評価する前）。アプリは [resolve] の結果（[SduiNavigationBar.TitleImage]）を使う。 */
    internal data class TitleImage(val url: SduiBinding, val aspectRatio: Double)

    /** バーの検索欄（評価する前）。アプリは [resolve] の結果（[SduiNavigationBar.Search]）を使う。 */
    internal data class Search(
        /** 入力を書く Store のパス（`state.` から始まる）。 */
        val bind: JsonPath,
        val placeholder: SduiBinding?,
        val onChange: SduiActionList,
        val onSubmit: SduiActionList,
        val onCancel: SduiActionList,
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

    /** バーのボタン（評価する前）。アプリは [resolve] の結果（[SduiNavigationBar.Item]）を使う。 */
    internal data class Action(
        /** 書いてある列のキー（`actions` か `leadingActions`）。 */
        val key: String,
        val id: String,
        val label: SduiBinding,
        val icon: SduiBinding?,
        val badge: SduiBinding?,
        val onTap: SduiActionList,
        /** 元の JSON の添字（報告の場所に使う）。 */
        val index: Int,
    ) {
        /** 報告・アクションの場所の頭（`navigation.actions.0`）。 */
        val location: String get() = "navigation.$key.$index"
    }

    /**
     * 式を [scope] で評価して、バーに描く値にします。描き直すたびに呼んでよいが、評価の誤りはそのたびに報告します。
     *
     * [scope] は画面の本文と同じもの（`state`・`data`・`env` と、アプリの関数・文言の表）を渡す。
     * 報告の場所は `navigation.…`（ドキュメントのルートの `navigation`）。
     *
     * - タイトル: 文字列・数値・bool は `${}` の埋め込みと同じ形。`null` はタイトル無し。配列・オブジェクトは報告してタイトル無し。
     * - 題の画像: `url` が空でない文字列のときだけ。`null`・空文字は報告せずに画像無し（題の文字を出す）。それ以外は報告して画像無し。
     * - ボタンの文字: 同じ形。`null` は空文字。配列・オブジェクトは報告して空文字。
     * - アイコン: アイコンの名前の形の文字列だけ。それ以外は報告してアイコン無し（文字で描く）。`null` は報告せずにアイコン無し。
     * - バッジ: タブのバッジと同じ（[SduiAppDocument.resolve]）。`null`・`false`・空文字・1 未満の数・整数でない数は出さない。
     *   `true` は印だけ（[SduiNavigationBar.Item.badge] が空文字）。1 以上の整数は数字（99 を超えたら `99+`）、文字列はそのまま。
     *   配列・オブジェクトは報告して出さない。
     * - 検索欄の文字: `bind` の値。文字列はそのまま、`null`・無いは空、数値・bool は `${'$'}{}` の埋め込みと同じ形。配列・オブジェクトは
     *   報告して空。案内の文字（`placeholder`）はタイトルと同じ形（`null` は空）。
     */
    public fun resolve(scope: SduiScope, report: SduiIssueReporter? = null): SduiNavigationBar {
        var resolvedTitle: String? = null
        if (title != null) {
            when (val v = title.evaluate(scope, report)) {
                JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "navigation.title", "title must be a string, number or bool"))
                else -> resolvedTitle = SduiTemplate.embed(v)
            }
        }

        fun item(action: Action): SduiNavigationBar.Item {
            val at = action.location
            val label = when (val v = action.label.evaluate(scope, report)) {
                is JsonValue.Array, is JsonValue.Object -> {
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$at.label", "label must be a string, number or bool"))
                    ""
                }
                else -> SduiTemplate.embed(v)
            }
            var icon: String? = null
            if (action.icon != null) {
                val v = action.icon.evaluate(scope, report)
                val s = v.stringValue
                when {
                    v == JsonValue.Null -> Unit
                    s != null && isIconName(s) -> icon = s
                    else -> report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$at.icon", ICON_MESSAGE))
                }
            }
            val badge = action.badge?.let { binding ->
                SduiBadge.text(binding.evaluate(scope, report)) {
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$at.badge", SduiBadge.MESSAGE))
                }
            }
            return SduiNavigationBar.Item(action.id, label, icon, action.onTap, "$at.onTap", badge)
        }
        return SduiNavigationBar(
            title = resolvedTitle,
            bar = bar,
            back = back,
            items = actions.map(::item),
            barStyle = barStyle,
            appearance = appearance,
            titleDisplay = titleDisplay,
            search = search?.let { resolveSearch(it, scope, report) },
            titleImage = titleImage?.let { resolveTitleImage(it, scope, report) },
            leadingItems = leadingActions.map(::item),
            centersTitle = titleImage != null,
        )
    }

    private fun resolveTitleImage(image: TitleImage, scope: SduiScope, report: SduiIssueReporter?): SduiNavigationBar.TitleImage? =
        when (val v = image.url.evaluate(scope, report)) {
            JsonValue.Null -> null
            is JsonValue.Str -> if (v.value.isEmpty()) null else SduiNavigationBar.TitleImage(v.value, image.aspectRatio)
            else -> {
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "navigation.titleImage.url", TITLE_IMAGE_URL_MESSAGE))
                null
            }
        }

    private fun resolveSearch(search: Search, scope: SduiScope, report: SduiIssueReporter?): SduiNavigationBar.Search {
        val at = SduiNavigationBar.Search.LOCATION
        val text = SduiNavigationBar.Search.text(JsonValue.Object(scope.values).valueAt(search.bind) ?: JsonValue.Null) ?: run {
            report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$at.bind", "a search field shows a string, number or bool"))
            ""
        }
        var placeholder = ""
        if (search.placeholder != null) {
            when (val v = search.placeholder.evaluate(scope, report)) {
                JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$at.placeholder", "placeholder must be a string, number or bool"))
                else -> placeholder = SduiTemplate.embed(v)
            }
        }
        return SduiNavigationBar.Search(search.bind, text, placeholder, search.onChange, search.onSubmit, search.onCancel)
    }

    internal companion object {
        private const val ICON_MESSAGE = "icon must be an icon name like 'share' or 'heart.fill'"
        private const val TITLE_IMAGE_URL_MESSAGE = "titleImage needs a string 'url'"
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
        fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiNavigation? {
            if (value == null || value == JsonValue.Null) return null
            val f = (value as? JsonValue.Object)?.fields
            if (f == null) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, location, "navigation must be an object")
                return null
            }

            var title: SduiBinding? = null
            when (val t = f["title"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$location.title", "title must be a string, number or bool")
                else -> title = SduiBinding.compile(t, "$location.title") { issues += it }
            }

            val bar = choice(f["bar"], Bar.VISIBLE, Bar.entries.map { it to it.rawValue }, "$location.bar", issues)
            val back = choice(f["back"], Back.AUTO, Back.entries.map { it to it.rawValue }, "$location.back", issues)
            val barStyle = choice(f["barStyle"], BarStyle.AUTOMATIC, BarStyle.entries.map { it to it.rawValue }, "$location.barStyle", issues)
            val appearance =
                choice(f["appearance"], SduiAppearance.SYSTEM, SduiAppearance.entries.map { it to it.rawValue }, "$location.appearance", issues)
            val titleDisplay =
                choice(f["titleDisplay"], TitleDisplay.INLINE, TitleDisplay.entries.map { it to it.rawValue }, "$location.titleDisplay", issues)

            val titleImage = parseTitleImage(f["titleImage"], "$location.titleImage", issues)
            // `id` は左右を合わせて一意。重なったら右側（`actions`）のものを使う。
            val seen = mutableListOf<String>()
            val actions = parseActions(f["actions"], "actions", "$location.actions", seen, issues)
            val leadingActions = parseActions(f["leadingActions"], "leadingActions", "$location.leadingActions", seen, issues)
            val search = parseSearch(f["search"], "$location.search", issues)
            return SduiNavigation(
                title = title,
                bar = bar,
                back = back,
                actions = actions,
                barStyle = barStyle,
                appearance = appearance,
                titleDisplay = if (titleImage == null) titleDisplay else TitleDisplay.INLINE,
                search = search,
                titleImage = titleImage,
                leadingActions = leadingActions,
            )
        }

        /** `titleImage`（仕様 1.4 節）。無い・`null` なら `null`。形の誤りは報告して `null`（題の文字を出す）。 */
        private fun parseTitleImage(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): TitleImage? {
            if (value == null || value == JsonValue.Null) return null
            fun invalid(where: String, message: String): TitleImage? {
                issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, where, message)
                return null
            }
            val f = (value as? JsonValue.Object)?.fields ?: return invalid(location, "titleImage must be an object")
            val url = f["url"] as? JsonValue.Str ?: return invalid("$location.url", TITLE_IMAGE_URL_MESSAGE)
            val ratio = f["aspectRatio"]?.numberValue?.takeIf { it.isFinite() && it > 0 }
                ?: return invalid("$location.aspectRatio", "titleImage needs a positive number 'aspectRatio' (width / height)")
            return TitleImage(SduiBinding.compile(url, "$location.url") { issues += it }, ratio)
        }

        /** `actions`・`leadingActions` の列。読めないボタンは報告して読み飛ばす。[seen] は先に読んだボタンの `id`。 */
        private fun parseActions(
            value: JsonValue?,
            key: String,
            location: String,
            seen: MutableList<String>,
            issues: MutableList<SduiIssue>,
        ): List<Action> = when (value) {
            null, JsonValue.Null -> emptyList()
            is JsonValue.Array -> value.items.mapIndexedNotNull { i, item -> parseAction(item, key, i, "$location.$i", seen, issues) }
            else -> {
                issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, location, "$key must be an array")
                emptyList()
            }
        }

        /**
         * `search`（仕様 1.4 節）。無い・`null` なら `null`。オブジェクトでない・`bind` が読めないときは報告して `null`（検索欄を出さない）。
         * `placeholder` は `title` と同じ形（配列・オブジェクトは報告して無し）。
         */
        private fun parseSearch(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): Search? {
            if (value == null || value == JsonValue.Null) return null
            val f = (value as? JsonValue.Object)?.fields
            if (f == null) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, location, "search must be an object")
                return null
            }
            // `${'$'}{}` は書けない（バーの検索欄は画面に 1 つで、組み立てる要が無い。式のまま読むとパスの綴りになってしまう）。
            val bind = f["bind"]?.stringValue?.takeUnless(::hasExpression)?.let(::parseStatePath)
            if (bind == null) {
                issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$location.bind", "search needs 'bind' ($STATE_PATH_EXPECTATION, without \${})")
                return null
            }
            var placeholder: SduiBinding? = null
            when (val p = f["placeholder"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object ->
                    issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, "$location.placeholder", "placeholder must be a string, number or bool")
                else -> placeholder = SduiBinding.compile(p, "$location.placeholder") { issues += it }
            }
            return Search(
                bind = JsonPath(listOf(SduiStore.STATE_SCOPE) + bind.segments),
                placeholder = placeholder,
                onChange = SduiActionList.parse(f["onChange"], "$location.onChange", issues),
                onSubmit = SduiActionList.parse(f["onSubmit"], "$location.onSubmit", issues),
                onCancel = SduiActionList.parse(f["onCancel"], "$location.onCancel", issues),
            )
        }

        private fun parseAction(
            item: JsonValue,
            key: String,
            index: Int,
            at: String,
            seen: MutableList<String>,
            issues: MutableList<SduiIssue>,
        ): Action? {
            fun invalid(where: String, message: String): Action? {
                issues += SduiIssue(SduiIssue.Code.INVALID_NAVIGATION, where, message)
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
            val label = SduiBinding.compile(l, "$at.label") { issues += it }
            var icon: SduiBinding? = null
            when (val i = a["icon"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Str ->
                    if (isIconName(i.value) || hasExpression(i.value)) {
                        icon = SduiBinding.compile(i, "$at.icon") { issues += it }
                    } else {
                        invalid("$at.icon", ICON_MESSAGE)
                    }
                else -> invalid("$at.icon", ICON_MESSAGE)
            }
            var badge: SduiBinding? = null
            when (val b = a["badge"]) {
                null, JsonValue.Null -> Unit
                is JsonValue.Array, is JsonValue.Object -> invalid("$at.badge", SduiBadge.MESSAGE)
                else -> badge = SduiBinding.compile(b, "$at.badge") { issues += it }
            }
            seen += id
            val onTap = SduiActionList.parse(a["onTap"], "$at.onTap", issues)
            return Action(key, id, label, icon, badge, onTap, index)
        }

        private fun <T> choice(
            value: JsonValue?,
            fallback: T,
            cases: List<Pair<T, String>>,
            location: String,
            issues: MutableList<SduiIssue>,
        ): T {
            if (value == null || value == JsonValue.Null) return fallback
            val s = value.stringValue
            cases.firstOrNull { it.second == s }?.let { return it.first }
            issues += SduiIssue(
                SduiIssue.Code.INVALID_NAVIGATION,
                location,
                "must be one of ${cases.joinToString(", ") { it.second }}",
            )
            return fallback
        }
    }
}

/**
 * [SduiNavigation] の式を評価した、バーに描く値。Swift の `SduiNavigationBar` と同じ。
 *
 * 項目が増えてもバイナリの互換を保てるよう、作るのはコアだけにする（構築子と `copy` は internal）。
 */
@ConsistentCopyVisibility
public data class SduiNavigationBar internal constructor(
    /** 画面のタイトル。`null` なら出さない。 */
    val title: String? = null,
    val bar: SduiNavigation.Bar = SduiNavigation.Bar.VISIBLE,
    val back: SduiNavigation.Back = SduiNavigation.Back.AUTO,
    /** バーの右側のボタン。 */
    val items: List<Item> = emptyList(),
    /** バーの背景の出し方（[SduiNavigation.BarStyle.AUTOMATIC] は OS・アプリの既定）。 */
    val barStyle: SduiNavigation.BarStyle = SduiNavigation.BarStyle.AUTOMATIC,
    /**
     * この画面を出している間の見た目（`light`・`dark`。`system` なら固定しない）。中の既定の色・バー・状態バーの文字を
     * この見た目にする（仕様 1.4 節）。
     */
    val appearance: SduiAppearance = SduiAppearance.SYSTEM,
    /** タイトルの出し方（既定は [SduiNavigation.TitleDisplay.INLINE]）。 */
    val titleDisplay: SduiNavigation.TitleDisplay = SduiNavigation.TitleDisplay.INLINE,
    /** バーの検索欄。`null` なら出さない。 */
    val search: Search? = null,
    /** 題の代わりに出す画像。`null` なら題の文字を出す。 */
    val titleImage: TitleImage? = null,
    /** バーの左側のボタン（戻る・閉じるボタンの後ろに、並びどおりに出す）。 */
    val leadingItems: List<Item> = emptyList(),
    /**
     * 題をバーの真ん中に置くか（`titleImage` が読めた画面。画像を出せずに題の文字を出すときも動かさない。仕様 1.4 節）。
     * iOS の標準のバーは、いつも真ん中に置く。
     */
    val centersTitle: Boolean = false,
) {
    /** 題の代わりに出す画像（仕様 1.4 節の `titleImage`）。読み上げと、画像を出せないときの文字は [title]。 */
    @ConsistentCopyVisibility
    public data class TitleImage internal constructor(
        /** 画像の URL（空でない）。取得はアプリが `image` の部品と同じ仕組みで行う。 */
        val url: String,
        /** 幅 ÷ 高さ（0 より大きい）。 */
        val aspectRatio: Double,
    ) {
        public companion object {
            /** 画像の高さの上限（pt / dp）。バーの高さは変えない。幅は高さと [aspectRatio] で決め、入らなければ比を保って縮める。 */
            public const val MAX_HEIGHT: Double = 32.0
        }
    }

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
        val onChange: SduiActionList = SduiActionList.EMPTY,
        /** キーボードの確定キー（検索）で実行するアクション列。 */
        val onSubmit: SduiActionList = SduiActionList.EMPTY,
        /** 打ち消し（iOS のキャンセル、Android の ←）で、欄を空にした後に実行するアクション列。 */
        val onCancel: SduiActionList = SduiActionList.EMPTY,
    ) {
        public companion object {
            /** 報告・アクションの場所の頭（`navigation.search`）。`onChange` は `navigation.search.onChange` の場所・ゲートで実行する。 */
            public const val LOCATION: String = "navigation.search"

            /**
             * `bind` の値から欄の文字を作ります。文字列はそのまま、`null` は空、数値・bool は `${'$'}{}` の埋め込みと同じ形。
             * 配列・オブジェクトは `null`（[SduiNavigation.resolve] は報告して空にする）。
             */
            public fun text(value: JsonValue): String? = when (value) {
                JsonValue.Null -> ""
                is JsonValue.Str -> value.value
                is JsonValue.Array, is JsonValue.Object -> null
                else -> SduiTemplate.embed(value)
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
        get() = bar == SduiNavigation.Bar.HIDDEN &&
            barStyle != SduiNavigation.BarStyle.TRANSPARENT && barStyle != SduiNavigation.BarStyle.SCROLL_EDGE

    /** バーのボタン（右側の [items] と左側の [leadingItems]）。 */
    @ConsistentCopyVisibility
    public data class Item internal constructor(
        /** 同じ画面の中で一意の名前。 */
        val id: String,
        /** ボタンの文字。アイコンで描くときは読み上げに使う。 */
        val label: String,
        /** アイコンの名前（`share`・`heart.fill`）。`null` なら文字で描く。 */
        val icon: String? = null,
        /** 押したときに実行するアクション列。 */
        val onTap: SduiActionList = SduiActionList.EMPTY,
        /** [onTap] の場所（`navigation.actions.<元の添字>.onTap`。左側は `navigation.leadingActions.…`）。`SduiActionRunner` に渡すと、実行時の報告がパースと同じ場所になる。 */
        val onTapLocation: String = "",
        /** バッジ。`null` は出さない、空文字は印（点）だけ、それ以外はその文字（タブの [SduiAppTab.badge] と同じ）。 */
        val badge: String? = null,
    )
}

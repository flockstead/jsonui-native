package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUIScope
import io.github.flockstead.jsonui.core.expression.JsonUITemplate
import io.github.flockstead.jsonui.core.style.JsonUIAppearance
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIColorScheme
import io.github.flockstead.jsonui.core.style.JsonUITheme
import io.github.flockstead.jsonui.core.style.JsonUIToken

/**
 * アプリの骨格のドキュメント（仕様 18 節）。下のタブの並び・名前・アイコン・各タブの最初の画面・バッジを、画面ドキュメントとは
 * 別の JSON で決める（アプリを出し直さずにタブを変えるため）。
 *
 * ```json
 * { "version": 1, "initialTab": "home", "tabs": [
 *   { "id": "home", "label": "ホーム", "icon": "house", "route": "home" },
 *   { "id": "inbox", "label": "通知", "icon": "bell", "route": "inbox", "badge": "${'$'}{env.unread}" } ] }
 * ```
 *
 * 描くのは `jsonui-compose-navigation` の `JsonUITabHost`（SwiftUI は `JsonUITabHost`）。ここでは JSON を読み、ラベルとバッジの式を
 * 評価した値（[JsonUIAppTab]）を出すだけにする。Swift の `JsonUIAppDocument` と同じ。
 */
@ConsistentCopyVisibility
public data class JsonUIAppDocument internal constructor(
    /** 読んだ版。 */
    val version: Int,
    /** タブ（1 つ以上、[MAX_TABS] まで）。 */
    val tabs: List<Tab>,
    /** 最初に選ぶタブの添字。 */
    val initialTab: Int,
    /** アプリ全体の見た目（タブのバーと画面。仕様 18 節）。`null` ならテーマの `appearance` に従う。 */
    val appearance: JsonUIAppearance?,
    /** 下のタブのバーの色（仕様 18 節）。`null` なら OS の既定。 */
    val tabBar: JsonUIAppTabBar?,
    /** パースの途中で見つかった問題。 */
    val issues: List<JsonUIIssue>,
    /** タブを切り替えるときの動き（仕様 18 節）。書いていなければ [JsonUIAppTabTransition.STANDARD]。 */
    val tabTransition: JsonUIAppTabTransition = JsonUIAppTabTransition.STANDARD,
    /** 上のバー（画面のタイトルのバー）の色（仕様 18 節）。`null` なら OS の既定。 */
    val navigationBar: JsonUIAppNavigationBar? = null,
    /** URL から開く画面の対応表（仕様 18.2 節）。書いていなければ [JsonUIDeepLinks.EMPTY]。読んだときの報告は [issues] に入る。 */
    val links: JsonUIDeepLinks = JsonUIDeepLinks.EMPTY,
    /** アプリが使うテーマの名前（仕様 18 節）。`null` ならホストの既定のテーマ。ライブラリはテーマを取りに行かない（取って渡すのはアプリ）。 */
    val theme: String? = null,
) {
    /** 1 つのタブ（評価する前）。 */
    @ConsistentCopyVisibility
    public data class Tab internal constructor(
        /** アプリの中で一意の名前。 */
        val id: String,
        internal val label: JsonUIBinding,
        /** アイコンの名前（`house`・`bell`）。`null` なら文字だけ。 */
        val icon: String?,
        /** 選んでいるときのアイコンの名前。`null` ならレンダラが決める（`icon` + `.fill` が組み込みにあればそれ、無ければ `icon`）。 */
        val selectedIcon: String?,
        /** タブの最初の画面の `route`。 */
        val route: String,
        /** 最初の画面の `params`（無ければ `null`）。 */
        val params: JsonValue,
        internal val badge: JsonUIBinding?,
        /** 元の JSON の添字（報告の場所に使う）。 */
        internal val index: Int,
    )

    /** `route` がタブの最初の画面の `route` であるタブの添字（いくつもあれば先のもの）。無ければ `null`。 */
    public fun tabIndex(forRoot: String): Int? = tabs.indexOfFirst { it.route == forRoot }.takeIf { it >= 0 }

    /**
     * ラベルとバッジの式を [scope] で評価して、描く値にします。描き直すたびに呼んでよいが、評価の誤りはそのたびに報告します。
     *
     * [scope] にはアプリの `env`（未読の件数など）と、アプリの関数・文言の表を入れる（画面の `state` は無い）。
     * 報告の場所は `tabs.<元の添字>.label`・`tabs.<元の添字>.badge`。
     *
     * - ラベル: 文字列・数値・bool は `${'$'}{}` の埋め込みと同じ形。`null` は空文字。配列・オブジェクトは報告して空文字。
     * - バッジ: `null`・`false`・空文字・1 未満の数・整数でない数は出さない。`true` は印だけ（[JsonUIAppTab.badge] が空文字）。
     *   1 以上の整数は数字（99 を超えたら `99+`）、文字列はそのまま。配列・オブジェクトは報告して出さない。
     */
    public fun resolve(
        scope: JsonUIScope,
        report: JsonUIIssueReporter? = null,
    ): List<JsonUIAppTab> =
        tabs.map { tab ->
            val at = "tabs.${tab.index}"
            val label = labelText(tab.label.evaluate(scope, report), at, report)
            val badge = tab.badge?.let { badgeText(it.evaluate(scope, report), at, report) }
            JsonUIAppTab(tab.id, label, tab.icon, tab.selectedIcon, tab.route, tab.params, badge)
        }

    /** 評価したラベルの値を描く文字にする。配列・オブジェクトは報告して空文字。 */
    private fun labelText(
        value: JsonValue,
        at: String,
        report: JsonUIIssueReporter?,
    ): String =
        when (value) {
            is JsonValue.Array, is JsonValue.Object -> {
                report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_APP, "$at.label", "label must be a string, number or bool"))
                ""
            }

            else -> {
                JsonUITemplate.embed(value)
            }
        }

    /** 評価したバッジの値を描く文字にする（`null` は出さない、空文字は印だけ）。配列・オブジェクトは報告して出さない。 */
    private fun badgeText(
        value: JsonValue,
        at: String,
        report: JsonUIIssueReporter?,
    ): String? =
        JsonUIBadge.text(value) {
            report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_APP, "$at.badge", JsonUIBadge.MESSAGE))
        }

    public companion object {
        /** 読めるスキーマの版。 */
        public const val SUPPORTED_VERSION: Int = 1

        /** タブの数の上限（iOS の `TabView` が「その他」にまとめずに並べられる数、Material のナビゲーションバーの推奨の上限）。 */
        public const val MAX_TABS: Int = 5

        private val ROOT_KEYS = setOf("version", "tabs", "initialTab", "appearance", "theme", "tabBar", "navigationBar", "tabTransition", "links")
        private val TAB_BAR_KEYS = setOf("tint", "background")
        private val NAVIGATION_BAR_KEYS = setOf("background", "tint", "title")
        private val TAB_KEYS = setOf("id", "label", "icon", "selectedIcon", "route", "params", "badge")

        /** JSON の文字列からパースします。 */
        public fun parse(json: String): JsonUIAppDocument = parse(JsonValue.parse(json))

        /** JSON のバイト列（UTF-8）からパースします。 */
        public fun parse(bytes: ByteArray): JsonUIAppDocument = parse(JsonValue.parse(bytes))

        /** JSON として不正・ルートがオブジェクトでない・使えるタブが 1 つも無いときだけ [JsonUIAppDocumentException] を投げます。 */
        public fun parse(json: JsonValue): JsonUIAppDocument {
            val root = json.objectValue ?: throw JsonUIAppDocumentException.RootIsNotAnObject
            val issues = mutableListOf<JsonUIIssue>()
            for (key in root.keys.sorted()) if (key !in ROOT_KEYS) issues += invalidApp(key, "unknown key '$key'")
            // 報告はキーの順（version → tabs → … → tabTransition）に並ぶ。
            val version = parseVersion(root["version"], issues)
            val tabs = parseTabs(root["tabs"], issues)
            val initial = parseInitialTab(root["initialTab"], tabs, issues)
            val appearance = parseAppearance(root["appearance"], issues)
            val theme = parseTheme(root["theme"], issues)
            val tabBar = parseTabBar(root["tabBar"], issues)
            val navigationBar = parseNavigationBar(root["navigationBar"], issues)
            val tabTransition = parseTabTransition(root["tabTransition"], issues)
            val links = JsonUIDeepLinks.parseLinks(root["links"], issues)
            if (tabs.isEmpty()) throw JsonUIAppDocumentException.NoTabs(issues.toList())
            return JsonUIAppDocument(
                version, tabs, initial, appearance, tabBar, issues.toList(), tabTransition, navigationBar, JsonUIDeepLinks(links, emptyList()), theme,
            )
        }

        private fun invalidApp(
            location: String,
            message: String,
        ): JsonUIIssue = JsonUIIssue(JsonUIIssue.Code.INVALID_APP, location, message)

        /** `version`。無い・`null` なら読める版。1〜1,000,000 の整数でなければ報告して読める版。読める版より新しければ報告する。 */
        private fun parseVersion(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
        ): Int {
            if (value == null || value == JsonValue.Null) return SUPPORTED_VERSION
            val n = value.numberValue
            if (n == null || n % 1.0 != 0.0 || n < 1 || n > 1_000_000) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_VERSION, "version", "version must be a positive integer")
                return SUPPORTED_VERSION
            }
            val version = n.toInt()
            if (version > SUPPORTED_VERSION) {
                issues += JsonUIIssue(JsonUIIssue.Code.UNSUPPORTED_VERSION, "version", "version $version is newer than $SUPPORTED_VERSION")
            }
            return version
        }

        /** `tabs`。読めないタブと、[MAX_TABS] を超えた分は報告して読み飛ばす。 */
        private fun parseTabs(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
        ): List<Tab> {
            when (value) {
                is JsonValue.Array -> {
                    val tabs = mutableListOf<Tab>()
                    val seen = mutableSetOf<String>()
                    value.items.forEachIndexed { i, item ->
                        val tab = parseTab(item, i, seen, issues) ?: return@forEachIndexed
                        // 上限を超えた分は読み飛ばす（形の誤りは上限より先に、その場所に報告する）。
                        if (tabs.size >= MAX_TABS) {
                            issues += invalidApp("tabs.$i", "an app can have at most $MAX_TABS tabs")
                            return@forEachIndexed
                        }
                        tabs += tab
                        seen += tab.id
                    }
                    return tabs.toList()
                }

                null, JsonValue.Null -> {
                    issues += invalidApp("tabs", "an app needs 'tabs'")
                }

                else -> {
                    issues += invalidApp("tabs", "tabs must be an array")
                }
            }
            return emptyList()
        }

        /** `initialTab`（タブの id）の添字。無い・読めない・その id のタブが無いなら最初のタブ（読めない・無いときは報告する）。 */
        private fun parseInitialTab(
            value: JsonValue?,
            tabs: List<Tab>,
            issues: MutableList<JsonUIIssue>,
        ): Int {
            when (value) {
                null, JsonValue.Null -> {
                    return 0
                }

                is JsonValue.Str -> {
                    val i = tabs.indexOfFirst { it.id == value.value }
                    if (i >= 0) return i
                    issues += invalidApp("initialTab", "no tab has the id '${value.value}'")
                }

                else -> {
                    issues += invalidApp("initialTab", "initialTab must be a tab id")
                }
            }
            return 0
        }

        /** `theme`。無い・`null` なら `null`。空でない文字列でなければ報告して `null`。 */
        private fun parseTheme(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
        ): String? {
            if (value == null || value == JsonValue.Null) return null
            val name = value.stringValue
            if (name.isNullOrEmpty()) {
                issues += invalidApp("theme", "theme must be a non-empty theme name")
                return null
            }
            return name
        }

        /** `appearance`。無い・`null`・知らない値なら `null`（知らない値は報告する）。 */
        private fun parseAppearance(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
        ): JsonUIAppearance? {
            if (value == null || value == JsonValue.Null) return null
            val appearance = JsonUIAppearance.entries.firstOrNull { it.rawValue == value.stringValue }
            if (appearance == null) issues += invalidApp("appearance", "appearance must be one of system, light, dark")
            return appearance
        }

        /** `tabBar`。色が 1 つも読めなければ `null`（OS の既定）。 */
        private fun parseTabBar(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
        ): JsonUIAppTabBar? {
            val bar = barObject(value, "tabBar", TAB_BAR_KEYS, issues) ?: return null
            val (tint, tintToken) = barColor(bar, "tabBar", "tint", issues)
            val (background, backgroundToken) = barColor(bar, "tabBar", "background", issues)
            if (listOf(tint, tintToken, background, backgroundToken).all { it == null }) return null
            return JsonUIAppTabBar(tint, background, tintToken, backgroundToken)
        }

        /** `navigationBar`。色が読めなければ `null`（OS の既定）。 */
        private fun parseNavigationBar(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
        ): JsonUIAppNavigationBar? {
            val bar = barObject(value, "navigationBar", NAVIGATION_BAR_KEYS, issues) ?: return null
            val (background, backgroundToken) = barColor(bar, "navigationBar", "background", issues)
            val (tint, tintToken) = barColor(bar, "navigationBar", "tint", issues)
            val (title, titleToken) = barColor(bar, "navigationBar", "title", issues)
            if (listOf(background, backgroundToken, tint, tintToken, title, titleToken).all { it == null }) return null
            return JsonUIAppNavigationBar(background, backgroundToken, tint, tintToken, title, titleToken)
        }

        /** バーの設定のオブジェクト（無い・`null` なら `null`、オブジェクトでなければ報告して `null`）。知らないキーは報告する。 */
        private fun barObject(
            value: JsonValue?,
            prefix: String,
            keys: Set<String>,
            issues: MutableList<JsonUIIssue>,
        ): JsonValue.Object? =
            when (value) {
                null, JsonValue.Null -> {
                    null
                }

                is JsonValue.Object -> {
                    for (key in value.fields.keys.sorted()) if (key !in keys) issues += invalidApp("$prefix.$key", "unknown key '$key'")
                    value
                }

                else -> {
                    issues += invalidApp(prefix, "$prefix must be an object")
                    null
                }
            }

        /** バーの色: 色か、テーマの `@color/<名前>`（名前を残し、描くときにテーマで引く）。読めなければ報告して両方 `null`。 */
        private fun barColor(
            bar: JsonValue.Object,
            prefix: String,
            key: String,
            issues: MutableList<JsonUIIssue>,
        ): Pair<JsonUIColor?, String?> {
            val c = bar.fields[key] ?: return null to null
            if (c == JsonValue.Null) return null to null
            JsonUIToken.parse(c)?.takeIf { it.group == JsonUIToken.Group.COLOR }?.let { return null to it.name }
            val parsed = c.stringValue?.let(JsonUIColor::parse)
            if (parsed == null) issues += invalidApp("$prefix.$key", "$key must be a color like #RRGGBB or a @color/ token")
            return parsed to null
        }

        /** `tabTransition`。無い・`null` なら標準。 */
        private fun parseTabTransition(
            value: JsonValue?,
            issues: MutableList<JsonUIIssue>,
        ): JsonUIAppTabTransition {
            if (value == null || value == JsonValue.Null) return JsonUIAppTabTransition.STANDARD
            // 大文字小文字を区別する。知らない値は、新しい版で増える動きを古いアプリが OS の標準で出せるように、標準にする。
            val known = JsonUIAppTabTransition.entries.firstOrNull { it.rawValue == value.stringValue }
            if (known == null) issues += invalidApp("tabTransition", "tabTransition must be one of standard, none")
            return known ?: JsonUIAppTabTransition.STANDARD
        }

        private fun parseTab(
            item: JsonValue,
            index: Int,
            seen: Set<String>,
            issues: MutableList<JsonUIIssue>,
        ): Tab? {
            val at = "tabs.$index"

            fun invalid(
                location: String,
                message: String,
            ): Tab? {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_APP, location, message)
                return null
            }
            val f = item.objectValue ?: return invalid(at, "a tab must be an object")
            for (key in f.keys.sorted()) if (key !in TAB_KEYS) invalid("$at.$key", "unknown key '$key'")
            val id = f["id"]?.stringValue
            if (id.isNullOrEmpty()) return invalid("$at.id", "a tab needs a non-empty string 'id'")
            val l =
                f["label"]?.takeIf { it is JsonValue.Str || it is JsonValue.Number || it is JsonValue.Bool }
                    ?: return invalid("$at.label", "a tab needs a 'label' (string, number or bool)")
            val route = f["route"]?.stringValue
            if (route.isNullOrEmpty()) return invalid("$at.route", "a tab needs a non-empty string 'route'")
            // 同じ id は先のものを使う（正規化せず、UTF-16 の並びで比べる）。
            if (id in seen) return invalid("$at.id", "duplicate tab id '$id'")
            val icon = parseIcon(f["icon"], "$at.icon", issues)
            val selectedIcon = parseIcon(f["selectedIcon"], "$at.selectedIcon", issues)
            val badge = when (val b = f["badge"]) {
                null, JsonValue.Null -> null
                is JsonValue.Str, is JsonValue.Number, is JsonValue.Bool -> JsonUIBinding.compile(b, "$at.badge") { issues += it }
                else -> {
                    invalid("$at.badge", JsonUIBadge.MESSAGE)
                    null
                }
            }
            val label = JsonUIBinding.compile(l, "$at.label") { issues += it }
            return Tab(id, label, icon, selectedIcon, route, f["params"] ?: JsonValue.Null, badge, index)
        }

        private fun parseIcon(
            value: JsonValue?,
            location: String,
            issues: MutableList<JsonUIIssue>,
        ): String? {
            if (value == null || value == JsonValue.Null) return null
            val s = value.stringValue
            if (s != null && JsonUINavigation.isIconName(s)) return s
            issues += JsonUIIssue(JsonUIIssue.Code.INVALID_APP, location, "icon must be an icon name like 'house' or 'bell.fill'")
            return null
        }
    }
}

/**
 * [JsonUIAppDocument] のタブの式を評価した、描く値。Swift の `JsonUIAppTab` と同じ。
 *
 * 項目が増えてもバイナリの互換を保てるよう、作るのはコアだけにする（構築子と `copy` は internal）。
 */
@ConsistentCopyVisibility
public data class JsonUIAppTab internal constructor(
    /** アプリの中で一意の名前。 */
    val id: String,
    /** タブの名前。アイコンで描くときも読み上げに使う。 */
    val label: String,
    /** アイコンの名前。`null` なら文字だけ。 */
    val icon: String?,
    /** 選んでいるときのアイコンの名前（書いていなければ `null`）。 */
    val selectedIcon: String?,
    /** タブの最初の画面の `route`。 */
    val route: String,
    /** 最初の画面の `params`。 */
    val params: JsonValue,
    /** バッジ。`null` は出さない、空文字は印（点）だけ、それ以外はその文字。 */
    val badge: String?,
) {
    /**
     * 描くアイコンの名前（仕様 18 節）。選んでいるときは [selectedIcon]、無ければ [icon] + `.fill`（[exists] がその絵を
     * 持つと言えば）、無ければ [icon]。選んでいないときは [icon]。`null` なら文字だけ。
     * [exists] は、アプリが登録した絵か組み込みにその名前があるか。
     */
    public fun iconName(
        selected: Boolean,
        exists: (String) -> Boolean,
    ): String? {
        if (!selected) return icon
        if (selectedIcon != null) return selectedIcon
        val base = icon ?: return null
        val filled = "$base.fill"
        return if (exists(filled)) filled else base
    }
}

/**
 * タブを切り替えるときの動き（仕様 18 節）。Swift の `JsonUIAppTabTransition` と同じ。
 */
public enum class JsonUIAppTabTransition(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    /**
     * その OS の標準（既定）。Android は Material の「フェードスルー」（前の画面が薄れて消えてから、次の画面が少し小さい所から
     * 浮かび上がる）。iOS は `TabView` の標準どおり、すぐ切り替える。
     */
    STANDARD("standard"),

    /** 動かさず、すぐ切り替える。 */
    NONE("none"),
}

/** [JsonUIAppDocument.parse] の失敗。 */
public sealed class JsonUIAppDocumentException(
    message: String,
) : Exception(message) {
    /** ルートが JSON のオブジェクトでない。 */
    public data object RootIsNotAnObject : JsonUIAppDocumentException("rootIsNotAnObject") {
        private fun readResolve(): Any = RootIsNotAnObject
    }

    /** 使えるタブが 1 つも無い。[issues] はそれまでに見つかった問題（どのタブがなぜ読めなかったか）。 */
    public class NoTabs(
        public val issues: List<JsonUIIssue>,
    ) : JsonUIAppDocumentException("noTabs")
}

/**
 * 下のタブのバーの色（仕様 18 節）。どちらも `null` なら OS の既定（iOS の `TabView`、Android の Material 3 の `NavigationBar`）。
 * 色はテーマの `@color/<名前>` でも書ける。そのときは名前を [tintToken]・[backgroundToken] に残し、描くときに [resolved] でテーマから引く。
 * Swift の `JsonUIAppTabBar` と同じ。
 */
public data class JsonUIAppTabBar(
    /** 選んでいるタブのアイコンと文字の色。 */
    val tint: JsonUIColor?,
    /** バーの背景の色。 */
    val background: JsonUIColor?,
    /** `tint` を `@color/<名前>` で書いたときの名前（そのとき [tint] は `null`）。 */
    val tintToken: String? = null,
    /** `background` を `@color/<名前>` で書いたときの名前（そのとき [background] は `null`）。 */
    val backgroundToken: String? = null,
) {
    /**
     * テーマの色を引いた、描く色（トークンは無くなる）。[theme] の [scheme] の見た目の色（ダークなら `darkColors` が勝つ。仕様 15.3 節）で引く。
     * テーマが無い・その名前の色が無ければ、その色は `null`（OS の既定）にして、`invalidApp@tabBar.<キー>` を [report] に流す。
     */
    public fun resolved(theme: JsonUITheme?, scheme: JsonUIColorScheme, report: JsonUIIssueReporter? = null): JsonUIAppTabBar {
        if (tintToken == null && backgroundToken == null) return this
        val colors = theme?.resolved(scheme)?.colors.orEmpty()
        fun look(token: String?, literal: JsonUIColor?, key: String): JsonUIColor? {
            if (token == null) return literal
            return colors[token]
                ?: null.also { report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_APP, "tabBar.$key", "@color/$token is not in the theme")) }
        }
        return JsonUIAppTabBar(look(tintToken, tint, "tint"), look(backgroundToken, background, "background"))
    }
}

/**
 * 上のバー（画面のタイトルのバー。iOS の `NavigationStack` のバー、Android の Material 3 の `TopAppBar`）の色（仕様 18 節）。
 * `null` なら OS の既定。色はテーマの `@color/<名前>` でも書ける。そのときは名前を [backgroundToken]・[tintToken]・[titleToken] に残し、
 * 描くときに [resolved] でテーマから引く。[tint] はバーのボタン（戻る・閉じる・`actions`）の色、[title] は題の文字の色で、書かなければ
 * 見た目の向き（ライト・ダーク）に合った OS の色。iOS は `tint` をバーにだけ掛け、画面の中のボタンには伝えない。
 * Swift の `JsonUIAppNavigationBar` と同じ。
 */
public data class JsonUIAppNavigationBar(
    /** バーの背景の色。 */
    val background: JsonUIColor?,
    /** `background` を `@color/<名前>` で書いたときの名前（そのとき [background] は `null`）。 */
    val backgroundToken: String? = null,
    /** バーのボタン（戻る・閉じる・`actions`）の色。 */
    val tint: JsonUIColor? = null,
    /** `tint` を `@color/<名前>` で書いたときの名前（そのとき [tint] は `null`）。 */
    val tintToken: String? = null,
    /** 題の文字の色。 */
    val title: JsonUIColor? = null,
    /** `title` を `@color/<名前>` で書いたときの名前（そのとき [title] は `null`）。 */
    val titleToken: String? = null,
) {
    /**
     * テーマの色を引いた、描く色（トークンは無くなる）。引き方は [JsonUIAppTabBar.resolved] と同じ。
     * その名前の色が無ければその色は `null`（OS の既定）にして、`invalidApp@navigationBar.<キー>` を [report] に流す。
     */
    public fun resolved(theme: JsonUITheme?, scheme: JsonUIColorScheme, report: JsonUIIssueReporter? = null): JsonUIAppNavigationBar {
        if (backgroundToken == null && tintToken == null && titleToken == null) return this
        val colors = theme?.resolved(scheme)?.colors.orEmpty()
        fun look(token: String?, literal: JsonUIColor?, key: String): JsonUIColor? {
            if (token == null) return literal
            return colors[token]
                ?: null.also { report?.invoke(JsonUIIssue(JsonUIIssue.Code.INVALID_APP, "navigationBar.$key", "@color/$token is not in the theme")) }
        }
        return JsonUIAppNavigationBar(
            background = look(backgroundToken, background, "background"),
            tint = look(tintToken, tint, "tint"),
            title = look(titleToken, title, "title"),
        )
    }
}

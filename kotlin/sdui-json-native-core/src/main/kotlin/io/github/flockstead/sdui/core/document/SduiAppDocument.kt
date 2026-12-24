package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiScope
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.SduiAppearance
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiColorScheme
import io.github.flockstead.sdui.core.style.SduiTheme
import io.github.flockstead.sdui.core.style.SduiToken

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
 * 描くのは `sdui-json-native-compose-navigation` の `SduiTabHost`（SwiftUI は `SduiTabHost`）。ここでは JSON を読み、ラベルとバッジの式を
 * 評価した値（[SduiAppTab]）を出すだけにする。Swift の `SduiAppDocument` と同じ。
 */
@ConsistentCopyVisibility
public data class SduiAppDocument internal constructor(
    /** 読んだ版。 */
    val version: Int,
    /** タブ（1 つ以上、[MAX_TABS] まで）。 */
    val tabs: List<Tab>,
    /** 最初に選ぶタブの添字。 */
    val initialTab: Int,
    /** アプリ全体の見た目（タブのバーと画面。仕様 18 節）。`null` ならテーマの `appearance` に従う。 */
    val appearance: SduiAppearance?,
    /** 下のタブのバーの色（仕様 18 節）。`null` なら OS の既定。 */
    val tabBar: SduiAppTabBar?,
    /** パースの途中で見つかった問題。 */
    val issues: List<SduiIssue>,
    /** タブを切り替えるときの動き（仕様 18 節）。書いていなければ [SduiAppTabTransition.STANDARD]。 */
    val tabTransition: SduiAppTabTransition = SduiAppTabTransition.STANDARD,
    /** 上のバー（画面のタイトルのバー）の色（仕様 18 節）。`null` なら OS の既定。 */
    val navigationBar: SduiAppNavigationBar? = null,
    /** URL から開く画面の対応表（仕様 18.2 節）。書いていなければ [SduiDeepLinks.EMPTY]。読んだときの報告は [issues] に入る。 */
    val links: SduiDeepLinks = SduiDeepLinks.EMPTY,
    /** アプリが使うテーマの名前（仕様 18 節）。`null` ならホストの既定のテーマ。ライブラリはテーマを取りに行かない（取って渡すのはアプリ）。 */
    val theme: String? = null,
) {
    /** 1 つのタブ（評価する前）。 */
    @ConsistentCopyVisibility
    public data class Tab internal constructor(
        /** アプリの中で一意の名前。 */
        val id: String,
        internal val label: SduiBinding,
        /** アイコンの名前（`house`・`bell`）。`null` なら文字だけ。 */
        val icon: String?,
        /** 選んでいるときのアイコンの名前。`null` ならレンダラが決める（`icon` + `.fill` が組み込みにあればそれ、無ければ `icon`）。 */
        val selectedIcon: String?,
        /** タブの最初の画面の `route`。 */
        val route: String,
        /** 最初の画面の `params`（無ければ `null`）。 */
        val params: JsonValue,
        internal val badge: SduiBinding?,
        /** 元の JSON の添字（報告の場所に使う）。 */
        internal val index: Int,
        /** アイコンの画像（`iconImage`）。`null` なら名前の絵だけ。 */
        val iconImage: SduiAppIconImage?,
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
     * - バッジ: `null`・`false`・空文字・1 未満の数・整数でない数は出さない。`true` は印だけ（[SduiAppTab.badge] が空文字）。
     *   1 以上の整数は数字（99 を超えたら `99+`）、文字列はそのまま。配列・オブジェクトは報告して出さない。
     */
    public fun resolve(
        scope: SduiScope,
        report: SduiIssueReporter? = null,
    ): List<SduiAppTab> =
        tabs.map { tab ->
            val at = "tabs.${tab.index}"
            val label = labelText(tab.label.evaluate(scope, report), at, report)
            val badge = tab.badge?.let { badgeText(it.evaluate(scope, report), at, report) }
            SduiAppTab(tab.id, label, tab.icon, tab.selectedIcon, tab.route, tab.params, badge, at, tab.iconImage)
        }

    /** 評価したラベルの値を描く文字にする。配列・オブジェクトは報告して空文字。 */
    private fun labelText(
        value: JsonValue,
        at: String,
        report: SduiIssueReporter?,
    ): String =
        when (value) {
            is JsonValue.Array, is JsonValue.Object -> {
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "$at.label", "label must be a string, number or bool"))
                ""
            }

            else -> {
                SduiTemplate.embed(value)
            }
        }

    /** 評価したバッジの値を描く文字にする（`null` は出さない、空文字は印だけ）。配列・オブジェクトは報告して出さない。 */
    private fun badgeText(
        value: JsonValue,
        at: String,
        report: SduiIssueReporter?,
    ): String? =
        SduiBadge.text(value) {
            report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "$at.badge", SduiBadge.MESSAGE))
        }

    public companion object {
        /** 読めるスキーマの版。 */
        public const val SUPPORTED_VERSION: Int = 1

        /** タブの数の上限（iOS の `TabView` が「その他」にまとめずに並べられる数、Material のナビゲーションバーの推奨の上限）。 */
        public const val MAX_TABS: Int = 5

        private val ROOT_KEYS = setOf("version", "tabs", "initialTab", "appearance", "theme", "tabBar", "navigationBar", "tabTransition", "links")
        private val TAB_BAR_KEYS = setOf("tint", "background")
        private val NAVIGATION_BAR_KEYS = setOf("background", "tint", "title")
        private val TAB_KEYS = setOf("id", "label", "icon", "selectedIcon", "iconImage", "route", "params", "badge")

        /** JSON の文字列からパースします。 */
        public fun parse(json: String): SduiAppDocument = parse(JsonValue.parse(json))

        /** JSON のバイト列（UTF-8）からパースします。 */
        public fun parse(bytes: ByteArray): SduiAppDocument = parse(JsonValue.parse(bytes))

        /** JSON として不正・ルートがオブジェクトでない・使えるタブが 1 つも無いときだけ [SduiAppDocumentException] を投げます。 */
        public fun parse(json: JsonValue): SduiAppDocument {
            val root = json.objectValue ?: throw SduiAppDocumentException.RootIsNotAnObject
            val issues = mutableListOf<SduiIssue>()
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
            val links = SduiDeepLinks.parseLinks(root["links"], issues)
            if (tabs.isEmpty()) throw SduiAppDocumentException.NoTabs(issues.toList())
            return SduiAppDocument(
                version, tabs, initial, appearance, tabBar, issues.toList(), tabTransition, navigationBar, SduiDeepLinks(links, emptyList()), theme,
            )
        }

        private fun invalidApp(
            location: String,
            message: String,
        ): SduiIssue = SduiIssue(SduiIssue.Code.INVALID_APP, location, message)

        /** `version`。無い・`null` なら読める版。1〜1,000,000 の整数でなければ報告して読める版。読める版より新しければ報告する。 */
        private fun parseVersion(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): Int {
            if (value == null || value == JsonValue.Null) return SUPPORTED_VERSION
            val n = value.numberValue
            if (n == null || n % 1.0 != 0.0 || n < 1 || n > 1_000_000) {
                issues += SduiIssue(SduiIssue.Code.INVALID_VERSION, "version", "version must be a positive integer")
                return SUPPORTED_VERSION
            }
            val version = n.toInt()
            if (version > SUPPORTED_VERSION) {
                issues += SduiIssue(SduiIssue.Code.UNSUPPORTED_VERSION, "version", "version $version is newer than $SUPPORTED_VERSION")
            }
            return version
        }

        /** `tabs`。読めないタブと、[MAX_TABS] を超えた分は報告して読み飛ばす。 */
        private fun parseTabs(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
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
            issues: MutableList<SduiIssue>,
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
            issues: MutableList<SduiIssue>,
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
            issues: MutableList<SduiIssue>,
        ): SduiAppearance? {
            if (value == null || value == JsonValue.Null) return null
            val appearance = SduiAppearance.entries.firstOrNull { it.rawValue == value.stringValue }
            if (appearance == null) issues += invalidApp("appearance", "appearance must be one of system, light, dark")
            return appearance
        }

        /** `tabBar`。色が 1 つも読めなければ `null`（OS の既定）。 */
        private fun parseTabBar(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): SduiAppTabBar? {
            val bar = barObject(value, "tabBar", TAB_BAR_KEYS, issues) ?: return null
            val (tint, tintToken) = barColor(bar, "tabBar", "tint", issues)
            val (background, backgroundToken) = barColor(bar, "tabBar", "background", issues)
            if (listOf(tint, tintToken, background, backgroundToken).all { it == null }) return null
            return SduiAppTabBar(tint, background, tintToken, backgroundToken)
        }

        /** `navigationBar`。色が読めなければ `null`（OS の既定）。 */
        private fun parseNavigationBar(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): SduiAppNavigationBar? {
            val bar = barObject(value, "navigationBar", NAVIGATION_BAR_KEYS, issues) ?: return null
            val (background, backgroundToken) = barColor(bar, "navigationBar", "background", issues)
            val (tint, tintToken) = barColor(bar, "navigationBar", "tint", issues)
            val (title, titleToken) = barColor(bar, "navigationBar", "title", issues)
            if (listOf(background, backgroundToken, tint, tintToken, title, titleToken).all { it == null }) return null
            return SduiAppNavigationBar(background, backgroundToken, tint, tintToken, title, titleToken)
        }

        /** バーの設定のオブジェクト（無い・`null` なら `null`、オブジェクトでなければ報告して `null`）。知らないキーは報告する。 */
        private fun barObject(
            value: JsonValue?,
            prefix: String,
            keys: Set<String>,
            issues: MutableList<SduiIssue>,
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
            issues: MutableList<SduiIssue>,
        ): Pair<SduiColor?, String?> {
            val c = bar.fields[key] ?: return null to null
            if (c == JsonValue.Null) return null to null
            SduiToken.parse(c)?.takeIf { it.group == SduiToken.Group.COLOR }?.let { return null to it.name }
            val parsed = c.stringValue?.let(SduiColor::parse)
            if (parsed == null) issues += invalidApp("$prefix.$key", "$key must be a color like #RRGGBB or a @color/ token")
            return parsed to null
        }

        /** `tabTransition`。無い・`null` なら標準。 */
        private fun parseTabTransition(
            value: JsonValue?,
            issues: MutableList<SduiIssue>,
        ): SduiAppTabTransition {
            if (value == null || value == JsonValue.Null) return SduiAppTabTransition.STANDARD
            // 大文字小文字を区別する。知らない値は、新しい版で増える動きを古いアプリが OS の標準で出せるように、標準にする。
            val known = SduiAppTabTransition.entries.firstOrNull { it.rawValue == value.stringValue }
            if (known == null) issues += invalidApp("tabTransition", "tabTransition must be one of standard, none")
            return known ?: SduiAppTabTransition.STANDARD
        }

        private fun parseTab(
            item: JsonValue,
            index: Int,
            seen: Set<String>,
            issues: MutableList<SduiIssue>,
        ): Tab? {
            val at = "tabs.$index"

            fun invalid(
                location: String,
                message: String,
            ): Tab? {
                issues += SduiIssue(SduiIssue.Code.INVALID_APP, location, message)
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
            val iconImage = parseIconImage(f["iconImage"], "$at.iconImage", issues)
            val badge = when (val b = f["badge"]) {
                null, JsonValue.Null -> null
                is JsonValue.Str, is JsonValue.Number, is JsonValue.Bool -> SduiBinding.compile(b, "$at.badge") { issues += it }
                else -> {
                    invalid("$at.badge", SduiBadge.MESSAGE)
                    null
                }
            }
            val label = SduiBinding.compile(l, "$at.label") { issues += it }
            return Tab(id, label, icon, selectedIcon, route, f["params"] ?: JsonValue.Null, badge, index, iconImage)
        }

        private val ICON_IMAGE_KEYS = setOf("url", "selectedUrl")

        /** `iconImage`。無い・`null` なら `null`。形が違う・`url` が読めないときは報告して `null`（名前の絵で描く）。 */
        private fun parseIconImage(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): SduiAppIconImage? {
            fun invalid(
                at: String,
                message: String,
            ) {
                issues += SduiIssue(SduiIssue.Code.INVALID_APP, at, message)
            }
            if (value == null || value == JsonValue.Null) return null
            val f = (value as? JsonValue.Object)?.fields
            if (f == null) {
                invalid(location, "iconImage must be an object with 'url'")
                return null
            }
            for (key in f.keys.sorted()) if (key !in ICON_IMAGE_KEYS) invalid("$location.$key", "unknown key '$key'")
            val url = f["url"]?.stringValue
            if (url.isNullOrEmpty()) {
                invalid("$location.url", "iconImage needs a non-empty string 'url'")
                return null
            }
            val selected = f["selectedUrl"]
            if (selected == null || selected == JsonValue.Null) return SduiAppIconImage(url)
            val selectedUrl = selected.stringValue?.takeIf { it.isNotEmpty() }
            if (selectedUrl == null) invalid("$location.selectedUrl", "selectedUrl must be a non-empty string")
            return SduiAppIconImage(url, selectedUrl)
        }

        private fun parseIcon(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): String? {
            if (value == null || value == JsonValue.Null) return null
            val s = value.stringValue
            if (s != null && SduiNavigation.isIconName(s)) return s
            issues += SduiIssue(SduiIssue.Code.INVALID_APP, location, "icon must be an icon name like 'house' or 'bell.fill'")
            return null
        }
    }
}

/**
 * [SduiAppDocument] のタブの式を評価した、描く値。Swift の `SduiAppTab` と同じ。
 *
 * 項目が増えてもバイナリの互換を保てるよう、作るのはコアだけにする（構築子と `copy` は internal）。
 */
@ConsistentCopyVisibility
public data class SduiAppTab internal constructor(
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
    /** 骨格の中の場所（`tabs.<元の添字>`）。画像を取れなかったときの報告に使う。 */
    val location: String,
    /** アイコンの画像（書いていなければ `null`）。 */
    val iconImage: SduiAppIconImage?,
) {
    /**
     * 描く画像の URL（仕様 18 節）。選んでいるときは `selectedUrl`、無い・まだ読めていないなら `url`。選んでいないときは `url`。
     * 読めている画像が無ければ `null`（[iconName] の絵で描く）。[loaded] は、その URL の画像を読めているか。
     */
    public fun iconImageUrl(
        selected: Boolean,
        loaded: (String) -> Boolean,
    ): String? {
        val image = iconImage ?: return null
        val selectedUrl = image.selectedUrl
        if (selected && selectedUrl != null && loaded(selectedUrl)) return selectedUrl
        return image.url.takeIf(loaded)
    }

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
 * 下のタブのアイコンの画像（仕様 18 節の `iconImage`）。絵の形だけを使い、名前のアイコンと同じ色で塗る。
 * Swift の `SduiAppIconImage` と同じ。
 */
public class SduiAppIconImage(
    /** 画像の URL。 */
    public val url: String,
    /** 選んでいるときの画像の URL。`null` なら [url]。 */
    public val selectedUrl: String? = null,
) {
    /** 取る画像の URL（同じものは 1 つにまとめる）。 */
    public val urls: List<String> get() = listOfNotNull(url, selectedUrl).distinct()

    override fun equals(other: Any?): Boolean = other is SduiAppIconImage && url == other.url && selectedUrl == other.selectedUrl

    override fun hashCode(): Int = 31 * url.hashCode() + selectedUrl.hashCode()

    override fun toString(): String = "SduiAppIconImage(url=$url, selectedUrl=$selectedUrl)"
}

/**
 * タブを切り替えるときの動き（仕様 18 節）。Swift の `SduiAppTabTransition` と同じ。
 */
public enum class SduiAppTabTransition(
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

/** [SduiAppDocument.parse] の失敗。 */
public sealed class SduiAppDocumentException(
    message: String,
) : Exception(message) {
    /** ルートが JSON のオブジェクトでない。 */
    public data object RootIsNotAnObject : SduiAppDocumentException("rootIsNotAnObject") {
        private fun readResolve(): Any = RootIsNotAnObject
    }

    /** 使えるタブが 1 つも無い。[issues] はそれまでに見つかった問題（どのタブがなぜ読めなかったか）。 */
    public class NoTabs(
        public val issues: List<SduiIssue>,
    ) : SduiAppDocumentException("noTabs")
}

/**
 * 下のタブのバーの色（仕様 18 節）。どちらも `null` なら OS の既定（iOS の `TabView`、Android の Material 3 の `NavigationBar`）。
 * 色はテーマの `@color/<名前>` でも書ける。そのときは名前を [tintToken]・[backgroundToken] に残し、描くときに [resolved] でテーマから引く。
 * Swift の `SduiAppTabBar` と同じ。
 */
public data class SduiAppTabBar(
    /** 選んでいるタブのアイコンと文字の色。 */
    val tint: SduiColor?,
    /** バーの背景の色。 */
    val background: SduiColor?,
    /** `tint` を `@color/<名前>` で書いたときの名前（そのとき [tint] は `null`）。 */
    val tintToken: String? = null,
    /** `background` を `@color/<名前>` で書いたときの名前（そのとき [background] は `null`）。 */
    val backgroundToken: String? = null,
) {
    /**
     * テーマの色を引いた、描く色（トークンは無くなる）。[theme] の [scheme] の見た目の色（ダークなら `darkColors` が勝つ。仕様 15.3 節）で引く。
     * テーマが無い・その名前の色が無ければ、その色は `null`（OS の既定）にして、`invalidApp@tabBar.<キー>` を [report] に流す。
     */
    public fun resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = null): SduiAppTabBar {
        if (tintToken == null && backgroundToken == null) return this
        val colors = theme?.resolved(scheme)?.colors.orEmpty()
        fun look(token: String?, literal: SduiColor?, key: String): SduiColor? {
            if (token == null) return literal
            return colors[token]
                ?: null.also { report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "tabBar.$key", "@color/$token is not in the theme")) }
        }
        return SduiAppTabBar(look(tintToken, tint, "tint"), look(backgroundToken, background, "background"))
    }
}

/**
 * 上のバー（画面のタイトルのバー。iOS の `NavigationStack` のバー、Android の Material 3 の `TopAppBar`）の色（仕様 18 節）。
 * `null` なら OS の既定。色はテーマの `@color/<名前>` でも書ける。そのときは名前を [backgroundToken]・[tintToken]・[titleToken] に残し、
 * 描くときに [resolved] でテーマから引く。[tint] はバーのボタン（戻る・閉じる・`actions`）の色、[title] は題の文字の色で、書かなければ
 * 見た目の向き（ライト・ダーク）に合った OS の色。iOS は `tint` をバーにだけ掛け、画面の中のボタンには伝えない。
 * Swift の `SduiAppNavigationBar` と同じ。
 */
public data class SduiAppNavigationBar(
    /** バーの背景の色。 */
    val background: SduiColor?,
    /** `background` を `@color/<名前>` で書いたときの名前（そのとき [background] は `null`）。 */
    val backgroundToken: String? = null,
    /** バーのボタン（戻る・閉じる・`actions`）の色。 */
    val tint: SduiColor? = null,
    /** `tint` を `@color/<名前>` で書いたときの名前（そのとき [tint] は `null`）。 */
    val tintToken: String? = null,
    /** 題の文字の色。 */
    val title: SduiColor? = null,
    /** `title` を `@color/<名前>` で書いたときの名前（そのとき [title] は `null`）。 */
    val titleToken: String? = null,
) {
    /**
     * テーマの色を引いた、描く色（トークンは無くなる）。引き方は [SduiAppTabBar.resolved] と同じ。
     * その名前の色が無ければその色は `null`（OS の既定）にして、`invalidApp@navigationBar.<キー>` を [report] に流す。
     */
    public fun resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = null): SduiAppNavigationBar {
        if (backgroundToken == null && tintToken == null && titleToken == null) return this
        val colors = theme?.resolved(scheme)?.colors.orEmpty()
        fun look(token: String?, literal: SduiColor?, key: String): SduiColor? {
            if (token == null) return literal
            return colors[token]
                ?: null.also { report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, "navigationBar.$key", "@color/$token is not in the theme")) }
        }
        return SduiAppNavigationBar(
            background = look(backgroundToken, background, "background"),
            tint = look(tintToken, tint, "tint"),
            title = look(titleToken, title, "title"),
        )
    }
}

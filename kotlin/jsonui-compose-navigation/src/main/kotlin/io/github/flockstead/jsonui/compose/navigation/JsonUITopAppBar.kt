package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LargeTopAppBar
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarColors
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.compose.JsonUINavigationBarState
import io.github.flockstead.jsonui.compose.jsonUIIconLookup
import io.github.flockstead.jsonui.core.document.JsonUINavigation
import io.github.flockstead.jsonui.core.document.JsonUINavigationBar

/** トップバーの左端に出すボタン（仕様 1.4 節の `back: auto` で、どれを出すかは画面の履歴を持つ側が決める）。値が増えることがある（`when` には `else` を書く）。 */
public enum class JsonUINavigationIcon {
    /** 出さない（履歴の最初の画面）。 */
    NONE,

    /** ←（積んだ画面の 2 枚目以降）。 */
    BACK,

    /** ×（モーダルの最初の画面）。 */
    CLOSE,
}

/**
 * 画面ドキュメントの `navigation`（仕様 1.4 節）を、Material 3 の TopAppBar で描く。
 *
 * ```kotlin
 * val navigationBar = rememberJsonUINavigationBarState()
 * Column {
 *     JsonUITopAppBar(navigationBar, navigationIcon = JsonUINavigationIcon.BACK, onNavigationIcon = { backStack.removeLastOrNull() })
 *     CompositionLocalProvider(LocalJsonUINavigationBarState provides navigationBar) { JsonUIView(document) }
 * }
 * ```
 *
 * - `barStyle`（仕様 1.4 節）: `transparent` は背景を透かし、`scrollEdge` は中身が下に潜るまで透かす（[JsonUINavigationBarState.isScrolled]。
 *   潜ったかは、画面の中身に `nestedScrollConnection` を付けたときだけ分かる。ライブラリのホストは付ける）。中身をバーの下に重ねて描くのは
 *   ホストの受け持ち。`standard`・`automatic` は今までどおり背景を付ける。
 * - `titleDisplay`（仕様 1.4 節）: `large` は Material 3 の `LargeTopAppBar` で大きなタイトルを出し、ライブラリのホストの中では
 *   中身を上へスクロールすると標準の高さに縮む（`exitUntilCollapsedScrollBehavior`。ホストの外では縮めない）。
 *   `inline`（既定）は今までどおり標準の高さの TopAppBar。
 * - `search`（仕様 1.4 節）: タイトルの行の下に Material 3 の検索欄をいつも出す（[JsonUITopAppBarSearch]）。
 * - `bar: hidden` の画面では何も描かない（バーが受け持っていた状態バーの分の余白は、アプリが受け持つ）。
 * - タイトルは `title`。画面ドキュメントに `navigation` が無いとき（[JsonUINavigationBarState.bar] が `null`）だけ [fallbackTitle] を出す。
 * - 左端は [navigationIcon]。`back: hidden` の画面では出さない（OS の戻る操作は止めない）。押すと [onNavigationIcon]（アクションは実行しない）。
 * - 右側は `actions` を並びどおりにボタンで描き、押すとその画面の `onTap` を実行する。`icon` を引ければアイコン（アプリの絵か
 *   同梱の Material Symbols。`icon` の部品と同じ引き方）で描き、`label` を読み上げの名前にする。`icon` が無い・引けないなら文字で描く。
 *
 * @param containerColor バーの背景。指定が無ければ、[JsonUITabHost] の中では骨格の `navigationBar` の背景（仕様 18 節）、
 *   それも無ければテーマの背景（画面の背景に合わせると、本文から浮かない）。文字の色は背景に合わせて変えない（[contentColor]）。
 * @param contentColor タイトル・ボタンの色。指定が無ければ、[JsonUITabHost] の中では骨格の `navigationBar` の `title`（タイトル）・
 *   `tint`（戻る・閉じる・`actions` のボタン。仕様 18 節）、それも無ければテーマの背景の上の色。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
public fun JsonUITopAppBar(
    state: JsonUINavigationBarState,
    modifier: Modifier = Modifier,
    navigationIcon: JsonUINavigationIcon = JsonUINavigationIcon.NONE,
    onNavigationIcon: () -> Unit = {},
    fallbackTitle: String? = null,
    containerColor: Color = Color.Unspecified,
    contentColor: Color = Color.Unspecified,
) {
    val bar = state.bar
    if (bar?.bar == JsonUINavigation.Bar.HIDDEN) return
    val container = topAppBarContainer(containerColor, LocalJsonUIAppBarBackground.current, MaterialTheme.colorScheme.background)
    val appContent = LocalJsonUIAppBarContent.current
    val content = topAppBarContent(contentColor, appContent.tint, MaterialTheme.colorScheme.onBackground)
    val titleColor = topAppBarContent(contentColor, appContent.title, MaterialTheme.colorScheme.onBackground)
    val clear = when (bar?.barStyle) {
        JsonUINavigation.BarStyle.TRANSPARENT -> true
        JsonUINavigation.BarStyle.SCROLL_EDGE -> !state.isScrolled
        else -> false
    }
    // 透かす・背景を付けるの切り替えは、Material の TopAppBar がスクロールで色を変えるときと同じく色を動かす。
    // 動かすのは濃さだけ（見た目の向き・タブの色が変わったときの色はすぐ変える。今までどおり）。
    val opacity by animateFloatAsState(if (clear) 0f else 1f, label = "barBackground")
    val background = container.copy(alpha = container.alpha * opacity)
    val title = if (bar == null) fallbackTitle else bar.title
    val icon = if (bar?.back == JsonUINavigation.Back.HIDDEN) JsonUINavigationIcon.NONE else navigationIcon
    val titleSlot: @Composable () -> Unit = { if (title != null) Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    val navigationSlot: @Composable () -> Unit = {
        when (icon) {
            JsonUINavigationIcon.NONE -> Unit
            JsonUINavigationIcon.BACK -> IconButton(onClick = onNavigationIcon) {
                Icon(painterResource(R.drawable.jsonui_ic_arrow_back), contentDescription = stringResource(R.string.jsonui_navigation_back))
            }
            JsonUINavigationIcon.CLOSE -> IconButton(onClick = onNavigationIcon) {
                Icon(painterResource(R.drawable.jsonui_ic_close), contentDescription = stringResource(R.string.jsonui_navigation_close))
            }
        }
    }
    // 名前は正規化せず、コードポイントの並びで引く（`icon` の部品・タブと同じ。仕様 13.5 節）。
    val iconOf = jsonUIIconLookup()
    val actionsSlot: @Composable RowScope.() -> Unit = {
        bar?.items?.forEach { item ->
            key(item.id) {
                val vector = item.icon?.let(iconOf)
                if (vector != null) {
                    IconButton(onClick = { state.tap(item) }) {
                        ItemBadge(item.badge) { Icon(vector, contentDescription = item.label, tint = content) }
                    }
                } else {
                    TextButton(onClick = { state.tap(item) }, colors = ButtonDefaults.textButtonColors(contentColor = content)) {
                        // 文字のボタンは、バッジを文字の後ろに並べる（文字に重ねると読めず、ボタンの形で切れる。SwiftUI と同じ）。
                        Text(item.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        item.badge?.let { badge ->
                            Spacer(Modifier.width(4.dp))
                            if (badge.isEmpty()) Badge() else Badge { Text(badge, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                }
            }
        }
    }
    val colors = TopAppBarDefaults.topAppBarColors(
        containerColor = background,
        scrolledContainerColor = background,
        titleContentColor = titleColor,
        navigationIconContentColor = content,
        actionIconContentColor = content,
    )
    val search = bar?.search
    if (search == null) {
        TitleRow(bar, modifier, titleSlot, navigationSlot, actionsSlot, colors)
    } else {
        // 検索欄はタイトルの行の下にいつも出す（大きなタイトルが縮んでも残す。iOS の navigationBarDrawer と同じ）。
        Column(modifier) {
            TitleRow(bar, Modifier, titleSlot, navigationSlot, actionsSlot, colors)
            JsonUITopAppBarSearch(state, search, background)
        }
    }
}

/** タイトルの行（`titleDisplay` に合わせた TopAppBar）。 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TitleRow(
    bar: JsonUINavigationBar?,
    modifier: Modifier,
    titleSlot: @Composable () -> Unit,
    navigationSlot: @Composable () -> Unit,
    actionsSlot: @Composable RowScope.() -> Unit,
    colors: TopAppBarColors,
) {
    if (bar?.titleDisplay == JsonUINavigation.TitleDisplay.LARGE) {
        val scroll = LocalJsonUILargeTitleScroll.current
        // 縮める上限は 0 から始まる（[BarAndContent]）。上限が 0 のうちは縮んだ割合（collapsedFraction）が縮み方の状態を読まずに 0 を
        // 返すので、`LargeTopAppBar` が最初に読んだ値で小さいタイトルの濃さ・読み上げが止まり、縮んでもバーに小さいタイトルが出ない
        // （タブを開いて最初の 1 回だけ。2 回目は上限が残っている）。描く前に標準の上限を入れておく（正確な値はバーが測って入れ直す）。
        if (scroll != null && scroll.state.heightOffsetLimit == 0f) {
            scroll.state.heightOffsetLimit = with(LocalDensity.current) {
                (TopAppBarDefaults.LargeAppBarCollapsedHeight - TopAppBarDefaults.LargeAppBarExpandedHeight).toPx()
            }
        }
        LargeTopAppBar(
            title = titleSlot,
            modifier = modifier,
            navigationIcon = navigationSlot,
            actions = actionsSlot,
            colors = colors,
            scrollBehavior = scroll,
        )
    } else {
        TopAppBar(title = titleSlot, modifier = modifier, navigationIcon = navigationSlot, actions = actionsSlot, colors = colors)
    }
}

/** [JsonUITabHost] が骨格の `navigationBar` の背景を [JsonUITopAppBar] に渡すための値（無ければ [Color.Unspecified]）。 */
internal val LocalJsonUIAppBarBackground = compositionLocalOf { Color.Unspecified }

/**
 * [JsonUITabHost] が骨格の `navigationBar` のボタンと題の色を [JsonUITopAppBar] に渡すための値（無い色は [Color.Unspecified]）。
 *
 * @property tint 戻る・閉じる・`actions` のボタンの色。
 * @property title 題の文字の色。
 */
internal data class JsonUIAppBarContent(val tint: Color = Color.Unspecified, val title: Color = Color.Unspecified)

/** [JsonUITabHost] が骨格の `navigationBar` のボタンと題の色を渡す（無ければどちらも [Color.Unspecified]）。 */
internal val LocalJsonUIAppBarContent = compositionLocalOf { JsonUIAppBarContent() }

/** バーのボタン・題の色を決める。渡した色 → 骨格の `navigationBar` の色 → テーマの背景の上の色の順。 */
internal fun topAppBarContent(contentColor: Color, appColor: Color, themeOnBackground: Color): Color =
    when {
        contentColor.isSpecified -> contentColor
        appColor.isSpecified -> appColor
        else -> themeOnBackground
    }

/** バーの背景を決める。渡した色 → 骨格の `navigationBar` の背景 → テーマの背景の順。 */
internal fun topAppBarContainer(containerColor: Color, appBackground: Color, themeBackground: Color): Color =
    when {
        containerColor.isSpecified -> containerColor
        appBackground.isSpecified -> appBackground
        else -> themeBackground
    }

/**
 * バーのボタンのバッジ（仕様 1.4 節。Material 3 の BadgedBox）。`null` は何も重ねない、空文字は印（点）だけ、それ以外はその文字。
 * ボタンが中の意味をまとめるので、読み上げはボタンの名前に続けてバッジの文字を読む。
 */
@Composable
private fun ItemBadge(badge: String?, content: @Composable () -> Unit) {
    if (badge == null) {
        content()
        return
    }
    BadgedBox(badge = { if (badge.isEmpty()) Badge() else Badge { Text(badge, maxLines = 1, overflow = TextOverflow.Ellipsis) } }) {
        content()
    }
}

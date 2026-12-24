package io.github.flockstead.sdui.compose.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.TopAppBarScrollBehavior
import androidx.compose.material3.rememberTopAppBarState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.isSpecified
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Constraints
import io.github.flockstead.sdui.compose.LocalSduiSafeArea
import io.github.flockstead.sdui.compose.SduiNavigationBarState
import io.github.flockstead.sdui.compose.SduiSafeArea
import io.github.flockstead.sdui.core.document.SduiNavigation

/**
 * 画面の上のバーと中身を並べる。ふつうはバーの下に中身を置く（`Column` と同じ）。
 *
 * 画面の `barStyle` が `transparent`・`scrollEdge`（仕様 1.4 節）なら、中身を画面の上端から置いてバーを上に重ね、
 * バー（とバーが空けた状態バー）の高さを [LocalSduiSafeArea] で中身に渡す。`SduiView` は中身をその分だけ下げ、
 * `ignoresSafeArea` を書いたノードだけをバーの下まで広げる（iOS の安全領域と同じ）。
 *
 * どちらの並べ方でも子の並びは変えない（バーの値が届くのは最初の描画の後なので、並べ方が変わっても画面を作り直さない）。
 * 中身のスクロールは [SduiNavigationBarState.nestedScrollConnection] に渡す（`scrollEdge` でバーに背景を付けるか）。
 * 画面の `titleDisplay` が `large` なら、中身のスクロールを Material の `exitUntilCollapsedScrollBehavior` にも渡し、
 * その縮み方を [LocalSduiLargeTitleScroll] でバーに渡す（[SduiTopAppBar] が `LargeTopAppBar` を縮める）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun BarAndContent(
    barState: SduiNavigationBarState,
    modifier: Modifier,
    bar: @Composable () -> Unit,
    content: @Composable () -> Unit,
) {
    val style = barState.bar?.barStyle
    val overlay = style == SduiNavigation.BarStyle.TRANSPARENT || style == SduiNavigation.BarStyle.SCROLL_EDGE
    var barHeight by remember { mutableIntStateOf(0) }
    // 状態バーのうち、アプリ（や外のシート）がまだ空けていない高さ。測る Spacer の高さで受ける
    // （`windowInsetsTopHeight` は親が消費した分を引く。`WindowInsets.statusBars.getTop` は引かない）。
    var statusBar by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current
    // 状態バーをアプリが空けていなければ、その高さも安全領域に入れる（バーが無い画面でも、状態バーの下まで敷ける）。
    val safeTop = with(density) { maxOf(barHeight, statusBar).toDp() }
    // バーを隠した画面（`bar: hidden`）を重ねずに置くときも、中身を画面の上端から置き、アプリが空けていない状態バーの分を
    // 安全領域として渡す（iOS の安全領域と同じ。`SduiView` が中身をその分だけ下げ、`ignoresSafeArea: top` のノードだけを
    // 状態バーの裏まで広げ、ルートの背景で帯を塗る。仕様 1.4 節）。バーを描く画面はバー（Material の TopAppBar）が状態バーを空ける。
    // 画面を宣言していない層（アプリの画面・入れ子のホストを包む層）は渡さない（中の画面が自分で決める）。
    val hidden = barState.bar?.paintsStatusBarBand == true
    val safeArea = when {
        overlay -> SduiSafeArea(top = safeTop)
        hidden -> SduiSafeArea(top = safeTop, extendsRootBackground = true)
        else -> SduiSafeArea()
    }
    // 大きなタイトルの縮み方。画面ごとに持つ（この関数は画面ごとに呼ぶ）。縮める画面でだけ中身のスクロールをつなぐ。
    val large = barState.bar?.bar != SduiNavigation.Bar.HIDDEN && barState.bar?.titleDisplay == SduiNavigation.TitleDisplay.LARGE
    // 縮める上限は 0 から始める（`LargeTopAppBar` が測ったときに入る）。既定の上限なしのままだと、大きなタイトルを描かない
    // 自前のバーの画面で、上へのスクロールを縮み方がすべて受けてしまい、中身が動かなくなる。
    val largeTitle = TopAppBarDefaults.exitUntilCollapsedScrollBehavior(rememberTopAppBarState(initialHeightOffsetLimit = 0f))
    // 大きなタイトルに替わった・中身を作り直した（スクロールの先頭から始まる）ら、広げた形から始める（前に縮めた分を残さない）。
    // 別の画面から戻ったときは中身のスクロール位置が残るので、縮めたまま（広げ終わった中身の印を、縮み具合と一緒に保存して見分ける。
    // 戻った直後は、中の画面が書き込むまで印も bar も無い）。
    var expandedFor by rememberSaveable { mutableStateOf<String?>(null) }
    val contentId = barState.contentId
    LaunchedEffect(large, contentId) {
        if (contentId == null) return@LaunchedEffect
        if (!large) {
            expandedFor = null
        } else if (expandedFor != contentId) {
            largeTitle.state.heightOffset = 0f
            largeTitle.state.contentOffset = 0f
            expandedFor = contentId
        }
    }
    Layout(
        content = {
            Box(Modifier.onSizeChanged { barHeight = it.height }) {
                CompositionLocalProvider(LocalSduiLargeTitleScroll provides largeTitle.takeIf { large }) { bar() }
            }
            // 縮み方を内側につなぐ（上へのスクロールは先にバーを縮め、残りで中身を動かす）。外の `barState` は、中身とバーが
            // 動いた後の量を受ける（縮みきった後に中身が動いた分だけが `isScrolled` に入る）。
            val collapse = if (large) Modifier.nestedScroll(largeTitle.nestedScrollConnection) else Modifier
            Box(Modifier.nestedScroll(barState.nestedScrollConnection).then(collapse)) {
                CompositionLocalProvider(LocalSduiSafeArea provides safeArea) {
                    content()
                }
            }
            Spacer(Modifier.windowInsetsTopHeight(WindowInsets.statusBars).onSizeChanged { statusBar = it.height })
            // バーを隠した画面の状態バーの帯。骨格の `navigationBar` の背景があればその色で塗る（無ければ画面の背景のまま）。
            // 中身の下に敷く（画面のルートに背景があれば、その色が上に描かれる）。
            val strip = LocalSduiAppBarBackground.current
            Spacer(if (hidden && strip.isSpecified) Modifier.background(strip) else Modifier)
        },
        modifier = modifier,
    ) { measurables, constraints ->
        val barPlaceable = measurables[0].measure(constraints.copy(minWidth = 0, minHeight = 0))
        val top = if (overlay || hidden) 0 else barPlaceable.height
        val strip = if (hidden) maxOf(barPlaceable.height, statusBar) else 0
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else barPlaceable.width
        val height = if (constraints.hasBoundedHeight) constraints.maxHeight else barPlaceable.height
        val contentPlaceable = measurables[1].measure(Constraints.fixed(width, (height - top).coerceAtLeast(0)))
        // 幅 0 で測る（高さだけ読む。描くものは無い）。
        val statusBarProbe = measurables[2].measure(Constraints(maxWidth = 0))
        val stripPlaceable = measurables[3].measure(Constraints.fixed(width, strip.coerceAtMost(height)))
        layout(width, height) {
            statusBarProbe.place(0, 0)
            stripPlaceable.place(0, 0)
            contentPlaceable.place(0, top)
            // バーは中身の後に置く（重ねたとき、中身の上に描く）。
            barPlaceable.place(0, 0)
        }
    }
}

/**
 * 画面の `titleDisplay` が `large` のとき、ホスト（[BarAndContent]）がバーに渡す縮み方（中身のスクロールにつないだもの）。
 * それ以外・ホストの外では `null`（[SduiTopAppBar] は大きなタイトルを縮めずに出す）。
 */
@OptIn(ExperimentalMaterial3Api::class)
internal val LocalSduiLargeTitleScroll = staticCompositionLocalOf<TopAppBarScrollBehavior?> { null }

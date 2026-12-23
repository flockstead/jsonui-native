package io.github.flockstead.jsonui.example

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.Density
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureRoboImage
import com.github.takahirom.roborazzi.captureScreenRoboImage
import com.github.takahirom.roborazzi.roborazziSystemPropertyOutputDirectory
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.JsonUILayoutRecorder
import io.github.flockstead.jsonui.compose.JsonUILayoutRecording
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.compose.navigation.JsonUINavigationHost
import io.github.flockstead.jsonui.compose.navigation.JsonUINavigator
import io.github.flockstead.jsonui.compose.navigation.JsonUITabHost
import io.github.flockstead.jsonui.compose.navigation.JsonUITopAppBar
import io.github.flockstead.jsonui.core.document.JsonUINavigationStack
import io.github.flockstead.jsonui.core.document.JsonUIPresentation
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * エディタの見本のアプリ（`tools/editor/samples`）の全画面を、見本のアプリと同じ部品（下のタブ・画面の履歴・上のバー）で描き、
 * 前に撮った画像（`src/test/screenshots`）と比べる（#237）。エミュレータを使わず、Robolectric の上で描く。
 *
 * - 下のタブのあるアプリは、骨格の最初のタブから、タブの画面ならタブを切り替え、ほかの画面は積んで開く（見本のアプリで開いたときと同じ）。
 * - データはネットワークを使わずにすぐ返す（[SampleScreens.fetcher]）。画像は取得しない（ライブラリの既定の空の枠）。
 * - 文字の大きさは端末の標準（1.0）と大きめ（1.3）。絵を撮って比べるのは 1.0 だけ。1.3 は絵を撮らず、報告・語の折り返し・配置の検査
 *   （[LayoutCheck]）だけを当てる（#1075。1.3 の絵で見つかった崩れは、どれもこれらの検査で赤にできると確かめてから外した）。
 *   ダークは [SampleScreenshotNightTest]。
 * - 描くときに報告（式のエラー・読めない props など）が出たら落とす（見本の JSON の崩れの煙テストを兼ねる）。
 * - 英数字の語が行の途中で切れていたら落とす（幅が足りず部品が潰れた崩れ。[WordBreakCheck]）。
 *
 * 画像を撮り直すのは PR のラベル `record-screenshots`（CI が撮る）か
 * `./gradlew :example-android:compareRoborazziDebug :example-android:recordRoborazziDebug -Proborazzi.cleanupOldScreenshots=true`、
 * 比べるのは `verifyRoborazziDebug`（CI が回す）。許す差は [ScreenshotTolerance]。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = SCREEN)
class SampleScreenshotTest(private val case: SampleCase) {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun screen() {
        // 大きめの文字（1.3）は絵を撮らず、配置の検査と語の折り返しの検査だけを当てる（#1075）。標準の文字の大きさで絵を撮るのは、
        // 描画の記録が書けない見た目を見せる部品カタログの画面だけ（[SampleScreens.pictured]。#1107）。アプリの見本は記録で比べる。
        capture(
            rule,
            case,
            screenshot = case.fontScale == 1f && SampleScreens.pictured(case.app, case.screen),
            // 描画の記録は全部の見本の標準の文字の大きさ（ライト）。ダークは部品カタログだけ（[SampleScreenshotNightTest]）。
            paint = case.fontScale == 1f,
        )
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> =
            SampleScreens.apps.flatMap { app ->
                SampleScreens.screens(app).flatMap { screen ->
                    listOf(1f, LARGE_FONT).map { arrayOf<Any>(SampleCase(app, screen, it, night = false)) }
                }
            }
    }
}

/**
 * ダーク（端末の設定）で描く。見た目を固定していない（`appearance` が `system` の）アプリだけ。絵を撮るのは部品カタログだけ。
 * 骨格で `light` / `dark` に固定したアプリは、端末の設定によらず同じ絵になるので撮らない。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = NIGHT_SCREEN)
class SampleScreenshotNightTest(private val case: SampleCase) {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun screen() {
        // 絵を撮るのは部品カタログだけ（部品の OS の標準の見た目のダーク）。アプリの見本は絵を撮らず、配置の検査と色の検査
        // （文字・塗った印が地に溶けていないか。#1107）だけを当てる。ダークの絵だけが見つけていた過去の崩れは無かった。
        capture(rule, case, screenshot = SampleScreens.pictured(case.app, case.screen), paint = case.app == "catalog")
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> =
            SampleScreens.apps
                .filter { SampleScreens.appDocument(it)?.appearance == null }
                .flatMap { app -> SampleScreens.screens(app).map { arrayOf<Any>(SampleCase(app, it, 1f, night = true)) } }
    }
}

/** 撮る画面の大きさ（360 × 800 dp の縦長の端末。hdpi で 540 × 1200 の画像）。 */
internal const val SCREEN = "w360dp-h800dp-port-hdpi"

/** [SCREEN] のダーク（修飾子は決まった順で書く。`night` は密度より前）。 */
internal const val NIGHT_SCREEN = "w360dp-h800dp-port-night-hdpi"

/** 大きめの文字（端末の設定の「文字の大きさ」を 1 段上げたくらい）。 */
private const val LARGE_FONT = 1.3f

/** 撮る 1 枚。[toString] がテストの名前と画像のファイル名になる。 */
data class SampleCase(val app: String, val screen: String, val fontScale: Float, val night: Boolean) {
    override fun toString(): String = buildString {
        append(screen)
        if (night) append("-dark")
        if (fontScale != 1f) append("-font").append((fontScale * 100).toInt())
    }
}

/**
 * 見本の画面の、`navigate` の `presentation`（積む以外で開く画面だけ）。見本のアプリで開いたときと同じ見た目
 * （モーダルは左上が ×）にする。
 */
private val PRESENTATIONS = mapOf(
    "catalog-modal" to JsonUIPresentation.Modal(),
    "catalog-pick" to JsonUIPresentation.Modal(),
)

/** 骨格の無いアプリの最初の画面（画面の履歴だけで描く）。iOS の `stackRoots` と同じ。表に無ければ `<アプリ>-home`。 */
private val STACK_ROOTS: Map<String, String> = emptyMap<String, String>()

private fun stackRoot(app: String): String = STACK_ROOTS[app] ?: "$app-home"

/**
 * [case] の画面を描いて確かめる。[screenshot] が false なら撮らずに、報告と語の途中の折り返しだけを見る（[SampleLargeFontTest]）。
 * [paint] が true なら描画の記録（[PaintRecord]。標準の文字の大きさ）を前の記録と比べる。
 * [heights] が false なら高さの不揃い（[AlignCheck]）を見ない（いちばん大きい文字）。
 * [drawOnly] が true なら、描いて報告が無いことだけを見る（絵と文字の幅が本物でない古い API。[SampleOldestAndroidTest]）。
 * [mutate] を渡すと、その画面の JSON を書き換えて描き、確かめずに配置の検査と色の検査（[ContrastCheck]・[FillCheck]）の結果だけを返す
 * （過去の崩れを戻した版。[LayoutRegressionTest]・[PaintRegressionTest]）。
 */
@OptIn(ExperimentalRoborazziApi::class)
internal fun capture(
    rule: ComposeContentTestRule,
    case: SampleCase,
    screenshot: Boolean = true,
    mutate: ((JSONObject) -> Unit)? = null,
    heights: Boolean = true,
    paint: Boolean = false,
    drawOnly: Boolean = false,
): List<String> {
    val issues = mutableListOf<String>()
    var navigator: JsonUINavigator? = null
    val app = SampleScreens.appDocument(case.app)
    val documents = SampleScreens.screens(case.app).associateWith { screen ->
        if (mutate != null && screen == case.screen) SampleScreens.document(case.app, screen, mutate) else SampleScreens.document(case.app, screen)
    }
    // 画面ごとの配置の記録（#1075）。最初の画面を描いてから開くので、画面ごとに分けて、撮る画面のものだけを見る。
    val recorders = HashMap<String, JsonUILayoutRecorder>()
    rule.setContent {
        val theme = remember { SampleScreens.theme(case.app) { issues += "theme: $it" } }
        val density = LocalDensity.current
        // 倍率 1 は端末の設定の文字の倍率のまま（[SampleLargeFontTest] は Robolectric の設定で Android 14 の非線形の拡大を掛ける）。
        CompositionLocalProvider(LocalDensity provides if (case.fontScale == 1f) density else Density(density.density, case.fontScale)) {
            MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColorScheme() else lightColorScheme()) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    JsonUIConfiguration(
                        theme = theme,
                        dataFetcher = SampleScreens.fetcher,
                        issueReporter = { issues += "${it.code.rawValue} at ${it.location}: ${it.message}" },
                    ) {
                        val screen: @Composable (JsonUINavigationStack.Entry, JsonUINavigator) -> Unit = { entry, nav ->
                            if (navigator == null) navigator = nav
                            val document = documents[entry.route]
                            if (document == null) {
                                issues += "unknown route ${entry.route}"
                            } else {
                                val env = remember(entry.params) { SampleScreens.env(entry.params) }
                                JsonUILayoutRecording(recorders.getOrPut(entry.route) { JsonUILayoutRecorder() }) {
                                    JsonUIView(document, Modifier.fillMaxSize(), env = env)
                                }
                            }
                        }
                        if (app != null) {
                            JsonUITabHost(app, Modifier.fillMaxSize(), canOpen = { it in documents }, screen = screen)
                        } else {
                            // 見本のアプリ（SampleApp）と同じく、上のバーを画面のいちばん外の背景で塗り、名前の無い画面は画面名を出す。
                            // 見本のアプリはライトに固定しているので、ダークではバーを塗らない（Material の標準の色）。
                            val night = isSystemInDarkTheme()
                            JsonUINavigationHost(
                                stackRoot(case.app),
                                Modifier.fillMaxSize(),
                                canOpen = { it in documents },
                                topBar = { entry, state, icon, onIcon ->
                                    val background = documents[entry.route]?.takeUnless { night }?.let { rootBackground(it, theme) }
                                    JsonUITopAppBar(
                                        state,
                                        navigationIcon = icon,
                                        onNavigationIcon = onIcon,
                                        containerColor = background ?: Color.Unspecified,
                                        contentColor = background?.let { if (it.luminance() > 0.5f) Color(0xFF1C1B1F) else Color.White }
                                            ?: Color.Unspecified,
                                    )
                                },
                                screen = screen,
                            )
                        }
                    }
                }
            }
        }
    }
    rule.waitForIdle()
    val root = app?.tabs?.getOrNull(app.initialTab)?.route ?: stackRoot(case.app)
    if (case.screen != root) {
        val presentation = when {
            app?.tabs?.any { it.route == case.screen } == true -> JsonUIPresentation.Root
            else -> PRESENTATIONS[case.screen] ?: JsonUIPresentation.Push()
        }
        rule.runOnIdle {
            val nav = navigator ?: throw IllegalStateException("the first screen was not drawn")
            check(nav.navigate(case.screen, presentation = presentation)) { "cannot open ${case.screen}" }
        }
        rule.waitForIdle()
    }
    if (drawOnly) {
        assertEquals("報告なしで描けること", emptyList<String>(), issues)
        return emptyList()
    }
    val boxes = LayoutCheck.boxes(recorders[case.screen])
    // 揃いと高さの不揃い（AlignCheck）は、JSON に書いた揃え・大きさと描いた枠を比べる。
    val layout = (LayoutCheck.check(boxes, LayoutCheck.lines(rule)) + AlignCheck.check(AlignCheck.nodes(recorders[case.screen]?.frames.orEmpty()), heights, rule.density.density))
        .filterNot { finding -> INTENDED_LAYOUT[case.screen].orEmpty().any { it in finding } }
    // 文字・塗り・アイコンが地に溶けていないか（#1107・#1179）。期待画像と比べず、描いた絵の上で規則として見る。
    val (texts, pixels) = ContrastCheck.capture(rule)
    val unpainted = ContrastCheck.unpainted(boxes)
    val contrast = ContrastCheck.check(ContrastCheck.owned(texts, boxes), pixels, unpainted) +
        FillCheck.check(FillCheck.fills(recorders[case.screen]?.frames.orEmpty(), unpainted), pixels.firstOrNull()) +
        IconCheck.check(IconCheck.icons(recorders[case.screen]?.frames.orEmpty(), unpainted), pixels.firstOrNull())
    if (mutate != null) return layout + contrast
    // 部品カタログは、部品が使った大きさ・塗り・角丸・余白・文字の見た目を文字で書き出して比べる（描画の記録。#1107）。
    val painted = if (paint) {
        PaintRecord.verify(
            "${case.app}/$case",
            PaintRecord.lines(recorders[case.screen]?.frames.orEmpty(), texts, rule.density.density, pixels.singleOrNull()),
        )
    } else {
        emptyList()
    }
    if (screenshot) {
        val image = "${roborazziSystemPropertyOutputDirectory()}/${case.app}/$case.png"
        // 比べるとき（CI）は、期待画像が無ければ落とす（見本に画面を足して撮り直し忘れたまま、比べずに通さない）。
        if (System.getProperty("roborazzi.test.verify") == "true") {
            assertTrue("期待画像 $image が無い（PR にラベル record-screenshots を付けて撮る）", java.io.File(image).isFile)
        }
        // 画面の中のパネル（panel）を開いた見本は、Dialog の窓に描く。根が 2 つ以上なら、窓を重ねた画面全体を撮る。
        if (rule.onAllNodes(isRoot()).fetchSemanticsNodes().size > 1) {
            captureScreenRoboImage(image, roborazziOptions = ScreenshotTolerance.options)
        } else {
            rule.onRoot().captureRoboImage(image, roborazziOptions = ScreenshotTolerance.options)
        }
    }
    assertEquals("報告なしで描けること", emptyList<String>(), issues)
    assertEquals("英数字の語が途中で折り返していないこと（幅が足りず部品が潰れている）", emptyList<String>(), WordBreakCheck.brokenWords(rule))
    // 配置の検査（#1075）。絵を撮らない、いちばん大きい文字（SampleLargeFontTest）にも当てる。
    assertEquals("配置の検査（重なり・はみ出し・切れ・真ん中のずれ・高さの不揃い）", emptyList<String>(), layout)
    assertEquals("文字・塗った印が地に溶けていないこと（#1107）", emptyList<String>(), contrast)
    assertEquals("描画の記録（部品の大きさ・塗り・角丸・余白・文字の見た目）が前と同じこと（#1107）", emptyList<String>(), painted)
    return layout
}

/**
 * 見本がわざと見せている崩れ（画面の名前 → 検査の報告に含まれるノードの書き方）。部品カタログの「固定の高さに入りきらない文字」の
 * 1 つ目は、maxLines を書かずに固定の高さで切れる様子を両 OS で見せる見本なので、幅によって … が付いても崩れとしない（#1260）。
 */
private val INTENDED_LAYOUT: Map<String, Set<String>> = mapOf(
    "catalog-text" to setOf("text(body.children.0.children.2.children.1.children.0)"),
)

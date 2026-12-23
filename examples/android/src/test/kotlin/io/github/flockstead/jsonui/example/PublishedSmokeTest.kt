package io.github.flockstead.jsonui.example

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.jsonui.compose.JsonUIConfiguration
import io.github.flockstead.jsonui.compose.JsonUIView
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUITheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.util.Collections
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * 公開中の画面を配信（[PUBLISHED_BASE_URL]）から実際に取り、見本のアプリと同じ取得係で描けるかを確かめる煙テスト（#332）。
 *
 * スクショのテスト（[SampleScreenshotTest]）は手元の JSON をネットワークなしで描くので、CDN に公開中の画面・骨格・テーマが
 * 取れて読めるかは見ていない。ここでは次だけを見る。
 * - manifest・テーマ・公開中のアプリの骨格を取り、読んだときに報告が出ないこと。
 * - 画面を 1 つ取り、描いたときに報告（式のエラー・読めない props・データの取得の失敗など）が出ず、中身が出ること。
 *
 * ネットワークに頼るので、PR ごとには回さない。Gradle に `-Pjsonui.publishedSmoke=true` を渡したときだけ回り、
 * ふつうのテストの実行では飛ばす（手動のワークフロー「Android APK」が APK を作ったあとに回す）。
 * 開く画面は `-Pjsonui.publishedSmokeScreen=<画面名>` で選べる。無ければ、公開中のアプリの最初に開くタブの画面
 * （アプリが無ければ、名前の順で最初の画面）。
 *
 * ```sh
 * (cd kotlin && ./gradlew :example-android:testDebugUnitTest --tests '*.PublishedSmokeTest' -Pjsonui.publishedSmoke=true)
 * ```
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w360dp-h800dp-port-hdpi")
class PublishedSmokeTest {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun opensOnePublishedScreen() {
        assumeTrue("-Pjsonui.publishedSmoke=true のときだけ回す", System.getProperty("jsonui.publishedSmoke") == "true")
        val context = RuntimeEnvironment.getApplication()
        // 描くときの報告は、取得係の裏のスレッドからも来うる。
        val issues: MutableList<String> = Collections.synchronizedList(mutableListOf())

        val manifest = JsonValue.parse(offMain { PublishedCache.fetchManifest(context) })
        val screens = manifest["screens"]?.objectValue?.keys?.filter(::isPublishedScreenName)?.sorted().orEmpty()
        assertTrue("公開中の画面が manifest に 1 つも無い", screens.isNotEmpty())

        val themeBytes = offMain { PublishedCache.fetchTheme(context) }
        val theme = themeBytes?.let { bytes -> JsonUITheme.parse(JsonValue.parse(bytes), report = { issues += "theme: $it" }) }

        val apps = manifest["apps"]?.objectValue?.keys?.filter(::isPublishedScreenName)?.sorted().orEmpty()
        val appDocuments = apps.map { name ->
            JsonUIAppDocument.parse(offMain { PublishedCache.fetchApp(context, name) }).also { app ->
                app.issues.forEach { issues += "app $name: $it" }
            }
        }

        val name = System.getProperty("jsonui.publishedSmokeScreen")?.takeIf { it.isNotEmpty() }
            ?: appDocuments.firstNotNullOfOrNull { app -> app.tabs.getOrNull(app.initialTab)?.route?.takeIf { it in screens } }
            ?: screens.first()
        assertTrue("$name は manifest に無い（公開中: $screens）", name in screens)
        // 部品の束はアプリと同じく manifest の components をみなまとめて渡す。
        val libraries = manifest["components"]?.objectValue?.keys?.filter(::isPublishedScreenName)?.sorted().orEmpty()
            .map { library -> library to JsonValue.parse(offMain { PublishedCache.fetchComponentLibrary(context, library) }) }
        val library = mergedComponentLibrary(libraries, report = { issues += it })
        val document = JsonUIDocument.parse(offMain { PublishedCache.fetchScreen(context, name) }, library)
        document.issues.forEach { issues += "screen $name: $it" }

        rule.setContent {
            JsonUIConfiguration(
                theme = theme,
                dataFetcher = demoFetcher(context),
                issueReporter = { issues += "${it.code.rawValue} at ${it.location}: ${it.message}" },
            ) {
                JsonUIView(document, Modifier.fillMaxSize(), env = publishedEnv(JsonValue.Null))
            }
        }
        rule.waitForIdle()
        // 画面のデータは取得係が裏のスレッドで取る（見本の取得係は 600 ms 待ってから配信に取りに行く）。
        // 取り終えて描き直すまで待つ。待つだけなので、取れなければ報告で落ちる。
        Thread.sleep(DATA_WAIT_MILLIS)
        rule.waitForIdle()

        val nodes = rule.onAllNodes(SemanticsMatcher("any node") { true }, useUnmergedTree = true).fetchSemanticsNodes()
        assertTrue("$name の中身が出ていない（意味のノードが根だけ）", nodes.size > 1)
        assertEquals("$name を報告なしで描けること", emptyList<String>(), issues.toList())
    }

    private companion object {
        /** 画面のデータを取り終えるまで待つ時間。 */
        const val DATA_WAIT_MILLIS = 5_000L

        /** 1 回の取得の時間切れ（配信が返さないまま止まらないように）。 */
        const val FETCH_TIMEOUT_SECONDS = 30L

        /** ネットワークの取得を、テストのスレッド（Robolectric のメインのスレッド）の外で、時間切れ付きで回す。 */
        fun <T> offMain(block: () -> T): T {
            val executor = Executors.newSingleThreadExecutor()
            try {
                return executor.submit(Callable { block() }).get(FETCH_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            } finally {
                executor.shutdownNow()
            }
        }
    }
}

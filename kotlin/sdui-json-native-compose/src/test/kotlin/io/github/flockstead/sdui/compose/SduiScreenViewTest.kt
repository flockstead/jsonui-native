package io.github.flockstead.sdui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiDataFetcher
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.component.SduiAsyncPhase
import io.github.flockstead.sdui.core.document.SduiComponentLibrary
import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.document.SduiMemoryScreenCache
import io.github.flockstead.sdui.core.expression.SduiLocale
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `SduiScreenView` が、アプリの fetcher で画面を取得して描き、無ければプレースホルダ・フォールバックを描くこと。
 * 出すものの決め方はコアのテスト（`ScreenLoaderTest`）で確かめるので、ここではつなぎ方を見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiScreenViewTest {
    @get:Rule
    val rule = createComposeRule()

    private val request = JsonValue.parse("""{"screen": "ホーム"}""")
    private val network = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "取得 が ❤️"}}}""")
    private val bundled = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "同梱"}}}""")

    private fun shown(text: String) = rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun fetchesAndRendersTheDocument() {
        val seen = mutableListOf<JsonValue>()
        val fetcher = SduiDataFetcher { seen += it; network }
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request) }
        }
        rule.waitUntil(2_000) { shown("取得 が ❤️") }
        assertEquals(listOf(request), seen)
    }

    /** 渡した部品の束を、取得した画面のパースに使う。束が中身で同じなら読み込み役はそのまま、違えば作り直してパースし直す。 */
    @Test
    fun componentLibraryIsUsedAndComparedByValue() {
        fun library(suffix: String) = SduiComponentLibrary.parse(
            """{"version": 1, "components": {"greeting": {"args": {"name": "名無し"},
              "body": {"type": "text", "props": {"text": "${'$'}{args.name} が ❤️ $suffix"}}}}}""",
        )
        val screen = JsonValue.parse("""{"body": {"type": "@component/greeting", "args": {"name": "ゆき"}}}""")
        var calls = 0
        val fetcher = SduiDataFetcher { calls += 1; screen }
        var current by mutableStateOf(library("1"))
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request, componentLibrary = current) }
        }
        rule.waitUntil(2_000) { shown("ゆき が ❤️ 1") }
        // 同じ JSON から読み直した束は等しいので、取得し直さない。
        current = library("1")
        rule.waitForIdle()
        assertEquals(1, calls)
        current = library("2")
        rule.waitUntil(2_000) { shown("ゆき が ❤️ 2") }
        assertEquals(2, calls)
    }

    /** 取得している間は `LOADING` のプレースホルダを描く。 */
    @Test
    fun placeholderShowsLoading() {
        val fetcher = SduiDataFetcher { awaitCancellation() }
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                SduiScreenView(request)
            }
        }
        rule.waitUntil(2_000) { shown("phase=loading") }
    }

    /** 何も出せずに失敗したら `ERROR` のプレースホルダを描く。 */
    @Test
    fun placeholderShowsError() {
        val fetcher = SduiDataFetcher { throw SduiError("offline") }
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                SduiScreenView(request)
            }
        }
        rule.waitUntil(2_000) { shown("phase=error") }
    }

    /** `ERROR` に渡る `retry` で取得し直し、成功したら画面を描く。 */
    @Test
    fun retryFetchesAgain() {
        var calls = 0
        val fetcher = SduiDataFetcher { if (++calls == 1) throw SduiError("offline") else network }
        var retry: (() -> Unit)? = null
        rule.setContent {
            SduiConfiguration(
                dataFetcher = fetcher,
                asyncPlaceholder = { phase, again ->
                    if (phase == SduiAsyncPhase.ERROR) SideEffect { retry = again }
                    BasicText("phase=${phase.rawValue}")
                },
            ) { SduiScreenView(request) }
        }
        rule.waitUntil(2_000) { shown("phase=error") }
        rule.runOnIdle { retry?.invoke() }
        rule.waitUntil(2_000) { shown("取得 か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** 選んでいないタブ（残しているだけ）から戻ったら、出し直したときと同じく、失敗していた取得をやり直す（iOS と同じ）。 */
    @Test
    fun comingBackFromAnotherTabFetchesAgainAfterAFailure() {
        var calls = 0
        val fetcher = SduiDataFetcher { if (++calls == 1) throw SduiError("offline") else network }
        var visibility by mutableStateOf(SduiScreenVisibility.SHOWN)
        rule.setContent {
            SduiConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                CompositionLocalProvider(LocalSduiScreenVisibility provides visibility) { SduiScreenView(request) }
            }
        }
        rule.waitUntil(2_000) { shown("phase=error") }
        visibility = SduiScreenVisibility.HIDDEN
        rule.waitForIdle()
        assertEquals(1, calls)
        visibility = SduiScreenVisibility.SHOWN
        rule.waitUntil(2_000) { shown("取得 か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** `async` の既定の表示の `retry` は、その `source` のデータソースを読み直す。 */
    @Test
    fun asyncRetryReloadsTheSource() {
        var calls = 0
        val fetcher = SduiDataFetcher { if (++calls == 1) throw SduiError("offline") else JsonValue.Str("か\u3099 ❤️") }
        val document = SduiDocument.parse(
            """{"data": {"一覧": {"request": "a"}}, "body": {"type": "async", "source": "一覧",
              "content": {"type": "text", "props": {"text": "${'$'}{data['一覧'].value}"}}}}""",
        )
        var retry: (() -> Unit)? = null
        rule.setContent {
            SduiConfiguration(
                dataFetcher = fetcher,
                asyncPlaceholder = { phase, again ->
                    if (phase == SduiAsyncPhase.ERROR) SideEffect { retry = again }
                    BasicText("phase=${phase.rawValue}")
                },
            ) { SduiView(document) }
        }
        rule.waitUntil(2_000) { shown("phase=error") }
        rule.runOnIdle { retry?.invoke() }
        rule.waitUntil(2_000) { shown("か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** fetcher が無ければ `no fetcher` の失敗と報告になり、フォールバックを描く。 */
    @Test
    fun withoutAFetcherTheFallbackIsShown() {
        val issues = mutableListOf<SduiIssue>()
        rule.setContent {
            SduiConfiguration(issueReporter = { issues += it }) { SduiScreenView(request, fallback = bundled) }
        }
        rule.waitUntil(2_000) { shown("同梱") }
        rule.waitForIdle()
        assertTrue(issues.map { it.key }.toString(), "screenLoadFailed@screen" in issues.map { it.key })
    }

    /** 回転（状態の保存と戻し）の後も、画面の履歴に置いた読み込み役のまま、取得し直さずに同じドキュメントを出す。 */
    @Test
    fun rotationKeepsTheLoader() {
        var calls = 0
        val fetcher = SduiDataFetcher { calls += 1; network }
        val tester = StateRestorationTester(rule)
        tester.setContent {
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request) }
        }
        rule.waitUntil(2_000) { shown("取得 か\u3099 ❤️") }
        tester.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        rule.waitUntil(2_000) { shown("取得 か\u3099 ❤️") }
        assertEquals(1, calls)
    }

    /**
     * 言語を切り替えたら、その言語のリクエストで取り直して描き直す。言語はリクエストと `env.locale` に入れる。
     * キャッシュの鍵もリクエストなので、前の言語の版を出さない。戻したときは前の言語の版を出す。
     */
    @Test
    fun switchingTheLocaleFetchesThatLanguage() {
        val seen = mutableListOf<String?>()
        val fetcher = SduiDataFetcher { request ->
            val locale = request["locale"]?.stringValue
            seen += locale
            val text = if (locale == "en") "Cart ❤️" else "カート か\u3099 ❤️"
            JsonValue.parse("""{"body": {"type": "text", "props": {"text": "$text ${'$'}{env.locale}"}}}""")
        }
        val cache = SduiMemoryScreenCache()
        var locale by mutableStateOf(SduiLocale.parse("ja_JP") ?: SduiLocale.FALLBACK)
        rule.setContent {
            val request = JsonValue.parse("""{"screen": "cart", "locale": "${locale.language}"}""")
            val env = JsonValue.parse("""{"locale": "${locale.tag}"}""")
            SduiConfiguration(dataFetcher = fetcher) { SduiScreenView(request, cache = cache, env = env) }
        }
        rule.waitUntil(2_000) { shown("カート か\u3099 ❤️ ja-JP") }
        locale = SduiLocale.parse("en-us") ?: SduiLocale.FALLBACK
        rule.waitUntil(2_000) { shown("Cart ❤️ en-US") }
        assertTrue(!shown("カート か\u3099 ❤️ ja-JP"))
        assertEquals(listOf("ja", "en"), seen.take(2))
        locale = SduiLocale.parse("ja-JP") ?: SduiLocale.FALLBACK
        rule.waitUntil(2_000) { shown("カート か\u3099 ❤️ ja-JP") }
        assertTrue(!shown("Cart ❤️ en-US"))
    }
}

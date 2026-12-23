package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.component.JsonUIAsyncPhase
import io.github.flockstead.jsonui.core.document.JsonUIComponentLibrary
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.document.JsonUIMemoryScreenCache
import io.github.flockstead.jsonui.core.expression.JsonUILocale
import kotlinx.coroutines.awaitCancellation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * `JsonUIScreenView` が、アプリの fetcher で画面を取得して描き、無ければプレースホルダ・フォールバックを描くこと。
 * 出すものの決め方はコアのテスト（`ScreenLoaderTest`）で確かめるので、ここではつなぎ方を見る。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUIScreenViewTest {
    @get:Rule
    val rule = createComposeRule()

    private val request = JsonValue.parse("""{"screen": "ホーム"}""")
    private val network = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "取得 が ❤️"}}}""")
    private val bundled = JsonValue.parse("""{"body": {"type": "text", "props": {"text": "同梱"}}}""")

    private fun shown(text: String) = rule.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun fetchesAndRendersTheDocument() {
        val seen = mutableListOf<JsonValue>()
        val fetcher = JsonUIDataFetcher { seen += it; network }
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher) { JsonUIScreenView(request) }
        }
        rule.waitUntil(2_000) { shown("取得 が ❤️") }
        assertEquals(listOf(request), seen)
    }

    /** 渡した部品の束を、取得した画面のパースに使う。束が中身で同じなら読み込み役はそのまま、違えば作り直してパースし直す。 */
    @Test
    fun componentLibraryIsUsedAndComparedByValue() {
        fun library(suffix: String) = JsonUIComponentLibrary.parse(
            """{"version": 1, "components": {"greeting": {"args": {"name": "名無し"},
              "body": {"type": "text", "props": {"text": "${'$'}{args.name} が ❤️ $suffix"}}}}}""",
        )
        val screen = JsonValue.parse("""{"body": {"type": "@component/greeting", "args": {"name": "ゆき"}}}""")
        var calls = 0
        val fetcher = JsonUIDataFetcher { calls += 1; screen }
        var current by mutableStateOf(library("1"))
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher) { JsonUIScreenView(request, componentLibrary = current) }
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
        val fetcher = JsonUIDataFetcher { awaitCancellation() }
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                JsonUIScreenView(request)
            }
        }
        rule.waitUntil(2_000) { shown("phase=loading") }
    }

    /** 何も出せずに失敗したら `ERROR` のプレースホルダを描く。 */
    @Test
    fun placeholderShowsError() {
        val fetcher = JsonUIDataFetcher { throw JsonUIError("offline") }
        rule.setContent {
            JsonUIConfiguration(dataFetcher = fetcher, asyncPlaceholder = { phase, _ -> BasicText("phase=${phase.rawValue}") }) {
                JsonUIScreenView(request)
            }
        }
        rule.waitUntil(2_000) { shown("phase=error") }
    }

    /** `ERROR` に渡る `retry` で取得し直し、成功したら画面を描く。 */
    @Test
    fun retryFetchesAgain() {
        var calls = 0
        val fetcher = JsonUIDataFetcher { if (++calls == 1) throw JsonUIError("offline") else network }
        var retry: (() -> Unit)? = null
        rule.setContent {
            JsonUIConfiguration(
                dataFetcher = fetcher,
                asyncPlaceholder = { phase, again ->
                    if (phase == JsonUIAsyncPhase.ERROR) SideEffect { retry = again }
                    BasicText("phase=${phase.rawValue}")
                },
            ) { JsonUIScreenView(request) }
        }
        rule.waitUntil(2_000) { shown("phase=error") }
        rule.runOnIdle { retry?.invoke() }
        rule.waitUntil(2_000) { shown("取得 か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** `async` の既定の表示の `retry` は、その `source` のデータソースを読み直す。 */
    @Test
    fun asyncRetryReloadsTheSource() {
        var calls = 0
        val fetcher = JsonUIDataFetcher { if (++calls == 1) throw JsonUIError("offline") else JsonValue.Str("か\u3099 ❤️") }
        val document = JsonUIDocument.parse(
            """{"data": {"一覧": {"request": "a"}}, "body": {"type": "async", "source": "一覧",
              "content": {"type": "text", "props": {"text": "${'$'}{data['一覧'].value}"}}}}""",
        )
        var retry: (() -> Unit)? = null
        rule.setContent {
            JsonUIConfiguration(
                dataFetcher = fetcher,
                asyncPlaceholder = { phase, again ->
                    if (phase == JsonUIAsyncPhase.ERROR) SideEffect { retry = again }
                    BasicText("phase=${phase.rawValue}")
                },
            ) { JsonUIView(document) }
        }
        rule.waitUntil(2_000) { shown("phase=error") }
        rule.runOnIdle { retry?.invoke() }
        rule.waitUntil(2_000) { shown("か\u3099 ❤️") }
        assertEquals(2, calls)
    }

    /** fetcher が無ければ `no fetcher` の失敗と報告になり、フォールバックを描く。 */
    @Test
    fun withoutAFetcherTheFallbackIsShown() {
        val issues = mutableListOf<JsonUIIssue>()
        rule.setContent {
            JsonUIConfiguration(issueReporter = { issues += it }) { JsonUIScreenView(request, fallback = bundled) }
        }
        rule.waitUntil(2_000) { shown("同梱") }
        rule.waitForIdle()
        assertTrue(issues.map { it.key }.toString(), "screenLoadFailed@screen" in issues.map { it.key })
    }

    /** 回転（状態の保存と戻し）の後も、画面の履歴に置いた読み込み役のまま、取得し直さずに同じドキュメントを出す。 */
    @Test
    fun rotationKeepsTheLoader() {
        var calls = 0
        val fetcher = JsonUIDataFetcher { calls += 1; network }
        val tester = StateRestorationTester(rule)
        tester.setContent {
            JsonUIConfiguration(dataFetcher = fetcher) { JsonUIScreenView(request) }
        }
        rule.waitUntil(2_000) { shown("取得 か\u3099 ❤️") }
        tester.emulateSavedInstanceStateRestore()
        rule.waitForIdle()
        rule.waitUntil(2_000) { shown("取得 か\u3099 ❤️") }
        assertEquals(1, calls)
    }

    /**
     * 言語を切り替えたら、その言語のリクエストで取り直して描き直す（#1626）。言語はリクエストと `env.locale` に入れる。
     * キャッシュの鍵もリクエストなので、前の言語の版を出さない。戻したときは前の言語の版を出す。
     */
    @Test
    fun switchingTheLocaleFetchesThatLanguage() {
        val seen = mutableListOf<String?>()
        val fetcher = JsonUIDataFetcher { request ->
            val locale = request["locale"]?.stringValue
            seen += locale
            val text = if (locale == "en") "Cart ❤️" else "カート か\u3099 ❤️"
            JsonValue.parse("""{"body": {"type": "text", "props": {"text": "$text ${'$'}{env.locale}"}}}""")
        }
        val cache = JsonUIMemoryScreenCache()
        var locale by mutableStateOf(JsonUILocale.parse("ja_JP") ?: JsonUILocale.FALLBACK)
        rule.setContent {
            val request = JsonValue.parse("""{"screen": "cart", "locale": "${locale.language}"}""")
            val env = JsonValue.parse("""{"locale": "${locale.tag}"}""")
            JsonUIConfiguration(dataFetcher = fetcher) { JsonUIScreenView(request, cache = cache, env = env) }
        }
        rule.waitUntil(2_000) { shown("カート か\u3099 ❤️ ja-JP") }
        locale = JsonUILocale.parse("en-us") ?: JsonUILocale.FALLBACK
        rule.waitUntil(2_000) { shown("Cart ❤️ en-US") }
        assertTrue(!shown("カート か\u3099 ❤️ ja-JP"))
        assertEquals(listOf("ja", "en"), seen.take(2))
        locale = JsonUILocale.parse("ja-JP") ?: JsonUILocale.FALLBACK
        rule.waitUntil(2_000) { shown("カート か\u3099 ❤️ ja-JP") }
        assertTrue(!shown("Cart ❤️ en-US"))
    }
}

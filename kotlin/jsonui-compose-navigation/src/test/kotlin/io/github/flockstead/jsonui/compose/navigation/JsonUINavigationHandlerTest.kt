package io.github.flockstead.jsonui.compose.navigation

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionHandler
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIActionList
import io.github.flockstead.jsonui.core.document.JsonUINavigationStack
import io.github.flockstead.jsonui.core.document.JsonUINavigationTransition
import io.github.flockstead.jsonui.core.document.JsonUIPresentation
import io.github.flockstead.jsonui.core.document.JsonUISheet
import io.github.flockstead.jsonui.core.document.JsonUIStatePath
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 標準の遷移のハンドラと履歴の保存（仕様 1.5 節）。Swift の `JsonUINavigationHostTests` と同じことを見る。
 * Robolectric で回すのは、保存の失敗を `android.util.Log` に書くため。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class JsonUINavigationHandlerTest {
    private var stack = JsonUINavigationStack("home")
    private val navigator = JsonUINavigator({ stack }, { stack = it })
    private val received = mutableListOf<String>()
    private var outer: JsonUIActionHandler? = JsonUIActionHandler { action ->
        received += action.typeName
        JsonUIActionResult.Handled()
    }

    private fun handler(from: Long? = null) = JsonUINavigationHandler(navigator, { { !it.startsWith("https:") } }, { outer }, from)

    private fun navigate(route: JsonValue, presentation: JsonUIPresentation = JsonUIPresentation.Push(), from: Long? = null) =
        runBlocking { handler(from).handle(JsonUIAction.Navigate(route, JsonValue.Null, presentation)) }

    private fun back(from: Long? = null) = runBlocking { handler(from).handle(JsonUIAction.Back()) }

    /** シートの高さは、ハンドラを通して履歴の項目まで届く。シートの始まりの back はシートを閉じる。 */
    @Test
    fun opensSheetsWithTheirDetents() {
        val large = JsonUISheet.of(listOf(JsonUISheet.Detent.LARGE))
        val result = runBlocking { handler().handle(JsonUIAction.Navigate(JsonValue.Str("絞り込み"), JsonValue.Null, JsonUIPresentation.Sheet(large))) }
        assertEquals(JsonUIActionResult.Handled(), result)
        assertEquals(large, stack.entries.last().sheet)
        assertEquals(listOf(listOf("home"), listOf("絞り込み")), stack.sheetLayers.map { layer -> layer.map { it.route } })
        assertEquals(JsonUIActionResult.Handled(), back(from = 1))
        assertEquals(listOf("home"), stack.entries.map { it.route })
    }

    /**
     * navigate の transition は push・modal の画面が持ち（タブの入れ物の intercept にも渡す）、back はその画面を閉じる。
     * Swift の `testKeepsTheTransitionOfOpenedScreens` と同じ。
     */
    @Test
    fun keepsTheTransitionOfOpenedScreens() {
        val seen = mutableListOf<JsonUINavigationTransition>()
        val intercept: JsonUINavigateIntercept = { _, _, presentation ->
            seen += presentation.transition
            null
        }
        val tabNavigator = JsonUINavigator({ stack }, { stack = it }, intercept)
        fun go(route: String, presentation: JsonUIPresentation, from: Long) = runBlocking {
            JsonUINavigationHandler(tabNavigator, { { true } }, { outer }, from, intercept)
                .handle(JsonUIAction.Navigate(JsonValue.Str(route), JsonValue.Null, presentation))
        }
        assertEquals(JsonUIActionResult.Handled(), go("a", JsonUIPresentation.Push(JsonUINavigationTransition.FADE), 0))
        assertEquals(JsonUIActionResult.Handled(), go("b", JsonUIPresentation.Modal(JsonUINavigationTransition.NONE), 1))
        assertEquals(true, tabNavigator.navigate("c", presentation = JsonUIPresentation.Push(JsonUINavigationTransition.FADE)))
        assertEquals(listOf(JsonUINavigationTransition.FADE, JsonUINavigationTransition.NONE, JsonUINavigationTransition.FADE), seen)
        assertEquals(
            listOf(JsonUINavigationTransition.STANDARD, JsonUINavigationTransition.FADE, JsonUINavigationTransition.NONE, JsonUINavigationTransition.FADE),
            stack.entries.map { it.transition },
        )
        assertEquals(JsonUIActionResult.Handled(), back(from = 3))
        assertEquals(listOf("home", "a", "b"), stack.entries.map { it.route })
    }

    /** onResult を付けて開いた画面の back の result は、開いた画面に届く。result の無い back・× では届かない。 */
    @Test
    fun returnsResultsToTheOpener() {
        val onResult = JsonUIActionList(listOf(JsonUIAction.SetState(JsonUIStatePath.Fixed(JsonPath.of("picked")), JsonValue.Str("\${result}"))))
        runBlocking { handler(from = 0).handle(JsonUIAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, JsonUIPresentation.Sheet(), onResult = onResult)) }
        assertEquals(JsonUIActionResult.Handled(), runBlocking { handler(from = 1).handle(JsonUIAction.Back(JsonValue.Str("東京都🗼"))) })
        assertEquals(listOf("home"), stack.entries.map { it.route })
        assertEquals(JsonUINavigationStack.ResultDelivery(0, onResult, JsonValue.Str("東京都🗼")), stack.pendingResult)
        assertNull(navigator.takeResult(1))
        assertEquals(JsonValue.Str("東京都🗼"), navigator.takeResult(0)?.result)
        assertNull(stack.pendingResult)
        // × で閉じたときは返さない。
        runBlocking { handler(from = 0).handle(JsonUIAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, JsonUIPresentation.Modal(), onResult = onResult)) }
        assertEquals(true, navigator.close(2))
        assertNull(stack.pendingResult)
    }

    @Test
    fun handlesNavigateAndBackAndForwardsTheRest() {
        assertEquals(JsonUIActionResult.Handled(), navigate(JsonValue.Str("next")))
        assertEquals(JsonUIActionResult.Handled(), navigate(JsonValue.Str("sheet"), JsonUIPresentation.Modal()))
        assertEquals(listOf("home", "next", "sheet"), stack.entries.map { it.route })

        // 画面から送った back は、その画面から上を閉じる。もう閉じた画面からの back は下を閉じない。
        assertEquals(JsonUIActionResult.Handled(), back(from = 2))
        assertEquals(JsonUIActionResult.Handled(), back(from = 2))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        // ← を 2 回押しても、下の画面は閉じない。
        navigator.navigate("third")
        assertEquals(true, navigator.close(3))
        assertFalse(navigator.close(3))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        assertEquals(JsonUIActionResult.Handled(), back())
        assertEquals(listOf("home"), stack.entries.map { it.route })

        // 開かない route・文字列でない route・最初の画面での back・ほかのアクションは外側へ。
        assertEquals(JsonUIActionResult.Handled(), navigate(JsonValue.Str("https://example.com")))
        assertEquals(JsonUIActionResult.Handled(), navigate(JsonValue.Number(1.0)))
        assertEquals(JsonUIActionResult.Handled(), back(from = 0))
        assertEquals(JsonUIActionResult.Handled(), back())
        runBlocking { handler().handle(JsonUIAction.Toast(JsonValue.Str("やあ👋"))) }
        assertEquals(listOf("navigate", "navigate", "back", "back", "toast"), received)

        // 外側が無ければ処理しない。
        outer = null
        assertEquals(JsonUIActionResult.NotHandled, back())
    }

    /**
     * タブの入れ物の intercept: 開いてよい route だけに当て、引き受けた navigate は履歴に当てない。アプリのコードの
     * navigator も同じ intercept を通る。
     */
    @Test
    fun interceptTakesNavigateBeforeTheStack() {
        val seen = mutableListOf<String>()
        val intercept: JsonUINavigateIntercept = { route, _, presentation ->
            seen += "$route/${presentation.rawValue}"
            if (presentation == JsonUIPresentation.Root && route == "inbox") true else null
        }
        val tabNavigator = JsonUINavigator({ stack }, { stack = it }, intercept)
        val handler = JsonUINavigationHandler(tabNavigator, { { !it.startsWith("https:") } }, { outer }, null, intercept)
        fun go(route: String, presentation: JsonUIPresentation) =
            runBlocking { handler.handle(JsonUIAction.Navigate(JsonValue.Str(route), JsonValue.Null, presentation)) }

        assertEquals(JsonUIActionResult.Handled(), go("inbox", JsonUIPresentation.Root))
        assertEquals(listOf("home"), stack.entries.map { it.route })
        assertEquals(JsonUIActionResult.Handled(), go("next", JsonUIPresentation.Push()))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        // 開かない route は intercept を呼ばずに外側へ。
        assertEquals(JsonUIActionResult.Handled(), go("https://example.com", JsonUIPresentation.Root))
        assertEquals(listOf("navigate"), received)
        // アプリのコードからの root も、タブの移動として intercept が引き受ける。
        assertEquals(true, tabNavigator.navigate("inbox", presentation = JsonUIPresentation.Root))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        assertEquals(listOf("inbox/root", "next/push", "inbox/root"), seen)
    }

    /** 上限まで積んだら移らずに失敗にする。root は上限でも入れ替える。 */
    @Test
    fun fullStackFails() {
        repeat(JsonUINavigationStack.MAX_ENTRIES - 1) { navigate(JsonValue.Str("a")) }
        assertEquals(JsonUINavigationStack.MAX_ENTRIES, stack.entries.size)
        assertEquals(JsonUIActionResult.Failed(JsonUIError("navigation stack is full")), navigate(JsonValue.Str("a"), JsonUIPresentation.Modal()))
        assertEquals(JsonUIActionResult.Handled(), navigate(JsonValue.Str("home"), JsonUIPresentation.Root))
        assertEquals(1, stack.entries.size)
    }

    /** 保存して読み戻すと同じ履歴（番号は続きから）。大きすぎる params は null にする。形の違うものは読まない。 */
    @Test
    fun savesAndRestores() {
        navigator.navigate("商品", JsonValue.parse("""{"id":"☕️"}"""), JsonUIPresentation.Push(JsonUINavigationTransition.NONE))
        navigator.navigate("が", presentation = JsonUIPresentation.Modal(JsonUINavigationTransition.FADE))
        navigator.navigate("絞り込み", presentation = JsonUIPresentation.Sheet(JsonUISheet.of(listOf(JsonUISheet.Detent.LARGE))))
        val restored = restoreStack(saveStack(stack)) ?: throw AssertionError("restore")
        assertEquals(stack, restored)
        assertEquals(JsonUISheet.of(listOf(JsonUISheet.Detent.LARGE)), restored.entries.last().sheet)
        assertEquals(JsonUINavigationTransition.FADE, restored.entries[2].transition)
        assertEquals(4L, restored.push("x")?.entries?.last()?.id)

        // 上限ちょうどは残し、1 バイト超えたら params を捨てる（route は残す）。
        val size = stack.entries.sumOf { it.route.toByteArray().size + it.params.canonicalJson.toByteArray().size }
        assertEquals(stack, restoreStack(saveStack(stack, maxBytes = size)))
        val dropped = restoreStack(saveStack(stack, maxBytes = size - 1)) ?: throw AssertionError("restore")
        assertEquals(stack.entries.map { it.route }, dropped.entries.map { it.route })
        assertEquals(listOf(JsonValue.Null, JsonValue.Null, JsonValue.Null, JsonValue.Null), dropped.entries.map { it.params })

        assertNull(restoreStack(emptyList()))
        assertNull(restoreStack(listOf(0L, "home", "null")))
        assertNull(restoreStack(listOf(0L, "home", "{", "root", "", false, "standard")))
        assertNull(restoreStack(listOf(0, "home", "null", "root", "", false, "standard")))
        assertNull(restoreStack(listOf(0L, "home", "null", "root", "", "no", "standard")))
        assertNull(restoreStack(listOf(0L, "home", "null", "root", "", false, "slide")))
        // 最初の画面だけが root。
        assertNull(restoreStack(listOf(0L, "home", "null", "push", "", false, "standard")))
        assertNull(restoreStack(listOf(0L, "home", "null", "root", "", false, "standard", 1L, "a", "null", "root", "", false, "standard")))
        // 知らない開き方・前の形（モーダルかを真偽で持つもの）は読まない。
        assertNull(restoreStack(listOf(0L, "home", "null", "cover", "", false, "standard")))
        assertNull(restoreStack(listOf(0L, "home", "null", false, "", false, "standard")))
        // 前の形（移り方の無い 6 つの値・結果を待つかも無い 5 つの値・シートの高さも無い 4 つの値）・知らない高さは読まない
        // （最初の画面からにする）。
        assertNull(restoreStack(listOf(0L, "home", "null", "root", "", false)))
        assertNull(restoreStack(listOf(0L, "home", "null", "root", "")))
        assertNull(restoreStack(listOf(0L, "home", "null", "root")))
        assertNull(restoreStack(listOf(0L, "home", "null", "root", "", false, "standard", 1L, "s", "null", "sheet", "fit", false, "standard")))
    }

    /**
     * 結果を待つ画面は、保存して読み戻しても待っていたことを覚える（onResult そのものは保存しない）。その画面が値を返したら、
     * 閉じたうえで捨てたことを失敗として報告する。値を返さない back・別の画面の back はいつもどおり。
     */
    @Test
    fun reportsResultsLostByRestoration() {
        val onResult = JsonUIActionList(listOf(JsonUIAction.SetState(JsonUIStatePath.Fixed(JsonPath.of("picked")), JsonValue.Str("\${result}"))))
        runBlocking { handler(from = 0).handle(JsonUIAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, JsonUIPresentation.Sheet(), onResult = onResult)) }
        navigator.navigate("詳細")
        assertEquals(setOf(1L), stack.awaitingResults)
        stack = restoreStack(saveStack(stack)) ?: throw AssertionError("restore")
        assertEquals(setOf(1L), stack.awaitingResults)
        assertFalse(stack.losesResult(2))
        // 上の画面の back は値を返しても何も失わない。
        assertEquals(JsonUIActionResult.Handled(), runBlocking { handler(from = 2).handle(JsonUIAction.Back(JsonValue.Str("x"))) })
        val lost = runBlocking { handler(from = 1).handle(JsonUIAction.Back(JsonValue.Str("か\u3099❤️"))) }
        assertEquals(JsonUIActionResult.Failed(JsonUIError(RESULT_LOST_MESSAGE)), lost)
        assertEquals(listOf("home"), stack.entries.map { it.route })
        assertNull(stack.pendingResult)
        assertEquals(emptySet<Long>(), stack.awaitingResults)
        // 読み戻した後に値を返さずに閉じたときは報告しない。
        runBlocking { handler(from = 0).handle(JsonUIAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, JsonUIPresentation.Sheet(), onResult = onResult)) }
        stack = restoreStack(saveStack(stack)) ?: throw AssertionError("restore")
        assertEquals(JsonUIActionResult.Handled(), back(from = 3))
    }
}

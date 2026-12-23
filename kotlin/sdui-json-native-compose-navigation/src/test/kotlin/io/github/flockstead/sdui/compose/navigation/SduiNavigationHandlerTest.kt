package io.github.flockstead.sdui.compose.navigation

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiNavigationStack
import io.github.flockstead.sdui.core.document.SduiNavigationTransition
import io.github.flockstead.sdui.core.document.SduiPresentation
import io.github.flockstead.sdui.core.document.SduiSheet
import io.github.flockstead.sdui.core.document.SduiStatePath
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 標準の遷移のハンドラと履歴の保存（仕様 1.5 節）。Swift の `SduiNavigationHostTests` と同じことを見る。
 * Robolectric で回すのは、保存の失敗を `android.util.Log` に書くため。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiNavigationHandlerTest {
    private var stack = SduiNavigationStack("home")
    private val navigator = SduiNavigator({ stack }, { stack = it })
    private val received = mutableListOf<String>()
    private var outer: SduiActionHandler? = SduiActionHandler { action ->
        received += action.typeName
        SduiActionResult.Handled()
    }

    private fun handler(from: Long? = null) = SduiNavigationHandler(navigator, { { !it.startsWith("https:") } }, { outer }, from)

    private fun navigate(route: JsonValue, presentation: SduiPresentation = SduiPresentation.Push(), from: Long? = null) =
        runBlocking { handler(from).handle(SduiAction.Navigate(route, JsonValue.Null, presentation)) }

    private fun back(from: Long? = null) = runBlocking { handler(from).handle(SduiAction.Back()) }

    /** シートの高さは、ハンドラを通して履歴の項目まで届く。シートの始まりの back はシートを閉じる。 */
    @Test
    fun opensSheetsWithTheirDetents() {
        val large = SduiSheet.of(listOf(SduiSheet.Detent.LARGE))
        val result = runBlocking { handler().handle(SduiAction.Navigate(JsonValue.Str("絞り込み"), JsonValue.Null, SduiPresentation.Sheet(large))) }
        assertEquals(SduiActionResult.Handled(), result)
        assertEquals(large, stack.entries.last().sheet)
        assertEquals(listOf(listOf("home"), listOf("絞り込み")), stack.sheetLayers.map { layer -> layer.map { it.route } })
        assertEquals(SduiActionResult.Handled(), back(from = 1))
        assertEquals(listOf("home"), stack.entries.map { it.route })
    }

    /**
     * navigate の transition は push・modal の画面が持ち（タブの入れ物の intercept にも渡す）、back はその画面を閉じる。
     * Swift の `testKeepsTheTransitionOfOpenedScreens` と同じ。
     */
    @Test
    fun keepsTheTransitionOfOpenedScreens() {
        val seen = mutableListOf<SduiNavigationTransition>()
        val intercept: SduiNavigateIntercept = { _, _, presentation ->
            seen += presentation.transition
            null
        }
        val tabNavigator = SduiNavigator({ stack }, { stack = it }, intercept)
        fun go(route: String, presentation: SduiPresentation, from: Long) = runBlocking {
            SduiNavigationHandler(tabNavigator, { { true } }, { outer }, from, intercept)
                .handle(SduiAction.Navigate(JsonValue.Str(route), JsonValue.Null, presentation))
        }
        assertEquals(SduiActionResult.Handled(), go("a", SduiPresentation.Push(SduiNavigationTransition.FADE), 0))
        assertEquals(SduiActionResult.Handled(), go("b", SduiPresentation.Modal(SduiNavigationTransition.NONE), 1))
        assertEquals(true, tabNavigator.navigate("c", presentation = SduiPresentation.Push(SduiNavigationTransition.FADE)))
        assertEquals(listOf(SduiNavigationTransition.FADE, SduiNavigationTransition.NONE, SduiNavigationTransition.FADE), seen)
        assertEquals(
            listOf(SduiNavigationTransition.STANDARD, SduiNavigationTransition.FADE, SduiNavigationTransition.NONE, SduiNavigationTransition.FADE),
            stack.entries.map { it.transition },
        )
        assertEquals(SduiActionResult.Handled(), back(from = 3))
        assertEquals(listOf("home", "a", "b"), stack.entries.map { it.route })
    }

    /** onResult を付けて開いた画面の back の result は、開いた画面に届く。result の無い back・× では届かない。 */
    @Test
    fun returnsResultsToTheOpener() {
        val onResult = SduiActionList(listOf(SduiAction.SetState(SduiStatePath.Fixed(JsonPath.of("picked")), JsonValue.Str("\${result}"))))
        runBlocking { handler(from = 0).handle(SduiAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, SduiPresentation.Sheet(), onResult = onResult)) }
        assertEquals(SduiActionResult.Handled(), runBlocking { handler(from = 1).handle(SduiAction.Back(JsonValue.Str("東京都🗼"))) })
        assertEquals(listOf("home"), stack.entries.map { it.route })
        assertEquals(SduiNavigationStack.ResultDelivery(0, onResult, JsonValue.Str("東京都🗼")), stack.pendingResult)
        assertNull(navigator.takeResult(1))
        assertEquals(JsonValue.Str("東京都🗼"), navigator.takeResult(0)?.result)
        assertNull(stack.pendingResult)
        // × で閉じたときは返さない。
        runBlocking { handler(from = 0).handle(SduiAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, SduiPresentation.Modal(), onResult = onResult)) }
        assertEquals(true, navigator.close(2))
        assertNull(stack.pendingResult)
    }

    @Test
    fun handlesNavigateAndBackAndForwardsTheRest() {
        assertEquals(SduiActionResult.Handled(), navigate(JsonValue.Str("next")))
        assertEquals(SduiActionResult.Handled(), navigate(JsonValue.Str("sheet"), SduiPresentation.Modal()))
        assertEquals(listOf("home", "next", "sheet"), stack.entries.map { it.route })

        // 画面から送った back は、その画面から上を閉じる。もう閉じた画面からの back は下を閉じない。
        assertEquals(SduiActionResult.Handled(), back(from = 2))
        assertEquals(SduiActionResult.Handled(), back(from = 2))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        // ← を 2 回押しても、下の画面は閉じない。
        navigator.navigate("third")
        assertEquals(true, navigator.close(3))
        assertFalse(navigator.close(3))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        assertEquals(SduiActionResult.Handled(), back())
        assertEquals(listOf("home"), stack.entries.map { it.route })

        // 開かない route・文字列でない route・最初の画面での back・ほかのアクションは外側へ。
        assertEquals(SduiActionResult.Handled(), navigate(JsonValue.Str("https://example.com")))
        assertEquals(SduiActionResult.Handled(), navigate(JsonValue.Number(1.0)))
        assertEquals(SduiActionResult.Handled(), back(from = 0))
        assertEquals(SduiActionResult.Handled(), back())
        runBlocking { handler().handle(SduiAction.Toast(JsonValue.Str("やあ👋"))) }
        assertEquals(listOf("navigate", "navigate", "back", "back", "toast"), received)

        // 外側が無ければ処理しない。
        outer = null
        assertEquals(SduiActionResult.NotHandled, back())
    }

    /**
     * タブの入れ物の intercept: 開いてよい route だけに当て、引き受けた navigate は履歴に当てない。アプリのコードの
     * navigator も同じ intercept を通る。
     */
    @Test
    fun interceptTakesNavigateBeforeTheStack() {
        val seen = mutableListOf<String>()
        val intercept: SduiNavigateIntercept = { route, _, presentation ->
            seen += "$route/${presentation.rawValue}"
            if (presentation == SduiPresentation.Root && route == "inbox") true else null
        }
        val tabNavigator = SduiNavigator({ stack }, { stack = it }, intercept)
        val handler = SduiNavigationHandler(tabNavigator, { { !it.startsWith("https:") } }, { outer }, null, intercept)
        fun go(route: String, presentation: SduiPresentation) =
            runBlocking { handler.handle(SduiAction.Navigate(JsonValue.Str(route), JsonValue.Null, presentation)) }

        assertEquals(SduiActionResult.Handled(), go("inbox", SduiPresentation.Root))
        assertEquals(listOf("home"), stack.entries.map { it.route })
        assertEquals(SduiActionResult.Handled(), go("next", SduiPresentation.Push()))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        // 開かない route は intercept を呼ばずに外側へ。
        assertEquals(SduiActionResult.Handled(), go("https://example.com", SduiPresentation.Root))
        assertEquals(listOf("navigate"), received)
        // アプリのコードからの root も、タブの移動として intercept が引き受ける。
        assertEquals(true, tabNavigator.navigate("inbox", presentation = SduiPresentation.Root))
        assertEquals(listOf("home", "next"), stack.entries.map { it.route })
        assertEquals(listOf("inbox/root", "next/push", "inbox/root"), seen)
    }

    /** 上限まで積んだら移らずに失敗にする。root は上限でも入れ替える。 */
    @Test
    fun fullStackFails() {
        repeat(SduiNavigationStack.MAX_ENTRIES - 1) { navigate(JsonValue.Str("a")) }
        assertEquals(SduiNavigationStack.MAX_ENTRIES, stack.entries.size)
        assertEquals(SduiActionResult.Failed(SduiError("navigation stack is full")), navigate(JsonValue.Str("a"), SduiPresentation.Modal()))
        assertEquals(SduiActionResult.Handled(), navigate(JsonValue.Str("home"), SduiPresentation.Root))
        assertEquals(1, stack.entries.size)
    }

    /** 保存して読み戻すと同じ履歴（番号は続きから）。大きすぎる params は null にする。形の違うものは読まない。 */
    @Test
    fun savesAndRestores() {
        navigator.navigate("商品", JsonValue.parse("""{"id":"☕️"}"""), SduiPresentation.Push(SduiNavigationTransition.NONE))
        navigator.navigate("が", presentation = SduiPresentation.Modal(SduiNavigationTransition.FADE))
        navigator.navigate("絞り込み", presentation = SduiPresentation.Sheet(SduiSheet.of(listOf(SduiSheet.Detent.LARGE))))
        val restored = restoreStack(saveStack(stack)) ?: throw AssertionError("restore")
        assertEquals(stack, restored)
        assertEquals(SduiSheet.of(listOf(SduiSheet.Detent.LARGE)), restored.entries.last().sheet)
        assertEquals(SduiNavigationTransition.FADE, restored.entries[2].transition)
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
        val onResult = SduiActionList(listOf(SduiAction.SetState(SduiStatePath.Fixed(JsonPath.of("picked")), JsonValue.Str("\${result}"))))
        runBlocking { handler(from = 0).handle(SduiAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, SduiPresentation.Sheet(), onResult = onResult)) }
        navigator.navigate("詳細")
        assertEquals(setOf(1L), stack.awaitingResults)
        stack = restoreStack(saveStack(stack)) ?: throw AssertionError("restore")
        assertEquals(setOf(1L), stack.awaitingResults)
        assertFalse(stack.losesResult(2))
        // 上の画面の back は値を返しても何も失わない。
        assertEquals(SduiActionResult.Handled(), runBlocking { handler(from = 2).handle(SduiAction.Back(JsonValue.Str("x"))) })
        val lost = runBlocking { handler(from = 1).handle(SduiAction.Back(JsonValue.Str("か\u3099❤️"))) }
        assertEquals(SduiActionResult.Failed(SduiError(RESULT_LOST_MESSAGE)), lost)
        assertEquals(listOf("home"), stack.entries.map { it.route })
        assertNull(stack.pendingResult)
        assertEquals(emptySet<Long>(), stack.awaitingResults)
        // 読み戻した後に値を返さずに閉じたときは報告しない。
        runBlocking { handler(from = 0).handle(SduiAction.Navigate(JsonValue.Str("住所"), JsonValue.Null, SduiPresentation.Sheet(), onResult = onResult)) }
        stack = restoreStack(saveStack(stack)) ?: throw AssertionError("restore")
        assertEquals(SduiActionResult.Handled(), back(from = 3))
    }
}

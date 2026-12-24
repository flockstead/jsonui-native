package io.github.flockstead.sdui.compose

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiScrollRequest
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** `scrollTo` アクション（仕様 9 節）。ボタンで動かしたあとの、描いた枠の位置で確かめる。 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class SduiScrollToTest {
    @get:Rule
    val rule = createComposeRule()

    private val issues = mutableListOf<SduiIssue>()

    /**
     * 上にボタン（[buttons] の文字と onTap）、その下に枠いっぱいの [content] を置いた画面。[state] は画面の state、
     * [onAppear] は画面が出たときのアクション列、[rtl] なら右から左の言語で描く。
     */
    private fun render(
        content: String,
        buttons: List<Pair<String, String>>,
        state: String = "{}",
        onAppear: String? = null,
        rtl: Boolean = false,
    ) {
        val row = buttons.joinToString(",") { (title, onTap) -> """{"type":"button","props":{"title":"$title"},"onTap":$onTap}""" }
        val appear = onAppear?.let { ""","onAppear":$it""" } ?: ""
        val document = SduiDocument.parse(
            """{"state":$state,"body":{"type":"column","props":{"width":"fill","height":"fill"}$appear,"children":[
                {"type":"row","children":[$row]}, $content
            ]}}""",
        )
        rule.setContent {
            CompositionLocalProvider(LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SduiConfiguration(issueReporter = { issues += it }) {
                    Box(Modifier.size(320.dp, 300.dp)) { SduiView(document, Modifier.fillMaxSize()) }
                }
            }
        }
    }

    /** 高さ 60 の行を 20 個並べた、id が s の scroll。sticky なら 5 番目の行を貼り付ける。[hidden] の行は state.show が真のときだけ出す。 */
    private fun scroll(sticky: Boolean = false, axis: String = "vertical", hidden: Int? = null): String {
        val rows = (0 until 20).joinToString(",") { i ->
            val pin = if (sticky && i == 5) ""","sticky":true""" else ""
            val visible = if (i == hidden) ""","visible":"${'$'}{state.show}"""" else ""
            """{"type":"text","id":"r$i"$pin$visible,"props":{"text":"行 $i","height":60,"width":60}}"""
        }
        return """{"type":"scroll","id":"s","props":{"axis":"$axis","width":"fill","height":"fill"},"children":[$rows]}"""
    }

    /** 大きさ 60 の項目を 50 個並べた、id が l の list（キーは id。項目 0 から 49）。 */
    private fun list(type: String = "list", axis: String = "vertical", padding: Int = 0): String {
        val items = (0 until 50).joinToString(",") { """{"id":$it}""" }
        val columns = if (type == "grid") ""","columns":2""" else ""
        return """{"type":"$type","id":"l","props":{"items":[$items],"key":"id"$columns,"axis":"$axis","padding":$padding,
            "width":"fill","height":"fill"},
            "template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60,"width":60}}}"""
    }

    private fun tap(title: String) {
        rule.onNodeWithText(title).performClick()
        rule.waitForIdle()
    }

    // 文字の節点の枠は文字の大きさ（行の枠 60 より小さい）。縦は上端、横は書く向きの始まりの側で、行の枠の端と一致する。
    private fun top(text: String): Float = rule.onNodeWithText(text).getUnclippedBoundsInRoot().top.value

    private fun left(text: String): Float = rule.onNodeWithText(text).getUnclippedBoundsInRoot().left.value

    private fun right(text: String): Float = rule.onNodeWithText(text).getUnclippedBoundsInRoot().right.value

    private fun shown(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun scrollMovesToTheBottomAndBackToTheTop() {
        render(
            scroll(),
            listOf(
                "下へ" to """{"type":"scrollTo","target":"s","to":"bottom","animated":false}""",
                "上へ" to """{"type":"scrollTo","target":"s","to":"top"}""",
            ),
        )
        val start = top("行 0")
        tap("下へ")
        assertEquals(300f - 60f, top("行 19"), 0.5f)
        tap("上へ")
        assertEquals(start, top("行 0"), 0.5f)
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    @Test
    fun scrollMovesTheChildWithTheIdToTheTop() {
        render(scroll(), listOf("10 へ" to """{"type":"scrollTo","target":"s","key":"r10"}"""))
        val start = top("行 0")
        tap("10 へ")
        assertEquals(start, top("行 10"), 0.5f)
    }

    @Test
    fun aHorizontalScrollMovesToTheRightEnd() {
        render(scroll(axis = "horizontal"), listOf("右へ" to """{"type":"scrollTo","target":"s","to":"bottom","animated":false}"""))
        tap("右へ")
        assertEquals(320f - 60f, left("行 19"), 0.5f)
    }

    /** align: center は、枠（幅 320 か、ボタンの下の高さ）の真ん中に合わせる。端の近くは端で止まる。 */
    private fun centered(content: String, target: String, near: String, label: (Int) -> String, middle: Int, horizontal: Boolean, rtl: Boolean = false) {
        fun to(key: Int, animated: Boolean) =
            """{"type":"scrollTo","target":"$target","key":"$near$key","align":"center","animated":$animated}"""
        render(content, listOf("中" to to(middle, true), "即" to to(middle + 1, false), "頭" to to(0, true)), rtl = rtl)
        // 文字の節点の枠は行（60）の始まりの側に寄るので、始まりの側の端で比べる。
        fun start(i: Int) = when {
            !horizontal -> top(label(i))
            rtl -> 320f - right(label(i))
            else -> left(label(i))
        }
        val first = start(0)
        val viewport = if (horizontal) 320f else 300f - first
        val wanted = (if (horizontal) 0f else first) + (viewport - 60f) / 2
        tap("中")
        assertEquals(wanted, start(middle), 1f)
        tap("即")
        assertEquals(wanted, start(middle + 1), 1f)
        tap("頭")
        assertEquals(first, start(0), 1f)
    }

    @Test
    fun centerPutsAScrollChildInTheMiddle() = centered(scroll(), "s", "r", { "行 $it" }, 9, horizontal = false)

    @Test
    fun centerPutsAHorizontalScrollChildInTheMiddle() = centered(scroll(axis = "horizontal"), "s", "r", { "行 $it" }, 9, horizontal = true)

    @Test
    fun centerPutsAHorizontalScrollChildInTheMiddleFromTheRight() =
        centered(scroll(axis = "horizontal"), "s", "r", { "行 $it" }, 9, horizontal = true, rtl = true)

    @Test
    fun centerPutsAStickyScrollChildInTheMiddle() = centered(scroll(sticky = true), "s", "r", { "行 $it" }, 12, horizontal = false)

    /** 貼り付いている見出し（行 5）そのものを指しても、本来の位置を真ん中に合わせる。 */
    @Test
    fun centerPutsAPinnedHeaderInTheMiddle() {
        render(
            scroll(sticky = true),
            listOf(
                "下へ" to """{"type":"scrollTo","target":"s","to":"bottom","animated":false}""",
                "中" to """{"type":"scrollTo","target":"s","key":"r5","align":"center"}""",
            ),
        )
        val frame = top("行 0")
        tap("下へ")
        assertEquals(frame, top("行 5"), 1f)
        tap("中")
        assertEquals(frame + (300f - frame - 60f) / 2, top("行 5"), 1f)
        assertEquals(top("行 5") + 60f, top("行 6"), 1f)
    }

    @Test
    fun centerPutsAListItemInTheMiddle() = centered(list(), "l", "", { "項目 $it" }, 30, horizontal = false)

    @Test
    fun centerPutsAHorizontalListItemInTheMiddle() = centered(list(axis = "horizontal"), "l", "", { "項目 $it" }, 30, horizontal = true)

    @Test
    fun centerPutsAGridItemInTheMiddle() = centered(list(type = "grid"), "l", "", { "項目 $it" }, 30, horizontal = false)

    @Test
    fun centerCountsThePaddingOfAList() {
        render(list(padding = 20), listOf("中" to """{"type":"scrollTo","target":"l","key":30,"align":"center"}"""))
        val frame = top("項目 0") - 20f
        tap("中")
        assertEquals(frame + (300f - frame - 60f) / 2, top("項目 30"), 1f)
    }

    @Test
    fun aStickyScrollMovesToTheChildAndToTheBottom() {
        render(
            scroll(sticky = true),
            listOf(
                "12 へ" to """{"type":"scrollTo","target":"s","key":"r12","animated":false}""",
                "下へ" to """{"type":"scrollTo","target":"s","to":"bottom","animated":false}""",
            ),
        )
        val start = top("行 0")
        tap("12 へ")
        // 貼り付いた行 5 の下ではなく、枠の上端に合わせる（項目の位置へ動かす）。
        assertEquals(start, top("行 12"), 0.5f)
        tap("下へ")
        assertEquals(300f - 60f, top("行 19"), 0.5f)
    }

    @Test
    fun aListMovesToTheItemWithTheKeyAndToTheBottom() {
        render(
            list(),
            listOf(
                "30 へ" to """{"type":"scrollTo","target":"l","key":30}""",
                "下へ" to """{"type":"scrollTo","target":"l","to":"bottom","animated":false}""",
                "上へ" to """{"type":"scrollTo","target":"l","to":"top","animated":false}""",
            ),
        )
        val start = top("項目 0")
        tap("30 へ")
        assertEquals(start, top("項目 30"), 0.5f)
        tap("下へ")
        assertEquals(300f - 60f, top("項目 49"), 0.5f)
        tap("上へ")
        assertEquals(start, top("項目 0"), 0.5f)
    }

    @Test
    fun aGridMovesToTheItemWithTheKey() {
        render(list("grid"), listOf("40 へ" to """{"type":"scrollTo","target":"l","key":"40","animated":false}"""))
        val start = top("項目 0")
        tap("40 へ")
        assertEquals(start, top("項目 40"), 0.5f)
    }

    /** 指す先が無ければ、動かさずに報告する（失敗にはしない。続くアクションは実行する）。 */
    @Test
    fun nothingToScrollToIsReportedAndTheListGoesOn() {
        render(
            scroll(),
            listOf(
                "無い" to """[{"type":"scrollTo","target":"s","key":"r99"},{"type":"scrollTo","target":"nope","to":"bottom"},{"type":"scrollTo","target":"s","to":"bottom","animated":false}]""",
            ),
        )
        tap("無い")
        assertEquals(
            listOf("actionNotHandled@body.children.0.children.0.onTap.0", "actionNotHandled@body.children.0.children.0.onTap.1"),
            issues.map { it.key },
        )
        // 3 つ目は動かした。
        assertEquals(300f - 60f, top("行 19"), 0.5f)
        assertTrue(!shown("行 0") || top("行 0") < 0f)
    }

    /** `firstFit` が選ばなかった並びへの scrollTo は、報告せずに何もしない。選んだ並びに無いキー・`visible` が偽の並びは報告する。 */
    @Test
    fun aListNotDrawnByFirstFitIsNotReported() {
        fun fit(width: Int, id: String) = """{"type":"firstFit","props":{"axis":"horizontal","width":"fill"},"children":[
            {"type":"spacer","props":{"width":$width,"height":10}},
            {"type":"list","id":"$id","props":{"axis":"horizontal","height":10,"items":[{"id":0}],"key":"id"},
             "template":{"type":"text","props":{"text":"a"}}}]}"""
        render(
            """{"type":"column","children":[${fit(100, "wide")}, ${fit(1000, "narrow")},
                {"type":"list","id":"off","visible":false,"props":{"items":[{"id":0}],"key":"id"},"template":{"type":"text","props":{"text":"b"}}}]}""",
            listOf(
                "動かす" to """[{"type":"scrollTo","target":"wide","key":0},{"type":"scrollTo","target":"off","to":"top"},
                    {"type":"scrollTo","target":"narrow","key":0},{"type":"scrollTo","target":"narrow","key":9},{"type":"scrollTo","target":"nope","to":"top"}]""",
            ),
        )
        tap("動かす")
        assertEquals(
            listOf(1, 3, 4).map { "actionNotHandled@body.children.0.children.0.onTap.$it" },
            issues.map { it.key },
        )
    }

    /** 下へ動かした後でも、key の子の位置は中身の先頭から測る（今のスクロールの量を二重に足さない）。 */
    @Test
    fun aKeyAfterScrollingDownStillLandsOnTheChild() {
        render(
            scroll(),
            listOf(
                "下へ" to """{"type":"scrollTo","target":"s","to":"bottom","animated":false}""",
                "10 へ" to """{"type":"scrollTo","target":"s","key":"r10","animated":false}""",
            ),
        )
        val start = top("行 0")
        tap("下へ")
        tap("10 へ")
        assertEquals(start, top("行 10"), 0.5f)
    }

    /** 右から左の言語の横の scroll: 先頭の側は右端。key の子の右端を枠の右端に、末尾では最後の子の枠の左端を枠の左端に合わせる（文字は枠の右寄せなので、右端で測る）。 */
    @Test
    fun aRightToLeftScrollMovesFromTheRightEdge() {
        render(
            scroll(axis = "horizontal"),
            listOf(
                "10 へ" to """{"type":"scrollTo","target":"s","key":"r10","animated":false}""",
                "端へ" to """{"type":"scrollTo","target":"s","to":"bottom","animated":false}""",
            ),
            rtl = true,
        )
        assertEquals(320f, right("行 0"), 0.5f)
        tap("10 へ")
        assertEquals(320f, right("行 10"), 0.5f)
        tap("端へ")
        assertEquals(60f, right("行 19"), 0.5f)
    }

    /** 画面が出たときの scrollTo も動かす（並びが入るのを待つ）。 */
    @Test
    fun scrollToOnAppearMovesTheScroll() {
        render(scroll(), emptyList(), onAppear = """{"type":"scrollTo","target":"s","to":"bottom","animated":false}""")
        rule.waitForIdle()
        assertEquals(300f - 60f, top("行 19"), 0.5f)
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** 同じ列の前の setState で出てきた子へも動かす（次の描画を待ってから位置を引く）。出ていない子は、動かさず報告もしない。 */
    @Test
    fun aChildShownByAnEarlierSetStateIsReached() {
        render(
            scroll(hidden = 15),
            listOf(
                "隠れた 15 へ" to """{"type":"scrollTo","target":"s","key":"r15","animated":false}""",
                "出して 15 へ" to """[{"type":"setState","path":"show","value":true},{"type":"scrollTo","target":"s","key":"r15","animated":false}]""",
            ),
            state = """{"show":false}""",
        )
        val start = top("行 0")
        tap("隠れた 15 へ")
        assertEquals(start, top("行 0"), 0.5f)
        tap("出して 15 へ")
        assertEquals(start, top("行 15"), 0.5f)
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** key はすぐ中の子の id だけを見る（孫の id は指せない）。 */
    @Test
    fun aGrandchildIdIsNotAKey() {
        val content = """{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[
            {"type":"column","id":"c","children":[{"type":"text","id":"g","props":{"text":"孫","height":60}}]}
        ]}"""
        render(content, listOf("孫へ" to """[{"type":"scrollTo","target":"s","key":"g"}]"""))
        tap("孫へ")
        assertEquals(listOf("actionNotHandled@body.children.0.children.0.onTap.0"), issues.map { it.key })
    }

    @Test
    fun aHorizontalListMovesToTheRightEnd() {
        render(list(axis = "horizontal"), listOf("右へ" to """{"type":"scrollTo","target":"l","to":"bottom","animated":false}"""))
        tap("右へ")
        assertEquals(320f - 60f, left("項目 49"), 0.5f)
    }

    /** padding のある list: key の項目は、前の余白を枠の外へ出して枠の上端に合わせる（SwiftUI と同じ）。先頭へ戻ると余白も戻る。 */
    @Test
    fun aPaddedListPutsTheKeyedItemAtTheTop() {
        render(
            list(padding = 20),
            listOf(
                "30 へ" to """{"type":"scrollTo","target":"l","key":30,"animated":false}""",
                "上へ" to """{"type":"scrollTo","target":"l","to":"top","animated":false}""",
            ),
        )
        val start = top("項目 0")
        tap("30 へ")
        assertEquals(start - 20f, top("項目 30"), 0.5f)
        tap("上へ")
        assertEquals(start, top("項目 0"), 0.5f)
    }

    /** 見出し（高さ 40）で 20 項目ずつに区切った、高さ 60 の項目 60 個の、id が l の list（キーは id。項目 0 から 59）。 */
    private fun sectionedList(): String {
        val items = (0 until 60).joinToString(",") { """{"id":$it,"g":"節 が${it / 20}"}""" }
        return """{"type":"list","id":"l","props":{"items":[$items],"key":"id","section":"g","width":"fill","height":"fill"},
            "sectionHeader":{"type":"text","props":{"text":"${'$'}{item.g}","height":40,"width":"fill","background":"#FFFFFF"}},
            "template":{"type":"text","props":{"text":"項目 ${'$'}{item.id}","height":60,"width":60}}}"""
    }

    /**
     * 見出しのある list: 動きを付けても（既定）、`to: top` は最初の見出しを含む並びの先頭へ戻る（仕様 9 節・14.1 節）。
     * 最初のかたまりの途中（最初の見出しが貼り付いている）からと、2 つ目のかたまりの途中から。
     */
    @Test
    fun anAnimatedScrollToTopReachesTheTopOfASectionedList() {
        render(
            sectionedList(),
            listOf(
                "8 へ" to """{"type":"scrollTo","target":"l","key":8,"animated":false}""",
                "24 へ" to """{"type":"scrollTo","target":"l","key":24,"animated":false}""",
                "上へ" to """{"type":"scrollTo","target":"l","to":"top"}""",
            ),
        )
        val start = top("項目 0")
        for (from in listOf("8 へ", "24 へ")) {
            tap(from)
            assertTrue("$from: 動いていない", !shown("項目 0"))
            tap("上へ")
            assertTrue("$from: 先頭に戻っていない", shown("項目 0"))
            assertEquals(start, top("項目 0"), 0.5f)
        }
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /**
     * 先頭の子が貼り付く scroll: 動きを付けても（既定）、`to: top` は先頭に着く（描いていない子の高さの見積もりが外れても、
     * 終わりに残りを合わせる。貼り付いた子は本当の位置に描いていないので、着いたかどうかをその位置で決めない）。
     */
    @Test
    fun anAnimatedScrollToTopReachesTheTopOfAScrollWithAPinnedFirstChild() {
        // 貼り付く見出し 50・高い行 300 × 3・低い行 40 × 40。
        val rows = (1..43).joinToString("") { """,{"type":"text","id":"c$it","props":{"text":"行 $it","height":${if (it <= 3) 300 else 40},"width":60}}""" }
        val content = """{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[
            {"type":"text","sticky":true,"props":{"text":"見出し🍰","height":50,"width":"fill","background":"#FFFFFF"}}$rows
        ]}"""
        render(
            content,
            listOf(
                "34 へ" to """{"type":"scrollTo","target":"s","key":"c34","animated":false}""",
                "上へ" to """{"type":"scrollTo","target":"s","to":"top"}""",
            ),
        )
        val start = top("行 1")
        tap("34 へ")
        assertTrue("動いていない", !shown("行 1"))
        tap("上へ")
        assertTrue("先頭に着いていない", shown("行 1"))
        assertEquals(start, top("行 1"), 0.5f)
    }

    /**
     * 貼り付く子そのものへ: 動きを付けても（既定）、見出しが上端に来て、かたまりの最初の子がその直下に来る
     * （仕様 9 節。見積もりが行き過ぎて、その見出しが貼り付いた所で終わっても、残りを合わせる）。
     */
    @Test
    fun anAnimatedScrollToAStickyChildLandsOnIt() {
        // 高い行 150 × 2・低い行 20 × 8・貼り付く見出し 50（10 番目。id は h）・行 100 × 30。
        val children = (0..40).joinToString(",") {
            val height = when {
                it < 2 -> 150
                it < 10 -> 20
                else -> 100
            }
            if (it == 10) {
                """{"type":"text","id":"h","sticky":true,"props":{"text":"見出し🍰","height":50,"width":"fill","background":"#FFFFFF"}}"""
            } else {
                """{"type":"text","props":{"text":"行 $it","height":$height,"width":60}}"""
            }
        }
        val content = """{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[$children]}"""
        render(content, listOf("見出しへ" to """{"type":"scrollTo","target":"s","key":"h"}"""))
        val start = top("行 0")
        tap("見出しへ")
        assertEquals(start, top("見出し🍰"), 0.5f)
        assertTrue("見出しの直下に、かたまりの最初の子が来ていない", shown("行 11"))
        assertEquals(start + 50f, top("行 11"), 0.5f)
    }

    /**
     * 見えている子が 1 つだけ（枠より高い子）の縦の scroll でも、次の子へ動きを付けて動かす（描いている項目どうしの
     * 位置の差が無くても、その項目の大きさから次の子までの距離が分かる）。途中のコマで行き先の手前にいて、終わりに上端に着く。
     */
    @Test
    fun anAnimatedScrollFromASingleTallChildMovesGradually() {
        val content = """{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[
            {"type":"column","props":{"height":400,"width":"fill"},"children":[{"type":"text","props":{"text":"大きなかたまり"}}]},
            {"type":"text","id":"n","props":{"text":"次🍰","height":60,"width":60}},
            {"type":"column","props":{"height":400,"width":"fill"},"children":[{"type":"text","props":{"text":"その次"}}]}
        ]}"""
        // 最後にも大きな子を置き、次🍰が上端まで来られるようにする（末尾で止まらない）。
        render(content, listOf("次へ" to """{"type":"scrollTo","target":"s","key":"n"}"""))
        val start = top("大きなかたまり")
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("次へ").performClick()
        // 決まった時間ではなく、コマを進めながら「大きなかたまりが動き始めたが、まだ見えている」コマを探す（動きを付けずに合わせると、
        // 次のコマでかたまりは丸ごと枠の外へ出る）。動きは 500 ミリ秒なので、60 コマ（約 1 秒）あれば終わる。
        var middle: Float? = null
        repeat(60) {
            if (middle != null) return@repeat
            rule.mainClock.advanceTimeByFrame()
            if (shown("大きなかたまり")) top("大きなかたまり").takeIf { it < start - 1f }?.let { middle = it }
        }
        assertTrue("動きの途中のコマが無い（動かずに跳んだ）", middle != null)
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        assertEquals(start, top("次🍰"), 0.5f)
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /**
     * 上に大きな子（写真など）があり、行き先がまだ描かれていない縦の scroll でも、行き先を通り過ぎてから跳ね戻らない（
     * 大きな子の大きさで間の子を見積もると遠すぎ、下の段まで行き過ぎていた）。行き先が描かれた後のどのコマでも、行き先は止まる
     * 位置（上端）より上へ行かない。
     */
    @Test
    fun anAnimatedScrollPastATallChildDoesNotOvershoot() {
        val small = (0 until 8).joinToString(",") { i -> """{"type":"text","id":"c$i","props":{"text":"小 $i","height":60,"width":60}}""" }
        val content = """{"type":"scroll","id":"s","props":{"width":"fill","height":"fill"},"children":[
            {"type":"column","props":{"height":400,"width":"fill"},"children":[{"type":"text","props":{"text":"写真"}}]},
            $small,
            {"type":"column","props":{"height":800,"width":"fill"},"children":[{"type":"text","props":{"text":"下の段"}}]}
        ]}"""
        render(content, listOf("小 5 へ" to """{"type":"scrollTo","target":"s","key":"c5"}"""))
        val start = top("写真")
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("小 5 へ").performClick()
        var seen = false
        var highest = Float.MAX_VALUE
        repeat(60) {
            rule.mainClock.advanceTimeByFrame()
            if (shown("小 5")) {
                seen = true
                highest = minOf(highest, top("小 5"))
            } else {
                assertTrue("行き先が一度描かれた後に枠の外へ出た（行き過ぎた）", !seen)
            }
        }
        assertTrue("行き先が描かれなかった", seen)
        assertTrue("行き先が止まる位置より上へ行った（行き過ぎた）: $highest < $start", highest >= start - 1f)
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
        assertEquals(start, top("小 5"), 0.5f)
        assertEquals(emptyList<String>(), issues.map { it.key })
    }

    /** 描いていない項目までの残りの距離は、間の項目をいちばん小さい描いた項目とみなして見積もる。描いていれば正確な距離。 */
    @Test
    fun theRemainingDistanceIsEstimatedFromTheSmallestDrawnItem() {
        val drawn = listOf(DrawnItem(0, 0, 400), DrawnItem(1, 400, 60))
        assertEquals(400f + 20f, remainingTo(1, 20, drawn, 0)!!, 0.01f)
        // 2 から 4 は描いていない：1 の終わり 460 から、間の 2・3 をそれぞれ 60 と見積もる。
        assertEquals(460f + 2 * 60f, remainingTo(4, 0, drawn, 0)!!, 0.01f)
        // 間隔も足す：1 は 408 から 60、その後ろに間隔 8、間の 2・3 は 60＋8 ずつ。
        assertEquals(408f + 60f + 8f + 2 * 68f, remainingTo(4, 0, listOf(DrawnItem(0, 0, 400), DrawnItem(1, 408, 60)), 8)!!, 0.01f)
        // 前へ戻る：描いている先頭（10 番、位置 -30）から 3 項目前。
        assertEquals(-30f - 3 * 60f, remainingTo(7, 0, listOf(DrawnItem(10, -30, 60), DrawnItem(11, 30, 300)), 0)!!, 0.01f)
        assertEquals(null, remainingTo(3, 0, emptyList(), 0))
    }

    /** 同じ id の並びが 2 つ出ていれば後に出たものを動かし、それが消えたら先のものに戻る。 */
    @Test
    fun theLatestTargetWithTheSameIdIsMoved() {
        val targets = SduiScrollTargets()
        val moved = mutableListOf<String>()
        val first = Any()
        val second = Any()
        targets.register("s", first) { _, _ -> moved += "first"; true }
        targets.register("s", second) { _, _ -> moved += "second"; true }
        val request = SduiScrollRequest("s", SduiScrollRequest.Position.Top, false)
        assertEquals(SduiActionResult.Handled(), targets.scrollNow(request))
        targets.unregister("s", second)
        assertEquals(SduiActionResult.Handled(), targets.scrollNow(request))
        targets.unregister("s", first)
        assertEquals(SduiActionResult.NotHandled, targets.scrollNow(request))
        assertEquals(listOf("second", "first"), moved)
        // id は正規化せずに比べる（NFC の「が」と NFD の「か + U+3099」は別の id）。
        targets.register("か\u3099", first) { _, _ -> true }
        assertEquals(SduiActionResult.NotHandled, targets.scrollNow(request.copy(target = "が")))
        assertEquals(SduiActionResult.Handled(), targets.scrollNow(request.copy(target = "か\u3099")))
    }
}

package io.github.flockstead.sdui.compose

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.platform.AndroidUiDispatcher
import androidx.compose.ui.platform.ComposeView
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiDocument
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import java.time.Duration
import kotlin.coroutines.CoroutineContext

/**
 * `video` のビューとアプリの動画のプロバイダのつなぎ（仕様 13 節）。偽のプロバイダが受け取る [SduiVideoState] を見る。
 *
 * `createComposeRule` は効果の文脈に `InfiniteAnimationPolicy` を置く（スクショのテストと同じく、プロバイダを描かない）ので、
 * ふつうの Activity に `ComposeView` を置いて描き、メインの Looper を 16 ミリ秒ずつ進める。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SduiVideoViewTest {
    /** 上から a（autoplay）・b（autoplay）・c（autoplay でない）。a は env.showA が偽なら描かない。 */
    private val document = SduiDocument.parse(
        """
        {"body":{"type":"column","children":[
          {"type":"video","visible":"${'$'}{env.showA}","props":{"url":"https://example.com/a.mp4","autoplay":true,"width":200,"height":100}},
          {"type":"video","props":{"url":"https://example.com/b.mp4","autoplay":true,"width":200,"height":100}},
          {"type":"video","props":{"url":"https://example.com/c.mp4","width":200,"height":100}}
        ]}}
        """.trimIndent(),
    )

    /** 動画ごと（URL の末尾）の、プロバイダが最後に受け取った様子。 */
    private val states = mutableMapOf<String, SduiVideoState>()
    private val issues = mutableListOf<SduiIssue>()

    /** 今プロバイダが描いている動画（URL の末尾）。 */
    private val drawn = mutableSetOf<String>()
    private var showA by mutableStateOf(true)
    private var screen by mutableStateOf(SduiScreenVisibility.SHOWN)
    private var controller: ActivityController<ComponentActivity>? = null
    private var view: View? = null

    /**
     * ウィンドウの既定の Recomposer は、メインのスレッドで初めに作った Choreographer に結び付いた文脈（`AndroidUiDispatcher` の
     * スレッドごとの値）を使い続ける。Robolectric はテストごとに Choreographer を作り直すので、2 つ目のテストからコマが来ない。
     * テストの前に、その値を捨てて今の Choreographer で作り直させる。
     */
    @Before
    fun forgetTheOldChoreographer() {
        val field = AndroidUiDispatcher::class.java.getDeclaredField("currentThread")
        field.isAccessible = true
        @Suppress("UNCHECKED_CAST")
        val local = field.get(null) as ThreadLocal<CoroutineContext>
        // テストごとに Choreographer が作り直されるので、このテストの Choreographer に結び直す。
        val constructor = AndroidUiDispatcher::class.java.getDeclaredConstructor(Choreographer::class.java, Handler::class.java)
        constructor.isAccessible = true
        val dispatcher = constructor.newInstance(Choreographer.getInstance(), Handler(Looper.getMainLooper()))
        val context = dispatcher + dispatcher.frameClock
        local.set(context)
        // メインスレッドでは AndroidUiDispatcher.Main（初めに作った 1 つ）を使うので、その中身も入れ替える。
        val main = AndroidUiDispatcher::class.java.getDeclaredField("Main\$delegate")
        main.isAccessible = true
        val lazy = main.get(null)
        val value = lazy.javaClass.getDeclaredField("_value")
        value.isAccessible = true
        value.set(lazy, context)
    }

    @After
    fun tearDown() {
        controller?.pause()?.stop()?.destroy()
    }

    /**
     * 上に near、窓よりずっと下に far（どちらも描く。scroll の中の column は遅延しない）。窓の中の near と、高さ [gap] の stack の下の far。長さの上限は 10000 なので、それより大きい [gap] は読めずに
     * stack の高さが無くなり、far も窓に入る（#636 の「20000 で再現」はこれ。描き方の不具合ではない）。
     */
    private fun farDocument(gap: Int = 2000) = SduiDocument.parse(
        """
        {"body":{"type":"scroll","children":[{"type":"column","children":[
          {"type":"video","props":{"url":"https://example.com/near.mp4","width":200,"height":100}},
          {"type":"stack","props":{"width":10,"height":$gap}},
          {"type":"video","props":{"url":"https://example.com/far.mp4","width":200,"height":100}}
        ]}]}}
        """.trimIndent(),
    )

    private fun show(shown: SduiDocument = document) {
        val built = Robolectric.buildActivity(ComponentActivity::class.java).setup()
        controller = built
        val view = ComposeView(built.get()).apply {
            setContent {
                SduiConfiguration(
                    videoProvider = { state ->
                        val name = state.video.url.orEmpty().substringAfterLast('/')
                        states[name] = state
                        DisposableEffect(name) {
                            drawn += name
                            onDispose { drawn -= name }
                        }
                    },
                    issueReporter = { issues += it },
                ) {
                    CompositionLocalProvider(LocalSduiScreenVisibility provides screen) {
                        SduiView(shown, env = JsonValue.Object(mapOf("showA" to JsonValue.Bool(showA))))
                    }
                }
            }
        }
        built.get().setContentView(view)
        this.view = view
    }

    /** 今描いている動画ごとの shouldPlay。描かなくなった動画は除く。 */
    private fun playing(): Map<String, Boolean> =
        states.filterKeys { it in drawn }.mapValues { it.value.shouldPlay }

    /**
     * メインの Looper を 16 ミリ秒ずつ進め、[condition] が満たされるのを待つ。2 秒（125 コマ）で満たされなければ落とす。
     * Robolectric は窓を描かない（`onGloballyPositioned` が来ない）ので、コマごとにビューを画像に描く。
     */
    private fun awaitUntil(what: String, condition: () -> Boolean) {
        repeat(FRAMES) {
            if (condition()) return
            Snapshot.sendApplyNotifications()
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(16))
            view?.takeIf { it.width > 0 && it.height > 0 }?.let { v ->
                v.draw(Canvas(Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)))
            }
        }
        if (!condition()) fail("時間切れ（$what）: ${playing()} prepare=${states.mapValues { it.value.shouldPrepare }} drawn=$drawn")
    }

    @Test
    fun providerReceivesShouldPlayForTheTopVisibleAutoplayVideo() {
        show()
        awaitUntil("a だけを再生する") { playing() == mapOf("a.mp4" to true, "b.mp4" to false, "c.mp4" to false) }
    }

    @Test
    fun goingToTheBackgroundStopsAndComingBackPlaysAgain() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        controller?.pause()?.stop()
        awaitUntil("裏では止める") { playing().values.none { it } }
        controller?.restart()?.resume()
        awaitUntil("前に戻ったら a をまた再生する") { states["a.mp4"]?.shouldPlay == true && states["b.mp4"]?.shouldPlay == false }
    }

    @Test
    fun aScreenOnTopOrAnotherTabStops() {
        show()
        for (away in listOf(SduiScreenVisibility.OVERLAID, SduiScreenVisibility.HIDDEN)) {
            screen = SduiScreenVisibility.SHOWN
            awaitUntil("a を再生する（$away の前）") { states["a.mp4"]?.shouldPlay == true }
            screen = away
            awaitUntil("$away では止める") { playing().values.none { it } }
        }
        screen = SduiScreenVisibility.SHOWN
        awaitUntil("戻ったら a をまた再生する") { states["a.mp4"]?.shouldPlay == true }
    }

    @Test
    fun noLongerDrawingTheVideoHandsPlaybackToTheNextOne() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        showA = false
        // a が描かれなくなった（Removed）ので、b を再生する。a が残っていると、どれも再生しない。
        awaitUntil("b を再生する") { "a.mp4" !in drawn && states["b.mp4"]?.shouldPlay == true }
        assertEquals(false, states["c.mp4"]?.shouldPlay)
    }

    @Test
    fun didFailReportsAndPicksAnotherAutoplayVideo() {
        show()
        awaitUntil("a を再生する") { states["a.mp4"]?.shouldPlay == true }
        states.getValue("a.mp4").didFail("decode error")
        awaitUntil("失敗した a の次に、b を再生する") { states["b.mp4"]?.shouldPlay == true && states["a.mp4"]?.shouldPlay == false }
        assertEquals(listOf(SduiIssue.Code.MEDIA_FAILED to "body.children.0.props.url"), issues.map { it.code to it.location })
        // 失敗した a は、描かなくなるまで再生しない。描き直すと失敗の印が消えるので、b が失敗したら a を再生する
        // （b が見えている間は b を替えない）。
        showA = false
        awaitUntil("a を描かない") { "a.mp4" !in drawn && states["b.mp4"]?.shouldPlay == true }
        showA = true
        awaitUntil("描き直した a を受け取る") { "a.mp4" in drawn && states["a.mp4"]?.shouldPlay == false && states["b.mp4"]?.shouldPlay == true }
        states.getValue("b.mp4").didFail("decode error")
        awaitUntil("描き直した a を再生する") { states["a.mp4"]?.shouldPlay == true && states["b.mp4"]?.shouldPlay == false }
    }

    @Test
    fun onlyVideosOnScreenArePrepared() {
        show(farDocument())
        // 画面の外の far は描くが、読み込ませない。
        awaitUntil("near だけを読み込む") {
            "far.mp4" in drawn && states["near.mp4"]?.shouldPrepare == true && states["far.mp4"]?.shouldPrepare == false
        }
        assertEquals(false, states["far.mp4"]?.shouldPlay)
        assertEquals(emptyList<SduiIssue>(), issues.toList())
    }

    @Test
    fun onlyVideosOnScreenArePreparedInTheTallestScroll() {
        // 長さの上限ちょうどの 10000 の下でも、窓の中の near だけを読み込む（上限を超えた 20000 は読めない値になる）。
        show(farDocument(gap = 10_000))
        awaitUntil("near だけを読み込む（高さ 10000）") {
            "far.mp4" in drawn && states["near.mp4"]?.shouldPrepare == true && states["far.mp4"]?.shouldPrepare == false
        }
        assertEquals(emptyList<SduiIssue>(), issues.toList())
    }

    @Test
    fun aGapOverTheLengthLimitIsReportedAndCollapses() {
        // 上限を 1 つ超えた 10001 は読めない値として報告し、stack は高さを持たない（far も窓に入って読み込む）。
        show(farDocument(gap = 10_001))
        awaitUntil("どちらも読み込む") { states["near.mp4"]?.shouldPrepare == true && states["far.mp4"]?.shouldPrepare == true }
        assertEquals(listOf(SduiIssue.Code.INVALID_PROP), issues.map { it.code }.distinct())
    }

    private companion object {
        const val FRAMES = 125
    }
}

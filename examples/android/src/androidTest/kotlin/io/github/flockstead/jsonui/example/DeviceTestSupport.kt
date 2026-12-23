package io.github.flockstead.jsonui.example

import android.app.Activity
import android.content.res.AssetManager
import android.graphics.Rect
import android.os.SystemClock
import android.util.Log
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.AndroidComposeTestRule
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.performClick
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import org.junit.rules.ExternalResource
import org.junit.rules.RuleChain
import org.junit.rules.Timeout
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.TimeUnit

/**
 * 端末のテストの規則の並び：一番外に 1 テストの時間切れ（既定 4 分）、その内に見本の配信の差し替え、Compose の規則、一番内に [CloseActivityRule]。
 * エミュレータが重いときに止まったテストを待ち続けず、止まった所（スレッドの呼び出しの列）を落ちた理由に出す（#1119）。
 */
internal fun deviceTestRules(compose: AndroidComposeTestRule<*, *>, timeoutMinutes: Long = 4): RuleChain = RuleChain
    .outerRule(Timeout.builder().withTimeout(timeoutMinutes, TimeUnit.MINUTES).withLookingForStuckThread(true).build())
    .around(SampleServerRule())
    .around(compose)
    .around(CloseActivityRule())

/**
 * テストの本体が終わったら、Compose の規則の後片付けより先にアプリの画面を閉じる。
 *
 * Compose の規則は後片付けで主スレッドが空くのを待つ（`waitForIdleSync`）が、見本のアプリの画面（規則が置いた中身でない）は開いたまま描き続けるので、
 * CI の Mac が混んでいると主スレッドが空かずに待ち続けた（2026-12-12。長いページを払ったテストが後片付けで 4 分・48 分止まった）。
 * 先に `finish()` して閉じ切るのを待てば、描くものが無くなって空く。
 */
private class CloseActivityRule : ExternalResource() {
    override fun after() {
        // compose.activity は ActivityScenario.onActivity を通り、主スレッドが空くのを待つ（そこで止まった）。開いている Activity は
        // 主スレッドで一覧を取るだけ（runOnMainSync は空くのを待たない）。
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val open = mutableListOf<Activity>()
        instrumentation.runOnMainSync {
            for (stage in listOf(Stage.CREATED, Stage.STARTED, Stage.RESUMED, Stage.PAUSED, Stage.STOPPED)) {
                open += ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(stage)
            }
            open.forEach { it.finish() }
        }
        val deadline = SystemClock.uptimeMillis() + 15_000
        while (open.any { !it.isDestroyed } && SystemClock.uptimeMillis() < deadline) Thread.sleep(100)
    }
}

/**
 * 端末のテスト（エミュレータ）の下ごしらえ。見本のアプリ（[MainActivity]）を、配信の代わりにエディタの見本
 * （`tools/editor/samples`。テストの APK のアセットに入れる）を返す形で動かす（[downloadOverride]）。
 *
 * - 配信の URL（`…/v1/manifest`・`/apps/<名前>`・`/screens/<名前>`・`/themes/<名前>`・`/theme`・`/components/<名前>`）を見本のファイルで答える。
 *   ほかの URL（商品の画像など）は取れないものとして扱う（アプリは画像の代わりの枠を描く）。ネットワークと配信の中身に頼らない。
 * - 前の回が保存した版を残さない（アプリの files の下の `published`・`images` を消す）。
 * - キーボードの付いたエミュレータでも画面のキーボードを出す（`show_ime_with_hard_keyboard`）。手で確かめていたときと同じ、画面の IME で確かめる。
 *
 * Activity を開く前に効かせるので、`RuleChain` で Compose の規則より外に置く。
 */
class SampleServerRule : ExternalResource() {
    override fun before() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext
        File(app.filesDir, "published").deleteRecursively()
        File(app.filesDir, "images").deleteRecursively()
        val samples = SampleAssets(instrumentation.context.assets)
        downloadOverride = { url -> samples.respond(url) }
        // apksim（#1143）のシステムサービスは作り物で、シェルの命令を受け付けないことがある。キーボードを見ない煙テストは
        // それでも回せるので、ここでは落とさずにログに残す（キーボードのテストは、キーボードが出ないことで赤になる）。
        runCatching { instrumentation.uiAutomation.executeShellCommand("settings put secure show_ime_with_hard_keyboard 1").close() }
            .onFailure { Log.w("JsonUIDevice", "cannot show the on-screen keyboard with a hardware keyboard", it) }
    }

    override fun after() {
        downloadOverride = null
    }
}

/** テストの APK のアセットに入れたエディタの見本。ファイルの名前が画面名・アプリ名（`<アプリ>/<画面>.json`・`<アプリ>.app.json` など）。 */
private class SampleAssets(private val assets: AssetManager) {
    /** 画面名から、アセットの中の場所（`<アプリ>/<画面>.json`）。 */
    private val screens: Map<String, String> =
        assets.list("").orEmpty().flatMap { dir ->
            assets.list(dir).orEmpty().filter { it.endsWith(".json") }.map { it.removeSuffix(".json") to "$dir/$it" }
        }.toMap()

    private val top: Set<String> = assets.list("").orEmpty().toSet()

    fun respond(url: String): ByteArray {
        val prefix = "$PUBLISHED_BASE_URL/"
        if (!url.startsWith(prefix)) throw FileNotFoundException("端末のテストではネットワークから取らない: $url")
        val path = url.removePrefix(prefix)
        val file = when {
            path == "manifest" -> return manifest()
            path == "theme" -> "catalog.theme.json"
            path.startsWith("screens/") -> screens[path.removePrefix("screens/")]
            path.startsWith("apps/") -> "${path.removePrefix("apps/")}.app.json"
            path.startsWith("themes/") -> "${path.removePrefix("themes/")}.theme.json"
            path.startsWith("components/") -> "${path.removePrefix("components/")}.components.json"
            else -> null
        }
        if (file == null || ('/' !in file && file !in top)) throw HttpStatusException(404)
        return try {
            assets.open(file).use { it.readBytes() }
        } catch (e: FileNotFoundException) {
            throw HttpStatusException(404)
        }
    }

    /** 配信の manifest と同じ形（`screens`・`apps`・`components` の名前の表）。 */
    private fun manifest(): ByteArray {
        fun names(suffix: String) = top.filter { it.endsWith(suffix) }.map { it.removeSuffix(suffix) }
        fun table(names: Collection<String>) = names.sorted().joinToString(",", "{", "}") { "\"$it\":{}" }
        return """{"screens":${table(screens.keys)},"apps":${table(names(".app.json"))},"components":${table(names(".components.json"))}}"""
            .toByteArray()
    }
}

/** 窓の端の帯（状態バー・ナビゲーションバー・キーボード）の、画面の上での位置（px）。 */
internal class Bars(activity: Activity) {
    private val insets: WindowInsetsCompat =
        ViewCompat.getRootWindowInsets(activity.window.decorView) ?: throw AssertionError("窓の余白を読めない")
    private val height: Int = activity.window.decorView.height

    /** 状態バーの下端。 */
    val statusBottom: Int = insets.getInsets(WindowInsetsCompat.Type.statusBars()).top

    /** ナビゲーションバー（ジェスチャーの帯・3 ボタン）の上端。 */
    val navigationTop: Int = height - insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom

    /** 画面のキーボードを出しているか。 */
    val imeVisible: Boolean = insets.isVisible(WindowInsetsCompat.Type.ime())

    /** キーボードの上端（出していなければ窓の下端）。 */
    val imeTop: Int = height - insets.getInsets(WindowInsetsCompat.Type.ime()).bottom

    override fun toString() = "statusBottom=$statusBottom navigationTop=$navigationTop imeVisible=$imeVisible imeTop=$imeTop height=$height"
}

/** [condition] が真になるまで待つ（端末の時間で。メインの Looper は本物なので、条件は何を読んでもよい）。 */
internal fun ComposeTestRule.waitFor(what: String, timeoutMillis: Long = 15_000, condition: () -> Boolean) {
    try {
        waitUntil(timeoutMillis) { condition() }
    } catch (e: Throwable) {
        throw AssertionError("$timeoutMillis ms 待っても「$what」にならない。画面にある文字: ${visibleTexts()}", e)
    }
}

/** 落ちたときの手がかり：どの窓かによらず、木にある文字を先頭から 60 個。 */
internal fun ComposeTestRule.visibleTexts(): String = runCatching {
    onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true)
        .fetchSemanticsNodes(atLeastOneRootRequired = false)
        .take(60)
        .joinToString(" | ") { node -> node.config[SemanticsProperties.Text].joinToString("") }
}.getOrElse { "（読めない: $it）" }

/**
 * [matcher] に合うノードが 1 つでも木にあるか（どの窓でも。シートは別の窓に描く）。まとめた木（押せる行・タブはここで文字を持つ）と、
 * まとめない木（入力欄の中の文字など）の両方で探す。
 */
internal fun ComposeTestRule.exists(matcher: SemanticsMatcher): Boolean =
    listOf(false, true).any { unmerged ->
        onAllNodes(matcher, useUnmergedTree = unmerged).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
    }

/** [matcher] に合う最初のノード（[exists] と同じく、まとめた木を先に探す）。 */
internal fun ComposeTestRule.first(matcher: SemanticsMatcher): SemanticsNodeInteraction {
    val merged = onAllNodes(matcher)
    return if (merged.fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()) merged[0] else onAllNodes(matcher, useUnmergedTree = true)[0]
}

/** 入力欄（文字を入れられるノード）で、[placeholder] を文字か中の文字として持つもの。 */
internal fun textField(placeholder: String): SemanticsMatcher =
    hasSetTextAction() and (hasText(placeholder) or hasAnyDescendant(hasText(placeholder)))

/** ノードの、画面の上での範囲（px。親の切り抜きを効かせた、見えている所）。 */
internal fun SemanticsNode.screenRect(): Rect {
    val clipped = boundsInRoot
    val origin = positionOnScreen - positionInRoot
    return Rect(
        (clipped.left + origin.x).toInt(),
        (clipped.top + origin.y).toInt(),
        (clipped.right + origin.x).toInt(),
        (clipped.bottom + origin.y).toInt(),
    )
}

/** 見本の一覧で [name] の行を押して開く。 */
internal fun openSample(compose: ComposeTestRule, name: String) {
    val row = hasText(name) and hasClickAction()
    compose.waitFor("見本の一覧の「$name」が出る") { compose.exists(row) }
    compose.first(row).performClick()
}

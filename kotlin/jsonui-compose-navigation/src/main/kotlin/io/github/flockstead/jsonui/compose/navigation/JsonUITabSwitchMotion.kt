package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue

/**
 * タブを切り替えるときの、ある瞬間の見え方（仕様 18 節の `tabTransition`）。
 *
 * @property leavingId 薄れていく前のタブの id（置かないなら `null`）。
 * @property leavingAlpha 前のタブの不透明度。
 * @property leavingScale 前のタブの大きさ（浮かび上がる途中で切り替えたときは、そのときの大きさのまま薄れる）。
 * @property enteringAlpha 選んだタブの不透明度。
 * @property enteringScale 選んだタブの大きさ（1 が等倍）。
 */
internal data class TabSwitchFrame(
    val leavingId: String?,
    val leavingAlpha: Float,
    val leavingScale: Float,
    val enteringAlpha: Float,
    val enteringScale: Float,
) {
    companion object {
        /** 動いていないとき（選んだタブだけを等倍で描く）。 */
        val SETTLED = TabSwitchFrame(null, 0f, 1f, 1f, 1f)
    }
}

/**
 * 1 回の切り替えの始まり。前のタブ [leavingId] を [leavingAlpha]・[leavingScale] から薄れさせ、進み具合 [progress] から動かす。
 */
internal data class TabSwitchStart(
    val leavingId: String?,
    val leavingAlpha: Float,
    val leavingScale: Float,
    val progress: Float,
) {
    companion object {
        /** 止まっているタブ [from] からの切り替え。 */
        fun from(from: String): TabSwitchStart = TabSwitchStart(from, 1f, 1f, 0f)
    }
}

/** 前のタブが薄れ終える進み具合（0〜1）。 */
internal val FADE_THROUGH_SPLIT: Float = FADE_OUT_MILLIS.toFloat() / FADE_THROUGH_MILLIS

/**
 * 今の見え方 [now]（選んでいたのは [shown]）から [next] へ切り替えるときの始まり。動いている途中で押されても、
 * そのとき描いていたものから続ける（見えていなかったタブを急に出さない）。
 *
 * - 前のタブが薄れている途中（選んでいたタブはまだ出ていない）: その前のタブを、今の不透明度から薄れさせ続ける。
 *   ただし [next] がその薄れている前のタブなら、前のタブを置かずに浮かび上がりから始める（a → b → a と素早く戻ったとき）。
 * - それ以外（止まっている・選んでいたタブが浮かび上がる途中）: 選んでいたタブを、今の不透明度と大きさから薄れさせる。
 */
internal fun tabSwitchStart(now: TabSwitchFrame, shown: String, next: String): TabSwitchStart {
    val fading = now.leavingId
    return when {
        fading != null && fading == next -> TabSwitchStart(null, 0f, 1f, FADE_THROUGH_SPLIT)
        fading != null -> TabSwitchStart(fading, now.leavingAlpha, now.leavingScale, 0f)
        else -> TabSwitchStart(shown, now.enteringAlpha, now.enteringScale, 0f)
    }
}

/**
 * Material の「フェードスルー」の、[start] から始めて進み具合 [progress]（0〜1。時間に比例）での見え方。
 *
 * 全体 [FADE_THROUGH_MILLIS] のうち、はじめの [FADE_OUT_MILLIS] で前のタブが加速しながら薄れて消え（FastOutLinearIn）、
 * 残りで選んだタブが減速しながら浮かび上がる（LinearOutSlowIn。不透明度 0→1、大きさ [FADE_THROUGH_INITIAL_SCALE]→1）。
 * 範囲の外の [progress] は 0〜1 に丸める（NaN は動き終えたものとみなす）。
 */
internal fun fadeThroughFrame(start: TabSwitchStart, progress: Float): TabSwitchFrame {
    val t = if (progress.isNaN()) 1f else progress.coerceIn(0f, 1f)
    val split = FADE_THROUGH_SPLIT
    val out = if (t >= split) 1f else FastOutLinearInEasing.transform(t / split)
    val enter = if (t <= split) 0f else LinearOutSlowInEasing.transform((t - split) / (1f - split))
    return TabSwitchFrame(
        leavingId = start.leavingId?.takeIf { t < split },
        leavingAlpha = if (t < split) start.leavingAlpha * (1f - out) else 0f,
        leavingScale = start.leavingScale,
        enteringAlpha = enter,
        enteringScale = FADE_THROUGH_INITIAL_SCALE + (1f - FADE_THROUGH_INITIAL_SCALE) * enter,
    )
}

/** タブの切り替えの動き。[frame] は置くとき（測るとき・層を描くとき）に読む（読んだ所だけが毎フレーム動き直す）。 */
internal class TabSwitchMotion(
    initial: String,
) {
    internal val progress = Animatable(1f)

    /** 動きを始めた（[LaunchedEffect] が受け取った）選んだタブ。 */
    internal var shown by mutableStateOf(initial)

    /** 今の切り替えの始まり（一度も切り替えていなければ `null`）。 */
    internal var start by mutableStateOf<TabSwitchStart?>(null)

    /** 動きを始めた後の、今の見え方。 */
    internal fun current(): TabSwitchFrame {
        val s = start ?: return TabSwitchFrame.SETTLED
        val p = progress.value
        return if (p >= 1f) TabSwitchFrame.SETTLED else fadeThroughFrame(s, p)
    }

    /** 今選んでいるタブが [selected] のときの見え方。[enabled] でなければ（`tabTransition` が `none`）動かさない。 */
    fun frame(selected: String, enabled: Boolean): TabSwitchFrame {
        if (!enabled) return TabSwitchFrame.SETTLED
        // 選んだタブが変わってから動きを始めるまでの 1 フレームも、始まりの見え方で描く（選んだタブを先に出してちらつかせない）。
        if (selected != shown) {
            val s = tabSwitchStart(current(), shown, selected)
            return fadeThroughFrame(s, s.progress)
        }
        return current()
    }

    /** [selected] への切り替えを始める（[enabled] でなければ、すぐ終える）。 */
    suspend fun switchTo(selected: String, enabled: Boolean) {
        if (shown == selected) return
        if (!enabled) {
            shown = selected
            start = null
            progress.snapTo(1f)
            return
        }
        // 前の動きは、この効果が始まる前に止まっている（前の LaunchedEffect は打ち切られ、snapTo も前の動きを止める）。
        val s = tabSwitchStart(current(), shown, selected)
        start = s
        shown = selected
        progress.snapTo(s.progress)
        val remaining = ((1f - s.progress) * FADE_THROUGH_MILLIS).toInt().coerceAtLeast(0)
        progress.animateTo(1f, tween(remaining, easing = LinearEasing))
    }
}

/**
 * タブの切り替えの動きを覚える。[selectedId] が変わるたびにフェードスルーを動かす（途中で別のタブを選んだら、
 * そのとき描いていたものから動き直す。[tabSwitchStart]）。[shape] が変わったら（タブの並びが変わったら）動きを捨てる。
 * 端末の設定でアニメーションを切っていれば、Compose の動きと同じく、すぐ終わる。
 */
@Composable
internal fun rememberTabSwitchMotion(shape: String, selectedId: String, enabled: Boolean): TabSwitchMotion {
    val motion = remember(shape) { TabSwitchMotion(selectedId) }
    LaunchedEffect(motion, selectedId) { motion.switchTo(selectedId, enabled) }
    return motion
}

/** フェードスルー全体の長さ（Material の motionDurationMedium2 相当）。 */
internal const val FADE_THROUGH_MILLIS = 300

/** 前のタブが薄れて消えるまで。 */
internal const val FADE_OUT_MILLIS = 90

/** 選んだタブが浮かび上がり始めるときの大きさ。 */
internal const val FADE_THROUGH_INITIAL_SCALE = 0.92f

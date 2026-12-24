package io.github.flockstead.sdui.compose

import android.os.SystemClock
import android.provider.Settings
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.platform.InfiniteAnimationPolicy
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiConfettiShape

/**
 * `confetti`（紙吹雪を一度だけ舞わせる。仕様 13 節）。各片の位置・向き・色はコアの [SduiComponent.Confetti.pieces] が決める（SwiftUI と同じ）。
 *
 * - 大きさは `width`・`height`・`aspectRatio` で決める（どれも無い向きは 0。SwiftUI と同じ）。枠の外へ出た片は切る。
 *   [sizedWidth]・[sizedHeight] は、その向きを共通のスタイルで決めているか。
 * - 最初に出たときと、`trigger` が変わったときに、`delay` を待ってから舞わせる。同じ画面に戻っただけでは舞わせ直さない
 *   （舞わせた `trigger` と時刻を画面の状態として残す。途中で離れて戻ったときは、舞い始めからの時間の位置から続ける）。
 *   終わったら描き直しを止める。
 * - 押す操作は通す（`Canvas` は押す操作を受けない）。読み上げでは読まない。
 * - 端末の「アニメーションを削除」（アニメーションの速度が 0）では舞わせない。無限のアニメーションを止める UI のテスト
 *   （[InfiniteAnimationPolicy] のある所）では、[SduiComponent.Confetti.STILL_MILLISECONDS] の時刻の絵で止める（iOS の見本のスクショのテストと同じ）。
 * - 時刻は描く段（draw）でだけ読む（毎フレームの組み立て直しを起こさない）。
 */
@Composable
internal fun SduiConfettiView(confetti: SduiComponent.Confetti, sizedWidth: Boolean, sizedHeight: Boolean, modifier: Modifier) {
    val context = LocalContext.current
    val reduceMotion = remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    // 舞わせた `trigger` と舞わせ始めた時刻は、画面の状態として残す（戻っただけでは舞わせ直さず、途中なら続きから描く。SwiftUI と同じ）。
    // 大きな値をそのまま残さないよう、長い `trigger` はハッシュと長さで持つ（同じハッシュの別の値は、変わっていないとみなす）。
    val trigger = confetti.trigger.canonicalJson.let { if (it.length <= MAX_SAVED_TRIGGER) it else "#${it.hashCode()}:${it.length}" }
    var playedTrigger by rememberSaveable { mutableStateOf<String?>(null) }
    var startedAt by rememberSaveable { mutableLongStateOf(0L) }
    // 舞い始めてからのミリ秒（`delay` を引いた後）。負は何も描かない。
    val elapsed = remember { mutableDoubleStateOf(-1.0) }
    var still by remember { mutableStateOf(false) }
    // 大きさを測るだけの写し（firstFit）は描かないので、舞わせない。
    if (!reduceMotion && !LocalSduiMeasureOnly.current) {
        LaunchedEffect(trigger) {
            if (coroutineContext[InfiniteAnimationPolicy] != null) {
                still = true
                return@LaunchedEffect
            }
            if (playedTrigger != trigger) {
                playedTrigger = trigger
                startedAt = SystemClock.uptimeMillis()
                elapsed.doubleValue = -1.0
            }
            val total = confetti.delay + confetti.duration
            while (true) {
                val ms = withFrameNanos { (SystemClock.uptimeMillis() - startedAt).toDouble() }
                if (ms >= total) break
                elapsed.doubleValue = ms - confetti.delay
            }
            elapsed.doubleValue = -1.0
        }
    }
    // 共通のスタイルの大きさは、枠を決めたあと中身を中身の大きさ（wrapContentSize）で置く。Canvas は中身の大きさが 0 なので、
    // 指定のある向きは枠いっぱいに広げる（広げないと 0×0 になって何も描かない。skeleton と同じ）。
    val area = modifier
        .then(if (sizedWidth) Modifier.fillMaxWidth() else Modifier)
        .then(if (sizedHeight) Modifier.fillMaxHeight() else Modifier)
    Canvas(area.clipToBounds().clearAndSetSemantics { }) {
        val ms = if (still) SduiComponent.Confetti.STILL_MILLISECONDS else elapsed.doubleValue
        if (reduceMotion || ms < 0) return@Canvas
        val d = density
        for (piece in confetti.pieces(ms, (size.width / d).toDouble(), (size.height / d).toDouble())) {
            val w = (piece.width * d).toFloat()
            val h = (piece.height * d).toFloat()
            // 中心へ動かして回し、縦を縮めて（裏返る見かけ）塗る。回す向き・縮める順は SwiftUI と同じ。
            withTransform({
                translate((piece.x * d).toFloat(), (piece.y * d).toFloat())
                rotate(Math.toDegrees(piece.rotation).toFloat(), pivot = Offset.Zero)
                scale(1f, piece.squash.toFloat(), pivot = Offset.Zero)
            }) {
                val topLeft = Offset(-w / 2, -h / 2)
                if (piece.shape == SduiConfettiShape.CIRCLE) {
                    drawOval(piece.color.compose, topLeft, Size(w, h))
                } else {
                    drawRect(piece.color.compose, topLeft, Size(w, h))
                }
            }
        }
    }
}

/** 画面の状態に残す `trigger` の文字列の長さの上限（これより長いものはハッシュと長さで持つ）。 */
private const val MAX_SAVED_TRIGGER = 256

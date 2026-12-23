package io.github.flockstead.jsonui.compose

import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.InfiniteAnimationPolicy
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.component.JsonUIComponent
import io.github.flockstead.jsonui.core.component.JsonUIImageFrame
import io.github.flockstead.jsonui.core.component.JsonUIVideoPlayback

/**
 * `image`・`video` の枠（仕様 13 節）。大きさは JSON だけで決め（[JsonUIImageFrame]。決まらない向きは 0）、中身の大きさでは
 * 広げない。中身は枠いっぱいに広げ、枠の外は切り抜く。
 */
@Composable
internal fun JsonUIMediaFrame(frame: JsonUIImageFrame, modifier: Modifier, content: @Composable BoxScope.() -> Unit) {
    val axes = Modifier
        .then(if (frame.zeroWidth) Modifier.width(0.dp) else Modifier)
        .then(if (frame.zeroHeight) Modifier.height(0.dp) else Modifier)
    Box(modifier.then(axes)) {
        Box(Modifier.fillMaxSize().clipToBounds(), content = content)
    }
}

/**
 * アプリの動画のプロバイダに渡す、1 本の `video` の今の様子と、知らせる先（仕様 13 節。Swift の `JsonUIVideoState` と同じ）。
 *
 * [shouldPlay] が真の間だけ再生し、偽なら一時停止する（どれを再生するかはライブラリが画面ごとに決める）。[shouldPrepare] が偽の間は
 * 読み込み（取得・デコーダの用意）を始めず、読み込んだものは手放す（画面の外の動画。真になってから読み込む。#618）。
 * 利用者が再生の操作で再生・一時停止したら [userDidPlay]・[userDidPause]、最後まで再生したら（`loop` でないとき）[didEnd]、
 * 取得・再生に失敗したら [didFail] を呼ぶ（失敗は `mediaFailed` として報告し、`poster` を出し続ける。その動画は描かなくなるまで
 * 再生しない）。メインスレッドから呼ぶ。作るのはライブラリだけ（項目を足しても壊れないように、生成は公開しない）。
 */
public class JsonUIVideoState internal constructor(
    /** 描く動画の `props`。 */
    public val video: JsonUIComponent.Video,
    /** 今再生するか。 */
    public val shouldPlay: Boolean,
    /** 今読み込んでおいてよいか（偽なら読み込みを始めず、読み込んだものは手放す。[shouldPlay] が真なら必ず真）。 */
    public val shouldPrepare: Boolean,
    /** 利用者が再生の操作で再生した。 */
    public val userDidPlay: () -> Unit = {},
    /** 利用者が再生の操作で一時停止した。 */
    public val userDidPause: () -> Unit = {},
    /** 最後まで再生した（`loop` の動画は呼ばない）。 */
    public val didEnd: () -> Unit = {},
    /** 取得・再生に失敗した。`message` は報告に載せる説明。 */
    public val didFail: (message: String) -> Unit = {},
)

/**
 * 画面ごとの、どの `video` を再生するかの持ち主（判定はコアの [JsonUIVideoPlayback]）。[playing] が変わると動画を描き直す。
 *
 * 見え方（[JsonUIVideoPlayback.Event.Visible]）は動画ごとに配置のたびに届き、同じコマの中の順は決まらない。届いた順で選ぶと、
 * 同時に現れた動画のどれを再生するかが順で変わるので、同じコマの見え方はためておき、コマの終わり（メインの Looper の次の番）に
 * まとめて（[JsonUIVideoPlayback.Event.Batch]）渡す。ほかの出来事は、ためた見え方を先に渡してから渡す。
 */
internal class JsonUIVideoCoordinator(
    /** ためた見え方を渡す番を予約する（`null` ならメインの Looper の次の番）。 */
    private val post: ((Runnable) -> Unit)? = null,
) {
    // 初めて見え方が届いたときに作る（動画の無い画面・Looper の無いテストでは作らない）。
    private val handler by lazy { Handler(Looper.getMainLooper()) }
    private var playback = JsonUIVideoPlayback().next(JsonUIVideoPlayback.Event.Active(false))
    private val state = mutableStateOf<String?>(null)
    private val preparedState = mutableStateOf<Set<String>>(emptySet())

    /**
     * このコマに届いた見え方（同じ動画は最後のものだけ。コマの途中の揺れは拾わない）。並び順に意味は無い（まとめの中の見え方は
     * 選ぶ順に効かない。Swift は消して末尾に足し、こちらは最初の位置のまま値を替える）。
     */
    private val pending = LinkedHashMap<String, JsonUIVideoPlayback.Event.Visible>()
    private val flushPending = Runnable { flush() }

    /** 再生する動画の id（Compose の状態として読む）。 */
    val playing: String? get() = state.value

    /** 読み込んでおいてよい動画の id（Compose の状態として読む。コアの [JsonUIVideoPlayback.prepared]）。 */
    val prepared: Set<String> get() = preparedState.value

    fun send(event: JsonUIVideoPlayback.Event) {
        if (event is JsonUIVideoPlayback.Event.Visible) {
            if (pending.isEmpty()) {
                val post = post
                if (post != null) post(flushPending) else handler.post(flushPending)
            }
            pending[event.id] = event
            return
        }
        flush()
        apply(event)
    }

    /** ためた見え方をまとめて渡す。 */
    private fun flush() {
        if (pending.isEmpty()) return
        // 先に渡したので、予約した番は要らない（差し込まれた post の番は取り消せないが、ためた物が無ければ何もしない）。
        if (post == null) handler.removeCallbacks(flushPending)
        val batch = JsonUIVideoPlayback.Event.Batch(pending.values.toList())
        pending.clear()
        apply(batch)
    }

    private fun apply(event: JsonUIVideoPlayback.Event) {
        playback = playback.next(event)
        // 同じなら書かない（見え方はスクロールのたびに届くので、そのたびに描き直さない）。
        if (playback.playing != state.value) state.value = playback.playing
        val prepared = playback.prepared.toSet()
        if (prepared != preparedState.value) preparedState.value = prepared
    }

    /** 画面が出ていてアプリが前面にいるか（STARTED の間）。 */
    fun setActive(active: Boolean) = send(JsonUIVideoPlayback.Event.Active(active))
}

/**
 * `video`（仕様 13 節）。`poster` を `contentMode` で出し（無ければ黒）、その上にアプリの動画のプロバイダを重ねる。
 * プロバイダが無い・スクショのテスト（時計を止めた所。[InfiniteAnimationPolicy] のある所）では、`poster` だけを出す。
 * 見えている割合（枠のうち窓に見えている面積の割合）を画面の [JsonUIVideoCoordinator] に知らせ、再生する 1 本を決めてもらう。
 */
@Composable
internal fun JsonUIVideoView(
    video: JsonUIComponent.Video,
    id: String,
    urlLocation: String,
    imageProvider: JsonUIImageProvider?,
    videoProvider: JsonUIVideoProvider?,
    videos: JsonUIVideoCoordinator,
    report: JsonUIIssueReporter?,
) {
    val alt = video.alt
    // 時計を止めた所（スクショのテスト）では再生しない。分かるまでは描かない（最初の一コマにプレーヤーを作らない）。
    var still by remember { mutableStateOf(true) }
    LaunchedEffect(Unit) { still = coroutineContext[InfiniteAnimationPolicy] != null }
    val plays = videoProvider != null && video.url != null && !still
    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .then(
                if (alt != null) {
                    Modifier.semantics { contentDescription = alt }
                } else if (!plays) {
                    // alt が無く、再生の操作も無い動画は読み上げない（仕様 13 節）。
                    Modifier.clearAndSetSemantics {}
                } else {
                    Modifier
                },
            ),
    ) {
        video.poster?.let { poster ->
            val image = JsonUIComponent.Image(poster, video.contentMode, null)
            if (imageProvider != null) imageProvider(image) else JsonUIImagePlaceholder(image)
        }
        if (plays && videoProvider != null) {
            val density = LocalDensity.current.density
            val window = LocalWindowInfo.current.containerSize
            val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
            DisposableEffect(videos, id) { onDispose { videos.send(JsonUIVideoPlayback.Event.Removed(id)) } }
            // 知らせる関数は動画ごとに 1 度だけ作る（作り直すとプロバイダが毎回描き直される）。
            val userDidPlay = remember(videos, id) { { videos.send(JsonUIVideoPlayback.Event.Play(id)) } }
            val userDidPause = remember(videos, id) { { videos.send(JsonUIVideoPlayback.Event.Pause(id)) } }
            val didEnd = remember(videos, id) { { videos.send(JsonUIVideoPlayback.Event.Ended(id)) } }
            val didFail = remember(videos, id, report, urlLocation) {
                { message: String ->
                    report?.invoke(JsonUIIssue(JsonUIIssue.Code.MEDIA_FAILED, urlLocation, message))
                    videos.send(JsonUIVideoPlayback.Event.Failed(id))
                }
            }
            val state = JsonUIVideoState(video, videos.playing == id, id in videos.prepared, userDidPlay, userDidPause, didEnd, didFail)
            Box(
                Modifier.fillMaxSize().onGloballyPositioned { coordinates ->
                    // 窓の中の位置と大きさから、窓に見えている割合を出す（計算はコア。中の scroll の切り抜きは見ない。iOS と同じ）。
                    // 位置と大きさは px なので、pt / dp にそろえて渡す。
                    val position = coordinates.positionInWindow()
                    val frame = JsonUIVideoPlayback.Rect(
                        (position.x / density).toDouble(),
                        (position.y / density).toDouble(),
                        (coordinates.size.width / density).toDouble(),
                        (coordinates.size.height / density).toDouble(),
                    )
                    val bounds = JsonUIVideoPlayback.Rect(0.0, 0.0, (window.width / density).toDouble(), (window.height / density).toDouble())
                    videos.send(JsonUIVideoPlayback.visible(id, frame, bounds, rtl, video.autoplay))
                },
            ) { videoProvider(state) }
        }
    }
}

/**
 * `imageProvider` が無いときの `image`。画像は取得せず、`alt` を読み上げのラベルにした空の枠を描く（大きさは囲む側が決める）。
 */
@Composable
internal fun JsonUIImagePlaceholder(image: JsonUIComponent.Image) {
    val alt = image.alt
    Box(
        Modifier
            .fillMaxSize()
            .background(PLACEHOLDER_COLOR)
            .then(
                if (alt != null) {
                    Modifier.semantics {
                        contentDescription = alt
                        role = Role.Image
                    }
                } else {
                    // alt が無い画像は飾りとして読み上げない（仕様 13 節）。
                    Modifier.clearAndSetSemantics {}
                },
            ),
    )
}

private val PLACEHOLDER_COLOR = Color.Gray.copy(alpha = 0.15f)

package io.github.flockstead.sdui.example

import android.animation.ValueAnimator
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.drawable.AnimatedImageDrawable
import android.os.Build
import android.util.Log
import android.util.LruCache
import android.widget.ImageView
import androidx.annotation.RequiresApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import io.github.flockstead.sdui.compose.svg.SduiSvg
import io.github.flockstead.sdui.core.component.SduiComponent
import io.github.flockstead.sdui.core.component.SduiContentMode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.nio.ByteBuffer

/** 取得した画像を残す数（サンプルなので小さく持つ）。 */
private val images = LruCache<String, Bitmap>(32)

/** 取得する画像の長辺の上限（大きい写真で端末のメモリを使い切らないよう、読み込むときに縮める）。 */
private const val MAX_SIDE = 1024

/** 読み込んだ画像。動く画像（GIF・アニメーション WebP）は、コマを持ったまま [Animated] にする。 */
private sealed interface Loaded {
    data class Still(val bitmap: Bitmap) : Loaded

    /**
     * 動く画像。1 つの `ImageView` にだけ付ける（Drawable は描き直しの相手を 1 つしか持てない）ので、覚えて使い回さない。
     * 一覧で画面の外に出て戻ると、コマを読み直す（バイト列は [PublishedCache] が端末に持つので、取り直しはしない）。
     */
    data class Animated(val drawable: AnimatedImageDrawable) : Loaded
}

/**
 * sdui-json-native の `image` を描く、サンプルの画像ローダー（ライブラリは画像を取得しない。本物のアプリでは Coil などを使う）。
 * 取得できるまで・取得できなかったときは何も描かない（失敗はログに残す）。
 *
 * SVG は `sdui-json-native-compose-svg` の [SduiSvg] で、画面の密度に合わせて描く（中身で見分ける。拡張子は見ない）。
 *
 * 動く画像（GIF・アニメーション WebP）は、Android 9（API 28）以上で、ファイルに書かれた回数だけ繰り返し再生する（それより前は 1 コマ目。
 * iOS のサンプルと同じく、繰り返し回数はファイルに従う）。
 * 端末の「アニメーションを削除」が有効なときは再生せず 1 コマ目で止め、アプリが裏にいる間・画面から外れた後は止める。
 */
@Composable
fun SampleImage(image: SduiComponent.Image) {
    val url = image.url ?: return
    val context = LocalContext.current
    val density = LocalDensity.current.density
    var loaded by remember(url) { mutableStateOf(images.get(url)?.let { Loaded.Still(it) } as Loaded?) }
    LaunchedEffect(url) {
        if (loaded != null) return@LaunchedEffect
        try {
            val decoded = withContext(Dispatchers.IO) { decode(PublishedCache.imageBytes(context, url), density) }
            if (decoded == null) {
                Log.w("SduiNative", "cannot decode image: $url")
            } else {
                if (decoded is Loaded.Still) images.put(url, decoded.bitmap)
                loaded = decoded
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("SduiNative", "cannot load image: $url", e)
        }
    }
    val fill = image.contentMode == SduiContentMode.FILL
    when (val current = loaded) {
        null -> {}
        is Loaded.Still ->
            Image(
                bitmap = current.bitmap.asImageBitmap(),
                contentDescription = image.alt,
                modifier = Modifier.fillMaxSize(),
                contentScale = if (fill) ContentScale.Crop else ContentScale.Fit,
            )
        is Loaded.Animated ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) AnimatedImage(current.drawable, fill, image.alt)
    }
}

/** 動く画像を `ImageView` で描き、アプリが前にいて、端末がアニメーションを許す間だけ再生する。 */
@RequiresApi(Build.VERSION_CODES.P)
@Composable
private fun AnimatedImage(
    drawable: AnimatedImageDrawable,
    fill: Boolean,
    alt: String?,
) {
    // アプリが前にいる（STARTED）間だけ再生する。「アニメーションを削除」（開発者向けオプションのアニメーターの長さ 0 も）なら
    // 再生しない。1 コマ目のまま描く。
    LifecycleStartEffect(drawable) {
        if (ValueAnimator.areAnimatorsEnabled()) drawable.start()
        onStopOrDispose { drawable.stop() }
    }
    AndroidView(
        factory = { context ->
            ImageView(context).apply {
                // 読み上げは Compose の側で付ける（下の semantics）。View の側では読ませない。
                importantForAccessibility = ImageView.IMPORTANT_FOR_ACCESSIBILITY_NO
            }
        },
        update = { view ->
            view.scaleType = if (fill) ImageView.ScaleType.CENTER_CROP else ImageView.ScaleType.FIT_CENTER
            if (view.drawable !== drawable) view.setImageDrawable(drawable)
        },
        modifier = Modifier.fillMaxSize().then(if (alt != null) Modifier.semantics { contentDescription = alt } else Modifier),
    )
}

/**
 * SVG なら [density] に合わせて描いた [Loaded.Still]、動く画像なら [Loaded.Animated]、ほかは長辺が [MAX_SIDE] 以下になるよう 2 の冪で間引いて
 * [Loaded.Still]。読めなければ `null`。
 */
private fun decode(
    bytes: ByteArray,
    density: Float,
): Loaded? {
    if (SduiSvg.isSvg(bytes)) return SduiSvg.decode(bytes, density = density, maxSide = MAX_SIDE)?.let { Loaded.Still(it) }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && isAnimated(bytes)) {
        decodeAnimated(bytes)?.let { return it }
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE) sample *= 2
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
        ?.let { Loaded.Still(it) }
}

/** コマを持った Drawable で読む。1 コマだけの画像・読めない画像は `null`（呼ぶ側が静止画として読み直す）。 */
@RequiresApi(Build.VERSION_CODES.P)
private fun decodeAnimated(bytes: ByteArray): Loaded? =
    try {
        val source = ImageDecoder.createSource(ByteBuffer.wrap(bytes))
        val drawable =
            ImageDecoder.decodeDrawable(source) { decoder, info, _ ->
                val side = maxOf(info.size.width, info.size.height)
                if (side > MAX_SIDE) {
                    decoder.setTargetSize(info.size.width * MAX_SIDE / side, info.size.height * MAX_SIDE / side)
                }
            }
        (drawable as? AnimatedImageDrawable)?.let { Loaded.Animated(it) }
    } catch (e: Exception) {
        Log.w("SduiNative", "cannot decode animated image", e)
        null
    }

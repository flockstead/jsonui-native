package io.github.flockstead.jsonui.example

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/**
 * 短い知らせ（`toast` などの見本）を、アプリの中の画面の上端（状態バーの下）に 2 秒出す（iOS の `MessageView` と同じ位置・長さ）。
 *
 * 下に出すと、下に固定したボタン（カートに入れる）やタブのバーに重なって隠すので、上端に出す（#765）。OS の `Toast` は
 * アプリのアイコン付きの吹き出しになり iOS と見た目が揃わないので使わない。見た目は Material 3 の Snackbar の色（inverseSurface）。
 * 新しい知らせが来たら差し替え、2 秒を数え直す。[Content] を画面のいちばん上に 1 つ重ねる。
 */
internal class SampleMessages {
    /** 出している知らせと、出した回（同じ文字をもう一度出したときも 2 秒を数え直すため）。 */
    private var shown by mutableStateOf<Pair<String, Int>?>(null)
    private var count = 0

    fun show(text: String) {
        count += 1
        shown = text to count
    }

    @Composable
    fun Content() {
        val current = shown
        LaunchedEffect(current) {
            if (current == null) return@LaunchedEffect
            delay(DURATION_MS)
            if (shown == current) shown = null
        }
        Box(Modifier.fillMaxWidth().statusBarsPadding().padding(top = 8.dp), contentAlignment = Alignment.TopCenter) {
            AnimatedVisibility(
                visible = current != null,
                enter = fadeIn() + slideInVertically { -it / 2 },
                exit = fadeOut() + slideOutVertically { -it / 2 },
            ) {
                // 消える動きの間も、最後の文字を出し続ける。
                var last by remember { mutableStateOf("") }
                if (current != null) last = current.first
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.inverseSurface,
                    contentColor = MaterialTheme.colorScheme.inverseOnSurface,
                    shadowElevation = 6.dp,
                    modifier = Modifier.padding(horizontal = 16.dp).widthIn(max = 560.dp).semantics { liveRegion = LiveRegionMode.Polite },
                ) {
                    Text(last, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp))
                }
            }
        }
    }

    private companion object {
        const val DURATION_MS = 2_000L
    }
}

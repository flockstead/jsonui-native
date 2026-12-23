package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue

/**
 * ホストの `link` を開く（仕様 18.2 節）。`link` が `null` でない値になったとき（最初に出たときも）に [open] を 1 回呼ぶ。
 *
 * - 開いた値を覚えておき、同じ値のままなら開き直さない（描き直し・ほかの引数の変化・作り直しから戻ったとき・回転などで保存から
 *   戻ったとき）。`link` が `null` になったら忘れる（次に同じ URL が来たら開く）。アプリが `onLink` で消さなくても 2 回は開かない。
 * - 最後に入れた値が勝つ。開く前に別の値・`null` に変わった URL は開かず、`onLink` も呼ばない。
 *
 * 覚えた値は [rememberSaveable] に置く（保存から戻った後に、消していない URL をもう一度開かないため）。Swift の
 * `JsonUILinkOpener` と同じ。
 */
@Composable
internal fun JsonUILinkOpener(link: String?, open: (url: String) -> Unit) {
    var handled by rememberSaveable { mutableStateOf<String?>(null) }
    val latestOpen by rememberUpdatedState(open)
    LaunchedEffect(link) {
        if (link == null) {
            handled = null
        } else if (link != handled) {
            handled = link
            latestOpen(link)
        }
    }
}

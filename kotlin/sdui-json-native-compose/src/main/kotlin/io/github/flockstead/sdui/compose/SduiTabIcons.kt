package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.graphics.ImageBitmap
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.document.SduiAppTab
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.first

/**
 * タブのアイコンの画像（仕様 18 節の `iconImage`）を、外側の [SduiConfiguration] の `tabIconLoader` で取り、描く絵を返す関数。
 * 取れていなければ `null`（`icon` の名前の絵で描く）。取れなかった画像は報告し、選んでいるタブ（[selected]）が変わったときに取り直す。
 * [rememberSduiAppTabs] と同じく、タブの入れ物のための公開で、アプリ向けの API としては約束しない。
 */
@Composable
public fun rememberSduiTabIconImages(tabs: List<SduiAppTab>, selected: Int): (tab: SduiAppTab, selected: Boolean) -> ImageBitmap? {
    val settings = settingsWithReporter()
    val loader by rememberUpdatedState(settings.tabIconLoader)
    val report by rememberUpdatedState(settings.issueReporter)
    val current by rememberUpdatedState(selected)
    val images = remember { mutableStateMapOf<String, ImageBitmap>() }
    val locations = LinkedHashMap<String, String>()
    for (tab in tabs) for (url in tab.iconImage?.urls.orEmpty()) locations.getOrPut(url) { "${tab.location}.iconImage" }
    for ((url, location) in locations) {
        key(url) {
            // 同じ画像の失敗は 1 回だけ報告する（取り直しても、関数を渡し直しても繰り返さない）。
            var reported by remember { mutableStateOf(false) }
            LaunchedEffect(url, settings.tabIconLoader == null) {
                while (url !in images) {
                    val tried = current
                    val result = loadTabIcon(loader, url)
                    val image = result.getOrNull()
                    if (image != null) {
                        images[url] = image
                    } else {
                        if (!reported) report?.invoke(SduiIssue(SduiIssue.Code.INVALID_APP, location, tabIconFailure(result, loader)))
                        reported = true
                        snapshotFlow { current }.first { it != tried }
                    }
                }
            }
        }
    }
    return remember(images) { { tab, isSelected -> tab.iconImageUrl(isSelected) { it in images }?.let(images::get) } }
}

private suspend fun loadTabIcon(loader: SduiTabIconLoader?, url: String): Result<ImageBitmap?> =
    try {
        Result.success(loader?.invoke(url)?.takeIf { it.width > 0 && it.height > 0 })
    } catch (e: Exception) {
        // 画面が外れて取り消されたときだけ抜ける（アプリの `withTimeout` が切れたのは、取れなかったものとして扱う）。
        currentCoroutineContext().ensureActive()
        Result.failure(e)
    }

private fun tabIconFailure(result: Result<ImageBitmap?>, loader: SduiTabIconLoader?): String {
    if (loader == null) return "no tab icon loader; pass SduiConfiguration(tabIconLoader = …)"
    val reason = result.exceptionOrNull()?.let { ": $it" }.orEmpty()
    return "the tab icon image could not be loaded$reason"
}

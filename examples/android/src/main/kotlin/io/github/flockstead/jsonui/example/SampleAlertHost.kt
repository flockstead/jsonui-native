package io.github.flockstead.jsonui.example

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIAlertButton
import io.github.flockstead.jsonui.core.document.JsonUIAlertStyle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume

/**
 * `alert` アクションを Material 3 のダイアログで出し、選ばれたボタンの番号（0 から）を返す（仕様 13 節の `alert`）。
 * ボタンを選ばずに閉じたら `null`。ボタンが無ければ「OK」だけを出し、押しても `null`（選んだボタンは無い）。
 *
 * - `style` が `alert`（既定）: Material 3 の `AlertDialog`（角丸 28dp・面の色・文字のボタン）。`cancel` のボタンを
 *   取り消しの位置（確定の左）に置き、ほかを確定の位置に並べる（入りきらなければ折り返す）。
 * - `style` が `actionSheet`: 下から出るシート（`ModalBottomSheet`）に、ボタンを行で並べ、`cancel` を最後の行に置く
 *   （iOS の下から出る選択肢と同じ役割）。
 * - `role` が `destructive` のボタンは、文字を Material 3 の error の色にする（iOS の赤いボタンと同じ役割）。
 *
 * [Content] を画面のどこか（ホストの上）に 1 つ置き、[show] がアクションのたびに出す。同時に 2 つ来たら、新しいほうを出し、
 * 古いほうは選ばずに閉じたものとして `null` を返す。
 */
internal class SampleAlertHost {
    private class Pending(val action: JsonUIAction.Alert, val finish: (Int?) -> Unit)

    private var pending by mutableStateOf<Pending?>(null)

    suspend fun show(action: JsonUIAction.Alert): JsonUIActionResult = withContext(Dispatchers.Main) {
        suspendCancellableCoroutine { cont ->
            var done = false
            lateinit var me: Pending
            me = Pending(action) { index ->
                if (!done) {
                    done = true
                    if (pending === me) pending = null
                    cont.resume(JsonUIActionResult.Handled(index?.let { JsonValue.Number(it.toDouble()) } ?: JsonValue.Null))
                }
            }
            pending?.finish?.invoke(null)
            pending = me
            cont.invokeOnCancellation {
                // 取り消し（画面を閉じたなど）は Main で来るとは限らないので、閉じるのは表示の側に任せる（done で結果を返さない）。
                done = true
                if (pending === me) pending = null
            }
        }
    }

    @Composable
    fun Content() {
        val current = pending ?: return
        key(current) {
            if (current.action.style == JsonUIAlertStyle.ACTION_SHEET) {
                ActionSheet(current.action, current.finish)
            } else {
                Dialog(current.action, current.finish)
            }
        }
    }
}

@Composable
private fun Dialog(action: JsonUIAction.Alert, finish: (Int?) -> Unit) {
    val buttons = action.buttons
    val cancel = buttons.indexOfFirst { it.role == JsonUIAlertButton.Role.CANCEL }
    val others = buttons.indices.filter { it != cancel }
    val title = label(action.title)
    val message = label(action.message)
    AlertDialog(
        onDismissRequest = { finish(null) },
        title = if (title.isNotEmpty()) ({ Text(title) }) else null,
        text = if (message.isNotEmpty()) ({ Text(message) }) else null,
        confirmButton = {
            if (buttons.isEmpty()) {
                TextButton(onClick = { finish(null) }) { Text("OK") }
            } else {
                // ボタンが多いときは折り返す（右に寄せる。Material 3 のダイアログのボタンの並びと同じ向き）。
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                    others.forEach { i -> AlertButton(buttons[i], onClick = { finish(i) }) }
                }
            }
        },
        dismissButton = if (cancel >= 0) ({ AlertButton(buttons[cancel], onClick = { finish(cancel) }) }) else null,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ActionSheet(action: JsonUIAction.Alert, finish: (Int?) -> Unit) {
    val buttons = action.buttons
    val cancel = buttons.indexOfFirst { it.role == JsonUIAlertButton.Role.CANCEL }
    val others = buttons.indices.filter { it != cancel }
    val title = label(action.title)
    val message = label(action.message)
    ModalBottomSheet(
        onDismissRequest = { finish(null) },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 8.dp)) {
            if (title.isNotEmpty()) {
                Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
            }
            if (message.isNotEmpty()) {
                Text(
                    message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 24.dp, end = 24.dp, bottom = 8.dp),
                )
            }
            others.forEach { i -> SheetRow(buttons[i]) { finish(i) } }
            if (buttons.isEmpty()) SheetRow(null) { finish(null) }
            if (cancel >= 0) {
                HorizontalDivider(Modifier.padding(vertical = 4.dp))
                SheetRow(buttons[cancel]) { finish(cancel) }
            }
        }
    }
}

@Composable
private fun AlertButton(button: JsonUIAlertButton, onClick: () -> Unit) {
    TextButton(onClick = onClick) { Text(label(button.label), color = buttonColor(button)) }
}

/** シートの 1 行（[button] が `null` なら「OK」）。 */
@Composable
private fun SheetRow(button: JsonUIAlertButton?, onClick: () -> Unit) {
    Text(
        text = button?.let { label(it.label) } ?: "OK",
        style = MaterialTheme.typography.bodyLarge,
        color = button?.let { buttonColor(it) }.takeIf { it != Color.Unspecified } ?: MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 24.dp, vertical = 16.dp),
    )
}

/** 削除などのボタンは Material 3 の error の色。ほかは既定（ダイアログでは primary）。 */
@Composable
private fun buttonColor(button: JsonUIAlertButton): Color =
    if (button.role == JsonUIAlertButton.Role.DESTRUCTIVE) MaterialTheme.colorScheme.error else Color.Unspecified

/** 評価した値を表示する文字列にする（文字列はそのまま、`null` は空、ほかは JSON の表記。サンプルなので簡略）。 */
private fun label(value: JsonValue): String = when (value) {
    is JsonValue.Str -> value.value
    JsonValue.Null -> ""
    else -> value.canonicalJson
}

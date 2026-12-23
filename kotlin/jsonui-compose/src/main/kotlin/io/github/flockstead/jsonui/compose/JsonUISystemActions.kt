package io.github.flockstead.jsonui.compose

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.View
import io.github.flockstead.jsonui.core.JsonNumberFormat
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.document.JsonUIAction
import io.github.flockstead.jsonui.core.document.JsonUIHapticStyle

/**
 * アプリのハンドラが処理しなかった `share`・`copy`・`haptic`・`openSettings` を、OS の標準で処理する（仕様 1.3 節）。
 * `requestReview` は Android の OS に仕組みが無い（ストアのライブラリが要る）ので処理しない（ランナーが `actionNotHandled` を報告する）。
 * [view] は描いている画面のビュー（触覚を鳴らし、共有の画面を開く）。メインのスレッドから呼ぶ。
 */
internal class JsonUISystemActions(private val view: View) {
    /** 処理できるアクションなら結果を、ほかのアクションなら `null` を返す。 */
    fun handle(action: JsonUIAction): JsonUIActionResult? = when (action) {
        is JsonUIAction.Share -> share(action.text, action.url)
        is JsonUIAction.Copy -> copy(text(action.text))
        is JsonUIAction.Haptic -> haptic(action.style)
        JsonUIAction.OpenSettings -> openSettings()
        else -> null
    }

    private fun share(text: JsonValue, url: JsonValue): JsonUIActionResult {
        val body = shareText(text, url)
        if (body.isEmpty()) return JsonUIActionResult.Failed(JsonUIError("nothing to share"))
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, body)
        val chooser = Intent.createChooser(send, null)
        val context = view.context
        // Activity の外から開くときは、新しいタスクとして開く（Android の決まり）。
        if (context.findActivity() == null) chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(chooser)
            JsonUIActionResult.Handled()
        } catch (e: ActivityNotFoundException) {
            JsonUIActionResult.Failed(JsonUIError("cannot share: ${e.message}"))
        } catch (e: RuntimeException) {
            // 文が大きすぎる（Binder の上限）などで OS が断ったら、落とさずに失敗にする。
            JsonUIActionResult.Failed(JsonUIError("cannot share: ${e.message}"))
        }
    }

    private fun copy(text: String): JsonUIActionResult {
        val clipboard = view.context.getSystemService(ClipboardManager::class.java)
            ?: return JsonUIActionResult.Failed(JsonUIError("no clipboard"))
        return try {
            clipboard.setPrimaryClip(ClipData.newPlainText("text", text))
            JsonUIActionResult.Handled()
        } catch (e: RuntimeException) {
            // 文が大きすぎる・端末が断った（SecurityException）ときは、落とさずに失敗にする。
            JsonUIActionResult.Failed(JsonUIError("cannot copy: ${e.message}"))
        }
    }

    private fun haptic(style: JsonUIHapticStyle): JsonUIActionResult {
        // 端末の設定で触覚を切っていれば鳴らない（OS が決める）。鳴らなくても処理したことにする。
        view.performHapticFeedback(hapticConstant(style, Build.VERSION.SDK_INT))
        return JsonUIActionResult.Handled()
    }

    /** このアプリの情報の画面（`ACTION_APPLICATION_DETAILS_SETTINGS`。許可・通知を直す所）を開く。 */
    private fun openSettings(): JsonUIActionResult {
        val context = view.context
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
        // Activity の外から開くときは、新しいタスクとして開く（Android の決まり）。
        if (context.findActivity() == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            JsonUIActionResult.Handled()
        } catch (e: ActivityNotFoundException) {
            JsonUIActionResult.Failed(JsonUIError("cannot open the settings: ${e.message}"))
        } catch (e: RuntimeException) {
            // 端末によっては設定の画面が断る（SecurityException など）。落とさずに失敗にする。
            JsonUIActionResult.Failed(JsonUIError("cannot open the settings: ${e.message}"))
        }
    }

    internal companion object {
        /** 値を文字列にする（`${}` の埋め込みと同じ規則。`null` は空文字。コアの `JsonUITemplate.embed` の写しで、そちらを変えたらここも直す）。 */
        fun text(value: JsonValue): String = when (value) {
            JsonValue.Null -> ""
            is JsonValue.Str -> value.value
            is JsonValue.Bool -> if (value.value) "true" else "false"
            is JsonValue.Number -> JsonNumberFormat.canonical(value.value)
            is JsonValue.Array, is JsonValue.Object -> value.canonicalJson
        }

        /** 共有する文。空でない `text` と `url` を改行でつなぐ（Android の共有は文 1 つで渡す）。 */
        fun shareText(text: JsonValue, url: JsonValue): String = listOf(text(text), text(url)).filter { it.isNotEmpty() }.joinToString("\n")

        /** `haptic` の種類を Android の触覚にする。成功・失敗の種類は Android 11（API 30）から。それより前は近いものにする。 */
        fun hapticConstant(style: JsonUIHapticStyle, sdk: Int): Int = when (style) {
            JsonUIHapticStyle.LIGHT -> HapticFeedbackConstants.CLOCK_TICK
            JsonUIHapticStyle.MEDIUM -> HapticFeedbackConstants.VIRTUAL_KEY
            JsonUIHapticStyle.SUCCESS -> if (sdk >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
            JsonUIHapticStyle.WARNING -> HapticFeedbackConstants.LONG_PRESS
            JsonUIHapticStyle.ERROR -> if (sdk >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
        }
    }
}

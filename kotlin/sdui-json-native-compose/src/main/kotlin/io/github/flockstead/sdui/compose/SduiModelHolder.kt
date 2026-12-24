package io.github.flockstead.sdui.compose

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.document.SduiAction
import io.github.flockstead.sdui.core.document.SduiActionList
import io.github.flockstead.sdui.core.document.SduiDocument
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * 画面のモデルを、画面の履歴（`ViewModelStoreOwner`。Navigation Compose なら `NavBackStackEntry`）に置く入れ物。
 * 持ち主ごとに 1 つで、`SduiView` の呼び出しの場所（保存される鍵）ごとにモデルを持つ。
 *
 * 上に画面を積んで `SduiView` がコンポジションから外れても（外れるときに状態が保存されたら）、`state` と実行中の
 * アクション列を残す（iOS の `@StateObject` と同じ）。列を取り消すのは、別の内容のドキュメントに替わったとき、
 * 保存されずに外れたとき（`if` で消した・リストの項目が消えた）、持ち主が破棄されたとき（履歴から外れた・画面を閉じた）。
 *
 * 列は `viewModelScope` の子で、必ず次の順番で走らせる（`Dispatchers.Main`。`viewModelScope` の
 * `Main.immediate` だと、描画中の報告がその場でアプリに届き、タップの処理もその場で走る）。
 */
internal class SduiModelHolder : ViewModel() {
    private val models = HashMap<String, SduiScreenModel>()
    private val scope = CoroutineScope(viewModelScope.coroutineContext + Dispatchers.Main)

    /**
     * [key] の場所の [document] のモデルを返す。同じ内容のドキュメント（回転で作り直して再びパースしたものを含む）なら
     * 今のモデルを返し、違えば前のモデルの列を取り消して作り直す。[restored]（プロセスの作り直しの後に戻す state）を
     * 使うのは、この場所のモデルがまだ無いとき（ViewModel ごと消えた後）だけ。回転・履歴から戻ったときにドキュメントが
     * 替わっていれば、初めの値から作る（仕様 2.1 節）。
     */
    fun model(key: String, document: SduiDocument, env: JsonValue, restored: JsonValue?, settings: SduiSettings): SduiScreenModel {
        val current = models[key]
        if (current != null && current.document == document) return current
        current?.dispose()
        return SduiScreenModel(document, env, scope, if (current == null) restored else null, settings.functions, settings.dataServices).also { models[key] = it }
    }

    /**
     * [key] の場所がコンポジションから外れた。外れた後の次の順番で [saved] を見て、保存されていなければ（もう戻らない）
     * モデルの列を取り消して捨てる。保存されたか（画面の履歴・回転）は、外れる処理がすべて終わってから分かるので、後で見る。
     */
    fun release(key: String, model: SduiScreenModel, saved: () -> Boolean, done: () -> Unit) {
        scope.launch {
            done()
            if (!saved() && models[key] === model) {
                models.remove(key)
                model.dispose()
            }
        }
    }

    /** 外れている [key] の場所が、もう戻らない（覆われたまま履歴から消えた）。モデルを捨てる。 */
    fun discard(key: String, model: SduiScreenModel) {
        if (models[key] !== model) return
        models.remove(key)
        model.dispose()
    }

    override fun onCleared() {
        models.values.forEach { it.dispose() }
        models.clear()
    }
}

/**
 * 回転の後も続く列が、今のアプリのハンドラを呼ぶための間接参照（前の画面のハンドラを握り続けない）。
 * [current] は描くたびに今のものに差し替える。
 */
internal class SduiCurrentHandler : SduiActionHandler {
    var current: SduiActionHandler? = null

    /** アプリのハンドラが処理しなかった `share`・`copy`・`haptic`・`openSettings` を OS の標準で処理するもの。画面を描いている間だけ入る。 */
    var system: SduiSystemActions? = null

    /**
     * 画面の中の部品として描いた入れ子の `SduiView` か。入れ子の画面から送った `navigate` の `onResult` は捨てて報告する
     * （結果は外の画面が受け取るので、中の画面の `state` では走らせない。仕様 1.5 節）。描くたびに差し替える。
     */
    var nested: Boolean = false

    /** [nested] のときに捨てた `onResult` の報告先。描くたびに差し替える。 */
    var report: SduiIssueReporter? = null

    override suspend fun handle(action: SduiAction): SduiActionResult {
        val sent = if (nested && action is SduiAction.Navigate && !action.onResult.isEmpty) {
            report?.invoke(SduiIssue(SduiIssue.Code.INVALID_ACTION, NESTED_RESULT_LOCATION, NESTED_RESULT_MESSAGE))
            action.copy(onResult = SduiActionList.EMPTY)
        } else {
            action
        }
        val result = current?.handle(sent) ?: SduiActionResult.NotHandled
        // 取り消された列では OS の処理をしない（iOS と同じ）。
        if (result != SduiActionResult.NotHandled || !currentCoroutineContext().isActive) return result
        // 列はメインのスレッドで走る（SduiScreenModel の列の決まり）ので、そのままビューを触ってよい。
        return system?.handle(sent) ?: result
    }
}

/** 入れ子の画面から送った `navigate` の `onResult` を捨てたときの報告の場所（`onResult` の報告と同じ）。 */
internal const val NESTED_RESULT_LOCATION: String = "onResult"

/** 入れ子の画面から送った `navigate` の `onResult` を捨てたときの報告の文言（Swift と同じ）。 */
internal const val NESTED_RESULT_MESSAGE: String = "navigate from a nested SduiView cannot receive a result; onResult was discarded"

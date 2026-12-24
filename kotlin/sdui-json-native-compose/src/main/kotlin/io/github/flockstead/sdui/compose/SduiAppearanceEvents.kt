package io.github.flockstead.sdui.compose

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import io.github.flockstead.sdui.core.data.SduiDataScope
import io.github.flockstead.sdui.core.document.SduiNode

/**
 * ノードの `onAppear`・`onDisappear`（仕様 1.1 節）。出たとき・消えたときに 1 回ずつ走らせる（visible で出し直したときも。SwiftUI の
 * `onAppear` と同じ）。書いたノードにだけ effect を作る（大きな画面では、書いていない数百のノードの effect が最初の組み立てを重くする）。
 *
 * 回転などの構成の変更でコンポジションを作り直すだけのときは、どちらも走らせない（iOS は回転でビューを作り直さないので走らない）。
 * 外れたことを画面のモデルに預け、新しいコンポジションで同じノードが出直せば `onAppear` を飛ばす。出直さなかったノード（一覧の外に
 * 出た項目など）は、モデルが作り直しの後に `onDisappear` を走らせる（[SduiScreenModel.pauseAppearance]）。
 * 上に開いたモーダルに覆われて外れたときも同じ（iOS は下の画面を描いたまま。[SduiScreenCover]）。
 */
@Composable
internal fun SduiAppearanceEvents(
    node: SduiNode,
    location: String,
    itemKeys: List<String>,
    context: SduiRenderContext,
    fire: (String) -> Unit,
) {
    val appears = node.events["onAppear"]?.isEmpty == false
    val disappears = node.events["onDisappear"]?.isEmpty == false
    if (!appears && !disappears) return
    // 残しているだけで見えていない画面（選んでいないタブ）では消えたことにする（下の effect が外れて onDisappear が走る）。
    if (LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN) return
    val model = context.model
    val staysShown = context.staysShown
    val latestFire by rememberUpdatedState(fire)
    // 作り直しの前から出ていたノードか（DisposableEffect は LaunchedEffect の本体より先に走るので、onAppear の前に決まる）。
    val resumed = remember { booleanArrayOf(false) }
    DisposableEffect(Unit) {
        val owner = SduiDataScope.owner(location, itemKeys)
        resumed[0] = model.resumeAppearance(owner)
        onDispose {
            when {
                staysShown() -> model.pauseAppearance(owner, if (disappears) ({ latestFire("onDisappear") }) else null)
                disappears -> latestFire("onDisappear")
            }
        }
    }
    if (appears) {
        LaunchedEffect(Unit) { if (!resumed[0]) fire("onAppear") }
    }
}

/** ノードの `data` を、ノードが出ている間だけ読む（仕様 11.1 節。見えていないタブの画面では止める）。`onAppear` の列より先に始める。 */
@Composable
internal fun SduiNodeDataEffect(model: SduiScreenModel, owner: String, staysShown: () -> Boolean) {
    if (LocalSduiScreenVisibility.current == SduiScreenVisibility.HIDDEN) return
    DisposableEffect(model, owner) {
        model.startNodeData(owner)
        onDispose { if (staysShown()) model.pauseNodeData(owner) else model.stopNodeData(owner) }
    }
}

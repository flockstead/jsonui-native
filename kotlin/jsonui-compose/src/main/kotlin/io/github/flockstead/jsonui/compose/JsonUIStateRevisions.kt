package io.github.flockstead.jsonui.compose

import androidx.compose.runtime.MutableIntState
import androidx.compose.runtime.mutableIntStateOf
import io.github.flockstead.jsonui.core.document.JsonUIStateReads

/**
 * `state` のキーごとの描き直しの合図（仕様 2.2 節）。ノードの読む範囲（[JsonUIStateReads]）ごとに 1 つ作り、`state` の変わった
 * キーがその範囲に入るものだけを進める（SwiftUI の `JsonUIStateTickers` と同じ）。Composable が [read] すると、その範囲の
 * キーが変わったときに再コンポーズされる。メインスレッドからだけ触る（コンポジションと、Store を購読するコルーチン）。
 */
internal class JsonUIStateRevisions {
    private val revisions = HashMap<JsonUIStateReads, MutableIntState>()

    /** [reads] を読むノードが読む合図の今の値（初めて頼まれたときに作る）。 */
    fun read(reads: JsonUIStateReads): Int = revisions.getOrPut(reads) { mutableIntStateOf(0) }.intValue

    /** [changed]（[JsonUIStateReads.changedKeys]）のキーを読む範囲の合図を進める。 */
    fun advance(changed: List<String>) {
        for ((reads, revision) in revisions) {
            if (reads.isAffectedBy(changed)) revision.intValue += 1
        }
    }
}

package io.github.flockstead.jsonui.core.action

import io.github.flockstead.jsonui.core.JsonPath
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext

/**
 * 入力欄の値を書いたのが「その欄の入力の流れ」か「ほかのアクション」かを見分けるための、書き込みの記録（仕様 13.1 節）。
 *
 * アクションの列が `setState` で `state` に書くたびに、その列のゲートのキー（`onChange` なら欄ごとのキー）と書いたパスを [record] する。
 * レンダラは列を [Writer] を付けたコルーチンで実行し、ランナーが書いたときにその [Writer.chain] で記録する。
 * 欄は自分の入力を書く直前に [mark] を取っておき、`bind` の値が変わったときに [outside] で「その後に、自分の `onChange` 以外の
 * 列が `bind` に書いたか」を聞く。真なら、その値はほかのアクション（送信のボタンの `setState` など）が書いたものとみなし、変換中でも
 * 表示を合わせる（`JsonUIComponent.TextField.syncsDisplay`）。
 *
 * 覚えるのは最近の [CAPACITY] 個の書き込みだけ。表は `schema/samples/events/activity.json`。
 * メインスレッドから使う（`JsonUIStore` と同じ前提）。
 */
public class JsonUIChainActivity {
    /** 列を実行するコルーチンに付ける、書き込みの記録先と列のキー。 */
    public class Writer(public val activity: JsonUIChainActivity, public val chain: String) : AbstractCoroutineContextElement(Writer) {
        /** コンテキストから [Writer] を引くキー。 */
        public companion object Key : CoroutineContext.Key<Writer>
    }

    /** 今までに記録した書き込みの数（[mark] が返す）。 */
    private var sequence = 0L

    /** 新しい順に並べた、最近の書き込み。 */
    private val recent = ArrayDeque<Write>()

    private class Write(val sequence: Long, val key: String, val path: JsonPath)

    /** キー [key] の列（またはその欄の入力）が `state` の [path] に書いた。 */
    public fun record(key: String, path: JsonPath) {
        sequence += 1
        recent.addFirst(Write(sequence, key, path))
        if (recent.size > CAPACITY) recent.removeLast()
    }

    /** 今の位置。欄が入力を書く直前に取っておく。 */
    public val mark: Long get() = sequence

    /**
     * [since] の後に、キーが [own] でない列が [path] に書いたか（[path] の中・[path] を含む所に書いたものも数える）。
     * 覚えている数を超えて書かれていたら、真（確かめられないので、合わせる側に倒す）。
     */
    public fun outside(since: Long, own: String, path: JsonPath): Boolean {
        for (write in recent) {
            if (write.sequence <= since) break
            if (write.key != own && overlaps(write.path, path)) return true
        }
        val oldest = recent.lastOrNull()?.sequence ?: (sequence + 1)
        return sequence > since && oldest > since + 1
    }

    /** 片方がもう片方の前の部分（同じも含む）か。 */
    private fun overlaps(a: JsonPath, b: JsonPath): Boolean = a.segments.zip(b.segments).all { (x, y) -> x == y }

    public companion object {
        /** 覚えておく書き込みの数。これより古い書き込みは、聞かれたら「ほかの列が書いた」とみなす（合わせる側に倒す）。 */
        public const val CAPACITY: Int = 32
    }
}

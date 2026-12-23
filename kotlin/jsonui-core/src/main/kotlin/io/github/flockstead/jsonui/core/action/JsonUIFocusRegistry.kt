package io.github.flockstead.jsonui.core.action

/**
 * 画面に描いている `textField` を、ノードの `id` で引く表（`focus` アクション。仕様 9 節）。Swift の `JsonUIFocusRegistry` と同じ。
 *
 * レンダラは欄を描いたときに [register] で番号を受け取り、欄が消えたら [unregister] で返す。`focus` を実行するときは [target] で
 * 番号を引き、その番号の欄にフォーカスを移す。同じ `id` の欄が 2 つ以上描かれていれば、どれにも移さない（どれが選ばれるかを
 * 描いた順で決めない。`list` などの `template` の中の欄は、どの項目も同じ `id` なので選べない）。メインスレッドから使う。
 */
public class JsonUIFocusRegistry {
    /** [target] の答え。 */
    public sealed interface Target {
        /** その `id` の欄が 1 つだけある（番号）。 */
        public data class Field(val token: Int) : Target

        /** その `id` の欄が描かれていない。 */
        public data object None : Target

        /** その `id` の欄が 2 つ以上ある（数）。 */
        public data class Ambiguous(val count: Int) : Target
    }

    private var next = 1

    /** 番号 → `id`。番号は 1 から振り、返されても使い回さない。 */
    private val ids = LinkedHashMap<Int, String>()

    /** [id] の欄を描いた。返した番号で、消えたときに [unregister] を呼ぶ。 */
    public fun register(id: String): Int {
        val token = next++
        ids[token] = id
        return token
    }

    /** 番号 [token] の欄が消えた。知らない番号は何もしない。 */
    public fun unregister(token: Int) {
        ids.remove(token)
    }

    /** [id] の欄。`id` はコードポイントの並びで比べる（正規化しない）。 */
    public fun target(id: String): Target {
        val matches = ids.filterValues { it == id }.keys
        return when (matches.size) {
            0 -> Target.None
            1 -> Target.Field(matches.first())
            else -> Target.Ambiguous(matches.size)
        }
    }

    /** 描いている欄の番号（小さい順）。フォーカスを外すときに、どの欄から外すかを見る。 */
    public val tokens: List<Int> get() = ids.keys.sorted()
}

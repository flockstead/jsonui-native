package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonValue

/**
 * タブごとの画面の履歴（仕様 18.1 節）。[JsonUIAppDocument] のタブごとに [JsonUINavigationStack] を持ち、選んでいるタブの
 * 切り替えと、`navigate` の `root` でのタブの移動を、描く配管（Compose の `NavigationBar`、SwiftUI の `TabView`）から切り離して決める。
 *
 * - タブを切り替えても、ほかのタブの履歴はそのまま残す。
 * - 選んでいるタブをもう一度選ぶと、そのタブの最初の画面に戻る（積んだ画面もモーダルも閉じる）。
 * - `navigate` の `presentation: "root"` で、`route` がどれかのタブの最初の画面なら、そのタブに移る。移る前のタブと移った先の
 *   タブは、どちらも最初の画面に戻る（`params` が `null` でなければ、移った先はその `params` の画面で作り直す）。
 * - それ以外の `navigate`・`back` などは、選んでいるタブの履歴に当てる。
 *
 * 値は変えられない。操作は変えた後の値を返し、変わらなければ `null` を返す（[JsonUINavigationStack] と同じ）。Swift の
 * `JsonUITabNavigation` と同じ。
 */
@ConsistentCopyVisibility
public data class JsonUITabNavigation private constructor(
    /** タブの最初の画面。添字はアプリのタブの並び。 */
    val roots: List<Root>,
    /** タブごとの履歴（[roots] と同じ並び・同じ数）。 */
    val stacks: List<JsonUINavigationStack>,
    /** 選んでいるタブの添字。 */
    val selected: Int,
) {
    /** タブの最初の画面。 */
    public data class Root(
        val route: String,
        val params: JsonValue = JsonValue.Null,
    )

    /** 選んでいるタブの履歴。 */
    val current: JsonUINavigationStack get() = stacks[selected]

    /** タブを選ぶ（下のタブを押したとき）。選んでいるタブなら、その最初の画面に戻る。範囲の外・何も変わらないなら `null`。 */
    public fun select(index: Int): JsonUITabNavigation? =
        when {
            index !in roots.indices -> null
            index == selected -> returnToRoot(index, JsonValue.Null)?.let { copy(stacks = stacks.replaced(index, it)) }
            else -> copy(selected = index)
        }

    /**
     * OS の戻る操作を、選んでいるタブの最初の画面で受けたとき。選んでいるタブが最初の画面だけ（積んだ画面・モーダル・シートが無い）で、
     * [start]（最初に選ぶタブ。[JsonUIAppDocument.initialTab]）でなければ、[start] のタブに移る（Material の決まり。履歴はどのタブも
     * そのまま）。そうでなければ `null`（入れ物は戻る操作をアプリに渡す）。[start] が範囲の外なら最初のタブ。
     */
    public fun backToStart(start: Int): JsonUITabNavigation? {
        val target = if (start in roots.indices) start else 0
        return if (current.entries.size == 1 && selected != target) copy(selected = target) else null
    }

    /**
     * `navigate` を当てる。履歴か選んでいるタブが変わったら、変えた後の値（上限で積めないときは `null`）。
     */
    public fun navigate(
        route: String,
        params: JsonValue = JsonValue.Null,
        presentation: JsonUIPresentation = JsonUIPresentation.Push(),
    ): JsonUITabNavigation? {
        if (presentation == JsonUIPresentation.Root) {
            val target = tabIndex(forRoot = route)
            if (target != null) {
                var next = stacks
                var changed = target != selected
                returnToRoot(selected, JsonValue.Null)?.let {
                    next = next.replaced(selected, it)
                    changed = true
                }
                // 移る前のタブを戻した後の履歴で、移った先を戻す（同じタブなら続けて当てる）。
                val arrived = JsonUITabNavigation(roots, next, target).returnToRoot(target, params)
                if (arrived != null) {
                    next = next.replaced(target, arrived)
                    changed = true
                }
                return if (changed) JsonUITabNavigation(roots, next, target) else null
            }
        }
        return changeCurrent { it.navigate(route, params, presentation) }
    }

    /** 選んでいるタブの履歴を変える（`back`・閉じる・OS の戻る操作）。[operation] が `null` を返したら `null`。 */
    public fun changeCurrent(operation: (JsonUINavigationStack) -> JsonUINavigationStack?): JsonUITabNavigation? =
        change(selected, operation)

    /** [index] のタブの履歴を変える。範囲の外・[operation] が `null` を返したら `null`。 */
    public fun change(
        index: Int,
        operation: (JsonUINavigationStack) -> JsonUINavigationStack?,
    ): JsonUITabNavigation? {
        if (index !in stacks.indices) return null
        val next = operation(stacks[index]) ?: return null
        return copy(stacks = stacks.replaced(index, next))
    }

    /**
     * この `navigate` がタブの移動になるか（[presentation] が [JsonUIPresentation.Root] で、[route] がどれかのタブの最初の画面）。
     * 入れ物は、ほかの `navigate` を選んでいるタブの履歴にそのまま当てる。
     */
    public fun switchesTab(
        route: String,
        presentation: JsonUIPresentation,
    ): Boolean = presentation == JsonUIPresentation.Root && tabIndex(forRoot = route) != null

    private fun tabIndex(forRoot: String): Int? {
        // 選んでいるタブが同じ route なら、そのタブを優先する。
        if (roots[selected].route == forRoot) return selected
        return roots.indexOfFirst { it.route == forRoot }.takeIf { it >= 0 }
    }

    /**
     * [index] のタブを最初の画面に戻した履歴（変わらなければ `null`）。最初の画面がタブの最初の画面のままなら、その画面を残して
     * 上を閉じる（画面の state を残す）。`root` で入れ替えた後・[params] を渡したときは、タブの最初の画面で作り直す。
     */
    private fun returnToRoot(
        index: Int,
        params: JsonValue,
    ): JsonUINavigationStack? {
        val root = roots[index]
        val stack = stacks[index]
        val first = stack.entries.first()
        // `params` を渡していない（`null`）か空（`{}`。JSON の `navigate` で `params` を書かないとパーサーが `{}` にする）なら、
        // 最初の画面に戻る（作り直さない。18.1 節。#521）。
        val given = if (params.objectValue?.isEmpty() == true) JsonValue.Null else params
        if (given == JsonValue.Null && first.route == root.route && first.params.canonicalJson == root.params.canonicalJson) return stack.popTo(first.id)
        return stack.reset(root.route, if (given == JsonValue.Null) root.params else given)
    }

    public companion object {
        /** [app] のタブで作る。最初は [JsonUIAppDocument.initialTab] を選ぶ。 */
        public fun of(app: JsonUIAppDocument): JsonUITabNavigation = create(app.tabs.map { Root(it.route, it.params) }, app.initialTab)

        /** タブの最初の画面の並びで作る。[roots] が空なら `null`。[selected] が範囲の外なら最初のタブ。 */
        public fun of(
            roots: List<Root>,
            selected: Int = 0,
        ): JsonUITabNavigation? = if (roots.isEmpty()) null else create(roots, selected)

        /** 保存した選択と履歴から作り直す。数が合わない・範囲の外なら `null`。 */
        public fun restore(
            roots: List<Root>,
            stacks: List<JsonUINavigationStack>,
            selected: Int,
        ): JsonUITabNavigation? =
            if (roots.isEmpty() || stacks.size != roots.size ||
                selected !in roots.indices
            ) {
                null
            } else {
                JsonUITabNavigation(roots.toList(), stacks.toList(), selected)
            }

        /** [roots] は空でない（アプリのドキュメントはタブが 1 つ以上のときだけ作れる）。 */
        private fun create(
            roots: List<Root>,
            selected: Int,
        ): JsonUITabNavigation =
            JsonUITabNavigation(
                roots.toList(),
                roots.map { JsonUINavigationStack(it.route, it.params) },
                if (selected in
                    roots.indices
                ) {
                    selected
                } else {
                    0
                },
            )

        private fun <T> List<T>.replaced(
            index: Int,
            value: T,
        ): List<T> = toMutableList().also { it[index] = value }
    }
}

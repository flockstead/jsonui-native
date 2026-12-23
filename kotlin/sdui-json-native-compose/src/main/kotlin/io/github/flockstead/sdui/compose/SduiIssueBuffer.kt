package io.github.flockstead.sdui.compose

import io.github.flockstead.sdui.core.SduiIssue

/**
 * 一度報告したもの（`code@location` と説明）を覚えておく。説明に時刻や入力の値が入る報告は毎回違うものになるので、覚える数に
 * 上限を付ける（画面を開いたままでもメモリが増え続けないように）。最近 [limit] 種類の中にあるものは必ず覚えていて、
 * それより古いものは忘れる（忘れたものがまた来たら、もう一度報告する）。SwiftUI の `SduiIssueBuffer` と同じ。
 */
internal class SduiIssueBuffer(private val limit: Int = LIMIT) {
    /** [recent] が [limit] 種類になるたびに [older] へ移す。覚えるのは合わせて [limit] の 2 倍より少ない。 */
    private var recent = HashSet<String>()
    private var older = HashSet<String>()

    /** 覚えている種類の数。 */
    val count: Int get() = recent.size + older.size

    /** 初めての（または忘れた）報告なら `true`。 */
    fun insert(issue: SduiIssue): Boolean {
        val key = "${issue.key}\u0000${issue.message}"
        if (key in recent) return false
        // 前のかたまりにあったものは、来続けている報告なので新しい側に移す（ほかの報告に押し出されない）。
        val isNew = !older.remove(key)
        recent.add(key)
        if (recent.size >= limit) {
            older = recent
            recent = HashSet()
        }
        return isNew
    }

    companion object {
        const val LIMIT = 1000
    }
}

package io.github.flockstead.jsonui.core.document

/**
 * 画面の開き方（`navigate` と URL の対応表の `presentation`。仕様 1.3 節）。Swift の `JsonUIPresentation` と同じ。
 *
 * 開き方ごとに、意味のある指定だけを持つ（シートの高さは [Sheet] だけ、移り方は [Push]・[Modal] だけ）。
 */
public sealed interface JsonUIPresentation {
    /** JSON での書き方。 */
    public val rawValue: String

    /** 開くときの移り方。移り方を選べない [Sheet]・[Root] は [JsonUINavigationTransition.STANDARD]。 */
    public val transition: JsonUINavigationTransition get() = JsonUINavigationTransition.STANDARD

    /** 今の画面の上に積む（既定）。モーダルの中なら、そのモーダルの中に積む。 */
    public data class Push(override val transition: JsonUINavigationTransition = JsonUINavigationTransition.STANDARD) : JsonUIPresentation {
        override val rawValue: String get() = "push"
    }

    /** モーダルで開く。 */
    public data class Modal(override val transition: JsonUINavigationTransition = JsonUINavigationTransition.STANDARD) : JsonUIPresentation {
        override val rawValue: String get() = "modal"
    }

    /** 下から出るシートで開く。[sheet] は止まれる高さ。モーダルの 1 つとして数える。 */
    public data class Sheet(val sheet: JsonUISheet = JsonUISheet.STANDARD) : JsonUIPresentation {
        override val rawValue: String get() = "sheet"
    }

    /** 開いているモーダルを閉じ、履歴を消して、その画面だけにする。タブの最初の画面なら、そのタブに移る（仕様 18.1 節）。 */
    public data object Root : JsonUIPresentation {
        override val rawValue: String get() = "root"
    }

    public companion object {
        /** [rawValue] の開き方（高さ・移り方は既定）。知らない値は `null`。 */
        public fun of(rawValue: String): JsonUIPresentation? = when (rawValue) {
            "push" -> Push()
            "modal" -> Modal()
            "sheet" -> Sheet()
            "root" -> Root
            else -> null
        }
    }
}

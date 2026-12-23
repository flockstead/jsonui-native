package io.github.flockstead.jsonui.example

import org.junit.Assert.assertEquals
import org.junit.Test

/** [WordBreakCheck] の判定（英数字の語の途中の折り返しだけを崩れとする）。 */
class WordBreakCheckTest {
    @Test
    fun aBreakInsideAnAsciiWordIsReported() {
        assertEquals(listOf("hig / h（「high」）"), WordBreakCheck.brokenWords("high", listOf(3)))
        assertEquals(listOf("qua / rtile（「a quartile b」）"), WordBreakCheck.brokenWords("a quartile b", listOf(5)))
        assertEquals(listOf("20 / 26（「TKT-2026」）"), WordBreakCheck.brokenWords("TKT-2026", listOf(6)))
    }

    @Test
    fun breaksAtSpacesSymbolsAndJapaneseAreFine() {
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("low medium", listOf(4)))
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("low medium", listOf(3)))
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("example.com/t/42", listOf(12)))
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("誤り訂正の並び", listOf(3)))
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("が❤️abc", listOf(2)))
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("価格abc", listOf(2)))
    }

    @Test
    fun edgesAndEmptyInputAreFine() {
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("", listOf(0)))
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("high", listOf(0, 4, 5)))
        assertEquals(emptyList<String>(), WordBreakCheck.brokenWords("high", emptyList()))
    }
}

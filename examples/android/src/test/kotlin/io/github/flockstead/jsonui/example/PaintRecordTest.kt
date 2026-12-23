package io.github.flockstead.jsonui.example

import io.github.flockstead.jsonui.core.style.JsonUIBorder
import io.github.flockstead.jsonui.core.style.JsonUIColor
import io.github.flockstead.jsonui.core.style.JsonUIEdgeInsets
import io.github.flockstead.jsonui.core.style.JsonUIStyle
import io.github.flockstead.jsonui.core.style.JsonUITextStyle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 描画の記録の書き方と比べ方（[PaintRecord]。iOS の `PaintRecordTests` と同じ）。 */
class PaintRecordTest {
    @Test
    fun writesOnlyWhatIsSet() {
        assertEquals("", PaintRecord.style(JsonUIStyle()))
        assertEquals(
            "pad=8,16,8,12 bg=#FF000080 r=12 border=1.5#000000",
            PaintRecord.style(
                JsonUIStyle(
                    padding = JsonUIEdgeInsets(top = 8.0, start = 12.0, bottom = 8.0, end = 16.0),
                    background = JsonUIColor(255, 0, 0, 128),
                    cornerRadius = 12.0,
                    border = JsonUIBorder(1.5, JsonUIColor(0, 0, 0)),
                ),
            ),
        )
        assertEquals("font=15 weight=700 color=#112233", PaintRecord.textStyle(JsonUITextStyle(fontSize = 15.0, fontWeight = 700, color = JsonUIColor(0x11, 0x22, 0x33))))
        assertEquals("0.33", PaintRecord.num(1.0 / 3))
    }

    @Test
    fun positionsAndSizesMayDifferByOne() {
        val line = "body.children.0 text @16,120 328x20 pad=8,8,8,8"
        assertTrue(PaintRecord.same(line, "body.children.0 text @17,119 329x21 pad=8,8,8,8"))
        // 2 違えば違う。
        assertFalse(PaintRecord.same(line, "body.children.0 text @18,120 328x20 pad=8,8,8,8"))
        // スタイルの値は文字どおり（余白の 1 の違いも落とす）。
        assertFalse(PaintRecord.same(line, "body.children.0 text @16,120 328x20 pad=8,8,8,9"))
        assertTrue(PaintRecord.same("$line tl=#E5E4DF", "$line tl=#E4E1DB"))
        assertFalse(PaintRecord.same("$line tl=#E5E4DF", "$line tl=#FFFFFF"))
        // 絵から読んだ色は 1 チャンネルあたり 3 までの違いを許す。
        assertTrue(PaintRecord.same("$line fill=#102030", "$line fill=#132330"))
        assertFalse(PaintRecord.same("$line fill=#102030", "$line fill=#142030"))
        assertFalse(PaintRecord.same("$line fill=#102030", "$line tl=#102030"))
        assertEquals(1, PaintRecord.differences(listOf(line), listOf(line, line)).size)
        assertEquals(emptyList<String>(), PaintRecord.differences(listOf(line), listOf(line)))
    }

    @Test
    fun quotesTextByCodePoints() {
        assertEquals("\"日本語のテキスト\"", PaintRecord.quote("日本語のテキスト"))
        assertEquals("\"ｶﾅ全角かﾞ\u3099❤️\"", PaintRecord.quote("ｶﾅ全角かﾞ\u3099❤️"))
        // 40 個のコードポイントで切る。40 個目が絵文字（サロゲートの組）でも割らない。
        val forty = "あ".repeat(39) + "😀"
        assertEquals("\"$forty\"", PaintRecord.quote(forty))
        assertEquals("\"$forty…\"", PaintRecord.quote(forty + "い"))
        // 改行・復帰・タブは逃がす（行を割らない）。
        assertEquals("\"a\\nb\\u000Dc\\u0009\"", PaintRecord.quote("a\nb\rc\t"))
        assertEquals("", PaintRecord.quote("").removeSurrounding("\""))
    }

    @Test
    fun picturedScreensAreCatalogScreens() {
        // 表の書き間違い・消した画面の名前を残さない（書き間違えた画面は黙って絵を撮らない側に落ちる）。
        val screens = SampleScreens.screens("catalog").toSet()
        assertEquals(emptySet<String>(), SampleScreens.catalogPictures - screens)
        assertTrue(SampleScreens.catalogPictures.isNotEmpty())
    }
}

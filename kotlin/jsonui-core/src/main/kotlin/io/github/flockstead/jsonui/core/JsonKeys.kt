package io.github.flockstead.jsonui.core

import java.text.Normalizer

/**
 * オブジェクトのキーの同一視（仕様 7 節）。
 *
 * キーの読み出しは正規化せずに完全一致で行う。ただし 1 つのオブジェクトに、正規等価なキー（NFC と NFD、
 * KELVIN SIGN と K など）は 2 つ持たない。Swift の `Dictionary<String, _>` が正規等価なキーを同じキーとして
 * 扱うので、Kotlin も同じ形にそろえる。
 */
internal object JsonKeys {
    /** 正規等価なものが同じになる比較用の形（NFD）。 */
    fun canonical(key: String): String =
        if (Normalizer.isNormalized(key, Normalizer.Form.NFD)) key else Normalizer.normalize(key, Normalizer.Form.NFD)

    /**
     * キーの結合文字の並びの上限（UAX #15 の Stream-Safe Text Format の 30 と同じ）。正規化は並べ替えの要る結合文字の並びに
     * 長さの 2 乗の時間がかかるので、パースで長い並びのキーを断る（#544。Swift の `JsonKeyLimits` と同じ）。
     */
    const val MAX_COMBINING_RUN: Int = 30

    /** [text] に結合文字（一般カテゴリ Mn・Mc・Me。U+034F は並びを区切る）が [MAX_COMBINING_RUN] より多く続く所があるか。 */
    fun exceedsCombiningRun(text: String): Boolean {
        var run = 0
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            i += Character.charCount(cp)
            if (cp != CGJ && isMark(cp)) {
                run += 1
                if (run > MAX_COMBINING_RUN) return true
            } else {
                run = 0
            }
        }
        return false
    }

    private const val CGJ = 0x034F

    private fun isMark(cp: Int): Boolean = when (Character.getType(cp).toByte()) {
        Character.NON_SPACING_MARK, Character.COMBINING_SPACING_MARK, Character.ENCLOSING_MARK -> true
        else -> false
    }

    /** [fields] の中で [key] と同じとみなすキー（完全一致を優先し、無ければ正規等価なもの）。無ければ `null`。 */
    fun existing(fields: Map<String, *>, key: String): String? {
        if (fields.containsKey(key)) return key
        val c = canonical(key)
        return fields.keys.firstOrNull { canonical(it) == c }
    }
}

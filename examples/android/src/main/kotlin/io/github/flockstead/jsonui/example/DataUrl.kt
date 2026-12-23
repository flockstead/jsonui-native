package io.github.flockstead.jsonui.example

import android.util.Base64

/**
 * 画像の url がページに埋めた画像（`data:image/…`）なら、中身のバイト列にする（取りに行かない）。data: でなければ `null`。
 * `;base64` があれば base64 として、無ければ `%XX` の符号を戻して読む（`+` は空白にしない）。読めなければ空の配列（描けないのでログに残る）。
 * iOS のサンプルは URLSession が data: URL を読むので、同じ結果になる。
 */
internal fun dataUrlBytes(url: String): ByteArray? {
    if (!url.regionMatches(0, "data:", 0, 5, ignoreCase = true)) return null
    val comma = url.indexOf(',')
    if (comma < 0) return ByteArray(0)
    val meta = url.substring(5, comma)
    val payload = url.substring(comma + 1)
    if (meta.split(';').any { it.equals("base64", ignoreCase = true) }) {
        return try {
            Base64.decode(payload, Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
            ByteArray(0)
        }
    }
    return percentDecode(payload)
}

/** `%XX` を 1 バイトに戻し、ほかの文字は UTF-8 のバイト列にする。壊れた `%` はそのまま残す。 */
private fun percentDecode(text: String): ByteArray {
    val out = java.io.ByteArrayOutputStream(text.length)
    var i = 0
    while (i < text.length) {
        val c = text[i]
        val hi = if (c == '%' && i + 2 < text.length) Character.digit(text[i + 1], 16) else -1
        val lo = if (hi >= 0) Character.digit(text[i + 2], 16) else -1
        if (hi >= 0 && lo >= 0) {
            out.write(hi * 16 + lo)
            i += 3
        } else {
            val end = if (Character.isHighSurrogate(c) && i + 1 < text.length) i + 2 else i + 1
            out.write(text.substring(i, end).toByteArray(Charsets.UTF_8))
            i = end
        }
    }
    return out.toByteArray()
}

package io.github.flockstead.jsonui.example

/** 中身の頭で、動きうる画像（GIF か、アニメーションの印のある WebP）かを見る。 */
internal fun isAnimated(bytes: ByteArray): Boolean {
    fun ascii(
        from: Int,
        text: String,
    ): Boolean = bytes.size >= from + text.length && text.indices.all { bytes[from + it].toInt() == text[it].code }
    if (ascii(0, "GIF8")) return true
    // RIFF....WEBP の後の最初の箱が VP8X で、その印の 2 ビット目（0x02）が「動く」
    return ascii(0, "RIFF") && ascii(8, "WEBP") && ascii(12, "VP8X") && bytes.size > 20 && (bytes[20].toInt() and 0x02) != 0
}

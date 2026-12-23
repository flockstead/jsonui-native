package io.github.flockstead.sdui.example

import android.content.res.AssetManager
import java.io.FileNotFoundException

/**
 * アセットに入れた見本の画面（`tools/editor/samples`）で、配信の代わりに答える。配信の住所の無いアプリ（[downloadPublished]）と、
 * 端末のテスト（`src/androidTest`）が使う。ファイルの名前が画面名・アプリ名（`<アプリ>/<画面>.json`・`<アプリ>.app.json` など）。
 */
internal class SampleAssets(private val assets: AssetManager) {
    /** 画面名から、アセットの中の場所（`<アプリ>/<画面>.json`）。 */
    private val screens: Map<String, String> =
        assets.list("").orEmpty().flatMap { dir ->
            assets.list(dir).orEmpty().filter { it.endsWith(".json") }.map { it.removeSuffix(".json") to "$dir/$it" }
        }.toMap()

    private val top: Set<String> = assets.list("").orEmpty().toSet()

    /** 配信の `/v1/` より後ろの [path] の中身。無ければ [HttpStatusException]（404）。 */
    fun respond(path: String): ByteArray {
        val file = when {
            path == "manifest" -> return manifest()
            path == "theme" -> "catalog.theme.json"
            path.startsWith("screens/") -> screens[path.removePrefix("screens/")]
            path.startsWith("apps/") -> "${path.removePrefix("apps/")}.app.json"
            path.startsWith("themes/") -> "${path.removePrefix("themes/")}.theme.json"
            path.startsWith("components/") -> "${path.removePrefix("components/")}.components.json"
            else -> null
        }
        if (file == null || ('/' !in file && file !in top)) throw HttpStatusException(404)
        return try {
            assets.open(file).use { it.readBytes() }
        } catch (e: FileNotFoundException) {
            throw HttpStatusException(404)
        }
    }

    /** 配信の manifest と同じ形（`screens`・`apps`・`components` の名前の表）。 */
    private fun manifest(): ByteArray {
        fun names(suffix: String) = top.filter { it.endsWith(suffix) }.map { it.removeSuffix(suffix) }
        fun table(names: Collection<String>) = names.sorted().joinToString(",", "{", "}") { "\"$it\":{}" }
        return """{"screens":${table(screens.keys)},"apps":${table(names(".app.json"))},"components":${table(names(".components.json"))}}"""
            .toByteArray()
    }
}

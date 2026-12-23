package io.github.flockstead.jsonui.example

import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import io.github.flockstead.jsonui.core.document.JsonUIAppDocument
import io.github.flockstead.jsonui.core.document.JsonUIComponentLibrary
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import io.github.flockstead.jsonui.core.style.JsonUITheme
import io.github.flockstead.jsonui.serialization.jsonUIAppRequests
import org.json.JSONObject
import java.io.File

/**
 * スクショのテストが描く、エディタの見本（`tools/editor/samples`）の読み込み。
 *
 * 置き場所は Gradle がテストの JVM に渡す（`jsonui.editorSamplesDir`・`jsonui.demoResponses` など）。
 * 見本の画面はファイル名が画面名で、`<アプリ>.app.json` があるアプリは下のタブの骨格で描く。
 */
internal object SampleScreens {
    /** 撮るときの `env.now`（2026-11-28T12:00:00+09:00）。今の時刻で進めると、カウントダウンの画面が撮るたびに変わる。iOS の `SampleScreens.fixedNow` と同じ。 */
    const val FIXED_NOW: Double = 1_795_834_800_000.0

    /** 公開画面の `env` に、止めた今の時刻を足す。 */
    fun env(params: JsonValue): JsonValue {
        val base = publishedEnv(params).objectValue.orEmpty()
        return JsonValue.Object(base + ("now" to JsonValue.Number(FIXED_NOW)))
    }

    private fun path(name: String): File = File(System.getProperty(name) ?: throw IllegalStateException("$name is not set"))

    private val dir: File get() = path("jsonui.editorSamplesDir")

    /** 見本のアプリの名前（`samples/` の下のフォルダ。並びはテストの名前を決まった順にするため）。 */
    val apps: List<String> get() = dir.listFiles { f -> f.isDirectory }.orEmpty().map { it.name }.sorted()

    /** アプリの画面名（ファイル名から `.json` を除いたもの）。 */
    fun screens(app: String): List<String> =
        File(dir, app).listFiles { f -> f.name.endsWith(".json") }.orEmpty().map { it.name.removeSuffix(".json") }.sorted()

    /**
     * 期待画像を撮り続ける画面か。部品カタログの `examples/shared/catalog-pictures.json` に書いた画面だけ（OS 標準の部品・絵の
     * 中身・影・ぼかし・グラデーションなど、描画の記録 [PaintRecord] が書けない見た目を見せる画面）。ほかのカタログの画面と
     * アプリの見本は、記録と配置・色の検査で確かめる（#1107・#1075。iOS の `SampleScreens.pictured` と同じ表）。
     */
    fun pictured(app: String, screen: String): Boolean = app == "catalog" && screen in catalogPictures

    /** `examples/shared/catalog-pictures.json` の `screens` に書いた部品カタログの画面名。 */
    val catalogPictures: Set<String> by lazy {
        val file = path("jsonui.catalogPictures")
        JsonValue.parse(file.readBytes()).objectValue?.get("screens")?.objectValue?.keys
            ?: throw IllegalStateException("${file.path} に screens が無い")
    }

    fun document(app: String, screen: String): JsonUIDocument = JsonUIDocument.parse(File(dir, "$app/$screen.json").readBytes(), componentLibrary)

    /** 画面の JSON を [mutate] で書き換えてから読む（過去の崩れを見本に戻した版。[LayoutRegressionTest]）。 */
    fun document(app: String, screen: String, mutate: (JSONObject) -> Unit): JsonUIDocument {
        val json = JSONObject(File(dir, "$app/$screen.json").readText())
        mutate(json)
        return JsonUIDocument.parse(json.toString().toByteArray(), componentLibrary)
    }

    /** 配信の部品の束（`<名前>.components.json`、`/v1/components/<名前>` に置くもの）を、アプリと同じく 1 つにまとめたもの。 */
    val componentLibrary: JsonUIComponentLibrary by lazy {
        val files = dir.listFiles { file -> file.name.endsWith(".components.json") }.orEmpty()
        mergedComponentLibrary(files.map { it.name.removeSuffix(".components.json") to JsonValue.parse(it.readBytes()) }, report = { error(it) })
    }

    /** アプリの骨格（無ければ `null`。骨格の無い見本は、画面の履歴だけで描く）。 */
    fun appDocument(app: String): JsonUIAppDocument? =
        File(dir, "$app.app.json").takeIf { it.isFile }?.let { JsonUIAppDocument.parse(it.readBytes()) }

    /**
     * アプリの画面を描くテーマ。骨格が `theme` を書いていればその名前のテーマ（`<名前>.theme.json`、配信の `/v1/themes/<名前>`）、
     * 書いていなければ既定のテーマ（`catalog.theme.json`、配信の `/v1/theme`）。見本のアプリと同じ選び方。
     */
    fun theme(
        app: String,
        report: (String) -> Unit,
    ): JsonUITheme {
        val file = appDocument(app)?.theme?.let { "$it.theme.json" } ?: "catalog.theme.json"
        return JsonUITheme.parse(JsonValue.parse(File(dir, file).readBytes()), report = { report(it.toString()) })
    }

    /**
     * 見本のアプリの取得係（[demoFetcher] と同じ答え）を、ネットワークを使わず待たずに返す。
     */
    val fetcher: JsonUIDataFetcher by lazy {
        tableFetcher
    }

    /** リクエストに `demo-responses.json` の値を返す（見本のアプリの `DemoTableFetcher` と同じ）。 */
    private val tableFetcher: JsonUIDataFetcher = JsonUIDataFetcher { request ->
        val endpoint = request["endpoint"]?.stringValue ?: throw JsonUIError("request has no endpoint")
        JsonValue.parse(path("jsonui.demoResponses").readBytes())[endpoint] ?: throw JsonUIError("unknown endpoint: $endpoint")
    }
}

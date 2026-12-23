package io.github.flockstead.jsonui.example

import android.content.Context
import android.util.Log
import io.github.flockstead.jsonui.core.JsonValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.io.File
import java.security.MessageDigest
import java.util.Locale

/**
 * 公開画面と画像を端末に保存しておく、サンプルの小さなキャッシュ（取得と保存はアプリのコード。ライブラリは HTTP を叩かない）。
 *
 * - 開くときは保存した版をすぐに出し、裏で取り直して、中身が変わっていたら差し替える。
 * - 一覧を読んだら、全画面とその画像を裏で先に取っておく（次に開くときは待たない）。
 * - 書き込みは一時ファイルに書いてから置き換える（途中で落ちても壊れた JSON を残さない）。
 */
internal object PublishedCache {
    /** 先読みはアプリが動いている間だけ続ける（画面を離れても止めない）。 */
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** 同時に取りに行く数の上限（配信と画像のサーバに一度に投げすぎない）。 */
    private val parallel = Semaphore(4)

    private fun dir(context: Context, name: String): File = File(context.filesDir, name).apply { mkdirs() }

    /** manifest は画面名にならない名前で置く（画面名は英数字で始まる）。 */
    private fun manifestFile(context: Context) = File(dir(context, "published"), "_manifest.json")
    private fun screenFile(context: Context, name: String) = File(dir(context, "published"), "$name.json")

    /** テーマの保存先。名前が無ければ既定のテーマ、あれば名前付きのテーマ（アプリの骨格の `theme`）。 */
    private fun themeFile(
        context: Context,
        name: String?,
    ) = File(dir(context, "published"), if (name == null) "_theme.json" else "_themes.$name.json")

    private fun appFile(context: Context, name: String) = File(dir(context, "published"), "_app.$name.json")
    private fun libraryFile(context: Context, name: String) = File(dir(context, "published"), "_components.$name.json")
    private fun imageFile(context: Context, url: String) = File(dir(context, "images"), sha256(url))

    fun cachedManifest(context: Context): ByteArray? = read(manifestFile(context))
    fun cachedScreen(context: Context, name: String): ByteArray? = read(screenFile(context, name))
    fun cachedTheme(
        context: Context,
        name: String? = null,
    ): ByteArray? = read(themeFile(context, name))
    fun cachedApp(context: Context, name: String): ByteArray? = read(appFile(context, name))

    /** アプリの骨格（下のタブ）を取り直して保存する。 */
    fun fetchApp(context: Context, name: String): ByteArray =
        download("$PUBLISHED_BASE_URL/apps/$name", publishedClientHeaders(context)).also { write(appFile(context, name), it) }

    fun cachedComponentLibrary(context: Context, name: String): ByteArray? = read(libraryFile(context, name))

    /** 部品の束（仕様 1.6 節）を取り直して保存する。 */
    fun fetchComponentLibrary(context: Context, name: String): ByteArray =
        download("$PUBLISHED_BASE_URL/components/$name", publishedClientHeaders(context)).also { write(libraryFile(context, name), it) }

    /** manifest を取り直して保存する。 */
    fun fetchManifest(context: Context): ByteArray =
        download("$PUBLISHED_BASE_URL/manifest", publishedClientHeaders(context)).also { write(manifestFile(context), it) }

    /** 画面を取り直して保存する。 */
    fun fetchScreen(context: Context, name: String): ByteArray =
        download("$PUBLISHED_BASE_URL/screens/$name", publishedClientHeaders(context)).also { write(screenFile(context, name), it) }

    /**
     * 公開中のテーマ（`/v1/theme`、名前があれば `/v1/themes/<名前>`）を取り直して保存する。まだ公開していなければ（404）
     * 保存した版も消して `null`。
     */
    fun fetchTheme(
        context: Context,
        name: String? = null,
    ): ByteArray? =
        try {
            val path = if (name == null) "theme" else "themes/$name"
            download("$PUBLISHED_BASE_URL/$path", publishedClientHeaders(context)).also { write(themeFile(context, name), it) }
        } catch (e: HttpStatusException) {
            if (e.status != 404) throw e
            themeFile(context, name).delete()
            null
        }

    /** 画像のバイト列。保存してあればそれを、無ければ取って保存する（画像の URL の中身は変わらないものとして扱う）。 */
    fun imageBytes(context: Context, url: String): ByteArray {
        // ページに埋めた画像（data:image/…）は取りに行かず、端末にも残さない。
        dataUrlBytes(url)?.let { return it }
        val file = imageFile(context, url)
        return read(file) ?: download(url).also { write(file, it) }
    }

    /** 全画面と、その中の `image` の画像を裏で取っておく。失敗はログに残して、ほかは続ける。 */
    fun prefetch(context: Context, names: List<String>) {
        val app = context.applicationContext
        scope.launch {
            names.map { name ->
                async {
                    val bytes = parallel.withPermit { runCatching { fetchScreen(app, name) } }
                        .onFailure { Log.w("JsonUI", "prefetch $name failed", it) }
                        .getOrNull() ?: return@async
                    val urls = runCatching { imageUrls(JsonValue.parse(bytes)) }.getOrDefault(emptySet())
                    urls.map { url ->
                        async {
                            parallel.withPermit { runCatching { imageBytes(app, url) } }
                                .onFailure { Log.w("JsonUI", "prefetch image failed: $url", it) }
                        }
                    }.awaitAll()
                }
            }.awaitAll()
        }
    }

    /** 画面の JSON の中の `image` の `props.url`（文字列で、`${}` を含まないもの）。 */
    private fun imageUrls(value: JsonValue, into: MutableSet<String> = mutableSetOf()): Set<String> {
        value.objectValue?.let { fields ->
            if (fields["type"]?.stringValue == "image") {
                fields["props"]?.get("url")?.stringValue?.takeIf { it.startsWith("https://") && "\${" !in it }?.let(into::add)
            }
            fields.values.forEach { imageUrls(it, into) }
        }
        value.arrayValue?.forEach { imageUrls(it, into) }
        return into
    }

    private fun read(file: File): ByteArray? = runCatching { if (file.isFile) file.readBytes() else null }
        .onFailure { Log.w("JsonUI", "cannot read cache: $file", it) }
        .getOrNull()

    private fun write(file: File, bytes: ByteArray) {
        runCatching {
            // 同じファイルを 2 か所から同時に書いても混ざらないよう、一時ファイルは毎回別の名前にする。
            val temp = File.createTempFile(file.name, ".tmp", file.parentFile)
            temp.writeBytes(bytes)
            if (!temp.renameTo(file)) {
                file.delete()
                temp.renameTo(file)
            }
        }.onFailure { Log.w("JsonUI", "cannot write cache: $file", it) }
    }

    private fun sha256(text: String): String =
        MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { String.format(Locale.ROOT, "%02x", it) }
}

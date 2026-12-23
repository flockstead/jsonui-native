package io.github.flockstead.jsonui.example

import android.content.Context
import android.util.Log
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.document.JsonUIComponentLibrary
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * 見本のアプリが使う部品の束（仕様 1.6 節、#757）。配信の manifest の `components` に載った束をみな取り、1 つの束にまとめる
 * （どの画面がどの束を使うかは見本では決めず、エディタと同じくまとめて引く。iOS のサンプルの `PublishedComponents` と同じ）。
 *
 * 読むのはアプリを開いて最初に画面を読むときの 1 回だけ。保存した版（manifest と、それに載った束のすべて）があれば、それを
 * すぐ使い、裏で配信から取り直して保存する（中身が変わっていれば、それ以後にパースする画面から新しい束を使う。もう描いた画面は
 * 開き直すまで古い束のまま）。保存した版が揃っていなければ配信から取り、取れなければ保存した版、
 * それも無ければ空の束。
 */
internal object PublishedComponents {
    private val lock = Mutex()
    private var loaded: JsonUIComponentLibrary? = null

    /** 裏の取り直し。アプリが動いている間だけ続けばよい（取り直した版は保存するだけ）。 */
    private val refresh = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** まとめた束（初めて呼んだときに読む）。 */
    suspend fun library(context: Context): JsonUIComponentLibrary =
        lock.withLock {
            loaded ?: withContext(Dispatchers.IO) { load(context.applicationContext) }.also { loaded = it }
        }

    private fun load(context: Context): JsonUIComponentLibrary {
        val saved = savedLibraries(context)
        if (saved != null) {
            // 保存した版で先に出し、裏で取り直す。中身が変わっていたら、それ以後に読む画面（裏で取り直した画面を含む）は
            // 新しい束でパースする（新しい画面を古い束で読んで、足された部品が出ないことを避ける）。
            refresh.launch {
                val fresh = fetchLibraries(context)
                if (fresh.isNotEmpty() && fresh != saved) {
                    val merged = mergedComponentLibrary(fresh)
                    lock.withLock { loaded = merged }
                }
            }
            return mergedComponentLibrary(saved)
        }
        return mergedComponentLibrary(fetchLibraries(context))
    }

    /** 保存した manifest に載った束が、みな保存してあればそれを返す（1 つでも欠ければ `null`）。 */
    private fun savedLibraries(context: Context): List<Pair<String, JsonValue>>? {
        val manifest = PublishedCache.cachedManifest(context)?.let { readSaved(it, "manifest") } ?: return null
        return libraryNames(manifest).map { name ->
            val json = PublishedCache.cachedComponentLibrary(context, name)?.let { readSaved(it, "component library $name") } ?: return null
            name to json
        }
    }

    /** 配信から manifest と束を取り直して保存する。取れなかった束は保存した版で補う。 */
    private fun fetchLibraries(context: Context): List<Pair<String, JsonValue>> {
        val names = runCatching { JsonValue.parse(PublishedCache.fetchManifest(context)) }
            .getOrNull()
            ?.let(::libraryNames)
            .orEmpty()
        return names.mapNotNull { name ->
            val bytes = runCatching { PublishedCache.fetchComponentLibrary(context, name) }.getOrNull()
                ?: PublishedCache.cachedComponentLibrary(context, name)
            val json = bytes?.let { runCatching { JsonValue.parse(it) }.getOrNull() }
            if (json == null) Log.w("JsonUI", "component library $name is unavailable")
            json?.let { name to it }
        }
    }

    private fun readSaved(
        bytes: ByteArray,
        what: String,
    ): JsonValue? =
        runCatching { JsonValue.parse(bytes) }
            .onFailure { Log.w("JsonUI", "saved $what is unreadable", it) }
            .getOrNull()

    private fun libraryNames(manifest: JsonValue): List<String> =
        manifest["components"]?.objectValue?.keys?.filter(::isPublishedScreenName)?.sorted().orEmpty()
}

/**
 * いくつかの部品の束を 1 つにまとめて読む。束は名前の順に見て、同じ部品の名前は先の束のものを使う（エディタの `mergeLibraries` と同じ）。
 * 束の問題は [report] に流す。
 */
internal fun mergedComponentLibrary(
    libraries: List<Pair<String, JsonValue>>,
    report: (String) -> Unit = { Log.w("JsonUI", it) },
): JsonUIComponentLibrary {
    val components = linkedMapOf<String, JsonValue>()
    for ((_, json) in libraries.sortedBy { it.first }) {
        for ((name, definition) in json["components"]?.objectValue.orEmpty()) components.putIfAbsent(name, definition)
    }
    if (components.isEmpty()) return JsonUIComponentLibrary.EMPTY
    return try {
        JsonUIComponentLibrary.parse(JsonValue.Object(mapOf("version" to JsonValue.Number(1.0), "components" to JsonValue.Object(components))))
            .also { library -> library.issues.forEach { report("component library: $it") } }
    } catch (e: Exception) {
        report("component library is unreadable: $e")
        JsonUIComponentLibrary.EMPTY
    }
}

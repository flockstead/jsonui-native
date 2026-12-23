package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonValue
import java.util.concurrent.ConcurrentHashMap

/** 画面のキャッシュから読んだもの。[document] はドキュメントの JSON（取得で得たもの）、[storedAtMillis] は書いた時刻（エポックからのミリ秒）。 */
public data class JsonUIScreenCacheEntry(val document: JsonValue, val storedAtMillis: Long)

/**
 * 画面のドキュメントのキャッシュ（`docs/spec/screen-loading.md`）。アプリが実装します（ディスク・データベースなど）。
 *
 * 鍵は [JsonUIScreenLoader] に渡したリクエストです。ログイン状態・言語などで中身が変わるなら、それもリクエストに入れるか、
 * キャッシュの側で鍵に足してください。1 つの [JsonUIScreenLoader] は、前の `write` が終わってから次の `write` を呼びます（呼んだ順に 1 つずつ）。`write` が戻らないと、その画面の後の書き込みは呼ばれないので、必ず戻るようにしてください（時間切れを付けるなど）。別の画面が同じリクエストを同時に書くこともあるので、ディスクなどに書くときは、遅れて終わった古い書き込みで新しいものを上書きしないようにしてください（呼んだ順に書くなど）。投げた例外は報告（`screenLoadFailed`）に流し、読めなかったときはキャッシュが無いものとして続けます。
 * 重い処理は `withContext` でメインスレッドの外に出してください。
 */
public interface JsonUIScreenCache {
    /** リクエストのドキュメントを読む。無ければ `null`。 */
    public suspend fun read(request: JsonValue): JsonUIScreenCacheEntry?

    /** 取得したドキュメントを書く。 */
    public suspend fun write(request: JsonValue, document: JsonValue)
}

/**
 * メモリに置くだけのキャッシュ（アプリを閉じると消える）。テストと、ディスクに残さなくてよい画面に。
 *
 * @param now 書いた時刻を決める時計（エポックからのミリ秒。テストで差し替える）。
 */
public class JsonUIMemoryScreenCache(
    private val now: () -> Long = System::currentTimeMillis,
) : JsonUIScreenCache {
    /** 鍵はリクエストの正準の JSON（文字列はコードポイントで分ける。`-0` と `0` は同じ鍵。Swift と同じ。#546）。 */
    private val entries = ConcurrentHashMap<String, JsonUIScreenCacheEntry>()

    override suspend fun read(request: JsonValue): JsonUIScreenCacheEntry? = entries[request.canonicalJson]

    override suspend fun write(request: JsonValue, document: JsonValue) {
        entries[request.canonicalJson] = JsonUIScreenCacheEntry(document, now())
    }
}

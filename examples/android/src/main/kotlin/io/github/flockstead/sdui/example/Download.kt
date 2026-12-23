package io.github.flockstead.sdui.example

import android.content.Context
import android.os.Build
import io.github.flockstead.sdui.core.SduiNative
import io.github.flockstead.sdui.core.expression.SduiLocale
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/**
 * [url] を GET して本文を返す（配信の画面・テーマ・デモのデータの取得に使う。ライブラリは HTTP を叩かないので、アプリ側のコード）。
 * [headers] は要求に付ける見出し。2xx でなければ [HttpStatusException] を投げる。
 */
internal fun download(url: String, headers: Map<String, String> = emptyMap()): ByteArray {
    downloadOverride?.let { return it(url) }
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
        connection.connectTimeout = 10_000
        connection.readTimeout = 10_000
        headers.forEach { (name, value) -> connection.setRequestProperty(name, value) }
        if (connection.responseCode !in 200..299) throw HttpStatusException(connection.responseCode)
        return connection.inputStream.use { it.readBytes() }
    } finally {
        connection.disconnect()
    }
}

/** 配信（[PUBLISHED_BASE_URL]）の [path] を取る。住所が無ければ、アプリに同梱した見本で答える。 */
internal fun downloadPublished(context: Context, path: String): ByteArray =
    if (PUBLISHED_BASE_URL.isEmpty()) {
        SampleAssets(context.assets).respond(path)
    } else {
        download("$PUBLISHED_BASE_URL/$path", publishedClientHeaders(context))
    }

/**
 * 端末のテスト（`src/androidTest`）が、配信の代わりに答えを返す口（`null` ならネットワークから取る）。端末のテストは
 * 見本の画面（`tools/editor/samples`）をこれで返し、配信の中身とネットワークに頼らずに、本物のアプリの流れで画面を開く。
 */
@Volatile
internal var downloadOverride: ((url: String) -> ByteArray)? = null

/** 2xx でない応答（[download] が投げる）。 */
internal class HttpStatusException(val status: Int) : java.io.IOException("HTTP $status")

/** 割り振りの ID を作るのを 1 回にする（先読みは並んで取りに行くので、別々の ID を作って覚え直さない）。 */
private val bucketLock = Any()

/**
 * 配信の段階的な公開（試す版を一部の端末にだけ返す）・言語の版が使う見出し（`tools/hosting` の README の「段階的な公開」。iOS の
 * `publishedClientHeaders` と同じ）。割り振りの ID は、初めて取るときに作る乱数（UUID）をこの端末に覚える。個人を特定できる値は送らない。
 */
internal fun publishedClientHeaders(context: Context): Map<String, String> {
    val bucket = synchronized(bucketLock) {
        val preferences = context.getSharedPreferences("sdui-example", Context.MODE_PRIVATE)
        preferences.getString("rolloutBucket", null) ?: UUID.randomUUID().toString().also {
            preferences.edit().putString("rolloutBucket", it).apply()
        }
    }
    val version = runCatching {
        @Suppress("DEPRECATION")
        val info = if (Build.VERSION.SDK_INT >= 33) {
            context.packageManager.getPackageInfo(context.packageName, android.content.pm.PackageManager.PackageInfoFlags.of(0))
        } else {
            context.packageManager.getPackageInfo(context.packageName, 0)
        }
        info.versionName
    }.onFailure { android.util.Log.w("SduiNative", "cannot read the app version", it) }.getOrNull()
    return buildMap {
        put("X-JsonUI-Bucket", bucket)
        put("X-JsonUI-Platform", "android")
        // ライブラリの版。配信はこの版で読めない新しい画面の代わりに、読める一番新しい公開済みの版を返す（#1068）。
        put("X-JsonUI-Library-Version", SduiNative.VERSION)
        version?.let { put("X-JsonUI-App-Version", it) }
        // 端末の言語。配信は画面に言語の版があれば、合う版を返す（無ければ元の日本語の画面。#1626・仕様 16 節）。
        put(SduiLocale.HEADER_NAME, SduiLocale.device().tag)
    }
}

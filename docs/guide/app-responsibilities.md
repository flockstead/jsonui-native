# アプリが受け持つこと

sdui-json-native は、受け取った JSON を描き、アクションを実行するところまでを受け持ちます。ネットワーク・保存・認証・解析・文言・遷移の行き先のように、アプリごとに答えが違うものは、ライブラリは「口」だけを持ち、中身はアプリが渡します（ライブラリは HTTP を叩かず、ファイルにも書きません）。

このガイドは、本番のアプリに組み込むときに、アプリの側で何を用意し、どう書くとよいかをまとめたものです。渡し方の基本（修飾子と `SduiConfiguration`）は [導入ガイド](getting-started.md) の 3 節にあるので、先にそちらを読んでください。決まりそのものは [仕様](../spec/schema-v1.md) と [画面の取得](../spec/screen-loading.md) にあります。

## 0. 全体の分担

| 機能 | ライブラリが持つもの | アプリが用意するもの | 節 |
| --- | --- | --- | --- |
| 画面の取得とキャッシュ | 出す順番（キャッシュ → 取得 → フォールバック）、`maxAge`、取得し直す時機 | ディスクへの保存、キャッシュの鍵 | 1 |
| 同梱の画面 | 取得もキャッシュも無いときに出す | 同梱する JSON と、その更新 | 2 |
| 通信と認証 | `request` を JSON のまま fetcher に渡す、入力欄の `contentType` を OS の自動入力に写す | URL の組み立て、トークン、ヘッダ、エラーの形、ドメインとアプリの結び付け（自動入力） | 3 |
| テーマ | `@color/…` などの解決、ライト・ダーク | テーマの JSON の取得と保存 | 4 |
| 部品の束 | 画面のパースで束の部品を展開する | 束の JSON の取得と保存、束の誤りの報告 | 4 |
| 多言語 | `t(key, …)` の埋め込み、`start`・`end` の反転 | 文言の表、言語の選び方、数値・日付の整形 | 5 |
| 解析と報告 | `track` を評価して渡す、壊れた所の報告 | 解析 SDK・集計への送信 | 6 |
| アプリ独自の処理 | `custom` アクションと未知の `type` を渡す | ログアウト・共有などの処理、ネイティブの部品 | 7 |
| 画面の遷移 | 標準のホスト（`SduiNavigationHost`）、下のタブ（`SduiTabHost`） | 開いてよい画面の表、骨格の取得、ディープリンク、Push 通知のタップ | 8 |
| 読み込み中・エラー・空 | `async` のスロット、取得の状態 | 既定のプレースホルダ、画像の読み込み | 9 |
| 版と互換 | 知らないものを読み飛ばす、報告 | 読める版をサーバに伝える、出し分け | 10 |
| 公開と巻き戻し | — | 配信元の運用（`tools/hosting` を使うなら管理 API から） | 11 |

コード例は、iOS は SwiftUI（iOS 16。`@Observable` を使わない）、Android は Jetpack Compose です。`AppAPI`・`AppHttp` のようにアプリの側の型は、名前だけの置き換え用です。

## 1. 画面の取得とキャッシュ

画面ごと JSON を取得するなら `SduiScreenView` を使います（[導入ガイド](getting-started.md#サーバから画面を取得して描く)）。何を先に出し、いつ取り直すかはライブラリが決めます。アプリが決めるのは、**どこに保存するか** と **何を鍵にするか** の 2 つです（仕様は [画面の取得](../spec/screen-loading.md) の 4 節と 6 節）。

### 1.1 ディスクに保存する

同梱の `SduiMemoryScreenCache` はメモリだけなので、アプリを起動し直すと消えます。起動直後から前回の画面を出すには、`SduiScreenCache`（`read`・`write`）をディスクで実装します。下の 2 つは同じファイルの形（`{"document": …, "storedAtMillis": …}`）で、1 リクエストを 1 ファイルにします。

```swift
import CryptoKit
import Foundation
import SduiNative

/// 画面とテーマの JSON をファイルに置くキャッシュ。1 リクエスト = 1 ファイル。
actor FileScreenCache: SduiScreenCache {
    private let directory: URL

    init(directory: URL = URL.cachesDirectory.appending(path: "sdui")) {
        self.directory = directory
    }

    func read(_ request: JsonValue) throws -> SduiScreenCacheEntry? {
        let file = fileURL(request)
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        let saved = try JsonValue.parse(Data(contentsOf: file))
        guard let document = saved["document"], let millis = saved["storedAtMillis"]?.numberValue else { return nil }
        return SduiScreenCacheEntry(document: document, storedAt: Date(timeIntervalSince1970: millis / 1000))
    }

    func write(_ request: JsonValue, document: JsonValue) throws {
        let saved: JsonValue = ["document": document, "storedAtMillis": .number((Date().timeIntervalSince1970 * 1000).rounded())]
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try Data(saved.canonicalJSON.utf8).write(to: fileURL(request), options: .atomic)
    }

    /// すべて消す（ログアウトしたときなど）。
    func removeAll() throws {
        guard FileManager.default.fileExists(atPath: directory.path) else { return }
        try FileManager.default.removeItem(at: directory)
    }

    private func fileURL(_ request: JsonValue) -> URL {
        // 鍵はリクエストの正規化した JSON（キーの順番によらない）。ファイル名に使えるようハッシュにする。
        let digest = SHA256.hash(data: Data(request.canonicalJSON.utf8))
        return directory.appending(path: digest.map { String(format: "%02x", $0) }.joined() + ".json")
    }
}
```

```kotlin
/** 画面とテーマの JSON をファイルに置くキャッシュ。1 リクエスト = 1 ファイル。 */
class FileScreenCache(private val directory: File) : SduiScreenCache {
    private val writeLock = Mutex() // 呼ばれた順に書く（Mutex は待った順に通す）

    override suspend fun read(request: JsonValue): SduiScreenCacheEntry? = withContext(Dispatchers.IO) {
        val file = fileFor(request)
        if (!file.exists()) return@withContext null
        val saved = JsonValue.parse(file.readBytes())
        val document = saved["document"] ?: return@withContext null
        val millis = saved["storedAtMillis"]?.numberValue ?: return@withContext null
        SduiScreenCacheEntry(document, millis.toLong())
    }

    override suspend fun write(request: JsonValue, document: JsonValue) {
        val saved = JsonValue.Object(
            mapOf("document" to document, "storedAtMillis" to JsonValue.Number(System.currentTimeMillis().toDouble())),
        )
        writeLock.withLock {
            withContext(Dispatchers.IO) {
                directory.mkdirs()
                val target = fileFor(request)
                val temp = File(directory, target.name + ".tmp")
                temp.writeText(saved.canonicalJson)
                if (!temp.renameTo(target)) throw IOException("cannot replace ${target.name}")
            }
        }
    }

    /** すべて消す（ログアウトしたときなど）。 */
    suspend fun clear() {
        writeLock.withLock { withContext(Dispatchers.IO) { directory.deleteRecursively() } }
    }

    private fun fileFor(request: JsonValue): File {
        // 鍵はリクエストの正規化した JSON（キーの順番によらない）。ファイル名に使えるようハッシュにする。
        val digest = MessageDigest.getInstance("SHA-256").digest(request.canonicalJson.toByteArray())
        return File(directory, digest.joinToString("") { "%02x".format(it) } + ".json")
    }
}

// 例: val screenCache = remember { FileScreenCache(File(context.cacheDir, "sdui")) }
```

- 読み書きで投げたものは、ライブラリが `screenLoadFailed` として報告し、キャッシュが無いものとして続けます。壊れたファイルで画面が出なくなることはありません。
- 1 つの画面の中では、ライブラリが前の `write` の終わりを待ってから次を呼びます。別の画面が同じリクエストを同時に書くことはあるので、遅れて終わった古い書き込みで新しいものを上書きしないよう、書く順番をキャッシュの側でも守ってください（上の例は、iOS は actor の中で書き終えるまで次を受けない形、Android は `Mutex`）。
- 置き場所は、iOS は `Caches`、Android は `cacheDir` がおすすめです。OS に消されても、取り直すかフォールバックを出すだけです。

### 1.2 キャッシュの鍵

鍵は `SduiScreenView` に渡したリクエストそのものです。**同じリクエストで中身が変わりうるもの** は、リクエストに入れてください。

```swift
let request: JsonValue = ["screen": "home", "locale": .string(locale)]
SduiScreenView(request: request, cache: screenCache, maxAge: 60, fallback: bundled.home)
```

```kotlin
val request = JsonValue.Object(mapOf("screen" to JsonValue.Str("home"), "locale" to JsonValue.Str(locale)))
SduiScreenView(request, cache = screenCache, maxAge = 60.0, fallback = bundled.home)
```

- **言語**: 言語ごとに JSON を返すなら、必ず入れます（入れないと、言語を切り替えても前の言語の画面がキャッシュから出ます）。
- **ログインしている人**: 人ごとに画面が違うなら入れます。入れない場合も、ログアウトしたらキャッシュを消してください（上の `removeAll` / `clear`）。前の人の画面が出るのを防ぎます。
- **アプリの版**: アプリを更新した後に古い形の JSON を出したくないなら、版を入れるか、更新後の初回起動でキャッシュを消します。
- 鍵に入れたものは、そのまま fetcher にも届きます（3 節）。fetcher はそれを URL・ヘッダに変えます。
- 言語の切り替えなどで違うリクエストを渡すと、iOS・Android とも読み込み役を作り直し、取り直します。

### 1.3 `maxAge` の選び方

`maxAge`（秒）より新しいキャッシュは、取得せずにそのまま出します。古ければ、キャッシュを出してから裏で取り直し、届いたら描き直します（そのとき画面の `state` は初めからになります）。

- 公開した画面をすぐ届けたい・巻き戻しを早く効かせたい（11 節）なら、短く（数十秒〜数分）するか、`nil` / `null`（毎回取り直す）にします。
- 取り直しで画面が入れ替わると、入力の途中の `state` も初めに戻ります。入力の多い画面は、`maxAge` を長めにして、表示中には入れ替わりにくくします。
- 毎回取りに行っても、配信元が `ETag` を返すなら、HTTP の層（`URLSession`・OkHttp のキャッシュ）で 304 にでき、通信量はほとんど増えません。

## 2. 同梱の画面（フォールバック）

初めての起動でオフラインのときなど、取得もキャッシュも無いときは `fallback` を出します。無ければ、アプリのプレースホルダの `error`（9 節）になります。起動直後に必ず通る画面（ホーム・ログインの前の案内など）には、同梱を用意してください。

```swift
/// アプリに同梱した画面（ビルドに入れた screens/*.json）。
enum BundledScreens {
    static func load(_ name: String) -> JsonValue? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "json", subdirectory: "screens") else { return nil }
        do {
            return try JsonValue.parse(Data(contentsOf: url))
        } catch {
            assertionFailure("bundled screen \(name) is broken: \(error)") // ビルドの誤り。テストでも読む
            return nil
        }
    }
}
```

```kotlin
/** アプリに同梱した画面（assets/screens/*.json）。 */
fun loadBundledScreen(context: Context, name: String): JsonValue? = try {
    context.assets.open("screens/$name.json").use { JsonValue.parse(it.readBytes()) }
} catch (e: IOException) {
    Log.e("SduiNative", "bundled screen $name is missing", e)
    null
} catch (e: JsonValueParseException) {
    Log.e("SduiNative", "bundled screen $name is broken", e)
    null
}
```

- 同梱の JSON は、ビルドのときに配信元の公開中の版から取り込むと、配信との差が開きません（リリースの手順に入れる）。
- フォールバックは、キャッシュがあるときには出ません。「いつも出す最低限の画面」ではなく「何も無いときの画面」です。
- 同梱の JSON が読めることを、アプリのテストで確かめてください（`SduiDocument.parse` が通り、`issues` が空）。読めないフォールバックは、ライブラリが `screenLoadFailed`（場所 `screen.fallback`）として報告し、無いものとして扱います。

## 3. 通信と認証（fetcher）

画面の `data`・`request` アクション・`SduiScreenView` の取得は、どれもアプリの fetcher に JSON のまま届きます。URL・トークン・ヘッダ・再試行はアプリが決めます。

下の例は、`{"screen": 名前}` と `{"theme": …}` を配信元（認証なし）、`{"endpoint": …, "params": …}` をアプリの API（認証つき）へ振り分けます。

```swift
struct AppFetcher: SduiDataFetcher {
    let cdn: URL              // 画面・テーマの配信元（例: https://cdn.example.com/v1/）
    let api: AppAPI           // アプリの API（トークンはこの中で付ける。下）
    let session: URLSession

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        if let name = request["screen"]?.stringValue {
            // 画面の名前はサーバの JSON（navigate の route）から来るので、パスに入れる前に形を確かめる
            guard name.wholeMatch(of: #/[A-Za-z0-9][A-Za-z0-9_-]{0,63}/#) != nil else { throw SduiError("bad screen name") }
            return try await get(cdn.appending(path: "screens/\(name)"), locale: request["locale"]?.stringValue)
        }
        if request["theme"] != nil {
            return try await get(cdn.appending(path: "theme"), locale: nil)
        }
        guard let endpoint = request["endpoint"]?.stringValue else { throw SduiError("unknown request") }
        return try await api.call(endpoint, params: request["params"] ?? .null)
    }

    private func get(_ url: URL, locale: String?) async throws -> JsonValue {
        var urlRequest = URLRequest(url: url)
        urlRequest.setValue(String(SduiDocument.supportedVersion), forHTTPHeaderField: "Sdui-Version") // 10 節
        if let locale { urlRequest.setValue(locale, forHTTPHeaderField: "Accept-Language") }
        let (data, response) = try await session.data(for: urlRequest)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            throw SduiError("HTTP \(status)", data: ["status": .number(Double(status))])
        }
        return try JsonValue.parse(data)
    }
}
```

```kotlin
class AppFetcher(
    private val cdn: String,    // 画面・テーマの配信元（例: "https://cdn.example.com/v1/"）
    private val api: AppAPI,    // アプリの API（トークンはこの中で付ける。下）
    private val http: AppHttp,  // アプリの HTTP クライアント（OkHttp など）
) : SduiDataFetcher {
    override suspend fun fetch(request: JsonValue): JsonValue {
        request["screen"]?.stringValue?.let { name ->
            // 画面の名前はサーバの JSON（navigate の route）から来るので、パスに入れる前に形を確かめる
            if (!SCREEN_NAME.matches(name)) throw SduiError("bad screen name")
            return get("${cdn}screens/$name", request["locale"]?.stringValue)
        }
        if (request["theme"] != null) return get("${cdn}theme", null)
        val endpoint = request["endpoint"]?.stringValue ?: throw SduiError("unknown request")
        return api.call(endpoint, request["params"] ?: JsonValue.Null)
    }

    private suspend fun get(url: String, locale: String?): JsonValue {
        val headers = buildMap {
            put("Sdui-Version", SduiDocument.SUPPORTED_VERSION.toString()) // 10 節
            if (locale != null) put("Accept-Language", locale)
        }
        val response = http.get(url, headers)
        if (response.status !in 200..299) {
            throw SduiError("HTTP ${response.status}", JsonValue.Object(mapOf("status" to JsonValue.Number(response.status.toDouble()))))
        }
        return JsonValue.parse(response.body)
    }

    private companion object {
        val SCREEN_NAME = Regex("[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
    }
}
```

### API のリクエストを型で宣言する（`SduiAppRequests`）

`{"endpoint": …, "params": …}` を名前の文字列で振り分けて `params` を手で読む代わりに、リクエストを型で宣言できます。名前と `params` の読み方はアクション（7 節の「型で宣言する」）と同じで、case・子のクラスの名前（先頭を小文字）が `endpoint`、値のラベル・プロパティが `params` のキーです。型に無いリクエスト（`{"screen": …}`・`{"theme": …}` など）は `next` の fetcher（上の `AppFetcher`）に渡ります。

```swift
enum AppRequest: SduiAppRequest {
    case product(id: String)                  // { "endpoint": "product", "params": { "id": "${item.id}" } }
    case reviews(id: String, cursor: String?) // Optional のキーは省ける
    case featured                             // params は省ける
}

let fetcher = SduiAppRequests(AppRequest.self, next: AppFetcher(…)) { request in
    switch request {                          // case を足すと、書き忘れはコンパイルで分かる
    case let .product(id): try await api.product(id)       // 戻り値は Encodable（Product など）
    case let .reviews(id, cursor): try await api.reviews(id, cursor: cursor)
    case .featured: try await api.featured()
    }
}
SduiView(document: document).sduiDataFetcher(fetcher)
```

```kotlin
@Serializable sealed interface AppRequest : SduiAppRequest {
    @Serializable data class Product(val id: String) : AppRequest
    @Serializable data class Reviews(val id: String, val cursor: String? = null) : AppRequest
    @Serializable data object Featured : AppRequest
}

val fetcher = sduiAppRequests<AppRequest>(next = AppFetcher(…)) { request ->
    when (request) {
        is AppRequest.Product -> sduiValue(api.product(request.id))   // Product は @Serializable
        is AppRequest.Reviews -> sduiValue(api.reviews(request.id, request.cursor))
        AppRequest.Featured -> sduiValue(api.featured())
    }
}
SduiConfiguration(dataFetcher = fetcher) { SduiView(document) }
```

- 応答は、Swift は `Encodable` の値（`JsonValue` も可）をそのまま返し、Kotlin は `sduiValue(…)` で sdui-json-native の値にするか `JsonValue` を返します（Kotlin は型ごとの serializer がコンパイル時に要るため）。どちらも `nil`・`null` のプロパティはキーを書かず、既定値のプロパティは書きます。
- 両方で同じ JSON になるように、応答の型は次を守ってください。辞書のキーは文字列（Swift で enum をキーにするなら `CodingKeyRepresentable` を宣言する。しないと配列になる）。値の付いた case の enum・子のある sealed は入れない（形が変わる）。日時は ISO 8601 の文字列にし（Swift の `Date` はミリ秒までの文字列になる）、文字列のまま比べずに式の `timestamp()` で読む。
- 名前はあるが `params` の形が合わない（キーが無い・型が違う・`"3"` のような引用された数）ときは、取得せずに `"<名前>: params do not match: …"` の失敗になります。理由は失敗の `message` に入ります（`data` なら `data.<名前>.error.message`、`request` アクションなら `onFailure` の `result.error.message`）。サーバの JSON の誤りなので、`report` を渡せば `invalidDataSource`（場所 `request:<名前>`）も報告されます。省けるキーは、Swift の `Optional`・Kotlin の null 可の型（`String?`。`= null` は書かなくてよい）だけです（Swift の合成した `Decodable` は、ほかの既定値を読まない）。
- 応答を JSON にできない（`Double.nan` など）ときは `"<名前>: the response cannot be encoded"` の失敗で、理由は `report` に流れます。型の宣言の誤り（Swift の enum でない・Kotlin の sealed でない）は、`endpoint` のあるリクエストがどれも失敗になり、`report` に流れます。
- 名前に `.` などがあって case・クラスの名前にできない（`cafe.product` など）ときは、Swift は `enum CodingKeys: String, CodingKey { case cafeProduct = "cafe.product" … }`（case をすべて書く）、Kotlin は子のクラスに `@SerialName("cafe.product")` を付けます。
- 型にあるリクエストは購読（`values`）せず、1 回だけ取得します。キャッシュを購読したいリクエストは、`next` の fetcher に書いてください。
- 振る舞いは共有の表 `schema/samples/app-types/requests.json` で両方そろえてあります。

### トークン

- **トークンは JSON にも `env` にも入れません。** fetcher の中（アプリの API クライアント）で付けます。画面の JSON は配信元が誰にでも返すもので、`env` の値は式から読めるので、`track` の `params` などから外に出てしまいます。
- **配信元には送りません。** 画面・テーマの配信元と、アプリの API は分けて、トークンは API にだけ付けます（上の例の振り分け）。
- **期限切れは fetcher の中で直します。** 401 なら 1 回だけトークンを更新してやり直し、それでも 401 なら失敗にします。画面の側には、失敗の形（`SduiError` の `data`）だけを見せます。

```swift
// AppAPI の中（アプリのコード）。send・tokens はアプリのもの。
func call(_ endpoint: String, params: JsonValue) async throws -> JsonValue {
    var (data, status) = try await send(endpoint, params, token: tokens.current())
    if status == 401 { // 期限切れなら 1 回だけ更新してやり直す
        (data, status) = try await send(endpoint, params, token: tokens.refresh())
    }
    guard (200..<300).contains(status) else {
        throw SduiError(status == 401 ? "unauthorized" : "HTTP \(status)", data: ["status": .number(Double(status))])
    }
    return try JsonValue.parse(data)
}
```

画面の JSON は、失敗を `onFailure` の `${result.error.message}`・`${result.error.data}` で受けます。ログインし直しが要るときの遷移は、アプリに頼みます（7 節の `custom`）。

```json
{
  "type": "request",
  "request": { "endpoint": "cart.add", "params": { "id": "${item.id}" } },
  "onFailure": {
    "type": "if",
    "condition": "${result.error.data.status == 401}",
    "then": { "type": "custom", "name": "requireLogin" },
    "else": { "type": "toast", "message": "${t('cart.addFailed') ?? '追加できませんでした'}" }
  }
}
```

- `SduiError` 以外の例外は、ライブラリが `message` を固定の `request failed` にし、中身は報告に流します（サーバの内部の文言を画面に出さないため）。画面に見せたい失敗だけを `SduiError` で投げてください。
- アプリの側で値が変わるもの（カートの数など）を購読させたいときは、fetcher の `values(_:)` を書きます（[導入ガイド](getting-started.md#データの取得fetcher)）。

### ログイン情報の自動入力

ログイン・会員登録の欄は、JSON の `textField` に `contentType` を書くだけで、OS の自動入力（保存したパスワード・強いパスワードの提案・SMS のワンタイムコード）の候補が出ます（仕様 13.1 節）。ライブラリは iOS の `textContentType`、Android の Compose の自動入力の `ContentType` に写します。

```json
[
  {
    "type": "textField",
    "props": { "bind": "login.id", "contentType": "username", "keyboard": "email", "submitLabel": "next" },
    "onSubmit": { "type": "focus", "id": "password" }
  },
  { "type": "textField", "id": "password", "props": { "bind": "login.password", "contentType": "password", "secure": true, "submitLabel": "go" } }
]
```

ID の欄で確定キー（`next`）を押すと、`focus` アクションでパスワードの欄に移ります（仕様 9 節）。`focus` はライブラリが行うので、アプリのハンドラに書くものはありません。

| `contentType` | 使う欄 |
| --- | --- |
| `username`・`email` | ログインの ID（パスワードの欄と同じ画面に置く） |
| `password` | ログインのパスワード（`secure: true`） |
| `newPassword` | 会員登録・パスワードの変更（強いパスワードを提案させる。iOS は下の Associated Domains の結び付けが要る） |
| `oneTimeCode` | SMS・メールで届いた確認コード |

保存したパスワードを **そのアプリのサイトのもの** として出させる（ほかのサイトのパスワードと混ぜず、Web で保存したものをアプリでも使う）には、アプリとドメインを結び付けます。これはアプリとサーバの設定で、JSON には書きません。以下の `example.com`・`com.example.app` は置き換え用の名前です。

**iOS（Associated Domains）**

1. Xcode の Signing & Capabilities で Associated Domains を足し、`webcredentials:example.com` を書きます（エンタイトルメントの `com.apple.developer.associated-domains`）。
2. サーバの `https://example.com/.well-known/apple-app-site-association` に、次の JSON を置きます（HTTPS で、転送なしに返す。拡張子は付けない）。`ABCDE12345` はチームの ID です。

```json
{ "webcredentials": { "apps": ["ABCDE12345.com.example.app"] } }
```

- 結び付けが無くても、利用者はキーボードの上の鍵の印から保存したパスワードを選べます。結び付けると、そのドメインのものが最初に候補に出て、`newPassword` の欄で強いパスワードの提案と保存先のドメインが決まります。
- SMS のコードは結び付けなしでも候補に出ます。メッセージの最後の行を `@example.com #123456` の形にすると、そのドメインのアプリにだけ出ます（ほかのアプリに入れさせない）。

**Android（Digital Asset Links）**

1. サーバの `https://example.com/.well-known/assetlinks.json` に、次の JSON を置きます（HTTPS で、転送なしに `application/json` で返す）。指紋はリリースの署名鍵の SHA-256 です（Google Play のアプリ署名を使うなら、Play Console の「アプリの署名」の鍵。開発用のビルドの鍵も確かめるなら並べて書く）。

```json
[{
  "relation": ["delegate_permission/common.get_login_creds"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.example.app",
    "sha256_cert_fingerprints": ["12:34:56:...:AB"]
  }
}]
```

2. アプリの側からもサイトを指すときは、`AndroidManifest.xml` の `<application>` に `<meta-data android:name="asset_statements" android:resource="@string/asset_statements" />` を置き、文字列の資源に `[{"include": "https://example.com/.well-known/assetlinks.json"}]` を書きます（`strings.xml` では引用符を `\"` と書く）。

- 自動入力を出すのは、端末で選ばれている自動入力のサービス（Google のパスワード マネージャーなど）です。結び付けると、Web で保存したパスワードがアプリでも候補に出ます。
- SMS のコードを利用者の操作なしに読み取る（SMS Retriever API）のは、アプリのコードの仕事です（sdui-json-native には口がありません）。

**確かめ方**: 実機で、Web でそのドメインに保存したパスワードがアプリのログインの欄の候補に出るかを見ます。結び付けの JSON は、アプリを入れたとき・更新したときに読まれます。iOS は端末ではなく Apple の CDN が取りに行くので、置いてから反映まで時間がかかります。開発中は `webcredentials:example.com?mode=developer` と書き、端末の「設定 > デベロッパ」で関連ドメインの開発を有効にすると、端末が直接取りに行きます。パスキーで入るときは、JSON から `custom` アクションでアプリに頼み、アプリが OS のパスキーの API（iOS の `ASAuthorizationController`、Android の Credential Manager）を呼びます。

## 4. テーマ（`/v1/theme`）

テーマ（`@color/…`・`@space/…`・`@style/…` の表。仕様 15 節）をサーバから配るなら、アプリが取得して `SduiTheme.parse` で読み、ホストの外側に渡します。画面と同じく、キャッシュを先に使い、裏で取り直します。キャッシュは 1 節のものを使い回せます。

ブランドの違うアプリを 1 つの配信で扱うなら、アプリの骨格（仕様 18 節）の `theme` にテーマの名前を書き、アプリはその名前のテーマ（配信（tools/hosting）なら `/v1/themes/<名前>`）を取ります。骨格が `theme` を書かなければ既定の `/v1/theme` を使います。ライブラリはテーマを取りに行かないので、どちらを取るかはアプリが `SduiAppDocument.theme` を見て決めます。

```swift
struct RootView: View {
    let fetcher: AppFetcher
    let cache: FileScreenCache
    @State private var theme = SduiTheme.parse(BundledScreens.load("theme") ?? .object([:]), report: nil) // 同梱の既定（2 節と同じ読み方で、screens/theme.json に置いた例）

    var body: some View {
        SduiNavigationHost(root: "home", canOpen: AppRoutes.canOpen) { entry, _ in
            AppScreen(entry: entry)
        }
        .sduiTheme(theme)
        .sduiDataFetcher(fetcher)
        .task { await loadTheme() }
    }

    private func loadTheme() async {
        let request: JsonValue = ["theme": "current"]
        do {
            if let cached = try await cache.read(request) { theme = SduiTheme.parse(cached.document, report: logIssue) }
            let json = try await fetcher.fetch(request)
            theme = SduiTheme.parse(json, report: logIssue)
            try await cache.write(request, document: json)
        } catch {
            logger.warning("theme: \(error)") // 取れなければ、キャッシュか同梱のテーマのまま
        }
    }
}
```

```kotlin
@Composable
fun rememberAppTheme(fetcher: SduiDataFetcher, cache: SduiScreenCache, bundled: SduiTheme): SduiTheme {
    var theme by remember { mutableStateOf(bundled) }
    LaunchedEffect(fetcher, cache) {
        val request = JsonValue.Object(mapOf("theme" to JsonValue.Str("current")))
        try {
            cache.read(request)?.let { theme = SduiTheme.parse(it.document, report = ::logIssue) }
            val json = fetcher.fetch(request)
            theme = SduiTheme.parse(json, report = ::logIssue)
            cache.write(request, json)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("SduiNative", "theme", e) // 取れなければ、キャッシュか同梱のテーマのまま
        }
    }
    return theme
}

// 同梱の既定は 2 節と同じ読み方で: val bundledTheme = SduiTheme.parse(loadBundledScreen(context, "theme") ?: JsonValue.Object(emptyMap()), report = null)
// SduiConfiguration(theme = rememberAppTheme(fetcher, screenCache, bundledTheme), dataFetcher = fetcher) { SduiNavigationHost(…) }
```

- テーマは画面より先に要ります。同梱の既定のテーマを持ち、起動直後はそれで描きます（取得を待って画面を止めない）。
- テーマが後から変わると、その場で描き直します。色が一瞬で変わるのを避けたいなら、取得した版を次の起動から使う（今回は保存だけする）形にもできます。
- テーマの JSON の誤り（知らない色の書き方など）は `invalidTheme` で報告され、その値だけが無視されます。
- テーマをホストの外側に渡すと、`appearance` の固定（ライト・ダーク）がバーと背景にも効きます（[導入ガイド](getting-started.md#ライトとダーク)）。

### 部品の束（いくつもの画面で使う部品）

いくつもの画面で同じ部品（一覧の行・カードなど）を使うなら、画面とは別の JSON（部品の束。[仕様](../spec/schema-v1.md) の 1.6 節）にまとめて配れます。アプリが取得して `SduiComponentLibrary.parse` で読み、`SduiScreenView` の `componentLibrary` に渡します。画面の `@component/名前` は、画面の `components` に無ければ束から探します。取り方はテーマと同じで、キャッシュを先に使い、裏で取り直します。配信（tools/hosting）を使うなら、束は `/v1/components/<名前>` に公開でき、manifest の `components` に版のハッシュが載ります。

```swift
struct AppScreen: View {
    let request: JsonValue
    let library: SduiComponentLibrary // RootView が取得して持つ（テーマの loadTheme と同じ形）

    var body: some View {
        SduiScreenView(request: request, cache: screenCache, maxAge: 60, componentLibrary: library)
    }
}

// 束を読むとき（RootView の中）。束の誤りは、ここで 1 回だけ報告へ流す（画面のパースでは流さない）。
func readLibrary(_ json: JsonValue) -> SduiComponentLibrary? {
    guard let library = try? SduiComponentLibrary.parse(json) else {
        logger.warning("component library: root is not an object") // 前の束のまま
        return nil
    }
    library.issues.forEach(logIssue)
    return library
}
```

```kotlin
@Composable
fun AppScreen(request: JsonValue, library: SduiComponentLibrary) {
    // 束は中身で比べるので、同じ JSON を読み直しただけなら作り直さない。違う束を渡せば、画面を取り直してパースし直す。
    SduiScreenView(request, cache = screenCache, maxAge = 60.0, componentLibrary = library)
}

// 束を読むとき。束の誤りは、ここで 1 回だけ報告へ流す。
fun readLibrary(json: JsonValue): SduiComponentLibrary? = try {
    SduiComponentLibrary.parse(json).also { it.issues.forEach(::logIssue) }
} catch (e: SduiDocumentException) {
    Log.w("SduiNative", "component library", e) // 前の束のまま
    null
}
```

- 束は画面をパースするときに使います。束を差し替えても、パース済みの `SduiDocument` はそのままです。`SduiScreenView` に違う束を渡せば、iOS・Android とも画面を読み込み直します。
- 束が届く前に画面を出すと、束の部品は描かれず `invalidNode` の報告になります。起動直後に要る束は同梱し（2 節と同じ読み方）、同梱の束で描き始めてください。
- 画面に同じ名前の部品があれば、画面の部品が勝ちます。束の部品の中で使う部品は、束の中だけから探します。
- 束を新しくして部品を足すときは、古い束のアプリでもその画面が描けるか（10 節）を確かめてから、画面で使い始めます。

## 5. 多言語

やり方は 2 つで、同じ画面に混ぜられます（仕様 16 節）。

- **言語ごとの JSON をサーバが返す。** 1.2 節のとおりリクエストに言語を入れ、fetcher が URL・ヘッダにします。配信元が言語で出し分けない（このリポジトリの `tools/hosting` もそうです）なら、言語ごとに別の名前で公開し（`home`・`home-en`）、fetcher が名前を選びます。
- **アプリの文言の表をキーで引く。** JSON に `${t('cart.title')}` と書き、アプリが `SduiStrings` を渡します。アプリの中の文言とそろえたいときに向きます。

### 言語を決めて伝える（`SduiLocale`）

言語ごとの JSON を返すサーバには、アプリの取得係が今の言語を伝えます（ライブラリは HTTP を叩きません。仕様 16 節）。値の読み方と付け方は `SduiLocale` でそろえます。

- 既定は端末の言語（`SduiLocale.device`）。アプリ内の言語設定があれば、その値で上書きします。
- 画面・アプリの骨格（下のタブ）・部品の束とデータの取得に `Accept-Language: <タグ>` を付けます（配信はどれも言語の版を選びます）。見出しを付けられない取得では、`appendingQuery` で URL に `?locale=<タグ>` を付けます（両方あるときはクエリが勝ちます）。
- 同じ値を、リクエスト（キャッシュの鍵。1.2 節）と `env.locale` に入れます。言語を切り替えたら、両方を変えて作り直します。データソースは `reloadOn: ["env.locale"]` で取り直します。

```swift
enum AppLocale {
    /// アプリ内の言語設定（無ければ端末の言語）。
    static var current: SduiLocale {
        UserDefaults.standard.string(forKey: "language").flatMap { SduiLocale(tag: $0) } ?? .device
    }
}

// fetcher の中（3 節）
urlRequest.setValue(AppLocale.current.tag, forHTTPHeaderField: SduiLocale.headerName)
// 見出しを付けられない API なら
let url = URL(string: AppLocale.current.appendingQuery(to: "https://api.example.com/campaign"))

// 画面
let locale = AppLocale.current.tag
SduiScreenView(request: ["screen": "home", "locale": .string(locale)], env: ["locale": .string(locale)])
```

```kotlin
object AppLocale {
    /** アプリ内の言語設定（無ければ端末の言語）。 */
    fun current(preferences: SharedPreferences): SduiLocale =
        preferences.getString("language", null)?.let(SduiLocale::parse) ?: SduiLocale.device()
}

// fetcher の中（3 節）
connection.setRequestProperty(SduiLocale.HEADER_NAME, AppLocale.current(preferences).tag)

// 画面（端末の言語の切り替えに合わせて読み直すなら、LocalConfiguration.current.locales[0] から parse する）
val locale = JsonValue.Str(AppLocale.current(preferences).tag)
SduiScreenView(
    JsonValue.Object(mapOf("screen" to JsonValue.Str("home"), "locale" to locale)),
    env = JsonValue.Object(mapOf("locale" to locale)),
)
```

### 文言の表を渡す

言語を切り替えるアプリは、表そのものでなく「今の言語で引く関数」を渡し、`env.locale` を書き換えて描き直します（仕様 16 節）。

```swift
// 今の言語の .lproj の表「SduiNative.strings」を引く（AppLocale.bundle はアプリが言語ごとに選んだ Bundle）。
// 無いキーは nil（既定では、無いとキーそのものが返る）。
let strings = SduiStrings { key in
    let missing = "\u{0}"
    let text = AppLocale.bundle.localizedString(forKey: key, value: missing, table: "SduiNative")
    return text == missing ? nil : text
}

SduiNavigationHost(root: "home") { entry, _ in AppScreen(entry: entry) }
    .sduiStrings(strings)
```

```kotlin
// strings.xml の sdui_<キーの . を _ にしたもの> を引く。無いキーは null。
val strings = remember(context) {
    SduiStrings { key ->
        val id = context.resources.getIdentifier("sdui_" + key.replace('.', '_'), "string", context.packageName)
        if (id == 0) null else context.getString(id)
    }
}

SduiConfiguration(strings = strings) { SduiNavigationHost(root = "home") { entry, _ -> AppScreen(entry) } }
```

- 文言の表をサーバから配るなら、`{"cart.title": "カート", …}` を取得して `SduiStrings(table)` で作れます（取得と保存は 4 節のテーマと同じ形）。
- 無いキーは `null` になり `missingString` が報告されます。JSON では `t('cart.title') ?? 'カート'` のように既定の文言を書いておくと、古いアプリでも空になりません。

### 数値・日付の整形

3 桁区切りと金額は、組み込みの `formatNumber`・`formatCurrency` で書けます（`"${formatCurrency(data.product.value.price, 'JPY')}"` → `¥1,200`。仕様 5.4 節）。端末の設定を読まず、`ja`・`en` の書き方に決めてあるので、両プラットフォームで同じ文字になります。

日付と時刻は `formatDate` で書けます（`"${formatDate(item.createdAt, 'M/d(E) H:mm', env.locale, env.timeZone)}"` → `11/23(月) 19:00`）。月・曜日の名前は、英語・日本語・中国語（繁体字・簡体字）・韓国語で出せます（ほかの言語は英語）。時差はタイムゾーンの名前ではなく `+09:00` の形で、アプリが `env.timeZone` などに入れて渡します（夏時間のある地域では、その時点の時差を入れ直します）。

「3分前」は `relativeTime`、カウントダウンは `formatDuration` で書けます（`"${relativeTime(item.postedAt, env.now, env.locale)}"`・`"あと${formatDuration(timestamp(data.sale.value.endsAt) - env.now, 'H:mm:ss')}"`）。どちらも今の時刻を自分では読みません。画面の式が `env.now` を読むと、ライブラリが `env.now`（エポックからのミリ秒）を入れ、画面が出ていてアプリが前面にいる間、1 秒ごとに進めて描き直すので、アプリは何もしなくてよいです。スクショのテストなどで時刻を止めたいときは、アプリが `env` に `now` を入れます（入れた値が使われ、ライブラリは進めません）。

「1.2万」のような短い表記・ほかのロケールの書き方は、ライブラリには入っていません（仕様 16 節）。要るときは、アプリが関数を登録し、言語を引数で明示して整形します。組み込みと同じ名前の関数は呼ばれない（組み込みが優先する。17 節）ので、アプリの関数には組み込みとぶつからない名前を付けます。

```json
{ "type": "text", "props": { "text": "${appCompactNumber(data.post.value.likes, env.locale)}" } }
```

```swift
let functions = SduiFunctions([
    // 1.2万・12K のような短い数。引数が読めなければ null（JSON の ?? で受けられる）。
    SduiFunction("appCompactNumber") { args in
        guard let value = args.first?.numberValue, let locale = args.dropFirst().first?.stringValue else { return .null }
        return .string(value.formatted(.number.notation(.compactName).locale(Locale(identifier: locale))))
    },
])

SduiView(document: document, env: ["locale": "ja-JP"]).sduiFunctions(functions)
```

```kotlin
val functions = SduiFunctions(
    listOf(
        // 1.2万・12K のような短い数。引数が読めなければ null（JSON の ?? で受けられる）。
        SduiFunction("appCompactNumber") { args ->
            val value = args.getOrNull(0)?.numberValue ?: return@SduiFunction JsonValue.Null
            val locale = args.getOrNull(1)?.stringValue ?: return@SduiFunction JsonValue.Null
            val format = CompactDecimalFormat.getInstance(ULocale.forLanguageTag(locale), CompactDecimalFormat.CompactStyle.SHORT)
            JsonValue.Str(format.format(value))
        },
    ),
)

SduiConfiguration(functions = functions) { SduiView(document, env = env) }
```

- 関数は描くたびに何度も呼ばれます。同じ引数には同じ値を返し、副作用を持たないものにしてください。
- 名前には、将来の組み込みの関数（組み込みが優先されます）とぶつからないよう、アプリの接頭辞（`app…`）を付けます。
- iOS と Android では、OS の持つ整形の表が違うので、同じ数でも結果が少し違うことがあります。そろえる必要があるなら、整形した文字列をサーバが返します。
- 今の時刻で変わるものを自分の関数で書くときも、関数の中で時刻を読まず、`env.now` を引数で受け取ります（組み込みの `relativeTime`・`formatDuration` と同じ。上の「数値・日付の整形」）。

### 右から左の言語

JSON で左右を `start`・`end` で書いていれば、ライブラリが画面の向きに合わせて反転します。アプリは、OS の言語の向き（iOS の `layoutDirection`、Android の `LayoutDirection`）をそのまま渡すだけです。

## 6. 解析と報告

- **解析イベント**: JSON の `track` アクションが、評価し終えた `name`・`params` でアクションのハンドラに届きます。解析 SDK へのつなぎ方・表示とタップの書き方は [解析イベントと報告](analytics.md) の 1・2 節にあります。
- **報告**: 壊れた JSON・式のエラー・未知の `type`・アクションの失敗は、描画を止めずに報告に流れます。本番では集計に送り、配信した JSON の誤りに気づけるようにします（[解析イベントと報告](analytics.md) の 3 節）。
- 報告には、どの画面のどの版かを付けて送ってください。`SduiScreenView` で取得しているなら、画面の名前（リクエスト）と、配信元が返す版（`tools/hosting` なら `ETag` の sha256）を、fetcher から報告の関数に渡すと、11 節の巻き戻しの判断に使えます。

## 7. アプリ独自の処理と部品

### アクション（`custom`）

ログアウト・共有・購入・権限の確認のように、アプリにしかできない処理は、JSON に `{"type": "custom", "name": …, "params": …}` と書き、アクションのハンドラで受けます。

```swift
struct AppActions: SduiActionHandler {
    let session: AppSession
    let next: any SduiActionHandler // track など、ほかを受け持つハンドラ

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        guard case let .custom(name, params, _, _) = action else { return await next.handle(action) }
        switch name {
        case "logout":
            await session.logout() // トークンとキャッシュを消す（1.2 節）
            return .handled()
        case "share":
            guard let url = params["url"]?.stringValue.flatMap(URL.init(string:)) else { return .failed(SduiError("bad url")) }
            session.share(url)
            return .handled()
        default:
            return .notHandled // actionNotHandled を報告して、列は続く
        }
    }
}
```

```kotlin
class AppActions(private val session: AppSession, private val next: SduiActionHandler) : SduiActionHandler {
    override suspend fun handle(action: SduiAction): SduiActionResult {
        if (action !is SduiAction.Custom) return next.handle(action)
        return when (action.name) {
            "logout" -> {
                session.logout() // トークンとキャッシュを消す（1.2 節）
                SduiActionResult.Handled()
            }
            "share" -> {
                val url = action.params["url"]?.stringValue ?: return SduiActionResult.Failed(SduiError("bad url"))
                session.share(url)
                SduiActionResult.Handled()
            }
            else -> SduiActionResult.NotHandled // actionNotHandled を報告して、列は続く
        }
    }
}
```

- `failed` を返すと、その列は止まります（報告はしません。アプリが知っている失敗のため）。止めたくない失敗（解析の送信など）は `handled` を返します。
- `params` はサーバの JSON です。URL・金額・ID は、アプリの側で形と許す範囲を確かめてから使ってください。特に `openURL` と `custom` の URL は、開いてよいスキーム・ホストの表で確かめます。
- ハンドラは 1 つしか渡せないので、上の `next` のようにつないで、`custom`・`track`・`openURL` などを受け持つものを分けます。

#### 型で宣言する（`SduiAppActions`）

名前の文字列と `params` の読み取りを手で書く代わりに、アプリのアクションを 1 つの型として宣言できます。名前は case・クラスの名前から決まり、`params` は型どおりに読まれます。アクションを足して `switch`・`when` に書き忘れると、コンパイルで分かります。

```swift
enum AppAction: SduiAppAction {          // Decodable を合成する
    case addFavorite(id: String)            // { "type": "custom", "name": "addFavorite", "params": { "id": "…" } }
    case rate(stars: Int32, comment: String?) // Optional のキーは省ける
    case logout
}

SduiView(document: document)
    .sduiAppActions(AppAction.self) { action in
        switch action {
        case let .addFavorite(id): try await favorites.add(id)
        case let .rate(stars, comment): try await reviews.post(stars, comment)
        case .logout: await session.logout()
        }
    }
    .sduiActionHandler(AppNavigation()) // 型に無い custom と、navigate・track などはこちらへ
```

```kotlin
// build.gradle.kts: implementation("io.github.ryusei1026:sdui-json-native-serialization:<版>") と、kotlin("plugin.serialization")
@Serializable sealed interface AppAction : SduiAppAction {
    @Serializable data class AddFavorite(val id: String) : AppAction
    @Serializable data class Rate(val stars: Int, val comment: String? = null) : AppAction
    @Serializable data object Logout : AppAction
}

val handler = sduiAppActions<AppAction>(next = AppNavigation(), report = reporter) { action ->
    when (action) {
        is AppAction.AddFavorite -> favorites.add(action.id)
        is AppAction.Rate -> reviews.post(action.stars, action.comment)
        AppAction.Logout -> session.logout()
    }
}
SduiConfiguration(actionHandler = handler) { SduiView(document) }
```

- 名前: Swift は case の名前、Kotlin は子のクラスの名前の先頭の 1 文字を小文字にしたもの（`AddFavorite` → `addFavorite`。`URLOpen` は `uRLOpen` になるので、`UrlOpen` と書くか `@SerialName` を付ける）。変えたいときは、Swift は `CodingKeys`、Kotlin は `@SerialName` で書きます（`@SerialName("cafe.product")` のように `.` を含む名前もそのまま使う。ただし型のパッケージで始まる名前は、クラスの名前とみなして最後の区切りに縮める）。両方で同じ名前・同じキーになるように宣言してください。
- 型: Kotlin の `Int` は 32 ビットなので、Swift は `Int32` にそろえます（64 ビットなら `Int64` と `Long`）。省けるキーは、Swift は `Optional`、Kotlin は `String?` のような null 可の型にします（`= null` は書かなくてもキーが無ければ `null`）。
- `params` の形が合わない（キーが無い・型が違う・`null`・数のところに `"3"` のような文字列）ときは、処理を呼ばずに `failed` を返して列を止め、`invalidAction` を報告します（サーバの JSON の誤りのため。Swift の修飾子は画面の報告先を使い、Kotlin は `report =` で渡す）。余分なキーは読みません。名前が型に無い `custom` は `next` に渡します。
- 読める型は、Swift は `Decodable` を合成した `enum`、Kotlin は `@Serializable` の `sealed`。それ以外（生の値の enum・struct・sealed でない型・同じ名前の子が 2 つ）は、`custom` を受けるたびに `invalidAction` を報告して `next` に渡します。
- `params` はサーバの JSON です。型で読めても、URL・金額・ID の許す範囲は、上と同じくアプリの側で確かめてください。
- 処理が投げたら `failed` です（`SduiError` を投げれば、その `message`・`data` のまま）。

#### 結果を画面に返す

住所を選ぶ・ログインする・権限を聞くのように、アプリの処理の結果を画面で使いたいときは、`handled` に値を付けて返します。`custom` に書いた `onSuccess` が、一時スコープの `result` でその値を読みます（`request` と同じ形）。`failed` を返せば `onFailure` が `result.error.message`・`result.error.data` を読み、列はそこで止まります。

```json
{ "type": "custom", "name": "pickAddress",
  "onSuccess": [{ "type": "setState", "path": "address", "value": "${result.label}" }],
  "onFailure": [{ "type": "toast", "message": "${result.error.message}" }] }
```

```swift
case "pickAddress":
    guard let address = await addressPicker.pick() else { return .failed(SduiError("キャンセルしました")) }
    return .handled(["label": .string(address.label), "zip": .string(address.zip)])
```

```kotlin
"pickAddress" -> {
    val address = addressPicker.pick() ?: return SduiActionResult.Failed(SduiError("キャンセルしました"))
    SduiActionResult.Handled(JsonValue.Object(mapOf("label" to JsonValue.Str(address.label), "zip" to JsonValue.Str(address.zip))))
}
```

型で宣言したアクション（上の `SduiAppActions`）なら、`perform` の代わりに `result` で処理を渡し、値を返します。Swift は `Encodable` の値（`JsonValue` も可）、Kotlin は `sduiValue(…)` か `JsonValue` です。JSON にする決まりは `SduiAppRequests` の応答と同じで、JSON にできない値（`Double.nan` など）は `"<名前>: the result cannot be encoded"` の失敗になり、`invalidAction` を報告します。どちらもラベル・名前を付けて `result:`・`result = …` と渡してください。Kotlin の後ろに置いたラムダは、いつも値を返さない形（`result` は `null`）です。Swift の後ろのクロージャは、`Void` で読めるなら（1 行の式も含む）値を返さない形で、値を `return` する複数行のときだけ `result` の形になります。

```swift
.sduiAppActions(AppAction.self, result: { action in
    switch action {
    case .pickAddress: try await addressPicker.pick()   // Address は Encodable。キャンセルなら SduiError を投げる
    }
})
```

```kotlin
val handler = sduiAppActions<AppAction>(result = { action ->
    when (action) {
        AppAction.PickAddress -> sduiValue(addressPicker.pick())   // Address は @Serializable
    }
}, next = AppNavigation())
```

- 結果はその列の中だけで読めます。画面をまたいで残したい値は、アプリが持って `env` で渡します（`state` には `onSuccess` の `setState` で書きます）。
- `notHandled` のときは、どちらも実行せずに `actionNotHandled` を報告して続きます。

### 部品（カスタムコンポーネント）

アプリのデザインシステムの部品・決済のボタンのように、組み込みに無いものは、`type` に登録して JSON から置きます（[カスタムコンポーネント](custom-components.md)）。登録の無い古いアプリに新しい `type` を配ると描かれないので、10 節の出し分けと合わせて使います。

### 画像とフォント

- `image` の取得・キャッシュ・読み込み中の表示はアプリが受け持ちます。アプリの画像ライブラリを `.sduiImageProvider(_:)` / `imageProvider =` で渡します（[導入ガイド](getting-started.md#3-アプリが渡すもの)）。
- 動く画像（GIF・アニメーション WebP）を再生するかもローダーが決めます。SwiftUI の `AsyncImage` や Android の `BitmapFactory` は 1 コマ目しか描きません。再生するなら、iOS は ImageIO の `CGAnimateImageDataWithBlock`、Android は `ImageDecoder` の `AnimatedImageDrawable`（API 28 以上）を使うか、それに対応した画像ライブラリを使います。そのときは次の 3 つを守ってください。
  - 端末の「視差効果を減らす」（Android は「アニメーションを削除」）が有効なら、再生せず 1 コマ目で止める（`accessibilityReduceMotion`・`ValueAnimator.areAnimatorsEnabled()`）。
  - 画面から外れた間、アプリが前にいない間は止める。
  - スクショのテストでは 1 コマ目で止めて撮る。
  見本アプリのローダー（`examples/ios/Sources/SampleImage.swift`・`examples/android/…/SampleImage.kt`）が、この決まりで書いた例です。紙吹雪のような飾りは、`stack` のいちばん下に `contentMode: "fill"` の `image` を置いて重ねます（部品カタログの「画像」）。
- SVG を描くかもローダーが決めます。SwiftUI の `AsyncImage`・`UIImage(data:)` や Android の `BitmapFactory` は SVG を読めません。同梱の任意の部品を使うなら、iOS は `SduiNativeSVG`、Android は `sdui-json-native-compose-svg` を依存に足し（読むのも描くのも同じリポジトリの MiniSVG で、外部のライブラリには依存しません）、取得したバイト列を渡します。どちらも中身で見分け（`SduiNativeSVG.isSVG(data)`・`SduiSvg.isSvg(bytes)`。拡張子や Content-Type は見ません）、SVG の `width`・`height`（無ければ `viewBox`、どちらも無ければブラウザと同じ 300×150）を画面の倍率で描いた画像を返します（`SduiNativeSVG.decode(data, scale: displayScale)` は `CGImage`、`SduiSvg.decode(bytes, density = LocalDensity.current.density)` は `Bitmap`。読めない・大きさが 0 なら `nil` / `null`）。SVG の中の外部の参照（`<image href="https://…">`・外部の CSS やフォント）は取りに行かず、その部分は描きません。`text` の文字・フィルタ・マスク・埋め込みの画像・アニメーションも描きません（ロゴの文字はパスにして書き出します。描かなかったものはログに出します）。グラデーションの `reflect`・`repeat` は `pad` として描きます。見本アプリのローダーが使い方の例です。
- 下のタブのアイコンを画像にする（骨格の `iconImage`）ときの取得もアプリが受け持ちます。URL を受けて絵（iOS は `CGImage`、Android は `ImageBitmap`）を返す関数を `.sduiTabIconLoader(_:)` / `tabIconLoader =` で渡します。色は絵のものでなくタブの色で塗るので、背景の透けた単色の絵を用意します。SVG なら、下の `SduiNativeSVG.decode(data, scale: 3)`・`SduiSvg.decode(bytes, density = 4f)` の結果を返します。取れるまでは `icon` の名前の絵が出るので、`icon` も書いておきます。
- `url` が `data:image/…`（画面に埋めた画像。HTML の取り込みは、ページのインラインの SVG を `data:image/svg+xml` にします）なら、取りに行かずに中身を読みます。iOS の `URLSession` は data: URL をそのまま読みます。Android は自分で読みます（`;base64` なら base64、無ければ `%XX` を戻す。`+` は空白にしない）。見本アプリのローダーが例です（Android は `examples/android/…/DataUrl.kt`）。
- `video` の取得と再生もアプリが受け持ちます。プロバイダを渡さなければ、`poster`（再生前の画像）だけを描きます。そのまま再生するなら、同梱のプロバイダを渡します。iOS は `.sduiVideoProvider { state in AnyView(SduiAVPlayerVideo(state: state)) }`（AVFoundation）、Android は `sdui-json-native-compose-video` を依存に足して `videoProvider = { state -> SduiMedia3Video(state) }`（Media3）です。自分のプレーヤーを使うときは、`SduiVideoState` の `shouldPlay` が真の間だけ再生し、`shouldPrepare` が偽の間（画面の外の動画）は読み込みを始めず、読み込んだものは手放し、利用者が再生・一時停止したら `userDidPlay`・`userDidPause`、最後まで再生したら `didEnd`、失敗したら `didFail` を呼びます（どれを再生するかはライブラリが画面ごとに決めます。仕様 13 節「動画の再生」）。最初のコマを描けるまではビューを透明にして、下の `poster` を見せます。iOS の音声のセッション（ほかのアプリの音と混ぜるか）はアプリが決めます。同梱のプロバイダが受けるのは `http` / `https` の URL だけで、認証のヘッダやキャッシュが要るときは、iOS は `SduiAVPlayerVideo(state:asset:)` の `asset`（URL から `AVURLAsset` を作る）、Android は `SduiMedia3Video(state, mediaSourceFactory = …)` で取得の仕方を渡します。macOS には同梱のプロバイダがないので、アプリのプロバイダを渡します。
- `map` の地図もアプリのプロバイダが描きます（地図の絵の取得はプロバイダの地図が行い、ライブラリは取得しません）。渡さなければ、淡い下地にピンだけを置いた代わりの絵を描きます（ピンは押せます）。iOS は同梱の `.sduiMapProvider { state in AnyView(SduiMapKitMap(state: state)) }`（MapKit）を渡せばそのまま描けます。Android は `sdui-json-native-compose-map` の `SduiConfiguration(mapProvider = { state -> SduiGoogleMap(state) })`（Google の地図。API キーはアプリのマニフェストの `com.google.android.geo.API_KEY`）を渡せばそのまま描けます。自分の地図を使うときは、`SduiMapState` の `map`（真ん中・`zoom`・ピン・`interactive`）を描き、範囲は `SduiMapCamera` の `longitudeSpan`・`latitudeSpan` で枠の大きさから決め、ピンが押されたら `tapPin` を呼びます（ライブラリが `onPinTap` を実行します。仕様 13 節「地図」）。
- `fontFamily: "@font/<名前>"` の書体は、アプリに同梱して `.sduiFonts(_:)` / `fonts =` で名前を付けます。

## 8. 画面の遷移とディープリンク

ライブラリ標準の `SduiNavigationHost` を使うと、`navigate`・`back` の処理と、バー・← ・× はライブラリが受け持ちます（[既存のアプリとの共存](coexistence.md#画面の移動とバー)、仕様 1.5 節）。アプリが用意するのは、**開いてよい画面の表** と **画面の中身** です。

```swift
enum AppRoutes {
    /// sdui-json-native で開く画面（サーバに公開してある名前）。ここに無い route はアプリのハンドラに回る。
    static let screens: Set<String> = ["home", "product", "cart", "settings"]
    static func canOpen(_ route: String) -> Bool { screens.contains(route) }
}

struct AppScreen: View {
    let entry: SduiNavigationStack.Entry

    var body: some View {
        SduiScreenView(
            request: ["screen": .string(entry.route), "locale": .string(AppLocale.current)],
            cache: AppServices.screenCache, maxAge: 60, fallback: BundledScreens.load(entry.route),
            env: ["route": entry.params, "locale": .string(AppLocale.current)]
        )
    }
}
```

```kotlin
object AppRoutes {
    /** sdui-json-native で開く画面（サーバに公開してある名前）。ここに無い route はアプリのハンドラに回る。 */
    val screens = setOf("home", "product", "cart", "settings")
}

@Composable
fun AppScreen(entry: SduiNavigationStack.Entry) {
    val locale = JsonValue.Str(AppLocale.current)
    SduiScreenView(
        JsonValue.Object(mapOf("screen" to JsonValue.Str(entry.route), "locale" to locale)),
        cache = AppServices.screenCache, maxAge = 60.0, fallback = AppServices.bundledScreen(entry.route),
        env = JsonValue.Object(mapOf("route" to entry.params, "locale" to locale)),
    )
}
```

- `canOpen` が `false` の `route` と、最初の画面での `back` は、アプリのハンドラに届きます。アプリのネイティブの画面へ移る・外部のブラウザで開くなどは、そこで行います。
- `navigate` の `params` は、行き先の画面で `env.route` として読めるように渡します（上の例）。

### アプリの画面を型で宣言する（`SduiAppRoutes`）

設定・ログイン・カメラのように、アプリが自分で描く画面（sdui-json-native でない画面）は、行き先を 1 つの型で宣言できます。case・子のクラスの名前が `navigate` の `route`、値・プロパティが `params` のキーになります（`SduiAppActions` と同じ決まり）。配信の画面はサーバで増やせるように型に並べず、今のとおり名前の文字のまま開きます。

```swift
enum AppRoute: SduiAppRoute {
    case settings                 // { "type": "navigate", "route": "settings" }
    case product(id: String)      // { "type": "navigate", "route": "product", "params": { "id": "p-1" } }
}
let routes = SduiAppRoutes(AppRoute.self, report: AppServices.report)

SduiNavigationHost(root: "home", canOpen: { routes.contains($0) || AppRoutes.canOpen($0) }) { entry, navigator in
    switch routes.match(entry) {
    case .route(.settings): SettingsView()
    case let .route(.product(id)): NativeProductView(id: id)
    case .invalid: ErrorView()             // 名前はあるが params の形が合わない（invalidNavigation を報告済み）
    case .other: AppScreen(entry: entry)   // 配信の画面
    }
}
```

```kotlin
@Serializable sealed interface AppRoute : SduiAppRoute {
    @Serializable data object Settings : AppRoute
    @Serializable data class Product(val id: String) : AppRoute
}
val routes = sduiAppRoutes<AppRoute>(report = AppServices.report)

SduiNavigationHost(root = "home", canOpen = { routes.contains(it) || it in AppRoutes.screens }) { entry, navigator ->
    when (val match = remember(entry) { routes.match(entry) }) {   // remember で包む（報告を描き直すたびに出さない）
        is SduiAppRouteMatch.Route -> when (val route = match.route) {
            AppRoute.Settings -> SettingsScreen()
            is AppRoute.Product -> NativeProductScreen(route.id)
        }
        is SduiAppRouteMatch.Invalid -> ErrorScreen()
        SduiAppRouteMatch.Other -> AppScreen(entry)
    }
}
```

- アプリのコードから移るときも、型から行き先を作ります（`routes.target(.product(id: "p-1"))` → `navigator.navigate(target.route, params: target.params)`。Kotlin は `routes.target(AppRoute.Product("p-1"))`）。
- `params` が無い行き先は空の `params` とみなし、余分なキーは読みません。名前はあるが形が合わない（キーが無い・型が違う）ときは `invalid` になり、`invalidNavigation`（場所は `route:<名前>`）を報告します。
- 両方で同じ名前・同じキーになるように宣言してください（数は Swift の `Int32` と Kotlin の `Int`。名前を変えるなら Swift は `CodingKeys`、Kotlin は `@SerialName`）。

### 下のタブ（アプリの骨格）

下のタブのあるアプリは、タブの並びもサーバの JSON（アプリの骨格。仕様 18 節）で決められます。アプリは骨格を取得してパースし、`SduiTabHost` に渡します。タブごとの画面の中身は `SduiNavigationHost` と同じく、アプリの `screen` で描きます。

```swift
let app = try SduiAppDocument.parse(data)   // 取得はアプリのコード（例: 配信の /v1/apps/<名前>）
SduiTabHost(app: app, env: ["unread": .number(Double(inbox.unread))], canOpen: AppRoutes.canOpen) { entry, _ in
    AppScreen(entry: entry)
}
```

```kotlin
val app = remember(bytes) { SduiAppDocument.parse(bytes) }
SduiTabHost(app, env = JsonValue.Object(mapOf("unread" to JsonValue.Number(inbox.unread.toDouble()))), canOpen = AppRoutes::canOpen) { entry, _ ->
    AppScreen(entry)
}
```

- タブのラベルとバッジの式は `env` で評価します。未読の件数など、アプリが持つ値を入れます（JSON から書き換える値は持たない）。
- 画面から別のタブへ移るのは、`navigate` の `presentation: "root"` でタブの最初の画面を指したときです。ほかの `navigate`・`back` は選んでいるタブの履歴に当たります。
- 骨格の `appearance` が `light`・`dark` なら、タブのバーを含めたアプリ全体をその見た目にします（無ければテーマの `appearance`）。
- タブを切り替えるときの動きは、骨格の `tabTransition` で決めます。既定（`standard`）はその OS の標準で、Android は Material のフェードスルー（前の画面が薄れて消えてから、次の画面がふわっと浮かび上がる）、iOS はすぐ切り替えます。`"tabTransition": "none"` なら、どちらもすぐ切り替えます。
- 骨格のタブの並び（`id`・`route`・`params`）が変わったら、履歴は初めからになります。Android は選んでいるタブと各タブの履歴を、回転・プロセスの作り直しの後も戻します。iOS は戻しません。

### ディープリンク

ディープリンク（カスタムスキームの URL・ユニバーサルリンク・Android のアプリのリンク・通知の URL）から開く画面は、骨格の `links`（仕様 18.2 節）で決めます。アプリは OS から届いた URL を状態に入れてホストの `link` に渡し、`onLink` で消します。ホストは `links` で行き先を決め、JSON の `navigate` と同じく開いて（タブのあるアプリは選んでいるタブから。`root` でタブの最初の画面ならそのタブに移る）、開けたかを `onLink` に返します。

```swift
struct AppRoot: View {
    let app: SduiAppDocument
    @State private var link: String?
    @Environment(\.openURL) private var openURL

    var body: some View {
        SduiTabHost(app: app, canOpen: AppRoutes.canOpen, link: link, onLink: { url, opened in
            link = nil   // 消しておくと、同じ URL がもう一度届いても開く
            if !opened, let url = URL(string: url) { openURL(url) }   // 当たらない URL はアプリが決める
        }) { entry, _ in
            AppScreen(entry: entry)
        }
        .onOpenURL { link = $0.absoluteString }   // 起動のときの URL も届く
    }
}
```

```kotlin
class MainActivity : ComponentActivity() {
    private var link by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // 起動のときの URL（回転・プロセスの作り直しで二度開かないよう、最初の作成のときだけ）
        if (savedInstanceState == null) link = intent?.dataString
        setContent {
            SduiTabHost(app, canOpen = AppRoutes::canOpen, link = link, onLink = { url, opened ->
                link = null   // 消しておくと、同じ URL がもう一度届いても開く
                if (!opened) openInBrowser(url)   // 当たらない URL はアプリが決める
            }) { entry, _ -> AppScreen(entry) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        link = intent.dataString   // 動いている間に届いた URL
    }
}
```

- どのスキーム・ホストの URL をアプリが受けるかは、アプリが OS に登録します（iOS は `Info.plist` の `CFBundleURLTypes` と、ユニバーサルリンクの Associated Domains。Android はマニフェストの `intent-filter` と、アプリのリンクの `assetlinks.json`）。Android の Activity は `launchMode="singleTop"` などにして、動いている間のリンクを `onNewIntent` で受けます。
- タブの無いアプリは、表を 1 回だけ読んで持ち（Swift は `let links = try SduiDeepLinks.parse(data)`、Kotlin は `val links = SduiDeepLinks.parse(data)`）、`SduiNavigationHost(root:…, links: links, link:…, onLink:…)` と渡します。
- `onLink` の `opened` が `false` になるのは、表に当たる対応が無い・当たった `route` を `canOpen` が断った・画面が上限まで積んであるときです。ブラウザで開く・何もしないなどはアプリが決めます。
- ホストは開いた値を覚えていて、`link` が同じ値のままなら開き直しません（描き直し・ほかの引数の変化・タブの並びが変わった作り直し・保存から戻ったとき）。`link` が `null` になると忘れるので、同じ URL を続けて開くには `onLink` で `link` を `null` に戻します。最後に入れた値が勝ち、開く前に別の値に変わった URL は開かず、`onLink` も呼ばれません。
- リンクの URL は外から来る入力です。行き先は `canOpen` で確かめ（断ればその URL は開かない）、`params` に入るのは表の `params` のひな形に書いた値だけです。
- 開いていない URL はホストが保存しません（回転・プロセスの作り直しの後は開かない）。持ち越したいなら、アプリが保存して `link` に入れ直します。
- 履歴は、Android は回転・プロセスの作り直しの後も戻ります。iOS はプロセスが作り直されると最初の画面からです。続きから開かせたい画面は、アプリが保存しておいた行き先を `SduiNavigator` の `navigate` で開きます。

### Push 通知から開く

Push 通知は、タップされたときに開く画面だけを sdui-json-native に渡します。通知の payload に URL（`https://shop.example/items/t01` やアプリのスキームの URL）を入れておき、アプリはタップを受けたらその URL を、ディープリンクと同じくホストの `link` に入れます。行き先は骨格の `links` で決まるので、どの通知がどの画面を開くかはサーバの表で変えられます（書き方は仕様 18.2 節）。

```swift
/// 通知のタップから届いた URL（SwiftUI の画面が `link` に写す）。
@MainActor
final class PushLinks: ObservableObject {
    static let shared = PushLinks()
    @Published var url: String?
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        // 起動の途中で決める（閉じていたアプリを通知のタップで起こしたときも、この後に didReceive が呼ばれる）。
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let url = response.notification.request.content.userInfo["url"] as? String else { return }
        await MainActor.run { PushLinks.shared.url = url }
    }
}

struct AppRoot: View {
    let app: SduiAppDocument
    @State private var link: String?
    @ObservedObject private var push = PushLinks.shared
    @Environment(\.openURL) private var openURL

    var body: some View {
        SduiTabHost(app: app, canOpen: AppRoutes.canOpen, link: link, onLink: { url, opened in
            link = nil
            if !opened, let url = URL(string: url) { openURL(url) }
        }) { entry, _ in
            AppScreen(entry: entry)
        }
        .onOpenURL { link = $0.absoluteString }
        // 上の「ディープリンク」の AppRoot に足すのはここだけ。通知の URL も同じ link に入れる。
        .onChange(of: push.url) { url in
            guard let url else { return }
            link = url
            PushLinks.shared.url = nil   // 同じ通知の URL がもう一度届いても開く
        }
    }
}

@main
struct ShopApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        WindowGroup { AppLoader() }   // 骨格を取得して AppRoot(app:) を出すアプリの画面
    }
}
```

```kotlin
// 通知を作るとき（FirebaseMessagingService などの受け手で）。タップで MainActivity に URL を渡す。
val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url), context, MainActivity::class.java)
    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
val tap = PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
val notification = NotificationCompat.Builder(context, CHANNEL_ID)
    .setSmallIcon(R.drawable.ic_notification)
    .setContentTitle(title)
    .setContentText(body)
    .setContentIntent(tap)
    .setAutoCancel(true)
    .build()
// 受け手の MainActivity は「ディープリンク」の例のまま：起動のときは intent.dataString、動いている間は onNewIntent で link に入れる。
```

- 閉じていたアプリを通知で起こしたときも、動いている間にタップしたときも、届いた URL を `link` に入れるだけです。開けたか（`onLink` の `opened`）で、当たらない URL をブラウザで開くか・何もしないかをアプリが決めます。
- `requestCode` は通知ごとに変えます（同じ値だと、前の通知の `PendingIntent` の URL が上書きされる）。`FLAG_IMMUTABLE` は Android 12 から必須です。
- アプリを開いている間に届いた通知を見せるか（iOS の `willPresent` で `.banner` を返す・Android で通知を出す・画面の中に知らせる）はアプリが決めます。JSON は関わりません。
- 未読の数・バッジはアプリ（本物はサーバ）が持ち、`env` に入れて画面に出します（下の「画面をまたぐ値」）。例えば未読のお知らせの数を `env.unread` に入れ、ホームの鈴のバッジに出します。通知を受けたら数を取り直して `env` を変えると、画面のバッジも変わります。
- 通知の許可を求める・デバイスのトークンをサーバに登録するのはアプリとサーバの仕事です。JSON から許可を求めるアクションはありません（断られた後に許可を直す所へは `openSettings` で案内できます）。許可を求める時機（初回起動・注文の後など）をサーバで変えたいなら、アプリのアクション（`custom`）を宣言し、アプリのハンドラで OS に求めます。
- payload の URL は外から来る入力です。ディープリンクと同じく `canOpen` と `links` の表が行き先を決め、表に無い画面・`params` へは行きません。

### 画面をまたぐ値

ログイン状態・カートの数・アプリの版のように、画面をまたいで使う値は、`env` でアプリが渡します（JSON からは書けません）。値が変わると、その値を読む所が描き直されます。

| `env` のキー | 決める人 | 例 |
| --- | --- | --- |
| `route` | ライブラリの予約（遷移の `params`） | `{"productId": "p-1"}` |
| `locale` | ライブラリの予約（BCP 47） | `"ja-JP"` |
| そのほか | アプリが自由に決める | `loggedIn`・`appVersion`・`platform`・`now` |

#### `env` を型で書く

キーの名前を文字列で書き散らさないよう、`env` は 1 つの型で宣言して sdui-json-native の値に変えられます（Swift は `JsonValue(encoding:)`、Kotlin は `sdui-json-native-serialization` の `sduiValue`）。プロパティの名前がキーになり、`nil` / `null` のプロパティは入れません。両方で同じ名前・同じ型（数は Swift の `Int32` と Kotlin の `Int`）にそろえてください。

```swift
struct AppEnv: Encodable {
    let route: JsonValue      // sdui-json-native の値はそのまま入る
    let locale: String
    let appVersion: Int32
    let loggedIn: Bool
}
let env = try JsonValue(encoding: AppEnv(route: entry.params, locale: AppLocale.current, appVersion: 120, loggedIn: session.loggedIn))
SduiView(document: document, env: env)
```

```kotlin
@Serializable
data class AppEnv(
    @Serializable(with = SduiValueSerializer::class) val route: JsonValue, // sdui-json-native の値はそのまま入る
    val locale: String,
    val appVersion: Int,
    val loggedIn: Boolean,
)
SduiView(document, env = sduiValue(AppEnv(entry.params, locale, 120, session.loggedIn)))
```

- JSON にできない値（`NaN`・無限大の数）は投げます（Swift は `throws`、Kotlin は `IllegalArgumentException`）。アプリが決めた値なので、ふつうは起きません。

JSON から書ける、画面をまたぐ値は持ちません（設計の決定 3）。共有したい値は、持ち主を 1 つに決めて置きます。

- **サーバに持つ**: カートの中身・お気に入り・表示の設定など、利用者のデータ。JSON は `request` で書き、`reload` か購読型のデータソース（アプリのキャッシュが変わるたびに値を流す。仕様 11 節）で読み直します。同じ値を読む画面どうしが食い違わないよう、アプリのキャッシュの更新をデータソースに流してください。
- **アプリが `env` で渡す**: ログイン状態・アプリの版・今の時刻など、アプリが知っている値。JSON から変えたいとき（ログイン・ログアウト）は `custom` アクションでアプリに頼みます。
- **画面の `state` に置く**: その画面の中だけの値（入力中の文字・開いているタブ）。開く画面へは `navigate` の `params`（`env.route`）で渡します。

## 9. 読み込み中・エラー・空

- **データの読み込み**: JSON の `async` ノードに `loading`・`error`・`content` のスロットを書きます（仕様 14.2 節）。書かれていない `loading`・`error` は、アプリの既定のプレースホルダで描きます。やり直しのボタンは、JSON で `reload` アクションを書きます。
- **画面の取得**: `SduiScreenView` は、出すものが無い間は同じプレースホルダの `loading`、何も出せずに失敗したら `error` を描きます。表示し直すと取り直します（[画面の取得](../spec/screen-loading.md) の 3 節）。
- **空**: 「まだ何もありません」は JSON で書きます（`"visible": "${isEmpty(data.orders.value.items)}"` の `text` を `list` と並べる）。サーバが中身と一緒に見せ方を決められます。

アプリが渡すのは、既定のプレースホルダです。アプリの読み込み中の表示・エラーの表示とそろえます。

```swift
SduiNavigationHost(root: "home") { entry, _ in AppScreen(entry: entry) }
    .sduiAsyncPlaceholder { phase, retry in
        switch phase {
        case .loading: AnyView(ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity))
        case .error: AnyView(AppErrorView(message: String(localized: "loadFailed"), onRetry: retry))
        case .content: AnyView(EmptyView())
        }
    }
```

```kotlin
SduiConfiguration(
    asyncPlaceholder = { phase, retry ->
        when (phase) {
            SduiAsyncPhase.LOADING -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            SduiAsyncPhase.ERROR -> AppErrorView(stringResource(R.string.load_failed), onRetry = retry)
            SduiAsyncPhase.CONTENT -> Unit
        }
    },
) { SduiNavigationHost(root = "home") { entry, _ -> AppScreen(entry) } }
```

- 渡さなければ、`loading` は OS の標準の読み込み中の表示、`error` は何も描きません。
- `retry` は取得し直します。画面の取得の失敗なら画面を、`async` の失敗ならその `source` のデータソースを読み直します（「もう一度」のボタンから呼びます）。

## 10. 版と互換

アプリは古い版が長く使われるので、サーバの JSON は古いアプリでも壊れないように書きます（仕様 17 節）。ライブラリは知らないキー・`type` を読み飛ばして報告しますが、**どの JSON をどのアプリに配るか** はアプリとサーバが決めます。

- **読める版をサーバに伝える。** `SduiDocument.supportedVersion`（Swift）・`SduiDocument.SUPPORTED_VERSION`（Kotlin）を、fetcher がヘッダかパラメータで送ります（3 節の `Sdui-Version`）。サーバはそれを見て、古いアプリには古い版の JSON を返します。
- **アプリの版を `env` に入れる。** 新しいカスタムコンポーネント・`custom` アクションを使うブロックは、`"visible": "${env.appVersion >= 120}"` のように出し分けます（版は比べやすい数で入れる）。
- **新しい部品を配る前に、古いアプリで確かめる。** 報告の集計（6 節）で `invalidNode`・`actionNotHandled` が増えていないかを見ます。
- 版の付け方とライブラリの取り込み方は [取り込み方と版](installation.md) にあります。

## 11. 公開と巻き戻しの運用

画面の JSON の保存・公開・配信は、アプリの外の仕事です。このリポジトリの `tools/hosting`（Cloudflare Worker）を使うと、次の流れになります（API は [配信の README](../../tools/hosting/README.md)）。ほかの配信元を使うときも、アプリから見て同じ形（`GET` で画面の JSON を返す）なら、ここまでの節はそのまま使えます。

1. **下書きで作る。** 管理 API で下書きを置きます。配信（`GET /v1/screens/<名前>`）には出ません。
2. **端末で確かめる。** 管理 API で発行したプレビュー用トークン（24 時間）を付けて `?channel=draft` で取ると、下書きを読めます。アプリには、開発用のビルドだけで使える「下書きを見る」切り替えを作り、fetcher がそのときだけ `channel=draft` とトークンを付けるようにします（キャッシュの鍵にも `channel` を入れ、公開中のキャッシュと混ぜない）。
3. **公開する。** 管理 API で公開すると、配信の札が下書きの版に変わります。
4. **巻き戻す。** 公開後に問題が出たら、履歴から前の版に戻します。公開も巻き戻しも札の張り替えなので、すぐ配信が変わります。

アプリに届くまでの時間は、配信元のキャッシュ（`tools/hosting` は 30 秒）と、アプリの `maxAge`（1.3 節）の合計です。

- 巻き戻しを早く効かせたい画面は、`maxAge` を短くします。長くすると、問題の版をキャッシュしたアプリは、その間は古い（問題の）版を出し続けます。
- 同梱のフォールバック（2 節）は、ビルドに入れた版のままです。巻き戻しは届きません。
- テーマも画面と同じく、公開・巻き戻しできます（`/v1/theme`）。
- 公開の後は、報告の集計（6 節）で、その画面の版の報告が増えていないかを見ます。

## 12. 確認のチェックリスト

本番に出す前に、アプリの側で次を確かめてください。

- [ ] 画面のキャッシュをディスクに置き、鍵に言語（と、人ごとに違うならログインしている人）を入れた。ログアウトで消す
- [ ] 起動直後に通る画面に、同梱のフォールバックがあり、テストで読める
- [ ] トークンは fetcher の中で付け、配信元には送らない。JSON・`env` に入れていない
- [ ] 401 の扱い（更新してやり直す・ログインし直しを頼む `custom`）を決めた
- [ ] ログインの欄に `contentType` を書き、iOS の Associated Domains（`webcredentials:`）と Android の Digital Asset Links（`assetlinks.json`）でドメインとアプリを結び付けた
- [ ] 同梱の既定のテーマがあり、取得したテーマを保存する
- [ ] `t()` の表を渡した。日付を整形するなら `env.locale`・`env.timeZone`（`+09:00` の形）を入れた。「1.2万」のような整形が要るなら、`env.locale` を引数に取る関数を登録した
- [ ] `track` を解析 SDK に、報告を集計につないだ（画面の名前・版を付ける）
- [ ] `custom` の名前ごとの処理と、知らない名前で落ちないこと（`notHandled`）
- [ ] 開いてよい画面の表と、ディープリンクの読み替え。外から来る `route`・`params`・URL を確かめる
- [ ] Push 通知のタップで payload の URL をホストの `link` に渡す（行き先は骨格の `links`）。許可とトークンの登録はアプリとサーバで
- [ ] 既定の読み込み中・エラーの表示を渡した
- [ ] 読める版をサーバに送り、アプリの版を `env` に入れた
- [ ] `maxAge` を、巻き戻しの効く速さと入力の途中の画面の入れ替わりで決めた。下書きを端末で見る切り替えは開発用のビルドだけ

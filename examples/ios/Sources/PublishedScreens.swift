import SduiNative
import SwiftUI

/// 公開した画面の配信元（`tools/hosting` の Worker。Android のサンプルの `PUBLISHED_BASE_URL` と同じ）。住所は `project.yml` の
/// `SDUI_PUBLISHED_BASE_URL` に書き、空なら同梱の見本を配信の代わりに読む（[bundledSample]）。
/// `GET /v1/manifest` で公開中の画面の一覧、`GET /v1/screens/<名前>` で画面の JSON を返す。
let publishedBaseURL = (Bundle.main.object(forInfoDictionaryKey: "SduiPublishedBaseURL") as? String ?? "")
    .trimmingCharacters(in: CharacterSet(charactersIn: "/ "))

/// 一覧の先頭に出す、公開した画面（配信）の一覧。
let publishedRoute = "公開した画面"

/// 配信の画面名の形か（`tools/hosting` の `SCREEN_NAME` と同じ。遷移は `{"type":"navigate","route":"<画面名>"}` で書く）。
/// 履歴と URL に入れるので、この形でない名前は開かない。
func isPublishedScreenName(_ route: String) -> Bool {
    route.range(of: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$", options: .regularExpression) != nil
}

/// 配信から取る（取得はアプリのコード。ライブラリは HTTP を叩かない）。2xx でなければ失敗にする。
/// 段階的な公開の見出し（[publishedClientHeaders]）を付ける。
func fetchPublished(_ path: String) async throws -> Data {
    if publishedBaseURL.isEmpty { return try bundledSample(path) }
    guard let url = URL(string: "\(publishedBaseURL)/\(path)") else { throw URLError(.badURL) }
    var request = URLRequest(url: url, timeoutInterval: 10)
    for (name, value) in publishedClientHeaders() { request.setValue(value, forHTTPHeaderField: name) }
    let (data, response) = try await URLSession.shared.data(for: request)
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
        // 状態コードは `data` にも入れる（テーマの 404 を「未公開」と見分けるため）。
        throw SduiError("HTTP \(http.statusCode)", data: .number(Double(http.statusCode)))
    }
    return data
}

/// 配信の段階的な公開（試す版を一部の端末にだけ返す）・言語の版が使う見出し（`tools/hosting` の README の「段階的な公開」。Android の
/// `publishedClientHeaders` と同じ）。割り振りの ID は、初めて取るときに作る乱数（UUID）をこの端末に覚える。個人を特定できる値は送らない。
func publishedClientHeaders() -> [String: String] {
    let key = "sdui.example.rolloutBucket"
    let bucket: String
    if let saved = UserDefaults.standard.string(forKey: key) {
        bucket = saved
    } else {
        bucket = UUID().uuidString
        UserDefaults.standard.set(bucket, forKey: key)
    }
    // X-JsonUI-Library-Version はライブラリの版。配信はこの版で読めない新しい画面の代わりに、読める一番新しい公開済みの版を返す（#1068）。
    var headers = ["X-JsonUI-Bucket": bucket, "X-JsonUI-Platform": "ios", "X-JsonUI-Library-Version": SduiNative.version]
    if let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String { headers["X-JsonUI-App-Version"] = version }
    // 端末の言語。配信は画面に言語の版があれば、合う版を返す（無ければ元の日本語の画面。#1626・仕様 16 節）。
    headers[SduiLocale.headerName] = SduiLocale.device.tag
    return headers
}

/// 公開中の画面の一覧。開くたび・「読み直す」を押すたびに manifest を取り直す。
/// 配信は 30 秒までキャッシュされるので、公開してすぐは前の版が見えることがある。
struct PublishedScreenList: View {
    let open: (String) -> Void
    /// 公開したアプリ（下のタブのある 1 本のアプリ）を開く。
    let openApp: (String) -> Void
    @State private var names: [String]?
    @State private var apps: [String] = []
    @State private var error: String?
    @State private var reload = 0

    var body: some View {
        List {
            if let error {
                Text("読めませんでした: \(error)")
            }
            if let names {
                if names.isEmpty {
                    Text("公開中の画面はまだありません。公開すると、ここに出ます。")
                }
                // 公開したアプリを先に出す。
                ForEach(apps, id: \.self) { name in
                    Button("アプリ: \(name)") { openApp(name) }
                        .foregroundStyle(.primary)
                }
                ForEach(names, id: \.self) { name in
                    Button(name) { open(name) }
                        .foregroundStyle(.primary)
                }
            } else if error == nil {
                // 取得を待つ間は、文字ではなく OS 標準のくるくるを出す。
                ProgressView()
            }
        }
        .toolbar {
            Button("読み直す") { reload += 1 }
        }
        .navigationTitle(publishedRoute)
        .navigationBarTitleDisplayMode(.inline)
        .task(id: reload) { await load() }
    }

    private func load() async {
        error = nil
        do {
            let value = try JsonValue.parse(try await PublishedCache.fetch("manifest"))
            guard let screens = value["screens"]?.objectValue else {
                error = "manifest に screens のオブジェクトがありません"
                return
            }
            // 画面名の形でないキーは出さない（履歴と URL に入れるため）。
            names = screens.keys.filter(isPublishedScreenName).sorted()
            apps = manifestAppNames(value)
        } catch is CancellationError {
            return
        } catch {
            if Task.isCancelled { return }
            self.error = String(describing: error)
        }
    }
}

/// 公開中の画面を 1 つ描く。保存した版があればすぐに出し、裏で取り直して、中身が変わっていたら差し替える
/// （公開し直したら、開き直すと新しい版になる。Android のサンプルと同じ）。テーマと画面は同時に取り、パースはメインアクターの外で行う。
///
/// `params` は、この画面を開いた `navigate` の `params`。式の `env.route` に入れる（`env.route.id` のように読む）。
/// オブジェクトでなければ（一覧から開いたときなど）`env.route` は空のオブジェクト。
struct PublishedScreen: View {
    let name: String
    let params: JsonValue
    /// 描くテーマの名前（アプリの骨格の `theme`）。`nil` なら既定のテーマ（`/v1/theme`）。
    var themeName: String? = nil
    @State private var document: Result<SduiDocument, any Error>?
    /// 公開中のテーマ（画面の `@color/…` などを引く）。未公開・読めないときは `nil`（テーマなしで描く）。
    @State private var theme: SduiTheme?

    var body: some View {
        Group {
            switch document {
            case let .success(document):
                PublishedScreenBody(document: document, theme: theme, params: params)
            case let .failure(error):
                Text("\(name) を読めませんでした: \(String(describing: error))").padding()
            case nil:
                ProgressView()
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .task(id: name) {
            let path = "screens/\(name)"
            // 取り直しは保存した版を出すのと同時に始める（テーマも並べて取る）。
            async let freshTheme = fetchPublishedTheme(named: themeName)
            async let fresh = PublishedCache.fetch(path)
            let cached = await PublishedCache.cached(path)
            if let cachedTheme = await cachedPublishedTheme(named: themeName), theme == nil { theme = cachedTheme }
            // 画面に出している版のバイト列（同じ中身が届いたら作り直さない。入力中の state を消さない）。
            var shown: Data?
            if let cached {
                do {
                    let parsed = try await parsePublishedDocument(cached)
                    if Task.isCancelled { return }
                    document = .success(parsed)
                    shown = cached
                } catch {
                    print("SduiNative: cached \(name) is unreadable:", error)
                }
            }
            if let fetchedTheme = await freshTheme { theme = fetchedTheme.theme }
            do {
                let data = try await fresh
                if data != shown {
                    let parsed = try await parsePublishedDocument(data)
                    if Task.isCancelled { return }
                    document = .success(parsed)
                }
            } catch is CancellationError {
                return
            } catch {
                if Task.isCancelled { return }
                // 保存した版を出せていれば、取り直しの失敗はログだけにする。
                if case .success = document {
                    print("SduiNative: refresh \(name) failed:", error)
                } else {
                    document = .failure(error)
                }
            }
        }
    }
}

/// 読み込んだ公開画面を描く（テーマを渡し、画面の地の色をバーと下の端まで伸ばす）。スクショのテストもこれで描く。
struct PublishedScreenBody: View {
    let document: SduiDocument
    let theme: SduiTheme?
    let params: JsonValue
    /// 式の `env.now` に入れる時刻（エポックからのミリ秒）。`nil` ならライブラリが今の時刻を入れて進める。
    /// スクショのテストが時刻を止めるのに使う（カウントダウンの画面を毎回同じ絵にする）。
    var now: Int64? = nil
    /// 端末のライト・ダーク（テーマの色をこちらで引く。見本のアプリは端末のライト・ダークに合わせる）。
    @Environment(\.colorScheme) private var colorScheme
    /// アプリが持つ数（`env.cartCount` など）。カートの画面はこれが変わったら取り直す（`reloadOn`）。タブの裏にいる間に
    /// 変わっても、前に出たときに取り直す（仕様 11 節）。
    @ObservedObject private var appCounts = AppCountsModel.shared

    var body: some View {
        let scheme: SduiColorScheme = colorScheme == .dark ? .dark : .light
        let background = rootBackground(document, theme: theme, scheme: scheme)
        SduiView(document: document, env: publishedEnv(params, now: now, counts: appCounts.counts))
            .modifier(PublishedThemeModifier(theme: theme))
            // 画面の地の色を、下の端（ホームバーの所）まで伸ばす。
            .background { (background ?? Color.clear).ignoresSafeArea() }
            // バーを本文の地の色にし、本文から浮かないようにする（文字は明るさで黒か白。Android のサンプルと同じ）。
            // 画面の barStyle（transparent・scrollEdge）に従うよう、toolbarBackground を直接掛けない（仕様 1.4 節）。
            .sduiNavigationBarBackground(background)
            .toolbarColorScheme(rootIsDark(document, theme: theme, scheme: scheme) ? .dark : .light, for: .navigationBar)
            .onAppear { MeasureMode.contentAppeared() }
    }
}

/// 公開画面の式の `env`（型で書く。Android の `ScreenEnv` と同じ形）。`route` は開いたときの `params`、`locale` は見本なので `ja`。
struct ScreenEnv: Encodable {
    /// 開いたときの `params`（オブジェクトでなければ空）。sdui-json-native の値はそのまま入れられる。
    let route: JsonValue
    let locale: String
    /// カートの点数（タブのバッジと同じ値。カートの画面の `reloadOn`）。
    let cartCount: Int32
    /// 止めた今の時刻（`nil` なら書かない。書かなければライブラリが入れて進める）。
    let now: Int64?
}

/// 公開画面の式の `env`。JSON にできなければ（`route` は JSON から来た値なので起きない）、空の `env` にしてログに出す。
func publishedEnv(_ params: JsonValue, now: Int64? = nil, counts: AppCounts = AppCounts()) -> JsonValue {
    let env = ScreenEnv(
        route: params.objectValue.map(JsonValue.object) ?? .object([:]), locale: "ja", cartCount: counts.cartCount,
        now: now
    )
    do {
        return try JsonValue(encoding: env)
    } catch {
        print("SduiNative: cannot encode the env:", error)
        return [:]
    }
}

/// 取り直したテーマ。`theme` が `nil` なら未公開（404）か、JSON として読めない。
struct FetchedTheme {
    let theme: SduiTheme?
}

/// テーマを取る道。名前があれば名前付きのテーマ（`/v1/themes/<名前>`。アプリの骨格の `theme`）、無ければ既定のテーマ（`/v1/theme`）。
func publishedThemePath(_ name: String?) -> String {
    name.map { "themes/\($0)" } ?? "theme"
}

/// 公開中のテーマ（`GET /v1/theme`、名前があれば `GET /v1/themes/<名前>`）を取り直して保存する。未公開（404）なら保存した版も
/// 消して `FetchedTheme(theme: nil)`。届かないなど、ほかの失敗は `nil`（保存した版のまま描く。Android のサンプルと同じ）。
func fetchPublishedTheme(named name: String? = nil) async -> FetchedTheme? {
    let path = publishedThemePath(name)
    do {
        let data = try await PublishedCache.fetch(path)
        return FetchedTheme(theme: await parsePublishedTheme(data))
    } catch {
        if (error as? SduiError)?.data == .number(404) {
            await PublishedCache.remove(path)
            return FetchedTheme(theme: nil)
        }
        if !(error is CancellationError) { print("SduiNative: theme \(path) is not available:", error) }
        return nil
    }
}

/// 保存した公開中のテーマ（無い・読めなければ `nil`）。
func cachedPublishedTheme(named name: String? = nil) async -> SduiTheme? {
    guard let data = await PublishedCache.cached(publishedThemePath(name)) else { return nil }
    return await parsePublishedTheme(data)
}

/// テーマがあるときだけ渡す。
struct PublishedThemeModifier: ViewModifier {
    let theme: SduiTheme?

    func body(content: Content) -> some View {
        if let theme {
            content.sduiTheme(theme)
        } else {
            content
        }
    }
}

/// 画面のいちばん外のノードの `background` の色。色の文字列か、`theme` にある `@color/<名前>` なら、その色（式なら `nil`）。
/// テーマの色は `scheme`（ライトかダーク）の色で引く。
func rootBackground(_ document: SduiDocument, theme: SduiTheme?, scheme: SduiColorScheme = .light) -> Color? {
    rootColor(document, theme: theme, scheme: scheme).map {
        Color(.sRGB, red: Double($0.red) / 255, green: Double($0.green) / 255, blue: Double($0.blue) / 255, opacity: Double($0.alpha) / 255)
    }
}

/// いちばん外のノードの地が暗い色か（バーの文字を白にするか）。
func rootIsDark(_ document: SduiDocument, theme: SduiTheme?, scheme: SduiColorScheme = .light) -> Bool {
    guard let color = rootColor(document, theme: theme, scheme: scheme) else { return false }
    // 相対輝度（sRGB の値を線形に戻してから重みを掛ける。Android のサンプルの Compose の luminance() と同じ式）。
    // 0.5 以下を暗いとする（Android と同じ境目）。
    func linear(_ channel: UInt8) -> Double {
        let c = Double(channel) / 255
        return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }
    let luminance = 0.2126 * linear(color.red) + 0.7152 * linear(color.green) + 0.0722 * linear(color.blue)
    return luminance <= 0.5
}

private func rootColor(_ document: SduiDocument, theme: SduiTheme?, scheme: SduiColorScheme) -> SduiColor? {
    guard let value = document.body.props["background"]?.stringValue else { return nil }
    if value.hasPrefix("@color/") {
        return theme?.resolved(for: scheme).colors[String(value.dropFirst("@color/".count))]
    }
    return SduiColor.parse(value)
}

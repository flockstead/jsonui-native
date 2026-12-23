import JsonUI
import SwiftUI

/// 一覧から開く、公開したアプリの履歴の名前の頭（`app:<アプリ名>`。Android のサンプルの `APP_ROUTE_PREFIX` と同じ）。
let appRoutePrefix = "app:"

/// manifest の `apps`（公開中のアプリの骨格）の名前。無ければ空。
func manifestAppNames(_ manifest: JsonValue) -> [String] {
    (manifest["apps"]?.objectValue?.keys).map { $0.filter(isPublishedScreenName).sorted() } ?? []
}

/// Web エディタで公開したアプリを 1 本のアプリとして描く。骨格（`/v1/apps/<名前>`）の下のタブを `JsonUITabHost` で並べ、
/// タブの画面と、そこから `navigate` で開く画面は、公開画面（``PublishedScreen``）で描く（Android のサンプルと同じ）。
///
/// タブはそれぞれ自分の `NavigationStack` を持つので、一覧の `NavigationStack` には積まず、全画面で出す（入れ子にしない）。
/// 上の帯の「アプリを閉じる」で一覧に戻る（画面の中の ‹ 戻る と並んでも、どちらがどこへ戻るか分かるよう、閉じる言葉と × にする）。
struct PublishedApp: View {
    let name: String
    /// OS から届いた URL。骨格の `links` で引いて、選んでいるタブから開く（開けたかは `onLink` に返す）。
    var link: String?
    var onLink: @MainActor (String, Bool) -> Void = { _, _ in }
    let close: () -> Void
    @State private var app: Result<JsonUIAppDocument, any Error>?
    /// 公開中のテーマ（タブのバーの `@color/…` を引く）。骨格の `theme` があればその名前のテーマ、無ければ既定のテーマ。
    /// 保存した版は骨格より先に入れる（後から届いてタブを作り直さないように）。
    @State private var theme: JsonUITheme?
    /// アプリが持つカートの点数（タブのバッジの `env.cartCount`）。
    @ObservedObject private var appCounts = AppCountsModel.shared

    var body: some View {
        Group {
            switch app {
            case let .success(app):
                // 見本のアプリの画面は自分で見出しを描き、上のバーを出さないので、バーのボタンでは閉じられない。
                // 画面の上に細い帯を縦に積んで「アプリを閉じる」を置く（画面のボタンに重ねない。Android は OS の戻る操作で閉じる）。
                // `safeAreaInset` は `TabView` の中のタブまで届かず帯が見出しに重なったので、`VStack` で場所を取る。
                VStack(spacing: 0) {
                    HStack {
                        Button(action: close) {
                            Label("アプリを閉じる", systemImage: "xmark")
                                .font(.footnote)
                        }
                        Spacer()
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 6)
                    .background(.bar)
                    JsonUITabHost(app: app, env: appEnv(cartCount: appCounts.counts.cartCount), canOpen: isPublishedScreenName, link: link, onLink: onLink) { entry, _ in
                        PublishedScreen(name: entry.route, params: entry.params, themeName: app.theme)
                    }
                    .modifier(PublishedThemeModifier(theme: theme))
                }
            case let .failure(error):
                VStack(spacing: 16) {
                    Text("\(name) を読めませんでした: \(String(describing: error))")
                    Button("閉じる", action: close)
                }
                .padding()
                // 骨格を読めなければ、届いた URL はこのアプリでは開けない。開けなかったと返して消してもらう（持ったままだと、
                // 閉じた後に一覧のホストが開いてしまう）。
                .onAppear { refuse(link) }
                .onChange(of: link) { refuse($0) }
            case nil:
                // 読み込み中に届いた URL は持っておき、骨格が届いたら JsonUITabHost が最初に出たときに開く。
                ProgressView()
            }
        }
        .task(id: name) {
            // 骨格を取ってから、骨格の `theme` が指すテーマを取る（保存した版をすぐに使う）。パースはメインアクターの外で行う。
            do {
                let data = try await fetchPublished("apps/\(name)")
                let parsed = try await Task.detached(priority: .userInitiated) { try JsonUIAppDocument.parse(data) }.value
                parsed.issues.forEach { print("JsonUI: app \(name):", $0) }
                if let cached = await cachedPublishedTheme(named: parsed.theme), theme == nil { theme = cached }
                if Task.isCancelled { return }
                app = .success(parsed)
                if let fetched = await fetchPublishedTheme(named: parsed.theme) { theme = fetched.theme }
            } catch is CancellationError {
                return
            } catch {
                if Task.isCancelled { return }
                app = .failure(error)
            }
        }
    }

    private func refuse(_ url: String?) {
        if let url { onLink(url, false) }
    }
}

/// タブのラベル・バッジの式の `env`（型で書く。Android の `AppEnv` と同じ形）。見本では未読の件数を固定で入れ、カートの点数を
/// ``AppCountsModel`` から入れる（本物のアプリでは、サーバの未読の件数・カートの点数などを入れる）。
private struct AppEnv: Encodable {
    let unread: Int32
    let locale: String
    let cartCount: Int32
}

/// 数と文字だけなので JSON にできないことは無いが、できなければ空の `env` にしてログに出す。
private func appEnv(cartCount: Int32) -> JsonValue {
    do {
        return try JsonValue(encoding: AppEnv(unread: 3, locale: "ja", cartCount: cartCount))
    } catch {
        print("JsonUI: cannot encode the env:", error)
        return [:]
    }
}

/// 全画面で出しているアプリの名前（`fullScreenCover(item:)` に渡す）。
struct OpenedApp: Identifiable {
    let name: String
    var id: String { name }
}

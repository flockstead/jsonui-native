#if canImport(SwiftUI)
import Foundation
import JsonUICore
import SwiftUI

/// 画面のドキュメントをサーバから取得して描くエントリポイント（`docs/spec/screen-loading.md`）。
///
/// ```swift
/// JsonUIScreenView(request: ["screen": "home"], cache: diskCache, maxAge: 300, fallback: bundledHome)
///     .jsonUIDataFetcher(MyFetcher(api: apiClient))
/// ```
///
/// `request` を環境の fetcher（`jsonUIDataFetcher`）に渡して取得し、キャッシュ・フォールバックと合わせて
/// `JsonUIScreenLoader` が出すものを決めます。出すドキュメントがあれば `JsonUIView` で描き、無ければ
/// `jsonUIAsyncPlaceholder` の `loading` / `error` を描きます（無ければ `loading` は `ProgressView`、`error` は何も描かない）。
/// `error` に渡る `retry` を呼ぶと取得し直します。
/// 画面が出たら読み、隠れたら取得を止め、また出たら途中で止まった取得・失敗した取得をやり直します。
///
/// ドキュメントが差し替わる（キャッシュの後に新しいものが届いた など）と、中の `JsonUIView` を作り直します（`state` も初めから）。
/// `restorationID` を渡したときに、プロセスの作り直しの後に `state` を戻すのは、最初に出したドキュメント（多くはキャッシュ）だけです。
/// `request`・`componentLibrary` が変わったら読み込み役を作り直します（束は中身で比べる）。`cache`・`maxAge`・`fallback` だけを変えても
/// 作り直さないので、効かせるには `.id(...)` を変えてください。
/// 引っ張って更新はまだ付けていません。
public struct JsonUIScreenView: View {
    @StateObject private var identity = JsonUIScreenIdentity()
    private let request: JsonValue
    private let cache: (any JsonUIScreenCache)?
    private let maxAge: Double?
    private let fallback: JsonValue?
    private let componentLibrary: JsonUIComponentLibrary
    private let env: JsonValue
    private let restorationID: String?

    /// - Parameters:
    ///   - request: fetcher に渡すリクエストで、キャッシュの鍵。
    ///   - cache: キャッシュ。`nil` なら読まず・書かない。
    ///   - maxAge: キャッシュを新しいとみなす秒数。`nil` なら、キャッシュを出しても必ず取得し直す。
    ///   - fallback: 取得に失敗し、キャッシュも無いときに出すドキュメント（アプリに同梱したもの）。
    ///   - componentLibrary: 画面をパースするときに使う部品の束（``JsonUIComponentLibrary``。仕様 1.6 節）。取得・キャッシュ・
    ///     フォールバックのどれにも使う。束の ``JsonUIComponentLibrary/issues`` は流さない（束を読んだアプリが流す）。
    ///   - env: 式の `env`（`JsonUIView` と同じ）。
    ///   - restorationID: `JsonUIView` の `restorationID`（プロセスの作り直しの後に `state` を戻す）。
    public init(
        request: JsonValue,
        cache: (any JsonUIScreenCache)? = nil,
        maxAge: Double? = nil,
        fallback: JsonValue? = nil,
        componentLibrary: JsonUIComponentLibrary = .empty,
        env: JsonValue = .object([:]),
        restorationID: String? = nil
    ) {
        self.request = request
        self.cache = cache
        self.maxAge = maxAge
        self.fallback = fallback
        self.componentLibrary = componentLibrary
        self.env = env
        self.restorationID = restorationID
    }

    public var body: some View {
        // リクエストか束が変わったら、読み込み役ごと作り直す（Compose と同じ。前の取得は onDisappear で止まる）。
        JsonUILoadedScreen(
            request: request, cache: cache, maxAge: maxAge, fallback: fallback, componentLibrary: componentLibrary,
            env: env, restorationID: restorationID
        )
        .id(identity.revision(request: request, componentLibrary: componentLibrary))
    }
}

/// リクエストと部品の束が前と同じかを見て、変わるたびに進む番号を出す。
///
/// 番号は渡された値だけで決まるので、描画の中で呼んでよい（`@Published` を持たず、描き直しを起こさない）。
/// 文字列は合成の違い（NFC と NFD）も区別する（`JsonValue` の `==` は区別しない）。
@MainActor
final class JsonUIScreenIdentity: ObservableObject {
    private var last: (request: JsonValue, library: JsonUIComponentLibrary)?
    private var current = 0

    func revision(request: JsonValue, componentLibrary: JsonUIComponentLibrary) -> Int {
        if let last, last.request.strictlyEquals(request), last.library.strictlyEquals(componentLibrary) { return current }
        if last != nil { current += 1 }
        last = (request, componentLibrary)
        return current
    }
}

/// 1 つのリクエストの画面。
private struct JsonUILoadedScreen: View {
    @StateObject private var model: JsonUIScreenViewModel
    private let env: JsonValue
    private let restorationID: String?

    @Environment(\.jsonUIDataFetcher) private var fetcher
    @Environment(\.jsonUIIssueReporter) private var report
    @Environment(\.jsonUIAsyncPlaceholder) private var asyncPlaceholder

    init(
        request: JsonValue, cache: (any JsonUIScreenCache)?, maxAge: Double?, fallback: JsonValue?,
        componentLibrary: JsonUIComponentLibrary, env: JsonValue, restorationID: String?
    ) {
        _model = StateObject(wrappedValue: JsonUIScreenViewModel(
            request: request, cache: cache, maxAge: maxAge, fallback: fallback, componentLibrary: componentLibrary
        ))
        self.env = env
        self.restorationID = restorationID
    }

    var body: some View {
        // 次の取得・報告が、今の環境のものを使うようにする（描き直しの合図ではないので、描画中に書いてよい）。
        let _ = model.services.update(fetcher: fetcher, strings: JsonUIStrings(), report: report)
        let snapshot = model.snapshot
        // 1 つの入れ物に onAppear / onDisappear を付ける（Group だと中身が替わるたびに子ごとに呼ばれ、stop() が後から来うる）。
        ZStack {
            switch snapshot.asyncPhase {
            case .content:
                if let document = snapshot.document {
                    JsonUIView(document: document, env: env, restorationID: restorationID)
                        .id(snapshot.documentRevision)
                }
            case .loading:
                if let asyncPlaceholder {
                    asyncPlaceholder(.loading, model.retry)
                } else {
                    ProgressView()
                }
            case .error:
                if let asyncPlaceholder {
                    asyncPlaceholder(.error, model.retry)
                }
            }
        }
        .onAppear { model.loader.start() }
        .onDisappear { model.loader.stop() }
    }
}

/// `JsonUIScreenView` の読み込み役と、その状態を SwiftUI に渡す箱。
@MainActor
final class JsonUIScreenViewModel: ObservableObject {
    let services: JsonUICurrentServices
    let loader: JsonUIScreenLoader
    @Published private(set) var snapshot: JsonUIScreenLoader.Snapshot
    private var observation: Task<Void, Never>?

    init(
        request: JsonValue,
        cache: (any JsonUIScreenCache)?,
        maxAge: Double?,
        fallback: JsonValue?,
        componentLibrary: JsonUIComponentLibrary = .empty
    ) {
        let services = JsonUICurrentServices()
        self.services = services
        loader = JsonUIScreenLoader(
            request: request,
            currentFetcher: { services.fetcher },
            cache: cache,
            maxAge: maxAge,
            fallback: fallback,
            // フォールバックの問題は作るとき（描画の中）に見つかるので、描画の外で流す。
            report: services.forwardingReport,
            componentLibrary: componentLibrary
        )
        snapshot = loader.snapshot
        let stream = loader.snapshots()
        observation = Task { [weak self] in
            for await next in stream {
                guard let self else { return }
                self.snapshot = next
            }
        }
    }

    /// プレースホルダの「もう一度」。取得し直す。
    func retry() {
        loader.refresh()
    }

    deinit {
        observation?.cancel()
    }
}
#endif

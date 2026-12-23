import Foundation

/// 画面のドキュメントを、キャッシュ・取得・フォールバックから読み、パースして出します（`docs/spec/screen-loading.md`）。
///
/// 状態の移り変わりは `JsonUIScreenLoadState` が決め、この型はその指示どおりにキャッシュを読み書きし、取得を始める・取り消すだけです。
/// - `start()`（画面が表示された）で、初めてならキャッシュを読み、要れば取得する。
/// - `stop()`（画面が消えた）で、キャッシュの読み込みと取得を止める（次の `start()` で続ける）。
/// - `refresh()` で取得し直す（引っ張って更新など）。
///
/// 今の状態は `snapshot`、変わるたびの値は `snapshots()` で読みます。キャッシュと取得の結果はパースしてから状態に渡し、
/// パースできなかったものは報告（`screenLoadFailed`）に流します。画面が消えたら `stop()` を呼んでください
/// （捨てたときも取得は止めますが、表示から外れた画面の取得はそこで止めるため）。
@MainActor
public final class JsonUIScreenLoader {
    /// 出しているものと段階。
    public struct Snapshot: Sendable {
        public var phase: JsonUIScreenLoadState.Phase
        public var source: JsonUIScreenLoadState.Source?
        /// 出しているドキュメント（パースしたもの）。
        public var document: JsonUIDocument?
        /// 最後の失敗。取得に成功するまで残す。
        public var error: JsonUIError?
        /// 取得している（出すものがあっても）。
        public var refreshing: Bool
        /// 出すドキュメントが差し替わるたびに 1 増える番号（0 は出していない）。ビューを作り直すかの判定に使う。
        public var documentRevision: Int

        /// 何を描くか（仕様 5 節）。ドキュメントがあれば `content`、無く `failed` なら `error`、それ以外（`idle`・`loading`）は `loading`。
        public var asyncPhase: JsonUIAsyncPhase {
            if document != nil { return .content }
            return phase == .failed ? .error : .loading
        }
    }

    /// 報告の場所。
    enum Location {
        /// 取得の失敗・取得したものがパースできない。
        static let fetch = "screen"
        /// キャッシュの読み書きの失敗・キャッシュがパースできない。
        static let cache = "screen.cache"
        /// フォールバックがパースできない。
        static let fallback = "screen.fallback"
    }

    private let request: JsonValue
    private let fetcher: @MainActor () -> (any JsonUIDataFetcher)?
    private let cache: (any JsonUIScreenCache)?
    private let fallback: JsonUIDocument?
    private let report: JsonUIIssueReporter?
    private let componentLibrary: JsonUIComponentLibrary
    private let now: @Sendable () -> Date

    private var state: JsonUIScreenLoadState
    /// `state.document` をパースしたもの。
    private var document: JsonUIDocument?
    private var documentRevision = 0
    private var fetches: [Int: Task<Void, Never>] = [:]
    private var cacheRead: (id: Int, task: Task<Void, Never>)?
    private var lastCacheReadID = 0
    /// 最後に始めたキャッシュへの書き込み。次の書き込みはこれが終わってから呼ぶ。
    private var lastWrite: Task<Void, Never>?
    private var subscribers: [Int: AsyncStream<Snapshot>.Continuation] = [:]
    private var lastSubscriberID = 0

    /// 今の状態。
    public private(set) var snapshot: Snapshot

    /// 走っている取得の数（テスト用）。
    var fetchingCount: Int { fetches.count }

    /// - Parameters:
    ///   - request: `fetcher` に渡すリクエストで、キャッシュの鍵。
    ///   - fetcher: ドキュメントを取得する。`fetch` だけを使う（購読しない）。
    ///   - cache: キャッシュ。`nil` なら読まず・書かない。
    ///   - maxAge: キャッシュを新しいとみなす秒数。`nil` なら、キャッシュを出しても必ず取得し直す。
    ///   - fallback: 取得に失敗し、キャッシュも無いときに出すドキュメント（アプリに同梱したもの）。パースできなければ報告して無いものとする。
    ///   - componentLibrary: 画面をパースするときに使う部品の束（``JsonUIComponentLibrary``。仕様 1.6 節）。取得・キャッシュ・
    ///     フォールバックのどの画面にも使う。パースした後の画面は束を差し替えても変わらないので、画面を読む前に束を用意する。
    ///   - now: キャッシュの経過を測る時計（テストで差し替える）。
    public convenience init(
        request: JsonValue,
        fetcher: any JsonUIDataFetcher,
        cache: (any JsonUIScreenCache)? = nil,
        maxAge: Double? = nil,
        fallback: JsonValue? = nil,
        report: JsonUIIssueReporter? = nil,
        componentLibrary: JsonUIComponentLibrary = .empty,
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.init(
            request: request, currentFetcher: { fetcher }, cache: cache, maxAge: maxAge, fallback: fallback, report: report,
            componentLibrary: componentLibrary, now: now
        )
    }

    /// `currentFetcher` を取得のたびに呼んで、その時の fetcher を使います（レンダラが、アプリが今渡しているものを使うため）。
    /// `nil` を返したら、その取得は `no fetcher` の失敗と `screenLoadFailed` の報告になります。
    /// ほかの引数は `init(request:fetcher:…)` と同じです。
    public init(
        request: JsonValue,
        currentFetcher: @escaping @MainActor () -> (any JsonUIDataFetcher)?,
        cache: (any JsonUIScreenCache)? = nil,
        maxAge: Double? = nil,
        fallback: JsonValue? = nil,
        report: JsonUIIssueReporter? = nil,
        componentLibrary: JsonUIComponentLibrary = .empty,
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.request = request
        self.fetcher = currentFetcher
        self.cache = cache
        self.report = report
        self.componentLibrary = componentLibrary
        self.now = now
        var parsedFallback: JsonUIDocument?
        if let fallback {
            parsedFallback = Self.parse(fallback, at: Location.fallback, library: componentLibrary, report: report)
        }
        self.fallback = parsedFallback
        state = JsonUIScreenLoadState(maxAge: maxAge, fallback: parsedFallback == nil ? nil : fallback)
        snapshot = Snapshot(phase: .idle, source: nil, document: nil, error: nil, refreshing: false, documentRevision: 0)
    }

    deinit {
        // stop() を呼ばずに捨てられても、取得とキャッシュの読み込みを止める（書き込みは書き終える）。
        for task in fetches.values { task.cancel() }
        cacheRead?.task.cancel()
        // 読み手の `for await` が抜けられるように終える。
        for continuation in subscribers.values { continuation.finish() }
    }

    /// 状態を購読します。今の状態を最初に流し、その後は変わるたびに流します（溜まったら最新だけ）。
    public func snapshots() -> AsyncStream<Snapshot> {
        let (stream, continuation) = AsyncStream<Snapshot>.makeStream(bufferingPolicy: .bufferingNewest(1))
        lastSubscriberID += 1
        let id = lastSubscriberID
        subscribers[id] = continuation
        continuation.yield(snapshot)
        // 外側の閉包で弱く持つ（内側だけで [weak self] にすると外側が強く持ち、列とローダーが互いを離さない）。
        continuation.onTermination = { [weak self] _ in
            Task { @MainActor in self?.subscribers[id] = nil }
        }
        return stream
    }

    /// 画面が表示された。
    public func start() {
        apply { $0.start() }
    }

    /// 画面が消えた。キャッシュの読み込みと取得を止める。
    public func stop() {
        cacheRead?.task.cancel()
        cacheRead = nil
        apply { $0.stop() }
    }

    /// 取得し直す。
    public func refresh() {
        apply { $0.refresh() }
    }

    // MARK: - 指示の実行

    /// 2 つのドキュメントが値の比べの決まりで同じか（どちらも無ければ同じ、片方だけなら違う）。
    private static func sameDocument(_ a: JsonValue?, _ b: JsonValue?) -> Bool {
        switch (a, b) {
        case (nil, nil): return true
        case let (a?, b?): return a.strictlyEquals(b)
        default: return false
        }
    }

    /// 状態を進め、指示を実行し、出すものを更新する。`parsed` は、この出来事で渡したドキュメントをパースしたもの。
    private func apply(
        parsed: JsonUIDocument? = nil,
        _ transition: (inout JsonUIScreenLoadState) -> [JsonUIScreenLoadState.Effect]
    ) {
        let before = state.document
        let effects = transition(&state)
        // 値の比べの決まり（strictlyEquals。文字列はコードポイント、数は値）で比べる。`!=` は正準等価なので、正準等価な文字だけ違う
        // 取得の結果を出さなかった（Kotlin と同じ。#545）。
        if !Self.sameDocument(state.document, before) {
            document = state.source == .fallback ? fallback : parsed
            documentRevision += 1
        }
        snapshot = Snapshot(
            phase: state.phase, source: state.source, document: document, error: state.error, refreshing: state.refreshing,
            documentRevision: documentRevision
        )
        for continuation in subscribers.values { continuation.yield(snapshot) }
        for effect in effects {
            switch effect {
            case .readCache: readCache()
            case let .fetch(id): fetches[id] = startFetch(id)
            case let .cancel(id): fetches.removeValue(forKey: id)?.cancel()
            case let .writeCache(json): writeCache(json)
            }
        }
    }

    private func readCache() {
        lastCacheReadID += 1
        let id = lastCacheReadID
        let request = request
        let cache = cache
        let task = Task { [weak self, report] in
            var entry: JsonUIScreenCacheEntry?
            do {
                entry = try await cache?.read(request)
            } catch {
                if Task.isCancelled { return }
                report?(JsonUIIssue(.screenLoadFailed, at: Location.cache, "cache read failed: \(error)"))
            }
            if Task.isCancelled { return }
            self?.cacheDidLoad(entry, id: id)
        }
        cacheRead = (id, task)
    }

    private func cacheDidLoad(_ entry: JsonUIScreenCacheEntry?, id: Int) {
        // stop() の後に届いた古い読み込みは無視する（次の start() で読み直す）。
        guard cacheRead?.id == id else { return }
        cacheRead = nil
        guard let entry, let parsed = Self.parse(entry.document, at: Location.cache, library: componentLibrary, report: report) else {
            apply { $0.cacheLoaded(nil) }
            return
        }
        let age = now().timeIntervalSince(entry.storedAt)
        apply(parsed: parsed) { $0.cacheLoaded(.init(document: entry.document, age: age)) }
    }

    private func startFetch(_ id: Int) -> Task<Void, Never> {
        let request = request
        guard let fetcher = fetcher() else {
            report?(JsonUIIssue(.screenLoadFailed, at: Location.fetch, "no fetcher for screen"))
            return Task { [weak self] in
                if Task.isCancelled { return }
                self?.fetchDidFinish(id, .failure(JsonUIError("no fetcher")))
            }
        }
        return Task { [weak self, report] in
            let json: JsonValue
            do {
                json = try await fetcher.fetch(request)
            } catch {
                // 取り消し（stop・取得し直し）なら何もしない。
                if Task.isCancelled { return }
                let failure: JsonUIError
                if let error = error as? JsonUIError {
                    failure = error
                } else {
                    report?(JsonUIIssue(.screenLoadFailed, at: Location.fetch, "fetch failed: \(error)"))
                    failure = JsonUIError("request failed")
                }
                self?.fetchDidFinish(id, .failure(failure))
                return
            }
            if Task.isCancelled { return }
            self?.fetchDidFinish(id, .success(json))
        }
    }

    private func fetchDidFinish(_ id: Int, _ outcome: Result<JsonValue, JsonUIError>) {
        fetches[id] = nil
        switch outcome {
        case let .success(json):
            guard let parsed = Self.parse(json, at: Location.fetch, library: componentLibrary, report: report) else {
                apply { $0.failed(id: id, error: JsonUIError("invalid document")) }
                return
            }
            apply(parsed: parsed) { $0.succeeded(id: id, document: json) }
        case let .failure(error):
            apply { $0.failed(id: id, error: error) }
        }
    }

    private func writeCache(_ json: JsonValue) {
        guard let cache else { return }
        let request = request
        // 前の書き込みが終わってから呼ぶ（呼んだ順に 1 つずつ書く。遅れて終わった古い取得の結果で新しいものを上書きしない。
        // 別々の Task の書き込みは、キャッシュが actor でなければ同時に走り、終わる順も呼ばれる順も決まらない）。
        let previous = lastWrite
        // 画面が消えても書き終える（取り消さない）。
        lastWrite = Task { [report] in
            await previous?.value
            do {
                try await cache.write(request, document: json)
            } catch {
                report?(JsonUIIssue(.screenLoadFailed, at: Location.cache, "cache write failed: \(error)"))
            }
        }
    }

    /// パースする。できなければ報告して `nil`。
    private static func parse(
        _ json: JsonValue, at location: String, library: JsonUIComponentLibrary, report: JsonUIIssueReporter?
    ) -> JsonUIDocument? {
        do {
            return try JsonUIDocument.parse(json, componentLibrary: library)
        } catch {
            report?(JsonUIIssue(.screenLoadFailed, at: location, "invalid document: \(error)"))
            return nil
        }
    }
}

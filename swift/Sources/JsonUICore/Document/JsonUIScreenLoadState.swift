/// 画面のドキュメント（JSON）を取得するときの状態と、その移り変わり（`docs/spec/screen-loading.md`）。
///
/// 出来事（表示された・消えた・取得し直し・キャッシュを読み終えた・取得の結果）を受け取って状態を進め、
/// キャッシュの読み書き・取得の開始・取り消しの指示を返すだけの純粋な型です。取得とキャッシュはアプリが渡す実装で行い、
/// 指示どおりに呼ぶのはレンダラの側です。共有の表は `schema/samples/screen/load.json`。
///
/// 1 つの状態は 1 つの画面のリクエスト（キャッシュの鍵）に対応します。鍵が変わったら（ログイン・言語など）作り直してください。
/// ドキュメントはここでは読みません。キャッシュ・取得の結果は、パースできたものだけを渡します（`cacheLoaded`・`succeeded`）。
public struct JsonUIScreenLoadState: Sendable {
    /// 段階。
    public enum Phase: String, Sendable, Hashable {
        /// まだ始めていない。
        case idle
        /// 出すものがまだ無い（キャッシュを読んでいる・取得している）。
        case loading
        /// ドキュメントを出している。
        case ready
        /// 出すものが無いまま失敗した（キャッシュもフォールバックも無い）。
        case failed
    }

    /// 出しているドキュメントの出どころ。
    public enum Source: String, Sendable, Hashable {
        case cache, network, fallback
    }

    /// 指示。
    public enum Effect: Sendable, Hashable {
        /// キャッシュを読む。終わったら `cacheLoaded` を呼ぶ。
        case readCache
        /// 番号 `id` の取得を始める。
        case fetch(id: Int)
        /// 番号 `id` の取得を取り消す。
        case cancel(id: Int)
        /// 取得で得たドキュメント（`succeeded` で渡したもの）をキャッシュに書く。
        case writeCache(document: JsonValue)
    }

    /// キャッシュから読んだもの。
    public struct CacheEntry: Sendable, Hashable {
        /// ドキュメントの JSON。
        public var document: JsonValue
        /// 書いてからの秒数。
        public var age: Double

        public init(document: JsonValue, age: Double) {
            self.document = document
            self.age = age
        }
    }

    /// キャッシュを新しいとみなす秒数。`nil` なら、キャッシュを出しても必ず取得し直す。
    public let maxAge: Double?
    /// 取得に失敗し、キャッシュも無いときに出すドキュメント（アプリに同梱したもの）。
    public let fallback: JsonValue?

    public private(set) var phase: Phase = .idle
    public private(set) var source: Source?
    /// 出しているドキュメント。
    public private(set) var document: JsonValue?
    /// 最後の失敗。取得に成功するまで残す。
    public private(set) var error: JsonUIError?

    /// 表示されている（`start` から `stop` まで）。
    private var active = false
    /// キャッシュの読み込みを待っている。
    private var readingCache = false
    /// 今の取得の番号。
    private var inFlight: Int?
    /// 取得を `stop` で止めた・止めている間に取得が要るとわかった。次の `start` で取得する。
    private var interrupted = false
    private var lastID = 0

    public init(maxAge: Double? = nil, fallback: JsonValue? = nil) {
        self.maxAge = maxAge
        self.fallback = fallback
    }

    /// 取得している（出すものがあっても）。
    public var refreshing: Bool { inFlight != nil }

    /// 表示された。初めてならキャッシュを読む。取得が途中で止まっていた・何も出せずに失敗していたなら取得し直す。
    public mutating func start() -> [Effect] {
        active = true
        if phase == .idle {
            phase = .loading
            readingCache = true
            return [.readCache]
        }
        // 途中で止まった取得と、何も出せずに失敗した後は取得し直す。
        guard interrupted || phase == .failed else { return [] }
        return fetch()
    }

    /// 消えた。取得中なら取り消し、次の `start` で取得し直す。キャッシュを読んでいる途中なら、
    /// 始める前に戻す（読み込みは取り消してよい。後から届いた `cacheLoaded` は無視し、次の `start` で読み直す）。
    public mutating func stop() -> [Effect] {
        active = false
        if readingCache {
            readingCache = false
            phase = .idle
            return []
        }
        guard let id = inFlight else { return [] }
        inFlight = nil
        interrupted = true
        return [.cancel(id: id)]
    }

    /// 取得し直す（引っ張って更新など）。キャッシュを読んでいる間と、始める前は何もしない。
    public mutating func refresh() -> [Effect] {
        guard phase != .idle, !readingCache else { return [] }
        return fetch()
    }

    /// キャッシュを読み終えた（無ければ・パースできなければ `nil`。パースできなかったことは渡す側が報告する）。新しければそれを出して終わり、
    /// 古ければ出してから取得し、無ければ取得する。
    public mutating func cacheLoaded(_ entry: CacheEntry?) -> [Effect] {
        guard readingCache else { return [] }
        readingCache = false
        if let entry {
            phase = .ready
            source = .cache
            document = entry.document
            if isFresh(entry.age) { return [] }
        }
        return fetch()
    }

    /// 番号 `id` の取得が成功した。今の取得でなければ（取り消した古いもの）無視する。
    /// `document` はパースできたものだけを渡す（パースできない応答は `failed` で伝える）。
    public mutating func succeeded(id: Int, document: JsonValue) -> [Effect] {
        guard inFlight == id else { return [] }
        inFlight = nil
        phase = .ready
        source = .network
        self.document = document
        error = nil
        return [.writeCache(document: document)]
    }

    /// 番号 `id` の取得が失敗した。今の取得でなければ無視する。出しているものは残し、
    /// 何も出していなければフォールバックを出す（それも無ければ `failed`）。
    public mutating func failed(id: Int, error: JsonUIError) -> [Effect] {
        guard inFlight == id else { return [] }
        inFlight = nil
        self.error = error
        if document == nil {
            if let fallback {
                phase = .ready
                source = .fallback
                document = fallback
            } else {
                phase = .failed
            }
        }
        return []
    }

    /// `maxAge` より若いか。負・NaN の経過（時計が戻ったなど）と、負・NaN の `maxAge` は古いとみなす。
    private func isFresh(_ age: Double) -> Bool {
        guard let maxAge, maxAge > 0, age >= 0 else { return false }
        return age < maxAge
    }

    private mutating func fetch() -> [Effect] {
        guard active else {
            interrupted = true
            if document == nil { phase = .loading }
            return []
        }
        var effects: [Effect] = []
        if let old = inFlight { effects.append(.cancel(id: old)) }
        lastID += 1
        inFlight = lastID
        interrupted = false
        if document == nil { phase = .loading }
        effects.append(.fetch(id: lastID))
        return effects
    }
}

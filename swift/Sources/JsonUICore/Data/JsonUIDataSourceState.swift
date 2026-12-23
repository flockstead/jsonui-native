/// データソース 1 つの読み込みの状態と、その移り変わり。
///
/// 出来事（表示された・消えた・`reload`・`loadMore`・`reloadOn` の変化・取得が流した値・取得の終わり）を受け取って、状態を進め、
/// 取得の開始・取り消しの指示を返すだけの純粋な型です。取得そのものは `JsonUIDataSources` が行います。
/// 決まりは `docs/spec/schema-v1.md` の 11 節と、共有の表 `schema/samples/data/` にあります。
public struct JsonUIDataSourceState: Sendable {
    /// 読み込みの状態。`data.<名前>.status` に出す文字列と同じ。
    public enum Status: String, Sendable, Hashable {
        case idle, loading, success, error
    }

    /// 取得の指示。
    public enum Effect: Sendable, Hashable {
        /// 番号 `id` の取得を始める（`request` はこの時点の State で評価する）。
        case fetch(id: Int)
        /// 番号 `id` の取得を取り消す。
        case cancel(id: Int)
    }

    public let load: JsonUIDataSource.Load
    /// 続きのページを足す取り方（11.2 節）。`nil` なら `loadMore` は何もしない。
    public let paging: JsonUIDataSource.Paging?
    /// 表示中に取得し直す間隔（秒。11.3 節）。`nil` なら取得し直さない（式で書いたときも `nil`）。
    public let refreshInterval: Double?
    /// いま使う間隔。数で書いたなら `refreshInterval`、式で書いたなら `JsonUIDataSources` が評価するたびに書き換える
    /// （評価するまでは `nil`）。
    var currentRefreshInterval: Double?
    /// 購読で届いた値を差し替えるか足すか（仕様 11.4 節）。
    private let mode: JsonUIDataSource.Mode
    private let limit: Int
    private let initial: JsonValue
    /// `mode` が足すとき、値を足し始めた購読の番号（新しい取得の最初の値は `initial` から足す）。
    private var appendingID: Int?
    /// 最後に届いた値を足せなかった理由（型が合わない・`null`）。`JsonUIDataSources` が報告に使い、次の値で消える。
    private(set) var appendProblem: String?
    public private(set) var status: Status = .idle
    /// 最後に取得できた値（取得前は `initial`）。取得し直す間も残す。
    public private(set) var value: JsonValue
    /// 最後の失敗。成功するまで残す。
    public private(set) var error: JsonUIError?

    /// 表示されている（`start` から `stop` まで）。
    private var active = false
    /// 今の取得の番号。値を流している間（購読中）も、終わるまで持つ。
    private var inFlight: Int?
    /// 値を流している途中の購読を `stop` で止めた。次の `start` で購読し直す。
    private var interrupted = false
    private var lastID = 0
    /// 続きのページの取得の番号。
    private var moreInFlight: Int?
    /// 続きのページの最後の失敗。次の `loadMore`・1 ページ目の取得まで残す。
    public private(set) var moreError: JsonUIError? {
        didSet { pageInvalid = false }
    }
    /// `moreError` が、届いたページの形の誤り（項目が配列でない）によるもの。`JsonUIDataSources` が報告に使う
    /// （アプリの失敗の文言と取り違えないよう、文字列では見分けない）。
    private(set) var pageInvalid = false
    /// 1 ページ目から数えて、読んだページの数（1 ページ目の成功で 1）。
    private var pages = 0
    /// 最後に読んだページの項目が空だった（`hasMore` のパスが無いときの終わりの印）。
    private var lastPageEmpty = false
    /// 続けて失敗した 1 ページ目の取得の数（成功・値を受け取ったら 0）。間隔を延ばすのに使う。
    private(set) var failures = 0
    /// 1 ページ目の取得が終わった（成功・失敗・流し終えた）回数。`JsonUIDataSources` が、間隔を測り始める時を知るのに使う。
    private(set) var settledCount = 0

    public init(_ source: JsonUIDataSource) {
        load = source.load
        paging = source.paging
        refreshInterval = source.refreshInterval
        currentRefreshInterval = source.refreshInterval
        mode = source.mode
        limit = source.limit
        initial = source.initial ?? .null
        value = source.initial ?? .null
    }

    /// 足していった項目の数の上限（`list` の項目の上限と同じ）。ここまで来たら続きは読まない。
    public static let maxPagedItems = JsonUIComponent.List.maxItems

    /// 続きのページの項目が配列でなかったときの `moreError.message`。
    static let invalidPageMessage = "invalid page"

    /// 続けて失敗したときの間隔の倍率の上限（2^3 = 8 倍）。
    public static let maxRefreshBackoffExponent = 3

    /// 取得し直すまでの間隔（秒）。`interval × 2^min(続けて失敗した数, 3)`。
    public static func backoffDelay(interval: Double, failures: Int) -> Double {
        interval * Double(1 << min(max(failures, 0), maxRefreshBackoffExponent))
    }

    /// 今、取得し直すのを待っているなら、前の取得が終わってから待つ秒数。待っていなければ `nil`。
    ///
    /// `refreshInterval` があり、表示中で、一度は読み終えていて（`success` か `error`）、ほかの取得（1 ページ目・続き・
    /// 値を流している途中の購読）が無いときだけ待つ。
    public var refreshDelay: Double? {
        guard let refreshInterval = currentRefreshInterval, active, inFlight == nil, moreInFlight == nil, status == .success || status == .error else { return nil }
        return Self.backoffDelay(interval: refreshInterval, failures: failures)
    }

    /// 続きのページを取得している。
    public var loadingMore: Bool { moreInFlight != nil }

    /// 番号 `id` が続きのページの取得か（1 回きりの `fetch` で読み、`page` を渡す）。
    public func isLoadingMore(id: Int) -> Bool { id == moreInFlight }

    /// 続きのページがある（`loadMore` で読む）。1 ページ目を読むまでは `false`。
    public var hasMore: Bool {
        guard let paging, pages > 0 else { return false }
        guard case let .array(items)? = value.value(at: paging.items), items.count < Self.maxPagedItems else { return false }
        if let path = paging.hasMore { return value.value(at: path) == .bool(true) }
        return !lastPageEmpty
    }

    /// 番号 `id` の取得の `request` に渡す `page`（`{"index", "cursor"}`）。
    ///
    /// 続きのページの取得なら、`index` は読んだページの数（0 から数えた次のページの番号）、`cursor` は今の値の
    /// `paging.cursor` のパスの値。1 ページ目の取得なら `{"index": 0, "cursor": null}`。
    public func page(for id: Int) -> JsonValue {
        guard id == moreInFlight else { return ["index": 0, "cursor": nil] }
        let cursor = paging?.cursor.flatMap { value.value(at: $0) } ?? .null
        return ["index": .number(Double(pages)), "cursor": cursor]
    }

    /// `data.<名前>` に出す値（`{"status", "value", "error"}`。`paging` があれば `loadingMore`・`hasMore`・`moreError` も）。
    public var published: JsonValue {
        let e: JsonValue = error.map { ["message": .string($0.message), "data": $0.data] } ?? .null
        guard paging != nil else {
            return ["status": .string(status.rawValue), "value": value, "error": e]
        }
        let m: JsonValue = moreError.map { ["message": .string($0.message), "data": $0.data] } ?? .null
        return [
            "status": .string(status.rawValue), "value": value, "error": e,
            "loadingMore": .bool(loadingMore), "hasMore": .bool(hasMore), "moreError": m,
        ]
    }

    /// 表示された。`onAppear` で、まだ読んでいない・読み込みが途中で止まった・購読が途中で止まったなら読む。
    public mutating func start() -> [Effect] {
        start(changedWhileStopped: false)
    }

    /// 表示された。`changedWhileStopped` は、消えている間（`stop` から今まで）に `reloadOn` のどれかが変わったか。
    /// 変わっていて、自分では読み始めず、一度でも読み始めていたなら、1 回取得し直す（仕様 11 節。出直した後も前の
    /// `request` の結果を出し続けない）。
    public mutating func start(changedWhileStopped: Bool) -> [Effect] {
        active = true
        if load == .onAppear, status == .idle || interrupted { return fetch() }
        guard changedWhileStopped, status != .idle else { return [] }
        return fetch()
    }

    /// 消えた。取得中なら取り消す。値をまだ受け取っていなければ `idle` に戻し、
    /// 値を流している途中の購読なら、受け取った値を残して次の `start` で購読し直す。
    public mutating func stop() -> [Effect] {
        active = false
        var effects = cancelMore()
        guard let id = inFlight else { return effects }
        inFlight = nil
        if status == .loading {
            status = .idle
        } else {
            interrupted = true
        }
        effects.append(.cancel(id: id))
        return effects
    }

    /// `loadMore` アクション・一覧の `onEndReached`。表示中で、1 ページ目を読み終えていて（`success`）、ほかの取得が
    /// 無く、続きがあるときだけ、続きのページを取得する。それ以外は何もしない（同時に 2 回来ても 1 回だけ読む）。
    public mutating func loadMore() -> [Effect] {
        guard paging != nil, active, status == .success, inFlight == nil, moreInFlight == nil, hasMore else { return [] }
        lastID += 1
        moreInFlight = lastID
        moreError = nil
        return [.fetch(id: lastID)]
    }

    /// 続きのページの取得を取り消す（1 ページ目から読み直すとき・消えたとき）。
    private mutating func cancelMore() -> [Effect] {
        guard let id = moreInFlight else { return [] }
        moreInFlight = nil
        return [.cancel(id: id)]
    }

    /// 続きのページが届いた。項目の配列を今の値の後ろ（`paging.direction` が `prepend` なら前）につなぎ、
    /// ほかの所（カーソル・`hasMore`）は新しいページのものにする。
    /// どちらかの項目が配列でなければ、`invalid page` の失敗にして値を残す。
    private mutating func appendPage(_ page: JsonValue) {
        moreInFlight = nil
        guard let paging,
              case let .array(old)? = value.value(at: paging.items),
              case let .array(new)? = page.value(at: paging.items),
              let merged = try? page.setting(.array(paging.direction == .prepend ? new + old : old + new), at: paging.items)
        else {
            moreError = JsonUIError(Self.invalidPageMessage)
            pageInvalid = true
            return
        }
        value = merged
        pages += 1
        lastPageEmpty = new.isEmpty
    }

    /// `reload` アクション。取得中なら取り消して、取得し直す。
    public mutating func reload() -> [Effect] {
        fetch()
    }

    /// `refreshInterval` の時が来た。取得し直すのを待っている（`refreshDelay` が `nil` でない）ときだけ取得し直す。
    public mutating func refresh() -> [Effect] {
        guard refreshDelay != nil else { return [] }
        return fetch()
    }

    /// `reloadOn` のどれかが変わった。表示中で、一度でも読み始めていれば取得し直す。
    public mutating func changed() -> [Effect] {
        guard active, status != .idle else { return [] }
        return fetch()
    }

    /// 番号 `id` の 1 回きりの取得が成功した。今の取得でなければ（取り消した古いもの）無視する。
    public mutating func succeeded(id: Int, value: JsonValue) -> [Effect] {
        if id == moreInFlight {
            appendPage(value)
            return []
        }
        guard inFlight == id else { return [] }
        inFlight = nil
        status = .success
        firstPage(value)
        settledCount += 1
        return []
    }

    /// 1 ページ目（ページ送りでなければ、ただの値）を受け取った。
    private mutating func firstPage(_ value: JsonValue) {
        self.value = value
        error = nil
        failures = 0
        guard let paging else { return }
        pages = 1
        if case let .array(items)? = value.value(at: paging.items) {
            lastPageEmpty = items.isEmpty
        } else {
            lastPageEmpty = true
        }
    }

    /// 番号 `id` の購読型の取得が値を 1 つ流した（何度も来る）。今の取得でなければ（取り消した古いもの）無視する。
    /// 取得はまだ続いているものとして扱う。ただし表示されていない（`stop` の後の `reload`）なら、値を受け取って
    /// 購読を取り消し、次の `start` で購読し直す（画面に出ていない間は購読しない）。
    public mutating func received(id: Int, value: JsonValue) -> [Effect] {
        appendProblem = nil
        guard inFlight == id else { return [] }
        status = .success
        if mode == .append {
            let base = appendingID == id ? self.value : initial
            appendingID = id
            let result = JsonUIStreamAppend.append(base, value, limit: limit)
            appendProblem = result.problem
            firstPage(result.value)
        } else {
            firstPage(value)
        }
        guard !active else { return [] }
        inFlight = nil
        interrupted = true
        return [.cancel(id: id)]
    }

    /// 番号 `id` の取得が値を流し終えた。今の取得でなければ無視する。
    /// 値を 1 つも流さずに終わったら、`no value` の失敗にする（値は前のものを残す）。
    public mutating func finished(id: Int) -> [Effect] {
        guard inFlight == id else { return [] }
        inFlight = nil
        settledCount += 1
        if status == .loading {
            status = .error
            error = JsonUIError("no value")
            failures += 1
        }
        return []
    }

    /// 番号 `id` の取得が失敗した。今の取得でなければ無視する。値は前のものを残す。
    public mutating func failed(id: Int, error: JsonUIError) -> [Effect] {
        if id == moreInFlight {
            moreInFlight = nil
            moreError = error
            return []
        }
        guard inFlight == id else { return [] }
        inFlight = nil
        status = .error
        self.error = error
        failures += 1
        settledCount += 1
        return []
    }

    private mutating func fetch() -> [Effect] {
        // 1 ページ目から読み直すので、続きのページの取得はやめる。
        var effects = cancelMore()
        moreError = nil
        if let old = inFlight { effects.append(.cancel(id: old)) }
        lastID += 1
        inFlight = lastID
        interrupted = false
        status = .loading
        effects.append(.fetch(id: lastID))
        return effects
    }
}

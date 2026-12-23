import Foundation
import XCTest
@testable import JsonUICore

/// 呼ばれるたびに待ち、テストが `resume` で結果を渡すまで返さない Fetcher。取り消されたら数える。
final class ControlledFetcher: JsonUIDataFetcher, @unchecked Sendable {
    /// 取り消しを無視して、`resume` まで待つ（取り消しを見ない Fetcher の実装の代わり）。
    let ignoresCancellation: Bool
    init(ignoresCancellation: Bool = false) { self.ignoresCancellation = ignoresCancellation }

    private let lock = NSLock()
    private var waiting: [Int: CheckedContinuation<Result<JsonValue, any Error>, Never>] = [:]
    private var cancelledIDs: Set<Int> = []
    private var calls = 0
    private var cancels = 0

    var callCount: Int { lock.withLock { calls } }
    var cancelCount: Int { lock.withLock { cancels } }
    var pendingCount: Int { lock.withLock { waiting.count } }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let id = lock.withLock { calls += 1; return calls }
        let result = await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                let cancelled = lock.withLock {
                    if cancelledIDs.contains(id) { return true }
                    waiting[id] = continuation
                    return false
                }
                if cancelled { continuation.resume(returning: .failure(CancellationError())) }
            }
        } onCancel: {
            let continuation = lock.withLock { () -> CheckedContinuation<Result<JsonValue, any Error>, Never>? in
                cancels += 1
                if ignoresCancellation { return nil }
                cancelledIDs.insert(id)
                return waiting.removeValue(forKey: id)
            }
            continuation?.resume(returning: .failure(CancellationError()))
        }
        return try result.get()
    }

    /// いちばん古い待ちに結果を渡す。
    func resume(_ result: Result<JsonValue, any Error>) {
        let continuation = lock.withLock { () -> CheckedContinuation<Result<JsonValue, any Error>, Never>? in
            guard let id = waiting.keys.min() else { return nil }
            return waiting.removeValue(forKey: id)
        }
        continuation?.resume(returning: result)
    }
}

/// 読むたびに待ち、テストが `resume` で結果を渡すまで返さないキャッシュ。
final class ControlledScreenCache: JsonUIScreenCache, @unchecked Sendable {
    private let lock = NSLock()
    private var waiting: [CheckedContinuation<JsonUIScreenCacheEntry?, Never>] = []
    private var reads = 0
    private var written: [JsonValue] = []

    var readCount: Int { lock.withLock { reads } }
    var pendingCount: Int { lock.withLock { waiting.count } }
    var writes: [JsonValue] { lock.withLock { written } }

    func read(_ request: JsonValue) async throws -> JsonUIScreenCacheEntry? {
        lock.withLock { reads += 1 }
        return await withCheckedContinuation { continuation in
            lock.withLock { waiting.append(continuation) }
        }
    }

    func write(_ request: JsonValue, document: JsonValue) async throws {
        lock.withLock { written.append(document) }
    }

    func resume(_ entry: JsonUIScreenCacheEntry?) {
        let continuation = lock.withLock { waiting.isEmpty ? nil : waiting.removeFirst() }
        continuation?.resume(returning: entry)
    }
}

/// 読むと無し。書くたびに待ち、テストが `release` するまで書き終えないキャッシュ（遅いディスクの代わり）。
/// actor でないので、ライブラリが待たずに呼べば 2 つの書き込みが同時に走る。
final class GatedWriteCache: JsonUIScreenCache, @unchecked Sendable {
    private let lock = NSLock()
    private var gates: [CheckedContinuation<Void, Never>] = []
    private var startedDocs: [JsonValue] = []
    private var finishedDocs: [JsonValue] = []
    private var writing = 0
    private var maxWritingCount = 0
    /// `releaseAll` の後は待たずに書く（赤のときに、後から始まった書き込みを取り残さないように）。
    private var open = false

    var started: [JsonValue] { lock.withLock { startedDocs } }
    var finished: [JsonValue] { lock.withLock { finishedDocs } }
    var maxWriting: Int { lock.withLock { maxWritingCount } }
    var pendingCount: Int { lock.withLock { gates.count } }

    func read(_ request: JsonValue) async throws -> JsonUIScreenCacheEntry? { nil }

    func write(_ request: JsonValue, document: JsonValue) async throws {
        let waits = lock.withLock { () -> Bool in
            startedDocs.append(document)
            if open {
                finishedDocs.append(document)
                return false
            }
            writing += 1
            maxWritingCount = max(maxWritingCount, writing)
            return true
        }
        guard waits else { return }
        await withCheckedContinuation { continuation in
            lock.withLock { gates.append(continuation) }
        }
        lock.withLock {
            writing -= 1
            finishedDocs.append(document)
        }
    }

    /// いちばん古い書き込みを終わらせる。
    func release() {
        let gate = lock.withLock { gates.isEmpty ? nil : gates.removeFirst() }
        gate?.resume()
    }

    /// 待っている書き込みを全部終わらせ、以後は待たずに書く。
    func releaseAll() {
        let all = lock.withLock { () -> [CheckedContinuation<Void, Never>] in
            open = true
            defer { gates.removeAll() }
            return gates
        }
        for gate in all { gate.resume() }
    }
}

/// いつも同じ値を返す Fetcher。
struct ConstantFetcher: JsonUIDataFetcher {
    let value: JsonValue
    func fetch(_ request: JsonValue) async throws -> JsonValue { value }
}

/// 読み書きで投げるキャッシュ。
struct ThrowingScreenCache: JsonUIScreenCache {
    struct Failure: Error {}
    func read(_ request: JsonValue) async throws -> JsonUIScreenCacheEntry? { throw Failure() }
    func write(_ request: JsonValue, document: JsonValue) async throws { throw Failure() }
}

/// 報告を集める。
final class IssueLog: @unchecked Sendable {
    private let lock = NSLock()
    private var issues: [JsonUIIssue] = []
    var keys: [String] { lock.withLock { issues.map(\.key) } }
    var reporter: JsonUIIssueReporter { { [weak self] issue in self?.lock.withLock { self?.issues.append(issue) } } }
}

final class ScreenLoaderTests: XCTestCase {
    static let request: JsonValue = ["screen": "ホーム"]
    /// 日本語・結合文字（か + U+3099）・異体字セレクタ付きの絵文字を含むドキュメント。
    static let network: JsonValue = ["body": ["type": "text", "props": ["text": "取得 か\u{3099} ❤️"]]]
    static let cached: JsonValue = ["body": ["type": "text", "props": ["text": "キャッシュ"]]]
    static let bundled: JsonValue = ["body": ["type": "text", "props": ["text": "同梱"]]]
    static let clock = Date(timeIntervalSince1970: 1_000_000)

    @MainActor
    private func text(_ loader: JsonUIScreenLoader) -> String? {
        loader.snapshot.document?.body.props["text"]?.stringValue
    }

    @MainActor
    func testFetchesWithoutCacheAndWritesIt() async {
        let fetcher = ControlledFetcher()
        let cache = JsonUIMemoryScreenCache(now: { Self.clock })
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, now: { Self.clock })
        loader.start()
        XCTAssertEqual(loader.snapshot.phase, .loading)
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        XCTAssertTrue(loader.snapshot.refreshing)
        fetcher.resume(.success(Self.network))
        await waitUntil("ready") { loader.snapshot.phase == .ready }
        do {
            XCTAssertEqual(loader.snapshot.source, .network)
            XCTAssertEqual(text(loader), "取得 か\u{3099} ❤️")
            XCTAssertFalse(loader.snapshot.refreshing)
            XCTAssertNil(loader.snapshot.error)
            XCTAssertEqual(loader.snapshot.documentRevision, 1)
        }
        await waitUntilAsync("cache written") { await cache.read(Self.request)?.document == Self.network }
    }

    @MainActor
    func testFreshCacheIsShownWithoutFetching() async {
        let fetcher = ControlledFetcher()
        let cache = JsonUIMemoryScreenCache(now: { Self.clock.addingTimeInterval(-59) })
        await cache.write(Self.request, document: Self.cached)
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, maxAge: 60, now: { Self.clock })
        loader.start()
        await waitUntil("ready") { loader.snapshot.phase == .ready }
        do {
            XCTAssertEqual(loader.snapshot.source, .cache)
            XCTAssertEqual(text(loader), "キャッシュ")
            XCTAssertFalse(loader.snapshot.refreshing)
            XCTAssertEqual(loader.fetchingCount, 0)
        }
        XCTAssertEqual(fetcher.callCount, 0)
    }

    @MainActor
    func testStaleCacheIsShownThenRefreshed() async {
        let fetcher = ControlledFetcher()
        // ちょうど maxAge 経ったものは古い。
        let cache = JsonUIMemoryScreenCache(now: { Self.clock.addingTimeInterval(-60) })
        await cache.write(Self.request, document: Self.cached)
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, maxAge: 60, now: { Self.clock })
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        do {
            XCTAssertEqual(loader.snapshot.phase, .ready)
            XCTAssertEqual(loader.snapshot.source, .cache)
            XCTAssertTrue(loader.snapshot.refreshing)
        }
        fetcher.resume(.success(Self.network))
        await waitUntil("network") { loader.snapshot.source == .network }
        do { XCTAssertEqual(text(loader), "取得 か\u{3099} ❤️") }
    }

    @MainActor
    func testCacheOneSecondPastMaxAgeIsStale() async {
        let fetcher = ControlledFetcher()
        let cache = JsonUIMemoryScreenCache(now: { Self.clock.addingTimeInterval(-61) })
        await cache.write(Self.request, document: Self.cached)
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, maxAge: 60, now: { Self.clock })
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        XCTAssertEqual(loader.snapshot.source, .cache)
        XCTAssertEqual(loader.snapshot.documentRevision, 1)
        fetcher.resume(.success(Self.network))
        await waitUntil("network") { loader.snapshot.source == .network }
        XCTAssertEqual(loader.snapshot.documentRevision, 2)
    }

    @MainActor
    func testBrokenCacheIsReportedAndFetched() async {
        let fetcher = ControlledFetcher()
        let log = IssueLog()
        let cache = JsonUIMemoryScreenCache(now: { Self.clock })
        await cache.write(Self.request, document: ["not", "an", "object"])
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, maxAge: 60, report: log.reporter, now: { Self.clock })
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        do { XCTAssertEqual(loader.snapshot.phase, .loading) }
        XCTAssertEqual(log.keys, ["screenLoadFailed@screen.cache"])
    }

    @MainActor
    func testCacheErrorsAreReported() async {
        let fetcher = ControlledFetcher()
        let log = IssueLog()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: ThrowingScreenCache(), report: log.reporter)
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        fetcher.resume(.success(Self.network))
        await waitUntil("ready") { loader.snapshot.phase == .ready }
        await waitUntil("write reported") { log.keys.count == 2 }
        XCTAssertEqual(log.keys, ["screenLoadFailed@screen.cache", "screenLoadFailed@screen.cache"])
    }

    @MainActor
    func testFailureShowsFallback() async {
        let fetcher = ControlledFetcher()
        let log = IssueLog()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, fallback: Self.bundled, report: log.reporter)
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        fetcher.resume(.failure(URLError(.notConnectedToInternet)))
        await waitUntil("ready") { loader.snapshot.phase == .ready }
        do {
            XCTAssertEqual(loader.snapshot.source, .fallback)
            XCTAssertEqual(text(loader), "同梱")
            XCTAssertEqual(loader.snapshot.error, JsonUIError("request failed"))
        }
        XCTAssertEqual(log.keys, ["screenLoadFailed@screen"])
    }

    @MainActor
    func testJsonUIErrorIsKeptAndNotReported() async {
        let fetcher = ControlledFetcher()
        let log = IssueLog()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, report: log.reporter)
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        fetcher.resume(.failure(JsonUIError("メンテナンス中", data: ["code": 503])))
        await waitUntil("failed") { loader.snapshot.phase == .failed }
        do {
            XCTAssertNil(loader.snapshot.document)
            XCTAssertEqual(loader.snapshot.error, JsonUIError("メンテナンス中", data: ["code": 503]))
        }
        XCTAssertEqual(log.keys, [])
    }

    @MainActor
    func testInvalidFetchedDocumentFailsWithoutCaching() async {
        let fetcher = ControlledFetcher()
        let log = IssueLog()
        let cache = ControlledScreenCache()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, report: log.reporter)
        loader.start()
        await waitUntil("cache read") { cache.pendingCount == 1 }
        cache.resume(nil)
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        fetcher.resume(.success("<html>"))
        await waitUntil("failed") { loader.snapshot.phase == .failed }
        do { XCTAssertEqual(loader.snapshot.error, JsonUIError("invalid document")) }
        XCTAssertEqual(log.keys, ["screenLoadFailed@screen"])
        XCTAssertEqual(cache.writes, [])
    }

    @MainActor
    func testInvalidFallbackIsReportedAndIgnored() async {
        let fetcher = ControlledFetcher()
        let log = IssueLog()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, fallback: ["body": 1], report: log.reporter)
        XCTAssertEqual(log.keys, ["screenLoadFailed@screen.fallback"])
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        fetcher.resume(.failure(JsonUIError("offline")))
        await waitUntil("failed") { loader.snapshot.phase == .failed }
    }

    @MainActor
    func testStopCancelsFetchAndStartFetchesAgain() async {
        let fetcher = ControlledFetcher()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher)
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        loader.stop()
        await waitUntil("cancelled") { fetcher.cancelCount == 1 }
        do {
            XCTAssertEqual(loader.fetchingCount, 0)
            XCTAssertFalse(loader.snapshot.refreshing)
        }
        loader.start()
        await waitUntil("fetch again") { fetcher.pendingCount == 1 && fetcher.callCount == 2 }
        fetcher.resume(.success(Self.network))
        await waitUntil("ready") { loader.snapshot.phase == .ready }
    }

    @MainActor
    func testStopWhileReadingCacheReadsAgain() async {
        let fetcher = ControlledFetcher()
        let cache = ControlledScreenCache()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, maxAge: 60, now: { Self.clock })
        loader.start()
        await waitUntil("cache read") { cache.pendingCount == 1 }
        loader.stop()
        do { XCTAssertEqual(loader.snapshot.phase, .idle) }
        loader.start()
        await waitUntil("cache read again") { cache.readCount == 2 }
        // 古い読み込みの結果は無視し、新しい読み込みの結果を使う。
        cache.resume(JsonUIScreenCacheEntry(document: Self.bundled, storedAt: Self.clock))
        cache.resume(JsonUIScreenCacheEntry(document: Self.cached, storedAt: Self.clock))
        await waitUntil("ready") { loader.snapshot.phase == .ready }
        do { XCTAssertEqual(text(loader), "キャッシュ") }
        XCTAssertEqual(fetcher.callCount, 0)
    }

    @MainActor
    func testRefreshCancelsRunningFetch() async {
        let fetcher = ControlledFetcher()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher)
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        loader.refresh()
        await waitUntil("old cancelled, new started") { fetcher.cancelCount == 1 && fetcher.callCount == 2 && fetcher.pendingCount == 1 }
        do { XCTAssertEqual(loader.fetchingCount, 1) }
        fetcher.resume(.success(Self.network))
        await waitUntil("ready") { loader.snapshot.phase == .ready }
        do { XCTAssertEqual(loader.fetchingCount, 0) }
    }

    /// キャッシュへの書き込みは、前の書き込みが終わってから呼んだ順に呼ぶ（同時に 2 つ書かない）。
    /// 遅れて終わった古い取得の結果が、新しい結果を上書きしない（Lean の模型 formal/screen の「最後に書くのは一番新しい取得」）。
    @MainActor
    func testCacheWritesRunOneAtATimeInOrder() async {
        let fetcher = ControlledFetcher()
        let cache = GatedWriteCache()
        let second: JsonValue = ["body": ["type": "text", "props": ["text": "2 回目"]]]
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, now: { Self.clock })
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        fetcher.resume(.success(Self.network))
        await waitUntil("first write started") { cache.started.count == 1 }
        loader.refresh()
        await waitUntil("second fetch started") { fetcher.pendingCount == 1 && fetcher.callCount == 2 }
        fetcher.resume(.success(second))
        await waitUntil("second shown") { self.text(loader) == "2 回目" }
        for _ in 0..<20 { await Task.yield() }
        try? await Task.sleep(nanoseconds: 50_000_000)
        // 1 つ目が書き終わるまで、2 つ目は呼ばない。
        do { XCTAssertEqual(cache.started, [Self.network]) }
        cache.release()
        await waitUntil("second write started") { cache.started.count == 2 && cache.pendingCount == 1 }
        cache.release()
        await waitUntil("both finished") { cache.finished.count == 2 }
        do {
            XCTAssertEqual(cache.finished, [Self.network, second])
            XCTAssertEqual(cache.maxWriting, 1)
        }
        // 赤のときに残った書き込みを終わらせる。
        cache.releaseAll()
    }

    /// 取り消しを見ない Fetcher が、取り消した後に成功を返しても出さず、キャッシュに書かない。
    @MainActor
    func testResultOfCancelledFetchIsIgnored() async {
        let fetcher = ControlledFetcher(ignoresCancellation: true)
        let cache = ControlledScreenCache()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache)
        loader.start()
        await waitUntil("cache read") { cache.pendingCount == 1 }
        cache.resume(nil)
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        loader.refresh()
        await waitUntil("second fetch") { fetcher.pendingCount == 2 && fetcher.cancelCount == 1 }
        fetcher.resume(.success(Self.network)) // 取り消した古い方
        fetcher.resume(.failure(JsonUIError("offline"))) // 新しい方
        await waitUntil("failed") { loader.snapshot.phase == .failed }
        XCTAssertNil(loader.snapshot.source)
        XCTAssertEqual(loader.snapshot.documentRevision, 0)
        // 書き込みの Task が走る隙を与えてから確かめる。
        try? await Task.sleep(nanoseconds: 20_000_000)
        XCTAssertEqual(cache.writes, [])

        loader.refresh()
        await waitUntil("third fetch") { fetcher.pendingCount == 1 }
        loader.stop()
        fetcher.resume(.success(Self.network)) // stop() で取り消した方
        try? await Task.sleep(nanoseconds: 20_000_000)
        // 取得し直しの途中で止めたので loading のまま（次の start() で取得する）。
        XCTAssertEqual(loader.snapshot.phase, .loading)
        XCTAssertNil(loader.snapshot.document)
        XCTAssertEqual(cache.writes, [])
    }

    /// stop() を呼ばずに捨てても、取得を取り消し、購読の列を終える。
    @MainActor
    func testDiscardingLoaderCancelsFetchAndFinishesStream() async {
        let fetcher = ControlledFetcher()
        var loader: JsonUIScreenLoader? = JsonUIScreenLoader(request: Self.request, fetcher: fetcher)
        let box = IteratorBox(loader!.snapshots().makeAsyncIterator())
        loader?.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        loader = nil
        await waitUntil("cancelled") { fetcher.cancelCount == 1 }
        var finished = false
        for _ in 0..<10 {
            if await box.next(timeout: 2) == nil { finished = true; break }
        }
        XCTAssertTrue(finished, "stream did not finish")
    }

    /// `currentFetcher` は取得のたびに引く。無いときは `no fetcher` の失敗と報告、後から渡せば次の取得から読める。
    @MainActor
    func testCurrentFetcherIsLookedUpForEachFetch() async {
        let log = IssueLog()
        var current: (any JsonUIDataFetcher)?
        let loader = JsonUIScreenLoader(request: Self.request, currentFetcher: { current }, fallback: Self.bundled, report: log.reporter)
        loader.start()
        await waitUntil("fallback") { loader.snapshot.phase == .ready }
        XCTAssertEqual(loader.snapshot.source, .fallback)
        XCTAssertEqual(loader.snapshot.error, JsonUIError("no fetcher"))
        XCTAssertEqual(log.keys, ["screenLoadFailed@screen"])
        current = ConstantFetcher(value: Self.network)
        loader.refresh()
        await waitUntil("network") { loader.snapshot.source == .network }
        XCTAssertNil(loader.snapshot.error)
    }

    /// 何を描くか: ドキュメントがあれば content、無く failed なら error、それ以外は loading（仕様 5 節）。
    func testAsyncPhaseOfSnapshot() throws {
        let document = try JsonUIDocument.parse(Self.network)
        func phase(_ phase: JsonUIScreenLoadState.Phase, _ document: JsonUIDocument?) -> JsonUIAsyncPhase {
            JsonUIScreenLoader.Snapshot(
                phase: phase, source: nil, document: document, error: nil, refreshing: false, documentRevision: 0
            ).asyncPhase
        }
        XCTAssertEqual(phase(.idle, nil), .loading)
        XCTAssertEqual(phase(.loading, nil), .loading)
        XCTAssertEqual(phase(.failed, nil), .error)
        XCTAssertEqual(phase(.ready, document), .content)
        // ドキュメントがあれば段階によらず中身を出す。
        XCTAssertEqual(phase(.loading, document), .content)
        XCTAssertEqual(phase(.failed, document), .content)
    }

    @MainActor
    func testSnapshotsStreamCurrentThenChanges() async {
        let fetcher = ControlledFetcher()
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher)
        let box = IteratorBox(loader.snapshots().makeAsyncIterator())
        let first = await box.next(timeout: 2)
        XCTAssertEqual(first?.phase, .idle)
        loader.start()
        let second = await box.next(timeout: 2)
        XCTAssertEqual(second?.phase, .loading)
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        fetcher.resume(.success(Self.network))
        var last: JsonUIScreenLoader.Snapshot?
        while last?.phase != .ready {
            guard let next = await box.next(timeout: 2) else { return XCTFail("timed out waiting for ready") }
            last = next
        }
        XCTAssertEqual(last?.source, .network)
    }

    /// 取得し直したドキュメントが、出しているキャッシュと正準等価な文字だけ違っても、取得したものに差し替える
    /// （互換漢字の U+FA19 →「神」U+795E、「か」+ U+3099 →「が」U+304C、KELVIN SIGN U+212A → `K`）。
    /// Swift の `String ==` は正準等価で比べるので、コードポイントの並びで確かめる。
    @MainActor
    func testRefetchedDocumentThatDiffersOnlyByCanonicallyEquivalentTextReplacesTheCachedOne() async {
        let stale: JsonValue = ["body": ["type": "text", "props": ["text": "\u{FA19}田 か\u{3099} 5\u{212A}"]]]
        let fresh: JsonValue = ["body": ["type": "text", "props": ["text": "\u{795E}田 \u{304C} 5K"]]]
        let fetcher = ControlledFetcher()
        let cache = JsonUIMemoryScreenCache(now: { Self.clock.addingTimeInterval(-60) })
        await cache.write(Self.request, document: stale)
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, maxAge: 60, now: { Self.clock })
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        XCTAssertEqual(loader.snapshot.source, .cache)
        XCTAssertEqual(text(loader).map { $0.unicodeScalars.map(\.value) }, [0xFA19, 0x7530, 0x20, 0x304B, 0x3099, 0x20, 0x35, 0x212A])
        XCTAssertEqual(loader.snapshot.documentRevision, 1)
        fetcher.resume(.success(fresh))
        await waitUntil("network") { loader.snapshot.source == .network }
        XCTAssertEqual(text(loader).map { $0.unicodeScalars.map(\.value) }, [0x795E, 0x7530, 0x20, 0x304C, 0x20, 0x35, 0x4B])
        XCTAssertEqual(loader.snapshot.documentRevision, 2)
    }

    /// 取得し直したドキュメントが、出しているものと `-0` と `0` だけ違うなら、同じドキュメントとして差し替えない
    /// （値の比べ方は `strictlyEquals`。数は値で比べる。Kotlin の data class の `==` は `-0.0` と `0.0` を別とみなす）。
    @MainActor
    func testRefetchedDocumentThatDiffersOnlyByNegativeZeroIsNotReplaced() async throws {
        let stale = try JsonValue.parse(#"{"body":{"type":"text","props":{"text":"キャッシュ","opacity":0}}}"#)
        let fresh = try JsonValue.parse(#"{"body":{"type":"text","props":{"text":"キャッシュ","opacity":-0}}}"#)
        XCTAssertTrue(stale.strictlyEquals(fresh))
        let fetcher = ControlledFetcher()
        let cache = JsonUIMemoryScreenCache(now: { Self.clock.addingTimeInterval(-60) })
        await cache.write(Self.request, document: stale)
        let loader = JsonUIScreenLoader(request: Self.request, fetcher: fetcher, cache: cache, maxAge: 60, now: { Self.clock })
        loader.start()
        await waitUntil("fetch started") { fetcher.pendingCount == 1 }
        XCTAssertEqual(loader.snapshot.documentRevision, 1)
        fetcher.resume(.success(fresh))
        await waitUntil("network") { loader.snapshot.source == .network }
        XCTAssertEqual(loader.snapshot.documentRevision, 1)
    }

    /// メモリのキャッシュは、正準等価な文字だけ違うリクエスト（互換漢字の U+FA19 と、ふつうの「神」U+795E）を別の鍵として持つ。
    @MainActor
    func testMemoryCacheKeepsCanonicallyEquivalentRequestsApart() async {
        let compatibility: JsonValue = ["url": "/users/\u{FA19}田"]
        let unified: JsonValue = ["url": "/users/\u{795E}田"]
        let cache = JsonUIMemoryScreenCache(now: { Self.clock })
        await cache.write(compatibility, document: Self.cached)
        let hit = await cache.read(unified)
        XCTAssertNil(hit)
        // 新しいキャッシュ（maxAge の内）があれば取得しないので、別のリクエストのキャッシュを引くと、別の画面を出したままになる。
        let fetcher = ControlledFetcher()
        let loader = JsonUIScreenLoader(request: unified, fetcher: fetcher, cache: cache, maxAge: 60, now: { Self.clock })
        loader.start()
        await waitUntil("cache read") { fetcher.pendingCount == 1 || loader.snapshot.phase == .ready }
        XCTAssertNil(text(loader))
        XCTAssertEqual(fetcher.callCount, 1)
        loader.stop()
    }

    // MARK: - 待ち

    /// 条件が成り立つまで待つ（時間切れなら失敗）。
    @MainActor
    private func waitUntil(_ label: String, _ condition: @MainActor () -> Bool) async {
        let deadline = Date().addingTimeInterval(5)
        while !condition() {
            if Date() > deadline {
                XCTFail("timed out waiting for \(label)")
                return
            }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
    }

    @MainActor
    private func waitUntilAsync(_ label: String, _ condition: @MainActor () async -> Bool) async {
        let deadline = Date().addingTimeInterval(5)
        while await !condition() {
            if Date() > deadline {
                XCTFail("timed out waiting for \(label)")
                return
            }
            try? await Task.sleep(nanoseconds: 1_000_000)
        }
    }
}

/// 時間切れと競わせるために、イテレータを参照で持つ。
private final class IteratorBox: @unchecked Sendable {
    private var iterator: AsyncStream<JsonUIScreenLoader.Snapshot>.Iterator
    init(_ iterator: AsyncStream<JsonUIScreenLoader.Snapshot>.Iterator) { self.iterator = iterator }

    /// 次の値を待つ（時間切れなら `nil`）。
    func next(timeout seconds: Double) async -> JsonUIScreenLoader.Snapshot? {
        await withTaskGroup(of: JsonUIScreenLoader.Snapshot?.self) { group in
            group.addTask { await self.iterator.next() }
            group.addTask {
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }
}

/// 画面のデータソースを読み込み、結果を Store の `data.<名前>` に書きます。
///
/// 状態の移り変わりは `SduiDataSourceState` が決め、この型はその指示どおりに取得を始める・取り消すだけです。
/// - `start()`（画面が表示された）で `onAppear` のデータソースを読み、`reloadOn` のパスの購読を始める。
/// - `stop()`（画面が消えた）で、取得と購読をすべて止める。
/// - `reload(_:)` を `SduiActionRunner` の `reload` に渡すと、`reload` アクションが取得の完了を待つ。
/// - `loadMore(_:)` を `loadMore` に渡すと、続きのページ（`paging`）を読んで前の値の後ろにつなぐ。
/// - `refreshInterval` を書いたデータソースは、表示中、前の取得が終わってからその秒数ごとに取得し直す（11.3 節）。
///
/// 決まりは `docs/spec/schema-v1.md` の 11 節にあります。画面を閉じるときは必ず `stop()` を呼んでください
/// （`reloadOn` の購読の `Task` は Store が残っている間、購読型の取得はアプリの列が次の値を流すまで、待ち続けるため）。
@MainActor
public final class SduiDataSources {
    private let store: SduiStore
    private let sources: [String: SduiDataSource]
    /// 名前の並び（UTF-16 の順）。両実装で同じ順に処理する。
    private let names: [String]
    /// `request` を一度だけ構文解析したもの。
    private let requests: [String: SduiBinding]
    /// 式の `refreshInterval` を一度だけ構文解析したもの（式で書いたデータソースだけ）。
    private let refreshIntervals: [String: SduiBinding]
    /// 取得のたびに引く fetcher（`nil` なら `no fetcher` の失敗）。
    private let fetcher: @MainActor () -> (any SduiDataFetcher)?
    /// ノードの `data` なら、そのノード（`SduiDataScope` の owner）。画面の `data` なら `nil`。
    private let owner: String?
    /// `request` を評価する範囲（ノードの `data` なら、そのノードの外側の範囲）。
    private let dataScope: SduiDataScope
    /// `request` を評価するときの一時スコープ（`list` の `template` の中なら `item`・`index`）。
    private let locals: [String: JsonValue]
    /// 報告の場所の前置き（画面なら `data`、ノードなら `<ノード>.data`）。
    private let location: String
    private let functions: SduiFunctions
    private let strings: SduiStrings
    private let report: SduiIssueReporter?

    private var states: [String: SduiDataSourceState] = [:]
    private var fetches: [String: (id: Int, task: Task<Void, Never>)] = [:]
    /// 続きのページの取得（11.2 節）。1 ページ目の取得とは別に持つ。
    private var moreFetches: [String: (id: Int, task: Task<Void, Never>)] = [:]
    private var watches: [Task<Void, Never>] = []
    /// 消えた時点の `reloadOn` の各パスの値（`SduiNowClock.watched` を通したもの）。次の `start` で比べて捨てる。
    private var stoppedWatched: [String: [JsonValue]] = [:]
    private var started = false
    /// 1 ページ目の値が、前に出していた値と違う `request` の結果に替わった（並べ替え・絞り込みを変えて取り直したなど）ときに、
    /// そのデータソースの名前で呼ぶ。値を Store に書いた後に呼ぶ。同じ `request` の取り直し（`reload`・引っ張って更新・
    /// `refreshInterval`）、続きのページ、最初の値では呼ばない。レンダラは、その値を読む `list`・`grid` を先頭に戻す（仕様 14.1 節）。
    public var onReplaced: (@MainActor (String) -> Void)?
    /// 1 ページ目の最新の取得の番号（古い取得の結果で `onReplaced` を呼ばないため）。
    private var latestFetch: [String: Int] = [:]
    /// 最新の 1 ページ目の取得が `refreshInterval` で始めたものか（`request` が `env.now` などで毎回変わっても、先頭に戻さない）。
    private var refreshFetches: Set<String> = []
    /// `refreshInterval` の取得し直しを始めている間だけ真（その間に始まった取得を `refreshFetches` で覚える）。
    private var refreshing = false
    /// 今出している 1 ページ目の値を取ったときの `request`（評価した値）。
    private var shownRequests: [String: JsonValue] = [:]
    /// `reload` アクションの待ち。データソースの次の結果（成功・失敗・停止）か、待つ側の取り消しで返す。
    private var waiters: [String: [Int: CheckedContinuation<SduiActionResult, Never>]] = [:]
    /// `loadMore` アクションの待ち。続きのページの結果（成功・失敗・取り消し）か、待つ側の取り消しで返す。
    private var moreWaiters: [String: [Int: CheckedContinuation<SduiActionResult, Never>]] = [:]
    private var lastWaiterID = 0
    /// アプリが前面にいないなどで、`refreshInterval` の取得し直しを止めておくか（仕様 11.3 節）。レンダラが決める。
    /// 真の間は時が来ても取得せず、偽に戻すと、前の取得が終わった時から測った残りを待つ（もう時が来ていればすぐ取得し直す）。
    /// 実行中の取得・購読と `reload`・`reloadOn` は止めない。
    public var refreshPaused = false {
        didSet {
            guard refreshPaused != oldValue else { return }
            for name in names { if let state = states[name] { scheduleRefresh(name, state) } }
        }
    }
    /// `refreshInterval` の時を測る時計（テストで差し替える）。
    var refreshClock: any SduiRefreshClock = SduiSystemRefreshClock()
    /// 1 ページ目の取得が最後に終わった時刻（`refreshClock` の秒）。
    private var settledAt: [String: Double] = [:]
    /// 最後に見た `settledCount`（入れ子の apply でも、終わりを 1 回だけ数える）。
    private var seenSettled: [String: Int] = [:]
    /// 取得し直すまで待っている `Task`。
    private var refreshTimers: [String: Task<Void, Never>] = [:]

    /// 取得し直すのを待っているデータソースの数（テスト用）。
    var refreshWaitingCount: Int { refreshTimers.count }

    /// 待っている `reload` の数（テスト用）。
    var waitingCount: Int { (waiters.values.map(\.count) + moreWaiters.values.map(\.count)).reduce(0, +) }
    /// 購読している `reloadOn` のパスの数（テスト用）。
    var watchingCount: Int { watches.count }

    /// 作った時点で、各データソースの `data.<名前>` に取得前の値（`status: idle`・`initial`）を書きます。
    ///
    /// ノードに書いた `data` なら、`owner` にそのノード（`SduiDataScope.entering(owner:names:)` と同じ文字列）を、
    /// `dataScope` にそのノードの外側の範囲を、`locals` にそのノードの一時スコープ（`item`・`index`）を、`location` に
    /// `<ノード>.data` を渡します。値は `nodeData.<owner>.<名前>` に書かれ、`request` は外側の範囲と一時スコープで
    /// 評価します（同じノードの兄弟や自分の結果は見えない）。報告の場所は `<location>.<名前>` です。
    public convenience init(
        store: SduiStore,
        sources: [String: SduiDataSource],
        fetcher: (any SduiDataFetcher)?,
        functions: SduiFunctions = SduiFunctions(),
        report: SduiIssueReporter? = nil,
        owner: String? = nil,
        dataScope: SduiDataScope = SduiDataScope(),
        locals: [String: JsonValue] = [:],
        location: String = "data",
        strings: SduiStrings = SduiStrings()
    ) {
        self.init(
            store: store, sources: sources, currentFetcher: { fetcher }, functions: functions, report: report,
            owner: owner, dataScope: dataScope, locals: locals, location: location, strings: strings
        )
    }

    /// `currentFetcher` を取得のたびに呼んで、その時の fetcher を使います（レンダラが、アプリが今渡しているものを使うため）。
    /// `nil` を返したら、その取得は `no fetcher` の失敗と `dataSourceFailed` の報告になります（仕様 11 節）。
    /// ほかの引数は `init(store:sources:fetcher:…)` と同じです。
    public init(
        store: SduiStore,
        sources: [String: SduiDataSource],
        currentFetcher: @escaping @MainActor () -> (any SduiDataFetcher)?,
        functions: SduiFunctions = SduiFunctions(),
        report: SduiIssueReporter? = nil,
        owner: String? = nil,
        dataScope: SduiDataScope = SduiDataScope(),
        locals: [String: JsonValue] = [:],
        location: String = "data",
        strings: SduiStrings = SduiStrings()
    ) {
        self.strings = strings
        self.store = store
        self.sources = sources
        self.fetcher = currentFetcher
        self.owner = owner
        self.dataScope = dataScope
        self.locals = locals
        self.location = location
        self.functions = functions
        self.report = report
        names = sources.keys.sorted(by: JsonValue.utf16Less)
        requests = Dictionary(uniqueKeysWithValues: sources.map { name, source in
            (name, SduiBinding.compile(source.request, location: "\(location).\(name).request", report: report))
        })
        var refreshIntervals: [String: SduiBinding] = [:]
        for (name, source) in sources {
            guard let expression = source.refreshIntervalExpression else { continue }
            refreshIntervals[name] = SduiBinding.compile(expression, location: "\(location).\(name).refreshInterval", report: report)
        }
        self.refreshIntervals = refreshIntervals
        store.batch {
            for (name, source) in sources {
                let state = SduiDataSourceState(source)
                states[name] = state
                store.setData(state.published, for: name, owner: owner)
            }
        }
    }

    /// 画面が表示された。`onAppear` のデータソースを読み、`reloadOn` の購読を始める。`stop()` を挟まない 2 回目は何もしない。
    public func start() {
        guard !started else { return }
        started = true
        for name in names {
            let changed = changedWhileStopped(name)
            apply(name) { $0.start(changedWhileStopped: changed) }
            watch(name)
        }
        stoppedWatched.removeAll()
    }

    /// 画面が消えた。取得と購読をすべて止める。待っている `reload` アクションは失敗で返す。
    public func stop() {
        // 出直したときに比べるため、消えた時点の reloadOn の値を覚える（仕様 11 節）。止めているのに 2 回呼ばれたら最初のを残す。
        if started {
            for name in names {
                stoppedWatched[name] = (sources[name]?.reloadOn ?? []).map { SduiNowClock.watched(store.value(at: $0), at: $0) }
            }
        }
        started = false
        for task in watches { task.cancel() }
        watches.removeAll()
        // 待ちは apply(stop) でもやめるが、どの状態でも残さない。
        for task in refreshTimers.values { task.cancel() }
        refreshTimers.removeAll()
        for name in names {
            apply(name) { $0.stop() }
            settle(name, .failed(SduiError("stopped")))
            settleMore(name, .failed(SduiError("stopped")))
        }
    }

    /// `reload` アクション。取得し直し、その結果を待ちます。知らない名前なら `notHandled`。
    /// 待つ側（アクションの実行）が取り消されたら、取得は続けたまま、待ちだけを外して返す。
    public func reload(_ name: String) async -> SduiActionResult {
        guard states.exactValue(forKey: name) != nil else { return .notHandled }
        lastWaiterID += 1
        let waiterID = lastWaiterID
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                waiters[name, default: [:]][waiterID] = continuation
                apply(name) { $0.reload() }
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                self?.waiters[name]?.removeValue(forKey: waiterID)?.resume(returning: .failed(SduiError("cancelled")))
            }
        }
    }

    /// `loadMore` アクション（一覧の `onEndReached` から呼ぶもの）。続きのページを取得し、その結果を待ちます。
    ///
    /// 続きのページを取得中なら、新しく読まずにその結果を待つ（2 回押しても 1 回だけ読み、どちらも同じ結果で続く）。
    /// 読まない（`paging` が無い・表示されていない・1 ページ目を取得中・続きが無い）ときは、待たずに `handled`（今の値）を返す。
    /// 知らない名前なら `notHandled`。続きのページの失敗は `failed`。待つ側が取り消されたら、取得は続けたまま返す。
    public func loadMore(_ name: String) async -> SduiActionResult {
        guard let state = states.exactValue(forKey: name) else { return .notHandled }
        guard !state.loadingMore else { return await waitMore(name) }
        apply(name) { $0.loadMore() }
        guard states[name]?.loadingMore == true else { return .handled(states[name]?.value ?? .null) }
        return await waitMore(name)
    }

    private func waitMore(_ name: String) async -> SduiActionResult {
        lastWaiterID += 1
        let waiterID = lastWaiterID
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                if states[name]?.loadingMore == true {
                    moreWaiters[name, default: [:]][waiterID] = continuation
                } else {
                    // 待ちを登録する前に終わっていた。
                    continuation.resume(returning: .handled(states[name]?.value ?? .null))
                }
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                self?.moreWaiters[name]?.removeValue(forKey: waiterID)?.resume(returning: .failed(SduiError("cancelled")))
            }
        }
    }

    // MARK: - 指示の実行

    private func apply(_ name: String, _ transition: (inout SduiDataSourceState) -> [SduiDataSourceState.Effect]) {
        guard var state = states[name] else { return }
        let before = state.status
        let wasLoadingMore = state.loadingMore
        let effects = transition(&state)
        states[name] = state
        for effect in effects {
            switch effect {
            case let .cancel(id):
                if let current = fetches[name], current.id == id {
                    current.task.cancel()
                    fetches[name] = nil
                }
                if let current = moreFetches[name], current.id == id {
                    current.task.cancel()
                    moreFetches[name] = nil
                }
            case let .fetch(id):
                if state.isLoadingMore(id: id) {
                    moreFetches[name] = (id, startMoreFetch(name, id: id, page: state.page(for: id)))
                } else {
                    fetches[name] = (id, startFetch(name, id: id))
                }
            }
        }
        store.setData(state.published, for: name, owner: owner)
        if wasLoadingMore, !state.loadingMore {
            if let error = state.moreError {
                if state.pageInvalid {
                    report?(SduiIssue(.dataSourceFailed, at: "\(location).\(name).paging.items", "the page has no items array at the paging.items path"))
                }
                settleMore(name, .failed(error))
            } else if effects.contains(where: { if case .cancel = $0 { true } else { false } }) {
                // 1 ページ目からの読み直し・画面が消えたので、続きのページの取得を取り消した。
                settleMore(name, .failed(SduiError("cancelled")))
            } else {
                settleMore(name, .handled(state.value))
            }
        }
        // 取得が終わったとき（loading から抜けたとき）だけ、待っている reload に返す。
        if before == .loading {
            switch state.status {
            case .success: settle(name, .handled(state.value))
            case .error: settle(name, .failed(state.error ?? SduiError("failed")))
            case .idle, .loading: break
            }
        }
        // 待ちに結果を返してから、次の読み直しを待つ（時が来ていた refresh が、この出来事の結果より先に走らない）。
        scheduleRefresh(name, state)
    }

    /// `refreshInterval` の待ちを合わせる。取得が終わったら測り直し、待つ条件から外れたら（取得を始めた・消えた）やめる。
    /// 表示し直したときは、前の取得が終わった時から測るので、もう時が来ていればすぐ取得し直す。
    private func scheduleRefresh(_ name: String, _ state: SduiDataSourceState) {
        if state.settledCount != seenSettled[name, default: 0] {
            seenSettled[name] = state.settledCount
            settledAt[name] = refreshClock.now()
            refreshTimers.removeValue(forKey: name)?.cancel()
            evaluateRefreshInterval(name)
        }
        guard !refreshPaused, let delay = states[name]?.refreshDelay else {
            refreshTimers.removeValue(forKey: name)?.cancel()
            return
        }
        guard refreshTimers[name] == nil else { return }
        let clock = refreshClock
        let wait = max((settledAt[name] ?? clock.now()) + delay - clock.now(), 0)
        refreshTimers[name] = Task { [weak self] in
            do {
                try await clock.sleep(wait)
            } catch {
                return
            }
            guard let self, !Task.isCancelled else { return }
            self.refreshTimers[name] = nil
            // 待っている間に式の読む値が変わっていれば（届いた・止める条件になった）、その間隔で決め直す。
            self.evaluateRefreshInterval(name)
            self.refreshing = true
            self.apply(name) { $0.refresh() }
            self.refreshing = false
        }
    }

    /// 式の `refreshInterval` を今の Store で評価し直し、`SduiDataSourceState.currentRefreshInterval` に書く（仕様 11.3 節）。
    /// `null`・0 以下なら止める。数で書いたデータソースは何もしない。
    private func evaluateRefreshInterval(_ name: String) {
        guard let binding = refreshIntervals[name], states[name] != nil else { return }
        let scope = store.scope(functions: functions, data: dataScope, strings: strings).adding(locals)
        var issues: [SduiIssue] = []
        states[name]?.currentRefreshInterval = SduiDataSource.resolveRefreshInterval(
            binding.evaluate(in: scope, report: report), location: "\(location).\(name).refreshInterval", issues: &issues
        )
        for issue in issues { report?(issue) }
    }

    /// 続きのページの取得。`request` を `page` を足した範囲で評価し、1 回きりの `fetch` で読む（購読はしない）。
    private func startMoreFetch(_ name: String, id: Int, page: JsonValue) -> Task<Void, Never> {
        let location = "\(self.location).\(name)"
        let scope = store.scope(functions: functions, data: dataScope, strings: strings).adding(locals).adding(["page": page])
        let request = (requests[name] ?? .constant(.null)).evaluate(in: scope, report: report)
        guard let fetcher = fetcher() else {
            report?(SduiIssue(.dataSourceFailed, at: location, "no fetcher for data source"))
            return Task { [weak self] in
                self?.apply(name) { $0.failed(id: id, error: SduiError("no fetcher")) }
            }
        }
        return Task { [weak self, report] in
            // 走り出す前に取り消された（同じ順番の中で 1 ページ目から読み直した・止めた）なら、アプリに要求を渡さない。
            // 先に一度譲って、同じ順番で書き換えた別の `reloadOn` のパスの購読（すでに並んでいる）に取り消す機会を渡す。
            await Task.yield()
            if Task.isCancelled { return }
            let outcome: Result<JsonValue, SduiError>
            do {
                outcome = try .success(await fetcher.fetch(request))
            } catch {
                if Task.isCancelled { return }
                outcome = .failure(Self.failure(error, at: location, report: report))
            }
            if Task.isCancelled { return }
            switch outcome {
            case let .success(value): self?.apply(name) { $0.succeeded(id: id, value: value) }
            case let .failure(error): self?.apply(name) { $0.failed(id: id, error: error) }
            }
        }
    }

    private func startFetch(_ name: String, id: Int) -> Task<Void, Never> {
        let location = "\(self.location).\(name)"
        var scope = store.scope(functions: functions, data: dataScope, strings: strings).adding(locals)
        if states[name]?.paging != nil {
            // 1 ページ目。`${page.cursor}` は null、`${page.index}` は 0。
            scope = scope.adding(["page": states[name]?.page(for: id) ?? .null])
        }
        let request = (requests[name] ?? .constant(.null)).evaluate(in: scope, report: report)
        latestFetch[name] = id
        if refreshing { refreshFetches.insert(name) } else { refreshFetches.remove(name) }
        guard let fetcher = fetcher() else {
            report?(SduiIssue(.dataSourceFailed, at: location, "no fetcher for data source"))
            return Task { [weak self] in
                self?.apply(name) { $0.failed(id: id, error: SduiError("no fetcher")) }
            }
        }
        return Task { [weak self, report] in
            // 同じ順番の中で取得し直した・止めたので、走り出す前に取り消された。アプリの fetch・values に要求を渡さない
            // （Kotlin は取り消した Job の本体を走らせない。アプリが受ける要求の数・中身を両 OS でそろえる。仕様 11 節）。
            // 先に一度譲って、同じ順番で書き換えた別の `reloadOn` のパスの購読（すでに並んでいる）に取り消す機会を渡す。
            await Task.yield()
            if Task.isCancelled { return }
            guard let stream = fetcher.values(request) else {
                let outcome: Result<JsonValue, SduiError>
                do {
                    outcome = try .success(await fetcher.fetch(request))
                } catch {
                    // 取り消し（stop・取得し直し）なら何もしない。
                    if Task.isCancelled { return }
                    outcome = .failure(Self.failure(error, at: location, report: report))
                }
                if Task.isCancelled { return }
                switch outcome {
                case let .success(value):
                    self?.apply(name) { $0.succeeded(id: id, value: value) }
                    self?.shown(name, id: id, request: request)
                case let .failure(error): self?.apply(name) { $0.failed(id: id, error: error) }
                }
                return
            }
            do {
                var received = false
                for try await value in stream {
                    // 取り消された・stop() を呼ばずに捨てられたら抜ける（列を捨てると、アプリの onTermination が呼ばれる）。
                    guard let self, !Task.isCancelled else { return }
                    let first = !received
                    received = true
                    self.apply(name) { $0.received(id: id, value: value) }
                    if first { self.shown(name, id: id, request: request) }
                    // 足せなかった値（mode が append。仕様 11.4 節）は報告して、足し直した値で続ける。
                    if let problem = self.states[name]?.appendProblem {
                        report?(SduiIssue(.dataSourceFailed, at: location, problem))
                    }
                }
                if Task.isCancelled { return }
                if !received {
                    report?(SduiIssue(.dataSourceFailed, at: location, "fetcher finished without a value"))
                }
                self?.apply(name) { $0.finished(id: id) }
            } catch {
                if Task.isCancelled { return }
                let failure = Self.failure(error, at: location, report: report)
                self?.apply(name) { $0.failed(id: id, error: failure) }
            }
        }
    }

    /// 番号 `id` の取得の値を出した。前に出していた値と `request` が違えば `onReplaced` を呼ぶ。
    private func shown(_ name: String, id: Int, request: JsonValue) {
        guard latestFetch[name] == id else { return }
        let fromRefresh = refreshFetches.contains(name)
        let before = shownRequests.updateValue(request, forKey: name)
        if !fromRefresh, let before, !before.strictlyEquals(request) { onReplaced?(name) }
    }

    /// 取得の失敗を JSON に出すエラーにする。`SduiError` でなければ、プラットフォームで文言が変わるので
    /// 固定の文言にし、中身は報告する。
    private nonisolated static func failure(_ error: any Error, at location: String, report: SduiIssueReporter?) -> SduiError {
        if let error = error as? SduiError { return error }
        report?(SduiIssue(.dataSourceFailed, at: location, "fetch failed: \(error)"))
        return SduiError("request failed")
    }

    /// `reloadOn` のパスを購読し、変わったら `changed` を送る。購読した時点の値と比べるので、
    /// 購読の `Task` が動き出す前に変わっても取りこぼさない。
    /// 消えている間に `reloadOn` のどれかが変わったか（初めての `start` なら `false`）。
    private func changedWhileStopped(_ name: String) -> Bool {
        guard let before = stoppedWatched[name] else { return false }
        let paths = sources[name]?.reloadOn ?? []
        return zip(paths, before).contains { path, value in
            !SduiNowClock.watched(store.value(at: path), at: path).strictlyEquals(value)
        }
    }

    private func watch(_ name: String) {
        for path in sources[name]?.reloadOn ?? [] {
            let stream = store.values(at: path)
            var last = SduiNowClock.watched(store.value(at: path), at: path)
            watches.append(Task { [weak self] in
                for await raw in stream {
                    let value = SduiNowClock.watched(raw, at: path)
                    if value.strictlyEquals(last) { continue }
                    last = value
                    guard let self, !Task.isCancelled else { return }
                    self.apply(name) { $0.changed() }
                }
            })
        }
    }

    private func settleMore(_ name: String, _ result: SduiActionResult) {
        guard let list = moreWaiters.removeValue(forKey: name) else { return }
        for (_, continuation) in list.sorted(by: { $0.key < $1.key }) { continuation.resume(returning: result) }
    }

    private func settle(_ name: String, _ result: SduiActionResult) {
        guard let list = waiters.removeValue(forKey: name) else { return }
        for (_, continuation) in list.sorted(by: { $0.key < $1.key }) { continuation.resume(returning: result) }
    }
}

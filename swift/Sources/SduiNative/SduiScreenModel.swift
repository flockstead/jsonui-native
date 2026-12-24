#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// 1 画面の Store と、イベントの実行を持つ。SwiftUI の再描画の仕組みはこの型の中に閉じ込める（設計 10.2 節）。
///
/// - `env` が変わったら、変わったすぐ下のキーを読むノード（``SduiNode/envReads``）の合図（`envTickers`）だけを進める（アプリが
///   ログイン状態などを変えるたびに、大きな画面をまるごと評価し直さない。仕様 2.2 節）。`env` の `now` だけが変わったときは `nowTicker`
///   だけを進め、`env.now` を読むノード（``SduiNode/readsNow``）だけが描き直す（カウントダウンのある大きな画面を、毎秒まるごと
///   評価し直さない。仕様 5.4 節）。`env` がオブジェクトでなくなったときは `revision` を進め、画面ごと描き直す。`state` が変わったときは、変わったすぐ下のキーを読むノード（``SduiNode/stateReads``）の
///   合図（`stateTickers`）だけを進める（スクロールの様子・絞り込みを書くたびに、大きな画面をまるごと評価し直さない。仕様 2.2 節）。
///   `state` がオブジェクトでなくなったときは画面ごと描き直す。画面の `data` も同じく、変わったデータソースの名前を読むノード
///   （``SduiNode/dataReads``）の合図（`dataTickers`）だけを進める（取得のたび・`append` の流し込みのたびに、大きな画面をまるごと
///   評価し直さない）。ノードの `data`（nodeData）も、変わったデータソースの名前（持ち主をまたいで合わせる）の合図を進める。どれも Kotlin と同じ。
/// - 購読は画面が見えている間だけ張る（`start` / `stop`）。実行中のアクション列は、上に別の画面を押した・タブを
///   切り替えたなどで隠れただけでは止めず、画面（このモデル）が破棄されたときに取り消す。
/// - 画面の式が `env.now` を読むなら（`SduiDocument.readsNow`）、見えていてアプリが前面にいる間、`env.now` を秒の切れ目ごとに
///   進める（`SduiNowClock`。仕様 5.4 節）。アプリが `env` に `now` を入れていれば進めない。
/// - 画面の `data` のデータソースを持つ。初めて描くときに作り（`initial` は最初の描画から見える）、出るたびに `start`、
///   隠れたら `stop` する（仕様 11 節）。破棄の前には必ず `stop` が来る前提（SwiftUI は消す前に `onDisappear` を呼ぶ）。
@MainActor
final class SduiScreenModel: ObservableObject {
    let document: SduiDocument
    let store: SduiStore
    @Published private(set) var revision = 0
    /// `env` の `now` だけが変わった合図。`env.now` を読むノードだけが見る（`SduiLiveRefresh`）。
    /// このモデルの `@Published` にすると画面全体が描き直すので、別の入れ物にする。
    let nowTicker = SduiRedrawTicker()
    /// `state` のキーごとの描き直しの合図。`state` を読むノードだけが見る（`SduiLiveRefresh`）。
    let stateTickers = SduiStateTickers()
    /// `state` のどこかが変わった合図（`navigation` のバー・保存が見る。``SduiStateReads/everything`` の合図）。
    var anyStateTicker: SduiRedrawTicker { stateTickers.ticker(for: .everything) }
    /// `data` のキー（データソースの名前）ごとの描き直しの合図。画面の `data`・ノードの `data` のどちらが変わっても進む。
    /// `data` を読むノードだけが見る（`SduiLiveRefresh`）。
    let dataTickers = SduiStateTickers()
    /// 画面の `data` のキーごとの、1 ページ目が別の `request` の結果に替わった合図（``SduiDataSources/onReplaced``）。
    /// その値を読む `list`・`grid` が購読し、先頭に戻す（仕様 14.1 節）。
    let dataResets = SduiStateTickers()
    /// 画面の `data` のどこかが変わった合図（`navigation` のバーが見る）。
    var anyDataTicker: SduiRedrawTicker { dataTickers.ticker(for: .everything) }
    /// `env` のキーごとの描き直しの合図。`env` を読むノードだけが見る（`SduiLiveRefresh`）。`now` だけが進んだときは進めない（`nowTicker`）。
    let envTickers = SduiStateTickers()
    /// `env` のどこかが変わった合図（`navigation` のバーが見る）。
    var anyEnvTicker: SduiRedrawTicker { envTickers.ticker(for: .everything) }
    /// 進まない合図（`env.now`・`env`・`state`・`data` の一部だけを読むノードの、読まないほう）。
    let idleTicker = SduiRedrawTicker()
    /// 画面ごと描き直した回の番号（`SduiRenderContext.generation`）。描画の合図ではない。
    private var generation = 0

    /// 画面ごと描き直す回の番号を進めて返す（`SduiView` が描くたびに呼ぶ）。
    func nextGeneration() -> Int {
        generation &+= 1
        return generation
    }
    /// 購読する Store の場所（`start` が張り、描いたときの値と比べる）。nodeData は式からは見えないが、ノードの data の値の
    /// 置き場所なので、変われば、変わった名前を読むノードを描き直す（仕様 11.1 節）。
    private static let observedScopes = [SduiStore.stateScope, SduiStore.dataScope, SduiStore.envScope, SduiStore.nodeDataScope]
    /// 描いた画面が映している Store の値（場所ごと）。描いたとき（`markDrawn`）と、購読が描き直しの合図を出したとき・
    /// `catchUp` のときに書く。購読を張り直すときに今の値と比べる（隠れている間に変わって元に戻った値も、
    /// 見えている間に合図を出した値と比べるので落とさない）。
    private var drawn: [String: JsonValue]?

    /// 画面を描いたときの Store の値を覚える（`SduiView` が描くたびに呼ぶ）。出たときに、ここから変わった所だけを描き直す（`catchUp`）。
    /// 下のノードは、これより後に描くので、ここで覚えた値と同じか新しい値で描いている。
    func markDrawn() {
        drawn = currentObserved()
    }

    private func currentObserved() -> [String: JsonValue] {
        Dictionary(uniqueKeysWithValues: Self.observedScopes.map { ($0, store.value(at: JsonPath([$0]))) })
    }

    /// 購読が `scope` の描き直しの合図を出した（その値を画面が映す）。まだ描いていなければ何もしない（`catchUp` が画面ごと描く）。
    private func signaled(_ scope: String, _ value: JsonValue) {
        drawn?[scope] = value
    }

    /// 描いたときの値（`drawn`）から変わった所の合図だけを進め、今の値を描いた値にする。`state`・画面の `data`・ノードの `data`・`env` は変わったキー（名前）の合図
    /// （`env` の `now` だけなら `nowTicker`）、オブジェクトでなくなったら `revision`。描いたときの値が無ければ（まだ描いていない）、念のため画面ごと描き直す。
    private func catchUp() {
        let now = currentObserved()
        defer { drawn = now }
        guard let before = drawn else {
            revision &+= 1
            return
        }
        func pair(_ scope: String) -> (JsonValue, JsonValue) { (before[scope] ?? .null, now[scope] ?? .null) }
        let data = pair(SduiStore.dataScope), nodeData = pair(SduiStore.nodeDataScope)
        let env = pair(SduiStore.envScope), state = pair(SduiStore.stateScope)
        if !nodeData.0.strictlyEquals(nodeData.1) {
            guard let changed = SduiStateReads.changedNodeDataNames(from: nodeData.0, to: nodeData.1) else {
                revision &+= 1
                return
            }
            dataTickers.advance(changed)
        }
        if !data.0.strictlyEquals(data.1) {
            guard let changed = SduiStateReads.changedKeys(from: data.0, to: data.1) else {
                revision &+= 1
                return
            }
            dataTickers.advance(changed)
        }
        if !env.0.strictlyEquals(env.1) {
            guard envChanged(from: env.0, to: env.1) else {
                revision &+= 1
                return
            }
        }
        if !state.0.strictlyEquals(state.1) {
            if let changed = SduiStateReads.changedKeys(from: state.0, to: state.1) {
                stateTickers.advance(changed)
            } else {
                revision &+= 1
            }
        }
    }
    /// `env` が `old` から `new` に変わったときの合図を進める。`now` だけなら `nowTicker`、ほかは変わったキーの合図（`now` も変わったなら
    /// `nowTicker` も。`env.now` を読むノードには、式の外で読むもの（締め切りのイベント）がある）。どちらかがオブジェクトでなければ
    /// 何もせず `false`（画面ごと描き直す）。
    private func envChanged(from old: JsonValue, to new: JsonValue) -> Bool {
        guard let change = SduiStateReads.envChange(from: old, to: new) else { return false }
        envTickers.advance(change.keys)
        if change.now { nowTicker.advance() }
        return true
    }

    /// データソースが呼ぶアプリの fetcher・文言の表・報告先。描くたびに今のものに差し替える。
    let services = SduiCurrentServices()
    /// `focus` アクションで引く、この画面の `textField`（仕様 9 節）。
    let focusTargets = SduiFocusTargets()
    /// `list`・`grid`・`pager` の項目を、`items`・`key` が変わらない間使い回す表（仕様 14.1 節）。
    let listEntries = SduiListEntryCache()
    /// `scrollTo` が動かせる、画面の中の並び（仕様 9 節）。
    let scrollTargets: SduiScrollTargets
    /// `swipeCard` で払える、画面の重ねたカード（仕様 14.4 節）。
    let swipeTargets = SduiSwipeTargets()
    /// 画面の中の `video` のどれを再生するか（仕様 13 節「動画の再生」）。
    let videos = SduiVideoCoordinator()
    /// `appear` の動きを済ませたノード（``SduiDataScope/owner(location:itemKeys:)`` の名前）。同じ画面では一度動いたら繰り返さない
    /// （遅延描画の項目を作り直しても動かさない。仕様 1.1 節「出現の動き」）。描き直しの合図ではない。
    var appeared: Set<String> = []
    /// 画面の `data` のデータソース（`data` が無ければ作らない）。初めて描くときに作る。
    private var dataSources: SduiDataSources?
    private var dataSourcesCreated = false
    /// `refreshInterval` の取得し直しを止めているか（後から作るデータソースにも渡す）。
    private var refreshPaused = false
    /// ノードに書いた `data` のデータソース（持ち主のノードごと。初めて描くときに作り、作り直さない。仕様 11.1 節）。
    private var nodeDataSources: [String: (sources: SduiDataSources, locals: [String: JsonValue])] = [:]
    /// 出ているノード（`startNodeData` から `stopNodeData` まで）と、出ている数。`transition` の消える途中で出し直すと、
    /// 消えていく古いビューと新しいビューが同時にあるので数える（古い方が消えたときに止めない）。
    private var shownNodeData: [String: Int] = [:]
    /// データソースの `request` を評価する関数（初めて描いたときのもの）。
    private var dataFunctions = SduiFunctions()

    private var subscriptions: [Task<Void, Never>] = []
    private var gates: [String: SduiEventGate] = [:]
    /// 一覧の末尾の判定（`onEndReached`。キーはイベントのゲートと同じ）。
    private var endReachedGates: [String: SduiEndReachedGate] = [:]
    /// 締め切りのイベントの判定の印（ノード・項目ごと。``checkExpiry(owner:expiresAt:now:location:report:)``）。
    private var expiryMarks: [String: SduiExpiry.Mark] = [:]
    /// 実行中の列とタイマー。破棄（deinit）から取り消せるよう、メインアクターの外からも触れる箱に入れる。
    private let tasks = SduiTaskBox()
    /// 列と入力欄の `state` への書き込み（キーはゲートのキー）。入力欄が変換中に値を合わせるかを決めるのに使う（仕様 13.1 節）。
    let activity = SduiChainActivity()
    /// 画面を閉じても取り消さない列（`onDisappear`。仕様 1.1 節）。閉じた画面の計測（`track`）を最後まで送るため。
    private let lastingTasks = SduiTaskBox()
    private let clock = ContinuousClock()
    private let origin: ContinuousClock.Instant
    private let issues = SduiIssueBuffer()
    private var parseIssuesReported = false
    /// 保存した state を戻すかを見終えたか（`restorationID` のある画面は、見終えるまで中身を描かない）。
    @Published private(set) var restoreChecked = false
    /// アプリが渡した `env`（`env.now` を足す前）。
    private var appEnv: JsonValue
    /// `env.now` を進める Task。見えていて（`start` から `stop` まで）前面にいる間だけ回す。
    private var nowTask: Task<Void, Never>?
    private var shown = false
    private var active = true

    init(document: SduiDocument, env: JsonValue) {
        self.document = document
        self.scrollTargets = SduiScrollTargets { SduiHiddenScrollTargets.contains(document.body, target: $0) }
        self.appEnv = env
        // 最初の描画から env.now が見えるよう、作るときに入れる。
        self.store = SduiStore(state: document.state, env: SduiNowClock.env(env, readsNow: document.readsNow, now: Self.wallClock()))
        self.origin = clock.now
    }

    /// 今の時刻（エポックからのミリ秒）。
    private static func wallClock() -> Double {
        Date().timeIntervalSince1970 * 1000
    }

    deinit {
        tasks.cancelAll()
    }

    /// プロセスの作り直しの後に、保存した state を戻す（仕様 2.1 節）。画面ごとに 1 回だけ見る（2 回目からは何もしない）。
    /// 戻せないとき（読めない・文書が変わった）は初めの値のまま。
    func restore(from text: String?, report: SduiIssueReporter?) {
        guard !restoreChecked else { return }
        restoreChecked = true
        guard let text, let state = SduiStateSnapshot.decode(text, initial: document.state, report: report) else { return }
        do {
            try store.set(state, at: JsonPath([SduiStore.stateScope]))
        } catch {
            report?(SduiIssue(.invalidState, at: SduiStore.stateScope, "the saved state could not be restored: \(error)"))
        }
    }

    /// 画面の `data` のデータソースを作り、取得前の値（`initial`）を書く。初めて描くときに呼ぶ（2 回目からは何もしない）。
    /// `functions` はデータソースの `request` を評価する関数（このとき渡したものを使い続ける）。購読の前なので、書いても描き直さない。
    func prepareDataSources(functions: SduiFunctions) {
        guard !dataSourcesCreated else { return }
        dataSourcesCreated = true
        dataFunctions = functions
        guard !document.data.isEmpty else { return }
        let services = self.services
        dataSources = SduiDataSources(
            store: store,
            sources: document.data,
            currentFetcher: { services.fetcher },
            functions: functions,
            report: services.forwardingReport,
            strings: services.strings
        )
        dataSources?.refreshPaused = refreshPaused
        dataSources?.onReplaced = { [weak self] name in self?.dataResets.advance([name]) }
    }

    /// 画面が出たときに購読を始め、データソースを読む（`onAppear` のもの）。何度呼んでもよい。
    func start() {
        guard subscriptions.isEmpty else { return }
        for scope in Self.observedScopes {
            let path = JsonPath([scope])
            let initial = store.value(at: path)
            let stream = store.values(at: path)
            subscriptions.append(Task { [weak self] in
                var first = true
                var last = initial
                for await value in stream {
                    // 購読を始めたときに今の値が 1 回届く。描き直すのは、その後の変化だけ。
                    // ただし流れは最新の 1 つだけを残すので、Task が回り出す前に値が変わると、最初の値が
                    // 変わった後の値になる。そのときは描き直す（読み飛ばすと変化を落とす）。
                    if first {
                        first = false
                        if value.strictlyEquals(initial) { continue }
                    }
                    guard let self else { return }
                    let previous = last
                    last = value
                    if scope == SduiStore.envScope, self.envChanged(from: previous, to: value) {
                        // 時刻だけが進んだなら env.now を読むノードだけ、ほかは変わったキーを読むノードだけを描き直す（仕様 2.2・5.4 節）。
                        self.signaled(scope, value)
                        continue
                    }
                    if scope == SduiStore.stateScope, let changed = SduiStateReads.changedKeys(from: previous, to: value) {
                        // 変わったキーを読むノードだけを描き直す（流れは最新の 1 つだけを残すので、前に描いた値と比べる）。
                        self.stateTickers.advance(changed)
                        self.signaled(scope, value)
                        continue
                    }
                    if scope == SduiStore.dataScope, let changed = SduiStateReads.changedKeys(from: previous, to: value) {
                        // 画面の data も、変わったデータソースの名前を読むノードだけを描き直す（仕様 2.2 節）。
                        self.dataTickers.advance(changed)
                        self.signaled(scope, value)
                        continue
                    }
                    if scope == SduiStore.nodeDataScope, let changed = SduiStateReads.changedNodeDataNames(from: previous, to: value) {
                        // ノードの data も、変わったデータソースの名前を読むノードだけを描き直す（持ち主は分けない）。
                        self.dataTickers.advance(changed)
                        self.signaled(scope, value)
                        continue
                    }
                    self.revision &+= 1
                    self.signaled(scope, value)
                }
            })
        }
        // 隠れていた間（描いてから購読を張るまで）の変化を描く。描いたときの値と比べ、変わった所の合図だけを進める
        // （何も変わっていなければ描き直さない。出た直後に画面をまるごと描き直さないため）。
        catchUp()
        dataSources?.start()
        shown = true
        updateNowTask()
        videos.setShown(true)
    }

    /// アプリが前面にいるか（``SduiForegroundReader`` が知らせる）。前面にいない間は `env.now` を進めない。
    func setActive(_ active: Bool) {
        guard self.active != active else { return }
        self.active = active
        updateNowTask()
        videos.setForeground(active)
        #if os(iOS)
        // macOS の窓は後ろに回っても見えているので止めない。
        pauseRefresh(!active)
        #endif
    }

    /// `refreshInterval` の取得し直しを止める・再開する（仕様 11.3 節。画面の `data` とノードの `data`）。
    func pauseRefresh(_ paused: Bool) {
        refreshPaused = paused
        dataSources?.refreshPaused = paused
        for entry in nodeDataSources.values { entry.sources.refreshPaused = paused }
    }

    /// `env.now` を進めるかを見直す。進め始めるときは、止まっていた間の分をすぐに入れる。
    private func updateNowTask() {
        let runs = shown && active && SduiNowClock.ticks(readsNow: document.readsNow, appEnv: appEnv)
        guard runs != (nowTask != nil) else { return }
        nowTask?.cancel()
        nowTask = nil
        guard runs else { return }
        writeNow()
        nowTask = Task { [weak self] in
            while !Task.isCancelled {
                let wait = SduiNowClock.delay(after: Self.wallClock())
                try? await Task.sleep(for: .milliseconds(Int(wait)))
                guard !Task.isCancelled, let self else { return }
                self.writeNow(ticking: true)
            }
        }
    }

    /// `env.now` を書く。`ticking` なら、刻みの値として秒の切れ目にそろえる（`SduiNowClock.tick`。起きる遅れで秒が飛ばないように）。
    private func writeNow(ticking: Bool = false) {
        var now = Self.wallClock()
        if ticking {
            now = SduiNowClock.tick(previous: store.value(at: JsonPath([SduiStore.envScope, SduiNowClock.key])), now: now)
        }
        store.updateEnv(SduiNowClock.env(appEnv, readsNow: document.readsNow, now: now))
    }

    /// 画面が隠れたら購読とデータソースの取得を止める（実行中のアクション列は止めない）。
    func stop() {
        subscriptions.forEach { $0.cancel() }
        subscriptions = []
        shown = false
        updateNowTask()
        videos.setShown(false)
        dataSources?.stop()
        // 中のノードの data も止める（出直したら、ノードの onAppear が読み直す）。
        for owner in shownNodeData.keys { nodeDataSources[owner]?.sources.stop() }
        shownNodeData = [:]
    }

    /// `reload` アクション。画面の `data` に無い名前なら `notHandled`。
    func reload(_ name: String) async -> SduiActionResult {
        guard let dataSources else { return .notHandled }
        return await dataSources.reload(name)
    }

    /// `reload` アクションを、その場所から見える `data` の範囲（`dataScope`）で引く。見つからない・隠された名前なら `notHandled`。
    func reload(_ name: String, in dataScope: SduiDataScope) async -> SduiActionResult {
        switch dataScope.target(of: name) {
        case nil:
            return .notHandled
        case .screen:
            return await reload(name)
        case let .node(owner, sourceName):
            guard let entry = nodeDataSources[owner] else { return .notHandled }
            return await entry.sources.reload(sourceName)
        }
    }

    /// 既定のプレースホルダの「もう一度」。``reload(_:in:)`` を走らせ、結果は待たない（失敗はデータソースの `error` に出る）。
    func retry(_ name: String, in dataScope: SduiDataScope) {
        Task { [weak self] in _ = await self?.reload(name, in: dataScope) }
    }

    /// `loadMore` アクションを、その場所から見える `data` の範囲で引く（`reload` と同じ引き方。仕様 11.2 節）。
    func loadMore(_ name: String, in dataScope: SduiDataScope) async -> SduiActionResult {
        switch dataScope.target(of: name) {
        case nil:
            return .notHandled
        case .screen:
            guard let dataSources else { return .notHandled }
            return await dataSources.loadMore(name)
        case let .node(owner, sourceName):
            guard let entry = nodeDataSources[owner] else { return .notHandled }
            return await entry.sources.loadMore(sourceName)
        }
    }

    /// `owner` のノードの `data` のデータソースを作り、取得前の値を書く。`request` はそのノードの外側の範囲（`outer`）と
    /// 一時スコープ（`locals`）で評価する。報告の場所は `<location>.<名前>`。
    /// 同じ `locals` なら 2 回目からは何もしない。項目（`item`・`index`）が替わったら作り直し、出ていればすぐ読む（仕様 11.1 節）。
    /// 購読を始めた後に初めて描いたノードは、取得前の値を書いたことで、その名前を読むノードを 1 回描き直す（同じノードでは繰り返さない）。
    func prepareNodeData(
        owner: String, sources: [String: SduiDataSource], outer: SduiDataScope, locals: [String: JsonValue], location: String
    ) {
        guard !sources.isEmpty else { return }
        if let current = nodeDataSources[owner] {
            if JsonValue.object(current.locals).strictlyEquals(.object(locals)) { return }
            current.sources.stop()
        }
        let services = self.services
        let created = SduiDataSources(
            store: store,
            sources: sources,
            currentFetcher: { services.fetcher },
            functions: dataFunctions,
            report: services.forwardingReport,
            owner: owner,
            dataScope: outer,
            locals: locals,
            location: location,
            strings: services.strings
        )
        created.refreshPaused = refreshPaused
        nodeDataSources[owner] = (created, locals)
        if shownNodeData[owner] != nil { created.start() }
    }

    /// `owner` のノードが出た。
    func startNodeData(_ owner: String) {
        shownNodeData[owner, default: 0] += 1
        nodeDataSources[owner]?.sources.start()
    }

    /// `owner` のノードが消えた（読み終えた結果は残す）。
    func stopNodeData(_ owner: String) {
        guard let count = shownNodeData[owner] else { return }
        if count > 1 {
            shownNodeData[owner] = count - 1
            return
        }
        shownNodeData[owner] = nil
        nodeDataSources[owner]?.sources.stop()
    }

    /// 描画中の報告を受ける関数。同じ報告（`code@location` と説明）は画面ごとに 1 回だけにし、
    /// 描画の外（次のメインキューの順番）でアプリの報告先に流す（描画中に呼ぶと、アプリが状態を書き換えられない）。
    func reporter(forwardingTo report: SduiIssueReporter?) -> SduiIssueReporter? {
        guard let report else { return nil }
        let issues = self.issues
        return { issue in
            guard issues.insert(issue) else { return }
            DispatchQueue.main.async { report(issue) }
        }
    }

    /// パースの問題を報告に流すのは、画面ごとに 1 回だけ。初めて呼んだときだけ true。
    func takeParseIssues() -> Bool {
        defer { parseIssuesReported = true }
        return !parseIssuesReported
    }

    func updateEnv(_ env: JsonValue) {
        appEnv = env
        store.updateEnv(SduiNowClock.env(env, readsNow: document.readsNow, now: Self.wallClock()))
        // アプリが now を入れた・外したら、進めるかが変わる。
        updateNowTask()
    }

    /// 入力を `bind` に書き、その後で `onChange` を実行する（仕様 13.1 節。受け付けるかは呼ぶ前にコアで決める）。
    /// `location` はノードの場所。書けたかを返す（書けなければ報告し、`onChange` は実行しない）。
    @discardableResult
    func commitInput(
        _ value: JsonValue,
        to path: JsonPath,
        onChange: SduiActionList?,
        at location: String,
        gateKey: String,
        propsLocation: String,
        locals: [String: JsonValue],
        runner: SduiActionRunner,
        report: SduiIssueReporter?
    ) -> Bool {
        do {
            try store.set(value, at: path)
            // 欄の入力は、その欄の onChange と同じキーで残す（自分の入力の流れの書き込み）。
            activity.record(gateKey, path: path)
        } catch {
            // bind は state の下のパスに読むので、ここには来ない想定。来たら報告して onChange は実行しない。
            report?(SduiIssue(.invalidProp, at: "\(propsLocation).bind", "could not write the input: \(error)"))
            return false
        }
        guard let onChange, !onChange.isEmpty else { return true }
        trigger(onChange, at: "\(location).onChange", gateKey: gateKey, locals: locals, runner: runner)
        return true
    }

    /// 画面のバーの検索欄（仕様 1.4 節の `search`）に `input` が打たれた。`bind` の今の値と違えば書き、その後で `onChange` を
    /// `navigation.search.onChange` の場所・ゲートで実行する（`textField` と同じ）。
    func commitNavigationSearch(_ input: String, search: SduiNavigationBar.Search, runner: SduiActionRunner, report: SduiIssueReporter?) {
        let current = SduiNavigationBar.Search.text(of: store.value(at: search.bind)) ?? ""
        guard let value = SduiNavigationBar.Search.edit(input, current: current) else { return }
        let at = SduiNavigationBar.Search.location
        commitInput(
            .string(value), to: search.bind, onChange: search.onChange, at: at, gateKey: "\(at).onChange",
            propsLocation: at, locals: [:], runner: runner, report: report
        )
    }

    /// 画面のバーの検索欄を打ち消した。欄を空にし（空でなければ `bind` に書いて `onChange`）、その後で `onCancel` を実行する
    /// （Android の ← と同じ順。OS が先に空を書いていれば、ここでは書かない）。
    func cancelNavigationSearch(_ search: SduiNavigationBar.Search, runner: SduiActionRunner, report: SduiIssueReporter?) {
        commitNavigationSearch("", search: search, runner: runner, report: report)
        triggerNavigationSearch(search.onCancel, event: "onCancel", runner: runner)
    }

    /// 画面のバーの検索欄の `onSubmit`・`onCancel`（`event`）を、`navigation.search.<event>` の場所・ゲートで実行する。
    func triggerNavigationSearch(_ list: SduiActionList, event: String, runner: SduiActionRunner) {
        guard !list.isEmpty else { return }
        let at = "\(SduiNavigationBar.Search.location).\(event)"
        trigger(list, at: at, gateKey: at, locals: [:], runner: runner)
    }

    /// 画面のバーのボタン（仕様 1.4 節）が押された。`onTap` を `navigation.actions.<添字>.onTap`（左は `leadingActions`）の場所として実行する
    /// （ゲートもその場所ごと）。`onTap` が空なら何もしない。
    func triggerNavigationItem(_ item: SduiNavigationBar.Item, runner: SduiActionRunner) {
        guard !item.onTap.isEmpty else { return }
        trigger(item.onTap, at: item.onTapLocation, gateKey: item.onTapLocation, locals: [:], runner: runner)
    }

    /// 一覧の項目が描かれた。末尾（`edge` が `.start` なら先頭）に近づいたら（`SduiEndReachedGate`）
    /// `onEndReached`（`onStartReached`）の列を実行する（仕様 14.1 節）。
    func itemAppeared(
        index: Int, count: Int, threshold: Int, edge: SduiEndReachedGate.Edge,
        list: SduiActionList, at location: String, gateKey key: String, locals: [String: JsonValue], runner: SduiActionRunner
    ) {
        var gate = endReachedGates[key].flatMap { $0.threshold == threshold && $0.edge == edge ? $0 : nil }
            ?? SduiEndReachedGate(threshold: threshold, edge: edge)
        let fire = gate.appeared(index: index, count: count)
        endReachedGates[key] = gate
        if fire { fireEndReached(list, at: location, gateKey: key, locals: locals, runner: runner) }
    }

    /// `onEndReached` の列をイベントのゲートに渡す。捨てられたら（前の列がまだ走っている）、末尾の判定に伝えて、
    /// 列が終わったときに見直させる（`finished`）。`debounceMs` があれば捨てるのは期限のとき（タイマーの側で伝える）。
    private func fireEndReached(
        _ list: SduiActionList, at location: String, gateKey key: String, locals: [String: JsonValue], runner: SduiActionRunner
    ) {
        var gate = gates[key] ?? SduiEventGate(for: list)
        let effects = gate.trigger(now: now())
        gates[key] = gate
        if gate.droppedLast { endReachedGates[key]?.dropped() }
        apply(effects, list: list, at: location, key: key, locals: locals, runner: runner)
    }

    /// 締め切りのイベント（`onExpire`。仕様 1.1 節）を今走らせるか。`owner` のノード（項目）の前の判定の印を渡して判定し、
    /// 返った印を覚える。印は画面を閉じるまで持つ（隠れて出直しても、同じ締め切りではもう走らない）。印は保存しないので、状態を復元して作り直した画面では、過ぎた締め切りでもう一度走る（仕様 1.1 節）。
    func checkExpiry(owner: String, expiresAt: JsonValue, now: JsonValue, location: String, report: SduiIssueReporter?) -> Bool {
        let decision = SduiExpiry.decide(expiresAt: expiresAt, now: now, mark: expiryMarks[owner], location: location, report: report)
        expiryMarks[owner] = decision.mark
        return decision.fires
    }

    /// 一覧の項目が消えた。
    func itemDisappeared(index: Int, count: Int, gateKey key: String) {
        endReachedGates[key]?.disappeared(index: index, count: count)
    }

    /// イベント（`location` は `body.children.0.onTap`）が来た。`concurrency`・`debounceMs` に従って実行する。
    /// `gateKey` はゲートと実行中の列を見分けるキー（テンプレートの項目ごとに別。`location` は報告の場所）。
    func trigger(
        _ list: SduiActionList,
        at location: String,
        gateKey key: String,
        locals: [String: JsonValue],
        runner: SduiActionRunner
    ) {
        var gate = gates[key] ?? SduiEventGate(for: list)
        let effects = gate.trigger(now: now())
        gates[key] = gate
        apply(effects, list: list, at: location, key: key, locals: locals, runner: runner)
    }

    /// 引っ張って更新（`onRefresh`。仕様 14.1 節）の処理を作る。ふつうのイベントと同じゲートで列を実行し、そのゲートが空くまで
    /// （実行中の列と debounce の待ちが無くなるまで）待つ。インジケータはこの間出し続ける。実行中にもう一度引っ張っても、
    /// `concurrency` に従う（既定の `drop` なら何もせず、今の実行が終わるまで待つ）。
    /// - 待ちは短い間隔で見に行く（列の終わりはゲートの外の Task で決まるので、終わりの通知を足すより単純にする）。
    /// - モデルは弱く持つ。待っている間に画面を閉じてモデルを手放したら、待つのをやめる（列はモデルの破棄で取り消される）。
    /// - 呼んだ側の Task が取り消されても待つのをやめる。列はモデルが持つので、そのときは取り消さない。
    static func refreshAction(
        model: SduiScreenModel,
        list: SduiActionList,
        at location: String,
        gateKey key: String,
        locals: [String: JsonValue],
        runner: SduiActionRunner
    ) -> @Sendable () async -> Void {
        { @MainActor [weak model] in
            model?.trigger(list, at: location, gateKey: key, locals: locals, runner: runner)
            while model?.isBusy(gateKey: key) == true {
                do {
                    try await Task.sleep(for: .milliseconds(50))
                } catch {
                    return
                }
            }
        }
    }

    /// `key` のゲートに、実行中の列か debounce の待ちがあるか。
    func isBusy(gateKey key: String) -> Bool {
        gates[key]?.isBusy == true
    }

    private func apply(
        _ effects: [SduiEventGate.Effect],
        list: SduiActionList,
        at location: String,
        key: String,
        locals: [String: JsonValue],
        runner: SduiActionRunner
    ) {
        for effect in effects {
            switch effect {
            case let .start(id):
                let writer = SduiChainActivity.Writer(activity: activity, chain: key)
                (Self.outlivesScreen(key) ? lastingTasks : tasks).set("\(key)#\(id)", Task { [weak self] in
                    // 入力欄が「ほかのアクションが書いた値か」を見分けるため、この列の書き込みをキーで残す（仕様 13.1 節）。
                    await SduiChainActivity.$writer.withValue(writer) {
                        _ = await runner.run(list, at: location, locals: locals)
                    }
                    self?.finished(id: id, list: list, at: location, key: key, locals: locals, runner: runner)
                })
            case let .cancel(id):
                tasks.cancel("\(key)#\(id)")
                lastingTasks.cancel("\(key)#\(id)")
            case let .schedule(at):
                let delay = max(at - now(), 0)
                tasks.set("\(key)#timer", Task { [weak self] in
                    do {
                        try await Task.sleep(for: .milliseconds(delay))
                    } catch {
                        return  // 取り消された（次の予約で置き換わった・画面が破棄された）。
                    }
                    guard let self else { return }
                    var gate = self.gates[key] ?? SduiEventGate(for: list)
                    let effects = gate.tick(now: self.now())
                    self.gates[key] = gate
                    // `debounceMs` のある `onEndReached` は期限で捨てられる。捨てたら末尾の判定に伝え、列が終わったら見直させる。
                    if gate.droppedLast { self.endReachedGates[key]?.dropped() }
                    self.apply(effects, list: list, at: location, key: key, locals: locals, runner: runner)
                })
            }
        }
    }

    private func finished(
        id: Int, list: SduiActionList, at location: String, key: String, locals: [String: JsonValue],
        runner: SduiActionRunner
    ) {
        tasks.remove("\(key)#\(id)")
        lastingTasks.remove("\(key)#\(id)")
        guard var gate = gates[key] else { return }
        let effects = gate.finished(id: id)
        gates[key] = gate
        apply(effects, list: list, at: location, key: key, locals: locals, runner: runner)
        // 末尾で捨てられた `onEndReached` があれば、まだ末尾が描かれているうちに実行し直す。
        if endReachedGates[key]?.idle() == true {
            fireEndReached(list, at: location, gateKey: key, locals: locals, runner: runner)
        }
    }

    /// 画面を閉じても取り消さない列か（`onDisappear` のゲート。キーの終わりはイベントの名前）。
    /// 走り出した列だけで、`debounceMs` で待っている間に閉じたものは捨てる。
    private static func outlivesScreen(_ key: String) -> Bool { key.hasSuffix("#onDisappear") }

    /// ゲートに渡す、単調な時計のミリ秒。
    private func now() -> Int {
        let elapsed = clock.now - origin
        return Int(elapsed.components.seconds) * 1000 + Int(elapsed.components.attoseconds / 1_000_000_000_000_000)
    }
}

/// 実行中の Task を名前で持つ。同じ名前で入れると前のものを取り消す。どのスレッドからも触れる。
final class SduiTaskBox: @unchecked Sendable {
    // 不変条件: `tasks` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var tasks: [String: Task<Void, Never>] = [:]

    func set(_ key: String, _ task: Task<Void, Never>) {
        lock.lock()
        let previous = tasks.updateValue(task, forKey: key)
        lock.unlock()
        previous?.cancel()
    }

    func cancel(_ key: String) {
        lock.lock()
        let task = tasks.removeValue(forKey: key)
        lock.unlock()
        task?.cancel()
    }

    func remove(_ key: String) {
        lock.lock()
        tasks.removeValue(forKey: key)
        lock.unlock()
    }

    func cancelAll() {
        lock.lock()
        let all = tasks.values
        tasks = [:]
        lock.unlock()
        all.forEach { $0.cancel() }
    }

    var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return tasks.count
    }
}

/// 一度報告したもの（`code@location` と説明）を覚えておく。どのスレッドからも触れる。
///
/// 説明に時刻や入力の値が入る報告は毎回違うものになるので、覚える数に上限を付ける（画面を開いたままでもメモリが増え続けない
/// ように）。最近 `limit` 種類の中にあるものは必ず覚えていて、それより古いものは忘れる（忘れたものがまた来たら、もう一度
/// 報告する）。Compose の `SduiIssueBuffer` と同じ。
final class SduiIssueBuffer: @unchecked Sendable {
    static let limit = 1000

    // 不変条件: `recent`・`older` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private let limit: Int
    /// `recent` が `limit` 種類になるたびに `older` へ移す。覚えるのは合わせて `limit` の 2 倍より少ない。
    private var recent: Set<String> = []
    private var older: Set<String> = []

    init(limit: Int = SduiIssueBuffer.limit) {
        self.limit = limit
    }

    /// 覚えている種類の数。
    var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return recent.count + older.count
    }

    /// 初めての（または忘れた）報告なら true。
    func insert(_ issue: SduiIssue) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        let key = issue.description
        if recent.contains(key) { return false }
        // 前のかたまりにあったものは、来続けている報告なので新しい側に移す（ほかの報告に押し出されない）。
        let isNew = older.remove(key) == nil
        recent.insert(key)
        if recent.count >= limit {
            older = recent
            recent = []
        }
        return isNew
    }
}
#endif

import Foundation

/// 画面ドキュメントの状態を、押す・入れる・アプリの返事を変える・データの応答の組で幅優先にたどり、報告・無いキーの読み・型の合わない
/// 演算・行き止まり・押せないノード・出し分けの重なりを探す（仕様 `docs/spec/screen-explore.md`、#1085）。描画はしない。
/// Kotlin の `SduiScreenExplorer` と同じ表（`schema/samples/screen-explore`）で同じ結果になる。
@MainActor
public enum SduiScreenExplorer {
    /// - Parameters:
    ///   - given: 初めの様子（`{state?, data?, env?}`。画面のユニットテストの `given` と同じ重ね方）。
    ///   - responses: データソースの名前 → 届きうる値（`value` の中身）の見本。
    ///   - requests: `request` アクションの応答の見本（`{"match": {…}, "sample": 値}` の列。データの契約の `responses` と同じ形）。
    ///     `match` のキーがどれも request にあって値が同じ見本を、成功の値の候補にする（書いた順、同じ値は 1 つ）。無ければ成功の値は `null`。
    ///   - results: 行き先の名前 → 開いた画面が `back` で返しうる値（その画面の探索の ``SduiScreenExploreResult/returns``）。`root` でない
    ///     `navigate` の `onResult` を、結果なし（戻るだけ）と、行き先のそれぞれの値で走らせる。ここに無い行き先の `onResult` は走らせない。
    public static func explore(
        _ document: SduiDocument,
        given: JsonValue? = nil,
        limits: SduiScreenExploreLimits = SduiScreenExploreLimits(),
        functions: SduiFunctions = SduiFunctions(),
        strings: SduiStrings = SduiStrings(),
        responses: [String: [JsonValue]] = [:],
        requests: [JsonValue] = [],
        results: [String: [JsonValue]] = [:]
    ) async -> SduiScreenExploreResult {
        await Exploration(
            document: document, given: given, limits: limits, functions: functions, strings: strings, responses: responses, requests: requests,
            results: results
        ).run()
    }

    /// ``SduiScreenExploreResult/returns`` の数の上限。
    public static let maxReturns = 8
}

/// 探索で失敗の返事に使う文言。
let failureMessage = "explore"
/// 失敗の見本の無いときの失敗（`{"message": "explore", "data": null}`）。
let defaultFailure: JsonValue = .object(["message": .string(failureMessage), "data": .null])

/// 人が起こすイベント（`neverOperable` で見る）。
private let userEvents = ["onTap", "onLongPress", "onSubmit"]
/// 候補を少数しか試さない入力部品。
private let freeInputTypes: Set<String> = ["textField", "slider", "datePicker", "calendar"]
/// 押せるものに数える、ほかの人が起こすイベント（`deadEnd` で見る）。
private let otherUserEvents = ["onSwipeLeft", "onSwipeRight", "onPinTap", "onRowTap"]
private let inputEvent = "input"
private let dataEvent = "data"
private let searchPlace = "navigation.search"
/// 探索の状態（Store の値）に足す、`bind` の無い `swipeCards` の場所 → 払った数。Store には戻さない。Kotlin の `DECKS` と同じ。
private let exploreDecks = "explore.decks"
/// 1 つの手の後に走らせる `onResult` の数の上限（画面のユニットテストの実行器と同じ）。
private let maxResultsPerStep = 16
/// swipeCards を払う向きのイベント（左 → 右）。
private let swipeEvents = ["onSwipeLeft", "onSwipeRight"]

/// 文字の並びで比べる鍵（Swift の String は正規化して比べるので、Kotlin と同じく正規化しない比べにする）。
private func exact(_ s: String) -> [UInt16] { Array(s.utf16) }

private func utf16Sorted<S: Sequence>(_ keys: S) -> [String] where S.Element == String {
    keys.sorted { JsonValue.utf16Less($0, $1) }
}

/// 1 回の探索。
@MainActor
private final class Exploration {
    let document: SduiDocument
    let given: JsonValue?
    let limits: SduiScreenExploreLimits
    let functions: SduiFunctions
    let strings: SduiStrings

    private var findings: [SduiScreenExploreFinding] = []
    private var findingKeys = Set<[UInt16]>()
    private let nodes: [ExploreNode]
    /// 押す手順で指せるノードの場所 → テストに書く名前。`id` が木に 1 つだけならその `id`、重なっていれば囲む部品の使う側の
    /// `id` を `/` でつないだ名前（画面のユニットテストの指し方）が 1 つだけならそれ。項目（`template`）の中のノードは名前の後ろに
    /// 囲む項目の段の数だけ `[0]` を付ける（付けた名前がそのままの `id` と重なれば書かない）。`sectionHeader` の中と、項目の中で `id` が `[数字]` で終わるノード（実行器が番号と読む）は書かない。
    /// 重なりは、画面のユニットテストと同じくナビゲーションのバーのボタンの `id` と検索欄の名前も数える。Kotlin と同じ。
    private let testIds: [String: String]
    /// データソースの値の候補（名前の UTF-16 の順）。
    private let dataCandidates: [(source: String, successes: [JsonValue])]
    /// データソースの失敗の候補（`{"message", "data"}`。名前 → 列）。`requests` の行の `errors` のうち、データソースの `request` に
    /// 当たるもの。無ければ探索の決まった失敗 1 つ。Kotlin と同じ。
    private let dataFailures: [String: [JsonValue]]
    /// `request` アクションの応答の見本（`{match, sample}` の列）。
    private let requests: [JsonValue]
    /// 行き先の名前 → 開いた画面が `back` で返しうる値。
    private let results: [[UInt16]: [JsonValue]]
    /// `back` が返した値（見つけた順、同じ値は 1 つ）。
    private var returns: [JsonValue] = []
    private var returnKeys = Set<[UInt16]>()
    private var truncated = false
    /// 当たった上限の名前。Kotlin と同じ。
    private var truncatedBy: Set<SduiScreenExploreResult.Limit> = []
    private var skippedInputs = ExploreSkippedInputs()
    /// 画面の式が `==`・`!=` で比べた文字の定数（見つけた順）。
    private var compared: [String] = []
    /// レンダラがスクロールの様子を書く state のキー。
    private let scrollStates: Set<[UInt16]>
    private var lastUserOperable = 0
    private var everOperable = Set<String>()
    private let groups: [VisibleGroup]
    /// 文字・数・日付の入力から書かれた `state` の 1 段目のキー。
    private var freeWritten = Set<String>()
    /// たどった `navigate` の `onResult` の中の `setState` が書く `state` の 1 段目のキー（`state.coupon`）。開いた画面が返す値は
    /// `results` の見本（無ければ走らせない）でしか試さないので、ここで出し分けるノードは `neverOperable` を確かめられない。Kotlin と同じ。
    private var resultWritten = Set<String>()
    /// 入れる値を少数の候補でしか試さない入力が書く `state` のパス。
    private let freeInputs: [String]

    init(
        document: SduiDocument, given: JsonValue?, limits: SduiScreenExploreLimits, functions: SduiFunctions,
        strings: SduiStrings, responses: [String: [JsonValue]], requests: [JsonValue], results: [String: [JsonValue]]
    ) {
        self.document = document
        self.requests = requests
        var keyed: [[UInt16]: [JsonValue]] = [:]
        for (route, values) in results { keyed[Array(route.utf16)] = values }
        self.results = keyed
        self.given = given
        self.limits = limits
        self.functions = functions
        self.strings = strings
        let provided = (given?["data"]?.objectValue ?? [:]).keys.filter { document.data[$0] == nil }
        let nodes = ExploreNode.collect(document.body, provided: Set(provided))
        self.nodes = nodes

        var counts: [[Unicode.Scalar]: Int] = [:]
        for entry in nodes {
            for name in [entry.node.id, entry.scopedId].compactMap({ $0 }) { counts[Array(name.unicodeScalars), default: 0] += 1 }
        }
        if let nav = document.navigation {
            for action in nav.actions { counts[Array(action.id.unicodeScalars), default: 0] += 1 }
            if nav.search != nil { counts[Array(searchPlace.unicodeScalars), default: 0] += 1 }
        }
        var testIds: [String: String] = [:]
        for entry in nodes where !entry.inSectionHeader {
            let names = [entry.node.id, entry.scopedId].compactMap { $0 }
            guard let name = names.first(where: { counts[Array($0.unicodeScalars)] == 1 }) else { continue }
            if entry.templateDepth > 0, endsWithIndex(name) { continue }
            let indexed = name + String(repeating: "[0]", count: entry.templateDepth)
            if entry.templateDepth > 0, counts[Array(indexed.unicodeScalars)] != nil { continue }
            testIds[entry.location] = indexed
        }
        self.testIds = testIds

        var candidates: [(source: String, successes: [JsonValue])] = []
        for source in utf16Sorted(document.data.keys) {
            var successes: [JsonValue] = []
            if let v = given?["data"]?[source], v["status"]?.stringValue == "success", let value = v["value"] { successes.append(value) }
            for v in responses[source] ?? [] {
                successes.append(v)
                // 配列の見本は、0 件の応答も試す（空のときの表示）。
                if case let .array(items) = v, !items.isEmpty { successes.append(.array([])) }
            }
            var seen = Set<[UInt16]>()
            candidates.append((source, successes.filter { seen.insert(exact($0.canonicalJSON)).inserted }))
        }
        dataCandidates = candidates
        var failures: [String: [JsonValue]] = [:]
        for (name, source) in document.data {
            let found = ExploreInputs.requestErrors(requests, source.request)
            failures[name] = found.isEmpty ? [defaultFailure] : found
        }
        dataFailures = failures

        scrollStates = Set(nodes.compactMap { constantProp($0.node, "scrollState")?.stringValue }.map(exact))

        var byLocation: [String: ExploreNode] = [:]
        for entry in nodes { byLocation[entry.location] = entry }
        var groups: [VisibleGroup] = []
        for parent in nodes {
            var order: [Set<String>] = []
            var members: [Set<String>: [(Int, ExploreNode)]] = [:]
            for i in parent.node.children.indices {
                guard let child = byLocation["\(parent.location).children.\(i)"], let visible = child.node.visible, visible.isSwitch() else { continue }
                let paths = visible.readPaths()
                if members[paths] == nil { order.append(paths) }
                members[paths, default: []].append((i, child))
            }
            for paths in order where !paths.isEmpty {
                if let m = members[paths], m.count >= 2 { groups.append(VisibleGroup(parent: parent, members: m)) }
            }
        }
        self.groups = groups

        var free = nodes.filter { freeInputTypes.contains($0.node.type) }.compactMap { entry in
            constantProp(entry.node, "bind")?.stringValue.map { "state.\($0)" }
        }
        if let bind = document.navigation?.search?.bind.description, !bind.isEmpty { free.append(bind) }
        freeInputs = free
    }

    func run() async -> SduiScreenExploreResult {
        let initial = initialSnapshot()
        var seen = Set<[UInt16]>()
        seen.insert(exact(initial.canonicalJSON))
        var queue: [(JsonValue, [Trace])] = [(initial, [])]
        var head = 0
        inspect(initial, [])
        var initialHadOps = false
        while head < queue.count {
            let (snapshot, path) = queue[head]
            head += 1
            // 手数の上限の状態でも手を走らせ、まだ見ていない状態が出たときだけ「打ち切った」とする。
            let atLimit = path.count >= limits.maxDepth
            let ops = operable(snapshot)
            let userOps = lastUserOperable
            if path.isEmpty { initialHadOps = userOps > 0 }
            // 読み込み中は時間がたてば抜けるので、行き止まりとみなさない。
            if userOps == 0, !path.isEmpty, initialHadOps, !isLoading(snapshot) {
                add(SduiScreenExploreFinding(
                    kind: .deadEnd, code: "", location: "body", message: "no node can be operated",
                    steps: path.map(\.step), test: testFor(path, snapshot, ExploreCheck(kind: .deadEnd, code: "", location: "body"))
                ))
            }
            for op in ops {
                // 時間切れ（呼ぶ側の取り消し）で止まれるように、手ごとに確かめる。
                if Task.isCancelled {
                    truncated = true
                    return finish(states: seen.count)
                }
                var pending: [[Int]] = [[]]
                var runs = 0
                while !pending.isEmpty {
                    if runs >= limits.maxRuns {
                        truncated = true
                        truncatedBy.insert(.maxRuns)
                        break
                    }
                    runs += 1
                    let forced = pending.removeFirst()
                    let outcome = await step(snapshot, op, forced)
                    if forced.count < outcome.choices.count {
                        for i in forced.count..<outcome.choices.count {
                            let prefix = outcome.choices[0..<i].map(\.index)
                            // 走らせるのは maxRuns 回までなので、それより多くは積まない。
                            for alt in stride(from: 1, to: outcome.choices[i].arity, by: 1) where pending.count < limits.maxRuns {
                                pending.append(prefix + [alt])
                            }
                        }
                    }
                    if op.free { taint(snapshot, outcome.snapshot) }
                    let key = exact(outcome.snapshot.canonicalJSON)
                    if atLimit {
                        if !seen.contains(key) {
                            truncated = true
                            truncatedBy.insert(.maxDepth)
                        }
                        continue
                    }
                    let next = path + [Trace(op: op, choices: outcome.choices, testCodes: outcome.testCodes, overflow: outcome.overflow)]
                    let earlier = path.reduce(0) { $0 + $1.testCodes.count }
                    for (k, issue) in outcome.issues.enumerated() {
                        addIssue(issue, next, outcome.snapshot, stepIssueAt: earlier + outcome.slots[k])
                    }
                    addNotes(outcome.notes, next, outcome.snapshot)
                    if seen.contains(key) { continue }
                    if seen.count >= limits.maxStates {
                        truncated = true
                        truncatedBy.insert(.maxStates)
                        continue
                    }
                    seen.insert(key)
                    inspect(outcome.snapshot, next)
                    queue.append((outcome.snapshot, next))
                }
            }
        }
        return finish(states: seen.count)
    }

    private func finish(states: Int) -> SduiScreenExploreResult {
        overlaps()
        if !truncated {
            // 打ち切らずに全部たどれたときだけ、どの状態でも押せなかったノードを出す。
            for entry in nodes {
                if entry.inTemplate || everOperable.contains(entry.location) || !isTappable(entry.node) || readsUnexplored(entry)
                    || isFixedDisabled(entry.node) { continue }
                add(SduiScreenExploreFinding(
                    kind: .neverOperable, code: entry.node.id ?? "", location: entry.location,
                    message: "どの状態でも出ていて押せることが無かった", steps: [], test: nil
                ))
            }
        }
        let ordered = findings.enumerated().sorted { a, b in
            let x = a.element, y = b.element
            if x.steps.count != y.steps.count { return x.steps.count < y.steps.count }
            if x.kind != y.kind { return JsonValue.utf16Less(x.kind.rawValue, y.kind.rawValue) }
            if !x.location.utf16.elementsEqual(y.location.utf16) { return JsonValue.utf16Less(x.location, y.location) }
            if !x.code.utf16.elementsEqual(y.code.utf16) { return JsonValue.utf16Less(x.code, y.code) }
            return a.offset < b.offset
        }.map(\.element)
        return SduiScreenExploreResult(
            findings: ordered, states: states, truncated: truncated,
            truncatedBy: SduiScreenExploreResult.Limit.allCases.filter { truncatedBy.contains($0) }, notExplored: skippedInputs.result(),
            returns: returns
        )
    }

    /// 画面の state に given.state を重ね、data は読み込む前の値に given.data を重ねた、初めの Store の値。
    private func initialSnapshot() -> JsonValue {
        var state = document.state.objectValue ?? [:]
        for (key, value) in given?["state"]?.objectValue ?? [:] { state[key] = merge(state[key], value) }
        let store = SduiStore(state: .object(state), env: given?["env"] ?? .object([:]))
        for (source, declared) in document.data { store.setData(SduiDataSourceState(declared).published, for: source) }
        for (source, value) in given?["data"]?.objectValue ?? [:] { store.setData(value, for: source) }
        return store.value(at: JsonPath([]))
    }

    private func merge(_ base: JsonValue?, _ over: JsonValue) -> JsonValue {
        guard case let .object(b)? = base, case let .object(o) = over else { return over }
        var out = b
        for (key, value) in o { out[key] = merge(out[key], value) }
        return .object(out)
    }

    private func restore(_ snapshot: JsonValue, data: JsonValue? = nil) -> SduiStore {
        let store = SduiStore(state: snapshot["state"] ?? .object([:]), env: snapshot["env"] ?? .object([:]))
        for (source, value) in (data ?? snapshot["data"])?.objectValue ?? [:] { store.setData(value, for: source) }
        return store
    }

    /// その状態で起こせるイベント（木の順、同じノードはイベントの名前の UTF-16 の順）。
    private func operable(_ snapshot: JsonValue) -> [Operation] {
        let store = restore(snapshot)
        let scope = store.scope(functions: functions, strings: strings)
        var out: [Operation] = []
        lastUserOperable = 0
        for entry in nodes {
            guard let locals = entry.locals(in: scope, report: nil) else { continue }
            let props = entry.node.propsBinding.evaluate(in: scope.adding(locals), report: nil).objectValue ?? [:]
            // 行を払って出すボタンは disabled を見ない（画面のユニットテストの swipeAction と同じ）。
            let swipes = swipeActions(entry, scope: scope)
            if case .bool(true)? = props["disabled"] {
                if !swipes.isEmpty { lastUserOperable += 1 }
                out.append(contentsOf: swipes)
                continue
            }
            everOperable.insert(entry.location)
            let first = out.count
            let input = ExploreInputs.of(type: entry.node.type, props: props, location: "\(entry.location).props", compared: compared)
            skippedInputs.note(id: entry.node.id, location: entry.location, type: entry.node.type, props: props, input: input)
            if let input {
                // 入力部品は onChange を単独では起こさず、値を入れる手として起こす（入れたのと同じ値なら何も起きないので除く）。
                let current = store.value(at: input.bind)
                for value in input.values where !value.strictlyEquals(current) {
                    out.append(Operation(
                        entry: entry, event: inputEvent, list: entry.node.events["onChange"], locals: locals, value: value, bind: input.bind,
                        free: freeInputTypes.contains(entry.node.type)
                    ))
                }
            }
            for event in utf16Sorted(entry.node.events.keys) {
                if ExploreInputs.inputTypes.contains(entry.node.type), event == "onChange" { continue }
                // 表の onChange は見出しの並べ替えの後に走る。並べ替えは手にしないので、単独でも起こさない（screen-explore.md）。
                if entry.node.type == "table", event == "onChange" { continue }
                // menu を持つノードを押すとメニューが開き、onTap・onLongPress は走らない（screen-tests.md と同じ）。
                if !entry.node.menu.isEmpty, event == "onTap" || event == "onLongPress" { continue }
                // 文字の入力の確定（onSubmit）と欄を離れたとき（onBlur）も、入れた文字から state を書く。
                let free = freeInputTypes.contains(entry.node.type) && (event == "onSubmit" || event == "onBlur")
                if entry.node.type == "swipeCards", swipeEvents.contains(event) {
                    if let op = deckSwipe(entry, event: event, props: props, locals: locals, store: store, snapshot: snapshot) { out.append(op) }
                    continue
                }
                out.append(Operation(entry: entry, event: event, list: entry.node.events[event], locals: locals, free: free))
            }
            // bind のある swipeCards は、払う向きのイベントが無くても払えば番号が進むので、その向きも払う手にする。Kotlin と同じ。
            if entry.node.type == "swipeCards", let bind = props.exactValue(forKey: "bind"), bind != .null {
                for event in swipeEvents where entry.node.events[event] == nil {
                    if let op = deckSwipe(entry, event: event, props: props, locals: locals, store: store, snapshot: snapshot) { out.append(op) }
                }
            }
            // menu の項目を選ぶ手（仕様 13 節）。
            for (i, item) in entry.node.menu.enumerated() {
                out.append(Operation(entry: entry, event: "menu.\(i).onTap", list: item.onTap, locals: locals, pick: i))
            }
            // swipeCards は、払える（残りのカードがある）ときだけ押せるものに数える。Kotlin と同じ。
            let canSwipe = out[first...].contains { $0.deck != nil }
            if isUserOperable(entry.node, canSwipe: canSwipe) || !swipes.isEmpty { lastUserOperable += 1 }
            out.append(contentsOf: swipes)
        }
        // ナビゲーションのバーのボタンと検索欄（いつも出ていて押せる）。
        if let nav = document.navigation {
            for action in nav.actions {
                lastUserOperable += 1
                out.append(Operation(
                    entry: nil, event: "onTap", list: action.onTap, locals: [:], place: "navigation.actions.\(action.index)", placeId: action.id
                ))
            }
            if let search = nav.search {
                lastUserOperable += 1
                let current = store.value(at: search.bind)
                for text in ExploreInputs.texts(compared) {
                    let value = JsonValue.string(text)
                    if value.strictlyEquals(current) { continue }
                    out.append(Operation(
                        entry: nil, event: inputEvent, list: search.onChange, locals: [:], value: value, bind: search.bind, place: searchPlace,
                        free: true
                    ))
                }
                out.append(Operation(entry: nil, event: "onCancel", list: search.onCancel, locals: [:], place: searchPlace))
                out.append(Operation(entry: nil, event: "onSubmit", list: search.onSubmit, locals: [:], place: searchPlace, free: true))
            }
        }
        // データソースの応答（読み込み中・失敗・見本の成功）。今と同じ値になるものは除く。
        for (source, successes) in dataCandidates {
            let current = store.value(at: JsonPath([SduiStore.dataScope, source]))
            let value = current["value"] ?? .null
            let base = current.objectValue ?? [:]
            let failure = JsonValue.object(["message": .string(failureMessage), "data": .null])
            // paging のあるデータソースは、続きの読み込み中・続きの失敗・続きのページも届ける（ExplorePaging、#1502。Kotlin と同じ）。
            let paging = document.data[source]?.paging
            let firsts = successes.map { success in
                paging.map { ExplorePaging.firstPage(base, success, $0) } ?? published(base, "success", success, .null)
            }
            let more = paging.map { ExplorePaging.more(current, successes, $0, failure: failure) } ?? []
            let candidates = [published(base, "loading", value, .null)]
                + (dataFailures[source] ?? [defaultFailure]).map { published(base, "error", value, $0) }
                + firsts + more
            for candidate in candidates where !candidate.strictlyEquals(current) {
                out.append(Operation(entry: nil, event: dataEvent, list: nil, locals: [:], value: candidate, source: source))
            }
        }
        return out
    }

    /// `swipeCards` のいちばん上のカードを `event` の向きに払う手（画面のユニットテストの `swipe` と同じ。仕様 14.4 節）。
    /// いちばん上の番号は `bind`（`SduiSwipeDeck.top`）から、`bind` が無い・読めないなら 0。残りのカードが無ければ `nil`。Kotlin と同じ。
    private func deckSwipe(
        _ entry: ExploreNode, event: String, props: [String: JsonValue], locals: [String: JsonValue], store: SduiStore,
        snapshot: JsonValue
    ) -> Operation? {
        let items = props.exactValue(forKey: "items")?.arrayValue ?? []
        // JsonValue は nil リテラルで .null になるので、null を外すのは Optional.none と書く（`nil` だと .null が残る）。
        let bindValue = props.exactValue(forKey: "bind").flatMap { value -> JsonValue? in value == .null ? Optional.none : value }
        let bindAt = "\(entry.location).props.bind"
        let bind = bindValue?.stringValue.flatMap(JsonPath.init(statePath:)).map { JsonPath([SduiStore.stateScope] + $0.segments) }
        var issues: [SduiIssue] = []
        // 読めない bind は報告して、無いときと同じく扱う（画面のユニットテストの実行器と同じ）。
        if bindValue != nil && bind == nil { issues.append(SduiIssue(.invalidProp, at: bindAt, "cannot read the swipeCards bind")) }
        // bind が無い・読めないなら、探索の状態に持つ払った数から（画面のユニットテストの実行器が中で数えるのと同じ）。Kotlin と同じ。
        var top = snapshot[exploreDecks]?[entry.location]?.numberValue.map { Int($0) } ?? 0
        if let bind {
            let sink = ExploreSink()
            top = SduiSwipeDeck.top(of: store.value(at: bind), count: items.count, location: bindAt, report: { sink.append($0) })
            issues += sink.issues
        }
        guard top < items.count else { return nil }
        var cardLocals = locals
        cardLocals["item"] = items[top]
        cardLocals["index"] = .number(Double(top))
        return Operation(
            entry: entry, event: event, list: entry.node.events[event], locals: cardLocals, value: .number(Double(top + 1)), bind: bind,
            deck: DeckSwipe(issues: issues, bound: bind != nil)
        )
    }

    /// 縦の `list` の行（`template` のルート）の `swipeActions` を押す手（仕様 14.1 節。先頭側 → 末尾側、それぞれ書いた順）。
    /// `list` の `axis` は `list` 自身のスコープで評価し、ボタンは行のスコープ（部品を使う行でも args は入れない）で実行する。Kotlin と同じ。
    private func swipeActions(_ entry: ExploreNode, scope: SduiScope) -> [Operation] {
        // sectionHeader のルートも項目の中として評価するが、払えるのは template のルート（行）だけ。
        guard let actions = entry.node.swipeActions, entry.location.hasSuffix(".template"), entry.path.count >= 2 else { return [] }
        let owner = entry.path[entry.path.count - 2]
        guard owner.type == "list", let ownerLocals = entry.locals(in: scope, report: nil, upTo: entry.path.count - 1) else { return [] }
        let ownerScope = ownerLocals.isEmpty ? scope : scope.adding(ownerLocals)
        if owner.propsBinding.evaluate(in: ownerScope, report: nil)["axis"]?.stringValue == "horizontal" { return [] }
        guard let rowLocals = entry.locals(in: scope, report: nil, ownArgs: false) else { return [] }
        let sides: [(name: String, buttons: [SduiMenuItem])] = [("leading", actions.leading), ("trailing", actions.trailing)]
        return sides.flatMap { side, buttons in
            buttons.enumerated().map { i, button in
                Operation(entry: entry, event: "swipeActions.\(side).\(i).onTap", list: button.onTap, locals: rowLocals, pick: i, side: side)
            }
        }
    }

    /// データソースの値（`data.<名前>` で読める形）。`base` のほかのキーは残す。
    private func published(_ base: [String: JsonValue], _ status: String, _ value: JsonValue, _ error: JsonValue) -> JsonValue {
        var out = base
        out["status"] = .string(status)
        out["value"] = value
        out["error"] = error
        return .object(out)
    }

    private struct StepOutcome {
        let snapshot: JsonValue
        let choices: [Choice]
        let issues: [SduiIssue]
        let notes: [SduiEvaluationNote]
        /// 画面のテストの実行器が同じ手で報告する `code` の列と、`issues` のそれぞれのその中の位置。
        let testCodes: [String]
        let slots: [Int]
        let overflow: Bool
    }

    private func step(_ snapshot: JsonValue, _ op: Operation, _ forced: [Int]) async -> StepOutcome {
        // ノードの data を隠した data は、call の先からも見える（11.1 節。Kotlin と同じ）。
        let nodeData = op.locals[SduiStore.dataScope]
        let store = restore(snapshot, data: nodeData)
        let sink = ExploreSink()
        let chooser = Chooser(forced)
        var runner = SduiActionRunner(
            store: store,
            actions: document.actions,
            handler: ExploreHandler(chooser: chooser, sink: sink, results: results),
            fetcher: ExploreFetcher(chooser: chooser, requests: requests),
            functions: functions,
            report: { sink.append($0) },
            strings: strings,
            // レンダラが受け持つアクションは、走ったものとして続ける（たどる先は画面の外）。
            reload: { _ in .handled() },
            loadMore: { _ in .handled() },
            // 画面のテストの実行器ではレンダラが無いので actionNotHandled の報告になる（テストの expect.issues に入れる）。
            scroll: { _ in sink.appendRendererOnly(); return .handled() },
            swipe: { _, _ in sink.appendRendererOnly(); return .handled() },
            focus: { _ in sink.appendRendererOnly(); return true }
        )
        runner.probe = SduiEvaluationProbe { sink.append($0) }
        if let source = op.source {
            if let value = op.value { store.setData(value, for: source) }
        } else if let deck = op.deck {
            for issue in deck.issues { sink.append(issue) }
            var written = true
            if let bind = op.bind, let value = op.value {
                do {
                    try store.set(value, at: bind)
                } catch {
                    sink.append(SduiIssue(.invalidProp, at: "\(op.at).props.bind", "cannot write the swipeCards index: \(error)"))
                    written = false
                }
            }
            if written, let list = op.list { _ = await runner.run(list, at: "\(op.at).\(op.event)", locals: op.locals) }
        } else if let bind = op.bind {
            let at = op.at
            let bindAt = op.entry != nil ? "\(at).props.bind" : "\(at).bind"
            var written = true
            if let value = op.value {
                do {
                    try store.set(value, at: bind)
                } catch {
                    // 描画の入力欄と同じく、書けないパスには書かずに報告して続ける。
                    sink.append(SduiIssue(.invalidProp, at: bindAt, "cannot write the input: \(error)"))
                    written = false
                }
            }
            if written, let list = op.list { _ = await runner.run(list, at: "\(at).onChange", locals: op.locals) }
        } else if let list = op.list {
            _ = await runner.run(list, at: "\(op.at).\(op.event)", locals: op.locals)
        }
        // 開いた画面が返した値で onResult を走らせる（画面のユニットテストの実行器と同じ順・場所・上限。#1483）。
        var delivered = 0
        while delivered < maxResultsPerStep, let (onResult, result) = sink.takeDelivered() {
            delivered += 1
            _ = await runner.run(onResult, at: "onResult", locals: ["result": result])
        }
        for list in sink.results { resultWritten.formUnion(ExploreResults.stateWrites(list, named: document.actions)) }
        for value in sink.returns where returns.count < SduiScreenExplorer.maxReturns {
            if returnKeys.insert(Array(value.canonicalJSON.utf16)).inserted { returns.append(value) }
        }
        // bind の無い swipeCards は、払った数を探索の状態に持つ（次の手はその次のカードを払う）。Kotlin と同じ。
        var decks = snapshot[exploreDecks]?.objectValue ?? [:]
        if let deck = op.deck, !deck.bound, let entry = op.entry, let value = op.value { decks[entry.location] = value }
        var after = store.value(at: JsonPath([]))
        if nodeData != nil || !decks.isEmpty, var fields = after.objectValue {
            // 重ねたノードの data は探索の状態に残さない（手の中では data は変わらない）。
            if nodeData != nil, let screen = snapshot["data"] { fields[SduiStore.dataScope] = screen }
            if !decks.isEmpty { fields[exploreDecks] = .object(decks) }
            after = .object(fields)
        }
        return StepOutcome(
            snapshot: after, choices: chooser.made, issues: sink.issues, notes: sink.notes,
            testCodes: sink.testCodes, slots: sink.slots, overflow: sink.hasDelivered
        )
    }

    /// たどり着いた状態で、出ているノードの visible・props を評価して、報告と黙って null にしたものを集める。
    private func inspect(_ snapshot: JsonValue, _ path: [Trace]) {
        let sink = ExploreSink()
        let report: SduiIssueReporter = { sink.append($0) }
        let plain = restore(snapshot).scope(functions: functions, strings: strings)
        let scope = plain.probing(SduiEvaluationProbe { sink.append($0) })
        for entry in nodes {
            guard let locals = entry.locals(in: scope, report: report) else { continue }
            _ = entry.node.propsBinding.evaluate(in: scope.adding(locals), report: report)
        }
        for issue in sink.issues { addIssue(issue, path, snapshot, stepIssueAt: nil) }
        addNotes(sink.notes, path, snapshot)
        for group in groups {
            guard let parentLocals = group.parent.locals(in: plain, report: nil) else { continue }
            // 兄弟からは、親に書いた data も見える（親自身からは見えない）。
            let data = group.members.first.flatMap { $0.1.dataVisible(at: $0.1.path.count - 1, in: plain) }
            let here = plain.adding(data.map { parentLocals.merging([SduiStore.dataScope: $0]) { $1 } } ?? parentLocals)
            let shown = group.members.map { member in member.1.node.visible?.evaluate(in: here, report: nil).isTruthy ?? true }
            if shown.filter({ $0 }).count >= 2 { group.samples.append((group.rows.count, path, snapshot)) }
            group.rows.append(shown)
        }
    }

    /// たどった状態の上で、出し分けている兄弟が 2 つ以上同時に出たものを出す（一緒に動く兄弟は 1 つのかたまりにし、いつも出る
    /// かたまりは外し、残りの全部が出るのは「すべて」の選択とみなす）。
    private func overlaps() {
        for group in groups {
            var order: [String] = []
            var byPattern: [String: [Int]] = [:]
            for i in group.members.indices {
                let pattern = group.rows.map { $0[i] ? "1" : "0" }.joined()
                if byPattern[pattern] == nil { order.append(pattern) }
                byPattern[pattern, default: []].append(i)
            }
            let units = order.compactMap { byPattern[$0] }.filter { members in !group.rows.allSatisfy { $0[members[0]] } }
            if units.count < 2 { continue }
            for (row, path, snapshot) in group.samples {
                let shown = units.filter { group.rows[row][$0[0]] }
                if shown.count < 2 || shown.count == units.count { continue }
                let indices = shown.flatMap { $0 }.sorted().map { group.members[$0] }
                let code = indices.map { String($0.0) }.joined(separator: ",")
                let message = "shown together: " + indices.map { $0.1.node.id ?? $0.1.location }.joined(separator: ", ")
                add(SduiScreenExploreFinding(
                    kind: .visibleOverlap, code: code, location: "\(group.parent.location).children", message: message,
                    steps: path.map(\.step),
                    test: testFor(path, snapshot, ExploreCheck(kind: .visibleOverlap, code: code, location: "\(group.parent.location).children"))
                ))
            }
        }
    }

    /// `before` から `after` で変わった `state` の 1 段目のキーを `freeWritten` に足す。
    private func taint(_ before: JsonValue, _ after: JsonValue) {
        let old = before["state"]?.objectValue ?? [:]
        let new = after["state"]?.objectValue ?? [:]
        for key in Set(old.keys).union(new.keys) {
            guard let a = old[key], let b = new[key], a.strictlyEquals(b) else {
                freeWritten.insert("state.\(key)")
                continue
            }
        }
    }

    /// どれかのデータソースが読み込み中か。
    private func isLoading(_ snapshot: JsonValue) -> Bool {
        (snapshot["data"]?.objectValue ?? [:]).values.contains { $0["status"]?.stringValue == "loading" }
    }

    /// 人が押す・入れるノードか（`neverOperable` で見るもの）。
    private func isTappable(_ node: SduiNode) -> Bool {
        ExploreInputs.inputTypes.contains(node.type)
            || userEvents.contains { node.events[$0] != nil && !(!node.menu.isEmpty && $0 != "onSubmit") }
    }

    /// 押せるものに数えるノードか（`deadEnd` で見るもの）。
    /// `swipeCards` は払う向きのイベントを持つかでなく、今払える（`canSwipe`：残りのカードがあり、払う手がある）かで数える。Kotlin と同じ。
    private func isUserOperable(_ node: SduiNode, canSwipe: Bool) -> Bool {
        isTappable(node) || !node.menu.isEmpty || canSwipe
            || otherUserEvents.contains { node.events[$0] != nil && !(node.type == "swipeCards" && swipeEvents.contains($0)) }
    }

    /// `props.disabled` を定数の `true` で書いたノードか。
    private func isFixedDisabled(_ node: SduiNode) -> Bool {
        if case .bool(true)? = constantProp(node, "disabled") { return true }
        return false
    }

    /// 自分か先祖の `visible`・自分の `disabled`・囲む `async` の `source`（描くスロットを決める）・囲む `panel` の `bind` の先が、
    /// たどらない値（`env`・成功の値の候補が無いデータソース・先祖のノードの `data`・自由な入力）を読むか。`bind` が定数の文字でない `panel` の中も確かめない。
    private func readsUnexplored(_ entry: ExploreNode) -> Bool {
        var bindings = entry.path.compactMap(\.visible)
        if case let .object(fields) = entry.node.propsBinding, let disabled = fields["disabled"] { bindings.append(disabled) }
        let sources = entry.path.dropLast().filter { $0.type == "async" }.compactMap { node in
            node.fields.exactValue(forKey: "source")?.stringValue.map { "data.\($0)" }
        }
        let enclosingPanels = entry.path.dropLast().filter { $0.type == "panel" }
        // bind が式（部品の args を通すものなど）の panel は、開く値をたどれたか決められないので確かめない（Kotlin と同じ）。
        if enclosingPanels.contains(where: { constantProp($0, "bind")?.stringValue == nil }) { return true }
        let panels = enclosingPanels.compactMap { node in
            constantProp(node, "bind")?.stringValue.map { "state.\($0)" }
        }
        let paths = bindings.flatMap { $0.readPaths() } + sources + panels
        let nodeData = entry.nodeData.last.map { Array($0.keys) } ?? []
        let unwatched = (dataCandidates.filter { $0.successes.isEmpty }.map(\.source) + nodeData).map { "data.\($0)" }
        let unexplored = unwatched + ["env"] + freeInputs + Array(freeWritten) + Array(resultWritten)
        // Kotlin と同じく正規化せずに比べる（Swift の hasPrefix は文字のまとまりで比べるので、UTF-16 の並びで比べる）。
        func starts(_ s: String, _ prefix: String) -> Bool { s.utf16.starts(with: prefix.utf16) }
        return paths.contains { p in
            unexplored.contains { u in p.utf16.elementsEqual(u.utf16) || starts(p, "\(u).") || starts(p, "\(u)[") || starts(u, "\(p).") }
        }
    }

    /// `stepIssueAt` は手の実行で出た報告（画面のテストの実行器も報告する）の、手順の報告を並べた中の位置。`nil` は描くときの評価で出た報告。
    private func addIssue(_ issue: SduiIssue, _ path: [Trace], _ end: JsonValue, stepIssueAt: Int?) {
        let check = ExploreCheck(kind: .issue, code: issue.code.rawValue, location: issue.location, stepIssueAt: stepIssueAt)
        add(SduiScreenExploreFinding(
            kind: .issue, code: issue.code.rawValue, location: issue.location, message: issue.message,
            steps: path.map(\.step), test: testFor(path, end, check)
        ))
    }

    /// 1 回の評価の印を足す。比べた文字は UTF-16 の順に足す（props・params の中の式を評価する順は実装で違う。Swift の辞書は
    /// 順を持たない）ので、候補の順・上限で残るものが両実装で同じになる。
    private func addNotes(_ notes: [SduiEvaluationNote], _ path: [Trace], _ end: JsonValue) {
        let texts = notes.filter { $0.kind == .comparedText }.sorted { JsonValue.utf16Less($0.detail, $1.detail) }
        for note in texts + notes.filter({ $0.kind != .comparedText }) { addNote(note, path, end) }
    }

    private func addNote(_ note: SduiEvaluationNote, _ path: [Trace], _ end: JsonValue) {
        let kind: SduiScreenExploreFinding.Kind
        switch note.kind {
        case .comparedText:
            if compared.count < ExploreInputs.maxCompared, note.detail.unicodeScalars.count <= ExploreInputs.maxComparedLength,
               !compared.contains(where: { $0.unicodeScalars.elementsEqual(note.detail.unicodeScalars) }) {
                compared.append(note.detail)
            }
            return
        case .undefinedRead:
            // visible・if の条件・disabled の式がパス 1 つだけなら「あれば出す」の書き方なので、無いキーを数えない。
            if note.wholePath, isTruthyPlace(note.location) { return }
            if isProvided(note.detail) { return }
            kind = .undefinedRead
        case .typeMismatch:
            kind = .typeMismatch
        }
        add(SduiScreenExploreFinding(
            kind: kind, code: note.detail, location: note.location, message: "\(note.message) (${\(note.source)})",
            steps: path.map(\.step), test: testFor(path, end, ExploreCheck(kind: kind, code: note.detail, location: note.location))
        ))
    }

    /// 画面の外が入れるキーか：`env` の 1 段目と、`state.<scrollState の名前>`（とその中）。
    private func isProvided(_ path: String) -> Bool {
        let segments = path.unicodeScalars.split(omittingEmptySubsequences: false) { $0 == "." || $0 == "[" }.map { String(String.UnicodeScalarView($0)) }
        if segments.count == 2, segments[0] == "env" { return true }
        return segments.count >= 2 && segments[0] == "state" && scrollStates.contains(exact(segments[1]))
    }

    /// ノードの `visible`・アクションの `condition`（props の中は除く）か、ノードの `props.disabled` の場所か。
    private func isTruthyPlace(_ location: String) -> Bool {
        if location.hasSuffix(".props.disabled") { return true }
        let last = location.split(separator: ".", omittingEmptySubsequences: false).last.map(String.init) ?? location
        return (last == "visible" || last == "condition") && !location.contains(".props.")
    }

    private func add(_ finding: SduiScreenExploreFinding) {
        let key = exact("\(finding.kind.rawValue)\u{0}\(finding.code)\u{0}\(finding.location)")
        if findingKeys.insert(key).inserted { findings.append(finding) }
    }

    /// 手順を画面のユニットテストに書き直す。書けなければ `nil`。
    private func testFor(_ path: [Trace], _ end: JsonValue, _ check: ExploreCheck) -> JsonValue? {
        var steps: [JsonValue] = []
        var actions: [(key: String, answer: JsonValue)] = []
        var fetch: [JsonValue] = []
        // navigate の返事は呼ばれた順の列（開いた画面が返した値。結果なしは handled: null）。Kotlin と同じ。
        var navigate: [JsonValue] = []
        for trace in path {
            let op = trace.op
            if trace.overflow { return nil }
            if let source = op.source {
                steps.append(.object(["data": .object([source: op.value ?? .null])]))
                continue
            }
            guard let entry = op.entry, let id = testIds[entry.location] else { return nil }
            if op.deck != nil {
                let direction = op.event == "onSwipeLeft" ? "left" : "right"
                steps.append(.object(["swipe": .object(["id": .string(id), "direction": .string(direction)])]))
            } else if let pick = op.pick, let side = op.side {
                steps.append(.object(["swipeAction": .object(["id": .string(id), "side": .string(side), "item": .number(Double(pick))])]))
            } else if let pick = op.pick {
                steps.append(.object(["menu": .object(["id": .string(id), "item": .number(Double(pick))])]))
            } else {
                switch op.event {
                case inputEvent: steps.append(.object(["input": .object(["id": .string(id), "value": op.value ?? .null])]))
                case "onTap": steps.append(.object(["tap": .string(id)]))
                default: steps.append(.object(["event": .object(["id": .string(id), "name": .string(op.event)])]))
                }
            }
            for choice in trace.choices {
                if choice.kind == .fetch {
                    fetch.append(choice.fetchAnswer)
                    continue
                }
                if choice.kind == .navigate {
                    navigate.append(choice.answer)
                    continue
                }
                let answer = choice.answer
                if let existing = actions.first(where: { $0.key.unicodeScalars.elementsEqual(choice.key.unicodeScalars) }) {
                    if !existing.answer.strictlyEquals(answer) { return nil }
                } else {
                    actions.append((choice.key, answer))
                }
            }
        }
        var start: [String: JsonValue] = [:]
        for key in ["state", "data", "env"] { if let v = given?[key] { start[key] = v } }
        // 後ろの結果なしは書かない（列が尽きたら書かなかったときと同じ）。
        while let last = navigate.last, last["handled"] == .null { navigate.removeLast() }
        if !navigate.isEmpty { actions.append(("navigate", .array(navigate))) }
        if !actions.isEmpty {
            var table: [String: JsonValue] = [:]
            for (key, answer) in actions {
                // 正規化すると同じになる名前が 2 つあると、テストの表に書き分けられない。
                if table[key] != nil { return nil }
                table[key] = answer
            }
            start["actions"] = .object(table)
        }
        if !fetch.isEmpty { start["fetch"] = .array(fetch) }
        var test: [String: JsonValue] = ["name": .string(check.testName)]
        if !start.isEmpty { test["given"] = .object(start) }
        // 手順を終えた後の state を確かめる（返事の選び方を書き違えて別の枝に進んだら、テストが落ちる）。
        var expect: [String: JsonValue] = ["state": end["state"] ?? .object([:])]
        // 手の実行で出た報告は、実行器が手順で報告する列からその 1 つを除いたものを確かめる（直す前の画面では落ち、直せば通る）。Kotlin と同じ。
        if let at = check.stepIssueAt {
            var reported = path.flatMap(\.testCodes)
            if reported.indices.contains(at) { reported.remove(at: at) }
            expect["issues"] = .array(reported.map { .string($0) })
        }
        steps.append(.object(["expect": .object(expect)]))
        test["steps"] = .array(steps)
        return .object(test)
    }
}

/// 同じ値で出し分けている兄弟の組と、たどった状態ごとの出た・出ない。
@MainActor
private final class VisibleGroup {
    let parent: ExploreNode
    let members: [(Int, ExploreNode)]
    /// 親が出ていた状態ごとの、兄弟の出た・出ない（たどった順）。
    var rows: [[Bool]] = []
    /// 2 つ以上が出た状態（`rows` の添字・手順・状態）。
    var samples: [(Int, [Trace], JsonValue)] = []

    init(parent: ExploreNode, members: [(Int, ExploreNode)]) {
        self.parent = parent
        self.members = members
    }
}

/// ノードの `props` の `key` が定数ならその値。式なら `nil`。
private func constantProp(_ node: SduiNode, _ key: String) -> JsonValue? {
    switch node.propsBinding {
    case let .constant(value): return value[key]
    case let .object(fields):
        if case let .constant(value)? = fields[key] { return value }
        return nil
    default: return nil
    }
}

/// 木の中のノード 1 つ。`path` はルートから自分まで、`viaTemplate` は `path` の各ノードが親の `template`・`sectionHeader` か。
/// 項目の中のノードは、親の `items` の 1 件目を `item`（`index` は 0）として評価する（0 件なら出ていない）。
struct ExploreNode {
    let node: SduiNode
    let location: String
    let path: [SduiNode]
    let viaTemplate: [Bool]
    /// 道のノードごとの、親のどのスロットに入っているか（子・本文なら `nil`）。`async` のスロットを選ぶのに使う。
    let slotKeys: [String?]
    /// 道のノードごとの、そこから見える先祖のノードの `data`（名前 → 読み込む前の値。内側が優先。仕様 11.1 節）。
    let nodeData: [[String: JsonValue]]

    var inTemplate: Bool { viaTemplate.contains(true) }

    /// 囲む `template` の段の数（`sectionHeader` は数えない）。
    var templateDepth: Int { location.split(separator: ".").filter { $0 == "template" }.count }

    /// `sectionHeader` の中か。
    var inSectionHeader: Bool { location.split(separator: ".").contains("sectionHeader") }

    /// 囲む部品の使う側の `id`（`id` の無い使う側は飛ばす）と自分の `id` を `/` でつないだ名前。部品の中でなければ `nil`。Kotlin と同じ。
    var scopedId: String? {
        guard let id = node.id else { return nil }
        let uses = path.dropLast().filter { $0.componentArgs != nil }.compactMap(\.id)
        return uses.isEmpty ? nil : (uses + [id]).joined(separator: "/")
    }

    /// 出ていれば一時スコープ（部品の `args`・項目の `item`・`index`）を、どこかの visible が偽・項目が 0 件なら `nil`。
    /// `upTo` は道の先頭から何個のノードまで見るか、`ownArgs` が偽なら自分（部品を使うノード）の `args` は入れない。Kotlin と同じ。
    func locals(
        in scope: SduiScope, report: SduiIssueReporter?, ownArgs: Bool = true, upTo: Int? = nil
    ) -> [String: JsonValue]? {
        var locals: [String: JsonValue] = [:]
        for (i, n) in path.prefix(upTo ?? path.count).enumerated() {
            if viaTemplate[i], i > 0 {
                let owner = path[i - 1]
                let here = locals.isEmpty ? scope : scope.adding(locals)
                guard let first = owner.propsBinding.evaluate(in: here, report: nil)["items"]?.arrayValue?.first else { return nil }
                locals.merge(["item": first, "index": .number(0)]) { _, new in new }
            }
            // async の中は、今の data.<source> で描くスロット（14.2 節）の中だけが出ている（#1503。Kotlin と同じ）。
            if i > 0, path[i - 1].type == "async", !readsNodeData(async: i - 1),
               let drawn = Self.asyncSlot(path[i - 1], in: scope), slotKeys[i] != drawn { return nil }
            let outside = locals.isEmpty ? scope : scope.adding(locals)
            // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている。#1534。Kotlin と同じ）。
            // bind は部品の args も足したスコープで評価する（レンダラ・画面のテストと同じ）。
            if i > 0, path[i - 1].type == "panel", slotKeys[i] == nil, !Self.panelOpen(path[i - 1], in: outside) { return nil }
            let data = dataVisible(at: i, in: scope)
            if let data { locals[SduiStore.dataScope] = data }
            let here = locals.isEmpty ? scope : scope.adding(locals)
            if let visible = n.visible, !visible.evaluate(in: here, report: report).isTruthy { return nil }
            if ownArgs || i < path.count - 1, let args = n.componentArgs {
                locals = args.locals(in: here, report: report)
                if let data { locals[SduiStore.dataScope] = data }
            }
        }
        return locals
    }

    /// 道の `i` 番目の `async` の `source` が、先祖のノードの `data` の名前か。
    private func readsNodeData(async i: Int) -> Bool {
        guard let source = path[i].fields.exactValue(forKey: "source")?.stringValue else { return false }
        return nodeData[i].exactValue(forKey: source) != nil
    }

    /// 道の `i` 番目のノードから見える `data`。先祖のノードの `data` はたどらないので、読み込む前の値で画面の `data` に重ねる（読んでも
    /// 「無い」にならず、同じ名前の画面の `data` は隠れる）。先祖に `data` が無ければ `nil`（画面の `data` のまま）。Kotlin と同じ。
    func dataVisible(at i: Int, in scope: SduiScope) -> JsonValue? {
        guard !nodeData[i].isEmpty else { return nil }
        var fields = scope.values.exactValue(forKey: SduiStore.dataScope)?.objectValue ?? [:]
        for (name, value) in nodeData[i] {
            // 正規等価な外側のキーを外してから入れる（綴りは内側のものにする）。
            fields.removeValue(forKey: name)
            fields[name] = value
        }
        return .object(fields)
    }

    /// 壊れた入力でも止まる深さ（`SduiScreenTest` と同じ）。
    static let maxDepth = 512

    /// `async` が今描くスロットの名前（`SduiAsyncPhase.of`）。`source` が画面の `data` の名前でない（ノードの `data` はたどらない）
    /// ときは決めない（`nil`。どのスロットも出ているものとして見る）。
    static func asyncSlot(_ node: SduiNode, in scope: SduiScope) -> String? {
        guard let source = node.fields.exactValue(forKey: "source")?.stringValue,
              case let .object(data)? = scope.values.exactValue(forKey: "data"),
              let published = data.exactValue(forKey: source)
        else { return nil }
        return SduiAsyncPhase.of(published).rawValue
    }

    /// `panel` が開いているか（`scope` で評価した props の `bind` の先の `state` が `true`）。
    static func panelOpen(_ node: SduiNode, in scope: SduiScope) -> Bool {
        let props = node.propsBinding.evaluate(in: scope, report: nil).objectValue ?? [:]
        guard let bind = props.exactValue(forKey: "bind")?.stringValue.flatMap(JsonPath.init(statePath:)) else { return false }
        return scope.values.exactValue(forKey: SduiStore.stateScope)?.value(at: bind) == .bool(true)
    }

    /// `provided` は `given.data` に値を書いた、画面の `data` に無い名前（ノードの `data` をその値で描く。重ねて隠さない）。
    static func collect(_ root: SduiNode, provided: Set<String>) -> [ExploreNode] {
        var out: [ExploreNode] = []
        func visit(
            _ node: SduiNode, _ location: String, _ ancestors: [SduiNode], _ via: [Bool], _ slots: [String?], _ data: [[String: JsonValue]], _ depth: Int
        ) {
            if depth > maxDepth { return }
            let path = ancestors + [node]
            out.append(ExploreNode(node: node, location: location, path: path, viaTemplate: via, slotKeys: slots, nodeData: data))
            // 自分の data は子孫からだけ見える。
            var inner = data.last ?? [:]
            for (name, source) in node.data where !provided.contains(name) {
                inner.removeValue(forKey: name)
                inner[name] = SduiDataSourceState(source).published
            }
            for (i, child) in node.children.enumerated() { visit(child, "\(location).children.\(i)", path, via + [false], slots + [nil], data + [inner], depth + 1) }
            // sectionHeader も、かたまりの先頭の項目の item で描くので、項目の中として 1 件目で評価する。
            for key in slotOrder(node) {
                guard let slot = node.slots[key] else { continue }
                visit(slot, "\(location).\(key)", path, via + [key == "template" || key == "sectionHeader"], slots + [key], data + [inner], depth + 1)
            }
        }
        visit(root, "body", [], [false], [nil], [[:]], 0)
        return out
    }

    /// スロットを回す順（キーの UTF-16 の順。Kotlin のパースも同じ順に並べる）。
    private static func slotOrder(_ node: SduiNode) -> [String] {
        utf16Sorted(node.slots.keys)
    }
}

/// 末尾が項目の番号（`[0]`・`[12]`。先頭の 0 は 0 だけ）か。画面のユニットテストの実行器が `id[番号]` と読む形。Kotlin の `INDEX_SUFFIX` と同じ。
private func endsWithIndex(_ name: String) -> Bool {
    let scalars = Array(name.unicodeScalars)
    guard scalars.last == "]", let open = scalars.lastIndex(of: "[") else { return false }
    let digits = scalars[(open + 1)..<(scalars.count - 1)]
    guard !digits.isEmpty, digits.allSatisfy({ $0.value >= 0x30 && $0.value <= 0x39 }) else { return false }
    return digits.count == 1 || digits.first != "0"
}

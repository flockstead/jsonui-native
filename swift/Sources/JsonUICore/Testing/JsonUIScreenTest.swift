import Foundation

/// 画面ドキュメントを描かずに、コアの Store・アクションの実行・式の評価だけで「操作 → 状態・アクション・表示」を確かめる
/// （仕様 `docs/spec/screen-tests.md`、#1066・#1067）。Kotlin の `JsonUIScreenTest` と同じ書式・同じ判定。
///
/// アプリのハンドラ・取得は、テストの `given` に書いた返事を返す偽物に置き換える（ネットワークに出ない）。
@MainActor
public enum JsonUIScreenTest {
    /// テスト（`{name?, given?, steps}`）を 1 つ実行します。
    ///
    /// - Parameters:
    ///   - functions: アプリが登録した式の関数。
    ///   - strings: `t(key, 値…)` が引く文言の表。
    public static func run(
        _ document: JsonUIDocument,
        test: JsonValue,
        functions: JsonUIFunctions = JsonUIFunctions(),
        strings: JsonUIStrings = JsonUIStrings()
    ) async -> JsonUIScreenTestResult {
        guard let fields = test.objectValue else {
            return JsonUIScreenTestResult(name: nil, failures: [JsonUIScreenTestFailure(step: -1, check: .step, target: "", message: "テストはオブジェクトで書く")])
        }
        let name = fields.exactValue(forKey: "name")?.stringValue
        var failures: [JsonUIScreenTestFailure] = []
        func givenError(_ message: String) {
            failures.append(JsonUIScreenTestFailure(step: -1, check: .step, target: "", message: message))
        }
        let given = readGiven(fields.exactValue(forKey: "given"), error: givenError)
        let steps = fields.exactValue(forKey: "steps")?.arrayValue
        if steps == nil { givenError("steps が無い（配列で書く）") }
        for key in utf16Sorted(fields.keys) where !testKeys.contains(where: { same($0, key) }) { givenError("知らないキー \(key)") }
        guard failures.isEmpty, let given, let steps else { return JsonUIScreenTestResult(name: name, failures: failures) }

        let store = JsonUIStore(state: mergeState(document.state, given.state), env: given.env)
        // 画面の data は読み込む前の値（status: idle）から始め、given.data で上書きする（描いたときに出る値と同じ）。
        for (source, declared) in document.data { store.setData(JsonUIDataSourceState(declared).published, for: source) }
        for (source, value) in given.data { store.setData(value, for: source) }
        let issues = IssueSink()
        let calls = CallRecorder()
        let requests = RequestSink()
        let recording = RecordingHandler(calls: calls, responses: given.actions)
        let runner = JsonUIActionRunner(
            store: store,
            actions: document.actions,
            handler: recording,
            fetcher: QueueFetcher(given.fetch, requests: requests),
            functions: functions,
            report: { issues.append($0) },
            strings: strings,
            // reload・loadMore は取得をせず、アプリに渡ったアクションと同じく actions に記録する（#1456）。Kotlin と同じ。
            reload: { source in recording.dataAction("reload", source: source) },
            loadMore: { source in recording.dataAction("loadMore", source: source) }
        )
        let context = ScreenTestContext(
            store: store, runner: runner, nodes: ScreenTestNodeIndex(document.body, navigation: document.navigation), functions: functions, strings: strings, issues: issues
        )
        var seenCalls = 0
        var seenRequests = 0
        for (index, step) in steps.enumerated() {
            func fail(_ check: JsonUIScreenTestFailure.Check, _ target: String, _ message: String) {
                failures.append(JsonUIScreenTestFailure(step: index, check: check, target: target, message: message))
            }
            guard let stepFields = step.objectValue else {
                fail(.step, "", "手順は \(stepKinds.joined(separator: "・")) のどれか 1 つのキーのオブジェクトで書く")
                continue
            }
            let kinds = stepKinds.filter { kind in stepFields.keys.contains { same($0, kind) } }
            guard stepFields.count == 1, kinds.count == 1, let value = stepFields.exactValue(forKey: kinds[0]) else {
                fail(.step, "", "手順は \(stepKinds.joined(separator: "・")) のどれか 1 つのキーのオブジェクトで書く")
                continue
            }
            switch kinds[0] {
            case "tap":
                if let id = value.stringValue { await context.fire(id, event: "onTap", fail: fail) } else { fail(.step, "", "tap はノードの id（文字列）で書く") }
            case "event":
                if let id = value["id"]?.stringValue, let eventName = value["name"]?.stringValue {
                    await context.fire(id, event: eventName, fail: fail)
                } else {
                    fail(.step, "", "event は {id, name} で書く")
                }
            case "input":
                if let id = value["id"]?.stringValue, let input = value["value"] {
                    await context.input(id, value: input, fail: fail)
                } else {
                    fail(.step, "", "input は {id, value} で書く")
                }
            case "swipe":
                let event: String? = switch value["direction"]?.stringValue {
                case "left": "onSwipeLeft"
                case "right": "onSwipeRight"
                default: nil
                }
                if let id = value["id"]?.stringValue, let event {
                    await context.swipe(id, event: event, fail: fail)
                } else {
                    fail(.step, "", "swipe は {id, direction: left か right} で書く")
                }
            case "menu":
                if let id = value["id"]?.stringValue, let item = value["item"].flatMap(Self.itemIndex) {
                    await context.menu(id, item: item, fail: fail)
                } else {
                    fail(.step, "", "menu は {id, item: 0 からの番号} で書く")
                }
            case "swipeAction":
                let side = value["side"]?.stringValue.flatMap { $0 == "leading" || $0 == "trailing" ? $0 : nil }
                if let id = value["id"]?.stringValue, let side, let item = value["item"].flatMap(Self.itemIndex) {
                    await context.swipeAction(id, side: side, item: item, fail: fail)
                } else {
                    fail(.step, "", "swipeAction は {id, side: leading か trailing, item: 0 からの番号} で書く")
                }
            case "data":
                if let data = value.objectValue {
                    for (source, v) in data { store.setData(v, for: source) }
                } else {
                    fail(.step, "", "data はデータソースの名前 → 値 のオブジェクトで書く")
                }
            case "env":
                if case .object = value { store.updateEnv(value) } else { fail(.step, "", "env はオブジェクトで書く") }
            default:
                guard let expect = value.objectValue else {
                    fail(.step, "", "expect はオブジェクトで書く")
                    continue
                }
                (seenCalls, seenRequests) = context.expect(
                    expect, calls: calls.items, requests: requests.items, seen: (seenCalls, seenRequests), fail: fail
                )
            }
            // 開いた画面が返した結果（given.actions の navigate の handled）で、手順の後に onResult を走らせる（#1483）。Kotlin と同じ。
            var delivered = 0
            while !calls.results.isEmpty {
                let (onResult, result) = calls.results.removeFirst()
                delivered += 1
                if delivered > maxResultsPerStep {
                    calls.results.removeAll()
                    fail(.step, "", "onResult の中の navigate が続き、1 つの手順で \(maxResultsPerStep) 回を超えた")
                    break
                }
                await runner.run(onResult, at: resultLocation, locals: ["result": result])
            }
        }
        return JsonUIScreenTestResult(name: name, failures: failures)
    }

    /// `given` の中身。
    private struct Given {
        var state: [String: JsonValue] = [:]
        var data: [String: JsonValue] = [:]
        var env: JsonValue = .object([:])
        var actions: [String: JsonValue] = [:]
        var fetch: [JsonValue] = []
    }

    private static func readGiven(_ value: JsonValue?, error: (String) -> Void) -> Given? {
        guard let value else { return Given() }
        guard let fields = value.objectValue else {
            error("given はオブジェクトで書く")
            return nil
        }
        var ok = true
        for key in utf16Sorted(fields.keys) where !givenKeys.contains(where: { same($0, key) }) {
            error("given に知らないキー \(key)")
            ok = false
        }
        func object(_ key: String) -> [String: JsonValue] {
            guard let v = fields.exactValue(forKey: key) else { return [:] }
            guard let o = v.objectValue else {
                error("given.\(key) はオブジェクトで書く")
                ok = false
                return [:]
            }
            return o
        }
        var given = Given()
        given.state = object("state")
        given.data = object("data")
        given.env = .object(object("env"))
        given.actions = object("actions")
        if let fetch = fields.exactValue(forKey: "fetch") {
            if let list = fetch.arrayValue {
                given.fetch = list
            } else {
                error("given.fetch は配列で書く")
                ok = false
            }
        }
        return ok ? given : nil
    }

    /// 画面の `state` に `given.state` を重ねる。オブジェクトどうしは入れ子まで重ね、ほか（`null` を含む）は置き換える。
    /// 正規等価なキーが既にあれば、その綴りのまま重ねる（`Dictionary` の添字。Store の書き込みと同じ）。
    private static func mergeState(_ base: JsonValue, _ over: [String: JsonValue]) -> JsonValue {
        var out = base.objectValue ?? [:]
        for (key, value) in over { out[key] = merge(out[key], value) }
        return .object(out)
    }

    private static func merge(_ base: JsonValue?, _ over: JsonValue) -> JsonValue {
        guard case let .object(b)? = base, case let .object(o) = over else { return over }
        var out = b
        for (key, value) in o { out[key] = merge(out[key], value) }
        return .object(out)
    }

    private static let testKeys = ["name", "given", "steps"]

    /// 1 つの手順の後に走らせる onResult の数の上限（onResult の中の navigate が結果を返し続けても止まる）。
    private static let maxResultsPerStep = 16

    /// onResult の報告の場所（描画の JsonUIView と同じ）。
    private static let resultLocation = "onResult"
    private static let givenKeys = ["state", "data", "env", "actions", "fetch"]
    /// 手順の `item`（0 以上の整数。32 ビットに収まるもの）。ほかは `nil`。Kotlin と同じ。
    private static func itemIndex(_ value: JsonValue) -> Int? {
        guard case let .number(n) = value, n >= 0, n <= Double(Int32.max), n == n.rounded(.down) else { return nil }
        return Int(n)
    }

    private static let stepKinds = ["tap", "event", "input", "swipe", "menu", "swipeAction", "data", "env", "expect"]
}

/// キーをコードポイントの並びで比べる（Swift の `String` の `==` は正規等価を同じとみなすため。Kotlin と同じ）。
private func same(_ a: String, _ b: String) -> Bool { a.unicodeScalars.elementsEqual(b.unicodeScalars) }

/// UTF-16 の順に並べる（Kotlin の `String` の並びと同じ。失敗の並びを両実装でそろえる）。
private func utf16Sorted<S: Sequence>(_ keys: S) -> [String] where S.Element == String {
    keys.sorted(by: JsonValue.utf16Less)
}

/// 1 つのテストの実行中に使うもの。
@MainActor
private struct ScreenTestContext {
    let store: JsonUIStore
    let runner: JsonUIActionRunner
    let nodes: ScreenTestNodeIndex
    let functions: JsonUIFunctions
    let strings: JsonUIStrings
    let issues: IssueSink
    /// `bind` の無い `swipeCards` の、いちばん上のカードの番号（レンダラの中で持つ番号の代わり）。ノードの場所と項目の番号ごと。
    let decks = DeckIndices()

    func scope() -> JsonUIScope { store.scope(functions: functions, strings: strings) }

    /// `id` の指す先を引く。無い・2 つある・項目の番号が合わないなら `check` の失敗。
    func lookup(_ id: String, check: JsonUIScreenTestFailure.Check, fail: (JsonUIScreenTestFailure.Check, String, String) -> Void) -> ScreenTestTarget? {
        switch nodes.find(id) {
        case let .failed(message):
            fail(check, id, message)
            return nil
        case let .found(target):
            return target
        }
    }

    /// 押せる・イベントを起こせるノードを引く。無い・2 つある・出ていない・押せないなら `fail` に書いて `nil`。バーはいつも押せる。
    private func operable(
        _ id: String, event: String, fail: (JsonUIScreenTestFailure.Check, String, String) -> Void
    ) -> (ScreenTestTarget, [String: JsonValue])? {
        guard let target = lookup(id, check: .step, fail: fail) else { return nil }
        if case let .bar(bar) = target {
            if bar.shown { return (target, [:]) }
            fail(.step, id, "\(id) はバーにあり、バーを出さない画面（bar: hidden）")
            return nil
        }
        guard case let .node(found, indices) = target else { return nil }
        let current = scope()
        guard let locals = found.locals(in: current, indices: indices) else {
            fail(.step, id, "\(id) が出ていない（visible が偽か、番号の項目が無い）")
            return nil
        }
        let props = found.node.propsBinding.evaluate(in: current.adding(locals), report: nil).objectValue ?? [:]
        // 行を払うボタンは行の disabled を見ない（描画と同じ）。
        if props.exactValue(forKey: "disabled") == .bool(true) && event != "swipeAction" {
            fail(.step, id, "\(id) は disabled")
            return nil
        }
        if !found.node.menu.isEmpty && (event == "onTap" || event == "onLongPress") {
            fail(.step, id, "\(id) は menu を持つので押すとメニューが開く（\(event) は走らない）")
            return nil
        }
        return (target, locals)
    }

    func fire(_ id: String, event: String, fail: (JsonUIScreenTestFailure.Check, String, String) -> Void) async {
        guard let operable = operable(id, event: event, fail: fail) else { return }
        let (target, locals) = operable
        let list: JsonUIActionList?
        let location: String
        switch target {
        case let .node(found, _):
            list = found.node.events.exactValue(forKey: event)
            location = found.location
        case let .bar(bar):
            list = bar.events.exactValue(forKey: event)
            location = bar.location
        }
        guard let list else {
            fail(.step, id, "\(id) に \(event) が無い")
            return
        }
        await runner.run(list, at: "\(location).\(event)", locals: locals)
    }

    /// 入力部品に値を入れたのと同じ: 評価した `bind` の先に書き、`onChange` を走らせる（部品ごとの値の変換はしない）。
    func input(_ id: String, value: JsonValue, fail: (JsonUIScreenTestFailure.Check, String, String) -> Void) async {
        guard let operable = operable(id, event: "onChange", fail: fail) else { return }
        let (target, locals) = operable
        let bind: JsonPath?
        let location: String
        let bindAt: String
        let onChange: JsonUIActionList?
        var unselectable: String?
        switch target {
        case let .node(found, _):
            let props = found.node.propsBinding.evaluate(in: scope().adding(locals), report: nil).objectValue ?? [:]
            unselectable = unselectableDate(type: found.node.type, props: props, location: found.location, value: value)
            bind = props.exactValue(forKey: "bind")?.stringValue.flatMap(JsonPath.init(statePath:)).map {
                JsonPath([JsonUIStore.stateScope] + $0.segments)
            }
            location = found.location
            bindAt = "\(found.location).props.bind"
            onChange = found.node.events.exactValue(forKey: "onChange")
        case let .bar(bar):
            // 検索欄の bind は読んだときに `state.` から始まる Store のパスになっている。
            bind = bar.bind
            location = bar.location
            bindAt = "\(bar.location).bind"
            onChange = bar.events.exactValue(forKey: "onChange")
        }
        guard let bind else {
            fail(.step, id, "\(id) に読める bind が無い")
            return
        }
        // 描画で押せない日（calendar の範囲の外・disabledDates、datePicker の min〜max の外）は入らない（#1479）。
        if let unselectable {
            fail(.step, id, "\(id) に \(unselectable) は入れられない（選べない日）")
            return
        }
        do {
            try store.set(value, at: bind)
        } catch {
            // 描画の入力欄と同じく、書けないパス（途中が配列・文字列など）には書かずに報告して続ける。
            issues.append(JsonUIIssue(.invalidProp, at: bindAt, "cannot write the input: \(error)"))
            return
        }
        if let onChange {
            await runner.run(onChange, at: "\(location).onChange", locals: locals)
        }
    }

    /// `swipeCards` のいちばん上のカードを払い切ったのと同じ（仕様 14.4 節）: 番号を `bind`（無ければ実行器の中の番号）から決め、
    /// 次の番号を書いてから、払ったカードの `item`・`index` で `event`（`onSwipeLeft`・`onSwipeRight`）を実行する。
    /// 残りのカードが無ければ手順の失敗。読めない `bind` は報告して実行器の中の番号を使い、書けなければ `invalidProp` を報告して払わなかったことにする。Kotlin と同じ。
    func swipe(_ id: String, event: String, fail: (JsonUIScreenTestFailure.Check, String, String) -> Void) async {
        guard let operable = operable(id, event: event, fail: fail) else { return }
        let (target, locals) = operable
        guard case let .node(found, indices) = target, found.node.type == "swipeCards" else {
            fail(.step, id, "\(id) は swipeCards でない")
            return
        }
        let location = found.location
        let props = found.node.propsBinding.evaluate(in: scope().adding(locals), report: nil).objectValue ?? [:]
        let items = props.exactValue(forKey: "items")?.arrayValue ?? []
        // JsonValue は nil リテラルで .null になるので、null を外すのは Optional.none と書く（`nil` だと .null が残る）。
        let bindValue = props.exactValue(forKey: "bind").flatMap { value -> JsonValue? in value == .null ? Optional.none : value }
        let bindAt = "\(location).props.bind"
        let bind = bindValue?.stringValue.flatMap(JsonPath.init(statePath:)).map { JsonPath([JsonUIStore.stateScope] + $0.segments) }
        // 読めない bind は報告して、無いときと同じく実行器の中の番号で払う（レンダラと同じ）。
        if bindValue != nil && bind == nil { issues.append(JsonUIIssue(.invalidProp, at: bindAt, "cannot read the swipeCards bind")) }
        let deckKey = location + indices.map { "[\($0)]" }.joined()
        let top: Int
        if let bind {
            let sink = issues
            top = JsonUISwipeDeck.top(of: store.value(at: bind), count: items.count, location: bindAt, report: { sink.append($0) })
        } else {
            top = min(max(decks.value(deckKey), 0), items.count)
        }
        if top >= items.count {
            fail(.step, id, "\(id) に残りのカードが無い")
            return
        }
        if let bind {
            do {
                try store.set(.number(Double(top + 1)), at: bind)
            } catch {
                issues.append(JsonUIIssue(.invalidProp, at: bindAt, "cannot write the swipeCards index: \(error)"))
                return
            }
        } else {
            decks.set(deckKey, top + 1)
        }
        guard let list = found.node.events.exactValue(forKey: event) else { return }
        var cardLocals = locals
        cardLocals["item"] = items[top]
        cardLocals["index"] = .number(Double(top))
        await runner.run(list, at: "\(location).\(event)", locals: cardLocals)
    }

    /// `button`・`icon` の `menu`（仕様 13 節）を開いて `item` 番目（読めない項目を飛ばして詰めた番号）の項目を選んだのと同じ。Kotlin と同じ。
    func menu(_ id: String, item: Int, fail: (JsonUIScreenTestFailure.Check, String, String) -> Void) async {
        guard let operable = operable(id, event: "menu", fail: fail) else { return }
        let (target, locals) = operable
        guard case let .node(found, _) = target, !found.node.menu.isEmpty else {
            fail(.step, id, "\(id) に menu が無い")
            return
        }
        let items = found.node.menu
        guard item < items.count else {
            fail(.step, id, "\(id) の menu は \(items.count) 項目で、\(item) 番目が無い")
            return
        }
        await runner.run(items[item].onTap, at: "\(found.location).menu.\(item).onTap", locals: locals)
    }

    /// 一覧の行を払って出したボタン（`swipeActions`、仕様 14.1 節）の `side` 側の `item` 番目を押したのと同じ。
    /// 効くのは縦の `list` の `template` のルート（行）だけで、ほかの所のノードは手順の失敗。Kotlin と同じ。
    func swipeAction(_ id: String, side: String, item: Int, fail: (JsonUIScreenTestFailure.Check, String, String) -> Void) async {
        guard let operable = operable(id, event: "swipeAction", fail: fail) else { return }
        let (target, locals) = operable
        guard case let .node(found, indices) = target, let actions = found.node.swipeActions, found.viaTemplate.last == true,
              found.path.count >= 2, found.path[found.path.count - 2].type == "list",
              found.path[found.path.count - 2].propsBinding.evaluate(
                  // list の axis は list 自身のスコープ（行の item ではなく、list の外の item・部品の args）で評価する（描画と同じ）。
                  in: scope().adding(found.locals(in: scope(), indices: indices, ignoringVisible: true, upTo: found.path.count - 1) ?? [:]),
                  report: nil
              )["axis"]?.stringValue != "horizontal"
        else {
            fail(.step, id, "\(id) は縦の list の行（template のルート）で swipeActions を持つノードでない")
            return
        }
        let buttons = side == "leading" ? actions.leading : actions.trailing
        guard item < buttons.count else {
            fail(.step, id, "\(id) の swipeActions.\(side) は \(buttons.count) 個で、\(item) 番目が無い")
            return
        }
        // 部品を使う行の swipeActions は使う側に書くので、行の item・index のスコープで実行する（部品の args は入れない）。
        let rowLocals = found.locals(in: scope(), indices: indices, ownArgs: false) ?? locals
        await runner.run(buttons[item].onTap, at: "\(found.location).swipeActions.\(side).\(item).onTap", locals: rowLocals)
    }

    /// `expect` を state → visible → hidden → enabled → disabled → text → props → actions → requests → issues の順に確かめ、
    /// 比べ終えたアクション・取得の数を返す。Kotlin と同じ。
    func expect(
        _ expect: [String: JsonValue], calls: [JsonValue], requests: [JsonValue], seen: (calls: Int, requests: Int),
        fail: (JsonUIScreenTestFailure.Check, String, String) -> Void
    ) -> (Int, Int) {
        for key in utf16Sorted(expect.keys) where !Self.expectKeys.contains(where: { same($0, key) }) {
            fail(.step, "", "expect に知らないキー \(key)")
        }
        let current = scope()
        if let want = expect.exactValue(forKey: "state") {
            if case .object = want {
                compare(want, store.value(at: JsonPath([JsonUIStore.stateScope])), path: "state") { fail(.state, $0, $1) }
            } else {
                fail(.step, "", "expect.state はオブジェクトで書く")
            }
        }
        for check in [JsonUIScreenTestFailure.Check.visible, .hidden] {
            guard let ids = expect.exactValue(forKey: check.rawValue) else { continue }
            guard let list = ids.arrayValue?.map(\.stringValue), !list.contains(where: { $0 == nil }) else {
                fail(.step, "", "expect.\(check.rawValue) は id の配列で書く")
                continue
            }
            for id in list.compactMap({ $0 }) {
                guard let target = lookup(id, check: check, fail: fail) else { continue }
                let shown: Bool
                switch target {
                case let .node(found, indices): shown = found.locals(in: current, indices: indices) != nil
                case let .bar(bar): shown = bar.shown
                }
                if check == .visible && !shown { fail(check, id, "\(id) が出ていない") }
                if check == .hidden && shown { fail(check, id, "\(id) が出ている") }
            }
        }
        for check in [JsonUIScreenTestFailure.Check.enabled, .disabled] {
            guard let ids = expect.exactValue(forKey: check.rawValue) else { continue }
            guard let list = ids.arrayValue?.map(\.stringValue), !list.contains(where: { $0 == nil }) else {
                fail(.step, "", "expect.\(check.rawValue) は id の配列で書く")
                continue
            }
            for id in list.compactMap({ $0 }) {
                guard let target = lookup(id, check: check, fail: fail) else { continue }
                // バーのボタン・検索欄は disabled を持たない。出ていないノードも props を評価して見る（text と同じ）。
                var disabled = false
                if case let .node(found, indices) = target {
                    guard let locals = found.locals(in: current, indices: indices)
                        ?? found.locals(in: current, indices: indices, ignoringVisible: true)
                    else {
                        fail(check, id, "\(id) の項目が無い")
                        continue
                    }
                    let props = found.node.propsBinding.evaluate(in: current.adding(locals), report: nil).objectValue ?? [:]
                    disabled = props.exactValue(forKey: "disabled") == .bool(true)
                }
                if check == .enabled && disabled { fail(check, id, "\(id) は disabled") }
                if check == .disabled && !disabled { fail(check, id, "\(id) は disabled でない") }
            }
        }
        if let texts = expect.exactValue(forKey: "text") {
            if let map = texts.objectValue {
                for id in utf16Sorted(map.keys) {
                    guard let target = lookup(id, check: .text, fail: fail), let want = map.exactValue(forKey: id) else { continue }
                    var actual: JsonValue
                    switch target {
                    case let .node(found, indices):
                        guard let locals = found.locals(in: current, indices: indices)
                            ?? found.locals(in: current, indices: indices, ignoringVisible: true)
                        else {
                            fail(.text, id, "\(id) の項目が無い")
                            continue
                        }
                        let props = found.node.propsBinding.evaluate(in: current.adding(locals), report: nil).objectValue ?? [:]
                        actual = Self.textKeys.lazy.compactMap { props.exactValue(forKey: $0) }.first ?? .null
                    case let .bar(bar):
                        // バーのボタンは文字（label）、検索欄は入っている文字（bind の値）。
                        actual = bar.label?.evaluate(in: current, report: nil) ?? bar.bind.map { store.value(at: $0) } ?? .null
                    }
                    // 描くときと同じく、数値・bool は `${}` の埋め込みと同じ文字にして比べる（`"${state.qty}"` は `"1"` と出る）。
                    switch actual {
                    case .number, .bool: actual = .string(JsonUITemplate.embed(actual))
                    default: break
                    }
                    if !actual.strictlyEquals(want) { fail(.text, id, "\(id) の文字は \(want.canonicalJSON) のはずが \(actual.canonicalJSON)") }
                }
            } else {
                fail(.step, "", "expect.text は id → 文字 のオブジェクトで書く")
            }
        }
        if let value = expect.exactValue(forKey: "props") {
            if let map = value.objectValue, !map.values.contains(where: { $0.objectValue == nil }) {
                for id in utf16Sorted(map.keys) {
                    guard let target = lookup(id, check: .props, fail: fail), let want = map.exactValue(forKey: id) else { continue }
                    guard case let .node(found, indices) = target else {
                        fail(.props, id, "\(id) はナビゲーションのバーのボタン・検索欄で、props を比べられない（text で確かめる）")
                        continue
                    }
                    // text と同じく、出ていないノードも評価して比べる。値は評価したまま（文字にしない）で部分一致。
                    guard let locals = found.locals(in: current, indices: indices)
                        ?? found.locals(in: current, indices: indices, ignoringVisible: true)
                    else {
                        fail(.props, id, "\(id) の項目が無い")
                        continue
                    }
                    let props = found.node.propsBinding.evaluate(in: current.adding(locals), report: nil).objectValue ?? [:]
                    compare(want, .object(props), path: id) { fail(.props, $0, $1) }
                }
            } else {
                fail(.step, "", "expect.props は id → props のオブジェクトで書く")
            }
        }
        var seenCalls = seen.calls
        var seenRequests = seen.requests
        if let value = expect.exactValue(forKey: "actions") {
            if let want = value.arrayValue {
                let got = Array(calls.dropFirst(seenCalls))
                if want.count != got.count || want.indices.contains(where: { !contains(got[$0], want[$0]) }) {
                    fail(.actions, "", "アクションは \(JsonValue.array(want).canonicalJSON) のはずが \(JsonValue.array(got).canonicalJSON)")
                }
                seenCalls = calls.count
            } else {
                fail(.step, "", "expect.actions は配列で書く")
            }
        }
        if let value = expect.exactValue(forKey: "requests") {
            if let want = value.arrayValue {
                let got = Array(requests.dropFirst(seenRequests))
                if want.count != got.count || want.indices.contains(where: { !contains(got[$0], want[$0]) }) {
                    fail(.requests, "", "取得は \(JsonValue.array(want).canonicalJSON) のはずが \(JsonValue.array(got).canonicalJSON)")
                }
                seenRequests = requests.count
            } else {
                fail(.step, "", "expect.requests は配列で書く")
            }
        }
        if let value = expect.exactValue(forKey: "issues") {
            if let want = value.arrayValue?.map(\.stringValue), !want.contains(where: { $0 == nil }) {
                let got = issues.items.map(\.code.rawValue)
                if !want.compactMap({ $0 }).elementsEqual(got, by: same) { fail(.issues, "", "報告は \(want.compactMap { $0 }) のはずが \(got)") }
            } else {
                fail(.step, "", "expect.issues は報告の種類の配列で書く")
            }
        }
        return (seenCalls, seenRequests)
    }

    /// `want` のキーが `actual` にすべてあり同じか（オブジェクトは入れ子まで部分一致、無いキーは `null`、ほかは同じ値）。キーは UTF-16 の順に見る。
    private func compare(_ want: JsonValue, _ actual: JsonValue, path: String, fail: (String, String) -> Void) {
        if case let .object(w) = want, case let .object(a) = actual {
            for key in utf16Sorted(w.keys) {
                guard let value = w.exactValue(forKey: key) else { continue }
                compare(value, a.exactValue(forKey: key) ?? .null, path: "\(path).\(key)", fail: fail)
            }
        } else if !actual.strictlyEquals(want) {
            fail(path, "\(path) は \(want.canonicalJSON) のはずが \(actual.canonicalJSON)")
        }
    }

    private func contains(_ actual: JsonValue, _ want: JsonValue) -> Bool {
        if case let .object(w) = want, case let .object(a) = actual {
            return w.allSatisfy { key, value in contains(a.exactValue(forKey: key) ?? .null, value) }
        }
        return actual.strictlyEquals(want)
    }

    private static let expectKeys = ["state", "visible", "hidden", "enabled", "disabled", "text", "props", "actions", "requests", "issues"]
    /// 文字として比べる `props` のキー（`text` の `text`、`button` の `title`、`toggle` などの `label`）。
    private static let textKeys = ["text", "title", "label"]
}

/// テストが指す先（仕様 `docs/spec/screen-tests.md` の「ノードの指し方」）。本文のノード（項目の中なら外側から順の項目の番号付き）か、
/// ナビゲーションのバーのボタン・検索欄。Kotlin の `Target` と同じ。
private enum ScreenTestTarget {
    case node(ScreenTestFoundNode, indices: [Int])
    case bar(ScreenTestBarTarget)
}

/// バーは、`navigation.bar` が `hidden` でなければいつも出ていて押せる（`shown`）。`events` はボタンの `onTap`、
/// 検索欄の `onChange`・`onSubmit`・`onCancel`。
private struct ScreenTestBarTarget {
    let location: String
    let events: [String: JsonUIActionList]
    let bind: JsonPath?
    let label: JsonUIBinding?
    let shown: Bool
}

/// 木の中のノードと、その場所・ルートからの道（ルートから自分まで）。`viaSlot` は `path` の各ノードを親のどのスロットから辿ったか
/// （子・ルートは `nil`）。
private struct ScreenTestFoundNode {
    let node: JsonUINode
    let location: String
    let path: [JsonUINode]
    let viaSlot: [String?]

    /// `path` の各ノードが親の `template` か。
    var viaTemplate: [Bool] { viaSlot.map { $0 == "template" } }

    /// 自分を囲む項目（`template`）の段の数。
    var templateDepth: Int { viaTemplate.filter { $0 }.count }

    /// ルートから自分まで `visible` を見て、出ていれば自分の中の一時スコープ（部品の `args`、項目の `item`・`index`）を返す。どこかが偽なら `nil`。
    /// 描画と同じく、`async` のスロットは `data.<source>` で選ばれたものだけ、並び（`list`・`grid`・`pager`・`swipeCards`）の `empty` は
    /// 項目が無いとき（`swipeCards` は `bind` の番号で払い終えたときも）だけ、`panel` の中身は `bind` が `true` の間だけ出ているとみなす
    /// （`ignoringVisible` では見ない）。Kotlin と同じ。
    /// 部品を使うノードは、`visible` を使う側のスコープで見てから、中を `args` だけのスコープにする（描画と同じ。仕様 1.6 節）。
    /// 項目の中では、持ち主の `items` の `indices` 番目（外側から順）を `item` にする。`items` が配列でない・番号の項目が無いなら
    /// （`ignoringVisible` でも）`nil`。
    /// `upTo` は道の先頭から何個のノードまで見るか（行の持ち主の list のスコープを取るときは、行の手前まで）。Kotlin と同じ。
    func locals(
        in scope: JsonUIScope, indices: [Int], ignoringVisible: Bool = false, ownArgs: Bool = true, upTo: Int? = nil
    ) -> [String: JsonValue]? {
        var locals: [String: JsonValue] = [:]
        var level = 0
        let viaTemplate = viaTemplate
        for (i, n) in path.prefix(upTo ?? path.count).enumerated() {
            if viaTemplate[i] {
                let owner = path[i - 1]
                let here = locals.isEmpty ? scope : scope.adding(locals)
                guard level < indices.count else { return nil }
                let index = indices[level]
                level += 1
                let items = owner.propsBinding.evaluate(in: here, report: nil)["items"]?.arrayValue ?? []
                guard index < items.count else { return nil }
                locals["item"] = items[index]
                locals["index"] = .number(Double(index))
            }
            let here = locals.isEmpty ? scope : scope.adding(locals)
            if !ignoringVisible, i > 0, !Self.slotShown(owner: path[i - 1], slot: viaSlot[i], in: here) { return nil }
            if !ignoringVisible, let visible = n.visible, !visible.evaluate(in: here, report: nil).isTruthy { return nil }
            // ownArgs が偽なら、自分（部品を使うノード）の args は入れない（使う側に書いた swipeActions は使う側のスコープで評価する）。
            if ownArgs || i < path.count - 1, let args = n.componentArgs { locals = args.locals(in: here, report: nil) }
        }
        return locals
    }

    private static let asyncSlots: Set<String> = ["content", "loading", "error"]
    private static let collections: Set<String> = ["list", "grid", "pager", "swipeCards"]

    /// 親 `owner` のスロット `slot`（子なら `nil`）が今描かれているか（`async` の選ぶスロット、並びの `empty`、`panel` の中身）。
    /// ほかの子・スロットはいつも描かれている。Kotlin と同じ。
    private static func slotShown(owner: JsonUINode, slot: String?, in scope: JsonUIScope) -> Bool {
        guard let slot else {
            // panel の中身は bind が true の間だけ描く（13 節。null・bool 以外は閉じている）。
            guard owner.type == "panel" else { return true }
            let props = owner.propsBinding.evaluate(in: scope, report: nil).objectValue ?? [:]
            guard let bind = props.exactValue(forKey: "bind")?.stringValue.flatMap(JsonPath.init(statePath:)) else { return false }
            return scope.values[JsonUIStore.stateScope]?.value(at: bind) == .bool(true)
        }
        if owner.type == "async", asyncSlots.contains(slot) {
            let source = owner.fields.exactValue(forKey: "source")?.stringValue
            let published = source.flatMap { scope.values[JsonUIStore.dataScope]?.objectValue?.exactValue(forKey: $0) }
            return JsonUIAsyncPhase.of(published).rawValue == slot
        }
        if collections.contains(owner.type), slot == "empty" {
            let props = owner.propsBinding.evaluate(in: scope, report: nil).objectValue ?? [:]
            let count = props.exactValue(forKey: "items")?.arrayValue?.count ?? 0
            if count == 0 { return true }
            // swipeCards は bind の番号が項目の数に届けば払い終え（14.4 節）。bind の無い払い終えは実行器の中の番号なので見ない。
            guard owner.type == "swipeCards", let bind = props.exactValue(forKey: "bind")?.stringValue.flatMap(JsonPath.init(statePath:)) else {
                return false
            }
            let value = scope.values[JsonUIStore.stateScope]?.value(at: bind) ?? .null
            return JsonUISwipeDeck.top(of: value, count: count, location: "", report: nil) >= count
        }
        return true
    }
}

/// `id` で指す先を引く。本文のノードと、ナビゲーションのバー（ボタンの `id`・検索欄の `navigation.search`）。
/// id はコードポイントの並びで比べる（正規化しない）。
private struct ScreenTestNodeIndex {
    enum Hit {
        case found(ScreenTestTarget)
        case failed(String)
    }

    private enum Entry {
        case node(ScreenTestFoundNode)
        case bar(ScreenTestBarTarget)
        case duplicate
    }

    /// 検索欄を指す id。
    static let search = "navigation.search"
    /// 部品の使う側の `id` と中の `id` をつなぐ文字。
    private static let scope = "/"
    /// 壊れた入力でも止まる深さ（パースの入れ子の上限と同じ桁）。
    private static let maxDepth = 512
    private var byId: [[Unicode.Scalar]: Entry] = [:]

    init(_ root: JsonUINode, navigation: JsonUINavigation?) {
        visit(root, location: "body", ancestors: [], via: [nil], uses: [], depth: 0)
        // `bar: hidden` の画面はバーを描かない（仕様 1.4 節）ので、ボタン・検索欄は出ていないとみなす。
        let shown = navigation?.bar != .hidden
        for action in navigation?.actions ?? [] {
            add(action.id, .bar(ScreenTestBarTarget(
                location: "navigation.actions.\(action.index)", events: ["onTap": action.onTap], bind: nil, label: action.label, shown: shown
            )))
        }
        if let search = navigation?.search {
            let events = ["onChange": search.onChange, "onSubmit": search.onSubmit, "onCancel": search.onCancel]
            add(Self.search, .bar(ScreenTestBarTarget(location: Self.search, events: events, bind: search.bind, label: nil, shown: shown)))
        }
    }

    /// 同じ id が 2 つ以上あれば指せない（項目の中も外も、バーも同じ）。
    private mutating func add(_ id: String, _ entry: Entry) {
        let key = Array(id.unicodeScalars)
        byId[key] = byId[key] == nil ? entry : .duplicate
    }

    /// `uses` は自分を囲む部品の使う側（`componentArgs` を持つノード）の `id` を外側から順に（`id` の無い使う側は飛ばす）。
    /// 部品の中のノードは、そのままの `id` と、`uses` と自分の `id` を `/` でつないだ名前の両方で引ける（同じ部品を 2 回使う画面のため）。Kotlin と同じ。
    private mutating func visit(_ node: JsonUINode, location: String, ancestors: [JsonUINode], via: [String?], uses: [String], depth: Int) {
        if depth > Self.maxDepth { return }
        let path = ancestors + [node]
        if let id = node.id {
            let found = ScreenTestFoundNode(node: node, location: location, path: path, viaSlot: via)
            add(id, .node(found))
            if !uses.isEmpty { add((uses + [id]).joined(separator: Self.scope), .node(found)) }
        }
        var inner = uses
        if node.componentArgs != nil, let id = node.id { inner.append(id) }
        for (i, child) in node.children.enumerated() {
            visit(child, location: "\(location).children.\(i)", ancestors: path, via: via + [nil], uses: inner, depth: depth + 1)
        }
        // スロットの順は場所に効かない（id ごとに引くだけ）が、決まった順で回す。
        for key in utf16Sorted(node.slots.keys) {
            guard let slot = node.slots[key] else { continue }
            visit(slot, location: "\(location).\(key)", ancestors: path, via: via + [key], uses: inner, depth: depth + 1)
        }
    }

    /// `target` を引く。そのままの id が無ければ、末尾の `[番号]`（項目の番号。入れ子なら外側から `[i][j]`）を外した id の
    /// 項目の中のノードとして引く。番号の数は、そのノードを囲む項目の段の数と同じでなければならない。Kotlin と同じ。
    func find(_ target: String) -> Hit {
        switch byId[Array(target.unicodeScalars)] {
        case .duplicate?:
            return .failed("id が \(target) のものが 2 つ以上ある")
        case let .node(found)?:
            if found.templateDepth == 0 { return .found(.node(found, indices: [])) }
            let hint = String(repeating: "[0]", count: found.templateDepth)
            return .failed("\(target) は項目（template）の中にある。\(target)\(hint) のように項目の番号を付けて指す")
        case let .bar(bar)?:
            return .found(.bar(bar))
        case nil:
            break
        }
        guard let split = Self.splitIndices(target) else { return .failed(missing(target, target)) }
        let (base, indices) = split
        switch byId[Array(base.unicodeScalars)] {
        case nil:
            return .failed(missing(target, base))
        case .duplicate?:
            return .failed("id が \(base) のものが 2 つ以上ある")
        case let .node(found)? where found.templateDepth == indices.count:
            return .found(.node(found, indices: indices))
        case let .node(found)?:
            return .failed("\(base) を囲む項目は \(found.templateDepth) 段で、番号の数 \(indices.count) と合わない")
        case .bar?:
            return .failed("\(base) を囲む項目は 0 段で、番号の数 \(indices.count) と合わない")
        }
    }

    /// 無い id の報告。近い id を 3 つまで添える（#1405。TS・Kotlin の実行器と同じ）。
    private func missing(_ target: String, _ base: String) -> String {
        let near = screenTestNearIds(base, byId.keys.map { String(String.UnicodeScalarView($0)) })
        return "id が \(target) のものが無い" + (near.isEmpty ? "" : "（近い id: \(near.joined(separator: "・"))）")
    }


    /// 末尾の `[番号]` の並び（`0` か、0 で始まらない数字）を外す。無ければ `nil`。
    /// Kotlin の Int（32 ビット）に収まらない番号は、どの items にも無い項目（出ていない）として `Int32.max` にする（Kotlin と同じ）。
    private static func splitIndices(_ target: String) -> (String, [Int])? {
        var scalars = Array(target.unicodeScalars)
        var indices: [Int] = []
        var found = false
        while scalars.last == "]" {
            guard let open = scalars.lastIndex(of: "[") else { break }
            let digits = scalars[(open + 1)..<(scalars.count - 1)]
            guard !digits.isEmpty, digits.allSatisfy({ ("0"..."9").contains($0) }), digits.count == 1 || digits.first != "0" else { break }
            let number = Int32(String(String.UnicodeScalarView(digits))).map(Int.init) ?? Int(Int32.max)
            indices.insert(number, at: 0)
            scalars.removeSubrange(open...)
            found = true
        }
        guard found else { return nil }
        return (String(String.UnicodeScalarView(scalars)), indices)
    }
}

/// 無い id [target] に近い id を 3 つまで、辞書の順（UTF-16 の並び）に返す。近いのは、`/` の前の頭（部品を使う側の id）と
/// 同じもの、最後の区切りが同じもの、小文字にしてコードポイントで 2 つ以内の書き換えで同じになるもの。Kotlin・TS と同じ。
func screenTestNearIds(_ target: String, _ ids: [String]) -> [String] {
    let same = { (a: String, b: String) in a.unicodeScalars.elementsEqual(b.unicodeScalars) }
    let parts = target.components(separatedBy: "/")
    let head = parts.first ?? target
    let last = parts.last ?? target
    let lower = Array(target.lowercased().unicodeScalars)
    var seen = Set<[UInt16]>()
    let picked = ids.filter { id in
        guard seen.insert(Array(id.utf16)).inserted, !same(id, target) else { return false }
        return same(id, head) || same(id.components(separatedBy: "/").last ?? id, last)
            || screenTestEditDistance(Array(id.lowercased().unicodeScalars), lower) <= 2
    }
    return Array(picked.sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }.prefix(3))
}

/// コードポイントの並びの編集の距離（長さが 3 以上違えば 3）。
private func screenTestEditDistance(_ a: [Unicode.Scalar], _ b: [Unicode.Scalar]) -> Int {
    if abs(a.count - b.count) > 2 { return 3 }
    var row = Array(0...b.count)
    for i in stride(from: 1, through: a.count, by: 1) {
        var next = [i] + Array(repeating: 0, count: b.count)
        for j in stride(from: 1, through: b.count, by: 1) {
            next[j] = min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1))
        }
        row = next
    }
    return row[b.count]
}

/// `bind` の無い `swipeCards` の番号を、テストの間だけ持つ。
private final class DeckIndices {
    private var stored: [String: Int] = [:]

    func value(_ key: String) -> Int { stored[key] ?? 0 }

    func set(_ key: String, _ value: Int) { stored[key] = value }
}

/// 実行中に出た報告を集める（報告の関数は `@Sendable` なので、ロックで守った参照型にする）。
private final class IssueSink: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: [JsonUIIssue] = []

    var items: [JsonUIIssue] {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }

    func append(_ issue: JsonUIIssue) {
        lock.lock()
        stored.append(issue)
        lock.unlock()
    }
}

/// アプリに渡ったアクションの記録。
@MainActor
private final class CallRecorder {
    var items: [JsonValue] = []
    /// `given.actions` のキー（UTF-16 の並び）→ 配列の返事を使った数。
    var used: [[UInt16]: Int] = [:]
    /// 開いた画面が返した結果を待つ `onResult` と、その値（手順の後に順に走らせる）。
    var results: [(JsonUIActionList, JsonValue)] = []
}

/// アプリに渡ったアクションを記録し、`given.actions` の返事を返すハンドラ。返事が配列なら、同じキーのアクションが来るたびに順に使い、
/// 尽きたら書かなかったときと同じにする（#1375）。Kotlin と同じ。
private struct RecordingHandler: JsonUIActionHandler {
    let calls: CallRecorder
    let responses: [String: JsonValue]

    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        var call: [String: JsonValue] = ["type": .string(action.typeName)]
        for (key, value) in Self.describe(action).objectValue ?? [:] { call[key] = value }
        calls.items.append(.object(call))
        var key = action.typeName
        if case let .custom(name, _, _, _) = action { key = "custom:\(name)" }
        if case .alert = action { return answer(key, unwritten: .notHandled) }
        let reply = answer(key, unwritten: .handled())
        // navigate の handled の値（null でないもの）は、開いた画面が back の result で返した値とみなす。root は onResult を走らせない（仕様 1.5 節）。
        if case let .navigate(_, _, presentation, onResult) = action, presentation != .root,
           !(onResult.steps.isEmpty && onResult.finally.isEmpty),
           case let .handled(result) = reply, result != .null {
            calls.results.append((onResult, result))
        }
        return reply
    }

    /// `reload`・`loadMore` を `{type, source}` で記録し、`given.actions` の同じ `type` の返事を返す（書かなければ成功）。
    /// 取得はしないので、データソースの値は変わらない（読み直した後の様子は `data` の手順で書く）。Kotlin と同じ。
    @MainActor
    func dataAction(_ type: String, source: String) -> JsonUIActionResult {
        calls.items.append(.object(["type": .string(type), "source": .string(source)]))
        return answer(type, unwritten: .handled())
    }

    /// `key` の返事（配列なら次の 1 つ）。書いていない・尽きたら `unwritten`。Kotlin と同じ。
    @MainActor
    private func answer(_ key: String, unwritten: JsonUIActionResult) -> JsonUIActionResult {
        var response = responses.exactValue(forKey: key)
        if case let .array(list)? = response {
            let n = calls.used[Array(key.utf16), default: 0]
            calls.used[Array(key.utf16)] = n + 1
            // JsonValue は nil リテラルで .null になるので、尽きたら Optional の none にする（書かなかったときと同じ）。
            if n < list.count { response = list[n] } else { response = Optional<JsonValue>.none }
        }
        guard let response else { return unwritten }
        if let handled = response["handled"] { return .handled(handled) }
        if let message = response["failed"]?.stringValue { return .failed(JsonUIError(message, data: response["data"] ?? .null)) }
        return .notHandled
    }

    /// 評価し終えたアクションの中身（共有の表 `schema/samples/actions` の calls と同じ形。テストの `ScriptedHandler.describe` と同じだが onResult の数は書かない）。Kotlin と同じ。
    static func describe(_ action: JsonUIAction) -> JsonValue {
        switch action {
        case let .navigate(route, params, presentation, _):
            var fields: [String: JsonValue] = ["route": route, "params": params, "presentation": .string(presentation.rawValue)]
            if case let .sheet(sheet) = presentation { fields["detents"] = .array(sheet.detents.map { .string($0.rawValue) }) }
            if presentation.transition != .standard { fields["transition"] = .string(presentation.transition.rawValue) }
            return .object(fields)
        case let .openURL(url): return ["url": url]
        case let .back(result): return result.map { ["result": $0] } ?? [:]
        case let .track(name, params): return ["name": name, "params": params]
        case let .custom(name, params, _, _): return ["name": .string(name), "params": params]
        case let .alert(title, message, buttons, style):
            var fields: [String: JsonValue] = [
                "title": title, "message": message,
                "buttons": .array(buttons.map { ["label": $0.label, "role": .string($0.role.rawValue)] }),
            ]
            if style != .alert { fields["style"] = .string(style.rawValue) }
            return .object(fields)
        case let .toast(message): return ["message": message]
        case let .share(text, url): return ["text": text, "url": url]
        case let .copy(text): return ["text": text]
        case let .haptic(style): return ["style": .string(style.rawValue)]
        case let .unknown(_, params):
            if case .object = params { return params }
            return [:]
        default: return [:]
        }
    }
}

/// 取得に渡された中身を集める（取得は actor の中から呼ぶので、ロックで守った参照型にする）。
private final class RequestSink: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: [JsonValue] = []

    var items: [JsonValue] {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }

    func append(_ request: JsonValue) {
        lock.lock()
        stored.append(request)
        lock.unlock()
    }
}

/// `given.fetch` の返事（`{ok: 値}` / `{fail: 文言, data?}`）を順に返す取得。尽きたら失敗。渡された中身は `requests` に残す。
private actor QueueFetcher: JsonUIDataFetcher {
    private var queue: [JsonValue]
    private let requests: RequestSink

    init(_ responses: [JsonValue], requests: RequestSink) {
        queue = responses
        self.requests = requests
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        requests.append(request)
        guard !queue.isEmpty else { throw JsonUIError("given.fetch に返事が残っていない") }
        let response = queue.removeFirst()
        if let ok = response["ok"] { return ok }
        throw JsonUIError(response["fail"]?.stringValue ?? "", data: response["data"] ?? .null)
    }
}

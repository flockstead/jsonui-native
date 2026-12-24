#if canImport(SwiftUI)
import Foundation
import SwiftUI
import XCTest
@testable import SduiNative
@testable import SduiNativeCore

/// SwiftUI のレンダラのテスト。macOS（CI）で回る。描いた結果の見た目は比べず、
/// 写し方の対応・イベントの実行・見本を描いても落ちないことを確かめる。
@MainActor
final class SduiRendererTests: XCTestCase {
    func testFontWeightMapsEveryHundred() {
        let expected: [(Int, Font.Weight)] = [
            (100, .ultraLight), (200, .thin), (300, .light), (400, .regular), (500, .medium),
            (600, .semibold), (700, .bold), (800, .heavy), (900, .black),
        ]
        for (value, weight) in expected {
            XCTAssertEqual(SduiTextStyle.weight(value), weight, "\(value)")
        }
    }

    /// 指定なしの文字は 17（環境のフォントに頼らない）。
    func testDefaultFontIsSeventeen() {
        XCTAssertEqual(SduiTextStyle().font, Font.system(size: 17))
        var style = SduiTextStyle()
        style.fontSize = 20
        XCTAssertEqual(style.font, Font.system(size: 20))
    }

    /// 大きさ（指定が無ければ 17）は利用者の文字の大きさの設定に合わせて拡大する。
    func testFontSizeIsScaled() {
        var scaledSizes: [Double] = []
        var style = SduiTextStyle()
        XCTAssertEqual(style.font(scale: { scaledSizes.append($0); return $0 * 2 }), Font.system(size: 34))
        style.fontSize = 20
        XCTAssertEqual(style.font(scale: { scaledSizes.append($0); return $0 * 2 }), Font.system(size: 40))
        XCTAssertEqual(scaledSizes, [17, 20])
    }

    /// 仕様 12・13 節の描き方の決まりに当たる形を描いても落ちないこと
    /// （stack の中の spacer、押せない button、文字の aspectRatio、入れ子の scroll、未知の type）。
    func testLayoutRulesRender() throws {
        let document = try SduiDocument.parse(#"""
        {"body":{"type":"column","children":[
          {"type":"stack","props":{"alignment":"bottomEnd"},"children":[{"type":"spacer","props":{"minLength":8}},{"type":"text","props":{"text":"右下"}}]},
          {"type":"button","props":{"title":"送信","disabled":true,"padding":16,"background":"#EEEEEE","cornerRadius":8}},
          {"type":"text","props":{"text":"A","width":100,"aspectRatio":1,"background":"#FF0000"}},
          {"type":"row","children":[{"type":"text","props":{"text":"ラベル","width":"fill"}},{"type":"divider"},{"type":"text","props":{"text":"右"}}]},
          {"type":"scroll","children":[{"type":"column","children":[{"type":"scroll","children":[{"type":"text","props":{"text":"中"}}]}]}]},
          {"type":"scroll","children":[{"type":"text","props":{"text":"前"}},{"type":"text","sticky":true,"props":{"text":"見出し"}},{"type":"scroll","children":[{"type":"text","sticky":true,"props":{"text":"入れ子"}}]}]},
          {"type":"scroll","id":"s","props":{"axis":"horizontal"},"children":[{"type":"text","id":"a","props":{"text":"横"}},{"type":"text","id":"a","props":{"text":"同じ id"}}]},
          {"type":"list","id":"l","props":{"items":[{"id":1},{"id":2}],"key":"id","height":80},"template":{"type":"text","props":{"text":"${item.id}"}}},
          {"type":"grid","id":"g","props":{"items":[1,2,3],"columns":2,"height":80},"template":{"type":"text","props":{"text":"${item}"}}},
          {"type":"button","props":{"title":"上へ"},"onTap":{"type":"scrollTo","target":"s","to":"top"}},
          {"type":"fancyCard","onAppear":{"type":"track","name":"x"}}
        ]}}
        """#)
        let renderer = ImageRenderer(content: SduiView(document: document).frame(width: 320, height: 640))
        XCTAssertNotNil(renderer.cgImage)
    }

    /// 次の描画を待つ間に列が取り消されたら、並びを動かさない（取り消されていなければ動かす）。
    @MainActor
    func testScrollDoesNotMoveAfterCancellation() async {
        let targets = SduiScrollTargets()
        var moved = 0
        targets.register("s", token: UUID()) { _, _ in moved += 1; return true }
        let request = SduiScrollRequest(target: "s", position: .top, animated: false)
        let cancelled = Task { @MainActor in await targets.scroll(request) }
        cancelled.cancel()
        _ = await cancelled.value
        XCTAssertEqual(moved, 0)
        let result = await targets.scroll(request)
        XCTAssertEqual(result, .handled())
        XCTAssertEqual(moved, 1)
    }

    /// 出ていない並びでも、`firstFit` の下にあるなら報告しない。出ている並びに行き先が無いときは、いつも報告する。
    @MainActor
    func testScrollToAListNotChosenByFirstFitIsNotReported() throws {
        let document = try SduiDocument.parse(Data("""
        {"type": "column", "children": [{"type": "firstFit", "children": [{"type": "row"}, {"type": "scroll", "id": "tabs"}]}, {"type": "scroll", "id": "off", "visible": false}]}
        """.utf8))
        let targets = SduiScreenModel(document: document, env: .object([:])).scrollTargets
        func scroll(_ target: String) -> SduiActionResult {
            targets.scrollNow(SduiScrollRequest(target: target, position: .top, animated: false))
        }
        XCTAssertEqual(scroll("tabs"), .handled())
        XCTAssertEqual(scroll("off"), .notHandled)
        XCTAssertEqual(scroll("nope"), .notHandled)
        targets.register("tabs", token: UUID()) { _, _ in false }
        XCTAssertEqual(scroll("tabs"), .notHandled)
    }

    /// `scrollTo` の並びの表: 後に入った同じ id の並びを動かし、それが消えたら先のものに戻る。id は Unicode スカラーで比べる。
    @MainActor
    func testScrollTargetsKeepTheLatestEntry() {
        let targets = SduiScrollTargets()
        var moved: [String] = []
        func scroller(_ name: String) -> SduiScrollTargets.Scroller {
            { _, _ in moved.append(name); return true }
        }
        func scroll(_ target: String) -> SduiActionResult {
            targets.scrollNow(SduiScrollRequest(target: target, position: .top, animated: false))
        }
        let first = UUID(), second = UUID(), third = UUID()
        targets.register("s", token: first, scroller("first"))
        targets.register("s", token: second, scroller("second"))
        XCTAssertEqual(scroll("s"), .handled())
        // 描き直しで動かし方を差し替えても、出た順は変わらない。
        targets.update("s", token: first, scroller("first'"))
        XCTAssertEqual(scroll("s"), .handled())
        // 後のものが消えたら、先のもの（差し替えた動かし方）に戻る。
        targets.unregister("s", token: second)
        XCTAssertEqual(scroll("s"), .handled())
        // 出ていない token の update は何もしない。
        targets.update("s", token: third, scroller("third"))
        XCTAssertEqual(scroll("s"), .handled())
        XCTAssertEqual(moved, ["second", "second", "first'", "first'"])
        targets.unregister("s", token: first)
        XCTAssertEqual(scroll("s"), .notHandled)

        moved = []
        targets.register("か\u{3099}", token: first, scroller("nfd"))
        targets.register("❤️", token: second, scroller("heart"))
        XCTAssertEqual(scroll("が"), .notHandled)
        XCTAssertEqual(scroll("か\u{3099}"), .handled())
        XCTAssertEqual(scroll("❤"), .notHandled)
        XCTAssertEqual(scroll("❤️"), .handled())
        XCTAssertEqual(moved, ["nfd", "heart"])
        // 行き先が無い（動かし方が false を返す）なら notHandled。
        targets.register("x", token: third) { _, _ in false }
        XCTAssertEqual(scroll("x"), .notHandled)
    }

    /// `swipeCard` の表: 後に入った同じ id の重ねたカードを払い、それが消えたら先のものに戻る。id は Unicode スカラーで比べる。
    /// 払い方が false（残りが無い・飛ばしている途中）なら notHandled。
    @MainActor
    func testSwipeTargetsKeepTheLatestEntry() async {
        let targets = SduiSwipeTargets()
        var swiped: [String] = []
        func swiper(_ name: String) -> SduiSwipeTargets.Swiper {
            { direction in swiped.append("\(name) \(direction.rawValue)"); return true }
        }
        let first = UUID(), second = UUID(), third = UUID()
        targets.register("今日の1杯 ☕️", token: first, swiper("first"))
        targets.register("今日の1杯 ☕️", token: second, swiper("second"))
        XCTAssertEqual(targets.swipeNow("今日の1杯 ☕️", .right), .handled())
        targets.unregister("今日の1杯 ☕️", token: second)
        XCTAssertEqual(targets.swipeNow("今日の1杯 ☕️", .left), .handled())
        targets.unregister("今日の1杯 ☕️", token: first)
        XCTAssertEqual(targets.swipeNow("今日の1杯 ☕️", .left), .notHandled)
        targets.register("か\u{3099}", token: first, swiper("nfd"))
        XCTAssertEqual(targets.swipeNow("が", .right), .notHandled)
        XCTAssertEqual(targets.swipeNow("か\u{3099}", .right), .handled())
        targets.register("x", token: third) { _ in false }
        XCTAssertEqual(targets.swipeNow("x", .right), .notHandled)
        // 次の描画を待つ間に取り消されたら払わない。
        let task = Task { @MainActor in await targets.swipe("か\u{3099}", .left) }
        task.cancel()
        let result = await task.value
        XCTAssertEqual(result, .notHandled)
        XCTAssertEqual(swiped, ["second right", "first left", "nfd right"])
    }

    /// stack の中の spacer は minLength の大きさだけ（両方向に広がらない）。
    func testSpacerOutsideColumnOrRowTakesMinLength() throws {
        XCTAssertEqual(try renderedSize(#"{"body":{"type":"stack","children":[{"type":"spacer","props":{"minLength":8}}]}}"#), CGSize(width: 8, height: 8))
    }

    /// 登録の無い未知の type は場所を取らない（padding を書いても）。
    func testUnknownTypeTakesNoSpace() throws {
        let alone = try renderedSize(#"{"body":{"type":"column","children":[{"type":"text","props":{"text":"あ"}}]}}"#)
        let withUnknown = try renderedSize(#"""
        {"body":{"type":"column","children":[{"type":"text","props":{"text":"あ"}},{"type":"fancyCard","props":{"padding":100}}]}}
        """#)
        XCTAssertEqual(alone, withUnknown)
    }

    /// 大きさを決めずに描き、描いた絵の大きさ（pt）を返す。
    private func renderedSize(_ json: String) throws -> CGSize {
        let renderer = ImageRenderer(content: SduiView(document: try SduiDocument.parse(json)))
        renderer.scale = 1
        let image = try XCTUnwrap(renderer.cgImage)
        return CGSize(width: image.width, height: image.height)
    }

    func testEdgeInsetsFollowWritingDirection() {
        let insets = SduiEdgeInsets(top: 1, start: 2, bottom: 3, end: 4).swiftUI
        XCTAssertEqual(insets, EdgeInsets(top: 1, leading: 2, bottom: 3, trailing: 4))
    }

    func testAlignments() {
        XCTAssertEqual(SduiAlignment.start.horizontal, .leading)
        XCTAssertEqual(SduiAlignment.end.horizontal, .trailing)
        XCTAssertEqual(SduiAlignment.start.vertical, .top)
        XCTAssertEqual(SduiAlignment.end.vertical, .bottom)
        XCTAssertEqual(SduiStackAlignment.bottomEnd.alignment, .bottomTrailing)
        XCTAssertEqual(SduiStackAlignment.topStart.alignment, .topLeading)
    }

    func testSizes() {
        XCTAssertEqual(SduiSize.fixed(10).fixed, 10)
        XCTAssertNil(SduiSize.fill.fixed)
        XCTAssertTrue(SduiSize.fill.isFill)
        XCTAssertFalse(SduiSize.fixed(0).isFill)
    }

    /// イベントの実行がモデルを通って Store を書き換え、書いたキーを読むノードの合図だけが進むこと（画面全体の revision は進めない。仕様 2.2 節）。
    func testTriggerRunsActionsAndMovesStateTicker() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"count":1},"body":{"type":"button","onTap":{"type":"setState","path":"count","value":"${state.count + 1}"}}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        model.start()
        defer { model.stop() }
        let runner = SduiActionRunner(store: model.store, actions: document.actions)
        let list = try XCTUnwrap(document.body.events["onTap"])
        let start = model.revision
        let ticker = model.anyStateTicker
        let tick = ticker.tick
        model.trigger(list, at: "body.onTap", gateKey: "body#onTap", locals: [:], runner: runner)
        try await waitUntil { model.store.value(at: JsonPath(["state", "count"])) == .number(2) && ticker.tick > tick }
        XCTAssertEqual(model.revision, start)
    }

    /// 列が state に書いたことが、書いた列のキーとパスで入力欄の見分け（activity）に伝わること（仕様 13.1 節）。
    /// 欄の onChange の書き込みは「ほか」ではなく、ボタンの列が bind に書いたら「ほか」になる。
    func testChainsAreRecordedForInputOrigin() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"draft":"a","n":0},"body":{"type":"button","onTap":{"type":"setState","path":"draft","value":""},
          "onChange":{"type":"setState","path":"n","value":1}}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        model.start()
        defer { model.stop() }
        let runner = SduiActionRunner(store: model.store, actions: document.actions)
        let mark = model.activity.mark
        model.trigger(try XCTUnwrap(document.body.events["onChange"]), at: "body.onChange", gateKey: "body#onChange", locals: [:], runner: runner)
        try await waitUntil { model.store.value(at: JsonPath(["state", "n"])) == .number(1) }
        XCTAssertEqual(model.activity.mark, mark + 1)
        XCTAssertFalse(model.activity.outside(since: mark, own: "body#onTap", path: JsonPath(["state", "draft"])))
        XCTAssertTrue(model.activity.outside(since: mark, own: "body#onTap", path: JsonPath(["state", "n"])))
        model.trigger(try XCTUnwrap(document.body.events["onTap"]), at: "body.onTap", gateKey: "body#onTap", locals: [:], runner: runner)
        try await waitUntil { model.store.value(at: JsonPath(["state", "draft"])) == .string("") }
        XCTAssertTrue(model.activity.outside(since: mark, own: "body#onChange", path: JsonPath(["state", "draft"])))
    }

    /// 同じイベントが実行中に来たら、既定（drop）では 2 回目を捨てる。
    func testDropWhileRunning() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"button","onTap":[
          {"type":"setState","path":"n","value":"${state.n + 1}"},
          {"type":"custom","name":"wait"}
        ]}}
        """#)
        let handler = BlockingHandler()
        let model = SduiScreenModel(document: document, env: .object([:]))
        defer { model.stop() }
        let runner = SduiActionRunner(store: model.store, handler: handler)
        let list = try XCTUnwrap(document.body.events["onTap"])
        model.trigger(list, at: "body.onTap", gateKey: "body#onTap", locals: [:], runner: runner)
        try await waitUntil { await handler.calls == 1 }
        model.trigger(list, at: "body.onTap", gateKey: "body#onTap", locals: [:], runner: runner)
        await handler.release()
        try await waitUntil { await handler.finished == 1 }
        // 捨てた 2 回目が後から走らないこと。
        try await Task.sleep(for: .milliseconds(100))
        let calls = await handler.calls
        XCTAssertEqual(calls, 1)
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "n"])), .number(1))
    }

    /// 引っ張って更新は、列が終わるまで戻らない。2 回目（drop）は新しく始めず、同じ実行の終わりを待つ。
    func testRefreshWaitsUntilTheListFinishes() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"list","onRefresh":[
          {"type":"setState","path":"n","value":"${state.n + 1}"},
          {"type":"custom","name":"wait"}
        ]}}
        """#)
        let handler = BlockingHandler()
        let model = SduiScreenModel(document: document, env: .object([:]))
        defer { model.stop() }
        let runner = SduiActionRunner(store: model.store, handler: handler)
        let list = try XCTUnwrap(document.body.events["onRefresh"])
        let action = SduiScreenModel.refreshAction(
            model: model, list: list, at: "body.onRefresh", gateKey: "body#onRefresh", locals: [:], runner: runner
        )
        let done = RefreshFlags()
        Task { @MainActor in
            await action()
            done.first = true
        }
        try await waitUntil { await handler.calls == 1 }
        Task { @MainActor in
            await action()
            done.second = true
        }
        try await Task.sleep(for: .milliseconds(150))
        let calls = await handler.calls
        XCTAssertEqual(calls, 1)
        XCTAssertFalse(done.first || done.second)
        await handler.release()
        // 2 秒で時間切れ（戻らない実装で止まらないように）。
        try await waitUntil { done.first && done.second }
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "n"])), .number(1))
    }

    /// 呼んだ側の Task を取り消すと待つのをやめるが、列は続く。
    func testCancellingRefreshKeepsTheListRunning() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"list","onRefresh":[
          {"type":"custom","name":"wait"},
          {"type":"setState","path":"n","value":1}
        ]}}
        """#)
        let handler = BlockingHandler()
        let model = SduiScreenModel(document: document, env: .object([:]))
        defer { model.stop() }
        let runner = SduiActionRunner(store: model.store, handler: handler)
        let action = SduiScreenModel.refreshAction(
            model: model, list: try XCTUnwrap(document.body.events["onRefresh"]), at: "body.onRefresh",
            gateKey: "body#onRefresh", locals: [:], runner: runner
        )
        let done = RefreshFlags()
        let waiting = Task { @MainActor in
            await action()
            done.first = true
        }
        try await waitUntil { await handler.calls == 1 }
        waiting.cancel()
        try await waitUntil { done.first }
        await handler.release()
        try await waitUntil { model.store.value(at: JsonPath(["state", "n"])) == .number(1) }
    }

    /// 待っている間にモデルを手放したら、待つのをやめる（処理はモデルを弱く持つ）。
    func testReleasingTheModelEndsTheRefresh() async throws {
        let document = try SduiDocument.parse(#"""
        {"body":{"type":"list","onRefresh":{"type":"custom","name":"wait"}}}
        """#)
        let handler = BlockingHandler()
        var model: SduiScreenModel? = SduiScreenModel(document: document, env: .object([:]))
        let action = try SduiScreenModel.refreshAction(
            model: XCTUnwrap(model), list: XCTUnwrap(document.body.events["onRefresh"]), at: "body.onRefresh",
            gateKey: "body#onRefresh", locals: [:], runner: SduiActionRunner(store: XCTUnwrap(model).store, handler: handler)
        )
        let done = RefreshFlags()
        Task { @MainActor in
            await action()
            done.first = true
        }
        try await waitUntil { await handler.calls == 1 }
        // ゲートは実行中のままなので、待ちが戻るのはモデルが解放されたときだけ。
        model = nil
        try await waitUntil { done.first }
        await handler.release()
    }

    /// onDisappear の列は、画面のモデルを手放しても（閉じても）最後まで走る（仕様 1.1 節）。ほかのイベントは取り消す。
    func testOnDisappearOutlivesTheModel() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"text","onDisappear":[{"type":"custom","name":"wait"},{"type":"setState","path":"n","value":1}],
         "onTap":[{"type":"custom","name":"wait"},{"type":"setState","path":"m","value":1}]}}
        """#)
        let handler = BlockingHandler()
        var model: SduiScreenModel? = SduiScreenModel(document: document, env: .object([:]))
        let store = try XCTUnwrap(model).store
        let runner = SduiActionRunner(store: store, handler: handler)
        for event in ["onDisappear", "onTap"] {
            try XCTUnwrap(model).trigger(
                XCTUnwrap(document.body.events[event]), at: "body.\(event)", gateKey: "body#\(event)", locals: [:], runner: runner
            )
        }
        try await waitUntil { await handler.calls == 2 }
        model = nil
        await handler.release()
        try await waitUntil { store.value(at: JsonPath(["state", "n"])) == .number(1) }
        // 取り消した onTap の列も、ハンドラから戻ってから止まる。戻るのを待ってから、続きを書いていないことを見る。
        try await waitUntil { await handler.finished == 2 }
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(store.value(at: JsonPath(["state", "m"])), .null)
    }

    /// debounce があれば、遅れて始まる実行が終わるまで待つ（待っている間もゲートは空いていない）。
    func testRefreshWithDebounceWaitsForTheDelayedRun() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"list","onRefresh":{"do":{"type":"setState","path":"n","value":"${state.n + 1}"},"debounceMs":50}}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        defer { model.stop() }
        let action = SduiScreenModel.refreshAction(
            model: model, list: try XCTUnwrap(document.body.events["onRefresh"]), at: "body.onRefresh",
            gateKey: "body#onRefresh", locals: [:], runner: SduiActionRunner(store: model.store)
        )
        let done = RefreshFlags()
        Task { @MainActor in
            await action()
            done.first = true
        }
        try await waitUntil { done.first }
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "n"])), .number(1))
    }

    /// 購読を始めた直後（購読の Task が回り出す前）の変化も描き直す（流れは最新の 1 つだけを残すため、
    /// 最初に届く値が変わった後の値になる。それを読み飛ばすと変化を落とす）。
    func testChangeRightAfterStartRedraws() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(#"{"state":{"n":0},"body":{"type":"text"}}"#), env: .object([:]))
        model.start()
        defer { model.stop() }
        let ticker = model.stateTickers.ticker(for: SduiStateReads(key: "n"))
        let tick = ticker.tick
        try model.store.set(.number(1), at: JsonPath(["state", "n"]))
        try await waitUntil { ticker.tick > tick }
    }

    /// 隠れていた間（購読していない間）の変化は、出直したときに描き直す（env の変化は、変わったキーを読むノードの合図を進める）。
    func testRestartRedrawsChangesWhileHidden() async throws {
        let model = SduiScreenModel(document: try SduiDocument.parse(#"{"type":"text"}"#), env: .object([:]))
        model.start()
        model.stop()
        let locale = model.envTickers.ticker(for: SduiStateReads(key: "locale"))
        let before = locale.tick
        model.updateEnv(.object(["locale": .string("ja")]))
        model.start()
        defer { model.stop() }
        XCTAssertGreaterThan(locale.tick, before)
    }

    /// 描画中の報告は、同じものを 1 回にまとめる（違う場所・違う説明は別に数える）。
    func testIssueBufferReportsEachIssueOnce() {
        let buffer = SduiIssueBuffer()
        let a = SduiIssue(.invalidProp, at: "body.props.color", "x")
        XCTAssertTrue(buffer.insert(a))
        XCTAssertFalse(buffer.insert(a))
        XCTAssertTrue(buffer.insert(SduiIssue(.invalidProp, at: "body.props.width", "x")))
        XCTAssertTrue(buffer.insert(SduiIssue(.invalidProp, at: "body.props.color", "y")))
    }

    /// debounceMs 付きの onEndReached を、前の列の実行中に期限で捨てたら、その列が終わったときに読み直す（仕様 14.1 節）。
    func testDebouncedEndReachedDroppedAtTheDeadlineIsRetried() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"list","onEndReached":{"do":[
          {"type":"custom","name":"wait"},
          {"type":"setState","path":"n","value":"${state.n + 1}"}
        ],"debounceMs":50}}}
        """#)
        let handler = BlockingHandler()
        let model = SduiScreenModel(document: document, env: .object([:]))
        defer { model.stop() }
        let runner = SduiActionRunner(store: model.store, handler: handler)
        let list = try XCTUnwrap(document.body.events["onEndReached"])
        func appeared(_ index: Int, count: Int) {
            model.itemAppeared(
                index: index, count: count, threshold: 5, edge: .end, list: list,
                at: "body.onEndReached", gateKey: "body#onEndReached", locals: [:], runner: runner
            )
        }
        appeared(0, count: 3)
        try await waitUntil { await handler.calls == 1 }
        // 1 回目の列が走っている間に続きが届き、末尾の範囲がまだ見えている。期限で捨てられる。
        appeared(3, count: 6)
        try await Task.sleep(for: .milliseconds(150))
        let before = await handler.calls
        XCTAssertEqual(before, 1)
        await handler.release()
        try await waitUntil { await handler.calls == 2 }
        await handler.release()
        try await waitUntil { model.store.value(at: JsonPath(["state", "n"])) == .number(2) }
    }

    /// debounceMs の間に続けて来たイベントは、最後の 1 回だけを実行する（タイマーの経路）。
    func testDebounceRunsOnceAfterQuietPeriod() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"button","onTap":{"do":{"type":"setState","path":"n","value":"${state.n + 1}"},"debounceMs":50}}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store)
        let list = try XCTUnwrap(document.body.events["onTap"])
        for _ in 0..<3 {
            model.trigger(list, at: "body.onTap", gateKey: "body#onTap", locals: [:], runner: runner)
        }
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "n"])), .number(0))
        try await waitUntil { model.store.value(at: JsonPath(["state", "n"])) == .number(1) }
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "n"])), .number(1))
    }

    /// 入力は bind に書いてから onChange を実行する（onChange はその書いた値を読める）。
    func testCommitInputWritesThenRunsOnChange() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"form":{"name":""}},"body":{"type":"textField","props":{"bind":"form.name"},
          "onChange":{"type":"setState","path":"echo","value":"${state.form.name}"}}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store)
        model.commitInput(
            .string("やまだ 🍣"), to: JsonPath(["state", "form", "name"]), onChange: document.body.events["onChange"],
            at: "body", gateKey: "body#onChange", propsLocation: "body.props", locals: [:], runner: runner, report: nil
        )
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "form", "name"])), .string("やまだ 🍣"))
        try await waitUntil { model.store.value(at: JsonPath(["state", "echo"])) == .string("やまだ 🍣") }
    }

    /// state の外には書けない。報告して onChange は実行しない。
    func testCommitInputOutsideStateReports() async throws {
        let document = try SduiDocument.parse(#"""
        {"body":{"type":"textField","onChange":{"type":"setState","path":"ran","value":true}}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store)
        let reported = ReportedIssues()
        model.commitInput(
            .string("x"), to: JsonPath(["env", "x"]), onChange: document.body.events["onChange"],
            at: "body", gateKey: "body#onChange", propsLocation: "body.props", locals: [:], runner: runner, report: { reported.append($0) }
        )
        XCTAssertEqual(reported.keys, ["invalidProp@body.props.bind"])
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(model.store.value(at: JsonPath(["state", "ran"])), .null)
    }

    /// テンプレートの項目ごとにゲートを持つ（項目 0 に打った直後に項目 1 に打っても、両方の onChange が走る）。
    func testTemplateItemsHaveSeparateGates() async throws {
        let document = try SduiDocument.parse(#"""
        {"state":{"n":0},"body":{"type":"button","onTap":{"do":{"type":"setState","path":"n","value":"${state.n + 1}"},"debounceMs":50}}}
        """#)
        let model = SduiScreenModel(document: document, env: .object([:]))
        let runner = SduiActionRunner(store: model.store)
        let list = try XCTUnwrap(document.body.events["onTap"])
        for key in ["k:a", "k:b"] {
            model.trigger(
                list, at: "body.template.onTap",
                gateKey: SduiDataScope.owner(location: "body.template", itemKeys: [key]) + "#onTap",
                locals: [:], runner: runner
            )
        }
        try await waitUntil { model.store.value(at: JsonPath(["state", "n"])) == .number(2) }
    }

    /// 入力の受け付け: maxLength をコードポイントで数え、超えたら書かずに今の値へ戻す（cap-1・cap・cap+1）。
    func testTextFieldAcceptCountsCodePoints() {
        let field = SduiComponent.TextField(bind: JsonPath(["state", "x"]), maxLength: 3)
        // 「か + U+3099」は 2、❤️ は 2 コードポイント。
        let cases: [(input: String, current: String, committed: String?, revert: String?)] = [
            ("か\u{3099}", "", "か\u{3099}", nil),          // cap-1
            ("か\u{3099}あ", "か\u{3099}", "か\u{3099}あ", nil), // cap
            ("か\u{3099}❤️", "か\u{3099}", nil, "か\u{3099}"),   // cap+1
            ("やまだ太", "やまだ", nil, "やまだ"),                 // cap+1（全角）
            ("", "やまだ", "", nil),                             // 空にする
            ("やまだ", "やまだ", nil, nil),                       // 表示を合わせただけ
        ]
        for c in cases {
            var committed: String?
            let revert = SduiTextFieldView.accept(c.input, field: field, current: c.current) { committed = $0 }
            XCTAssertEqual(committed, c.committed, c.input)
            XCTAssertEqual(revert, c.revert, c.input)
        }
    }

    /// 見本の画面を全部描いても落ちないこと（ImageRenderer で 1 回描く）。
    func testDocumentSamplesRender() throws {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("schema/samples/documents")
        let files = try FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
        XCTAssertFalse(files.isEmpty)
        for file in files {
            let document = try SduiDocument.parse(Data(contentsOf: file))
            let renderer = ImageRenderer(content: SduiView(document: document).frame(width: 320, height: 640))
            XCTAssertNotNil(renderer.cgImage, file.lastPathComponent)
        }
    }

    /// 条件が満たされるまで待つ。2 秒で時間切れにする（待ち続けるテストは壊れた実装で止まるだけになる）。
    private func waitUntil(_ condition: @MainActor () async -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(2)
        while !(await condition()) {
            if ContinuousClock.now > deadline {
                XCTFail("timed out")
                return
            }
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}

/// 報告を貯める。
private final class ReportedIssues: @unchecked Sendable {
    // 不変条件: `issues` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var issues: [SduiIssue] = []

    func append(_ issue: SduiIssue) {
        lock.lock()
        issues.append(issue)
        lock.unlock()
    }

    var keys: [String] {
        lock.lock()
        defer { lock.unlock() }
        return issues.map(\.key)
    }
}

/// `custom` を受けたら、release されるまで返さないハンドラ。
private actor BlockingHandlerState {
    var calls = 0
    var finished = 0
    var waiters: [CheckedContinuation<Void, Never>] = []

    func enter() async {
        calls += 1
        await withCheckedContinuation { waiters.append($0) }
        finished += 1
    }

    func release() {
        waiters.forEach { $0.resume() }
        waiters = []
    }
}

private final class BlockingHandler: SduiActionHandler {
    let state = BlockingHandlerState()

    var calls: Int { get async { await state.calls } }
    var finished: Int { get async { await state.finished } }

    func release() async { await state.release() }

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        await state.enter()
        return .handled()
    }
}

/// 引っ張って更新のテストで、待ちが戻ったかを覚える。
@MainActor
private final class RefreshFlags {
    var first = false
    var second = false
}
#endif

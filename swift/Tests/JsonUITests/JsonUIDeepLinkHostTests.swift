#if canImport(SwiftUI) && os(macOS)
import AppKit
import JsonUICore
import SwiftUI
import XCTest
@testable import JsonUI

/// ホストの `link`・`onLink`（仕様 18.2 節）。URL の読み方はコアの表で確かめるので、ここでは当てた行き先をホストの履歴に
/// JSON の `navigate` と同じく当てること、`onLink` に開けたかを返すことを見る。Kotlin の `JsonUIDeepLinkHostTest` と同じこと。
@MainActor
final class JsonUIDeepLinkHostTests: XCTestCase {
    private func makeApp() throws -> JsonUIAppDocument {
        try JsonUIAppDocument.parse(#"""
        {"tabs":[{"id":"home","label":"ホーム","route":"home"},{"id":"inbox","label":"受信","route":"受信"}],
         "links":[
          {"pattern":"/items/{id}","route":"item","params":{"id":"{id}"}},
          {"pattern":"/inbox","route":"受信","presentation":"root"},
          {"pattern":"/news","route":"news","presentation":"modal"},
          {"pattern":"/secret","route":"secret"}]}
        """#)
    }

    private let canOpen: @MainActor (String) -> Bool = { $0 != "secret" }

    func testTabModelOpensLinksLikeNavigate() throws {
        let app = try makeApp()
        let model = JsonUITabModel(app: app)

        // 当たれば、選んでいるタブに積む（params はひな形を埋めたもの）。
        XCTAssertTrue(model.open("jsonui-example://items/か\u{3099}❤️", links: app.links, canOpen: canOpen))
        XCTAssertEqual(model.selected, 0)
        XCTAssertEqual(model.tabs[0].stack.entries.map(\.route), ["home", "item"])
        XCTAssertEqual(model.tabs[0].stack.entries.last?.params, ["id": "か\u{3099}❤️"])
        // root でタブの最初の画面ならそのタブに移り、元のタブは最初の画面に戻る（18.1 節）。
        XCTAssertTrue(model.open("https://example.com/inbox", links: app.links, canOpen: canOpen))
        XCTAssertEqual(model.selected, 1)
        XCTAssertEqual(model.tabs[0].stack.entries.map(\.route), ["home"])
        // もう一度同じ root でも開けたことにする（JSON の navigate と同じ。何も変わらなくても引き受ける）。
        XCTAssertTrue(model.open("https://example.com/inbox", links: app.links, canOpen: canOpen))
        XCTAssertEqual(model.selected, 1)
        // modal は選んでいるタブの履歴に。
        XCTAssertTrue(model.open("/news", links: app.links, canOpen: canOpen))
        XCTAssertEqual(model.tabs[1].stack.entries.map(\.route), ["受信", "news"])
        XCTAssertEqual(model.tabs[1].stack.entries.last?.modal, true)
        // 当たらない・canOpen が断ったときは開かない（履歴は変えない）。
        XCTAssertFalse(model.open("jsonui-example://nowhere", links: app.links, canOpen: canOpen))
        XCTAssertFalse(model.open("jsonui-example://secret", links: app.links, canOpen: canOpen))
        XCTAssertEqual(model.tabs[1].stack.entries.map(\.route), ["受信", "news"])
    }

    func testNavigatorOpenFailsAtTheCap() throws {
        let links = JsonUIDeepLinks.parse(.array([["pattern": "/items/{id}", "route": "item"]]))
        let model = JsonUINavigationModel(stack: JsonUINavigationStack(root: "home"))
        let navigator = JsonUINavigator(model: model)
        for _ in 1..<(JsonUINavigationStack.maxEntries - 1) { XCTAssertTrue(navigator.navigate("filler")) }
        // 上限の 1 つ手前（cap-1）なら開ける。上限（cap）に届いたら開かない。
        XCTAssertEqual(model.stack.entries.count, JsonUINavigationStack.maxEntries - 1)
        XCTAssertTrue(navigator.open("/items/1", links: links, canOpen: { _ in true }))
        XCTAssertEqual(model.stack.entries.count, JsonUINavigationStack.maxEntries)
        XCTAssertEqual(model.stack.entries.last?.route, "item")
        XCTAssertFalse(navigator.open("/items/1", links: links, canOpen: { _ in true }))
        XCTAssertEqual(model.stack.entries.count, JsonUINavigationStack.maxEntries)
    }

    private func host(_ view: some View) -> NSWindow {
        let hosting = NSHostingView(rootView: AnyView(view))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 480), styleMask: [.titled], backing: .buffered, defer: false)
        // close() で窓を解放させない（ARC が持つ窓を二重に解放して落ちる）。
        window.isReleasedWhenClosed = false
        window.contentView = hosting
        window.orderFront(nil)
        return window
    }

    /// 条件が満たされるまで（時間切れまで）待つ。メインアクターを手放して待つ。
    private func wait(_ seconds: TimeInterval, until condition: () -> Bool) async {
        let deadline = Date().addingTimeInterval(seconds)
        while !condition(), Date() < deadline {
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
    }

    /// アプリと同じ持ち方（`@State` の URL を `onLink` で消す）。外から URL を入れる口と、届いた結果を持つ。
    /// `clears` を `false` にすると `onLink` で消さない（消さなくても 2 回は開かないことを見る）。
    @MainActor
    private final class Inbox: ObservableObject {
        @Published var link: String?
        /// ほかの引数を変えて描き直させるための値（`canOpen` を作り直す）。
        @Published var tick = 0
        /// `onLink` の差し替えを見るための印。
        @Published var tag = ""
        var clears = true
        var results: [String] = []
        var routes: [String] = []
        /// 最初の画面の route ごとの navigator（履歴を確かめる）。
        var navigators: [String: JsonUINavigator] = [:]

        func record(_ entry: JsonUINavigationStack.Entry, _ navigator: JsonUINavigator) {
            routes.append(entry.route)
            if let root = navigator.stack.entries.first?.route { navigators[root] = navigator }
        }

        func onLink(_ url: String, _ opened: Bool, tag: String) {
            results.append("\(tag)\(url) \(opened)")
            if clears { link = nil }
        }

        func stack(_ root: String) -> [String] {
            navigators[root]?.stack.entries.map(\.route) ?? []
        }
    }

    private struct TabApp: View {
        @ObservedObject var inbox: Inbox
        let app: JsonUIAppDocument

        var body: some View {
            let tick = inbox.tick
            let tag = inbox.tag
            JsonUITabHost(app: app, canOpen: { $0 != "secret" && tick >= 0 }, link: inbox.link, onLink: { url, opened in
                // 描いたときの印で記録する（どの onLink が呼ばれたかを見る）。
                inbox.onLink(url, opened, tag: tag)
            }) { entry, navigator in
                SwiftUI.Text(verbatim: entry.route).onAppear { inbox.record(entry, navigator) }
            }
        }
    }

    /// 骨格を入れ替えられる入れ物（タブの並びが変わった作り直しを見る）。
    private struct SwitchingTabApp: View {
        @ObservedObject var inbox: Inbox
        @ObservedObject var holder: AppHolder

        var body: some View { TabApp(inbox: inbox, app: holder.app) }
    }

    @MainActor
    private final class AppHolder: ObservableObject {
        @Published var app: JsonUIAppDocument
        init(_ app: JsonUIAppDocument) { self.app = app }
    }

    func testTabHostOpensOnAppearAndOnChange() async throws {
        let inbox = Inbox()
        // 最初に出たときの URL も開く（冷えた起動）。
        inbox.link = "jsonui-example://inbox"
        let window = host(TabApp(inbox: inbox, app: try makeApp()))
        defer { window.close() }
        await wait(5) { !inbox.results.isEmpty }
        XCTAssertEqual(inbox.results, ["jsonui-example://inbox true"])
        XCTAssertNil(inbox.link)
        await wait(5) { inbox.routes.contains("受信") }
        XCTAssertTrue(inbox.routes.contains("受信"))

        // 当たらない・canOpen が断った URL は false。同じ URL を 2 回送っても、消してあるので 2 回とも届き、2 回積む。
        for url in ["jsonui-example://nowhere", "jsonui-example://secret", "jsonui-example://items/1", "jsonui-example://items/1"] {
            let count = inbox.results.count
            inbox.link = url
            await wait(5) { inbox.results.count > count }
        }
        XCTAssertEqual(inbox.results, [
            "jsonui-example://inbox true",
            "jsonui-example://nowhere false",
            "jsonui-example://secret false",
            "jsonui-example://items/1 true",
            "jsonui-example://items/1 true",
        ])
        await wait(5) { inbox.stack("受信").count == 3 }
        XCTAssertEqual(inbox.stack("受信"), ["受信", "item", "item"])
    }

    func testTabHostDoesNotReopenAnUnclearedLink() async throws {
        let inbox = Inbox()
        inbox.clears = false
        let first = try makeApp()
        let holder = AppHolder(first)
        let window = host(SwitchingTabApp(inbox: inbox, holder: holder))
        defer { window.close() }
        await wait(5) { inbox.navigators["home"] != nil }
        inbox.link = "/items/1"
        await wait(5) { inbox.stack("home").count == 2 }
        XCTAssertEqual(inbox.results, ["/items/1 true"])

        // 消していない URL のまま描き直す・ほかの引数（canOpen）を変えても、開き直さない。
        inbox.tick += 1
        await wait(0.5) { inbox.results.count > 1 }
        XCTAssertEqual(inbox.results, ["/items/1 true"])
        XCTAssertEqual(inbox.stack("home"), ["home", "item"])

        // タブの並びが変わって作り直しても、消していない URL は開き直さない（新しい履歴は最初の画面から）。
        let routesBefore = inbox.routes.count
        holder.app = try JsonUIAppDocument.parse(#"""
        {"tabs":[{"id":"home","label":"ホーム","route":"home"},{"id":"more","label":"ほか","route":"more"}],
         "links":[{"pattern":"/items/{id}","route":"item","params":{"id":"{id}"}}]}
        """#)
        await wait(5) { inbox.routes.count > routesBefore }
        await wait(0.5) { inbox.results.count > 1 }
        XCTAssertEqual(inbox.results, ["/items/1 true"])
        XCTAssertEqual(inbox.stack("home"), ["home"])

        // null にして忘れさせたら、同じ URL をまた開く。
        inbox.link = nil
        await wait(0.3) { false }
        inbox.link = "/items/1"
        await wait(5) { inbox.results.count > 1 }
        XCTAssertEqual(inbox.results, ["/items/1 true", "/items/1 true"])
        XCTAssertEqual(inbox.stack("home"), ["home", "item"])
    }

    func testTabHostCallsTheLatestOnLink() async throws {
        let inbox = Inbox()
        let window = host(TabApp(inbox: inbox, app: try makeApp()))
        defer { window.close() }
        await wait(5) { inbox.navigators["home"] != nil }
        // URL が来る前に onLink を差し替えたら、新しい方が呼ばれる。
        inbox.tag = "new:"
        await wait(0.3) { false }
        inbox.link = "/items/1"
        await wait(5) { !inbox.results.isEmpty }
        XCTAssertEqual(inbox.results, ["new:/items/1 true"])
    }

    private struct StackApp: View {
        let links: JsonUIDeepLinks
        @ObservedObject var inbox: Inbox

        var body: some View {
            let tick = inbox.tick
            let tag = inbox.tag
            JsonUINavigationHost(root: "home", canOpen: { $0 != "secret" && tick >= 0 }, links: links, link: inbox.link, onLink: { url, opened in
                // 描いたときの印で記録する（どの onLink が呼ばれたかを見る）。
                inbox.onLink(url, opened, tag: tag)
            }) { entry, navigator in
                SwiftUI.Text(verbatim: entry.route).onAppear { inbox.record(entry, navigator) }
            }
        }
    }

    func testNavigationHostOpensLinks() async throws {
        let inbox = Inbox()
        inbox.link = "/items/42"
        let window = host(StackApp(links: try makeApp().links, inbox: inbox))
        defer { window.close() }
        await wait(5) { !inbox.results.isEmpty }
        await wait(5) { inbox.routes.contains("item") }
        XCTAssertEqual(inbox.results, ["/items/42 true"])
        XCTAssertTrue(inbox.routes.contains("item"))

        // 同じ URL を 2 回（消してから）送ると 2 回積む。
        for url in ["/secret", "/nowhere", "/items/42"] {
            let count = inbox.results.count
            inbox.link = url
            await wait(5) { inbox.results.count > count }
        }
        XCTAssertEqual(inbox.results, ["/items/42 true", "/secret false", "/nowhere false", "/items/42 true"])
        XCTAssertEqual(inbox.stack("home"), ["home", "item", "item"])
    }

    func testNavigationHostOpensAModalOnAppear() async throws {
        let inbox = Inbox()
        inbox.link = "/news"
        let window = host(StackApp(links: try makeApp().links, inbox: inbox))
        defer { window.close() }
        await wait(5) { !inbox.results.isEmpty }
        await wait(5) { inbox.navigators["home"] != nil }
        XCTAssertEqual(inbox.results, ["/news true"])
        XCTAssertEqual(inbox.stack("home"), ["home", "news"])
        XCTAssertEqual(inbox.navigators["home"]?.stack.entries.last?.modal, true)
    }

    func testNavigationHostDoesNotReopenAnUnclearedLink() async throws {
        let inbox = Inbox()
        inbox.clears = false
        inbox.link = "/items/1"
        let window = host(StackApp(links: try makeApp().links, inbox: inbox))
        defer { window.close() }
        await wait(5) { !inbox.results.isEmpty }
        await wait(5) { inbox.navigators["home"] != nil }
        inbox.tick += 1
        inbox.tag = "again:"
        await wait(0.5) { inbox.results.count > 1 }
        XCTAssertEqual(inbox.results, ["/items/1 true"])
        XCTAssertEqual(inbox.stack("home"), ["home", "item"])
    }
}
#endif

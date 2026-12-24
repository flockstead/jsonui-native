#if canImport(SwiftUI)
import Combine
import Foundation
import SduiNativeCore
import SwiftUI

/// ライブラリ標準の画面の遷移（仕様 1.5 節）。`navigate`・`back` を受けて、iOS の標準の `NavigationStack`（積む・戻る）と
/// シート（`presentation: "modal"` は画面いっぱい、`"sheet"` は `detents` の高さで止まるシート）で画面を移る。
///
/// ```swift
/// SduiNavigationHost(root: "home", canOpen: { screens.contains($0) }) { entry, navigator in
///     MyScreen(route: entry.route)   // SduiView(document:env:) で描く。env の route に entry.params を入れるとよい
/// }
/// .sduiActionHandler(MyHandler())  // navigate・back 以外（と、canOpen が断った navigate）はこちらに届く
/// ```
///
/// - `navigate` の `route` が文字列で `canOpen` が `true` なら、ここで移る（積む・モーダル・`root` で入れ替え）。
///   それ以外の `navigate` と、最初の画面での `back` は、外側で渡したハンドラに回す（無ければ `actionNotHandled`）。
///   画面が上限（``SduiNavigationStack/maxEntries``）まで積んであれば、移らずに失敗にする。
/// - 画面のタイトルとボタン（1.4 節）は中の `SduiView` が標準のバーに出す。モーダルの最初の画面には、閉じるボタン（×）を出す
///   （sdui-json-native でない画面にも出す。`navigation.back: hidden` の sdui-json-native の画面には出さない。スワイプで閉じる操作は止めない）。
/// - 戻る・閉じる・スワイプで戻る・シートを下に払うは、どれも履歴をそのとおりに縮める（中の画面の `state` は捨てる）。
/// - `navigate` の `onResult` を付けて開いた画面が `back` の `result` で値を返すと、開いた画面の中の `SduiView` が
///   `onResult` を実行する（仕様 1.5 節）。下に払う・スワイプで戻る・×・`result` の無い `back` で閉じたときは実行しない。
/// - `link` に URL を渡すと、`links`（仕様 18.2 節）で行き先を決め、JSON の `navigate` と同じく開く。結果は `onLink` に届く
///   （下の ``init(root:params:canOpen:links:link:onLink:screen:)``）。
/// - 履歴はこのビューが持つ（`.id(...)` を変えると初めから）。プロセスの作り直しの後には戻さない。
public struct SduiNavigationHost<Screen: View>: View {
    @StateObject private var model: SduiNavigationModel
    /// 最後に開いた `link`（同じ値のままでは開き直さない。仕様 18.2 節）。
    @State private var handledLink: String?
    private let canOpen: @MainActor (String) -> Bool
    private let links: SduiDeepLinks
    private let link: String?
    private let onLink: @MainActor (String, Bool) -> Void
    private let screen: @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen

    @Environment(\.sduiActionHandler) private var outer
    @Environment(\.sduiTheme) private var theme

    /// - Parameters:
    ///   - root: 最初の画面の `route`。
    ///   - params: 最初の画面の `params`。
    ///   - canOpen: `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す（外部のブラウザで開くなど）。
    ///   - screen: 履歴の 1 項目の画面。アプリのコードから移るときは ``SduiNavigator`` を使う。
    public init(
        root: String,
        params: JsonValue = .null,
        canOpen: @escaping @MainActor (String) -> Bool = { _ in true },
        @ViewBuilder screen: @escaping @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    ) {
        self.init(root: root, params: params, canOpen: canOpen, links: .empty, link: nil, screen: screen)
    }

    /// URL から画面を開くホスト（仕様 18.2 節）。`link` が `nil` なら、上の init と同じ。
    ///
    /// ```swift
    /// let links = try SduiDeepLinks.parse(data)    // タブの無いアプリは、links の配列を単独で読む（1 回だけ読んで持つ）
    /// @State private var link: String?
    ///
    /// SduiNavigationHost(root: "home", links: links, link: link, onLink: { url, opened in
    ///     link = nil                                  // 同じ URL がもう一度来ても開けるように、受け取ったら消す
    ///     if !opened, let url = URL(string: url) { openURL(url) }   // 当たらなければブラウザで開くなど
    /// }) { entry, navigator in MyScreen(route: entry.route, params: entry.params) }
    /// .onOpenURL { link = $0.absoluteString }
    /// ```
    ///
    /// - `link` が `nil` でない値になったとき（最初に出たときも）、`links` の ``SduiDeepLinks/match(_:canOpen:)`` に `canOpen` を
    ///   渡して行き先を決め、JSON の `navigate` と同じく開く（いちばん上の画面から）。
    /// - 開いたら `onLink(url, true)`。当たらない・`canOpen` が断った・上限で積めなかったときは `onLink(url, false)`。
    /// - 同じ値のままでは 2 回開かない（描き直し・ほかの引数の変化・出し直しでも）。`link` を `nil` に戻すと、次に同じ URL が来たら
    ///   開く。アプリは `onLink` で自分の値を `nil` に戻す。
    /// - 最後に入れた値が勝つ。開く前に別の値・`nil` に変わった URL は開かず、`onLink` も呼ばない。まだ開いていない URL は保存しない。
    ///
    /// - Parameters:
    ///   - root: 最初の画面の `route`。
    ///   - params: 最初の画面の `params`。
    ///   - canOpen: `navigate` の `route` をここで開くか。`false` ならアプリのハンドラに回す。URL の行き先にも使う。
    ///   - links: URL から開く画面の対応表（``SduiDeepLinks/parse(_:)-(Data)`` で読む）。
    ///   - link: 開く URL（`nil` なら何もしない）。
    ///   - onLink: `link` を開いたか（URL と、開けたら `true`）。
    ///   - screen: 履歴の 1 項目の画面。アプリのコードから移るときは ``SduiNavigator`` を使う。
    public init(
        root: String,
        params: JsonValue = .null,
        canOpen: @escaping @MainActor (String) -> Bool = { _ in true },
        links: SduiDeepLinks = .empty,
        link: String?,
        onLink: @escaping @MainActor (String, Bool) -> Void = { _, _ in },
        @ViewBuilder screen: @escaping @MainActor (SduiNavigationStack.Entry, SduiNavigator) -> Screen
    ) {
        _model = StateObject(wrappedValue: SduiNavigationModel(stack: SduiNavigationStack(root: root, params: params)))
        self.canOpen = canOpen
        self.links = links
        self.link = link
        self.onLink = onLink
        self.screen = screen
    }

    public var body: some View {
        // ハンドラが次に呼ぶものを、今の環境のものにする（描き直しの合図ではない）。
        let _ = model.update(outer: outer, canOpen: canOpen)
        let model = model
        let screen = screen
        SduiNavigationLayer(model: model, layer: 0, fallback: nil) { AnyView(screen($0, SduiNavigator(model: model))) }
            .environment(\.sduiActionHandler, model)
            // いちばん上の画面（navigation.appearance。仕様 1.4 節）かテーマで見た目を固定したら、バー・背景・シート・状態バーを
            // 含めた画面全体をその見た目にする（仕様 15.3 節）。テーマはホストの外側に付ける（`SduiNavigationHost(…).sduiTheme(theme)`）。
            // system・テーマなしなら何も付けない。
            .modifier(SduiHostColorScheme(scheme: model.topScreenScheme ?? theme?.fixedScheme))
            // URL から開く（仕様 18.2 節）。JSON の navigate と同じ。
            .modifier(SduiLinkOpener(link: link, handled: $handledLink) { [links, canOpen, onLink] url in
                onLink(url, SduiNavigator(model: model).open(url, links: links, canOpen: canOpen))
            })
    }
}

/// ホストの `link` を開く（仕様 18.2 節）。`link` が `nil` でない値になったとき（最初に出たときも）に `open` を 1 回呼ぶ。
///
/// - 開いた値を `handled` に覚え、同じ値のままなら開き直さない（描き直し・ほかの引数の変化・出し直し・タブの並びの作り直し）。
///   `link` が `nil` になったら忘れる（次に同じ URL が来たら開く）。アプリが `onLink` で消さなくても 2 回は開かない。
/// - 最後に入れた値が勝つ。開く前に別の値・`nil` に変わった URL は開かず、`onLink` も呼ばない。
/// - `handled` は作り直されないビューの `@State` に置く（``SduiTabHost`` は `.id(...)` の外）。Kotlin の `SduiLinkOpener` と同じ。
struct SduiLinkOpener: ViewModifier {
    let link: String?
    @Binding var handled: String?
    let open: @MainActor (String) -> Void

    func body(content: Content) -> some View {
        content
            .onAppear { run(link) }
            .onChange(of: link) { run($0) }
    }

    private func run(_ url: String?) {
        guard let url else {
            handled = nil
            return
        }
        guard url != handled else { return }
        handled = url
        open(url)
    }
}

/// ``SduiNavigationHost`` の履歴を、アプリのコード（sdui-json-native でない画面のボタンなど）から動かすもの。
/// JSON の `navigate`・`back` と同じ規則で履歴を変える（`canOpen` は見ない）。``SduiTabHost`` の中では、`presentation: "root"` で
/// タブの最初の画面を指すと、JSON の `navigate` と同じくそのタブに移る。
@MainActor
public struct SduiNavigator {
    let model: SduiNavigationModel

    /// 今の履歴。
    public var stack: SduiNavigationStack { model.stack }

    /// `navigate` と同じ（`presentation` は開き方。シートの高さと移り方も持つ）。上限で移れなければ `false`。
    @discardableResult
    public func navigate(_ route: String, params: JsonValue = .null, presentation: SduiPresentation = .push()) -> Bool {
        if let handled = model.intercept?(route, params, presentation) { return handled }
        return model.change { $0.navigate(route, params: params, presentation: presentation) }
    }

    /// 1 つ前の画面に戻る（モーダルの最初の画面ならそのモーダルを閉じる）。最初の画面だけなら `false`。
    @discardableResult
    public func back() -> Bool {
        model.change { $0.back() }
    }

    /// `back` の `result` と同じ（閉じた画面を `onResult` 付きで開いた画面に `result` を返す）。最初の画面だけなら `false`。
    @discardableResult
    public func back(result: JsonValue) -> Bool {
        model.change { $0.back(result: result) }
    }

    /// [url] を `links` で当てて、JSON の `navigate` と同じく開く（仕様 18.2 節。`canOpen` は行き先の `route` に当てる）。
    /// 当たらない・`canOpen` が断った・上限で積めなかったら `false`。
    func open(_ url: String, links: SduiDeepLinks, canOpen: @MainActor (String) -> Bool) -> Bool {
        guard let target = links.match(url, canOpen: { canOpen($0) }) else { return false }
        return navigate(target.route, params: target.params, presentation: target.presentation)
    }

    /// いちばん上のモーダルを、中で積んだ画面ごと閉じる。モーダルが無ければ `false`。
    @discardableResult
    public func dismiss() -> Bool {
        model.change { $0.dismiss() }
    }
}

/// 履歴を持ち、`navigate`・`back` を当てるハンドラ。
@MainActor
final class SduiNavigationModel: ObservableObject, SduiActionHandler {
    @Published private(set) var stack: SduiNavigationStack {
        didSet { refreshTopScreenScheme() }
    }
    /// 下の層（シートでない層）の画面が書いた見た目（仕様 1.4 節の `navigation.appearance`。固定しない画面は `nil`）。項目の id ごと。
    private var screenSchemes: [Int: SduiColorScheme] = [:]
    /// 下の層のいちばん上の画面の見た目。ホストはこの見た目で、バー・タブのバー・状態バーを含めた画面全体を描く。
    @Published private(set) var topScreenScheme: SduiColorScheme?
    /// ``topScreenScheme`` が変わったら呼ぶ（タブのホストが、選んでいるタブの見た目を受け取る）。
    var onTopScreenScheme: (@MainActor (SduiNavigationModel) -> Void)?
    private var outer: (any SduiActionHandler)?
    private var canOpen: @MainActor (String) -> Bool = { _ in true }
    /// `navigate` を履歴に当てる前に見るもの（タブの移動。``SduiTabHost``）。引き受けたら `true`、引き受けなければ `nil`。
    var intercept: (@MainActor (String, JsonValue, SduiPresentation) -> Bool?)?

    init(stack: SduiNavigationStack) {
        self.stack = stack
    }

    /// 下の層の画面（`SduiView`）が、自分の見た目を書く（出たとき・ドキュメントが変わったとき）。
    func setScreenScheme(_ scheme: SduiColorScheme?, entry: Int) {
        guard screenSchemes[entry] != scheme else { return }
        screenSchemes[entry] = scheme
        refreshTopScreenScheme()
    }

    private func refreshTopScreenScheme() {
        // 履歴から消えた画面の分は捨てる。
        let ids = Set(stack.entries.map(\.id))
        if screenSchemes.keys.contains(where: { !ids.contains($0) }) { screenSchemes = screenSchemes.filter { ids.contains($0.key) } }
        let top = stack.layers.first?.last.flatMap { screenSchemes[$0.id] }
        guard top != topScreenScheme else { return }
        topScreenScheme = top
        onTopScreenScheme?(self)
    }

    func update(outer: (any SduiActionHandler)?, canOpen: @escaping @MainActor (String) -> Bool) {
        // 自分（とその画面の入れ物）を外側として受け取らない（入れ子のホストの外側は、その外のハンドラ）。
        if outer as AnyObject? !== self, (outer as? SduiNavigationEntryHandler)?.model !== self { self.outer = outer }
        self.canOpen = canOpen
    }

    func handle(_ action: SduiAction) async -> SduiActionResult {
        await handle(action, from: nil)
    }

    /// `from` は送った画面の `id`（分からなければ `nil`）。`back` はその画面から上を閉じる（もう閉じていれば何もしない。
    /// 最初の画面なら外側へ）。`from` が無ければいちばん上を閉じる。
    func handle(_ action: SduiAction, from: Int?) async -> SduiActionResult {
        switch action {
        case let .navigate(route, params, presentation, onResult):
            guard let route = route.stringValue, canOpen(route) else { return await forward(action) }
            if intercept?(route, params, presentation) != nil { return .handled() }
            guard change({ $0.navigate(route, params: params, presentation: presentation, onResult: onResult, from: from) }) else {
                return .failed(SduiError("navigation stack is full"))
            }
            return .handled()
        case let .back(result):
            let entries = stack.entries
            let found: Int?
            if let from {
                found = entries.firstIndex { $0.id == from }
            } else {
                found = entries.indices.last
            }
            guard let index = found else {
                // もう閉じた画面から（列が残っていた）。下の画面は閉じない。
                return .handled()
            }
            guard index > 0 else { return await forward(action) }
            change { $0.close(entries[index].id, result: result) }
            return .handled()
        default:
            return await forward(action)
        }
    }

    private func forward(_ action: SduiAction) async -> SduiActionResult {
        guard let outer else { return .notHandled }
        return await outer.handle(action)
    }

    /// 履歴を変える。変わったときだけ書く（描き直させない）。開いた・閉じた画面の移り方で動かす（`moves` が `false` なら、
    /// OS がもう動かした後なので、そのまま書く）。
    @discardableResult
    func change(moves: Bool = true, _ operation: (inout SduiNavigationStack) -> Bool) -> Bool {
        var next = stack
        guard operation(&next) else { return false }
        write(next, moves: moves)
        return true
    }

    /// `next` を書く。`moves` なら、今の履歴から `next` への移り方（コアが決める）で動かす。
    private func write(_ next: SduiNavigationStack, moves: Bool) {
        let transition = moves ? stack.transition(to: next) : .standard
        let kept = Set(next.entries.map(\.id))
        let closesPresentation = stack.entries.contains { $0.modal && !kept.contains($0.id) }
        SduiNavigationMotion.perform(transition, closesPresentation: closesPresentation) { stack = next }
    }

    /// `id` の画面への受け取っていない結果を受け取る（履歴から消す）。無ければ `nil`。
    func takeResult(for id: Int) -> SduiNavigationStack.ResultDelivery? {
        var next = stack
        guard let delivery = next.takeResult(for: id) else { return nil }
        stack = next
        return delivery
    }

    /// 履歴を置き換える（タブの入れ物が、コアで決めた履歴を書き戻す）。同じなら何もしない。
    /// `moves` が `false` なら動かさずに書く（選んでいないタブ・タブを移るとき。タブの切り替えは `tabTransition` の動き）。
    func replace(_ next: SduiNavigationStack, moves: Bool = true) {
        if next != stack { write(next, moves: moves) }
    }

    /// `id` の画面まで戻る。
    func pop(to id: Int) {
        change { $0.pop(to: id) }
    }

    /// `id` の画面とその上を消す（× を押した・シートを払ったとき）。もう消えていれば何もしない（2 回押しても下は消さない）。
    /// `moves` が `false` なら、OS がもう閉じた後（シートを下へ払った・戻るボタン・端から払う戻る）なので動かさない。
    func remove(from id: Int, moves: Bool = true) {
        change(moves: moves) { $0.close(id) }
    }

    /// `NavigationStack` の path が `path` に変わった（OS の戻る操作）。`rest`（その並びの最初の画面より上）の前の部分に
    /// 縮んだときだけ、その分を消す。同じ値・知らない値・伸びたときは何もしない（上のモーダルを消さない）。
    func pathChanged(rest: [SduiNavigationStack.Entry], path: [SduiNavigationDestination]) {
        let ids = path.map(\.entry.id)
        guard ids.count < rest.count, ids == rest.prefix(ids.count).map(\.id) else { return }
        remove(from: rest[ids.count].id, moves: false)
    }
}

/// 1 つの画面から送られたアクションを、送った画面の `id` を付けてモデルに渡す。
struct SduiNavigationEntryHandler: SduiActionHandler {
    let model: SduiNavigationModel
    let from: Int

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        await model.handle(action, from: from)
    }
}

/// `NavigationStack` の path の要素（アプリの `NavigationLink(value:)`・`navigationDestination(for:)` とぶつけない型）。
struct SduiNavigationDestination: Hashable {
    let entry: SduiNavigationStack.Entry
}

/// モーダル 1 枚分（`layer` 番目の並び）の `NavigationStack`。上にモーダルがあれば、シートで次の並びを出す。
/// 並びがもう無い（閉じるアニメーションの途中）ときは、`fallback`（シートを開いたときの最初の画面）を描き続ける。
struct SduiNavigationLayer: View {
    @ObservedObject var model: SduiNavigationModel
    let layer: Int
    let fallback: SduiNavigationStack.Entry?
    let screen: @MainActor (SduiNavigationStack.Entry) -> AnyView

    var body: some View {
        let layers = model.stack.layers
        let entries = layers.indices.contains(layer) ? layers[layer] : fallback.map { [$0] } ?? []
        if let first = entries.first {
            let rest = Array(entries.dropFirst())
            let next = layers.indices.contains(layer + 1) ? layers[layer + 1].first : nil
            NavigationStack(path: Binding(
                get: { rest.map(SduiNavigationDestination.init) },
                set: { [weak model] path in model?.pathChanged(rest: rest, path: path) }
            )) {
                page(first)
                    .navigationDestination(for: SduiNavigationDestination.self) { page($0.entry) }
            }
            .sheet(item: Binding(
                get: { next },
                set: { [weak model] entry in if entry == nil, let next { model?.remove(from: next.id, moves: false) } }
            )) { item in
                SduiNavigationLayer(model: model, layer: layer + 1, fallback: item, screen: screen)
                    // presentation: "sheet" は、止まれる高さを決めたシート。modal は画面いっぱい（何も付けない）。
                    .modifier(SduiSheetDetentsModifier(sheet: item.sheet))
            }
        }
    }

    /// 1 項目の画面。項目ごとに作り直す（`root` で入れ替えた最初の画面に、前の画面の状態を残さない）。
    private func page(_ entry: SduiNavigationStack.Entry) -> some View {
        let leading = model.stack.entries.firstIndex(where: { $0.id == entry.id }).map { model.stack.leading(at: $0) } ?? (entry.modal ? SduiNavigationStack.Leading.close : SduiNavigationStack.Leading.none)
        var close: (@MainActor () -> Void)?
        if leading == .close {
            close = { [weak model] in
                model?.remove(from: entry.id)
            }
        }
        // 下の層の画面だけが、自分の見た目をホストに伝える（シートの中の画面は、シートの中だけを自分の見た目にする）。
        let reportScheme: SduiScreenSchemeSink? = layer == 0 ? SduiScreenSchemeSink { [weak model] in model?.setScreenScheme($0, entry: entry.id) } : nil
        return SduiNavigationPage(content: screen(entry), close: close)
            .environment(\.sduiScreenSchemeSink, reportScheme)
            // この画面の back は、この画面から上を閉じる。この画面が開いた画面から返った結果は、中の SduiView が受け取る。
            .environment(\.sduiActionHandler, SduiNavigationEntryHandler(model: model, from: entry.id))
            .environment(\.sduiNavigationResultSource, .host(SduiHostNavigationResults(model: model, id: entry.id)))
            .modifier(SduiScreenOverlaidModifier(model: model, layer: layer))
            .id(entry.id)
    }
}

/// `layer` 番目の並びの画面に、上にシートの画面が乗っているかを伝える（後ろに見えているので動かし続け、動画だけを止める。仕様 13 節）。
struct SduiScreenOverlaidModifier: ViewModifier {
    @ObservedObject var model: SduiNavigationModel
    let layer: Int
    /// 外のホストの画面として、すでに上に乗られているか。
    @Environment(\.sduiScreenOverlaid) private var outer

    func body(content: Content) -> some View {
        content.environment(\.sduiScreenOverlaid, outer || model.stack.layers.count > layer + 1)
    }
}

/// シートの止まれる高さ（`sheet` が `nil` なら何もしない）。開いたときは、いちばん低い高さ（仕様 1.3 節）。
/// 2 つ以上の高さがあれば、掴む所（grabber）を出す（iOS の標準と同じ）。iPad の幅の広い画面では、OS がシートを中央のカードとして
/// 出し、高さは使わない（OS の出し方に従う。仕様 1.3 節）。
struct SduiSheetDetentsModifier: ViewModifier {
    let sheet: SduiSheet?
    @State private var selection: PresentationDetent?

    @ViewBuilder
    func body(content: Content) -> some View {
        if let sheet {
            let detents = sheet.detents.map(Self.detent)
            content
                .presentationDetents(Set(detents), selection: Binding(
                    get: { selection ?? Self.detent(sheet.initial) },
                    set: { selection = $0 }
                ))
                .presentationDragIndicator(detents.count > 1 ? .visible : .hidden)
        } else {
            content
        }
    }

    static func detent(_ detent: SduiSheet.Detent) -> PresentationDetent {
        switch detent {
        case .medium: .medium
        case .large: .large
        }
    }
}

/// 履歴の 1 項目の画面。モーダルの最初の画面には閉じるボタン（×）を出す。中の `SduiView` の `navigation.back` が
/// `hidden` なら出さない（`SduiView` が ``SduiNavigationPageState`` に書く）。
struct SduiNavigationPage: View {
    let content: AnyView
    let close: (@MainActor () -> Void)?
    @StateObject private var state = SduiNavigationPageState()

    var body: some View {
        content
            // ホストの画面は、入れ子の部品の中に置いても画面として扱う（バーを出す）。
            .environment(\.sduiNestedScreen, false)
            .environment(\.sduiNavigationPage, state)
            .environment(\.sduiNavigationClose, close)
            .toolbar {
                if let close, !state.backHidden, !state.drawsClose {
                    ToolbarItem(placement: .cancellationAction) { SduiCloseButton(action: close) }
                }
            }
    }
}

/// モーダルの最初の画面の閉じるボタン（×）。
struct SduiCloseButton: View {
    let action: @MainActor () -> Void

    var body: some View {
        // SF Symbols の xmark は、VoiceOver が端末の言語の「閉じる」と読む。
        Button(action: action) { Image(systemName: "xmark") }
    }
}

/// 履歴の 1 項目の画面が、開いた画面から返った結果を受け取る口（中の `SduiView` が使う）。
@MainActor
struct SduiHostNavigationResults: SduiNavigationResults {
    let model: SduiNavigationModel
    let id: Int

    var hasPending: Bool { model.stack.pendingResult?.entryID == id }

    /// この画面への受け取っていない結果があるか（購読したときの値も流す）。`@Published` は書き換える前に流すので、
    /// メインスレッドの次の回に回し、受け取るときに書き終わった履歴を読む。
    func publisher() -> AnyPublisher<Bool, Never> {
        let id = id
        return model.$stack.receive(on: DispatchQueue.main).map { $0.pendingResult?.entryID == id }.removeDuplicates()
            .eraseToAnyPublisher()
    }

    /// 受け取っていない結果を受け取る。
    func take() -> SduiNavigationStack.ResultDelivery? {
        model.takeResult(for: id)
    }
}

/// 画面の中の `SduiView` が、ホストに伝えること。
@MainActor
final class SduiNavigationPageState: ObservableObject {
    /// 画面の `navigation.back` が `hidden`。
    @Published var backHidden = false
    /// 画面が左のボタン（`navigation.leadingActions`）と一緒に × を描く（並び順を決めるため。ホストは描かない）。
    @Published var drawsClose = false
}

private struct NestedScreenKey: EnvironmentKey {
    static let defaultValue = false
}

/// 画面の `navigation.appearance` で固定した見た目を、ホストに伝える口（仕様 1.4 節）。
struct SduiScreenSchemeSink {
    let report: @MainActor (SduiColorScheme?) -> Void

    init(_ report: @escaping @MainActor (SduiColorScheme?) -> Void) {
        self.report = report
    }
}

private struct ScreenSchemeSinkKey: EnvironmentKey {
    static let defaultValue: SduiScreenSchemeSink? = nil
}

private struct ScreenOverlaidKey: EnvironmentKey {
    static let defaultValue = false
}

private struct NavigationPageKey: EnvironmentKey {
    static let defaultValue: SduiNavigationPageState? = nil
}

private struct NavigationCloseKey: EnvironmentKey {
    static let defaultValue: (@MainActor () -> Void)? = nil
}

extension EnvironmentValues {
    /// モーダルの最初の画面を閉じる（そうでない画面は `nil`）。左のボタンのある画面が、× を自分で描くのに使う。
    var sduiNavigationClose: (@MainActor () -> Void)? {
        get { self[NavigationCloseKey.self] }
        set { self[NavigationCloseKey.self] = newValue }
    }

    /// 画面（`SduiView`）の中の部品として描いているか。入れ子の `SduiView` はバーに何も付けない（Compose と同じ）。
    var sduiNestedScreen: Bool {
        get { self[NestedScreenKey.self] }
        set { self[NestedScreenKey.self] = newValue }
    }

    /// ホストの画面の上に、シートの画面が乗っているか（Compose の `SduiScreenVisibility.OVERLAID`）。
    var sduiScreenOverlaid: Bool {
        get { self[ScreenOverlaidKey.self] }
        set { self[ScreenOverlaidKey.self] = newValue }
    }

    /// ホストの下の層の 1 項目の画面が、見た目を伝える口（ホストの外・シートの中なら `nil`）。
    var sduiScreenSchemeSink: SduiScreenSchemeSink? {
        get { self[ScreenSchemeSinkKey.self] }
        set { self[ScreenSchemeSinkKey.self] = newValue }
    }

    /// ホストの 1 項目の画面（ホストの外なら `nil`）。
    var sduiNavigationPage: SduiNavigationPageState? {
        get { self[NavigationPageKey.self] }
        set { self[NavigationPageKey.self] = newValue }
    }
}
#endif

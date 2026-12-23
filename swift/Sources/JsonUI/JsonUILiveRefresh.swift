#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

extension JsonUIRenderContext {
    /// 自分だけ描き直すノードが描くときの文脈: `env` なら `scope` の `env`（`env.now` を含む）を、`state` なら `state` を、`data` なら `data`（この場所から
    /// 見えるノードの `data` を重ねたもの）を、Store の今の値にしたもの。
    /// 描き直す合図は `JsonUILiveRefresh`（`nowTicker`・`envTickers`・`stateTickers`・`dataTickers` を購読する）。
    @MainActor
    func refreshing(env: Bool, state: Bool, data: Bool = false) -> JsonUIRenderContext {
        guard env || state || data else { return self }
        var values = scope.values
        if env {
            // state と同じく比べずに入れ替える（文脈の env は最後に画面ごと描いたときの値のままなので、`==` の短絡は NFD の古い値を残しうる）。
            values[JsonUIStore.envScope] = model.store.value(at: JsonPath([JsonUIStore.envScope]))
        }
        if state {
            // 比べずに入れ替える（Swift の `==` は NFC と NFD を同じとみなすので、比べると変化を落としうる）。
            values[JsonUIStore.stateScope] = model.store.value(at: JsonPath([JsonUIStore.stateScope]))
        }
        if data {
            // 画面の data に、この場所から見えるノードの data を重ねる（描き始めたときと同じ作り方。仕様 11.1 節）。
            values[JsonUIStore.dataScope] = makeScope(dataScope).values[JsonUIStore.dataScope]
        }
        var copy = self
        copy.scope = JsonUIScope(values: values, functions: scope.functions, maxSteps: scope.maxSteps, strings: scope.strings)
        return copy
    }
}

/// 描き直しの合図（数を進めると、購読するビューが描き直す）。画面のモデルの `@Published` にすると画面全体が描き直すので、別の入れ物にする。
@MainActor
final class JsonUIRedrawTicker: ObservableObject {
    @Published private(set) var tick = 0

    func advance() {
        tick &+= 1
    }
}

/// `state` のキーごとの描き直しの合図（仕様 2.2 節）。ノードの読む範囲（``JsonUIStateReads``）ごとに 1 つ作り、`state` の変わった
/// キーがその範囲に入るものだけを進める（Kotlin の `JsonUIStateRevisions` と同じ）。
@MainActor
final class JsonUIStateTickers {
    private var tickers: [JsonUIStateReads: JsonUIRedrawTicker] = [:]

    /// `reads` を読むノードが購読する合図（初めて頼まれたときに作る）。
    func ticker(for reads: JsonUIStateReads) -> JsonUIRedrawTicker {
        if let ticker = tickers[reads] { return ticker }
        let ticker = JsonUIRedrawTicker()
        tickers[reads] = ticker
        return ticker
    }

    /// `changed`（``JsonUIStateReads/changedKeys(from:to:)``）のキーを読む範囲の合図を進める。
    func advance(_ changed: [String]) {
        for (reads, ticker) in tickers where reads.isAffected(by: changed) {
            ticker.advance()
        }
    }
}

/// `env`（`env.now` を含む）・`state`・画面の `data` を読むノードを、それが変わったときに自分だけ描き直す包み（仕様 2.2・5.4 節）。`now`・`env`・
/// `state`・`data` の合図を購読し、Store の今の値にした文脈で中のノードを描く。画面のモデル（`revision`）は購読しないので、ほかのノードは
/// 描き直さない。読まないものには、進まない合図（`JsonUIScreenModel.idleTicker`）を渡す。
struct JsonUILiveRefresh: View {
    @ObservedObject var now: JsonUIRedrawTicker
    @ObservedObject var env: JsonUIRedrawTicker
    @ObservedObject var state: JsonUIRedrawTicker
    @ObservedObject var data: JsonUIRedrawTicker
    /// `env` を読むか（`env.now` だけを読むノードも含む）。
    let readsEnv: Bool
    let readsState: Bool
    let readsData: Bool
    let view: JsonUINodeView

    var body: some View {
        var inner = view
        inner.liveRefreshed = true
        // 文脈はそのまま渡し、評価するときだけ今の値にする（子に同じ文脈を渡し、親だけが描き直したときに子を描き直さない）。
        inner.refreshEnv = readsEnv
        inner.refreshState = readsState
        inner.refreshData = readsData
        // 合図が進んだことを中のノードに渡す（`JsonUINodeView` は `Equatable` なので、同じ値のままだと SwiftUI が body を飛ばしうる）。
        inner.refreshTick = now.tick &+ env.tick &+ state.tick &+ data.tick
        return inner
    }
}

/// 画面の `navigation` を評価して標準のバーに出す（``JsonUINavigationBarModifier``）。`env.now` だけが進んだとき・`env`・`state`・画面の
/// `data` が変わったときも、バーだけ評価し直す（画面全体は描き直さない）。
struct JsonUILiveNavigationBar: ViewModifier {
    @ObservedObject var now: JsonUIRedrawTicker
    @ObservedObject var env: JsonUIRedrawTicker
    @ObservedObject var state: JsonUIRedrawTicker
    @ObservedObject var data: JsonUIRedrawTicker
    let navigation: JsonUINavigation?
    let context: JsonUIRenderContext
    let onTap: @MainActor (JsonUINavigationBar.Item) -> Void
    let search: JsonUINavigationSearchActions

    func body(content: Content) -> some View {
        let current = context.refreshing(env: true, state: true, data: true)
        let bar = navigation?.resolve(in: current.scope, report: current.report)
        return content.modifier(JsonUINavigationBarModifier(bar: bar, onTap: onTap, search: search))
    }
}
#endif

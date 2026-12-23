#if canImport(SwiftUI)
import Combine
import JsonUICore
import SwiftUI

/// 画面の遷移のホストの 1 項目の画面が、開いた画面から返った結果を受け取る口（仕様 1.5 節）。
/// `JsonUIView` が受け取り、届いたら `navigate` の `onResult` をその画面のモデルで実行する。
/// 画面の遷移を自前で描くアプリが、自分の履歴（``JsonUINavigationStack``）の結果を渡すのにも使う
/// （`jsonUINavigationResults(_:)`。Compose の `LocalJsonUINavigationResults` と同じ役目）。
@MainActor
public protocol JsonUINavigationResults {
    /// この画面への受け取っていない結果があるか。アプリの状態から求める（変わったら、口を渡したビューが描き直される値にする）。
    var hasPending: Bool { get }

    /// この画面への受け取っていない結果を受け取る（履歴から消す）。無ければ `nil`。
    /// 同じ呼び出しの中で消す（続けて呼んだら `nil`。同じ回に 2 度呼ばれても `onResult` を 2 回走らせない）。
    func take() -> JsonUINavigationStack.ResultDelivery?
}

extension View {
    /// 中の `JsonUIView` に、開いた画面から返った結果を受け取る口を渡す（`nil` なら受け取らない）。
    /// `hasPending` は、このビューを描くたびに読む。入れ子の `JsonUIView` は受け取らない。
    ///
    /// ```swift
    /// struct AppResults: JsonUINavigationResults {
    ///     @Binding var stack: JsonUINavigationStack
    ///     let id: Int
    ///     var hasPending: Bool { stack.pendingResult?.entryID == id }
    ///     func take() -> JsonUINavigationStack.ResultDelivery? { stack.takeResult(for: id) }
    /// }
    /// JsonUIView(document: document).jsonUINavigationResults(AppResults(stack: $stack, id: entry.id))
    /// ```
    @MainActor
    public func jsonUINavigationResults(_ results: (any JsonUINavigationResults)?) -> some View {
        let source: JsonUINavigationResultSource? = results.map { JsonUINavigationResultSource.app($0, pending: $0.hasPending) }
        return environment(\.jsonUINavigationResultSource, source)
    }
}

/// `JsonUIView` が結果を受け取る先。標準のホストは履歴の変化を購読し、アプリの口は描くたびに読んだ `hasPending` の変化を見る。
enum JsonUINavigationResultSource {
    case host(JsonUIHostNavigationResults)
    case app(any JsonUINavigationResults, pending: Bool)
}

/// ホストの画面への結果を受け取り、`receive` に渡す（`results` が `nil` なら何もしない）。
struct JsonUINavigationResultReceiver: ViewModifier {
    /// `onResult` の報告の場所。
    static let location = "onResult"

    let results: JsonUINavigationResultSource?
    let receive: @MainActor (JsonUINavigationStack.ResultDelivery) -> Void

    // 枝で分けない（受け取る先が変わっても、中の画面を作り直さない）。
    func body(content: Content) -> some View {
        content
            .onReceive(hostPublisher) { pending in
                if pending, case let .host(host)? = results, let delivery = host.take() { receive(delivery) }
            }
            // 画面が描かれていない間に届いた結果は、出たときに受け取る（take() で今の状態を読む）。
            .onAppear { deliverFromApp() }
            .onChange(of: appPending) { if $0 { deliverFromApp() } }
    }

    private var hostPublisher: AnyPublisher<Bool, Never> {
        if case let .host(host)? = results { return host.publisher() }
        return Empty().eraseToAnyPublisher()
    }

    private var appPending: Bool {
        if case let .app(_, pending)? = results { return pending }
        return false
    }

    private func deliverFromApp() {
        if case let .app(app, _)? = results, let delivery = app.take() { receive(delivery) }
    }
}

private struct NavigationResultSourceKey: EnvironmentKey {
    static var defaultValue: JsonUINavigationResultSource? { nil }
}

extension EnvironmentValues {
    /// 画面が結果を受け取る先（ホストの外で、アプリも渡さなければ `nil`）。
    var jsonUINavigationResultSource: JsonUINavigationResultSource? {
        get { self[NavigationResultSourceKey.self] }
        set { self[NavigationResultSourceKey.self] = newValue }
    }
}
#endif

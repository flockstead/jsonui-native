#if canImport(SwiftUI)
import Foundation
import SwiftUI

/// 締め切りのイベント（`expiresAt` と `onExpire`。仕様 1.1 節）の見張り。
extension SduiNodeView {
    /// このノードの締め切りを見張る包み。締め切りのイベントを持たないノードでは何もしない。
    ///
    /// 判定はコア（`SduiExpiry.decide`）に任せ、印はモデルが項目ごとに覚える（`SduiScreenModel.checkExpiry`）。
    /// `env.now` を読むノードとして、`env.now` が進むたびに自分だけ描き直すので（`SduiLiveRefresh`）、そのたびに判定し直す。
    func expiryWatch(scope: SduiScope) -> SduiExpiryWatch {
        guard SduiExpiry.watches(node), let binding = node.expiresAt else { return SduiExpiryWatch(input: nil) { _ in } }
        let input = SduiExpiryWatch.Input(
            expiresAt: binding.evaluate(in: scope, report: context.report),
            now: scope.values[SduiStore.envScope]?[SduiNowClock.key] ?? .null
        )
        let model = context.model
        let owner = owner
        let location = "\(location).\(SduiExpiry.key)"
        let report = context.report
        return SduiExpiryWatch(input: input) { input in
            guard model.checkExpiry(owner: owner, expiresAt: input.expiresAt, now: input.now, location: location, report: report) else { return }
            fire(SduiExpiry.event)
        }
    }
}

/// 出たときと、締め切りの値か `env.now` が変わったときに判定する（`input` が `nil` なら何もしない）。
struct SduiExpiryWatch: ViewModifier {
    /// 判定に渡すもの。比べ方は式の `==`（`strictlyEquals`）。
    struct Input: Equatable {
        let expiresAt: JsonValue
        let now: JsonValue

        static func == (a: Input, b: Input) -> Bool {
            a.expiresAt.strictlyEquals(b.expiresAt) && a.now.strictlyEquals(b.now)
        }
    }

    let input: Input?
    let check: @MainActor (Input) -> Void
    /// 今の描画の `check`（`onChange` の閉包は前の描画の `self` を持ち、前の `item` で `onExpire` を走らせてしまう）。
    @State private var latest = SduiLastMeasured<@MainActor (Input) -> Void>()

    func body(content: Content) -> some View {
        if let input {
            let _ = (latest.value = check)
            content
                .onAppear { check(input) }
                .onChange(of: input) { latest.value?($0) }
        } else {
            content
        }
    }
}
#endif

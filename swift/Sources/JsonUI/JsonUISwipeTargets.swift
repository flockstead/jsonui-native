#if canImport(SwiftUI)
import Foundation
import JsonUICore

/// 画面の中で `swipeCard`（仕様 14.4 節）が払える、重ねたカード（`swipeCards`）。出ている間 `id` で入る。
/// Kotlin の `JsonUISwipeTargets` と同じ。
///
/// - 同じ `id` のものが 2 つ以上出ていれば、後に出たものを払う（`JsonUIScrollTargets` と同じ）。
/// - 次の描画を待ってから払う（同じ列の前の `setState` で戻したカードも払えるように）。
/// - 飛ばし始めたら `handled`。カードが無い・残りが無い・飛ばしている途中なら `notHandled`（ランナーが報告して続ける）。
@MainActor
final class JsonUISwipeTargets {
    /// 飛ばし始めたら `true`。
    typealias Swiper = @MainActor (JsonUISwipeDirection) -> Bool

    private var entries: [[Unicode.Scalar]: [(token: UUID, swipe: Swiper)]] = [:]

    /// [id] の重ねたカードが出た。いちばん後に出たものにする。
    func register(_ id: String, token: UUID, _ swipe: @escaping Swiper) {
        let key = Array(id.unicodeScalars)
        var list = entries[key, default: []].filter { $0.token != token }
        list.append((token, swipe))
        entries[key] = list
    }

    /// [id] の重ねたカードが消えた。ほかのもの（[token] が違う）は残す。
    func unregister(_ id: String, token: UUID) {
        let key = Array(id.unicodeScalars)
        let list = (entries[key] ?? []).filter { $0.token != token }
        entries[key] = list.isEmpty ? nil : list
    }

    /// 次の描画を待ってから、今出ている [target] のいちばん上のカードを [direction] へ飛ばす。
    func swipe(_ target: String, _ direction: JsonUISwipeDirection) async -> JsonUIActionResult {
        // 書いた state が描かれるまで待つ（`JsonUIScrollTargets` と同じ待ち方）。
        await Task.yield()
        try? await Task.sleep(nanoseconds: 17_000_000)
        // 待つ間に列が取り消されたら払わない（ランナーは取り消しとして抜ける。Kotlin と同じ）。
        if Task.isCancelled { return .notHandled }
        return swipeNow(target, direction)
    }

    /// 待たずに、今出ている [target] のいちばん上のカードを飛ばす。
    func swipeNow(_ target: String, _ direction: JsonUISwipeDirection) -> JsonUIActionResult {
        guard let entry = entries[Array(target.unicodeScalars)]?.last, entry.swipe(direction) else { return .notHandled }
        return .handled()
    }
}
#endif

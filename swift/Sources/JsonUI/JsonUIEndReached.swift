#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// 一覧の末尾に近づいたとき（`onEndReached`）・先頭に近づいたとき（`onStartReached`。仕様 14.1 節）の処理。
/// 項目が描かれた・消えたことをモデルに伝え、実行するかはコアの `JsonUIEndReachedGate` が決める。
@MainActor
struct JsonUIEndReached {
    let model: JsonUIScreenModel
    let threshold: Int
    let edge: JsonUIEndReachedGate.Edge
    let list: JsonUIActionList
    let location: String
    let gateKey: String
    let locals: [String: JsonValue]
    let runner: JsonUIActionRunner
    /// 真を返す間は、描かれたことを伝えない（前に足した項目の位置を戻している間。``JsonUIKeepPositionBox/holds(_:)``。
    /// 下から並べる `list` を開いて下端へ合わせ終えるまで。``JsonUIBottomAnchorBox/holdsStart``）。
    var paused: (@MainActor () -> Bool)?

    func appeared(index: Int, count: Int) {
        if paused?() == true { return }
        model.itemAppeared(
            index: index, count: count, threshold: threshold, edge: edge,
            list: list, at: location, gateKey: gateKey, locals: locals, runner: runner
        )
    }

    func disappeared(index: Int, count: Int) {
        model.itemDisappeared(index: index, count: count, gateKey: gateKey)
    }
}

extension View {
    /// 遅延描画の項目が描かれた・消えたことを `endReached` に伝える。`nil` なら何もしない。
    /// 添字か項目の数が変わったら、描かれたものとして伝え直す（続きを足したあとに、見えている端の項目でまた判定する。
    /// 前に項目を足したときは添字も変わる。Compose と同じ）。`epoch` が変わったときも伝え直す（止めていた判定を、
    /// 見えている行で始め直す）。
    @ViewBuilder
    func jsonUIEndReached(_ endReached: JsonUIEndReached?, index: Int, count: Int, epoch: Int = 0) -> some View {
        if let endReached {
            modifier(JsonUIEndReachedRow(
                endReached: endReached, told: JsonUIEndReachedRow.Told(index: index, count: count, epoch: epoch)
            ))
        } else {
            self
        }
    }
}

/// 1 つの行が描かれた・消えたことを伝える。伝えた添字と数は自分で持ち、消すときはそれを使う
/// （`onChange` のクロージャが捕まえる値が前の描画か今の描画かに頼らない。先頭の判定は添字と数の両方で覚える）。
struct JsonUIEndReachedRow: ViewModifier {
    struct Told: Equatable {
        var index: Int
        var count: Int
        /// 伝え直しの合図（添字と数が同じでも、変わったら伝え直す）。
        var epoch = 0
    }

    let endReached: JsonUIEndReached
    let told: Told
    @State private var last: Told?
    /// 今の描画の ``endReached``（`onChange` の閉包は前の描画の `self` を持ち、前の `item` で読み足してしまう）。
    @State private var latest = JsonUILastMeasured<JsonUIEndReached>()

    func body(content: Content) -> some View {
        let _ = (latest.value = endReached)
        content
            // 前もって組んだだけで見えていない間は伝えない（``JsonUIShownLifecycle``。#1046）。
            .modifier(JsonUIShownLifecycle(
                appear: {
                    endReached.appeared(index: told.index, count: told.count)
                    last = told
                },
                disappear: {
                    if let last { endReached.disappeared(index: last.index, count: last.count) }
                    last = nil
                }
            ))
            .onChange(of: told) { new in
                guard let previous = last else { return }  // 描かれていない間は伝えない（出たときに伝える）。
                latest.value?.disappeared(index: previous.index, count: previous.count)
                latest.value?.appeared(index: new.index, count: new.count)
                last = new
            }
    }
}
#endif

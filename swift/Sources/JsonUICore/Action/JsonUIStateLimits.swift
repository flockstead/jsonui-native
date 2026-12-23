import Foundation

/// `setState` が書いた後の `state` の大きさの上限（仕様 9 節）。
///
/// `${state.x}` で前の値を包み直す・複製する・つなぐ JSON は、上限が無いと 1 回の実行で値を指数的に膨らませ、
/// 比較・解放の再帰でスタックがあふれたり、比較が終わらなかったり、メモリを使い切ったりする。
/// サーバの JSON は信用できない入力なので、書く前に `state` 全体を数え、超えるなら書かない。
enum JsonUIStateLimits {
    /// 入れ子の深さ（`state` のオブジェクトが 1 段目）。JSON のパースの上限と同じ。
    static let maxDepth = 512
    /// `setState` のパス・入力部品の `bind`・`scrollState`・検索欄の `bind` の区切りの数の上限（`state.` を除く）。
    static let maxPathSegments = 256
    /// 値の数（オブジェクト・配列・スカラーをそれぞれ 1 つ。同じ値を何度も持つときは出てくる回数だけ数える）。
    static let maxValues = 100_000
    /// 文字列の長さの合計（UTF-16 の単位。キーは数えない。出てくる回数だけ数える）。
    static let maxStringLength = 1_000_000

    /// 上限の内に収まった値の大きさ。
    struct Size {
        var depth = 0
        var values = 0
        var stringLength = 0

        /// どの数も `other` 以下か。
        func fits(in other: Size) -> Bool {
            depth <= other.depth && values <= other.values && stringLength <= other.stringLength
        }
    }

    /// 上限を超えていれば、どれを超えたかの説明。収まっていれば `nil`。
    static func violation(of value: JsonValue) -> String? {
        switch measure(value) {
        case .success: nil
        case let .failure(exceeded): exceeded.message
        }
    }

    /// 値の大きさ。上限を超えていれば、どれを超えたか。
    ///
    /// 数えるのは上限に届くまでで、値がどれだけ大きくても `maxValues` 個より多くはたどらない。
    /// 再帰しないで（呼んだスレッドのスタックが小さくても落ちないように。#469）、前から順にたどる。
    static func measure(_ value: JsonValue) -> Result<Size, Exceeded> {
        var size = Size()
        /// たどっている途中の容器の子と、次に見る位置。`enclosing` は子を囲む容器の数。
        struct Frame {
            let children: [JsonValue]
            var next: Int
            let enclosing: Int
        }
        func visit(_ value: JsonValue, enclosing: Int) -> Result<Frame?, Exceeded> {
            size.values += 1
            if size.values > maxValues { return .failure(Exceeded(message: "more than \(maxValues) values")) }
            let children: [JsonValue]
            switch value {
            case let .string(s):
                size.stringLength += s.utf16.count
                if size.stringLength > maxStringLength {
                    return .failure(Exceeded(message: "strings longer than \(maxStringLength) in total"))
                }
                return .success(nil)
            case let .array(items):
                children = items
            case let .object(fields):
                children = Array(fields.values)
            case .null, .bool, .number:
                return .success(nil)
            }
            if enclosing + 1 > maxDepth { return .failure(Exceeded(message: "nested more than \(maxDepth) deep")) }
            size.depth = max(size.depth, enclosing + 1)
            return .success(Frame(children: children, next: 0, enclosing: enclosing + 1))
        }
        var stack: [Frame] = []
        var current = value
        var enclosing = 0
        while true {
            switch visit(current, enclosing: enclosing) {
            case let .failure(exceeded): return .failure(exceeded)
            case let .success(frame?): stack.append(frame)
            case .success(nil): break
            }
            // 次に見る子（子を見終わった容器は捨てる）。
            while let top = stack.last, top.next >= top.children.count { stack.removeLast() }
            guard let last = stack.indices.last else { return .success(size) }
            current = stack[last].children[stack[last].next]
            enclosing = stack[last].enclosing
            stack[last].next += 1
        }
    }

    /// 超えた上限の説明。
    struct Exceeded: Error {
        let message: String
    }

    /// 書く前の `state` がすでに上限を超えているときに、その書き込みを通してよいか。
    ///
    /// 上限を超えた `state`（初めの `state`・入力欄が書いた長い文字など、`setState` を通らずに入った値）でも、
    /// 片付ける書き込みはできるように、書く値が上限の内に収まり、すでにある値を、それより大きくない値で置き換えるときだけ通す。
    /// 書く値が上限を超えていれば通さないので、値を積み上げる書き込みはここでも止まる。
    /// 書く先がまだ無いとき（`oldValue` が `nil`）は通さない（途中のオブジェクトを作って値が増えるので）。
    static func allowsShrinking(to newValue: JsonValue, from oldValue: JsonValue?) -> Bool {
        guard let oldValue, case let .success(new) = measure(newValue) else { return false }
        guard case let .success(old) = measure(oldValue) else { return true }
        return new.fits(in: old)
    }
}

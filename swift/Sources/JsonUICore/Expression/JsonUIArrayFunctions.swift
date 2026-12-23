import Foundation

/// 配列を作り替える組み込み関数（仕様 5.4 節）。どれも新しい配列を返し、元の値は変えません。
///
/// 1 つ目の引数の `null` は空の配列として読みます（まだ書いていない `state` に足せるように）。
/// 配列でも `null` でもない値・添字に整数でない値を渡したときは、ほかの関数と同じく報告なしで `null`。
/// 結果の要素数の上限は `maxCount`（`list` の項目の上限と同じ）。足して超えたら評価器が `null` にして報告します。
enum JsonUIArrayFunctions {
    /// 結果の配列の要素数の上限。
    static let maxCount = JsonUIComponent.List.maxItems

    /// 結果が上限を超えて、しかも引数のどの配列よりも長い（足したことで超えた）か。
    ///
    /// もとから上限を超える配列（サーバの JSON から入りうる）に `remove`・`move`・`slice`・`filter`・`sortBy` を使っても、
    /// `null` にして `setState` で一覧を消さないように、増えない結果には上限をかけない。
    static func exceedsLimit(_ count: Int, args: [JsonValue]) -> Bool {
        guard count > maxCount else { return false }
        let longest = args.map { if case let .array(a) = $0 { a.count } else { 0 } }.max() ?? 0
        return count > longest
    }

    static let table: [String: @Sendable ([JsonValue]) -> JsonValue] = [
        "append": append,
        "remove": remove,
        "toggle": toggle,
        "concat": concat,
        "slice": slice,
        "move": move,
        "filter": filter,
        "sortBy": sortBy,
        "every": every,
        "some": some,
    ]

    /// `null` は空の配列、配列はそのまま、ほかは読めない（`nil`）。
    private static func items(_ v: JsonValue) -> [JsonValue]? {
        switch v {
        case .null: []
        case let .array(a): a
        default: nil
        }
    }

    /// 整数の数値なら `Int`。範囲は ±2^53 に収める（それより大きい数は、どの配列でも範囲外なので丸めてよい）。
    private static func integer(_ v: JsonValue) -> Int? {
        guard case let .number(n) = v, n.isFinite, n == n.rounded() else { return nil }
        return Int(max(-9_007_199_254_740_992, min(9_007_199_254_740_992, n)))
    }

    /// `append(a, x)`: 末尾に `x` を足した配列。
    static func append(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]) else { return .null }
        return .array(a + [args[1]])
    }

    /// `remove(a, x)`: `==` で `x` と等しい要素をすべて除いた配列。
    static func remove(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]) else { return .null }
        return .array(a.filter { !$0.strictlyEquals(args[1]) })
    }

    /// `toggle(a, x)`: `x` を含んでいれば `remove`、含んでいなければ `append`。
    static func toggle(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]) else { return .null }
        if a.contains(where: { $0.strictlyEquals(args[1]) }) {
            return .array(a.filter { !$0.strictlyEquals(args[1]) })
        }
        return .array(a + [args[1]])
    }

    /// `concat(a, b)`: 2 つの配列をつないだ配列。
    static func concat(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, let a = items(args[0]), let b = items(args[1]) else { return .null }
        return .array(a + b)
    }

    /// `slice(a, from)`・`slice(a, from, to)`: `from` 以上 `to` 未満の部分。
    ///
    /// 負の添字は末尾から数える（`-1` は最後の要素）。範囲の外は端に収め、`to` が `from` 以下なら空の配列。
    static func slice(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2 || args.count == 3, let a = items(args[0]), let rawFrom = integer(args[1]) else {
            return .null
        }
        var rawTo = a.count
        if args.count == 3 {
            guard let t = integer(args[2]) else { return .null }
            rawTo = t
        }
        func clamp(_ i: Int) -> Int { i < 0 ? max(0, a.count + i) : min(a.count, i) }
        let from = clamp(rawFrom)
        let to = clamp(rawTo)
        return .array(from < to ? Array(a[from ..< to]) : [])
    }

    /// `move(a, from, to)`: `from` 番目の要素を抜き、`to` 番目に入れた配列（並べ替え）。
    ///
    /// どちらかの添字が 0〜要素数 − 1 の外なら、元の配列のまま（`setState` で一覧を消さないように）。
    static func move(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3, let a = items(args[0]), let from = integer(args[1]), let to = integer(args[2]) else {
            return .null
        }
        guard a.indices.contains(from), a.indices.contains(to) else { return .array(a) }
        var out = a
        let item = out.remove(at: from)
        out.insert(item, at: to)
        return .array(out)
    }

    /// 要素の中の `path` の値。要素がオブジェクト・配列でない・パスが無いときは `null`。
    private static func key(of element: JsonValue, at path: JsonPath) -> JsonValue {
        element.value(at: path) ?? .null
    }

    /// `filter(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素だけの配列（並びは元のまま）。
    ///
    /// パスが無い・要素がオブジェクトでないときは、その要素の値を `null` として比べる（`x` が `null` なら残る）。
    static func filter(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3, let a = items(args[0]), case let .string(raw) = args[1], let path = JsonPath(parsing: raw) else {
            return .null
        }
        return .array(a.filter { key(of: $0, at: path).strictlyEquals(args[2]) })
    }

    /// `every(a, 'path', x)`: どの要素の中の `path` の値も `==` で `x` と等しいか（空の配列・`null` は `true`）。
    ///
    /// 要素の値の読み方は `filter` と同じ。「全部が満たす」は「満たさないものが無い」で書く（`!some(a, 'size', null)`）。
    static func every(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3, let a = items(args[0]), case let .string(raw) = args[1], let path = JsonPath(parsing: raw) else {
            return .null
        }
        return .bool(a.allSatisfy { key(of: $0, at: path).strictlyEquals(args[2]) })
    }

    /// `some(a, 'path', x)`: 要素の中の `path` の値が `==` で `x` と等しい要素があるか（空の配列・`null` は `false`）。
    static func some(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 3, let a = items(args[0]), case let .string(raw) = args[1], let path = JsonPath(parsing: raw) else {
            return .null
        }
        return .bool(a.contains { key(of: $0, at: path).strictlyEquals(args[2]) })
    }

    /// `sortBy(a, 'path')`・`sortBy(a, 'path', 'desc')`: 要素の中の `path` の値で並べ替えた配列（安定）。
    ///
    /// 比べ方は `<` と同じ（数値どうし・文字列どうしだけ比べられる。文字列は UTF-16 のコード単位の順）。
    /// 数値の要素・文字列の要素・それ以外（`null`・真偽値・配列・オブジェクト・有限でない数・パスが無い）の順にまとめ、それ以外は元の並びのまま
    /// いちばん後ろに置く。`desc` は数値どうし・文字列どうしの順だけを逆にする（まとまりの順と、後ろに置く要素は変えない）。
    /// 3 つ目の引数は `'asc'` か `'desc'` だけ（ほかは `null`）。
    static func sortBy(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2 || args.count == 3, let a = items(args[0]), case let .string(raw) = args[1],
              let path = JsonPath(parsing: raw) else { return .null }
        var descending = false
        if args.count == 3 {
            guard case let .string(order) = args[2], order == "asc" || order == "desc" else { return .null }
            descending = order == "desc"
        }
        func rank(_ v: JsonValue) -> Int {
            switch v {
            // 有限でない数（アプリの値から入りうる NaN など）は順が決まらないので、それ以外のまとまりに入れる。
            case let .number(n): n.isFinite ? 0 : 2
            case .string: 1
            default: 2
            }
        }
        /// 同じまとまりの 2 つの値の順（-1・0・1）。それ以外のまとまりは 0（元の並び）。
        func order(_ l: JsonValue, _ r: JsonValue) -> Int {
            switch (l, r) {
            // 有限な数どうしだけ比べる。±Infinity は NaN・null と同じまとまりなので、大小で比べると順が推移的でなくなる（#446）。
            case let (.number(x), .number(y)) where x.isFinite && y.isFinite: x < y ? -1 : (x > y ? 1 : 0)
            case let (.string(x), .string(y)): JsonValue.utf16Less(x, y) ? -1 : (JsonValue.utf16Less(y, x) ? 1 : 0)
            default: 0
            }
        }
        let keyed = a.enumerated().map { (index: $0.offset, element: $0.element, key: key(of: $0.element, at: path)) }
        let sorted = keyed.sorted { l, r in
            let rl = rank(l.key), rr = rank(r.key)
            if rl != rr { return rl < rr }
            let o = descending ? order(r.key, l.key) : order(l.key, r.key)
            if o != 0 { return o < 0 }
            // 等しいときは元の並び（Swift の sorted は安定とは限らないので、添字で決める）。
            return l.index < r.index
        }
        return .array(sorted.map(\.element))
    }
}

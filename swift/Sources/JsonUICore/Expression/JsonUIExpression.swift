/// 構文解析済みの式（`${...}` の中身）。
public struct JsonUIExpression: Sendable, Hashable, CustomStringConvertible {
    public let source: String
    let node: ExpressionNode

    /// 式を構文解析します。上限（`JsonUIExpressionLimits`）を超える・構文が不正な場合はエラー。
    public init(parsing source: String) throws {
        self.source = source
        self.node = try Parser.parse(source)
    }

    public var description: String { source }

    /// 式を評価します。例外は投げず、型の合わない演算・存在しない参照は `null` になります。
    public func evaluate(in scope: JsonUIScope, report: JsonUIIssueReporter? = nil, location: String = "") -> JsonValue {
        var evaluator = Evaluator(scope: scope, maxSteps: scope.maxSteps)
        let value = evaluator.evaluate(node)
        if let report {
            for issue in evaluator.issues {
                report(JsonUIIssue(issue.code, at: location, issue.message))
            }
        }
        if let probe = scope.probe, !evaluator.notes.isEmpty {
            let wholePath = Evaluator.pathOf(node) != nil
            for note in evaluator.notes {
                var placed = note
                placed.location = location
                placed.source = source
                placed.wholePath = wholePath
                probe.note(placed)
            }
        }
        return value
    }
}

/// 式から参照できる名前と関数。
///
/// `state` / `data` / `env` と、テンプレートの中の一時スコープ（`item`・`index`・`result`・`args`）を
/// 同じ表に入れます。同じ名前があれば、後から足した（内側の）ものが優先です。
public struct JsonUIScope: Sendable {
    public private(set) var values: [String: JsonValue]
    public var functions: JsonUIFunctions
    /// `t(key, 値…)` が引く文言の表（16 節）。
    public var strings: JsonUIStrings
    /// 1 回の評価で訪れるノード数の上限。
    public var maxSteps: Int

    public init(
        values: [String: JsonValue] = [:],
        functions: JsonUIFunctions = JsonUIFunctions(),
        maxSteps: Int = JsonUIExpressionLimits.maxSteps,
        strings: JsonUIStrings = JsonUIStrings()
    ) {
        self.values = values
        self.functions = functions
        self.strings = strings
        self.maxSteps = maxSteps
    }

    /// 評価の間に「黙って `null`・`false` にしたもの」（無いキーを読んだ・型の合わない演算）を受け取る先。画面の状態をたどる検査
    /// （`JsonUIScreenExplorer`、#1085）だけが付ける。描画では付けない（報告にはしない。`??` で受けるのがふつうの書き方なので）。
    private(set) var probe: JsonUIEvaluationProbe?

    /// `probe` を付けた同じスコープ。
    func probing(_ probe: JsonUIEvaluationProbe?) -> JsonUIScope {
        var copy = self
        copy.probe = probe
        return copy
    }

    /// 内側のスコープ（`item` など）を足したスコープを返します。
    public func adding(_ locals: [String: JsonValue]) -> JsonUIScope {
        var copy = self
        copy.values.merge(locals) { _, inner in inner }
        return copy
    }
}

/// 式の評価が黙って `null`・`false` にしたもの 1 つ（`JsonUIScope.probe`）。
struct JsonUIEvaluationNote: Sendable, Hashable {
    enum Kind: Sendable, Hashable {
        /// オブジェクトに無いキーを読んだ。
        case undefinedRead
        /// 型の合わない演算。
        case typeMismatch
        /// 文字の定数と比べた（探索が、入力に入れる値の候補にする）。
        case comparedText
    }

    var kind: Kind
    /// `undefinedRead` は読んだパス（`state.a.b`。式の添字なら `…`）、`typeMismatch` は演算子（`+`・`==` など）、`comparedText` は文字。
    var detail: String
    var message: String
    /// 式の場所（評価を頼んだ側が付ける）。
    var location = ""
    /// 式の文字。
    var source = ""
    /// 式の全体がパス 1 つ（`state.a.b`・`state['a']`）だけか。
    var wholePath = false
}

/// `JsonUIEvaluationNote` を受け取る先（参照型。スコープは値なので、受け手を共有するために参照で持つ）。
/// 深い値の評価は大きいスタックの別のスレッドでやり直すので、受け手は別のスレッドから呼ばれうる（同じ印が 2 回届くこともある）。
final class JsonUIEvaluationProbe: Sendable {
    let note: @Sendable (JsonUIEvaluationNote) -> Void

    init(_ note: @escaping @Sendable (JsonUIEvaluationNote) -> Void) {
        self.note = note
    }
}

struct Evaluator {
    let scope: JsonUIScope
    let maxSteps: Int
    private(set) var steps = 0
    private(set) var issues: [(code: JsonUIIssue.Code, message: String)] = []
    /// 黙って `null`・`false` にしたもの（`scope.probe` があるときだけ集める。描画では作らない）。
    private(set) var notes: [JsonUIEvaluationNote] = []
    private var noting: Bool { scope.probe != nil }
    /// 無いキーを読んでも知らせない深さ。`??` の左・`? :` の条件・`&&`・`||`・`!` の中・`null` か真偽の定数と比べる側は、
    /// 無いことを確かめる書き方なので数えない。
    private var guarded = 0
    private var exhausted = false
    /// 1 回の評価で `matches` に使える照合の仕事量の残り（5.6 節）。
    private var matchBudget = JsonUIPattern.maxWork

    init(scope: JsonUIScope, maxSteps: Int) {
        self.scope = scope
        self.maxSteps = maxSteps
    }

    mutating func evaluate(_ node: ExpressionNode) -> JsonValue {
        if exhausted { return .null }
        steps += 1
        if steps > maxSteps {
            exhausted = true
            issues.append((.evaluationStepLimit, "evaluation exceeded \(maxSteps) steps"))
            return .null
        }
        let value = evaluateNode(node)
        return exhausted ? .null : value
    }

    private mutating func evaluateNode(_ node: ExpressionNode) -> JsonValue {
        switch node {
        case let .literal(v):
            return v
        case let .identifier(name):
            return scope.values[name] ?? .null
        case let .member(base, name):
            let b = evaluate(base)
            noteMissing(node, b, name)
            return Evaluator.member(b, name)
        case let .index(base, indexNode):
            let b = evaluate(base)
            let i = evaluate(indexNode)
            if case let .string(key) = i { noteMissing(node, b, key) }
            return Evaluator.index(b, i)
        case let .call(name, argNodes):
            var args: [JsonValue] = []
            for a in argNodes { args.append(evaluate(a)) }
            return call(name, args)
        case let .unary(op, x):
            if op == .not {
                guarded += 1
                let v = evaluate(x)
                guarded -= 1
                return Evaluator.unary(op, v)
            }
            let v = evaluate(x)
            if noting, v != .null, Evaluator.kind(v) != "number" { noteMismatch("-", v, nil) }
            return Evaluator.unary(op, v)
        case let .binary(op, a, b):
            return evaluateBinary(op, a, b)
        case let .conditional(c, a, b):
            guarded += 1
            let condition = evaluate(c)
            guarded -= 1
            return condition.isTruthy ? evaluate(a) : evaluate(b)
        }
    }

    /// `state.a.b`・`data['x'].value` のような、名前から始まるパスの文字（定数でない添字・パスでない式なら `nil`）。
    static func pathOf(_ node: ExpressionNode) -> String? {
        switch node {
        case let .identifier(name): return name
        case let .member(base, name): return pathOf(base).map { "\($0).\(name)" }
        case let .index(base, .literal(key)):
            guard let b = pathOf(base) else { return nil }
            if case let .string(k) = key { return "\(b).\(k)" }
            return "\(b)[\(key.canonicalJSON)]"
        default: return nil
        }
    }

    /// 無いキーの読みの場所のパス。定数でない添字は `[…]` にして、手前のパスを残す（`state.m[…]`）。
    static func pathText(_ node: ExpressionNode) -> String? {
        switch node {
        case let .identifier(name): return name
        case let .member(base, name): return pathText(base).map { "\($0).\(name)" }
        case let .index(base, index):
            guard let b = pathText(base) else { return nil }
            guard case let .literal(key) = index else { return "\(b)[…]" }
            if case let .string(k) = key { return "\(b).\(k)" }
            return "\(b)[\(key.canonicalJSON)]"
        default: return nil
        }
    }

    /// 無いキーを読んだ所を知らせる。オブジェクトに無いキーと、文字・数・真偽（中を持たない値）のメンバを読んだ所
    /// （`state.err.text` の err が文字。どちらも黙って `null`。5.3 節）。`null` のメンバは知らせない（まだ無い値を読む守りの書き方と区別できない）。
    private mutating func noteMissing(_ node: ExpressionNode, _ base: JsonValue, _ key: String) {
        guard noting, guarded == 0 else { return }
        let path = Evaluator.pathText(node) ?? "…"
        switch base {
        case let .object(fields):
            if fields.exactValue(forKey: key) == nil {
                notes.append(JsonUIEvaluationNote(kind: .undefinedRead, detail: path, message: "reads \(path), but the object has no key '\(key)'"))
            }
        case .string, .number, .bool:
            notes.append(JsonUIEvaluationNote(kind: .undefinedRead, detail: path, message: "reads \(path), but the value is a \(Evaluator.kind(base)) (no members)"))
        default:
            break
        }
    }

    private mutating func noteMismatch(_ op: String, _ l: JsonValue, _ r: JsonValue?) {
        guard noting else { return }
        let types = r.map { "\(Evaluator.kind(l)) \(op) \(Evaluator.kind($0))" } ?? Evaluator.kind(l)
        notes.append(JsonUIEvaluationNote(kind: .typeMismatch, detail: op, message: "'\(op)' on \(types)"))
    }

    /// 文字の定数と `==`・`!=` で比べた（画面の状態をたどる検査が、文字の入力の候補に足す。`comparedText`）。
    private mutating func noteCompared(_ a: ExpressionNode, _ b: ExpressionNode) {
        guard noting else { return }
        // Kotlin と同じく、左が定数なら（文字でなくても）左で決める。
        var literal: JsonValue?
        if case let .literal(v) = a { literal = v } else if case let .literal(v) = b { literal = v }
        guard let text = literal?.stringValue else { return }
        notes.append(JsonUIEvaluationNote(kind: .comparedText, detail: text, message: "compared with '\(text)'"))
    }

    /// 値の種類の名前（`typeMismatch` の文言）。
    static func kind(_ v: JsonValue) -> String {
        switch v {
        case .null: "null"
        case .bool: "boolean"
        case .number: "number"
        case .string: "string"
        case .array: "array"
        case .object: "object"
        }
    }

    /// どちらも `null` でないのに、演算が値の種類のせいで `null`・`false` になる（`==` は種類の違う値どうしで必ず偽）。
    /// `null` はふつうに来る値（読み込み前・未入力）なので数えない。
    static func mismatched(_ op: BinaryOperator, _ l: JsonValue, _ r: JsonValue) -> Bool {
        if l == .null || r == .null { return false }
        let same = kind(l) == kind(r)
        let numberOrString: Bool
        switch l {
        case .number, .string: numberOrString = true
        default: numberOrString = false
        }
        switch op {
        case .equal, .notEqual: return !same
        case .add, .less, .lessOrEqual, .greater, .greaterOrEqual: return !(same && numberOrString)
        case .subtract, .multiply, .divide, .remainder:
            if case .number = l, case .number = r { return false }
            return true
        case .and, .or, .coalesce: return false
        }
    }

    private static func isNullOrBoolLiteral(_ node: ExpressionNode) -> Bool {
        guard case let .literal(v) = node else { return false }
        switch v {
        case .null, .bool: return true
        default: return false
        }
    }

    /// 関数の呼び出し。`matches`・`t`・`replace` は報告が要るので先に見て、次に組み込みの表・配列の関数・アプリの関数の順に引く。
    /// どれにも無ければ `unknownFunction` を報告して `null`。
    private mutating func call(_ name: String, _ args: [JsonValue]) -> JsonValue {
        if name == JsonUIBuiltinFunctions.matchesName {
            return matches(args)
        }
        if name == JsonUIBuiltinFunctions.translateName {
            return translate(args)
        }
        if name == JsonUIBuiltinFunctions.replaceName {
            guard let result = JsonUIBuiltinFunctions.replace(args) else {
                issues.append((.evaluationStepLimit, "the string is longer than \(JsonUITemplate.maxLength)"))
                return .null
            }
            return result
        }
        if let builtin = JsonUIBuiltinFunctions.table[name] ?? JsonUINumberFormat.table[name] ?? JsonUIDateFunctions.table[name] ?? JsonUITimeFunctions.table[name] {
            return builtin(args)
        }
        if let arrayFunction = JsonUIArrayFunctions.table[name] {
            let result = arrayFunction(args)
            if case let .array(items) = result, JsonUIArrayFunctions.exceedsLimit(items.count, args: args) {
                issues.append((.evaluationStepLimit, "'\(name)' made \(items.count) items (limit \(JsonUIArrayFunctions.maxCount))"))
                return .null
            }
            return result
        }
        if let f = scope.functions[name] {
            return f.call(args)
        }
        issues.append((.unknownFunction, "unknown function '\(name)'"))
        return .null
    }

    /// 二項演算。`&&`・`||`・`??` は右辺を要るときだけ評価する（短絡評価）。ほかは両辺を評価して `binary` に渡す。
    private mutating func evaluateBinary(_ op: BinaryOperator, _ a: ExpressionNode, _ b: ExpressionNode) -> JsonValue {
        switch op {
        case .and:
            guarded += 1
            defer { guarded -= 1 }
            let l = evaluate(a)
            guard l.isTruthy else { return .bool(false) }
            return .bool(evaluate(b).isTruthy)
        case .or:
            guarded += 1
            defer { guarded -= 1 }
            let l = evaluate(a)
            if l.isTruthy { return .bool(true) }
            return .bool(evaluate(b).isTruthy)
        case .coalesce:
            guarded += 1
            let l = evaluate(a)
            guarded -= 1
            return l == .null ? evaluate(b) : l
        default:
            // `x == null`・`x != null` は無いことを確かめる書き方、`x == true`・`x != true` は無ければ偽とみなす書き方
            // （`state.liked[item.id] == true`）なので、x の側の無いキーは知らせない。
            let check = (op == .equal || op == .notEqual) && (Evaluator.isNullOrBoolLiteral(a) || Evaluator.isNullOrBoolLiteral(b))
            if check { guarded += 1 }
            let l = evaluate(a)
            let r = evaluate(b)
            if check { guarded -= 1 }
            if noting && Evaluator.mismatched(op, l, r) { noteMismatch(op.rawValue, l, r) }
            if op == .equal || op == .notEqual { noteCompared(a, b) }
            // `+` でつなぐ文字列も、テンプレートでつなぐのと同じ長さまで（`state.s + state.s + …` でメモリを使い切らないように）。
            if op == .add, case let .string(x) = l, case let .string(y) = r,
               x.utf16.count + y.utf16.count > JsonUITemplate.maxLength {
                issues.append((.evaluationStepLimit, "the string is longer than \(JsonUITemplate.maxLength)"))
                return .null
            }
            return Evaluator.binary(op, l, r)
        }
    }

    /// `matches(text, pattern)`。パターンの誤り・上限は報告して `null`（5.6 節）。
    private mutating func matches(_ args: [JsonValue]) -> JsonValue {
        guard args.count == 2, case let .string(text) = args[0], case let .string(source) = args[1] else {
            return .null
        }
        // 長いパターンは組み立て（size・emit）と照合が再帰で深くなるので、大きいスタックのスレッドで行う（#449）。
        let deep = source.unicodeScalars.count > JsonUIPattern.shallowLength
        let budget = matchBudget
        let outcome = JsonUIDeepStack.run(deep: deep) { () -> PatternOutcome in
            let pattern: JsonUIPattern
            do {
                pattern = try JsonUIPattern(source)
            } catch {
                return .invalid((error as? JsonUIPattern.SyntaxError)?.message ?? "\(error)")
            }
            var left = budget
            let result = pattern.matches(text, budget: &left)
            return .matched(result, left)
        }
        switch outcome {
        case let .invalid(message):
            issues.append((.invalidPattern, "invalid pattern: \(message)"))
            return .null
        case let .matched(result, left):
            matchBudget = left
            guard let result else {
                issues.append((.evaluationStepLimit, "matching exceeded \(JsonUIPattern.maxWork) steps"))
                return .null
            }
            return .bool(result)
        }
    }

    /// `matches` の組み立てと照合の結果。照合は、当たったか（仕事量を超えたら `nil`）と残りの仕事量。
    private enum PatternOutcome {
        case invalid(String)
        case matched(Bool?, Int)
    }

    /// `t(key, 値…)`。キーが表に無い・文言の `{番号}` に当たる引数が無いときは `missingString` を報告する（16 節）。
    private mutating func translate(_ args: [JsonValue]) -> JsonValue {
        guard let first = args.first, case let .string(key) = first else { return .null }
        guard let template = scope.strings.string(for: key) else {
            issues.append((.missingString, "no string for key '\(key)'"))
            return .null
        }
        var missing: [Int] = []
        guard let text = JsonUIStrings.format(template, args: Array(args.dropFirst()), missing: &missing) else {
            issues.append((.evaluationStepLimit, "the string is longer than \(JsonUITemplate.maxLength)"))
            return .null
        }
        for index in missing {
            issues.append((.missingString, "string '\(key)' needs argument {\(index)}"))
        }
        return .string(text)
    }

    static func member(_ base: JsonValue, _ name: String) -> JsonValue {
        switch base {
        case let .object(fields): fields.exactValue(forKey: name) ?? .null
        case let .array(items):
            if let i = JsonPath.index(of: name), i < items.count { items[i] } else { .null }
        default: .null
        }
    }

    static func index(_ base: JsonValue, _ index: JsonValue) -> JsonValue {
        switch (base, index) {
        case let (.object(fields), .string(key)):
            return fields.exactValue(forKey: key) ?? .null
        case let (.array(items), .number(n)):
            guard n == n.rounded(), n >= 0, n < Double(items.count) else { return .null }
            return items[Int(n)]
        default:
            return .null
        }
    }

    static func finite(_ n: Double) -> JsonValue {
        n.isFinite ? .number(n) : .null
    }

    static func unary(_ op: UnaryOperator, _ v: JsonValue) -> JsonValue {
        switch op {
        case .not: return .bool(!v.isTruthy)
        case .negate:
            guard case let .number(n) = v else { return .null }
            return finite(-n)
        }
    }

    static func binary(_ op: BinaryOperator, _ l: JsonValue, _ r: JsonValue) -> JsonValue {
        switch op {
        case .equal: return .bool(l.strictlyEquals(r))
        case .notEqual: return .bool(!l.strictlyEquals(r))
        case .add:
            switch (l, r) {
            case let (.number(a), .number(b)): return finite(a + b)
            case let (.string(a), .string(b)): return .string(a + b)
            default: return .null
            }
        case .subtract, .multiply, .divide, .remainder:
            return arithmetic(op, l, r)
        case .less, .lessOrEqual, .greater, .greaterOrEqual:
            return compare(op, l, r)
        case .and, .or, .coalesce:
            // 短絡評価のため evaluateBinary で扱う。
            return .null
        }
    }

    /// `-`・`*`・`/`・`%`。数どうしでなければ `null`、0 で割れば `null`、結果が有限でなければ `null`。
    static func arithmetic(_ op: BinaryOperator, _ l: JsonValue, _ r: JsonValue) -> JsonValue {
        guard case let .number(a) = l, case let .number(b) = r else { return .null }
        switch op {
        case .subtract: return finite(a - b)
        case .multiply: return finite(a * b)
        case .divide: return b == 0 ? .null : finite(a / b)
        default: return b == 0 ? .null : finite(a.truncatingRemainder(dividingBy: b))
        }
    }

    /// `<`・`<=`・`>`・`>=`。数どうし・文字列どうし（UTF-16 のコード単位の順）だけを比べ、ほかは `false`。
    static func compare(_ op: BinaryOperator, _ l: JsonValue, _ r: JsonValue) -> JsonValue {
        let order: Int
        switch (l, r) {
        case let (.number(a), .number(b)):
            // NaN（アプリの値から入りうる）と比べると、4 つの演算子はどれも false（IEEE 754 と同じ。Kotlin と同じ）。#445
            if a.isNaN || b.isNaN { return .bool(false) }
            order = a < b ? -1 : (a > b ? 1 : 0)
        case let (.string(a), .string(b)):
            order = JsonValue.utf16Less(a, b) ? -1 : (JsonValue.utf16Less(b, a) ? 1 : 0)
        default: return .bool(false)
        }
        switch op {
        case .less: return .bool(order < 0)
        case .lessOrEqual: return .bool(order <= 0)
        case .greater: return .bool(order > 0)
        default: return .bool(order >= 0)
        }
    }
}

extension JsonValue {
    /// 式言語の `==`。文字列はコードポイントの並びで比べます。
    ///
    /// Swift の `String` の `==` は正規化を同一視する（NFC の「が」と NFD の「か + U+3099」が等しい）ため、
    /// Kotlin と結果をそろえるためにこちらを使います。数値は整数・小数を区別しません。
    public func strictlyEquals(_ other: JsonValue) -> Bool {
        // やり直しは投げないので、false になることはない。
        JsonUIDeepStack.walk(fallback: false) { try strictlyEquals(other, depth: $0) }
    }

    /// 深い入れ子は大きいスタックのスレッドで比べる（呼んだスレッドのスタックが小さくても落ちないように。#469）。
    private func strictlyEquals(_ other: JsonValue, depth: Int?) throws -> Bool {
        switch (self, other) {
        case (.null, .null): return true
        case let (.bool(a), .bool(b)): return a == b
        case let (.number(a), .number(b)): return a == b
        case let (.string(a), .string(b)): return a.unicodeScalars.elementsEqual(b.unicodeScalars)
        case let (.array(a), .array(b)):
            guard a.count == b.count else { return false }
            let next = try JsonUIDeepStack.descend(depth)
            return try zip(a, b).allSatisfy { try $0.strictlyEquals($1, depth: next) }
        case let (.object(a), .object(b)):
            guard a.count == b.count else { return false }
            let next = try JsonUIDeepStack.descend(depth)
            return try a.allSatisfy { key, value in try b.exactValue(forKey: key).map { try value.strictlyEquals($0, depth: next) } ?? false }
        default: return false
        }
    }
}

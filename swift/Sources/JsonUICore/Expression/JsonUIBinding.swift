import Foundation

/// 文字列の中の `${式}` を構文解析したもの。
///
/// - 文字列全体が 1 つの `${}` なら、式の値の型をそのまま保つ（`"${state.quantity}"` は数値）。
/// - 文字や複数の `${}` と混ざっていれば文字列。`null` は空文字、数値は最短表現で埋め込む。
/// - `$${` は `${` という文字そのもの（エスケープ）。
public struct JsonUITemplate: Sendable, Hashable {
    enum Part: Sendable, Hashable {
        case text(String)
        case expression(JsonUIExpression?)
    }

    let parts: [Part]
    /// 読む範囲。構文解析のときに 1 回だけ求める（`${}` の多い文字列をノードごとにたどり直さない。#543）。
    /// 参照 1 つにまとめて値を小さく保つ（深い入れ子の `JsonUIBinding` を小さなスタックで比べる・たどるため。`DeepValueStackTests`）。
    private let reads: Reads
    /// `env.now` を読むか（``JsonUINowClock``）。同じく 1 回だけ求める。
    let readsNow: Bool

    /// 読む `state` のすぐ下のキー（``JsonUIStateReads``）。
    var stateReads: JsonUIStateReads { reads.state }
    /// 読む `data` のすぐ下のキー（``JsonUINode/dataReads``）。
    var dataReads: JsonUIStateReads { reads.data }
    /// 読む `env` のすぐ下のキー（``JsonUINode/envReads``）。
    var envReads: JsonUIStateReads { reads.env }

    /// 構文解析のときに求めた読む範囲（作った後は変えない）。
    private final class Reads: Sendable {
        let state: JsonUIStateReads
        let data: JsonUIStateReads
        let env: JsonUIStateReads

        init(parts: [Part]) {
            state = JsonUIStateReads.of(parts: parts)
            data = JsonUIStateReads.of(parts: parts, scope: JsonUIStore.dataScope)
            env = JsonUIStateReads.of(parts: parts, scope: JsonUIStore.envScope)
        }
    }

    init(parts: [Part]) {
        self.parts = parts
        self.reads = Reads(parts: parts)
        self.readsNow = parts.contains { part in
            if case let .expression(e?) = part { return e.node.readsEnv(JsonUINowClock.key) }
            return false
        }
    }

    /// 読む範囲は `parts` から決まるので、比べるのは `parts` だけ。
    public static func == (a: JsonUITemplate, b: JsonUITemplate) -> Bool {
        a.parts == b.parts
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(parts)
    }

    /// `${` を含むか。String.contains は書記素クラスタ単位なので（"{" + 結合文字などで外れる）、UTF-16 で探す
    /// （Kotlin の `String.contains` と同じ判定）。
    static func hasMarker(_ string: String) -> Bool {
        zip(string.utf16, string.utf16.dropFirst()).contains(where: { $0 == 0x24 && $1 == 0x7B })
    }

    /// `${` を含まない文字列なら `nil`（式としての処理が要らない）。
    /// 構文エラーの式は、報告したうえで `null` として扱います。
    static func parse(_ string: String, report: (JsonUIIssue.Code, String) -> Void) -> JsonUITemplate? {
        guard hasMarker(string) else { return nil }
        let units = Array(string.utf16)
        // 長い文字列は、構文解析の結果（と報告）を覚えて使い回す（部品を何度も使うと同じ文字列を何度も読む。#543）。
        guard units.count >= JsonUITemplateMemo.minLength else { return parse(units, report: report) }
        if let hit = JsonUITemplateMemo.shared.entry(for: units) {
            for (code, message) in hit.reports { report(code, message) }
            return hit.template
        }
        var reports: [(JsonUIIssue.Code, String)] = []
        let template = parse(units) { code, message in
            reports.append((code, message))
            report(code, message)
        }
        JsonUITemplateMemo.shared.store(.init(template: template, reports: reports), for: units)
        return template
    }

    private static func parse(_ units: [UInt16], report: (JsonUIIssue.Code, String) -> Void) -> JsonUITemplate {
        var parts: [Part] = []
        var text: [UInt16] = []
        var i = 0
        func flushText() {
            if !text.isEmpty {
                parts.append(.text(String(decoding: text, as: UTF16.self)))
                text.removeAll()
            }
        }
        while i < units.count {
            let c = units[i]
            // $${ → ${（エスケープ）
            if c == 0x24, i + 2 < units.count, units[i + 1] == 0x24, units[i + 2] == 0x7B {
                text.append(contentsOf: [0x24, 0x7B])
                i += 3
                continue
            }
            if c == 0x24, i + 1 < units.count, units[i + 1] == 0x7B {
                guard let end = closingBrace(units, from: i + 2) else {
                    report(.expressionSyntax, "unterminated '${'")
                    text.append(contentsOf: units[i...])
                    break
                }
                flushText()
                let source = String(decoding: units[(i + 2) ..< end], as: UTF16.self)
                do {
                    parts.append(.expression(try JsonUIExpression(parsing: source)))
                } catch let error as JsonUIExpressionError {
                    report(error.code, error.message)
                    parts.append(.expression(nil))
                } catch {
                    report(.expressionSyntax, "\(error)")
                    parts.append(.expression(nil))
                }
                i = end + 1
                continue
            }
            text.append(c)
            i += 1
        }
        flushText()
        return JsonUITemplate(parts: parts)
    }

    /// `${` の後ろから、文字列リテラルの外にある最初の `}` を探す。
    private static func closingBrace(_ units: [UInt16], from start: Int) -> Int? {
        var i = start
        var inString = false
        while i < units.count {
            let c = units[i]
            if inString {
                if c == 0x5C { i += 2; continue }
                if c == 0x27 { inString = false }
            } else {
                if c == 0x27 { inString = true }
                if c == 0x7D { return i }
            }
            i += 1
        }
        return nil
    }

    func evaluate(in scope: JsonUIScope, report: JsonUIIssueReporter?, location: String) -> JsonValue {
        if parts.count == 1, case let .expression(e) = parts[0] {
            return e?.evaluate(in: scope, report: report, location: location) ?? .null
        }
        var out = ""
        var length = 0
        for part in parts {
            let piece: String
            switch part {
            case let .text(t): piece = t
            case let .expression(e):
                piece = JsonUITemplate.embed(e?.evaluate(in: scope, report: report, location: location) ?? .null)
            }
            length += piece.utf16.count
            if length > Self.maxLength { return Self.tooLong(report: report, location: location) }
            out += piece
        }
        return .string(out)
    }

    /// 評価した値と、埋め込んだ値だけを `mark` で包んでつないだ文字（`text` の `format: markdown`。仕様 13.6 節）。
    /// 式は 1 回だけ評価する（報告も 1 回）。全体が 1 つの `${}` で、値が配列・オブジェクトなら、どちらも同じ値（読む側が報告する）。
    func evaluate(
        in scope: JsonUIScope, report: JsonUIIssueReporter?, location: String, markingValues mark: (String) -> String
    ) -> (value: JsonValue, marked: JsonValue) {
        if parts.count == 1, case let .expression(e) = parts[0] {
            let v = e?.evaluate(in: scope, report: report, location: location) ?? .null
            switch v {
            case .array, .object: return (v, v)
            default: return (v, .string(mark(JsonUITemplate.embed(v))))
            }
        }
        var plain = ""
        var marked = ""
        var length = 0
        for part in parts {
            switch part {
            case let .text(t):
                length += t.utf16.count
                if length > Self.maxLength { break }
                plain += t
                marked += t
            case let .expression(e):
                let v = JsonUITemplate.embed(e?.evaluate(in: scope, report: report, location: location) ?? .null)
                length += v.utf16.count
                if length > Self.maxLength { break }
                plain += v
                marked += mark(v)
            }
            if length > Self.maxLength {
                let null = Self.tooLong(report: report, location: location)
                return (null, null)
            }
        }
        return (.string(plain), .string(marked))
    }

    /// 文字や複数の `${}` をつないで作る文字列の長さの上限（UTF-16 の単位。仕様 5.5 節）。
    /// `setState` が書ける `state` の文字列の合計と同じ。`${state.s}` を何度も並べる JSON で、メモリを使い切らないように。
    static let maxLength = 1_000_000

    private static func tooLong(report: JsonUIIssueReporter?, location: String) -> JsonValue {
        report?(JsonUIIssue(.evaluationStepLimit, at: location, "the string is longer than \(maxLength)"))
        return .null
    }

    /// 文字列への埋め込み。`null` は空文字、数値は最短表現、配列・オブジェクトは正規化した JSON。
    static func embed(_ v: JsonValue) -> String {
        switch v {
        case .null: ""
        case let .bool(b): b ? "true" : "false"
        case let .number(n): JsonNumberFormat.canonical(n)
        case let .string(s): s
        case .array, .object: v.canonicalJSON
        }
    }
}

/// 長い文字列の ``JsonUITemplate`` の構文解析の結果を覚えておく表（#543）。
///
/// 構文解析は文字列だけで決まる（場所は呼ぶ側が報告に付ける）ので、同じ文字列なら結果と報告を使い回せる。部品の中身の
/// `props` が大きいと、部品を使うたびに同じ文字列を読み直し、パースの時間とメモリ（式の木）が使う回数だけ増えるため。
/// 鍵は UTF-16 の並び（正規化しない）。覚える量に上限を置き、超えたら全部捨てて覚え直す（どの画面を読んでも結果は同じ）。
final class JsonUITemplateMemo: @unchecked Sendable {
    /// 覚える文字列の長さの下限（UTF-16 の単位）。短い文字列は読み直しても安い。
    static let minLength = 256
    /// 覚える文字列の長さの合計の上限（UTF-16 の単位）。
    static let maxTotalLength = 4_000_000

    struct Entry {
        let template: JsonUITemplate
        let reports: [(JsonUIIssue.Code, String)]
    }

    static let shared = JsonUITemplateMemo()

    // entries と total は lock の中だけで読み書きする。
    private let lock = NSLock()
    private var entries: [[UInt16]: Entry] = [:]
    private var total = 0

    func entry(for units: [UInt16]) -> Entry? {
        lock.lock()
        defer { lock.unlock() }
        return entries[units]
    }

    func store(_ entry: Entry, for units: [UInt16]) {
        lock.lock()
        defer { lock.unlock() }
        guard units.count <= Self.maxTotalLength else { return }
        if total + units.count > Self.maxTotalLength {
            entries.removeAll()
            total = 0
        }
        if entries.updateValue(entry, forKey: units) == nil { total += units.count }
    }
}

/// `${}` を含みうる JSON の値を、あらかじめ構文解析しておいたもの。描画のたびに文字列を解析し直さないために使います。
public indirect enum JsonUIBinding: Sendable, Hashable {
    case constant(JsonValue)
    case template(JsonUITemplate, location: String)
    case array([JsonUIBinding])
    case object([String: JsonUIBinding])

    /// 値の中の文字列をすべて構文解析します。`location` は報告に使う場所（`body.props`）。
    public static func compile(_ value: JsonValue, location: String, report: JsonUIIssueReporter? = nil) -> JsonUIBinding {
        // やり直しは投げないので、fallback になることはない。
        JsonUIDeepStack.walk(report: report, fallback: .constant(value)) { depth, report in
            try compile(value, location: location, report: report, depth: depth)
        }
    }

    /// 深い入れ子は大きいスタックのスレッドで組み立てる（#469）。
    private static func compile(_ value: JsonValue, location: String, report: JsonUIIssueReporter?, depth: Int?) throws -> JsonUIBinding {
        switch value {
        case let .string(s):
            guard let template = JsonUITemplate.parse(s, report: { code, message in
                report?(JsonUIIssue(code, at: location, message))
            }) else { return .constant(value) }
            return .template(template, location: location)
        case let .array(items):
            let next = try JsonUIDeepStack.descend(depth)
            let compiled = try items.enumerated().map { try compile($1, location: "\(location).\($0)", report: report, depth: next) }
            if compiled.allSatisfy(\.isConstant) { return .constant(value) }
            return .array(compiled)
        case let .object(fields):
            let next = try JsonUIDeepStack.descend(depth)
            var compiled: [String: JsonUIBinding] = [:]
            for (k, v) in fields { compiled[k] = try compile(v, location: "\(location).\(k)", report: report, depth: next) }
            if compiled.values.allSatisfy(\.isConstant) { return .constant(value) }
            return .object(compiled)
        default:
            return .constant(value)
        }
    }

    public var isConstant: Bool {
        if case .constant = self { return true }
        return false
    }

    /// スコープに対して評価した値を返します。
    public func evaluate(in scope: JsonUIScope, report: JsonUIIssueReporter? = nil) -> JsonValue {
        // やり直しは投げないので、null になることはない。
        JsonUIDeepStack.walk(report: report, fallback: .null) { depth, report in
            try evaluate(in: scope, report: report, depth: depth)
        }
    }

    /// 深い入れ子は大きいスタックのスレッドで評価する（描画のたびに呼ばれるので、浅い値はこのスレッドのまま。#469）。
    private func evaluate(in scope: JsonUIScope, report: JsonUIIssueReporter?, depth: Int?) throws -> JsonValue {
        switch self {
        case let .constant(v):
            return v
        case let .template(t, location):
            return t.evaluate(in: scope, report: report, location: location)
        case let .array(items):
            let next = try JsonUIDeepStack.descend(depth)
            return try .array(items.map { try $0.evaluate(in: scope, report: report, depth: next) })
        case let .object(fields):
            let next = try JsonUIDeepStack.descend(depth)
            return try .object(fields.mapValues { try $0.evaluate(in: scope, report: report, depth: next) })
        }
    }
}

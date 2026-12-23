/// 式の構文木。
indirect enum ExpressionNode: Sendable, Hashable {
    case literal(JsonValue)
    case identifier(String)
    case member(ExpressionNode, String)
    case index(ExpressionNode, ExpressionNode)
    case call(String, [ExpressionNode])
    case unary(UnaryOperator, ExpressionNode)
    case binary(BinaryOperator, ExpressionNode, ExpressionNode)
    case conditional(ExpressionNode, ExpressionNode, ExpressionNode)

    /// 木の高さ（葉は 1）。
    var height: Int {
        switch self {
        case .literal, .identifier: 1
        case let .member(base, _): base.height + 1
        case let .index(base, i): max(base.height, i.height) + 1
        case let .call(_, args): (args.map(\.height).max() ?? 0) + 1
        case let .unary(_, x): x.height + 1
        case let .binary(_, a, b): max(a.height, b.height) + 1
        case let .conditional(c, a, b): max(c.height, a.height, b.height) + 1
        }
    }
}

enum UnaryOperator: String, Sendable, Hashable {
    case not = "!"
    case negate = "-"
}

enum BinaryOperator: String, Sendable, Hashable {
    case add = "+", subtract = "-", multiply = "*", divide = "/", remainder = "%"
    case equal = "==", notEqual = "!="
    case less = "<", lessOrEqual = "<=", greater = ">", greaterOrEqual = ">="
    case and = "&&", or = "||", coalesce = "??"
}

/// 式の構文エラー。
public struct JsonUIExpressionError: Error, Sendable, Hashable, CustomStringConvertible {
    public let code: JsonUIIssue.Code
    public let message: String
    /// エラーの位置（式の先頭からの UTF-16 のオフセット）。
    public let offset: Int

    public var description: String { "\(message) (offset \(offset))" }
}

/// 式言語の上限。Kotlin 側と同じ値にします。
public enum JsonUIExpressionLimits {
    /// 式の長さの上限（UTF-16 のコード単位）。
    public static let maxLength = 2048
    /// 構文木の高さの上限（葉は 1）。
    public static let maxHeight = 64
    /// 1 回の評価で訪れるノード数の上限。
    public static let maxSteps = 10_000
}

// MARK: - 字句解析

enum TokenKind: Sendable, Equatable {
    case number(Double)
    case string(String)
    case identifier(String)
    /// `.` の直後の数字だけの並び（`items.0`）。
    case memberDigits(String)
    case punct(String)
    case end
}

struct Token: Sendable, Equatable {
    let kind: TokenKind
    let offset: Int
}

struct Lexer {
    private let units: [UInt16]
    private var i = 0

    init(_ source: String) {
        units = Array(source.utf16)
    }

    private static let punctuations: [String] = [
        "&&", "||", "??", "==", "!=", "<=", ">=",
        "+", "-", "*", "/", "%", "<", ">", "!", "?", ":", ".", ",", "(", ")", "[", "]",
    ]

    mutating func tokenize() throws -> [Token] {
        var tokens: [Token] = []
        while true {
            skipWhitespace()
            let start = i
            guard i < units.count else {
                tokens.append(Token(kind: .end, offset: start))
                return tokens
            }
            let c = units[i]
            let afterDot = tokens.last?.kind == .punct(".")
            if afterDot, isDigit(c) {
                var digits = ""
                while i < units.count, isDigit(units[i]) {
                    digits.unicodeScalars.append(Unicode.Scalar(UInt8(units[i])))
                    i += 1
                }
                tokens.append(Token(kind: .memberDigits(digits), offset: start))
            } else if isDigit(c) {
                tokens.append(Token(kind: .number(try lexNumber()), offset: start))
            } else if c == 0x27 { // '
                tokens.append(Token(kind: .string(try lexString()), offset: start))
            } else if isIdentifierStart(c) {
                var name = ""
                while i < units.count, isIdentifierPart(units[i]) {
                    name.unicodeScalars.append(Unicode.Scalar(UInt8(units[i])))
                    i += 1
                }
                tokens.append(Token(kind: .identifier(name), offset: start))
            } else if let p = matchPunct() {
                i += p.utf16.count
                tokens.append(Token(kind: .punct(p), offset: start))
            } else {
                throw JsonUIExpressionError(code: .expressionSyntax, message: "unexpected character", offset: start)
            }
        }
    }

    private mutating func skipWhitespace() {
        while i < units.count, [0x20, 0x09, 0x0A, 0x0D].contains(units[i]) { i += 1 }
    }

    private func isDigit(_ c: UInt16) -> Bool { c >= 0x30 && c <= 0x39 }

    private func isIdentifierStart(_ c: UInt16) -> Bool {
        (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || c == 0x5F
    }

    private func isIdentifierPart(_ c: UInt16) -> Bool { isIdentifierStart(c) || isDigit(c) }

    private func matchPunct() -> String? {
        for p in Lexer.punctuations {
            let pu = Array(p.utf16)
            if i + pu.count <= units.count, Array(units[i ..< i + pu.count]) == pu { return p }
        }
        return nil
    }

    private mutating func lexNumber() throws -> Double {
        let start = i
        while i < units.count, isDigit(units[i]) { i += 1 }
        if i + 1 < units.count, units[i] == 0x2E, isDigit(units[i + 1]) {
            i += 1
            while i < units.count, isDigit(units[i]) { i += 1 }
        }
        let text = String(decoding: units[start ..< i], as: UTF16.self)
        guard let value = Double(text), value.isFinite else {
            throw JsonUIExpressionError(code: .expressionSyntax, message: "invalid number", offset: start)
        }
        return value
    }

    private mutating func lexString() throws -> String {
        let start = i
        i += 1 // '
        var out: [UInt16] = []
        while i < units.count {
            let c = units[i]
            if c == 0x27 {
                i += 1
                return String(decoding: out, as: UTF16.self)
            }
            if c == 0x5C { // \
                guard i + 1 < units.count else { break }
                let e = units[i + 1]
                switch e {
                case 0x27: out.append(0x27)
                case 0x5C: out.append(0x5C)
                case 0x6E: out.append(0x0A) // n
                case 0x74: out.append(0x09) // t
                default:
                    throw JsonUIExpressionError(code: .expressionSyntax, message: "invalid escape", offset: i)
                }
                i += 2
                continue
            }
            out.append(c)
            i += 1
        }
        throw JsonUIExpressionError(code: .expressionSyntax, message: "unterminated string", offset: start)
    }
}

// MARK: - 構文解析

/// 優先順位（低い順）: `?:` → `??` → `||` → `&&` → `== !=` → `< <= > >=` → `+ -` → `* / %` → 単項 `! -` → 後置 `. [] ()`
struct Parser {
    private let tokens: [Token]
    private var p = 0
    /// 再帰の深さ。スタックの溢れを防ぐための見張りで、高さの上限より十分大きい。
    private var depth = 0
    private static let maxRecursion = 256

    init(tokens: [Token]) {
        self.tokens = tokens
    }

    static func parse(_ source: String) throws -> ExpressionNode {
        guard source.utf16.count <= JsonUIExpressionLimits.maxLength else {
            throw JsonUIExpressionError(code: .expressionTooLong, message: "expression is too long", offset: 0)
        }
        var lexer = Lexer(source)
        let tokens = try lexer.tokenize()
        // 入れ子になりうる記号が多い式は、再帰（上限 256 段）が深くなるので、大きいスタックのスレッドで読む（#449）。
        let nesting = tokens.filter { token in
            if case let .punct(p) = token.kind { return ["(", "[", "?", "!", "-"].contains(p) }
            return false
        }.count
        return try JsonUIDeepStack.runThrowing(deep: nesting > shallowNesting) { try parse(tokens: tokens) }
    }

    /// これより多く入れ子になりうる記号があれば、大きいスタックで読む。
    private static let shallowNesting = 32

    private static func parse(tokens: [Token]) throws -> ExpressionNode {
        var parser = Parser(tokens: tokens)
        let node = try parser.parseConditional()
        guard case .end = parser.peek.kind else {
            throw JsonUIExpressionError(code: .expressionSyntax, message: "unexpected token", offset: parser.peek.offset)
        }
        guard node.height <= JsonUIExpressionLimits.maxHeight else {
            throw JsonUIExpressionError(code: .expressionTooDeep, message: "expression is too deep", offset: 0)
        }
        return node
    }

    private var peek: Token { tokens[p] }

    private mutating func advance() -> Token {
        let t = tokens[p]
        if p < tokens.count - 1 { p += 1 }
        return t
    }

    private mutating func accept(_ punct: String) -> Bool {
        if peek.kind == .punct(punct) {
            p += 1
            return true
        }
        return false
    }

    private mutating func expect(_ punct: String) throws {
        guard accept(punct) else {
            throw JsonUIExpressionError(code: .expressionSyntax, message: "expected '\(punct)'", offset: peek.offset)
        }
    }

    private mutating func enter() throws {
        depth += 1
        if depth > Parser.maxRecursion {
            throw JsonUIExpressionError(code: .expressionTooDeep, message: "expression is too deep", offset: peek.offset)
        }
    }

    mutating func parseConditional() throws -> ExpressionNode {
        try enter()
        defer { depth -= 1 }
        let condition = try parseBinary(level: 0)
        if accept("?") {
            let then = try parseConditional()
            try expect(":")
            let otherwise = try parseConditional()
            return .conditional(condition, then, otherwise)
        }
        return condition
    }

    private static let levels: [[BinaryOperator]] = [
        [.coalesce],
        [.or],
        [.and],
        [.equal, .notEqual],
        [.less, .lessOrEqual, .greater, .greaterOrEqual],
        [.add, .subtract],
        [.multiply, .divide, .remainder],
    ]

    private mutating func parseBinary(level: Int) throws -> ExpressionNode {
        guard level < Parser.levels.count else { return try parseUnary() }
        var left = try parseBinary(level: level + 1)
        while case let .punct(text) = peek.kind,
              let op = BinaryOperator(rawValue: text),
              Parser.levels[level].contains(op)
        {
            p += 1
            let right = try parseBinary(level: level + 1)
            left = .binary(op, left, right)
        }
        return left
    }

    private mutating func parseUnary() throws -> ExpressionNode {
        if accept("!") {
            try enter()
            defer { depth -= 1 }
            return .unary(.not, try parseUnary())
        }
        if accept("-") {
            try enter()
            defer { depth -= 1 }
            return .unary(.negate, try parseUnary())
        }
        return try parsePostfix()
    }

    private mutating func parsePostfix() throws -> ExpressionNode {
        var node = try parsePrimary()
        while true {
            if accept(".") {
                let t = advance()
                switch t.kind {
                case let .identifier(name): node = .member(node, name)
                case let .memberDigits(digits): node = .member(node, digits)
                default:
                    throw JsonUIExpressionError(code: .expressionSyntax, message: "expected member name", offset: t.offset)
                }
            } else if accept("[") {
                let index = try parseConditional()
                try expect("]")
                node = .index(node, index)
            } else {
                return node
            }
        }
    }

    private mutating func parsePrimary() throws -> ExpressionNode {
        let t = advance()
        switch t.kind {
        case let .number(v): return .literal(.number(v))
        case let .string(s): return .literal(.string(s))
        case let .identifier(name):
            switch name {
            case "null": return .literal(.null)
            case "true": return .literal(.bool(true))
            case "false": return .literal(.bool(false))
            default: break
            }
            if accept("(") {
                var args: [ExpressionNode] = []
                if !accept(")") {
                    repeat {
                        args.append(try parseConditional())
                    } while accept(",")
                    try expect(")")
                }
                return .call(name, args)
            }
            return .identifier(name)
        case .punct("("):
            let inner = try parseConditional()
            try expect(")")
            return inner
        default:
            throw JsonUIExpressionError(code: .expressionSyntax, message: "unexpected token", offset: t.offset)
        }
    }
}

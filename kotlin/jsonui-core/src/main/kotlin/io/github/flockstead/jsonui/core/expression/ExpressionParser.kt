package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue

/** 式の構文木。 */
internal sealed interface ExpressionNode {
    data class Literal(val value: JsonValue) : ExpressionNode
    data class Identifier(val name: String) : ExpressionNode
    data class Member(val base: ExpressionNode, val name: String) : ExpressionNode
    data class Index(val base: ExpressionNode, val index: ExpressionNode) : ExpressionNode
    data class Call(val name: String, val args: List<ExpressionNode>) : ExpressionNode
    data class Unary(val op: UnaryOperator, val operand: ExpressionNode) : ExpressionNode
    data class Binary(val op: BinaryOperator, val left: ExpressionNode, val right: ExpressionNode) : ExpressionNode
    data class Conditional(val condition: ExpressionNode, val then: ExpressionNode, val otherwise: ExpressionNode) :
        ExpressionNode

    /** 木の高さ（葉は 1）。 */
    val height: Int
        get() = when (this) {
            is Literal, is Identifier -> 1
            is Member -> base.height + 1
            is Index -> maxOf(base.height, index.height) + 1
            is Call -> (args.maxOfOrNull { it.height } ?: 0) + 1
            is Unary -> operand.height + 1
            is Binary -> maxOf(left.height, right.height) + 1
            is Conditional -> maxOf(condition.height, then.height, otherwise.height) + 1
        }
}

internal enum class UnaryOperator { NOT, NEGATE }

internal enum class BinaryOperator(val symbol: String) {
    ADD("+"),
    SUBTRACT("-"),
    MULTIPLY("*"),
    DIVIDE("/"),
    REMAINDER("%"),
    EQUAL("=="),
    NOT_EQUAL("!="),
    LESS("<"),
    LESS_OR_EQUAL("<="),
    GREATER(">"),
    GREATER_OR_EQUAL(">="),
    AND("&&"),
    OR("||"),
    COALESCE("??"),
    ;

    companion object {
        fun of(symbol: String): BinaryOperator? = entries.firstOrNull { it.symbol == symbol }
    }
}

/** 式の構文エラー。[offset] は式の先頭からの UTF-16 のオフセット。 */
public class JsonUIExpressionException(
    public val code: JsonUIIssue.Code,
    message: String,
    public val offset: Int,
) : Exception(message)

/** 式言語の上限。Swift 側と同じ値にします。 */
public object JsonUIExpressionLimits {
    /** 式の長さの上限（UTF-16 のコード単位）。 */
    public const val MAX_LENGTH: Int = 2048

    /** 構文木の高さの上限（葉は 1）。 */
    public const val MAX_HEIGHT: Int = 64

    /** 1 回の評価で訪れるノード数の上限。 */
    public const val MAX_STEPS: Int = 10_000
}

// 字句解析

internal sealed interface TokenKind {
    data class Num(val value: Double) : TokenKind
    data class Str(val value: String) : TokenKind
    data class Ident(val name: String) : TokenKind

    /** `.` の直後の数字だけの並び（`items.0`）。 */
    data class MemberDigits(val digits: String) : TokenKind
    data class Punct(val text: String) : TokenKind
    data object End : TokenKind
}

internal data class Token(val kind: TokenKind, val offset: Int)

internal class Lexer(private val source: String) {
    private var i = 0

    private fun syntax(message: String, offset: Int) =
        JsonUIExpressionException(JsonUIIssue.Code.EXPRESSION_SYNTAX, message, offset)

    fun tokenize(): List<Token> {
        val tokens = mutableListOf<Token>()
        while (true) {
            skipWhitespace()
            val start = i
            if (i >= source.length) {
                tokens += Token(TokenKind.End, start)
                return tokens
            }
            val c = source[i]
            val afterDot = tokens.lastOrNull()?.kind == TokenKind.Punct(".")
            when {
                afterDot && c.isAsciiDigit() -> {
                    while (i < source.length && source[i].isAsciiDigit()) i++
                    tokens += Token(TokenKind.MemberDigits(source.substring(start, i)), start)
                }
                c.isAsciiDigit() -> tokens += Token(TokenKind.Num(lexNumber()), start)
                c == '\'' -> tokens += Token(TokenKind.Str(lexString()), start)
                c.isIdentifierStart() -> {
                    while (i < source.length && (source[i].isIdentifierStart() || source[i].isAsciiDigit())) i++
                    tokens += Token(TokenKind.Ident(source.substring(start, i)), start)
                }
                else -> {
                    val p = PUNCTUATIONS.firstOrNull { source.startsWith(it, i) }
                        ?: throw syntax("unexpected character", start)
                    i += p.length
                    tokens += Token(TokenKind.Punct(p), start)
                }
            }
        }
    }

    private fun skipWhitespace() {
        while (i < source.length && source[i] in " \t\n\r") i++
    }

    private fun lexNumber(): Double {
        val start = i
        while (i < source.length && source[i].isAsciiDigit()) i++
        if (i + 1 < source.length && source[i] == '.' && source[i + 1].isAsciiDigit()) {
            i++
            while (i < source.length && source[i].isAsciiDigit()) i++
        }
        val value = source.substring(start, i).toDoubleOrNull()
        if (value == null || !value.isFinite()) throw syntax("invalid number", start)
        return value
    }

    private fun lexString(): String {
        val start = i
        i++ // '
        val out = StringBuilder()
        while (i < source.length) {
            val c = source[i]
            if (c == '\'') {
                i++
                return out.toString()
            }
            if (c == '\\') {
                if (i + 1 >= source.length) break
                when (source[i + 1]) {
                    '\'' -> out.append('\'')
                    '\\' -> out.append('\\')
                    'n' -> out.append('\n')
                    't' -> out.append('\t')
                    else -> throw syntax("invalid escape", i)
                }
                i += 2
                continue
            }
            out.append(c)
            i++
        }
        throw syntax("unterminated string", start)
    }

    private companion object {
        val PUNCTUATIONS = listOf(
            "&&", "||", "??", "==", "!=", "<=", ">=",
            "+", "-", "*", "/", "%", "<", ">", "!", "?", ":", ".", ",", "(", ")", "[", "]",
        )

        fun Char.isAsciiDigit() = this in '0'..'9'

        fun Char.isIdentifierStart() = this in 'A'..'Z' || this in 'a'..'z' || this == '_'
    }
}

// 構文解析

/** 優先順位（低い順）: `?:` → `??` → `||` → `&&` → `== !=` → `< <= > >=` → `+ -` → `* / %` → 単項 `! -` → 後置 `. []` */
internal class Parser private constructor(private val tokens: List<Token>) {
    private var p = 0

    /** 再帰の深さ。スタックの溢れを防ぐための見張りで、高さの上限より十分大きい。 */
    private var depth = 0

    private val peek: Token get() = tokens[p]

    private fun syntax(message: String, offset: Int = peek.offset) =
        JsonUIExpressionException(JsonUIIssue.Code.EXPRESSION_SYNTAX, message, offset)

    private fun advance(): Token {
        val t = tokens[p]
        if (p < tokens.size - 1) p++
        return t
    }

    private fun accept(punct: String): Boolean {
        if (peek.kind == TokenKind.Punct(punct)) {
            p++
            return true
        }
        return false
    }

    private fun expect(punct: String) {
        if (!accept(punct)) throw syntax("expected '$punct'")
    }

    private inline fun <T> nested(body: () -> T): T {
        depth++
        if (depth > MAX_RECURSION) {
            throw JsonUIExpressionException(JsonUIIssue.Code.EXPRESSION_TOO_DEEP, "expression is too deep", peek.offset)
        }
        try {
            return body()
        } finally {
            depth--
        }
    }

    fun parseConditional(): ExpressionNode = nested {
        val condition = parseBinary(0)
        if (accept("?")) {
            val then = parseConditional()
            expect(":")
            val otherwise = parseConditional()
            ExpressionNode.Conditional(condition, then, otherwise)
        } else {
            condition
        }
    }

    private fun parseBinary(level: Int): ExpressionNode {
        if (level >= LEVELS.size) return parseUnary()
        var left = parseBinary(level + 1)
        while (true) {
            val kind = peek.kind as? TokenKind.Punct ?: break
            val op = BinaryOperator.of(kind.text) ?: break
            if (op !in LEVELS[level]) break
            p++
            val right = parseBinary(level + 1)
            left = ExpressionNode.Binary(op, left, right)
        }
        return left
    }

    private fun parseUnary(): ExpressionNode = when {
        accept("!") -> nested { ExpressionNode.Unary(UnaryOperator.NOT, parseUnary()) }
        accept("-") -> nested { ExpressionNode.Unary(UnaryOperator.NEGATE, parseUnary()) }
        else -> parsePostfix()
    }

    private fun parsePostfix(): ExpressionNode {
        var node = parsePrimary()
        while (true) {
            node = when {
                accept(".") -> {
                    val t = advance()
                    when (val k = t.kind) {
                        is TokenKind.Ident -> ExpressionNode.Member(node, k.name)
                        is TokenKind.MemberDigits -> ExpressionNode.Member(node, k.digits)
                        else -> throw syntax("expected member name", t.offset)
                    }
                }
                accept("[") -> {
                    val index = parseConditional()
                    expect("]")
                    ExpressionNode.Index(node, index)
                }
                else -> return node
            }
        }
    }

    private fun parsePrimary(): ExpressionNode {
        val t = advance()
        return when (val k = t.kind) {
            is TokenKind.Num -> ExpressionNode.Literal(JsonValue.Number(k.value))
            is TokenKind.Str -> ExpressionNode.Literal(JsonValue.Str(k.value))
            is TokenKind.Ident -> when (k.name) {
                "null" -> ExpressionNode.Literal(JsonValue.Null)
                "true" -> ExpressionNode.Literal(JsonValue.Bool(true))
                "false" -> ExpressionNode.Literal(JsonValue.Bool(false))
                else -> if (accept("(")) {
                    val args = mutableListOf<ExpressionNode>()
                    if (!accept(")")) {
                        do {
                            args += parseConditional()
                        } while (accept(","))
                        expect(")")
                    }
                    ExpressionNode.Call(k.name, args)
                } else {
                    ExpressionNode.Identifier(k.name)
                }
            }
            TokenKind.Punct("(") -> {
                val inner = parseConditional()
                expect(")")
                inner
            }
            else -> throw syntax("unexpected token", t.offset)
        }
    }

    companion object {
        private const val MAX_RECURSION = 256

        private val LEVELS = listOf(
            setOf(BinaryOperator.COALESCE),
            setOf(BinaryOperator.OR),
            setOf(BinaryOperator.AND),
            setOf(BinaryOperator.EQUAL, BinaryOperator.NOT_EQUAL),
            setOf(BinaryOperator.LESS, BinaryOperator.LESS_OR_EQUAL, BinaryOperator.GREATER, BinaryOperator.GREATER_OR_EQUAL),
            setOf(BinaryOperator.ADD, BinaryOperator.SUBTRACT),
            setOf(BinaryOperator.MULTIPLY, BinaryOperator.DIVIDE, BinaryOperator.REMAINDER),
        )

        fun parse(source: String): ExpressionNode {
            if (source.length > JsonUIExpressionLimits.MAX_LENGTH) {
                throw JsonUIExpressionException(JsonUIIssue.Code.EXPRESSION_TOO_LONG, "expression is too long", 0)
            }
            val parser = Parser(Lexer(source).tokenize())
            val node = parser.parseConditional()
            if (parser.peek.kind != TokenKind.End) throw parser.syntax("unexpected token")
            if (node.height > JsonUIExpressionLimits.MAX_HEIGHT) {
                throw JsonUIExpressionException(JsonUIIssue.Code.EXPRESSION_TOO_DEEP, "expression is too deep", 0)
            }
            return node
        }
    }
}

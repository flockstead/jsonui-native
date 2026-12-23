package io.github.flockstead.jsonui.core.expression

/**
 * 値の中の式が読むパス（`state.tab`・`data.product.value.stock`・`item.id`）。名前から始まり `.`・定数の添字でつながる一番長いパスを、
 * 式の中から全部集める（定数でない添字は `[…]` にして手前までを残す）。画面の状態をたどる検査（#1085）が、同じ値で出し分けている
 * 兄弟（`visible`）を組にするのに使う。
 */
internal fun JsonUIBinding.readPaths(): Set<String> {
    val out = sortedSetOf<String>()
    fun visit(binding: JsonUIBinding) {
        when (binding) {
            is JsonUIBinding.Constant -> Unit
            is JsonUIBinding.Template -> for (part in binding.template.parts) {
                if (part is JsonUITemplate.Part.Expression) part.expression?.node?.let { collect(it, out) }
            }
            is JsonUIBinding.Array -> binding.items.forEach(::visit)
            is JsonUIBinding.Object -> binding.fields.values.forEach(::visit)
        }
    }
    visit(this)
    return out
}

private fun collect(node: ExpressionNode, out: MutableSet<String>) {
    path(node)?.let {
        out += it
        // 添字の中の式も読む。
        indexes(node, out)
        return
    }
    when (node) {
        is ExpressionNode.Literal, is ExpressionNode.Identifier -> Unit
        is ExpressionNode.Member -> collect(node.base, out)
        is ExpressionNode.Index -> {
            collect(node.base, out)
            collect(node.index, out)
        }
        is ExpressionNode.Call -> node.args.forEach { collect(it, out) }
        is ExpressionNode.Unary -> collect(node.operand, out)
        is ExpressionNode.Binary -> {
            collect(node.left, out)
            collect(node.right, out)
        }
        is ExpressionNode.Conditional -> {
            collect(node.condition, out)
            collect(node.then, out)
            collect(node.otherwise, out)
        }
    }
}

private fun indexes(node: ExpressionNode, out: MutableSet<String>) {
    when (node) {
        is ExpressionNode.Member -> indexes(node.base, out)
        is ExpressionNode.Index -> {
            indexes(node.base, out)
            if (node.index !is ExpressionNode.Literal) collect(node.index, out)
        }
        else -> Unit
    }
}

private fun path(node: ExpressionNode): String? = when (node) {
    is ExpressionNode.Identifier -> node.name
    is ExpressionNode.Member -> path(node.base)?.let { "$it.${node.name}" }
    is ExpressionNode.Index -> path(node.base)?.let { base ->
        when (val key = (node.index as? ExpressionNode.Literal)?.value) {
            is io.github.flockstead.jsonui.core.JsonValue.Str -> "$base.${key.value}"
            null -> "$base[…]"
            else -> "$base[${key.canonicalJson}]"
        }
    }
    else -> null
}

/**
 * 値が 1 つの `${式}` だけで、式が出し分けの書き方（パス・定数・`==`・`!=`・`!`・`&&`・`||`・`??`・`? :`。添字は定数）だけでできているか。
 * 関数・大小の比較・計算を含む式（絞り込みの「`length(x) > 2`」「`contains(…)`」など、重なって出るのが当たり前のもの）は外す
 * （check-screens の出し分けの検査が組にする式と同じ考え方）。
 */
internal fun JsonUIBinding.isSwitch(): Boolean {
    val parts = (this as? JsonUIBinding.Template)?.template?.parts ?: return false
    val node = (parts.singleOrNull() as? JsonUITemplate.Part.Expression)?.expression?.node ?: return false
    return switchShape(node)
}

private fun switchShape(node: ExpressionNode): Boolean = when (node) {
    is ExpressionNode.Literal, is ExpressionNode.Identifier -> true
    is ExpressionNode.Member -> switchShape(node.base)
    is ExpressionNode.Index -> node.index is ExpressionNode.Literal && switchShape(node.base)
    is ExpressionNode.Call -> false
    is ExpressionNode.Unary -> node.op == UnaryOperator.NOT && switchShape(node.operand)
    is ExpressionNode.Binary -> node.op in SWITCH_OPERATORS && switchShape(node.left) && switchShape(node.right)
    is ExpressionNode.Conditional -> switchShape(node.condition) && switchShape(node.then) && switchShape(node.otherwise)
}

private val SWITCH_OPERATORS = setOf(BinaryOperator.EQUAL, BinaryOperator.NOT_EQUAL, BinaryOperator.AND, BinaryOperator.OR, BinaryOperator.COALESCE)

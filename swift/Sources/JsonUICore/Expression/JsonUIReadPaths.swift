extension JsonUIBinding {
    /// 値の中の式が読むパス（`state.tab`・`data.product.value.stock`・`item.id`）。名前から始まり `.`・定数の添字でつながる一番長いパスを、
    /// 式の中から全部集める（定数でない添字は `[…]` にして手前までを残す）。画面の状態をたどる検査（#1085）が、同じ値で出し分けている
    /// 兄弟（`visible`）を組にするのに使う。Kotlin の `readPaths` と同じ。
    func readPaths() -> Set<String> {
        var out = Set<String>()
        func visit(_ binding: JsonUIBinding) {
            switch binding {
            case .constant: break
            case let .template(template, _):
                for part in template.parts {
                    if case let .expression(expression?) = part { collectReadPaths(expression.node, into: &out) }
                }
            case let .array(items): items.forEach(visit)
            case let .object(fields): fields.values.forEach(visit)
            }
        }
        visit(self)
        return out
    }

    /// 値が 1 つの `${式}` だけで、式が出し分けの書き方（パス・定数・`==`・`!=`・`!`・`&&`・`||`・`??`・`? :`。添字は定数）だけでできているか。
    /// 関数・大小の比較・計算を含む式（絞り込みの「`length(x) > 2`」「`contains(…)`」など、重なって出るのが当たり前のもの）は外す
    /// （check-screens の出し分けの検査が組にする式と同じ考え方）。
    func isSwitch() -> Bool {
        guard case let .template(template, _) = self, template.parts.count == 1,
              case let .expression(expression?) = template.parts[0] else { return false }
        return switchShape(expression.node)
    }
}

private func collectReadPaths(_ node: ExpressionNode, into out: inout Set<String>) {
    if let path = readPath(node) {
        out.insert(path)
        // 添字の中の式も読む。
        collectIndexes(node, into: &out)
        return
    }
    switch node {
    case .literal, .identifier: break
    case let .member(base, _): collectReadPaths(base, into: &out)
    case let .index(base, index):
        collectReadPaths(base, into: &out)
        collectReadPaths(index, into: &out)
    case let .call(_, args): for a in args { collectReadPaths(a, into: &out) }
    case let .unary(_, operand): collectReadPaths(operand, into: &out)
    case let .binary(_, l, r):
        collectReadPaths(l, into: &out)
        collectReadPaths(r, into: &out)
    case let .conditional(c, t, o):
        collectReadPaths(c, into: &out)
        collectReadPaths(t, into: &out)
        collectReadPaths(o, into: &out)
    }
}

private func collectIndexes(_ node: ExpressionNode, into out: inout Set<String>) {
    switch node {
    case let .member(base, _): collectIndexes(base, into: &out)
    case let .index(base, index):
        collectIndexes(base, into: &out)
        if case .literal = index {} else { collectReadPaths(index, into: &out) }
    default: break
    }
}

private func readPath(_ node: ExpressionNode) -> String? {
    switch node {
    case let .identifier(name): return name
    case let .member(base, name): return readPath(base).map { "\($0).\(name)" }
    case let .index(base, index):
        guard let b = readPath(base) else { return nil }
        guard case let .literal(key) = index else { return "\(b)[…]" }
        if case let .string(k) = key { return "\(b).\(k)" }
        return "\(b)[\(key.canonicalJSON)]"
    default: return nil
    }
}

private func switchShape(_ node: ExpressionNode) -> Bool {
    switch node {
    case .literal, .identifier: return true
    case let .member(base, _): return switchShape(base)
    case let .index(base, index):
        guard case .literal = index else { return false }
        return switchShape(base)
    case .call: return false
    case let .unary(op, operand): return op == .not && switchShape(operand)
    case let .binary(op, l, r):
        return [.equal, .notEqual, .and, .or, .coalesce].contains(op) && switchShape(l) && switchShape(r)
    case let .conditional(c, t, o): return switchShape(c) && switchShape(t) && switchShape(o)
    }
}

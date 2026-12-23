extension JsonUIDocument {
    /// パースの結果を 1 行ずつの文字列にしたもの。共有のテスト表（`schema/samples/parse`）で、
    /// Swift と Kotlin のパース結果が同じかを比べるために使います。形式は Kotlin 側と同じです。
    ///
    /// - `version 1`
    /// - `state {"a":1}`（正規化した JSON）
    /// - `data.<名前> <load> reloadOn=<パス,…>`（`paging` があれば ` paging=<items>,<cursor>,<hasMore>`、前に足すなら後ろに `,prepend`。空のパスは `.`。`refreshInterval` があれば ` refresh=<秒>`、式なら ` refresh=expr`）
    /// - `actions.<名前> <アクション列>`
    /// - `<場所> <type>[ #id][ visible][ transition=<種類>/<辺>/<ミリ秒>/<速さの変わり方>][ appear=<種類>/<辺>/<ミリ秒>/<速さの変わり方>][ sticky][ scrollEffect=<stretch,parallax:<数>,fade のうち書いたもの>][ component=<名前>]`（ノード。子 → スロットの順で深さ優先）
    /// - `<場所>.<イベント> <アクション列>`
    /// - `<場所>.menu.<番号> <role>[ icon=<名前>]` と、`onTap` があれば `<場所>.menu.<番号>.onTap <アクション列>`
    /// - `<場所>.swipeActions[ fullSwipe]` と、ボタンごとに `<場所>.swipeActions.<leading|trailing>.<番号> <role>[ icon=<名前>]`・
    ///   `onTap` があれば `<場所>.swipeActions.<leading|trailing>.<番号>.onTap <アクション列>`
    ///
    /// アクション列は `type` をカンマでつなぎ、`finally` があれば ` | finally ` の後に続けます。
    func outline() -> [String] {
        var lines = ["version \(version)", "state \(state.canonicalJSON)"]
        Self.outlineData(data, location: "data", into: &lines)
        for key in actions.keys.sorted(by: JsonValue.utf16Less) {
            lines.append("actions.\(key) \(Self.outlineList(actions[key] ?? .empty))")
        }
        Self.outlineNode(body, location: "body", into: &lines)
        return lines
    }

    static func outlineList(_ list: JsonUIActionList) -> String {
        var s = list.steps.map(\.typeName).joined(separator: ",")
        if !list.finally.isEmpty {
            s += " | finally " + list.finally.map(\.typeName).joined(separator: ",")
        }
        return s
    }

    static func outlineData(_ data: [String: JsonUIDataSource], location: String, into lines: inout [String]) {
        for key in data.keys.sorted(by: JsonValue.utf16Less) {
            guard let source = data[key] else { continue }
            let reloadOn = source.reloadOn.map(\.description).joined(separator: ",")
            var line = "\(location).\(key) \(source.load.rawValue) reloadOn=\(reloadOn)"
            if let p = source.paging {
                // 値そのもの（空のパス）は "." と書く。
                func show(_ path: JsonPath?) -> String { path.map { $0.isRoot ? "." : $0.description } ?? "" }
                line += " paging=\(show(p.items)),\(show(p.cursor)),\(show(p.hasMore))"
                if p.direction == .prepend { line += ",prepend" }
            }
            if let r = source.refreshInterval { line += " refresh=\(JsonNumberFormat.canonical(r))" }
            if source.refreshIntervalExpression != nil { line += " refresh=expr" }
            lines.append(line)
        }
    }

    static func outlineNode(_ node: JsonUINode, location: String, into lines: inout [String]) {
        var line = "\(location) \(node.type)"
        if let id = node.id { line += " #\(id)" }
        if node.visible != nil { line += " visible" }
        if let t = node.transition {
            line += " transition=\(t.kind.rawValue)/\(t.edge.rawValue)/\(JsonValue.number(t.animation.duration).canonicalJSON)/\(t.animation.curve.rawValue)"
        }
        if let a = node.appear {
            line += " appear=\(a.kind.rawValue)/\(a.edge.rawValue)/\(JsonValue.number(a.animation.duration).canonicalJSON)/\(a.animation.curve.rawValue)"
        }
        if node.sticky != nil { line += " sticky" }
        if let e = node.scrollEffect {
            let parts = (e.stretch ? ["stretch"] : []) + (e.parallax > 0 ? ["parallax:\(JsonValue.number(e.parallax).canonicalJSON)"] : [])
                + (e.fade ? ["fade"] : [])
            line += " scrollEffect=\(parts.joined(separator: ","))"
        }
        if let args = node.componentArgs { line += " component=\(args.name)" }
        lines.append(line)
        outlineData(node.data, location: "\(location).data", into: &lines)
        for key in node.events.keys.sorted(by: JsonValue.utf16Less) {
            lines.append("\(location).\(key) \(outlineList(node.events[key] ?? .empty))")
        }
        for (i, item) in node.menu.enumerated() {
            lines.append("\(location).menu.\(i) \(item.role.rawValue)" + (item.icon.map { " icon=\($0)" } ?? ""))
            if !item.onTap.isEmpty {
                lines.append("\(location).menu.\(i).onTap \(outlineList(item.onTap))")
            }
        }
        if let swipe = node.swipeActions {
            lines.append("\(location).swipeActions" + (swipe.fullSwipe ? " fullSwipe" : ""))
            for (edge, items) in [("leading", swipe.leading), ("trailing", swipe.trailing)] {
                for (i, item) in items.enumerated() {
                    let at = "\(location).swipeActions.\(edge).\(i)"
                    lines.append("\(at) \(item.role.rawValue)" + (item.icon.map { " icon=\($0)" } ?? ""))
                    if !item.onTap.isEmpty { lines.append("\(at).onTap \(outlineList(item.onTap))") }
                }
            }
        }
        for (i, child) in node.children.enumerated() {
            outlineNode(child, location: "\(location).children.\(i)", into: &lines)
        }
        for key in node.slots.keys.sorted(by: JsonValue.utf16Less) {
            if let slot = node.slots[key] {
                outlineNode(slot, location: "\(location).\(key)", into: &lines)
            }
        }
    }
}

import Foundation

/// 画面の `components` に書いた部品を使うノード（`{"type": "@component/名前", "args": {…}}`）の引数（仕様 1.6 節）。
///
/// パースのときに部品の `body` を使う場所に展開し、展開したノードの ``JsonUINode/componentArgs`` に入れます。
/// 描くときは、使う側のスコープで ``locals(in:report:)`` を評価し、部品の中ではその結果だけを一時スコープ（`args`）にします
/// （使う側の `item`・`index` などは部品の中から見えない。`state`・`data`・`env` は画面のものが見える）。
public struct JsonUIComponentArgs: Sendable, Hashable {
    /// 部品の名前（`@component/` の後ろ）。描き方には使わない（報告・道具で部品を見分けるため）。
    public let name: String
    /// 使う側が書いた `args`（宣言に無いキーは除いたもの）を構文解析したもの。使う側のスコープで評価する。
    let binding: JsonUIBinding
    /// 部品が宣言した引数の既定値。使う側が書かなかった引数に入れる。式は評価しない。
    let defaults: [String: JsonValue]

    /// 部品の中の一時スコープ（`["args": {…}]`）。`scope` は使う側のスコープ（使う側の一時スコープを含む）。
    public func locals(in scope: JsonUIScope, report: JsonUIIssueReporter?) -> [String: JsonValue] {
        var args = binding.evaluate(in: scope, report: report).objectValue ?? [:]
        for (key, value) in defaults where args.index(forKey: key) == nil {
            args[key] = value
        }
        return ["args": .object(args)]
    }
}

/// 部品の展開の上限（仕様 1.6 節）。
enum JsonUIComponentLimits {
    /// 部品の中で部品を使う入れ子の深さの上限（画面から使った部品が 1）。超えた使い方は報告して読み飛ばす。
    static let maxDepth = 8
    /// 1 つの画面で部品を展開する回数の上限。超えた使い方は報告して読み飛ばす。
    static let maxExpansions = 1000
    /// 1 つの画面で、部品を展開して作るノードの数の上限（中身が大きい部品を何度も使っても木が膨らみすぎないように）。
    /// 超えたノードは読み飛ばし、最初の 1 つだけを報告する。
    static let maxExpandedNodes = 10_000
    /// 部品を展開したあとの木の、ノードの深さの上限（根が 1。部品の使い方は中身のルートに置き換わるので数えない）。
    /// 手で書いた JSON が入れ子の上限（512）で届く深さを超えないように。超えたノードは読み飛ばし、最初の 1 つだけを報告する。
    static let maxTreeDepth = 512
}

/// 画面の `components` の表（と、アプリが渡した部品の束 ``JsonUIComponentLibrary`` の部品）と、展開の途中の状態。
/// パースは 1 スレッドで同期的に行う。
final class JsonUIComponentTable {
    static let prefix = "@component/"
    static let usageKeys: Set<String> = ["type", "args", "id", "visible", "sticky", "transition", "appear", "swipeActions", "scrollEffect"]

    struct Definition {
        /// 宣言した引数と既定値。
        var args: [String: JsonValue]
        /// 部品の中身。読めなければ `nil`（定義の場所に報告済み。使う所では黙って読み飛ばす）。
        var body: JsonValue?
        /// 部品の束（``JsonUIComponentLibrary``）の部品か。束の部品の中で使う部品は、束の中だけから探す。
        var fromLibrary = false
        /// 中身が `env.now` を読むか（束の部品だけ使う。画面の部品は画面の JSON ごと調べる）。
        var readsNow = false
    }

    /// 展開している部品（外側から順）。名前と、部品の束の部品か。
    struct Expanding {
        var name: String
        var fromLibrary: Bool
    }

    var definitions: [String: Definition] = [:]
    /// 部品の束の部品。画面の `components` に同じ名前が無いときに使う（仕様 1.6 節）。
    var library: [String: Definition] = [:]
    /// 展開した束の部品のどれかが `env.now` を読むか。
    var libraryReadsNow = false
    /// 定義の中身を確かめているところ（入れ子の部品は展開せずに、名前と引数だけを確かめる）。
    var checkingOnly = false
    /// 展開している部品（外側から順）。循環と深さを見る。
    var stack: [Expanding] = []
    var expansions = 0
    /// 展開して作ったノードの数（``JsonUIComponentLimits/maxExpandedNodes`` まで）。
    var expandedNodes = 0
    /// 今読んでいるノードの深さ（根が 1。部品の使い方は数えない）。
    var depth = 0
    /// 深さの上限を超えたことを報告したか（最初の 1 回だけ報告する）。
    var reportedDepth = false
    /// 展開そのものの報告（循環・深さ・回数）。展開の中の報告は捨てるので、別にためて最後に足す。
    var expansionIssues: [JsonUIIssue] = []

    /// 展開の中で作るノードを 1 つ数える。上限を超えたら（最初の 1 回だけ）報告して `false`。
    func countExpandedNode(at location: String) -> Bool {
        guard !stack.isEmpty, !checkingOnly else { return true }
        expandedNodes += 1
        guard expandedNodes > JsonUIComponentLimits.maxExpandedNodes else { return true }
        if expandedNodes == JsonUIComponentLimits.maxExpandedNodes + 1 {
            expansionIssues.append(JsonUIIssue(
                .invalidNode, at: location, "components expand to more than \(JsonUIComponentLimits.maxExpandedNodes) nodes"
            ))
        }
        return false
    }

    /// 深さ [depth] のノードを読んでよいか。展開の中で ``JsonUIComponentLimits/maxTreeDepth`` を超えたら（最初の 1 回だけ）報告して `false`。
    func allowsDepth(_ depth: Int, at location: String) -> Bool {
        guard !stack.isEmpty, !checkingOnly, depth > JsonUIComponentLimits.maxTreeDepth else { return true }
        if !reportedDepth {
            reportedDepth = true
            expansionIssues.append(JsonUIIssue(
                .invalidNode, at: location, "components expand deeper than \(JsonUIComponentLimits.maxTreeDepth) levels"
            ))
        }
        return false
    }

    /// [name] の部品の定義。束の部品の中では束だけから、それ以外では画面の `components` を先に、無ければ束から探す
    /// （画面の部品は束の同じ名前の部品より優先する。束の部品は、使う画面によって中身が変わらない）。
    func definition(named name: String) -> Definition? {
        if stack.last?.fromLibrary == true { return library.exactValue(forKey: name) }
        return definitions.exactValue(forKey: name) ?? library.exactValue(forKey: name)
    }

    /// `@component/名前` なら名前（空もある）、そうでなければ `nil`。
    static func name(of type: String) -> String? {
        let p = Array(prefix.unicodeScalars)
        let t = Array(type.unicodeScalars)
        guard t.count >= p.count, Array(t[0 ..< p.count]) == p else { return nil }
        var s = String.UnicodeScalarView()
        s.append(contentsOf: t[p.count...])
        return String(s)
    }

    /// ルートの `components` を読み、各定義の中身を確かめる。報告は `components.<名前>…` に出す。
    /// [library] は部品の束の部品（画面の部品の中身からも使える。中身は束をパースしたときに確かめてある）。
    static func parse(
        _ value: JsonValue?, library: [String: Definition] = [:], issues: inout [JsonUIIssue]
    ) -> JsonUIComponentTable {
        let table = JsonUIComponentTable()
        table.library = library
        guard let value, value != .null else { return table }
        guard case let .object(entries) = value else {
            issues.append(JsonUIIssue(.invalidNode, at: "components", "components must be an object"))
            return table
        }
        let names = entries.keys.sorted(by: JsonValue.utf16Less)
        for name in names {
            guard let definition = parseDefinition(entries[name] ?? .null, at: "components.\(name)", issues: &issues) else { continue }
            table.definitions[name] = definition
        }
        table.checkBodies(names, issues: &issues)
        return table
    }

    /// 1 つの定義（`args` と `body`）を読む。オブジェクトでなければ報告して `nil`。
    /// `body` が無い・別の部品を使うなら報告して中身の無い定義にする（使う所で展開しない）。
    private static func parseDefinition(_ value: JsonValue, at: String, issues: inout [JsonUIIssue]) -> Definition? {
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidNode, at: at, "a component must be an object with 'body'"))
            return nil
        }
        for key in f.keys.sorted(by: JsonValue.utf16Less) where key != "args" && key != "body" {
            issues.append(JsonUIIssue(.invalidNode, at: "\(at).\(key)", "unknown component key '\(key)'"))
        }
        var args: [String: JsonValue] = [:]
        if let a = f["args"], a != .null {
            if case let .object(declared) = a { args = declared } else {
                issues.append(JsonUIIssue(.invalidNode, at: "\(at).args", "args must be an object of default values"))
            }
        }
        var body = f["body"]
        if body == nil || body == .null {
            issues.append(JsonUIIssue(.invalidNode, at: "\(at).body", "a component needs a 'body' node"))
            body = nil
        } else if case let .object(b) = body ?? .null, let type = b["type"]?.stringValue, Self.name(of: type) != nil {
            issues.append(JsonUIIssue(.invalidNode, at: "\(at).body.type", "a component's body can't be another component"))
            body = nil
        }
        return Definition(args: args, body: body)
    }

    /// 各定義の中身を 1 回だけ確かめる（使う所では同じ報告を出さない）。読めない中身は消す。
    private func checkBodies(_ names: [String], issues: inout [JsonUIIssue]) {
        checkingOnly = true
        for name in names {
            guard let body = definitions[name]?.body else { continue }
            let at = "components.\(name).body"
            var checked = body
            if case var .object(b) = body {
                for key in ["visible", "sticky", "swipeActions"] where b[key] != nil && b[key] != .null {
                    issues.append(JsonUIIssue(.invalidNode, at: "\(at).\(key)", "write '\(key)' on the node that uses the component"))
                }
                // 書けないキーの式は確かめない（同じ場所に 2 つ報告しない）。
                b["visible"] = nil
                b["sticky"] = nil
                b["swipeActions"] = nil
                checked = .object(b)
            }
            if JsonUINode.parse(checked, location: at, issues: &issues, components: self) == nil {
                definitions[name]?.body = nil
            }
        }
        checkingOnly = false
    }
}

extension JsonUINode {
    /// 部品を使うノードを読む。定義を確かめているときは名前と引数だけを見て、中身の無いノードを返す。
    static func parseComponentUse(
        _ f: [String: JsonValue], type: String, name: String, location: String,
        issues: inout [JsonUIIssue], components table: JsonUIComponentTable
    ) -> JsonUINode? {
        for key in f.keys.sorted(by: JsonValue.utf16Less) where !JsonUIComponentTable.usageKeys.contains(key) {
            issues.append(JsonUIIssue(
                .invalidNode, at: "\(location).\(key)", "a component use takes only type, args, id, visible, sticky, transition, appear, swipeActions and scrollEffect"
            ))
        }
        guard let definition = table.definition(named: name) else {
            issues.append(JsonUIIssue(.invalidNode, at: "\(location).type", "no component named '\(name)' in components"))
            return nil
        }
        let given = parseGivenArgs(f["args"], name: name, definition: definition, location: location, issues: &issues)
        var collected: [JsonUIIssue] = []
        let args = JsonUIComponentArgs(
            name: name, binding: compileCollecting(.object(given), location: "\(location).args", into: &collected), defaults: definition.args
        )
        var id: String?
        if let i = f["id"], i != .null {
            if let s = i.stringValue { id = s } else {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).id", "id must be a string"))
            }
        }
        let visible = f["visible"].flatMap { $0 == .null ? nil : compileCollecting($0, location: "\(location).visible", into: &collected) }
        let sticky = f["sticky"].flatMap { $0 == .null ? nil : compileCollecting($0, location: "\(location).sticky", into: &collected) }
        let transitionIssues = IssueBox()
        let transitionReader = PropReader(props: f, location: location, code: .invalidNode, report: { transitionIssues.append($0) })
        let transition = transitionReader.transition("transition")
        let appear = transitionReader.transition("appear")
        issues.append(contentsOf: transitionIssues.items)
        let swipeActions = JsonUISwipeActions.parse(f["swipeActions"], location: "\(location).swipeActions", issues: &issues)
        let scrollEffect = JsonUIScrollEffect.parse(f["scrollEffect"], location: "\(location).scrollEffect", issues: &issues)
        issues.append(contentsOf: collected)

        if table.checkingOnly {
            return JsonUINode(
                type: type, id: id, props: .object([:]), propsBinding: .constant(.object([:])), children: [], visible: visible,
                transition: transition, appear: appear, sticky: sticky, events: [:], menu: [], data: [:], slots: [:], fields: [:], componentArgs: args,
                swipeActions: swipeActions, scrollEffect: scrollEffect
            )
        }
        guard let body = definition.body else { return nil }
        if let limit = expansionLimit(name: name, definition: definition, table: table) {
            table.expansionIssues.append(JsonUIIssue(.invalidNode, at: "\(location).type", limit))
            return nil
        }
        guard var node = expand(body, name: name, definition: definition, location: location, table: table) else { return nil }
        node.id = id ?? node.id
        node.visible = visible
        node.sticky = sticky
        node.transition = transition ?? node.transition
        node.appear = appear ?? node.appear
        node.swipeActions = swipeActions
        node.scrollEffect = scrollEffect ?? node.scrollEffect
        node.componentArgs = args
        return node
    }

    /// 使う所の `args`。オブジェクトでなければ報告して空。定義に無い引数は報告して除く。
    private static func parseGivenArgs(
        _ value: JsonValue?, name: String, definition: JsonUIComponentTable.Definition, location: String, issues: inout [JsonUIIssue]
    ) -> [String: JsonValue] {
        var given: [String: JsonValue] = [:]
        if let value, value != .null {
            if case let .object(o) = value { given = o } else {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).args", "args must be an object"))
            }
        }
        for key in given.keys.sorted(by: JsonValue.utf16Less) where definition.args.exactValue(forKey: key) == nil {
            issues.append(JsonUIIssue(.invalidNode, at: "\(location).args.\(key)", "component '\(name)' has no arg '\(key)'"))
            given[key] = nil
        }
        return given
    }

    /// 展開すると止まらない・大きくなりすぎるときの理由（自分を使う・入れ子が深すぎる・展開の回数が多すぎる）。展開してよければ `nil`。
    private static func expansionLimit(name: String, definition: JsonUIComponentTable.Definition, table: JsonUIComponentTable) -> String? {
        if table.stack.contains(where: {
            $0.fromLibrary == definition.fromLibrary && $0.name.unicodeScalars.elementsEqual(name.unicodeScalars)
        }) {
            return "component '\(name)' uses itself"
        }
        if table.stack.count >= JsonUIComponentLimits.maxDepth {
            return "components are nested more than \(JsonUIComponentLimits.maxDepth) levels"
        }
        if table.expansions >= JsonUIComponentLimits.maxExpansions {
            return "a screen expands components more than \(JsonUIComponentLimits.maxExpansions) times"
        }
        return nil
    }

    /// 定義の中身を展開する。中身の報告は定義の場所に出したので、ここでは捨てる。
    private static func expand(
        _ body: JsonValue, name: String, definition: JsonUIComponentTable.Definition, location: String, table: JsonUIComponentTable
    ) -> JsonUINode? {
        table.expansions += 1
        if definition.readsNow { table.libraryReadsNow = true }
        table.stack.append(.init(name: name, fromLibrary: definition.fromLibrary))
        var quiet: [JsonUIIssue] = []
        let expanded = parse(body, location: location, issues: &quiet, components: table)
        table.stack.removeLast()
        return expanded
    }
}

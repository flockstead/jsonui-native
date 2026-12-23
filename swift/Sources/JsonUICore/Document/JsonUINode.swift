/// UI のノード。
///
/// 共通のキー（`type`・`id`・`props`・`children`・`visible`・`transition`・`appear`・`sticky`・`expiresAt`・`data`・`menu`・`swipeActions`・`scrollEffect`・`on*`）以外に、
/// ノードを値に持つキー（`async` の `content`・`loading`・`error` など）は「スロット」として読みます。
/// それ以外のキーは `fields` にそのまま残します。
public struct JsonUINode: Sendable, Hashable {
    public internal(set) var type: String
    public internal(set) var id: String?
    /// コンポーネント固有のプロパティ（JSON のまま）。
    public internal(set) var props: JsonValue
    /// `props` の `${}` を構文解析したもの。
    public internal(set) var propsBinding: JsonUIBinding
    public internal(set) var children: [JsonUINode]
    /// 表示するか（式を書ける）。省略時は表示する。
    public internal(set) var visible: JsonUIBinding?
    /// `visible` が変わって出入りするときの動き（仕様 1.1 節）。無ければ動かさずに出し入れする。
    public internal(set) var transition: JsonUITransition?
    /// 初めて画面の見える範囲に入ったときに一度だけ動かす、出てくるときの動き（仕様 1.1 節「出現の動き」。判定は ``JsonUIAppear``）。
    /// 書き方は `transition` と同じ。無ければ動かさない。
    public internal(set) var appear: JsonUITransition? = nil
    /// 縦の `scroll` の中で上に貼り付くか（式を書ける。仕様 1.1 節）。省略時は貼り付かない。
    /// 読むのは親の `scroll` で、区切り方は ``JsonUIScrollSection/sections(of:in:report:)`` が決める。
    public internal(set) var sticky: JsonUIBinding?
    /// 締め切り（式を書ける。仕様 1.1 節「締め切りのイベント」）。達したら `onExpire` を 1 回だけ走らせる（判定は ``JsonUIExpiry``）。
    /// 省略・`null` なら締め切りは無い。
    public internal(set) var expiresAt: JsonUIBinding? = nil
    /// イベント名（`onTap` など）→ アクション列。
    public internal(set) var events: [String: JsonUIActionList]
    /// 押すと開くメニュー（`button`・`icon` だけ。仕様 13 節）。空ならメニューは無い。
    public internal(set) var menu: [JsonUIMenuItem]
    /// このノードの子孫から参照できるデータソース。
    public internal(set) var data: [String: JsonUIDataSource]
    /// ノードを値に持つ、共通でないキー。
    public internal(set) var slots: [String: JsonUINode]
    /// 上のどれにも当たらないキー（`async` の `source` など）。
    public internal(set) var fields: [String: JsonValue]
    /// 画面の `components` の部品を展開したノードなら、その引数（仕様 1.6 節）。描くときは使う側のスコープで
    /// ``JsonUIComponentArgs/locals(in:report:)`` を評価し、このノードから下はその一時スコープだけで描く。
    /// `visible`・`sticky` は使う側に書いたもので、使う側のスコープで評価する。
    public internal(set) var componentArgs: JsonUIComponentArgs? = nil
    /// 一覧の行を横に払うと出すボタン（仕様 14.1 節）。効くのは縦の `list` の `template` のルートだけ。部品を使うノードでは使う側に書いたもの。無ければ `nil`。
    public internal(set) var swipeActions: JsonUISwipeActions? = nil
    /// スクロールの位置に合わせて見た目を変える効果（仕様 13.9 節）。効くのは自分でスクロールする縦の `scroll` のすぐ中の子だけ。
    /// 部品を使うノードでは、使う側に書いたものが中身のルートのものに代わる。無ければ `nil`。
    public internal(set) var scrollEffect: JsonUIScrollEffect? = nil

    /// 描くときに評価する式が `env.now` を読むか（``JsonUINowClock/reads(node:)``）。`env.now` だけが進んだときは、これが真の
    /// ノードだけを描き直す（仕様 5.4 節）。パースの終わり（部品を展開した後）に 1 回だけ求める。
    public internal(set) var readsNow = false
    /// 描くときに読む `state` の範囲（``JsonUIStateReads/of(node:)``）。`state` が変わったときは、変わったキーを読むノードだけを
    /// 描き直す（仕様 2.2 節）。パースの終わり（部品を展開した後）に 1 回だけ求める。
    public internal(set) var stateReads = JsonUIStateReads.none
    /// 描くときに読む `data` のすぐ下のキー（データソースの名前。``JsonUIStateReads/of(node:scope:)``）。画面の `data` が変わったときは、
    /// 変わったキーを読むノードだけを描き直す（仕様 2.2 節）。パースの終わりに 1 回だけ求める。
    public internal(set) var dataReads = JsonUIStateReads.none
    /// 描くときに読む `env` のすぐ下のキー（``JsonUIStateReads/of(node:scope:)``）。アプリが `env` を変えたときは、変わったキーを読む
    /// ノードだけを描き直す（`now` だけが進んだときは ``readsNow``。仕様 2.2・5.4 節）。パースの終わりに 1 回だけ求める。
    public internal(set) var envReads = JsonUIStateReads.none

    static let commonKeys: Set<String> = [
        "type", "id", "props", "children", "visible", "transition", "appear", "sticky", "expiresAt", "data", "menu", "swipeActions", "scrollEffect",
    ]

    /// `on` の後ろが大文字で始まるキーをイベントとみなす（`onTap`、`onAppear`）。
    static func isEventKey(_ key: String) -> Bool {
        let u = Array(key.utf16)
        return u.count > 2 && u[0] == 0x6F && u[1] == 0x6E && u[2] >= 0x41 && u[2] <= 0x5A
    }

    static func looksLikeNode(_ value: JsonValue) -> Bool {
        if case let .object(f) = value, f["type"]?.stringValue != nil { return true }
        return false
    }

    /// ノードをパースします。読めない形なら報告して `nil`（親はこのノードを読み飛ばす）。
    /// `@component/…` のノードは `components` の部品を展開する（無ければ部品は無いものとして報告する）。
    static func parse(
        _ value: JsonValue, location: String, issues: inout [JsonUIIssue], components: JsonUIComponentTable? = nil
    ) -> JsonUINode? {
        guard var node = parseNode(value, location: location, issues: &issues, components: components) else { return nil }
        // 子・スロットはそれぞれの parse で求め終えている。部品の展開で付けた args も見えるよう、ここで求める。
        node.readsNow = JsonUINowClock.reads(node: node)
        node.stateReads = JsonUIStateReads.of(node: node)
        node.dataReads = JsonUIStateReads.of(node: node, scope: JsonUIStore.dataScope)
        node.envReads = JsonUIStateReads.of(node: node, scope: JsonUIStore.envScope)
        return node
    }

    private static func parseNode(
        _ value: JsonValue, location: String, issues: inout [JsonUIIssue], components: JsonUIComponentTable?
    ) -> JsonUINode? {
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidNode, at: location, "node must be an object"))
            return nil
        }
        guard let type = f["type"]?.stringValue, !type.isEmpty else {
            issues.append(JsonUIIssue(.invalidNode, at: location, "node needs a string 'type'"))
            return nil
        }
        if let name = JsonUIComponentTable.name(of: type) {
            return parseComponentUse(
                f, type: type, name: name, location: location, issues: &issues, components: components ?? JsonUIComponentTable()
            )
        }
        if let components {
            guard components.allowsDepth(components.depth + 1, at: location), components.countExpandedNode(at: location) else { return nil }
            components.depth += 1
        }
        defer { components?.depth -= 1 }
        // 式のコンパイルの報告（collected）は、ノードのほかの報告のあとにまとめて足す。
        var collected: [JsonUIIssue] = []
        let id = parseID(f["id"], location: location, issues: &issues)
        let props = parseProps(f["props"], location: location, issues: &issues)
        let propsBinding = compileCollecting(props, location: "\(location).props", into: &collected)
        let children = parseChildren(f["children"], location: location, issues: &issues, components: components)
        let visible = compileIfPresent(f["visible"], location: "\(location).visible", into: &collected)
        let sticky = compileIfPresent(f["sticky"], location: "\(location).sticky", into: &collected)
        let expiresAt = compileIfPresent(f["expiresAt"], location: "\(location).expiresAt", into: &collected)

        let transitionIssues = IssueBox()
        let transitionReader = PropReader(props: f, location: location, code: .invalidNode, report: { transitionIssues.append($0) })
        let transition = transitionReader.transition("transition")
        let appear = transitionReader.transition("appear")
        issues.append(contentsOf: transitionIssues.items)

        let data = JsonUIDataSource.parseTable(f["data"], location: "\(location).data", issues: &issues)
        let (events, slots, fields) = parseOtherKeys(f, location: location, issues: &issues, components: components)
        let menu = parseMenu(f["menu"], type: type, events: events, location: location, issues: &issues)
        let swipeActions = JsonUISwipeActions.parse(f["swipeActions"], location: "\(location).swipeActions", issues: &issues)
        let scrollEffect = JsonUIScrollEffect.parse(f["scrollEffect"], location: "\(location).scrollEffect", issues: &issues)
        checkRequired(type: type, slots: slots, fields: fields, location: location, issues: &issues)
        issues.append(contentsOf: collected)
        return JsonUINode(
            type: type, id: id, props: props, propsBinding: propsBinding, children: children,
            visible: visible, transition: transition, appear: appear, sticky: sticky, expiresAt: expiresAt, events: events, menu: menu, data: data,
            slots: slots, fields: fields, swipeActions: swipeActions, scrollEffect: scrollEffect
        )
    }

    /// `id`（文字列）。無い・`null` なら `nil`、文字列でなければ報告して `nil`。
    private static func parseID(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> String? {
        guard let value, value != .null else { return nil }
        if let s = value.stringValue { return s }
        issues.append(JsonUIIssue(.invalidNode, at: "\(location).id", "id must be a string"))
        return nil
    }

    /// `props`（オブジェクト）。無い・`null` なら空のオブジェクト、オブジェクトでなければ報告して空のオブジェクト。
    private static func parseProps(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> JsonValue {
        guard let value, value != .null else { return .object([:]) }
        if case .object = value { return value }
        issues.append(JsonUIIssue(.invalidNode, at: "\(location).props", "props must be an object"))
        return .object([:])
    }

    /// `children`（ノードの配列）。読めない子は読み飛ばす（報告はその子の parse がする）。配列でなければ報告して空。
    private static func parseChildren(
        _ value: JsonValue?, location: String, issues: inout [JsonUIIssue], components: JsonUIComponentTable?
    ) -> [JsonUINode] {
        guard let value, value != .null else { return [] }
        guard case let .array(items) = value else {
            issues.append(JsonUIIssue(.invalidNode, at: "\(location).children", "children must be an array"))
            return []
        }
        var children: [JsonUINode] = []
        for (i, item) in items.enumerated() {
            if let child = parse(item, location: "\(location).children.\(i)", issues: &issues, components: components) {
                children.append(child)
            }
        }
        return children
    }

    /// 書いてあれば（`null` でなければ）式としてコンパイルする。
    private static func compileIfPresent(_ value: JsonValue?, location: String, into collected: inout [JsonUIIssue]) -> JsonUIBinding? {
        guard let value, value != .null else { return nil }
        return compileCollecting(value, location: location, into: &collected)
    }

    /// 共通のキー（`commonKeys`）以外のキーを、イベント（`on…`）・スロット（ノードの形の値）・そのほかの値に振り分ける。
    /// キーは UTF-16 の順に読む（報告の順を決めるため）。
    private static func parseOtherKeys(
        _ f: [String: JsonValue], location: String, issues: inout [JsonUIIssue], components: JsonUIComponentTable?
    ) -> (events: [String: JsonUIActionList], slots: [String: JsonUINode], fields: [String: JsonValue]) {
        var events: [String: JsonUIActionList] = [:]
        var slots: [String: JsonUINode] = [:]
        var fields: [String: JsonValue] = [:]
        for key in f.keys.sorted(by: JsonValue.utf16Less) where !commonKeys.contains(key) {
            let v = f[key] ?? .null
            if isEventKey(key) {
                events[key] = JsonUIActionList.parse(v, location: "\(location).\(key)", issues: &issues)
            } else if looksLikeNode(v) {
                if let slot = parse(v, location: "\(location).\(key)", issues: &issues, components: components) {
                    slots[key] = slot
                }
            } else {
                fields[key] = v
            }
        }
        return (events, slots, fields)
    }

    /// `menu` を読む。書けるのは `button`・`icon` だけで、ほかの種類では報告して読まない。
    /// 項目のあるメニューを持つノードの `onTap`・`onLongPress` は走らないので、書いてあれば報告する（列は残す）。
    static func parseMenu(
        _ value: JsonValue?, type: String, events: [String: JsonUIActionList], location: String, issues: inout [JsonUIIssue]
    ) -> [JsonUIMenuItem] {
        guard let value, value != .null else { return [] }
        let named = { (name: String) in type.unicodeScalars.elementsEqual(name.unicodeScalars) }
        guard named("button") || named("icon") else {
            issues.append(JsonUIIssue(.invalidNode, at: "\(location).menu", "menu works only on button and icon; ignored"))
            return []
        }
        let menu = JsonUIMenuItem.parseList(value, location: "\(location).menu", issues: &issues)
        if !menu.isEmpty {
            for event in ["onLongPress", "onTap"] where !(events[event]?.isEmpty ?? true) {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).\(event)", "\(event) is ignored on a node with a menu"))
            }
        }
        return menu
    }

    /// 組み込みのノードに要るスロット・キーを確かめる。無くてもノードは読み、描くときはそこを空にする。
    /// 種類の名前は正規化せずに比べる。
    static func checkRequired(type: String, slots: [String: JsonUINode], fields: [String: JsonValue], location: String, issues: inout [JsonUIIssue]) {
        func named(_ name: String) -> Bool { type.unicodeScalars.elementsEqual(name.unicodeScalars) }
        if named("list") || named("grid") || named("pager") || named("swipeCards") {
            if slots["template"] == nil {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).template", "\(type) needs a 'template' node"))
            }
        } else if named("async") {
            if fields["source"]?.stringValue.map({ !$0.isEmpty }) != true {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).source", "async needs a data source name in 'source'"))
            }
            if slots["content"] == nil {
                issues.append(JsonUIIssue(.invalidNode, at: "\(location).content", "async needs a 'content' node"))
            }
        }
    }

    static func compileCollecting(_ value: JsonValue, location: String, into issues: inout [JsonUIIssue]) -> JsonUIBinding {
        let box = IssueBox()
        let binding = JsonUIBinding.compile(value, location: location, report: { box.append($0) })
        issues.append(contentsOf: box.items.sorted { JsonValue.utf16Less($0.key, $1.key) })
        return binding
    }
}

extension JsonUINode {
    /// 描くときの `props`: `propsBinding` を `scope` で評価し、テーマの名前付きのスタイル（`props.style` と型ごとの既定）を
    /// 重ねたもの（仕様 3・15.1 節）。`location` は `props` の場所（`body.children.0.props`）。
    ///
    /// `text` で、重ねた後の `format` が `markdown` なら、`text` の `${}` で埋め込んだ値の記号に印を付け、記法として読ませない形にする
    /// （装飾するのは画面の作者が書いた部分だけ。仕様 13.6 節）。式は 1 回だけ評価する。
    public func resolvedProps(
        in scope: JsonUIScope, location: String, theme: JsonUITheme?, report: JsonUIIssueReporter?
    ) -> [String: JsonValue] {
        var markedText: JsonValue?
        var props: [String: JsonValue]
        // format は名前付きのスタイルに書けない（仕様 15.1 節）ので、props に format の無い text は印を付けた文字を作らない。
        if type.unicodeScalars.elementsEqual("text".unicodeScalars), case let .object(fields) = propsBinding, fields["format"] != nil,
           case let .template(template, at)? = fields["text"] {
            var rest = fields
            rest["text"] = nil
            props = rest.mapValues { $0.evaluate(in: scope, report: report) }
            let text = template.evaluate(in: scope, report: report, location: at, markingValues: JsonUIMarkdown.markValue)
            props["text"] = text.value
            markedText = text.marked
        } else {
            props = propsBinding.evaluate(in: scope, report: report).objectValue ?? [:]
        }
        props = JsonUIStyle.expand(props, type: type, location: location, theme: theme, report: report)
        if let markedText, props.exactValue(forKey: "format")?.stringValue.map({ $0.unicodeScalars.elementsEqual("markdown".unicodeScalars) }) == true {
            props["text"] = markedText
        }
        return props
    }
}

/// `JsonUIBinding.compile` の報告を集める入れ物（パースは 1 スレッドで同期的に行う）。
final class IssueBox: @unchecked Sendable {
    var items: [JsonUIIssue] = []
    func append(_ issue: JsonUIIssue) { items.append(issue) }
}

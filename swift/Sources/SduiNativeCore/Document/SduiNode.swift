/// UI のノード。
///
/// 共通のキー（`type`・`id`・`props`・`children`・`visible`・`transition`・`appear`・`sticky`・`expiresAt`・`data`・`menu`・`swipeActions`・`scrollEffect`・`on*`）以外に、
/// ノードを値に持つキー（`async` の `content`・`loading`・`error` など）は「スロット」として読みます。
/// それ以外のキーは `fields` にそのまま残します。
public struct SduiNode: Sendable, Hashable {
    public internal(set) var type: String
    public internal(set) var id: String?
    /// コンポーネント固有のプロパティ（JSON のまま）。
    public internal(set) var props: JsonValue
    /// `props` の `${}` を構文解析したもの。
    public internal(set) var propsBinding: SduiBinding
    public internal(set) var children: [SduiNode]
    /// 表示するか（式を書ける）。省略時は表示する。
    public internal(set) var visible: SduiBinding?
    /// `visible` が変わって出入りするときの動き（仕様 1.1 節）。無ければ動かさずに出し入れする。
    public internal(set) var transition: SduiTransition?
    /// 初めて画面の見える範囲に入ったときに一度だけ動かす、出てくるときの動き（仕様 1.1 節「出現の動き」。判定は ``SduiAppear``）。
    /// 書き方は `transition` と同じ。無ければ動かさない。
    public internal(set) var appear: SduiTransition? = nil
    /// 縦の `scroll` の中で上に貼り付くか（式を書ける。仕様 1.1 節）。省略時は貼り付かない。
    /// 読むのは親の `scroll` で、区切り方は ``SduiScrollSection/sections(of:in:report:)`` が決める。
    public internal(set) var sticky: SduiBinding?
    /// 締め切り（式を書ける。仕様 1.1 節「締め切りのイベント」）。達したら `onExpire` を 1 回だけ走らせる（判定は ``SduiExpiry``）。
    /// 省略・`null` なら締め切りは無い。
    public internal(set) var expiresAt: SduiBinding? = nil
    /// イベント名（`onTap` など）→ アクション列。
    public internal(set) var events: [String: SduiActionList]
    /// 押すと開くメニュー（`button`・`icon` だけ。仕様 13 節）。空ならメニューは無い。
    public internal(set) var menu: [SduiMenuItem]
    /// このノードの子孫から参照できるデータソース。
    public internal(set) var data: [String: SduiDataSource]
    /// ノードを値に持つ、共通でないキー。
    public internal(set) var slots: [String: SduiNode]
    /// 上のどれにも当たらないキー（`async` の `source` など）。
    public internal(set) var fields: [String: JsonValue]
    /// 画面の `components` の部品を展開したノードなら、その引数（仕様 1.6 節）。描くときは使う側のスコープで
    /// ``SduiComponentArgs/locals(in:report:)`` を評価し、このノードから下はその一時スコープだけで描く。
    /// `visible`・`sticky` は使う側に書いたもので、使う側のスコープで評価する。
    public internal(set) var componentArgs: SduiComponentArgs? = nil
    /// 一覧の行を横に払うと出すボタン（仕様 14.1 節）。効くのは縦の `list` の `template` のルートだけ。部品を使うノードでは使う側に書いたもの。無ければ `nil`。
    public internal(set) var swipeActions: SduiSwipeActions? = nil
    /// スクロールの位置に合わせて見た目を変える効果（仕様 13.9 節）。効くのは自分でスクロールする縦の `scroll` のすぐ中の子だけ。
    /// 部品を使うノードでは、使う側に書いたものが中身のルートのものに代わる。無ければ `nil`。
    public internal(set) var scrollEffect: SduiScrollEffect? = nil

    /// 描くときに評価する式が `env.now` を読むか（``SduiNowClock/reads(node:)``）。`env.now` だけが進んだときは、これが真の
    /// ノードだけを描き直す（仕様 5.4 節）。パースの終わり（部品を展開した後）に 1 回だけ求める。
    public internal(set) var readsNow = false
    /// 描くときに読む `state` の範囲（``SduiStateReads/of(node:)``）。`state` が変わったときは、変わったキーを読むノードだけを
    /// 描き直す（仕様 2.2 節）。パースの終わり（部品を展開した後）に 1 回だけ求める。
    public internal(set) var stateReads = SduiStateReads.none
    /// 描くときに読む `data` のすぐ下のキー（データソースの名前。``SduiStateReads/of(node:scope:)``）。画面の `data` が変わったときは、
    /// 変わったキーを読むノードだけを描き直す（仕様 2.2 節）。パースの終わりに 1 回だけ求める。
    public internal(set) var dataReads = SduiStateReads.none
    /// 描くときに読む `env` のすぐ下のキー（``SduiStateReads/of(node:scope:)``）。アプリが `env` を変えたときは、変わったキーを読む
    /// ノードだけを描き直す（`now` だけが進んだときは ``readsNow``。仕様 2.2・5.4 節）。パースの終わりに 1 回だけ求める。
    public internal(set) var envReads = SduiStateReads.none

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
        _ value: JsonValue, location: String, issues: inout [SduiIssue], components: SduiComponentTable? = nil
    ) -> SduiNode? {
        guard var node = parseNode(value, location: location, issues: &issues, components: components) else { return nil }
        // 子・スロットはそれぞれの parse で求め終えている。部品の展開で付けた args も見えるよう、ここで求める。
        node.readsNow = SduiNowClock.reads(node: node)
        node.stateReads = SduiStateReads.of(node: node)
        node.dataReads = SduiStateReads.of(node: node, scope: SduiStore.dataScope)
        node.envReads = SduiStateReads.of(node: node, scope: SduiStore.envScope)
        return node
    }

    private static func parseNode(
        _ value: JsonValue, location: String, issues: inout [SduiIssue], components: SduiComponentTable?
    ) -> SduiNode? {
        guard case let .object(f) = value else {
            issues.append(SduiIssue(.invalidNode, at: location, "node must be an object"))
            return nil
        }
        guard let type = f["type"]?.stringValue, !type.isEmpty else {
            issues.append(SduiIssue(.invalidNode, at: location, "node needs a string 'type'"))
            return nil
        }
        if let name = SduiComponentTable.name(of: type) {
            return parseComponentUse(
                f, type: type, name: name, location: location, issues: &issues, components: components ?? SduiComponentTable()
            )
        }
        if let components {
            guard components.allowsDepth(components.depth + 1, at: location), components.countExpandedNode(at: location) else { return nil }
            components.depth += 1
        }
        defer { components?.depth -= 1 }
        // 式のコンパイルの報告（collected）は、ノードのほかの報告のあとにまとめて足す。
        var collected: [SduiIssue] = []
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

        let data = SduiDataSource.parseTable(f["data"], location: "\(location).data", issues: &issues)
        let (events, slots, fields) = parseOtherKeys(f, location: location, issues: &issues, components: components)
        let menu = parseMenu(f["menu"], type: type, events: events, location: location, issues: &issues)
        let swipeActions = SduiSwipeActions.parse(f["swipeActions"], location: "\(location).swipeActions", issues: &issues)
        let scrollEffect = SduiScrollEffect.parse(f["scrollEffect"], location: "\(location).scrollEffect", issues: &issues)
        checkRequired(type: type, slots: slots, fields: fields, location: location, issues: &issues)
        checkRepeat(type: type, slots: slots, children: children, location: location, issues: &issues)
        issues.append(contentsOf: collected)
        return SduiNode(
            type: type, id: id, props: props, propsBinding: propsBinding, children: children,
            visible: visible, transition: transition, appear: appear, sticky: sticky, expiresAt: expiresAt, events: events, menu: menu, data: data,
            slots: slots, fields: fields, swipeActions: swipeActions, scrollEffect: scrollEffect
        )
    }

    /// `id`（文字列）。無い・`null` なら `nil`、文字列でなければ報告して `nil`。
    private static func parseID(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> String? {
        guard let value, value != .null else { return nil }
        if let s = value.stringValue { return s }
        issues.append(SduiIssue(.invalidNode, at: "\(location).id", "id must be a string"))
        return nil
    }

    /// `props`（オブジェクト）。無い・`null` なら空のオブジェクト、オブジェクトでなければ報告して空のオブジェクト。
    private static func parseProps(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> JsonValue {
        guard let value, value != .null else { return .object([:]) }
        if case .object = value { return value }
        issues.append(SduiIssue(.invalidNode, at: "\(location).props", "props must be an object"))
        return .object([:])
    }

    /// `children`（ノードの配列）。読めない子は読み飛ばす（報告はその子の parse がする）。配列でなければ報告して空。
    private static func parseChildren(
        _ value: JsonValue?, location: String, issues: inout [SduiIssue], components: SduiComponentTable?
    ) -> [SduiNode] {
        guard let value, value != .null else { return [] }
        guard case let .array(items) = value else {
            issues.append(SduiIssue(.invalidNode, at: "\(location).children", "children must be an array"))
            return []
        }
        var children: [SduiNode] = []
        for (i, item) in items.enumerated() {
            if let child = parse(item, location: "\(location).children.\(i)", issues: &issues, components: components) {
                children.append(child)
            }
        }
        return children
    }

    /// 書いてあれば（`null` でなければ）式としてコンパイルする。
    private static func compileIfPresent(_ value: JsonValue?, location: String, into collected: inout [SduiIssue]) -> SduiBinding? {
        guard let value, value != .null else { return nil }
        return compileCollecting(value, location: location, into: &collected)
    }

    /// 共通のキー（`commonKeys`）以外のキーを、イベント（`on…`）・スロット（ノードの形の値）・そのほかの値に振り分ける。
    /// キーは UTF-16 の順に読む（報告の順を決めるため）。
    private static func parseOtherKeys(
        _ f: [String: JsonValue], location: String, issues: inout [SduiIssue], components: SduiComponentTable?
    ) -> (events: [String: SduiActionList], slots: [String: SduiNode], fields: [String: JsonValue]) {
        var events: [String: SduiActionList] = [:]
        var slots: [String: SduiNode] = [:]
        var fields: [String: JsonValue] = [:]
        for key in f.keys.sorted(by: JsonValue.utf16Less) where !commonKeys.contains(key) {
            let v = f[key] ?? .null
            if isEventKey(key) {
                events[key] = SduiActionList.parse(v, location: "\(location).\(key)", issues: &issues)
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
        _ value: JsonValue?, type: String, events: [String: SduiActionList], location: String, issues: inout [SduiIssue]
    ) -> [SduiMenuItem] {
        guard let value, value != .null else { return [] }
        let named = { (name: String) in type.unicodeScalars.elementsEqual(name.unicodeScalars) }
        guard named("button") || named("icon") else {
            issues.append(SduiIssue(.invalidNode, at: "\(location).menu", "menu works only on button and icon; ignored"))
            return []
        }
        let menu = SduiMenuItem.parseList(value, location: "\(location).menu", issues: &issues)
        if !menu.isEmpty {
            for event in ["onLongPress", "onTap"] where !(events[event]?.isEmpty ?? true) {
                issues.append(SduiIssue(.invalidNode, at: "\(location).\(event)", "\(event) is ignored on a node with a menu"))
            }
        }
        return menu
    }

    /// スロット `template` を `props.items` の数だけ繰り返す `row`・`column` か（このとき `children` は描かない。仕様 13 節「並びの繰り返し」）。
    public var repeatsTemplate: Bool { slots["template"] != nil && Self.isLinear(type) }

    private static func isLinear(_ type: String) -> Bool {
        type.unicodeScalars.elementsEqual("row".unicodeScalars) || type.unicodeScalars.elementsEqual("column".unicodeScalars)
    }

    /// `template` を書いた `row`・`column` は子を描かないので、子も書いてあれば報告する。
    static func checkRepeat(type: String, slots: [String: SduiNode], children: [SduiNode], location: String, issues: inout [SduiIssue]) {
        guard isLinear(type), slots["template"] != nil, !children.isEmpty else { return }
        issues.append(SduiIssue(.invalidNode, at: "\(location).children", "children are ignored on a \(type) with a 'template'"))
    }

    /// 組み込みのノードに要るスロット・キーを確かめる。無くてもノードは読み、描くときはそこを空にする。
    /// 種類の名前は正規化せずに比べる。
    static func checkRequired(type: String, slots: [String: SduiNode], fields: [String: JsonValue], location: String, issues: inout [SduiIssue]) {
        func named(_ name: String) -> Bool { type.unicodeScalars.elementsEqual(name.unicodeScalars) }
        if named("list") || named("grid") || named("pager") || named("swipeCards") {
            if slots["template"] == nil {
                issues.append(SduiIssue(.invalidNode, at: "\(location).template", "\(type) needs a 'template' node"))
            }
        } else if named("async") {
            if fields["source"]?.stringValue.map({ !$0.isEmpty }) != true {
                issues.append(SduiIssue(.invalidNode, at: "\(location).source", "async needs a data source name in 'source'"))
            }
            if slots["content"] == nil {
                issues.append(SduiIssue(.invalidNode, at: "\(location).content", "async needs a 'content' node"))
            }
        }
    }

    static func compileCollecting(_ value: JsonValue, location: String, into issues: inout [SduiIssue]) -> SduiBinding {
        let box = IssueBox()
        let binding = SduiBinding.compile(value, location: location, report: { box.append($0) })
        issues.append(contentsOf: box.items.sorted { JsonValue.utf16Less($0.key, $1.key) })
        return binding
    }
}

extension SduiNode {
    /// 描くときの `props`: `propsBinding` を `scope` で評価し、テーマの名前付きのスタイル（`props.style` と型ごとの既定）を
    /// 重ねたもの（仕様 3・15.1 節）。`location` は `props` の場所（`body.children.0.props`）。
    ///
    /// `text` で、重ねた後の `format` が `markdown` なら、`text` の `${}` で埋め込んだ値の記号に印を付け、記法として読ませない形にする
    /// （装飾するのは画面の作者が書いた部分だけ。仕様 13.6 節）。式は 1 回だけ評価する。
    public func resolvedProps(
        in scope: SduiScope, location: String, theme: SduiTheme?, report: SduiIssueReporter?
    ) -> [String: JsonValue] {
        var markedText: JsonValue?
        var props: [String: JsonValue]
        // format は名前付きのスタイルに書けない（仕様 15.1 節）ので、props に format の無い text は印を付けた文字を作らない。
        if type.unicodeScalars.elementsEqual("text".unicodeScalars), case let .object(fields) = propsBinding, fields["format"] != nil,
           case let .template(template, at)? = fields["text"] {
            var rest = fields
            rest["text"] = nil
            props = rest.mapValues { $0.evaluate(in: scope, report: report) }
            let text = template.evaluate(in: scope, report: report, location: at, markingValues: SduiMarkdown.markValue)
            props["text"] = text.value
            markedText = text.marked
        } else {
            props = propsBinding.evaluate(in: scope, report: report).objectValue ?? [:]
        }
        props = SduiStyle.expand(props, type: type, location: location, theme: theme, report: report)
        if let markedText, props.exactValue(forKey: "format")?.stringValue.map({ $0.unicodeScalars.elementsEqual("markdown".unicodeScalars) }) == true {
            props["text"] = markedText
        }
        return props
    }
}

/// `SduiBinding.compile` の報告を集める入れ物（パースは 1 スレッドで同期的に行う）。
final class IssueBox: @unchecked Sendable {
    var items: [SduiIssue] = []
    func append(_ issue: SduiIssue) { items.append(issue) }
}

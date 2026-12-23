/// ノードを描くときに読む `state` の範囲（仕様 2.2 節「描き直す範囲」）。`state` が変わったとき、レンダラは画面全体ではなく、
/// 変わったキーを読むノードだけを描き直す（Kotlin の `JsonUIStateReads` と同じ）。
///
/// - 範囲は `state` のすぐ下のキー（`state.cart.items` なら `cart`）の集まりで持つ。それより深くは見ない（同じキーの下の別の値が
///   変わっても描き直す。多めに描き直すのは見た目を変えない）。
/// - `state` を丸ごと使う式・式の添字で引く式（`state[key]`）は、どのキーも読むものとみなす（``all``）。
/// - 入力の `bind`（`state` の下のパス）は、レンダラが Store から直に読むので、そのキーを読むものとみなす。`bind` が式なら ``all``。
/// - 構文エラーの式は読まないものとみなす（評価しても `null`）。
/// - キーはコードポイントの並びで比べる（NFC と NFD は別のキー。Swift の `String` の `==` は正規等価で比べるので使わない）。
///
/// 同じ形で、ノードが読む `data` のすぐ下のキー（データソースの名前。``JsonUINode/dataReads``）と、`env` のすぐ下のキー
/// （``JsonUINode/envReads``）も表す（``of(node:scope:)``）。
public struct JsonUIStateReads: Sendable, Hashable {
    /// 読む `state` のすぐ下のキー（UTF-16 の順。``all`` なら空）。
    public let keys: [String]
    /// どのキーも読むかもしれない（`state` を丸ごと・式の添字で引く）。
    public let all: Bool
    /// ``keys`` をコードポイントの並びにしたもの（比べるのはこちら）。
    let scalarKeys: Set<[Unicode.Scalar]>

    /// 何も読まない。
    public static let none = JsonUIStateReads(scalarKeys: [], all: false)
    /// どのキーも読むかもしれない。
    public static let everything = JsonUIStateReads(scalarKeys: [], all: true)

    init(scalarKeys: Set<[Unicode.Scalar]>, all: Bool) {
        self.all = all
        self.scalarKeys = all ? [] : scalarKeys
        self.keys = Self.names(self.scalarKeys)
    }

    init(key: String) {
        self.init(scalarKeys: [Array(key.unicodeScalars)], all: false)
    }

    public static func == (a: JsonUIStateReads, b: JsonUIStateReads) -> Bool {
        a.all == b.all && a.scalarKeys == b.scalarKeys
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(all)
        hasher.combine(scalarKeys)
    }

    /// 何も読まないか。
    public var isEmpty: Bool { !all && scalarKeys.isEmpty }

    func union(_ other: JsonUIStateReads) -> JsonUIStateReads {
        if all || other.all { return .everything }
        if other.scalarKeys.isSubset(of: scalarKeys) { return self }
        if scalarKeys.isEmpty { return other }
        return JsonUIStateReads(scalarKeys: scalarKeys.union(other.scalarKeys), all: false)
    }

    /// `changed`（``changedKeys(from:to:)``）のキーが変わったとき、描き直すか。キーはコードポイントの並びで比べる。
    public func isAffected(by changed: [String]) -> Bool {
        guard !changed.isEmpty else { return false }
        return all || changed.contains { scalarKeys.contains(Array($0.unicodeScalars)) }
    }

    /// `state`（または画面の `data`）が `old` から `new` に変わったときの、変わったすぐ下のキー（UTF-16 の順。増えた・消えたキーを含む）。比べ方は式の `==`
    /// （`strictlyEquals`。NFC と NFD は別、数は値で比べる）。どちらかがオブジェクトでなければ `nil`（画面ごと描き直す）。
    /// 文言を引く `t` が読むとみなす `env` のキー（仕様 2.2 節・16 節）。
    static let localeKey = "locale"

    /// アプリが渡す `env` が `old` から `new` に変わったときに描き直すもの（仕様 2.2 節・5.4 節）。どちらかがオブジェクトでなければ `nil`（画面ごと描き直す）。
    /// `now` だけが変わったときは `now` を読むノード（``JsonUINode/readsNow``）だけを描き直し（`keys` は空）、ほかも変わったときは、
    /// 変わったキー（``changedKeys(from:to:)``）を読むノードと、`now` も変わっていれば `now` を読むノードを描き直す。表は `state-reads.json` の `envChanges`。
    public static func envChange(from old: JsonValue, to new: JsonValue) -> JsonUIEnvChange? {
        if JsonUINowClock.onlyNowChanged(from: old, to: new) {
            // 何も変わっていなければ `now` も描き直さない（オブジェクトでない同士は比べられないので、時刻が進んだとみなす）。
            return JsonUIEnvChange(now: changedKeys(from: old, to: new).map { !$0.isEmpty } ?? true, keys: [])
        }
        guard let changed = changedKeys(from: old, to: new) else { return nil }
        let now = changed.contains { $0.unicodeScalars.elementsEqual(JsonUINowClock.key.unicodeScalars) }
        return JsonUIEnvChange(now: now, keys: changed)
    }

    public static func changedKeys(from old: JsonValue, to new: JsonValue) -> [String]? {
        guard case let .object(a) = old, case let .object(b) = new else { return nil }
        var changed = Set<[Unicode.Scalar]>()
        for (key, value) in a {
            if let other = b.exactValue(forKey: key), other.strictlyEquals(value) { continue }
            changed.insert(Array(key.unicodeScalars))
        }
        for key in b.keys where a.exactValue(forKey: key) == nil {
            changed.insert(Array(key.unicodeScalars))
        }
        return names(changed)
    }

    /// ノードの `data` の置き場所（Store の `nodeData`。`{ 持ち主: { 名前: 値 } }`）が `old` から `new` に変わったときの、変わった
    /// データソースの名前（どの持ち主のものも合わせる。UTF-16 の順で重なりなし）。持ち主ごとに ``changedKeys(from:to:)`` と同じに比べ、
    /// 片方にだけある持ち主は空のオブジェクトと比べる。`nodeData`、または変わった持ち主の値（片方にだけある持ち主を含む）がオブジェクトでなければ `nil`（画面ごと描き直す）。
    ///
    /// 名前だけを返すので、同じ名前を読むノードは、どの持ち主のものかに関わらず描き直す（画面の `data` の同じ名前を読むノードも。
    /// 多めに描き直すのは見た目を変えない）。持ち主まで分けないのは、ノードの読む範囲（``JsonUINode/dataReads``）が名前で決まるため。
    public static func changedNodeDataNames(from old: JsonValue, to new: JsonValue) -> [String]? {
        guard case let .object(a) = old, case let .object(b) = new else { return nil }
        var changed = Set<[Unicode.Scalar]>()
        func merge(_ owner: JsonValue?, _ other: JsonValue?) -> Bool {
            if let owner, let other, owner.strictlyEquals(other) { return true }
            guard let keys = changedKeys(from: owner ?? .object([:]), to: other ?? .object([:])) else { return false }
            for key in keys { changed.insert(Array(key.unicodeScalars)) }
            return true
        }
        for (owner, value) in a {
            guard merge(value, b.exactValue(forKey: owner)) else { return nil }
        }
        for (owner, value) in b where a.exactValue(forKey: owner) == nil {
            guard merge(nil, value) else { return nil }
        }
        return names(changed)
    }

    /// コードポイントの並びを、UTF-16 の順に並べた文字列にする。
    private static func names(_ keys: Set<[Unicode.Scalar]>) -> [String] {
        keys.map { scalars in
            var view = String.UnicodeScalarView()
            view.append(contentsOf: scalars)
            return String(view)
        }
        .sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }
    }

    /// `node` を描くときに読む `state` の範囲（``JsonUINode/stateReads``）。`scope` が `data` なら、読む `data` のすぐ下のキー
    /// （``JsonUINode/dataReads``。仕様 2.2 節）。
    ///
    /// 見るのは ``JsonUINowClock/reads(node:)`` と同じ所（そのノードの `props`・`visible`・`sticky`・`menu` と `swipeActions` の見出し・ほかのキー・
    /// 部品の `args` と、子とスロットの `visible`・`sticky`）と、締め切りのイベントを持つノードの `expiresAt`（描いている間に判定する）。
    /// `state` なら `props` の `bind`、`data` なら `async` の `source`（その名前のデータソースの値で描くスロットを決める）も見る。
    /// イベントのアクション列と `data` の `request` は描くときに評価しないので見ない。
    public static func of(node: JsonUINode) -> JsonUIStateReads {
        of(node: node, scope: JsonUIStore.stateScope)
    }

    /// `node` を描くときに読む `scope`（`state`・`data`・`env`。ほかの値は `state` とみなす）のすぐ下のキー（``of(node:)`` の説明を見る）。
    /// `env` は `state` の `bind`・`data` の `async` の `source` のような直に読む所が無く、式だけを見る。
    static func of(node: JsonUINode, scope: String) -> JsonUIStateReads {
        var reads = of(node.propsBinding, scope)
        if scope == JsonUIStore.stateScope {
            reads = reads.union(bindReads(node.propsBinding))
        } else if scope == JsonUIStore.dataScope, node.type.unicodeScalars.elementsEqual("async".unicodeScalars),
                  case let .string(source)? = node.fields.exactValue(forKey: "source") {
            reads = reads.union(JsonUIStateReads(key: source))
        }
        if let visible = node.visible { reads = reads.union(of(visible, scope)) }
        if let sticky = node.sticky { reads = reads.union(of(sticky, scope)) }
        if JsonUIExpiry.watches(node), let expiresAt = node.expiresAt { reads = reads.union(of(expiresAt, scope)) }
        for item in node.menu { reads = reads.union(of(item.label, scope)) }
        for item in node.swipeActions?.buttons ?? [] { reads = reads.union(of(item.label, scope)) }
        for value in node.fields.values { reads = reads.union(of(value, scope)) }
        if let args = node.componentArgs { reads = reads.union(of(args.binding, scope)) }
        for child in node.children + Array(node.slots.values) {
            if let visible = child.visible { reads = reads.union(of(visible, scope)) }
            if let sticky = child.sticky { reads = reads.union(of(sticky, scope)) }
        }
        // 空の並びは empty の主軸の大きさで残りを分け合うかを決めるので、empty の props・部品の args も読む（仕様 14.1 節。#554）。
        if let empty = node.slots["empty"] {
            reads = reads.union(of(empty.propsBinding, scope))
            if let args = empty.componentArgs { reads = reads.union(of(args.binding, scope)) }
        }
        return reads
    }

    /// `props` の `bind`（入力が Store から直に読む `state` の下のパス）のすぐ下のキー。
    private static func bindReads(_ props: JsonUIBinding) -> JsonUIStateReads {
        let bind: JsonUIBinding?
        switch props {
        case let .constant(.object(fields)): bind = fields.exactValue(forKey: "bind").map(JsonUIBinding.constant)
        case let .object(fields): bind = fields.exactValue(forKey: "bind")
        default: bind = nil
        }
        switch bind {
        case nil:
            return .none
        case let .constant(.string(text))?:
            guard let first = JsonPath(parsing: text)?.segments.first else { return .none }
            return JsonUIStateReads(key: first)
        case .constant?:
            return .none
        default:
            return .everything
        }
    }

    private static func of(_ binding: JsonUIBinding, _ scope: String) -> JsonUIStateReads {
        switch binding {
        case .constant: return .none
        case let .template(template, _): return of(template, scope)
        case let .array(items): return items.reduce(.none) { $0.union(of($1, scope)) }
        case let .object(fields): return fields.values.reduce(.none) { $0.union(of($1, scope)) }
        }
    }

    private static func of(_ template: JsonUITemplate, _ scope: String) -> JsonUIStateReads {
        switch scope {
        case JsonUIStore.dataScope: template.dataReads
        case JsonUIStore.envScope: template.envReads
        default: template.stateReads
        }
    }

    /// テンプレートの部分が読む `scope`（`state`・`data`・`env`）の範囲（``JsonUITemplate/stateReads``・``JsonUITemplate/dataReads``・``JsonUITemplate/envReads``）。
    static func of(parts: [JsonUITemplate.Part], scope: String = JsonUIStore.stateScope) -> JsonUIStateReads {
        // 式ごとに範囲を作ってつなぐと、`${}` の多い文字列（部品を何度も使う画面など）で遅いので、キーを集めてから 1 回で作る（#543）。
        var keys = Set<[Unicode.Scalar]>()
        var all = false
        for part in parts {
            guard case let .expression(e?) = part else { continue }
            e.node.collectReads(of: scope, into: &keys, all: &all)
            if all { return .everything }
        }
        return keys.isEmpty ? .none : JsonUIStateReads(scalarKeys: keys, all: false)
    }

    private static func of(_ value: JsonValue, _ scope: String) -> JsonUIStateReads {
        switch value {
        case let .string(s):
            guard let template = JsonUITemplate.parse(s, report: { _, _ in }) else { return .none }
            return of(template, scope)
        case let .array(items): return items.reduce(.none) { $0.union(of($1, scope)) }
        case let .object(fields): return fields.values.reduce(.none) { $0.union(of($1, scope)) }
        default: return .none
        }
    }
}

extension ExpressionNode {
    /// この式が読む `scope`（`state`・`data`・`env`）のすぐ下のキーを、[keys]（コードポイントの並び）と [all] に足す
    /// （``JsonUIStateReads``）。`scope` を丸ごと使う・式の添字で引くなら [all]。
    func collectReads(of scope: String, into keys: inout Set<[Unicode.Scalar]>, all: inout Bool) {
        switch self {
        case .literal: break
        case let .identifier(name): if name == scope { all = true }
        case let .member(.identifier(name), key) where name == scope: keys.insert(Array(key.unicodeScalars))
        case let .member(base, _): base.collectReads(of: scope, into: &keys, all: &all)
        case let .index(.identifier(name), .literal(.string(key))) where name == scope: keys.insert(Array(key.unicodeScalars))
        case let .index(base, index):
            base.collectReads(of: scope, into: &keys, all: &all)
            index.collectReads(of: scope, into: &keys, all: &all)
        case let .call(name, args):
            // `t` はアプリの文言の表を引き、言語を切り替えるアプリは `env.locale` を変えて描き直す（仕様 16 節）。`env.locale` を読むとみなす。
            if name == JsonUIBuiltinFunctions.translateName, scope == JsonUIStore.envScope { keys.insert(Array(JsonUIStateReads.localeKey.unicodeScalars)) }
            for arg in args { arg.collectReads(of: scope, into: &keys, all: &all) }
        case let .unary(_, x): x.collectReads(of: scope, into: &keys, all: &all)
        case let .binary(_, a, b):
            a.collectReads(of: scope, into: &keys, all: &all)
            b.collectReads(of: scope, into: &keys, all: &all)
        case let .conditional(c, a, b):
            c.collectReads(of: scope, into: &keys, all: &all)
            a.collectReads(of: scope, into: &keys, all: &all)
            b.collectReads(of: scope, into: &keys, all: &all)
        }
    }
}

/// アプリが渡す `env` が変わったときに描き直すもの（``JsonUIStateReads/envChange(from:to:)``）。
public struct JsonUIEnvChange: Equatable, Sendable {
    /// `now` を読むノード（``JsonUINode/readsNow``。締め切りのイベントを持つノードを含む）を描き直すか。
    public let now: Bool
    /// 変わったすぐ下のキー（UTF-16 の順。`now` を含むことがある）。このキーを読むノード（``JsonUINode/envReads``）を描き直す。
    public let keys: [String]

    public init(now: Bool, keys: [String]) {
        self.now = now
        self.keys = keys
    }
}

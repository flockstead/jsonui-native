/// 式の `env.now`（今の時刻。エポックからのミリ秒。仕様 5.4 節「今の時刻」）を、ライブラリが入れて進めるための判定。
///
/// - 画面の式が `env.now` を読むときだけ入れて進める（読まない画面は描き直さない）。
/// - アプリが `env` に `now` を入れていれば、その値を使い、ライブラリは進めない（スクショ・テストで時刻を止める）。
/// - 進めるのは 1 秒ごと、時計の秒の切れ目で（同じ画面の複数のカウントダウンが同時に変わる）。
/// - 進めるのは画面が見えていて、アプリが前面にいる間だけ（レンダラが決める）。
///
/// 時計を読むのはレンダラ。ここの関数は今の時刻を引数で受け取る（Kotlin の `JsonUINowClock` と同じ）。
public enum JsonUINowClock {
    /// `env` のキー。
    public static let key = "now"
    /// 進める間隔（ミリ秒）。
    public static let interval: Double = 1000

    /// 画面の式が `env.now` を読むか。`state` の初めの値は式として読まないので見ない。
    ///
    /// `env.now`・`env['now']` のほか、`env` を丸ごと渡す・`env[式]` で引く式も、読むものとみなす（描き直しが要るかもしれない）。
    /// 構文エラーの式は読まないものとみなす（評価しても `null`）。締め切りのイベント（`expiresAt` と `onExpire`）を持つノードも、
    /// `env.now` で判定するので読むものとみなす（``JsonUIExpiry``）。
    public static func reads(_ json: JsonValue) -> Bool {
        guard case let .object(root) = json else { return false }
        return root.contains { key, value in key != "state" && containsReader(value) }
    }

    /// `node` を描くときに評価する式が `env.now` を読むか（``JsonUINode/readsNow``。仕様 5.4 節）。`env.now` だけが進んだとき、
    /// レンダラは画面全体ではなく、これが真のノードだけを描き直す。
    ///
    /// 見るのは、そのノードの `props`・`visible`・`sticky`・`menu` と `swipeActions` の見出し・ほかのキー（`async` の `source` など）・部品の `args` と、
    /// 子とスロットの `visible`・`sticky`（親が子を並べるときに評価する）。子の中身は子が自分で見る。イベントのアクション列と
    /// `data` の `request` は描くときに評価しないので見ない。読み方の判定は ``reads(_:)`` と同じ。締め切りのイベントを持つノード
    /// （``JsonUIExpiry/watches(_:)``）は、`env.now` が進むたびに判定し直すので読むとみなす。
    public static func reads(node: JsonUINode) -> Bool {
        let swipeButtons: [JsonUIMenuItem] = node.swipeActions?.buttons ?? []
        if JsonUIExpiry.watches(node) || readsNow(node.propsBinding) || node.visible.map(readsNow) == true || node.sticky.map(readsNow) == true
            || node.menu.contains(where: { readsNow($0.label) }) || node.fields.values.contains(where: containsReader)
            || swipeButtons.contains(where: { readsNow($0.label) })
            || node.componentArgs.map({ readsNow($0.binding) }) == true {
            return true
        }
        let placedReads = { (child: JsonUINode) in child.visible.map(readsNow) == true || child.sticky.map(readsNow) == true }
        // 空の並びは empty の主軸の大きさで残りを分け合うかを決めるので、empty の props・部品の args も見る（仕様 14.1 節。#554）。
        let emptyReads = node.slots["empty"].map { empty in
            readsNow(empty.propsBinding) || empty.componentArgs.map({ readsNow($0.binding) }) == true
        } ?? false
        return emptyReads || node.children.contains(where: placedReads) || node.slots.values.contains(where: placedReads)
    }

    private static func readsNow(_ binding: JsonUIBinding) -> Bool {
        switch binding {
        case .constant: false
        case let .template(template, _): template.readsNow
        case let .array(items): items.contains(where: readsNow)
        case let .object(fields): fields.values.contains(where: readsNow)
        }
    }

    private static func containsReader(_ value: JsonValue) -> Bool {
        switch value {
        case let .string(s):
            guard let template = JsonUITemplate.parse(s, report: { _, _ in }) else { return false }
            return template.parts.contains { part in
                if case let .expression(e?) = part { return e.node.readsEnv(key) }
                return false
            }
        case let .array(items): return items.contains(where: containsReader)
        case let .object(fields): return JsonUIExpiry.watches(json: fields) || fields.values.contains(where: containsReader)
        default: return false
        }
    }

    /// ライブラリが `env.now` を進めるか: 画面が読み、アプリの `env` がオブジェクトで `now` を持たないとき。
    public static func ticks(readsNow: Bool, appEnv: JsonValue) -> Bool {
        guard readsNow, case let .object(fields) = appEnv else { return false }
        return fields.exactValue(forKey: key) == nil
    }

    /// 式から見える `env`: 進めるときはアプリの `env` に今の時刻（ミリ秒。小数は切り捨て）を足したもの。進めないときはアプリの `env` のまま。
    public static func env(_ appEnv: JsonValue, readsNow: Bool, now: Double) -> JsonValue {
        guard ticks(readsNow: readsNow, appEnv: appEnv), case var .object(fields) = appEnv else { return appEnv }
        fields[key] = .number(now.rounded(.down))
        return .object(fields)
    }

    /// 秒の切れ目で進めるときに入れる時刻（ミリ秒）。端末の時計 `now` を、その秒の切れ目（1000 の倍数）に切り捨ててそろえる。
    /// 起きる時刻は待ちの遅れで毎回ずれるので、時計の値をそのまま入れると、押したときの `env.now` から足した締め切りとの差が
    /// 刻みごとに 1 秒より少し多く減り、1 秒未満を切り捨てる `formatDuration` の表示が 10 → 08 と飛ぶ。
    /// `previous`（今入っている `env.now`）が有限の数で、そろえた値から 1 秒未満の先なら、それを返す（早く起きても時刻を戻さない）。
    /// 1 秒以上先なら（端末の時計が後ろへ直された）、そろえた値を返す（前の値に止まったままにしない）。
    /// `now` が有限でなければ、`previous` が有限の数ならそれ、でなければ `now` を切り捨てたもの。
    /// 出直したとき・前面に戻ったときの最初の値はそろえず、``env(_:readsNow:now:)`` にそのまま今の時刻を渡す（仕様 5.4 節）。
    public static func tick(previous: JsonValue, now: Double) -> Double {
        var last: Double?
        if case let .number(n) = previous, n.isFinite { last = n }
        guard now.isFinite else { return last ?? now.rounded(.down) }
        let aligned = (now / interval).rounded(.down) * interval
        if let last, last >= aligned, last < aligned + interval { return last }
        return aligned
    }

    /// `reloadOn` で見張る値（仕様 11 節）。`env` を丸ごと見張るときは `now` を除いて比べる（`env.now` が進むたびに読み直さない。
    /// 今の時刻で読み直したいなら `env.now` と書く）。ほかのパスはそのまま。
    public static func watched(_ value: JsonValue, at path: JsonPath) -> JsonValue {
        guard path.segments == [JsonUIStore.envScope], case var .object(fields) = value, let i = fields.index(forKey: key),
              fields[i].key.unicodeScalars.elementsEqual(key.unicodeScalars)
        else { return value }
        fields.remove(at: i)
        return .object(fields)
    }

    /// `env` が `old` から `new` に変わったとき、変わったのが `now` だけか（``watched(_:at:)`` で `now` を除いて比べ、同じなら真）。
    /// 真なら、レンダラは `env.now` を読むノード（``JsonUINode/readsNow``）だけを描き直し、偽なら変わったキーを読むノードを描き直す（仕様 2.2 節・5.4 節）。
    /// 比べ方は式の `==`（`strictlyEquals`。NFC と NFD は別、数は値で比べる）。
    public static func onlyNowChanged(from old: JsonValue, to new: JsonValue) -> Bool {
        let path = JsonPath([JsonUIStore.envScope])
        return watched(old, at: path).strictlyEquals(watched(new, at: path))
    }

    /// 次に進めるまでの待ち（ミリ秒）。次の秒の切れ目まで（ちょうど切れ目なら 1 秒後）。1〜1000。
    public static func delay(after now: Double) -> Double {
        guard now.isFinite else { return interval }
        let rest = now - (now / interval).rounded(.down) * interval
        return interval - rest.rounded(.down)
    }
}

extension ExpressionNode {
    /// `env` の `key` を読むか（`env` を丸ごと使う・式で引くときも読むとみなす）。
    func readsEnv(_ key: String) -> Bool {
        switch self {
        case .literal: false
        case let .identifier(name): name == "env"
        case let .member(.identifier("env"), name): name.unicodeScalars.elementsEqual(key.unicodeScalars)
        case let .member(base, _): base.readsEnv(key)
        case let .index(.identifier("env"), .literal(.string(name))): name.unicodeScalars.elementsEqual(key.unicodeScalars)
        case let .index(base, index): base.readsEnv(key) || index.readsEnv(key)
        case let .call(_, args): args.contains { $0.readsEnv(key) }
        case let .unary(_, x): x.readsEnv(key)
        case let .binary(_, a, b): a.readsEnv(key) || b.readsEnv(key)
        case let .conditional(c, a, b): c.readsEnv(key) || a.readsEnv(key) || b.readsEnv(key)
        }
    }
}

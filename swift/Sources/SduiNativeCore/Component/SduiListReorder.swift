/// 縦の `list` の行を、長押しして指で動かして並べ替える（`reorder`。仕様 14.1 節）。どこに置くか・端での流れる速さ・何を書くかは
/// ここで決め、レンダラは指の動きと行の枠だけを渡す。Kotlin の `SduiListReorder` と同じ。表は `schema/samples/lists/reorder.json`。
public struct SduiListReorder: Sendable, Hashable {
    /// 並べ替えた後の配列を書く Store のパス（`state.` から始まる）。
    public var bind: JsonPath
    /// 読み上げの操作の言葉の言語。
    public var language: SduiDateFormat.Language

    public init(bind: JsonPath, language: SduiDateFormat.Language = .en) {
        self.bind = bind
        self.language = language
    }

    /// 描いている行の枠（並びの向きの始まりと終わり。どの値も同じ座標）。`index` は今の並びの中の番号。
    public struct Row: Sendable, Hashable {
        public var index: Int
        public var start: Double
        public var end: Double

        public init(index: Int, start: Double, end: Double) {
            self.index = index
            self.start = start
            self.end = end
        }
    }

    /// 読み上げの操作「上へ」「下へ」の名前。
    public var moveUpLabel: String { SduiDateWords.of(language).moveUp }
    public var moveDownLabel: String { SduiDateWords.of(language).moveDown }

    /// 指がこの長さより端に近いと、並びが流れる（pt / dp）。見える高さの 4 分の 1 を超えない。
    static let edge = 60.0
    /// 端での流れる速さの上限（pt / dp 毎秒）。
    static let maxSpeed = 900.0

    /// 番号 `index` の行を `start`〜`end` まで動かしたとき、置く番号。下へは、動かしている行の下の端が次の行の真ん中に届いたら、
    /// 上へは、上の端が前の行の真ん中を過ぎたら入れ替わる（高さの違う行でも、ちょうど真ん中でも、入れ替わった直後に戻らない）。
    /// `rows` は描いている行だけでよい（順番は問わない）。数でない枠の行は見ない。
    public static func target(of index: Int, start: Double, end: Double, rows: [Row]) -> Int {
        var down = index
        var up = index
        for row in rows {
            let center = (row.start + row.end) / 2
            if row.index > index, end >= center { down = max(down, row.index) }
            if row.index < index, start < center { up = min(up, row.index) }
        }
        return down != index ? down : up
    }

    /// 指が `position`（見える範囲は `start`〜`end`）にあるときに、並びが流れる速さ（pt / dp 毎秒。下へ流れるほうが正）。
    /// つかんだ所 `picked` からその向きへ動かすまでは流さない（端に近い行をつかんだだけで流れ出さない）。
    public static func edgeSpeed(at position: Double, picked: Double, start: Double, end: Double) -> Double {
        let length = end - start
        guard position.isFinite, length.isFinite, length > 0 else { return 0 }
        let edge = min(Self.edge, length / 4)
        let before = start + edge - position
        let after = position - (end - edge)
        if before > 0, position < picked { return -maxSpeed * min(1, before / edge) }
        if after > 0, position > picked { return maxSpeed * min(1, after / edge) }
        return 0
    }

    /// `bind` の今の値 `current` の `from` 番を `to` 番へ動かした配列。書かないときは `nil`：同じ場所に戻した・番号が範囲の外・
    /// `current` が、描いている項目の値 `items` と同じ配列でない（動かしている間に替わった、`items` が `bind` と別の並び）。
    public static func moved(_ current: JsonValue, items: [JsonValue], from: Int, to: Int) -> JsonValue? {
        guard from != to, items.indices.contains(from), items.indices.contains(to), !mismatched(current, items: items) else { return nil }
        var result = items
        result.insert(result.remove(at: from), at: to)
        return .array(result)
    }

    /// `moved` が `nil` のとき、`items` と `bind` が別の並びだったので書けなかったのか（同じ場所に戻しただけなら偽）。
    public static func mismatched(_ current: JsonValue, items: [JsonValue]) -> Bool {
        !current.isIdentical(to: .array(items))
    }
}

extension PropReader {
    /// `list` の `reorder`（`{"bind": パス, "locale": 言語}`）。無い・`null` は `nil`。`bind` が無い・読めないときは報告して `nil`。
    func reorder() -> SduiListReorder? {
        guard let fields = read("reorder", "{bind, locale}", { $0.objectValue }) else { return nil }
        let at = "\(location).reorder"
        reportUnknownKeys(fields, at: at, known: ["bind", "locale"], "unknown reorder key")
        let reader = PropReader(props: fields, location: at, theme: theme, code: code, report: report)
        let language = reader.read("locale", "a language tag such as \"ja\" or \"en\"") {
            $0.stringValue.flatMap(SduiDateFormat.Language.of(tag:))
        }
        guard let bind = reader.optionalBind() else {
            if fields.exactValue(forKey: "bind")?.isNull ?? true {
                report?(SduiIssue(.invalidProp, at: "\(at).bind", "'reorder' needs 'bind'"))
            }
            return nil
        }
        return SduiListReorder(bind: bind, language: language ?? .en)
    }
}

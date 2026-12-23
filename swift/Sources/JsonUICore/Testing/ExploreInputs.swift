/// 画面の状態をたどる検査（`JsonUIScreenExplorer`）が入力部品に入れる値の候補（仕様 `docs/spec/screen-explore.md` の「入力」）。
/// 状態の数が増えすぎないように、部品ごとに少数に絞る。Kotlin の `ExploreInputs` と同じ。
enum ExploreInputs {
    /// 入れる値の候補と、書く先（Store の中のパス。部品が `state` を前に付けたもの）。
    struct Input {
        let bind: JsonPath
        let values: [JsonValue]
    }

    /// 選択肢の候補の数の上限。
    static let maxOptions = 8

    /// 文字の入力の候補（空・日本語・異体字セレクタ付きの絵文字）。
    static let baseTexts = ["", "テスト", "❤️"]

    /// 画面の式が比べた文字の定数を、文字の入力の候補に足す数・長さ（コードポイント）の上限。
    static let maxCompared = 8
    static let maxComparedLength = 200

    /// 上限ちょうどの文字を作る長さの上限（長い上限で状態を太らせない）。
    private static let maxTextLength = 200

    /// 入力部品の型（`onChange` を単独の手にしない）。
    static let inputTypes: Set<String> = ["toggle", "picker", "slider", "textField", "datePicker", "calendar"]

    /// 文字の入力の候補：`baseTexts` に、画面の式が `==`・`!=` で比べた文字の定数（`compared`。クーポンの番号など）を足したもの。
    static func texts(_ compared: [String]) -> [String] {
        var out: [String] = []
        for text in baseTexts + compared where !out.contains(where: { $0.unicodeScalars.elementsEqual(text.unicodeScalars) }) {
            out.append(text)
        }
        return out
    }

    /// `type` の部品の評価済みの `props` から、入れる値の候補を返す。入力部品でない・`bind` が読めない・入れる値が無いなら `nil`。
    static func of(type: String, props: [String: JsonValue], location: String, compared: [String] = []) -> Input? {
        guard inputTypes.contains(type) else { return nil }
        let bind: JsonPath
        var values: [JsonValue]
        switch JsonUIComponent.resolve(type: type, props: props, location: location, report: nil) {
        case let .toggle(c):
            guard let b = c.bind else { return nil }
            bind = b
            values = [.bool(true), .bool(false)]
        case let .picker(c):
            guard let b = c.bind else { return nil }
            bind = b
            values = c.options.prefix(maxOptions).map(\.value)
        case let .slider(c):
            // 範囲の slider（`{lower, upper}` を書く）は入れない。
            guard !c.isRange, let b = c.bind else { return nil }
            bind = b
            values = distinct([.number(c.min), .number(c.max)])
        case let .textField(c):
            guard let b = c.bind else { return nil }
            bind = b
            // maxLength を超える候補は、入力欄が受け付けないので入れない。上限ちょうどの文字も試す。
            let limit = c.maxLength
            var candidates = texts(compared).filter { text in limit.map { text.unicodeScalars.count <= $0 } ?? true }
            if let limit, (1...maxTextLength).contains(limit) { candidates.append(String(repeating: "あ", count: limit)) }
            values = distinct(candidates.map { .string($0) })
        case let .datePicker(c):
            guard let b = c.bind else { return nil }
            bind = b
            values = distinct([c.min, c.max].compactMap { $0 }.map { .string($0.description) })
        case let .calendar(c):
            // 範囲の calendar（`{start, end}` を書く。押す順で値が変わる）は入れない。
            guard !c.isRange, let b = c.bind else { return nil }
            bind = b
            values = distinct(calendarDays(c).map { .string($0.description) })
        default:
            return nil
        }
        return values.isEmpty ? nil : Input(bind: bind, values: values)
    }

    /// calendar の押せる日を探す日数の上限（min から先・max から前へ。押せない日が続いても止まる）。
    static let maxCalendarScan = 62

    /// 1 日を選ぶ calendar に入れる日：`min` から先の最初の押せる日、`max` から前の最後の押せる日、`today`（押せるなら）の順。
    /// `min`・`max`・`today` の無い calendar は、端末の今日に頼らず決まる日が無いので入れない。Kotlin の `calendarDays` と同じ。
    private static func calendarDays(_ c: JsonUIComponent.Calendar) -> [JsonUIDate] {
        func scan(_ from: JsonUIDate?, _ step: (JsonUIDate) -> JsonUIDate?) -> JsonUIDate? {
            var day = from
            for _ in 0..<maxCalendarScan {
                guard let d = day else { return nil }
                if c.isSelectable(d) { return d }
                day = step(d)
            }
            return nil
        }
        var out: [JsonUIDate] = []
        if let first = scan(c.min, nextDay) { out.append(first) }
        if let last = scan(c.max, previousDay) { out.append(last) }
        if let today = c.today, c.isSelectable(today) { out.append(today) }
        return out
    }

    private static func nextDay(_ d: JsonUIDate) -> JsonUIDate? {
        if d.day < JsonUIDate.days(year: d.year, month: d.month) { return JsonUIDate(year: d.year, month: d.month, day: d.day + 1) }
        if d.month < 12 { return JsonUIDate(year: d.year, month: d.month + 1, day: 1) }
        return JsonUIDate(year: d.year + 1, month: 1, day: 1)
    }

    private static func previousDay(_ d: JsonUIDate) -> JsonUIDate? {
        if d.day > 1 { return JsonUIDate(year: d.year, month: d.month, day: d.day - 1) }
        if d.month > 1 { return JsonUIDate(year: d.year, month: d.month - 1, day: JsonUIDate.days(year: d.year, month: d.month - 1)) }
        return JsonUIDate(year: d.year - 1, month: 12, day: 31)
    }

    /// `request` アクションの `request` に当たる見本の値（`requests` は `{"match": {…}, "sample": 値}` の列。書いた順、同じ値は 1 つ）。
    /// `match` のキーがどれも `request` にあって値が同じなら当たる（データの契約と同じ当たり方）。形の違う行は読み飛ばす。Kotlin と同じ。
    static func requestSamples(_ requests: [JsonValue], _ request: JsonValue) -> [JsonValue] {
        guard let fields = request.objectValue else { return [] }
        let found = requests.compactMap { entry -> JsonValue? in
            guard let match = entry["match"]?.objectValue, let sample = entry["sample"] else { return nil }
            let hits = match.allSatisfy { pair in
                fields.exactValue(forKey: pair.key)?.strictlyEquals(pair.value) == true
            }
            // `hits ? sample : nil` と書くと、JsonValue が nil リテラルを受けるので `.null` の見本になる（当たらない行が null で残る）。
            guard hits else { return nil }
            return sample
        }
        return distinct(found)
    }

    /// `request` に当たる行の失敗の見本（行の `errors` の `{"message": 文字, "data"?: 値}`。`data` を省けば `null`）。書いた順、同じ値は 1 つ。
    /// 当たり方は `requestSamples` と同じ。形の違う要素は読み飛ばす。Kotlin と同じ。
    static func requestErrors(_ requests: [JsonValue], _ request: JsonValue) -> [JsonValue] {
        guard let fields = request.objectValue else { return [] }
        var found: [JsonValue] = []
        for entry in requests {
            guard let match = entry["match"]?.objectValue else { continue }
            let hits = match.allSatisfy { pair in
                fields.exactValue(forKey: pair.key)?.strictlyEquals(pair.value) == true
            }
            guard hits, let errors = entry["errors"]?.arrayValue else { continue }
            for error in errors {
                guard case let .string(message)? = error["message"] else { continue }
                found.append(.object(["message": .string(message), "data": error["data"] ?? .null]))
            }
        }
        return distinct(found)
    }

    /// 同じ値（正規の JSON が同じ）を 1 つにする。順は保つ。
    private static func distinct(_ values: [JsonValue]) -> [JsonValue] {
        // Swift の String は正規化して比べるので、UTF-16 の並びで比べる（NFC と NFD の文字を別の値として残す）。
        var seen = Set<[UInt16]>()
        return values.filter { seen.insert(Array($0.canonicalJSON.utf16)).inserted }
    }
}

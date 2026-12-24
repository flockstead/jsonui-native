/// 画面のテストの `input` の値が、描画の部品に入るか（仕様 `docs/spec/screen-tests.md` の「入らない値」）。
/// 描画と同じコアの判定（`TextField.edit`・`Picker.select`・`Slider.snap` など）で決める。Kotlin の `ScreenTestInput`・エディタの
/// `screen-test-inputs.ts` と同じ。
enum ScreenTestInput {
    /// 入る。値を書いて `onChange` を実行する。
    case write
    /// 今の表示と同じ。書かず、`onChange` も実行しない。
    case unchanged
    /// 入らない（手順の失敗）。値は文言用の訳。
    case refused(String)

    /// `type` の部品（評価した `props`、`bind` の今の値 `current`）に `value` を入れたときの結果。入力部品でなければ、いつも `write`。
    static func of(type: String, props: [String: JsonValue], location: String, value: JsonValue, current: JsonValue) -> ScreenTestInput {
        if let day = unselectableDate(type: type, props: props, location: location, value: value) { return .refused("\(day) は選べない日") }
        switch SduiComponent.resolve(type: type, props: props, location: location, report: nil) {
        case let .textField(c):
            return text(c, value: value, shown: SduiComponent.TextField.text(of: current, location: location, report: nil))
        case .toggle:
            guard case let .bool(on) = value else { return .refused("\(value.canonicalJSON) は true / false でない") }
            return on == SduiComponent.Toggle.isOn(of: current, location: location, report: nil) ? .unchanged : .write
        case let .picker(c):
            guard let index = c.options.firstIndex(where: { $0.value.strictlyEquals(value) }) else {
                return .refused("\(value.canonicalJSON) は選択肢に無い")
            }
            return c.select(index, current: current) == nil ? .unchanged : .write
        case let .slider(c):
            return slider(c, value: value, location: location, current: current)
        case let .pager(c):
            return pager(c, value: value, current: current)
        case .datePicker, .calendar:
            return value.strictlyEquals(current) ? .unchanged : .write
        default:
            return .write
        }
    }

    /// ナビゲーションのバーの検索欄（`bind` の今の値 `current`）に `value` を入れたときの結果。
    static func search(value: JsonValue, current: JsonValue) -> ScreenTestInput {
        guard case let .string(input) = value else { return .refused("\(value.canonicalJSON) は文字列でない") }
        return SduiNavigationBar.Search.edit(input, current: SduiNavigationBar.Search.text(of: current) ?? "") == nil ? .unchanged : .write
    }

    private static func text(_ field: SduiComponent.TextField, value: JsonValue, shown: String) -> ScreenTestInput {
        guard case let .string(input) = value else { return .refused("\(value.canonicalJSON) は文字列でない") }
        if input.unicodeScalars.elementsEqual(shown.unicodeScalars) { return .unchanged }
        if field.edit(input, current: shown) == nil { return .refused("maxLength の \(field.maxLength.map(String.init) ?? "") 文字を超える") }
        // 確定キーは改行を入れず onSubmit になる（改行 1 文字だけの貼り付けも見分けられない。仕様 13.1 節）。
        if field.isMultiline, !field.returnInsertsNewline, addsOneNewline(Array(input.unicodeScalars), to: Array(shown.unicodeScalars)) {
            return .refused("submitLabel のある欄に改行 1 文字は打てない")
        }
        return .write
    }

    /// `input` が `shown` のどこかに改行を 1 つ足しただけの文字か。
    private static func addsOneNewline(_ input: [Unicode.Scalar], to shown: [Unicode.Scalar]) -> Bool {
        guard input.count == shown.count + 1 else { return false }
        return input.indices.contains { input[$0] == "\n" && input[..<$0] == shown[..<$0] && input[($0 + 1)...].elementsEqual(shown[$0...]) }
    }

    private static func pager(_ pager: SduiComponent.Pager, value: JsonValue, current: JsonValue) -> ScreenTestInput {
        guard let page = pager.entries.indices.first(where: { value.strictlyEquals(.number(Double($0))) }) else {
            return .refused("\(value.canonicalJSON) はページの番号（0〜ページの数 - 1）でない")
        }
        return SduiComponent.Pager.settle(page, value: current, count: pager.entries.count, bound: true) == nil ? .unchanged : .write
    }

    private static func slider(_ slider: SduiComponent.Slider, value: JsonValue, location: String, current: JsonValue) -> ScreenTestInput {
        /// つまみの止まる位置なら、その数。
        func stop(_ v: JsonValue) -> Double? {
            guard case let .number(n) = v, slider.snap(n) == n else { return nil }
            return n
        }
        guard slider.isRange else {
            guard let n = stop(value) else { return .refused("\(value.canonicalJSON) はつまみの止まる位置（min〜max の刻み）でない") }
            return n == slider.value(of: current, location: location, report: nil) ? .unchanged : .write
        }
        guard case let .array(items) = value, items.count == 2, let lower = stop(items[0]), let upper = stop(items[1]), lower <= upper else {
            return .refused("\(value.canonicalJSON) は [下限, 上限] のつまみの止まる位置（min〜max の刻み）でない")
        }
        let now = slider.bounds(of: current, location: location, report: nil)
        return lower == now.lowerBound && upper == now.upperBound ? .unchanged : .write
    }
}

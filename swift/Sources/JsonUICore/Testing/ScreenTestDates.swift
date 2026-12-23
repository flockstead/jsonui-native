/// 画面のテストの `input` で、描画では選べない日を入れようとしていれば、その日（文言用）を返す（仕様 `docs/spec/screen-tests.md`、#1479）。
/// - `calendar`（1 日）：`"YYYY-MM-DD"` の値が押せない日（`min`〜`max` の外・`disabledDates`）。
/// - `calendar`（範囲）：`{start, end}` の始まり・終わりのどちらかが押せない日、終わりが始まりより前、間に `disabledDates` がある。
/// - `datePicker`：`"YYYY-MM-DD"` の値が `min`〜`max` の外。
/// 日付として読めない値・ほかの部品は見ない（値は変換せずにそのまま書く）。Kotlin の `unselectableDate` と同じ。
func unselectableDate(type: String, props: [String: JsonValue], location: String, value: JsonValue) -> String? {
    guard type == "calendar" || type == "datePicker" else { return nil }
    func day(_ v: JsonValue?) -> JsonUIDate? { v?.stringValue.flatMap { JsonUIDate(parsing: $0) } }
    switch JsonUIComponent.resolve(type: type, props: props, location: location, report: nil) {
    case let .calendar(c):
        if !c.isRange {
            guard let d = day(value), !c.isSelectable(d) else { return nil }
            return d.description
        }
        guard let fields = value.objectValue else { return nil }
        let start = day(fields.exactValue(forKey: "start"))
        let end = day(fields.exactValue(forKey: "end"))
        if let start, !c.isSelectable(start) { return start.description }
        if let end, !c.isSelectable(end) { return end.description }
        if let start, let end, end < start || c.disabledDates.contains(where: { $0 > start && $0 < end }) {
            return "\(start.description)〜\(end.description)"
        }
        return nil
    case let .datePicker(c):
        guard let d = day(value) else { return nil }
        if let min = c.min, d < min { return d.description }
        if let max = c.max, d > max { return d.description }
        return nil
    default:
        return nil
    }
}

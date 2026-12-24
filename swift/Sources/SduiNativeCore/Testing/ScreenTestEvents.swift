/// ノードに書いてあっても描画では走らないイベントの判定（仕様 `docs/spec/screen-tests.md` の「走らないイベント」）。
/// 画面のテストは手順の失敗にし、状態をたどる検査は手にしない。Kotlin の `ScreenTestEvents`・エディタの `screen-test-events.ts` と同じ。
enum ScreenTestEvents {
    private static let pressable: Set<String> = ["button", "text", "image", "icon", "column", "row", "stack"]
    private static let paged: Set<String> = ["list", "grid"]

    /// `bind` に書く操作の後に走るイベント（組み込みの部品だけ）。
    private static let writing: Set<String> = ["onChange", "onSubmit", "onBlur", "onDismiss"]

    /// イベントが走る組み込みの部品。載せていないイベント（`onAppear`・`onExpire` など）は、どの部品でも走る。
    private static let types: [String: Set<String>] = [
        "onTap": pressable,
        "onLongPress": pressable,
        "onChange": ["textField", "toggle", "picker", "datePicker", "calendar", "slider", "pager", "table", "panel"],
        "onSubmit": ["textField"],
        "onBlur": ["textField"],
        "onRefresh": ["list", "grid", "scroll"],
        "onEndReached": paged,
        "onStartReached": paged,
        "onReorder": ["list"],
        "onDismiss": ["panel"],
        "onLink": ["text", "markdown", "html"],
        "onPinTap": ["map"],
        "onRowTap": ["table"],
        "onSwipeLeft": ["swipeCards"],
        "onSwipeRight": ["swipeCards"],
    ]

    /// `type` の部品で `event` が走りうるか（props を見ない）。組み込みでない部品は、どのイベントも自分で走らせられる。
    static func runs(_ event: String, on type: String) -> Bool {
        guard let runsOn = types[event], !runsOn.contains(type) else { return true }
        if case .unknown = SduiComponent.resolve(type: type, props: [:], location: "", report: nil) { return true }
        return false
    }

    /// 評価した `props` の `type` の部品で、`event` が走らないか。
    static func isSilent(_ event: String, on type: String, props: [String: JsonValue]) -> Bool {
        guard runs(event, on: type) else { return true }
        // 組み込みでない部品と、どの部品でも走るイベント。
        guard let runsOn = types[event], runsOn.contains(type) else { return false }
        // 書く先（bind）の読めない入力は使えず、panel は開かない。
        if writing.contains(event), props["bind"]?.stringValue.flatMap(JsonPath.init(statePath:)) == nil { return true }
        switch (type, event) {
        case ("image", "onTap"), ("image", "onLongPress"):
            return props["zoomable"] == .bool(true)
        case ("list", "onRefresh"), ("scroll", "onRefresh"):
            return props["axis"]?.stringValue == "horizontal"
        case ("list", "onReorder"):
            guard case let .list(list) = SduiComponent.resolve(type: type, props: props, location: "", report: nil) else { return false }
            return list.reorder == nil
        case ("table", "onChange"):
            guard case let .table(table) = SduiComponent.resolve(type: type, props: props, location: "", report: nil) else { return false }
            return !table.columns.contains { $0.sortable }
        case ("textField", "onSubmit"):
            guard case let .textField(field) = SduiComponent.resolve(type: type, props: props, location: "", report: nil) else { return false }
            return field.returnInsertsNewline
        default:
            return false
        }
    }
}

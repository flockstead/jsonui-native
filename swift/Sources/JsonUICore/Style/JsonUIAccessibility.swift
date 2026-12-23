import Foundation

/// 読み上げ（VoiceOver・TalkBack）の指定（`props` の `accessibilityLabel` など。仕様 12.1 節）。どのコンポーネントにも書ける。
///
/// どのプロパティも `nil` は「指定なし」（プラットフォームの既定の読み上げ）。読み方は `JsonUIStyle` と同じで、
/// 読めない値は `invalidProp` を報告して指定なしとする。
public struct JsonUIAccessibility: Sendable, Hashable {
    /// 読み上げる名前（空でない文字列）。付けたノードは子孫と合わせて 1 つの要素になり、子孫の文字の代わりにこの名前を読む。
    public var label: String?
    /// 操作したときに起きることの説明（空でない文字列。ラベルの後に読む）。
    public var hint: String?
    /// `true` なら、ノードと子孫を読み上げない（飾りの画像など）。ほかの指定より勝つ。
    public var hidden: Bool?
    /// `true` なら見出しとして読む（見出しだけを順にたどれる）。
    public var heading: Bool?
    /// `true` なら選択中として読む（チップ・タブ風のボタンなど。iOS の `isSelected`、Android の `selected`）。
    public var selected: Bool?

    /// 指定を直接作ります（どれも省略時は指定なし）。
    public init(label: String? = nil, hint: String? = nil, hidden: Bool? = nil, heading: Bool? = nil, selected: Bool? = nil) {
        self.label = label
        self.hint = hint
        self.hidden = hidden
        self.heading = heading
        self.selected = selected
    }

    /// 何も指定していない。
    public var isEmpty: Bool { label == nil && hint == nil && hidden == nil && heading == nil && selected == nil }

    /// ラベル・ヒント・見出し・選択中を使わない入力のコンポーネント（入力の読み上げ・操作を消さないため。仕様 12.1 節）。
    static let inputTypes: Set<String> = ["textField", "toggle", "picker", "datePicker", "calendar", "slider", "map"]

    /// `type` のノードに実際に掛ける指定（仕様 12.1 節）。レンダラはこれを写すだけにする。
    ///
    /// - `hidden: true` なら、ほかを使わない。
    /// - 入力（`textField`・`toggle`・`picker`・`datePicker`・`calendar`・`slider`）と地図（`map`）では、ラベル・ヒント・見出し・選択中を使わない。
    /// - ヒントは `button` だけ。
    /// - `false` は指定なしと同じなので `nil` にする（結果の `hidden`・`heading`・`selected` は `true` か `nil`）。
    public func applied(toType type: String) -> JsonUIAccessibility {
        if hidden == true { return JsonUIAccessibility(hidden: true) }
        if Self.inputTypes.contains(type) { return JsonUIAccessibility() }
        return JsonUIAccessibility(
            label: label,
            hint: type == "button" ? hint : nil,
            heading: heading == true ? true : nil,
            selected: selected == true ? true : nil
        )
    }

    /// 空でない文字列。空の文字列は読み上げを消すのか既定に戻すのかがプラットフォームで違うので、読めない値とする。
    private static func nonEmpty(_ value: JsonValue) -> String? {
        value.stringValue.flatMap { $0.isEmpty ? nil : $0 }
    }

    /// 評価済みの `props` から読みます。`location` は `props` の場所。
    public static func resolve(_ props: [String: JsonValue], location: String, report: JsonUIIssueReporter?) -> JsonUIAccessibility {
        let reader = PropReader(props: props, location: location, report: report)
        return JsonUIAccessibility(
            label: reader.read("accessibilityLabel", "a non-empty string", nonEmpty),
            hint: reader.read("accessibilityHint", "a non-empty string", nonEmpty),
            hidden: reader.read("accessibilityHidden", "true or false", \.boolValue),
            heading: reader.read("accessibilityHeading", "true or false", \.boolValue),
            selected: reader.read("accessibilitySelected", "true or false", \.boolValue)
        )
    }
}

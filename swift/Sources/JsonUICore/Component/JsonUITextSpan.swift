/// `text` の `spans` の 1 つ（部分ごとに装飾した文字。仕様 13 節）。Kotlin の `JsonUITextSpan` と同じ。
///
/// どの見た目も `nil` は「指定なし」で、ノードの `props` の文字の見た目（`JsonUITextStyle`）をそのまま使う。
public struct JsonUITextSpan: Sendable, Hashable {
    /// この部分の文字。数値・bool は `${}` の埋め込みと同じ形で文字にする。
    public var text: String
    /// 文字の大きさ（pt / sp）。
    public var fontSize: Double?
    /// 文字の太さ。100〜900（100 刻み）。
    public var fontWeight: Int?
    /// 文字の色。リンクの部分の色は `JsonUIComponent.Text.linkColor` にそろえる。
    public var color: JsonUIColor?
    /// 文字の後ろの塗り（文の中のコード・メンションの目印など）。
    public var backgroundColor: JsonUIColor?
    /// 斜体にするか。
    public var italic: Bool?
    /// 書体。
    public var fontFamily: JsonUIFontFamily?
    /// 文字の線。`none` はノードの線を、この部分だけ消す。
    public var textDecoration: JsonUITextDecoration?
    /// リンクの値（`null` 以外ならどんな値でもよい）。押すとノードの `onLink` を、一時スコープ `link` にこの値を入れて実行する。
    /// ライブラリは URL として開かない。
    public var link: JsonValue?

    public init(
        text: String, fontSize: Double? = nil, fontWeight: Int? = nil, color: JsonUIColor? = nil, backgroundColor: JsonUIColor? = nil,
        italic: Bool? = nil, fontFamily: JsonUIFontFamily? = nil, textDecoration: JsonUITextDecoration? = nil, link: JsonValue? = nil
    ) {
        self.text = text
        self.fontSize = fontSize
        self.fontWeight = fontWeight
        self.color = color
        self.backgroundColor = backgroundColor
        self.italic = italic
        self.fontFamily = fontFamily
        self.textDecoration = textDecoration
        self.link = link
    }

    /// この部分を描く文字の見た目。ノードの文字の見た目 `base` に、この部分の指定を重ねる（指定の無いものは `base` のまま）。
    /// リンクの部分の色は `linkColor`（`JsonUIComponent.Text.linkColor`）で、`nil` なら `base` の色。
    /// 揃え・行数・行の高さ・文字の間隔は、ノードの段落全体のものなので `base` のまま。
    public func style(base: JsonUITextStyle, linkColor: JsonUIColor?) -> JsonUITextStyle {
        var style = base
        style.fontSize = fontSize ?? base.fontSize
        style.fontWeight = fontWeight ?? base.fontWeight
        // 部分が自分の色を持つときと、リンクの部分（SwiftUI はリンクを 1 色でしか塗れない）は、ノードのグラデーションをやめて 1 色で塗る。
        let own = link != nil ? linkColor ?? base.color : color
        style.color = own ?? base.color
        style.colorGradient = own == nil && link == nil ? base.colorGradient : nil
        style.italic = italic ?? base.italic
        style.fontFamily = fontFamily ?? base.fontFamily
        style.textDecoration = textDecoration ?? base.textDecoration
        return style
    }

    /// 1 つの `text` に書ける部分の数の上限。超えた分は描かずに報告する。
    public static let maxSpans = 1_000
}

extension PropReader {
    /// `spans` を読む。無い・`null` は `nil`（`text` を描く）。配列でなければ報告して `nil`。オブジェクトでない要素は報告して
    /// 読み飛ばす。`JsonUITextSpan.maxSpans` を超えた分は報告して捨てる。
    func spans() -> [JsonUITextSpan]? {
        guard let items = read("spans", "an array of span objects", { $0.arrayValue }) else { return nil }
        if items.count > JsonUITextSpan.maxSpans {
            report?(JsonUIIssue(code, at: "\(location).spans", "expected at most \(JsonUITextSpan.maxSpans) spans"))
        }
        return items.prefix(JsonUITextSpan.maxSpans).enumerated().compactMap { i, item in
            let at = "\(location).spans.\(i)"
            guard let fields = read(item, at: at, "a span object", { $0.objectValue }) else { return nil }
            var r = PropReader(props: fields, location: at, theme: theme, report: report)
            r.code = code
            return JsonUITextSpan(
                text: r.text("text"),
                fontSize: JsonUITextStyle.fontSize(r),
                fontWeight: JsonUITextStyle.fontWeight(r),
                color: r.color("color"),
                backgroundColor: r.color("backgroundColor"),
                italic: r.italic(),
                fontFamily: r.fontFamily(),
                textDecoration: r.textDecoration(),
                // `nil` と書くと JsonValue の `.null` に型づけされて「リンク」になってしまうので、Optional.none と書く。
                link: fields.exactValue(forKey: "link").flatMap { $0.isNull ? Optional.none : $0 }
            )
        }
    }
}

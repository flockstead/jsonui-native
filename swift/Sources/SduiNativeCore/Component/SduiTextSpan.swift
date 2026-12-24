/// `text` の `spans` の 1 つ（部分ごとに装飾した文字。仕様 13 節）。Kotlin の `SduiTextSpan` と同じ。
///
/// どの見た目も `nil` は「指定なし」で、ノードの `props` の文字の見た目（`SduiTextStyle`）をそのまま使う。
public struct SduiTextSpan: Sendable, Hashable {
    /// この部分の文字。数値・bool は `${}` の埋め込みと同じ形で文字にする。
    public var text: String
    /// 文字の大きさ（pt / sp）。
    public var fontSize: Double?
    /// 文字の太さ。100〜900（100 刻み）。
    public var fontWeight: Int?
    /// 文字の色。リンクの部分の色は `SduiComponent.Text.linkColor` にそろえる。
    public var color: SduiColor?
    /// 文字の後ろの塗り（文の中のコード・メンションの目印など）。
    public var backgroundColor: SduiColor?
    /// 斜体にするか。
    public var italic: Bool?
    /// 書体。
    public var fontFamily: SduiFontFamily?
    /// 文字の線。`none` はノードの線を、この部分だけ消す。
    public var textDecoration: SduiTextDecoration?
    /// リンクの値（`null` 以外ならどんな値でもよい）。押すとノードの `onLink` を、一時スコープ `link` にこの値を入れて実行する。
    /// ライブラリは URL として開かない。
    public var link: JsonValue?

    public init(
        text: String, fontSize: Double? = nil, fontWeight: Int? = nil, color: SduiColor? = nil, backgroundColor: SduiColor? = nil,
        italic: Bool? = nil, fontFamily: SduiFontFamily? = nil, textDecoration: SduiTextDecoration? = nil, link: JsonValue? = nil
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
    /// リンクの部分の色は `linkColor`（`SduiComponent.Text.linkColor`）で、`nil` なら `base` の色。
    /// 揃え・行数・行の高さ・文字の間隔は、ノードの段落全体のものなので `base` のまま。
    public func style(base: SduiTextStyle, linkColor: SduiColor?) -> SduiTextStyle {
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
    /// 読み飛ばす。`SduiTextSpan.maxSpans` を超えた分は報告して捨てる。
    func spans() -> [SduiTextSpan]? {
        guard let items = read("spans", "an array of span objects", { $0.arrayValue }) else { return nil }
        if items.count > SduiTextSpan.maxSpans {
            report?(SduiIssue(code, at: "\(location).spans", "expected at most \(SduiTextSpan.maxSpans) spans"))
        }
        return items.prefix(SduiTextSpan.maxSpans).enumerated().compactMap { i, item in
            let at = "\(location).spans.\(i)"
            guard let fields = read(item, at: at, "a span object", { $0.objectValue }) else { return nil }
            var r = PropReader(props: fields, location: at, theme: theme, report: report)
            r.code = code
            return SduiTextSpan(
                text: r.text("text"),
                fontSize: SduiTextStyle.fontSize(r),
                fontWeight: SduiTextStyle.fontWeight(r),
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

extension SduiTextSpan {
    /// 読み上げの操作の一覧に載せるリンク。
    package struct Link: Equatable {
        /// 操作の名前（リンクの文字）。
        package let name: String
        /// `onLink` に渡す値。
        package let value: JsonValue
    }

    /// `spans` のリンクを、書いた順に並べる。見た目の変わり目で分かれた、同じ値の隣り合う部分は 1 つにつなぐ
    /// （`[**太字** の続き](url)`）。空白だけのリンクは、名前の無い操作になるので載せない。
    package static func links(in spans: [SduiTextSpan]) -> [Link] {
        var links: [(name: String, value: JsonValue)] = []
        var last: JsonValue?
        for span in spans {
            if let link = span.link {
                if let last, link.isIdentical(to: last), let end = links.indices.last {
                    links[end].name += span.text
                } else {
                    links.append((span.text, link))
                }
            }
            last = span.link
        }
        return links.filter { !$0.name.allSatisfy(\.isWhitespace) }.map { Link(name: $0.name, value: $0.value) }
    }
}

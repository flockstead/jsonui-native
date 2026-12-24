extension PropReader {
    /// `markdown` の `props`。`text` は ``SduiMarkdown/maxLength`` 文字（コードポイント）まで読み、超えた分は報告して捨てる。
    func markdown() -> SduiComponent.Markdown {
        blocks(maxLength: SduiMarkdown.maxLength) { SduiMarkdown.parse($0, linkColor: $1, codeBackground: $2, onCapped: $3) }
    }

    /// `html` の `props`（仕様 13.7.1 節）。`markdown` と同じ形で、`text` を HTML として ``SduiHtml/maxLength`` 文字まで読む。
    func html() -> SduiComponent.Markdown {
        blocks(maxLength: SduiHtml.maxLength) { SduiHtml.parse($0, linkColor: $1, codeBackground: $2, onCapped: $3) }
    }

    private func blocks(
        maxLength: Int, parse: (String, SduiColor, SduiColor, @escaping () -> Void) -> [SduiMarkdownBlock]
    ) -> SduiComponent.Markdown {
        typealias Markdown = SduiComponent.Markdown
        var source = text("text")
        if source.unicodeScalars.count > maxLength {
            report?(SduiIssue(.invalidProp, at: "\(location).text", "expected at most \(maxLength) characters"))
            var scalars = String.UnicodeScalarView()
            scalars.append(contentsOf: source.unicodeScalars.prefix(maxLength))
            source = String(scalars)
        }
        let codeBackground = color("codeBackground") ?? Markdown.defaultCodeBackground
        let linkColor = color("linkColor") ?? Markdown.defaultLinkColor
        // 報告は 1 回だけ（解析の中から呼ばれるので、箱で持つ）。
        final class Flag { var value = false }
        let capped = Flag()
        return Markdown(
            blocks: parse(source, linkColor, codeBackground) {
                guard !capped.value else { return }
                capped.value = true
                report?(SduiIssue(.invalidProp, at: "\(location).text", "expected at most \(SduiTextSpan.maxSpans) styled parts in a block"))
            },
            spacing: length("spacing") ?? Markdown.defaultSpacing,
            codeBackground: codeBackground, linkColor: linkColor
        )
    }

    /// `image` の `props`。`url` のキーが無ければ報告する（描くときはプレースホルダ）。
    func image() -> SduiComponent.Image {
        let url = read("url", "a non-empty string") { value in value.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        if props.exactValue(forKey: "url") == nil {
            report?(SduiIssue(.invalidProp, at: "\(location).url", "image needs a url"))
        }
        return SduiComponent.Image(
            url: url,
            contentMode: choice("contentMode", SduiContentMode.allCases) ?? .fit,
            alt: read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 },
            zoomable: bool("zoomable") ?? false
        )
    }

    /// `icon` の `props`。`name` のキーが無ければ報告する。`color` はグラデーションも書け、そのときの単色は最初の色。
    func icon() -> SduiComponent.Icon {
        let name = read("name", "a non-empty string") { value in value.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        if props.exactValue(forKey: "name") == nil {
            report?(SduiIssue(.invalidProp, at: "\(location).name", "icon needs a name"))
        }
        let (color, gradient) = colorOrGradient("color", kind: "color")
        return SduiComponent.Icon(
            name: name,
            size: length("size") ?? SduiComponent.Icon.defaultSize,
            color: color ?? gradient?.stops.first?.color,
            colorGradient: gradient,
            alt: read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 }
        )
    }

    /// `scroll` の `props`。
    func scroll() -> SduiComponent.Scroll {
        var scroll = SduiComponent.Scroll(
            axis: choice("axis", SduiAxis.allCases) ?? .vertical,
            showsIndicators: bool("showsIndicators") ?? true,
            alignment: choice("alignment", SduiAlignment.allCases) ?? .start
        )
        scroll.scrollState = scrollStateBinding()
        scroll.stickyInset = length("stickyInset") ?? 0
        return scroll
    }

    /// `list` の `props`。区切るのは、`section` のパスが読める縦の `list` だけ（読めないときの報告は ``entries(readsSection:)`` が出す。
    /// 横では書いても区切らない）。`anchor` も縦だけ（横では読んで報告はするが `top` にする）。
    func list() -> SduiComponent.List {
        let entries = self.entries(readsSection: true)
        let axis = choice("axis", SduiAxis.allCases) ?? .vertical
        let sectioned = axis == .vertical && props.exactValue(forKey: "section")?.stringValue.flatMap { JsonPath(parsing: $0) } != nil
        var list = SduiComponent.List(
            entries: entries, axis: axis, spacing: length("spacing") ?? 0,
            sections: sectioned ? SduiListSection.sections(of: entries) : []
        )
        list.scrollState = scrollStateBinding()
        let anchor = choice("anchor", SduiListAnchor.allCases) ?? .top
        list.anchor = axis == .vertical ? anchor : .top
        // 横・見出しで区切る並びでは、読んで報告はするが使わない（仕様 14.1 節）。
        let reorder = self.reorder()
        list.reorder = axis == .vertical && !sectioned ? reorder : nil
        return list
    }

    /// `grid`・`row` の 1 列の最小の幅（``SduiFlowLayout/minimumColumnWidth`` 以上の長さ）。
    func minColumnWidth() -> Double? {
        read("minColumnWidth", "a length from 1 to 10000 or a @space/ or @radius/ token defined in the theme") { value in
            lengthOrToken(value).flatMap { $0 >= SduiFlowLayout.minimumColumnWidth ? $0 : nil }
        }
    }

    /// `grid` の `props`。`columns` は 1〜``SduiComponent/Grid/maxColumns`` の整数（既定は 2）。
    func grid() -> SduiComponent.Grid {
        typealias Grid = SduiComponent.Grid
        let columns = read("columns", "an integer from 1 to \(Grid.maxColumns)") { value -> Int? in
            guard case let .number(n) = value, n >= 1, n <= Double(Grid.maxColumns), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        var grid = Grid(entries: entries(readsSection: false), columns: columns ?? 2, spacing: length("spacing") ?? 0)
        grid.minColumnWidth = minColumnWidth()
        grid.scrollState = scrollStateBinding()
        return grid
    }

    /// `pager` の `props`。
    func pager() -> SduiComponent.Pager {
        typealias Pager = SduiComponent.Pager
        return Pager(
            entries: entries(readsSection: false),
            bind: optionalBind(),
            showsIndicator: bool("showsIndicator") ?? true,
            indicatorColor: color("indicatorColor") ?? Pager.defaultIndicatorColor,
            indicatorActiveColor: color("indicatorActiveColor") ?? Pager.defaultIndicatorActiveColor
        )
    }

    /// `textField` の `props`（仕様 13.1 節）。
    func textField() -> SduiComponent.TextField {
        typealias TextField = SduiComponent.TextField
        let maxLength = read("maxLength", "an integer from 1 to \(TextField.maxLengthCap)") { value -> Int? in
            guard case let .number(n) = value, n >= 1, n <= Double(TextField.maxLengthCap), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        let secure = bool("secure") ?? false
        let lines = textRows(secure: secure)
        return TextField(
            bind: bind(),
            placeholder: text("placeholder"),
            keyboard: choice("keyboard", SduiKeyboard.allCases) ?? .text,
            contentType: choice("contentType", SduiContentType.allCases),
            secure: secure,
            maxLength: maxLength,
            disabled: bool("disabled") ?? false,
            minRows: lines.min,
            maxRows: lines.max,
            submitLabel: choice("submitLabel", SduiSubmitLabel.allCases),
            autocorrect: bool("autocorrect"),
            autocapitalize: choice("autocapitalize", SduiAutocapitalize.allCases)
        )
    }
}

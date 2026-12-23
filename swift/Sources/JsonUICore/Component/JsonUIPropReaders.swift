extension PropReader {
    /// `markdown` の `props`。`text` は ``JsonUIMarkdown/maxLength`` 文字（コードポイント）まで読み、超えた分は報告して捨てる。
    func markdown() -> JsonUIComponent.Markdown {
        typealias Markdown = JsonUIComponent.Markdown
        var source = text("text")
        if source.unicodeScalars.count > JsonUIMarkdown.maxLength {
            report?(JsonUIIssue(.invalidProp, at: "\(location).text", "expected at most \(JsonUIMarkdown.maxLength) characters"))
            var scalars = String.UnicodeScalarView()
            scalars.append(contentsOf: source.unicodeScalars.prefix(JsonUIMarkdown.maxLength))
            source = String(scalars)
        }
        let codeBackground = color("codeBackground") ?? Markdown.defaultCodeBackground
        let linkColor = color("linkColor") ?? Markdown.defaultLinkColor
        // 報告は 1 回だけ（解析の中から呼ばれるので、箱で持つ）。
        final class Flag { var value = false }
        let capped = Flag()
        return Markdown(
            blocks: JsonUIMarkdown.parse(source, linkColor: linkColor, codeBackground: codeBackground) {
                guard !capped.value else { return }
                capped.value = true
                report?(JsonUIIssue(.invalidProp, at: "\(location).text", "expected at most \(JsonUITextSpan.maxSpans) styled parts in a block"))
            },
            spacing: length("spacing") ?? Markdown.defaultSpacing,
            codeBackground: codeBackground, linkColor: linkColor
        )
    }

    /// `image` の `props`。`url` のキーが無ければ報告する（描くときはプレースホルダ）。
    func image() -> JsonUIComponent.Image {
        let url = read("url", "a non-empty string") { value in value.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        if props.exactValue(forKey: "url") == nil {
            report?(JsonUIIssue(.invalidProp, at: "\(location).url", "image needs a url"))
        }
        return JsonUIComponent.Image(
            url: url,
            contentMode: choice("contentMode", JsonUIContentMode.allCases) ?? .fit,
            alt: read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 },
            zoomable: bool("zoomable") ?? false
        )
    }

    /// `icon` の `props`。`name` のキーが無ければ報告する。`color` はグラデーションも書け、そのときの単色は最初の色。
    func icon() -> JsonUIComponent.Icon {
        let name = read("name", "a non-empty string") { value in value.stringValue.flatMap { $0.isEmpty ? nil : $0 } }
        if props.exactValue(forKey: "name") == nil {
            report?(JsonUIIssue(.invalidProp, at: "\(location).name", "icon needs a name"))
        }
        let (color, gradient) = colorOrGradient("color", kind: "color")
        return JsonUIComponent.Icon(
            name: name,
            size: length("size") ?? JsonUIComponent.Icon.defaultSize,
            color: color ?? gradient?.stops.first?.color,
            colorGradient: gradient,
            alt: read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 }
        )
    }

    /// `scroll` の `props`。
    func scroll() -> JsonUIComponent.Scroll {
        var scroll = JsonUIComponent.Scroll(
            axis: choice("axis", JsonUIAxis.allCases) ?? .vertical,
            showsIndicators: bool("showsIndicators") ?? true,
            alignment: choice("alignment", JsonUIAlignment.allCases) ?? .start
        )
        scroll.scrollState = scrollStateBinding()
        scroll.stickyInset = length("stickyInset") ?? 0
        return scroll
    }

    /// `list` の `props`。区切るのは、`section` のパスが読める縦の `list` だけ（読めないときの報告は ``entries(readsSection:)`` が出す。
    /// 横では書いても区切らない）。`anchor` も縦だけ（横では読んで報告はするが `top` にする）。
    func list() -> JsonUIComponent.List {
        let entries = self.entries(readsSection: true)
        let axis = choice("axis", JsonUIAxis.allCases) ?? .vertical
        let sectioned = axis == .vertical && props.exactValue(forKey: "section")?.stringValue.flatMap { JsonPath(parsing: $0) } != nil
        var list = JsonUIComponent.List(
            entries: entries, axis: axis, spacing: length("spacing") ?? 0,
            sections: sectioned ? JsonUIListSection.sections(of: entries) : []
        )
        list.scrollState = scrollStateBinding()
        let anchor = choice("anchor", JsonUIListAnchor.allCases) ?? .top
        list.anchor = axis == .vertical ? anchor : .top
        return list
    }

    /// `grid` の `props`。`columns` は 1〜``JsonUIComponent/Grid/maxColumns`` の整数（既定は 2）。
    func grid() -> JsonUIComponent.Grid {
        typealias Grid = JsonUIComponent.Grid
        let columns = read("columns", "an integer from 1 to \(Grid.maxColumns)") { value -> Int? in
            guard case let .number(n) = value, n >= 1, n <= Double(Grid.maxColumns), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        var grid = Grid(entries: entries(readsSection: false), columns: columns ?? 2, spacing: length("spacing") ?? 0)
        grid.scrollState = scrollStateBinding()
        return grid
    }

    /// `pager` の `props`。
    func pager() -> JsonUIComponent.Pager {
        typealias Pager = JsonUIComponent.Pager
        return Pager(
            entries: entries(readsSection: false),
            bind: optionalBind(),
            showsIndicator: bool("showsIndicator") ?? true,
            indicatorColor: color("indicatorColor") ?? Pager.defaultIndicatorColor,
            indicatorActiveColor: color("indicatorActiveColor") ?? Pager.defaultIndicatorActiveColor
        )
    }

    /// `textField` の `props`（仕様 13.1 節）。
    func textField() -> JsonUIComponent.TextField {
        typealias TextField = JsonUIComponent.TextField
        let maxLength = read("maxLength", "an integer from 1 to \(TextField.maxLengthCap)") { value -> Int? in
            guard case let .number(n) = value, n >= 1, n <= Double(TextField.maxLengthCap), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        let secure = bool("secure") ?? false
        let lines = textRows(secure: secure)
        return TextField(
            bind: bind(),
            placeholder: text("placeholder"),
            keyboard: choice("keyboard", JsonUIKeyboard.allCases) ?? .text,
            contentType: choice("contentType", JsonUIContentType.allCases),
            secure: secure,
            maxLength: maxLength,
            disabled: bool("disabled") ?? false,
            minRows: lines.min,
            maxRows: lines.max,
            submitLabel: choice("submitLabel", JsonUISubmitLabel.allCases),
            autocorrect: bool("autocorrect"),
            autocapitalize: choice("autocapitalize", JsonUIAutocapitalize.allCases)
        )
    }
}

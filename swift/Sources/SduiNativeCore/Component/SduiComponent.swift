/// 組み込みコンポーネントの種類と、その `props`（スタイル以外）を読んだ結果。
///
/// 決まりは `docs/spec/schema-v1.md` の 13 節。スタイル（`padding` など）は `SduiStyle` / `SduiTextStyle` が読む。
/// 読めない値は `invalidProp` を報告して既定値にする。`null` は「指定なし」で、報告しない。
/// ケースは今後増える（入力系など）。ケースの追加はソース互換でない変更として、リリースノートに書く。
public enum SduiComponent: Sendable, Hashable {
    case text(Text)
    /// Markdown の文字（13.7 節）。
    case markdown(Markdown)
    case image(Image)
    /// 動画（13 節）。
    case video(Video)
    /// 地図とピン（13 節）。
    case map(Map)
    /// 名前で指す、各 OS の標準の絵のアイコン（13 節）。
    case icon(Icon)
    case button(Button)
    case column(Column)
    case row(Row)
    case stack(Stack)
    /// 子のうち、中身の大きさのまま入る最初の 1 つだけを描く（13 節）。
    case firstFit(FirstFit)
    case spacer(Spacer)
    case scroll(Scroll)
    case divider(Divider)
    case list(List)
    case grid(Grid)
    /// 横にめくる、1 項目 = 1 ページの並び（14.3 節）。
    case pager(Pager)
    /// 指で左右に払って 1 枚ずつ選ぶ、重ねたカード（14.4 節）。
    case swipeCards(SwipeCards)
    /// 1 行の文字の入力（13.1 節）。
    case textField(TextField)
    /// オン・オフの切り替え（13.1 節）。
    case toggle(Toggle)
    /// 画面の中に重ねるパネル（引き出し・シート。13 節）。
    case panel(Panel)
    /// 選択肢から 1 つを選ぶ（13.1 節）。
    case picker(Picker)
    /// 日付を選ぶ（13.1 節）。
    case datePicker(DatePicker)
    /// その場に出す月のカレンダー（13.1 節）。
    case calendar(Calendar)
    /// 進み具合のバー・円（13 節）。
    case progress(Progress)
    /// 読み込み中に出す、形だけの仮の表示（13 節）。
    case skeleton(Skeleton)
    /// 数値・数値の範囲を選ぶ（13.1 節）。
    case slider(Slider)
    /// 中身を横に流し続ける帯（13 節）。子は `row` と同じく横に並べる。
    case marquee(Marquee)
    /// 紙吹雪を一度だけ舞わせる（13 節）。
    case confetti(Confetti)
    /// QR コード（13 節）。
    case qrCode(QRCode)
    /// 1 次元のバーコード（13 節）。
    case barcode(Barcode)
    /// 行と列のある表（13 節）。
    case table(Table)
    /// 数の並びのグラフ（13 節）。
    case chart(Chart)
    /// `async`（データソースの状態で `content`・`loading`・`error` を出し分ける）。`props` は持たない。
    /// 出し分けは `SduiAsyncPhase.of`、`source`・スロットはノード（`SduiNode`）から読む。
    case async
    /// 組み込みでない `type`。アプリが登録したカスタムコンポーネント（#7）で描く。
    case unknown(type: String)

    /// 文字。
    public struct Text: Sendable, Hashable {
        /// 表示する文字列。数値・bool は `${}` の埋め込みと同じ形で文字にする。
        public var text: String
        /// 部分ごとに装飾した文字（`props.spans`）。`nil` 以外なら `text` の代わりにこれを順につないで描く。
        /// 見た目の指定の無いところは、ノードの文字の見た目を使う。
        public var spans: [SduiTextSpan]?

        public init(text: String = "", spans: [SduiTextSpan]? = nil) {
            self.text = text
            self.spans = spans
        }

        /// `props` から読む。`format: markdown` なら、`text` の文の中の記法を部分の並び（`spans`）にする（仕様 13.6 節）。
        /// `spans` も書いてあれば `spans` を使い、`format` を報告する。
        static func resolve(_ r: PropReader, location: String, report: SduiIssueReporter?) -> Text {
            let text = r.text("text")
            let spans = r.spans()
            guard r.choice("format", SduiTextFormat.allCases) == .markdown else { return Text(text: text, spans: spans) }
            if spans != nil {
                report?(SduiIssue(.invalidProp, at: "\(location).format", "spans and format: markdown cannot be used together; spans is drawn"))
                return Text(text: SduiMarkdown.prefixCountingMarks(text, max: .max).unmarked, spans: spans)
            }
            // 長さは、埋め込んだ値の印を数えずに数える（印と記号の間では切らない）。
            let source = SduiMarkdown.prefixCountingMarks(text, max: SduiMarkdown.maxLength)
            if source.cut {
                report?(SduiIssue(.invalidProp, at: "\(location).text", "expected at most \(SduiMarkdown.maxLength) characters"))
            }
            let linkColor = r.color("linkColor") ?? Markdown.defaultLinkColor
            let codeBackground = r.color("codeBackground") ?? Markdown.defaultCodeBackground
            var capped = false
            let parsed = SduiMarkdown.inline(source.text, linkColor: linkColor, codeBackground: codeBackground) {
                capped = true
            }
            if capped {
                report?(SduiIssue(.invalidProp, at: "\(location).text", "expected at most \(SduiTextSpan.maxSpans) styled parts"))
            }
            // 中身が空なら、format の無い text と同じく空の文字を描く。
            guard !parsed.isEmpty else { return Text(text: "") }
            return Text(text: parsed.map(\.text).joined(), spans: parsed)
        }

        /// リンクの部分の色。最初のリンクの部分（`link` を持つ部分）の `color`。`nil` ならノードの文字の色。
        /// リンクの部分はどれもこの色で描く（SwiftUI はリンクを 1 色でしか塗れないため、両方でそろえる）。
        public var linkColor: SduiColor? {
            spans?.first { $0.link != nil }?.color
        }
    }

    /// Markdown の文字（仕様 13.7 節）と、HTML の文字（`html`。13.7.1 節）。`blocks` を縦に `spacing` あけて並べる。リンクを押すとノードの `onLink` を、
    /// 一時スコープ `link` に URL の文字列を入れて実行する。
    public struct Markdown: Sendable, Hashable {
        /// かたまりとかたまりの間の既定（pt / dp）。
        public static let defaultSpacing: Double = 12
        /// リンクの色の既定（iOS の明るい表示の青）。
        public static let defaultLinkColor = SduiColor(red: 0x00, green: 0x7A, blue: 0xFF)
        /// コードの後ろの塗りの既定（薄い灰色）。
        public static let defaultCodeBackground = SduiColor(red: 0x76, green: 0x76, blue: 0x80, alpha: 0x1F)

        /// 読んだかたまりの並び。
        public var blocks: [SduiMarkdownBlock]
        /// かたまりとかたまりの間（pt / dp）。
        public var spacing: Double
        /// コード（文の中とかたまり）の後ろの塗り。
        public var codeBackground: SduiColor
        /// リンクの部分の色（ノードで 1 色。仕様 13.7 節）。
        public var linkColor: SduiColor

        public init(
            blocks: [SduiMarkdownBlock], spacing: Double = Markdown.defaultSpacing,
            codeBackground: SduiColor = Markdown.defaultCodeBackground, linkColor: SduiColor = Markdown.defaultLinkColor
        ) {
            self.blocks = blocks
            self.spacing = spacing
            self.codeBackground = codeBackground
            self.linkColor = linkColor
        }
    }

    /// 画像。
    public struct Image: Sendable, Hashable {
        /// 画像の URL。`nil` なら画像を出さない（読み込みはアプリの画像ローダーが行う）。
        public var url: String?
        /// 枠への収め方。
        public var contentMode: SduiContentMode
        /// 読み上げ用の説明。`nil` なら飾りの画像として扱う（JSON の空文字も `nil`）。
        public var alt: String?
        /// その場でピンチ・ダブルタップで拡大できるか（仕様 13 節。拡大の動きは ``SduiImageZoom``）。
        public var zoomable: Bool

        public init(url: String?, contentMode: SduiContentMode = .fit, alt: String? = nil, zoomable: Bool = false) {
            self.url = url
            self.contentMode = contentMode
            self.alt = alt
            self.zoomable = zoomable
        }
    }

    /// アイコン。組み込みの名前（`schema/icons.json`）は、iOS は SF Symbols、Android は Material Symbols の絵で描く。
    /// アプリは同じ名前で上書き・追加できる。知らない名前は大きさぶんの空きにして、レンダラが報告する。
    public struct Icon: Sendable, Hashable {
        /// 既定の大きさ（pt / dp）。
        public static let defaultSize: Double = 24

        /// アイコンの名前（塗りつぶし版は末尾に `.fill`）。`nil` なら何も描かず大きさぶん空ける。
        public var name: String?
        /// 一辺の大きさ（pt / dp）。
        public var size: Double
        /// 色。`nil` なら文字の既定の色。`colorGradient` があればその最初の色。
        public var color: SduiColor?
        /// アイコンを塗るグラデーション（`color` にオブジェクトを書いたとき。アイコンの枠全体に掛ける）。
        public var colorGradient: SduiGradient?
        /// 読み上げ用の説明。`nil` なら飾りとして扱う（JSON の空文字も `nil`）。
        public var alt: String?

        /// `colorGradient` があれば、`color` の代わりにグラデーションで塗る。
        public init(
            name: String?, size: Double = Icon.defaultSize, color: SduiColor? = nil, colorGradient: SduiGradient? = nil, alt: String? = nil
        ) {
            self.name = name
            self.size = size
            self.color = color
            self.colorGradient = colorGradient
            self.alt = alt
        }
    }

    /// ボタン。押したときは `onTap` を実行する。
    public struct Button: Sendable, Hashable {
        /// ボタンの文字。
        public var title: String
        /// `true` なら押せない。
        public var disabled: Bool

        public init(title: String = "", disabled: Bool = false) {
            self.title = title
            self.disabled = disabled
        }
    }

    /// 子を縦に並べる。
    public struct Column: Sendable, Hashable {
        /// 子と子の間隔（pt / dp）。
        public var spacing: Double
        /// 子の横方向の揃え。既定は `start`。
        public var alignment: SduiAlignment
        /// 繰り返す項目（`items`・`key`。``Row/maxItems`` 個まで）。ノードに `template` があれば、子の代わりにこの数だけ `template` を並べる。
        public var entries: [SduiListEntry] = []

        public init(spacing: Double = 0, alignment: SduiAlignment = .start) {
            self.spacing = spacing
            self.alignment = alignment
        }
    }

    /// 子を横に並べる。
    public struct Row: Sendable, Hashable {
        /// 子と子の間隔（pt / dp）。
        public var spacing: Double
        /// 子の縦方向の揃え（`start` は上、`end` は下）。`wrap` なら行の中での揃え。既定は `center`。
        public var alignment: SduiAlignment
        /// 入らない子を次の行に送るか（折り返しの並び。置き方は ``SduiFlowLayout``）。既定は `false`。
        public var wrap: Bool
        /// `wrap` のときの行と行の間（pt / dp）。既定は 0。
        public var lineSpacing: Double
        /// `wrap` のときの 1 列の最小の幅（pt / dp。1 以上）。あれば、子を同じ幅の列に並べる（``SduiFlowLayout/columns(width:spacing:minColumnWidth:limit:)``）。
        public var minColumnWidth: Double?
        /// `wrap` のときの、行の幅の中での行の寄せ方（`start` は書き始めの側。`minColumnWidth` があれば効かない）。既定は `start`。
        public var lineAlignment: SduiAlignment = .start
        /// 繰り返す項目（`items`・`key`。``maxItems`` 個まで）。ノードに `template` があれば、子の代わりにこの数だけ `template` を並べる。
        public var entries: [SduiListEntry] = []

        /// `row`・`column` が繰り返す項目の数の上限（スクロールせずに全部を描くので、`list` より小さい）。超えた分は描かない。
        public static let maxItems = 100

        public init(spacing: Double = 0, alignment: SduiAlignment = .center, wrap: Bool = false, lineSpacing: Double = 0) {
            self.spacing = spacing
            self.alignment = alignment
            self.wrap = wrap
            self.lineSpacing = lineSpacing
        }
    }

    /// 子を重ねる（後の子が手前）。
    public struct Stack: Sendable, Hashable {
        /// 子の置き場所。既定は `topStart`。
        public var alignment: SduiStackAlignment

        public init(alignment: SduiStackAlignment = .topStart) {
            self.alignment = alignment
        }
    }

    /// 子のうち、`axis` の向きに中身の大きさのまま入る最初の 1 つだけを描く（どれも入らなければ最後の子。仕様 13 節）。
    public struct FirstFit: Sendable, Hashable {
        /// 重ねられる `firstFit` の段数（自分を含む）。これより深いものは測らず、最後の子を描いて報告する。
        public static let maxDepth = 4
        /// ``maxDepth`` を超えたときの報告の文。
        public static let tooDeep = "firstFit is nested more than \(maxDepth) levels; the last child is drawn without measuring"

        /// 入るかを見る向き。既定は横。
        public var axis: SduiAxis

        public init(axis: SduiAxis = .horizontal) {
            self.axis = axis
        }
    }

    /// `column` / `row` の中で残りの場所を埋める空き。
    public struct Spacer: Sendable, Hashable {
        /// 最小の長さ（pt / dp）。既定は 0（SwiftUI の既定の最小間隔ではない）。
        public var minLength: Double

        public init(minLength: Double = 0) {
            self.minLength = minLength
        }
    }

    /// 中身をスクロールさせる。
    public struct Scroll: Sendable, Hashable {
        /// スクロールの向き。
        public var axis: SduiAxis
        /// スクロールバーを出すか。Android（Compose）には標準のスクロールバーが無いので無視する（仕様 8 節）。
        public var showsIndicators: Bool
        /// 子の交わる向きの揃え（横なら縦の揃えで `start` は上、縦なら横の揃え）。既定は `start`。
        public var alignment: SduiAlignment
        /// スクロールの様子を書く先（仕様 13 節）。`nil` なら書かない。自分でスクロールする縦の `scroll` だけが書く。
        public var scrollState: SduiScrollStateBinding?
        /// 上に重ねた固定のヘッダーの高さ（pt / dp。仕様 13 節）。貼り付く子（`sticky`）・`scrollTo` で止める位置・
        /// `scrollState` の `section` の線を、上端からこれだけ下げる。自分でスクロールする縦の `scroll` だけで効く。既定は 0。
        public var stickyInset: Double = 0

        public init(axis: SduiAxis = .vertical, showsIndicators: Bool = true, alignment: SduiAlignment = .start) {
            self.axis = axis
            self.showsIndicators = showsIndicators
            self.alignment = alignment
        }
    }

    /// 区切り線。
    public struct Divider: Sendable, Hashable {
        /// 線の太さ（pt / dp）。
        public var thickness: Double
        /// 線の色。`nil` ならプラットフォームの既定。
        public var color: SduiColor?

        public init(thickness: Double = 1, color: SduiColor? = nil) {
            self.thickness = thickness
            self.color = color
        }
    }

    /// 進み具合のバー・円。
    public struct Progress: Sendable, Hashable {
        /// 進み具合（0〜1）。`nil` なら終わりの見えない形（流れるバー・回る円）。
        public var value: Double?
        /// 形（`props.shape`。`style` は名前付きのスタイル（15.1 節）に使うので別の名前にする）。
        public var shape: SduiProgressShape
        /// 進んだ所の色。`nil` ならプラットフォームの既定（iOS はアクセントの色、Android は Material の primary）。
        public var color: SduiColor?
        /// 残りの所（下地）の色。`nil` ならプラットフォームの既定。
        public var trackColor: SduiColor?

        /// 読み上げでは、進み具合を「何パーセント」と読む（名前は `accessibilityLabel`。12.1 節）。
        public init(value: Double? = nil, shape: SduiProgressShape = .bar, color: SduiColor? = nil, trackColor: SduiColor? = nil) {
            self.value = value
            self.shape = shape
            self.color = color
            self.trackColor = trackColor
        }

        /// `props.value` を読む。無い・`null` は `nil`（終わりの見えない形）。0〜1 の外の数値は収めて報告、数値でなければ報告して `nil`。
        static func readValue(_ props: [String: JsonValue], location: String, report: SduiIssueReporter?) -> Double? {
            guard let raw = props.exactValue(forKey: "value"), !raw.isNull else { return nil }
            // NaN は数でない値と同じに扱う（報告して終わりの見えない形。0〜1 に収められない。仕様 13 節）。
            guard case let .number(n) = raw, !n.isNaN else {
                report?(SduiIssue(.invalidProp, at: "\(location).value", "expected a number from 0 to 1 or null"))
                return nil
            }
            let clamped = min(max(n, 0), 1)
            if clamped != n {
                report?(SduiIssue(.invalidProp, at: "\(location).value", "expected a number from 0 to 1 or null"))
            }
            return PropReader.unsigned(clamped)
        }
    }

    /// `type` と評価済みの `props` から読みます。`location` は `props` の場所（`body.children.0.props`）。
    /// `type` は正規化せず、コードポイントの並びで比べる。長さ・色のトークンは `theme` で値に置き換える。
    /// `entrySlot` を渡すと、`list`・`grid`・`pager`・`swipeCards` の項目を、`items`・`key` が前と同じ間は作り直さずに使い回す（仕様 14.1 節）。
    public static func resolve(
        type: String, props: [String: JsonValue], location: String, theme: SduiTheme? = nil, report: SduiIssueReporter?,
        entrySlot: SduiListEntryCache.Slot? = nil
    ) -> SduiComponent {
        var r = PropReader(props: props, location: location, theme: theme, report: report)
        r.entrySlot = entrySlot
        guard let kind = Kind.allCases.first(where: { $0.rawValue.unicodeScalars.elementsEqual(type.unicodeScalars) }) else {
            return .unknown(type: type)
        }
        switch kind {
        case .text:
            return .text(Text.resolve(r, location: location, report: report))
        case .markdown:
            return .markdown(r.markdown())
        case .html:
            return .markdown(r.html())
        case .image:
            return .image(r.image())
        case .video:
            return .video(r.video(location: location, report: report))
        case .icon:
            return .icon(r.icon())
        case .button:
            return .button(Button(title: r.text("title"), disabled: r.bool("disabled") ?? false))
        case .column:
            var column = Column(spacing: r.length("spacing") ?? 0, alignment: r.choice("alignment", SduiAlignment.allCases) ?? .start)
            column.entries = r.repeatedEntries()
            return .column(column)
        case .row:
            var row = Row(
                spacing: r.length("spacing") ?? 0,
                alignment: r.choice("alignment", SduiAlignment.allCases) ?? .center,
                wrap: r.bool("wrap") ?? false,
                lineSpacing: r.length("lineSpacing") ?? 0
            )
            row.minColumnWidth = r.minColumnWidth()
            row.lineAlignment = r.choice("lineAlignment", SduiAlignment.allCases) ?? .start
            row.entries = r.repeatedEntries()
            return .row(row)
        case .stack:
            return .stack(Stack(alignment: r.choice("alignment", SduiStackAlignment.allCases) ?? .topStart))
        case .firstFit:
            return .firstFit(FirstFit(axis: r.choice("axis", SduiAxis.allCases) ?? .horizontal))
        case .spacer:
            return .spacer(Spacer(minLength: r.length("minLength") ?? 0))
        case .scroll:
            return .scroll(r.scroll())
        case .divider:
            return .divider(Divider(thickness: r.length("thickness") ?? 1, color: r.color("color")))
        case .list:
            return .list(r.list())
        case .grid:
            return .grid(r.grid())
        case .pager:
            return .pager(r.pager())
        case .swipeCards:
            return .swipeCards(r.swipeCards())
        case .async:
            return .async
        case .textField:
            return .textField(r.textField())
        case .panel:
            return .panel(Panel(bind: r.bind(), edge: r.choice("edge", SduiPanelEdge.allCases) ?? .bottom))
        case .toggle:
            return .toggle(Toggle(
                bind: r.bind(), label: r.text("label"), disabled: r.bool("disabled") ?? false, tint: r.color("tint"),
                variant: r.choice("variant", SduiToggleVariant.allCases) ?? .switch
            ))
        case .datePicker:
            let range = r.dateRange()
            return .datePicker(DatePicker(
                bind: r.bind(), placeholder: r.text("placeholder"), min: range.min, max: range.max, disabled: r.bool("disabled") ?? false,
                format: r.dateFormat()
            ))
        case .calendar:
            return .calendar(r.calendar())
        case .map:
            return .map(r.map())
        case .progress:
            return .progress(Progress(
                value: Progress.readValue(props, location: location, report: report),
                shape: r.choice("shape", SduiProgressShape.allCases) ?? .bar,
                color: r.color("color"),
                trackColor: r.color("trackColor")
            ))
        case .slider:
            return .slider(r.slider())
        case .skeleton:
            return .skeleton(r.skeleton())
        case .marquee:
            return .marquee(r.marquee())
        case .confetti:
            return .confetti(r.confetti())
        case .qrCode:
            return .qrCode(r.qrCode())
        case .barcode:
            return .barcode(r.barcode())
        case .table:
            return .table(r.table())
        case .chart:
            return .chart(r.chart())
        case .picker:
            return .picker(Picker(
                bind: r.bind(), options: r.pickerOptions(), placeholder: r.text("placeholder"), disabled: r.bool("disabled") ?? false
            ))
        }
    }

    /// 組み込みの部品の type（能力表 `schema/capabilities.json` の components と同じであることをテストが確かめる）。
    static var builtinTypes: [String] { Kind.allCases.map(\.rawValue) }

    private enum Kind: String, CaseIterable {
        case text, markdown, html, image, video, map, icon, button, column, row, stack, firstFit, spacer, scroll, divider, list, grid, pager, swipeCards, async, textField, toggle, picker, datePicker, calendar,
             progress, slider, skeleton, marquee, confetti, qrCode, barcode, table, chart, panel
    }
}

/// 並べた子の揃え。`column` では横（`start` は書き始め側）、`row` では縦（`start` は上）の揃え。
/// JSON から読むときは `init(rawValue:)` ではなく `SduiComponent.resolve` を使う（名前を正規化せずに比べるため）。
public enum SduiAlignment: String, Sendable, Hashable, CaseIterable {
    case start, center, end
}

/// `stack` の子の置き場所。左右は書字方向に従う。`start` / `end` は縦が中央。
public enum SduiStackAlignment: String, Sendable, Hashable, CaseIterable {
    case topStart, top, topEnd, start, center, end, bottomStart, bottom, bottomEnd
}

/// 画像の枠への収め方。
public enum SduiContentMode: String, Sendable, Hashable, CaseIterable {
    /// 縦横比を保って枠に全部収める（余白ができうる）。
    case fit
    /// 縦横比を保って枠を埋める（はみ出した分は切り抜く）。
    case fill
}

/// スクロールの向き。
public enum SduiAxis: String, Sendable, Hashable, CaseIterable {
    case vertical, horizontal
}

/// 縦の `list` の並べ始める端（`anchor`。仕様 14.1 節）。
public enum SduiListAnchor: String, Sendable, Hashable, CaseIterable {
    /// 上から見せる（既定）。
    case top
    /// 下から見せ、下端にいる間は下端に付いたままにする（チャット・コメント欄。``SduiBottomAnchor``）。
    case bottom
}

/// 進み具合（`progress`）の形。
public enum SduiProgressShape: String, Sendable, Hashable, CaseIterable {
    /// 横に伸びるバー（既定）。
    case bar
    /// 円。
    case circle
}

extension PropReader {
    /// 文字として読む。無い・`null` は空文字。数値・bool は `${}` の埋め込みと同じ形。配列・オブジェクトは報告して空文字。
    func text(_ key: String) -> String {
        read(key, "a string, number or bool") { value -> String? in
            switch value {
            case .array, .object: nil
            default: SduiTemplate.embed(value)
            }
        } ?? ""
    }

    func bool(_ key: String) -> Bool? {
        read(key, "true or false") { $0.boolValue }
    }

    /// 決まった名前のどれか。名前は正規化せず、コードポイントの並びで比べる。
    func choice<T: RawRepresentable>(_ key: String, _ cases: [T]) -> T? where T.RawValue == String {
        read(key, cases.map(\.rawValue).joined(separator: ", ")) { value in
            value.stringValue.flatMap { name in cases.first { $0.rawValue.unicodeScalars.elementsEqual(name.unicodeScalars) } }
        }
    }
}

/// `text` の `props.format`（仕様 13.6 節）。
enum SduiTextFormat: String, CaseIterable {
    /// 書いたとおりの文字（既定）。
    case plain
    /// 文の中の Markdown の記法（太字・斜体・取り消し線・コード・リンク）だけを読む。
    case markdown
}

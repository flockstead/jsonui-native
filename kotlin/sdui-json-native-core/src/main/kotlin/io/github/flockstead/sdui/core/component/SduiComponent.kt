package io.github.flockstead.sdui.core.component

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.SduiIssueReporter
import io.github.flockstead.sdui.core.expression.SduiTemplate
import io.github.flockstead.sdui.core.style.PropReader
import io.github.flockstead.sdui.core.style.SduiColor
import io.github.flockstead.sdui.core.style.SduiEdgeInsets
import io.github.flockstead.sdui.core.style.SduiGradient
import io.github.flockstead.sdui.core.style.SduiTheme

/**
 * 組み込みコンポーネントの種類と、その `props`（スタイル以外）を読んだ結果。
 *
 * 決まりは `docs/spec/schema-v1.md` の 13 節。スタイル（`padding` など）は `SduiStyle` / `SduiTextStyle` が読む。
 * 読めない値は `invalidProp` を報告して既定値にする。`null` は「指定なし」で、報告しない。
 * 種類は今後増える（`list`・入力系など）。種類の追加はソース互換でない変更として、リリースノートに書く。
 */
public sealed interface SduiComponent {
    /** 文字。[text] は表示する文字列（数値・bool は `${}` の埋め込みと同じ形で文字にする）。 */
    public data class Text @JvmOverloads constructor(
        val text: String,
        /**
         * 部分ごとに装飾した文字（`props.spans`）。`null` 以外なら [text] の代わりにこれを順につないで描く。
         * 見た目の指定の無いところは、ノードの文字の見た目を使う。
         */
        val spans: kotlin.collections.List<SduiTextSpan>? = null,
    ) : SduiComponent {
        /**
         * リンクの部分の色。最初のリンクの部分（`link` を持つ部分）の `color`。`null` ならノードの文字の色。
         * リンクの部分はどれもこの色で描く（iOS の SwiftUI はリンクを 1 色でしか塗れないため、両方でそろえる）。
         */
        val linkColor: SduiColor? get() = spans?.firstOrNull { it.link != null }?.color
    }

    /**
     * Markdown の文字（仕様 13.7 節）と、HTML の文字（`html`。13.7.1 節）。[blocks] を縦に [spacing] あけて並べる。リンクを押すとノードの `onLink` を、
     * 一時スコープ `link` に URL の文字列を入れて実行する。
     */
    public data class Markdown(
        /** 読んだかたまりの並び。 */
        val blocks: kotlin.collections.List<SduiMarkdownBlock>,
        /** かたまりとかたまりの間（pt / dp）。 */
        val spacing: Double = DEFAULT_SPACING,
        /** コード（文の中とかたまり）の後ろの塗り。 */
        val codeBackground: SduiColor = DEFAULT_CODE_BACKGROUND,
        /** リンクの部分の色（ノードで 1 色。仕様 13.7 節）。 */
        val linkColor: SduiColor = DEFAULT_LINK_COLOR,
    ) : SduiComponent {
        public companion object {
            /** かたまりとかたまりの間の既定（pt / dp）。 */
            public const val DEFAULT_SPACING: Double = 12.0

            /** リンクの色の既定（iOS の明るい表示の青）。 */
            public val DEFAULT_LINK_COLOR: SduiColor = SduiColor(0x00, 0x7A, 0xFF, 0xFF)

            /** コードの後ろの塗りの既定（薄い灰色）。 */
            public val DEFAULT_CODE_BACKGROUND: SduiColor = SduiColor(0x76, 0x76, 0x80, 0x1F)
        }
    }

    /** 画像。 */
    public data class Image(
        /** 画像の URL。`null` なら画像を出さない（読み込みはアプリの画像ローダーが行う）。 */
        val url: String?,
        /** 枠への収め方。 */
        val contentMode: SduiContentMode,
        /** 読み上げ用の説明。`null` なら飾りの画像として扱う（JSON の空文字も `null`）。 */
        val alt: String?,
        /** その場でピンチ・ダブルタップで拡大できるか（仕様 13 節。拡大の動きは [SduiImageZoom]）。 */
        val zoomable: Boolean = false,
    ) : SduiComponent

    /** 地図とピン（13 節「地図」）。縮尺とピンの置き方は [SduiMapCamera]（Swift と同じ名前）。 */
    public data class Map(
        val center: SduiMapCoordinate = SduiMapCoordinate(0.0, 0.0),
        /** 縮尺（Web メルカトルの段。0〜20）。 */
        val zoom: Double = DEFAULT_ZOOM,
        /** ピン（JSON の順。後のものが手前）。 */
        val pins: kotlin.collections.List<SduiMapPin> = emptyList(),
        /** 指で動かす・拡大できるか。 */
        val interactive: Boolean = true,
        /** 地図全体の読み上げの名前。 */
        val alt: String = DEFAULT_ALT,
    ) : SduiComponent {
        public companion object {
            public const val MAX_PINS: Int = 500
            public const val DEFAULT_ZOOM: Double = 14.0
            public const val DEFAULT_ALT: String = "Map"

            /** ピン [pin] を押したときの `onPinTap` で読める値（`item`・`index`）。 */
            public fun locals(pin: SduiMapPin): kotlin.collections.Map<String, JsonValue> = mapLocals(pin)
        }
    }

    /**
     * 動画（仕様 13 節）。再生はアプリに入れたプレーヤーが行い、どれを再生するかは画面ごとの [SduiVideoPlayback] が決める。
     * 枠は `image` と同じく JSON だけで決める（[SduiImageFrame]）。再生できない間は [poster] を出す。
     */
    public data class Video(
        /** 動画の URL。`null` なら再生しない（[poster] だけを出す）。 */
        val url: String?,
        /** 再生できるまで出す画像の URL。`null` なら黒で塗る。 */
        val poster: String? = null,
        /** 画面に半分以上見えたら、自動で再生するか（同時に再生するのは画面の中の 1 本だけ）。 */
        val autoplay: Boolean = false,
        /** 終わったら初めから繰り返すか。 */
        val loop: Boolean = false,
        /** 音を消すか。省略時は [autoplay] と同じ（自動の再生で、ほかのアプリの音を止めないため）。 */
        val muted: Boolean = autoplay,
        /** OS の標準の再生の操作（再生・一時停止・シーク）を出すか。 */
        val controls: Boolean = true,
        /** 枠への収め方（`image` と同じ）。 */
        val contentMode: SduiContentMode = SduiContentMode.FIT,
        /** 読み上げ用の説明。`null` なら説明なし（JSON の空文字も `null`）。 */
        val alt: String? = null,
    ) : SduiComponent

    /**
     * アイコン。組み込みの名前（`schema/icons.json`）は、iOS は SF Symbols、Android は Material Symbols の絵で描く。
     * アプリは同じ名前で上書き・追加できる。知らない名前は大きさぶんの空きにして、レンダラが報告する。
     */
    public data class Icon(
        /** アイコンの名前（塗りつぶし版は末尾に `.fill`）。`null` なら何も描かず大きさぶん空ける。 */
        val name: String?,
        /** 一辺の大きさ（pt / dp）。 */
        val size: Double = DEFAULT_SIZE,
        /** 色。`null` なら文字の既定の色。[colorGradient] があればその最初の色。 */
        val color: SduiColor? = null,
        /** 読み上げ用の説明。`null` なら飾りとして扱う（JSON の空文字も `null`）。 */
        val alt: String? = null,
        /** アイコンを塗るグラデーション（`color` にオブジェクトを書いたとき。アイコンの枠全体に掛ける）。 */
        val colorGradient: SduiGradient? = null,
    ) : SduiComponent {
        public companion object {
            /** 既定の大きさ（pt / dp）。 */
            public const val DEFAULT_SIZE: Double = 24.0
        }
    }

    /** ボタン。押したときは `onTap` を実行する。 */
    public data class Button(
        /** ボタンの文字。 */
        val title: String,
        /** `true` なら押せない。 */
        val disabled: Boolean,
    ) : SduiComponent

    /** 子を縦に並べる。ノードに `template` があれば、子の代わりに [entries] の数だけ `template` を並べる（仕様 13 節「並びの繰り返し」）。 */
    public data class Column @JvmOverloads constructor(
        /** 子と子の間隔（pt / dp）。 */
        val spacing: Double,
        /** 子の横方向の揃え。既定は `START`。 */
        val alignment: SduiAlignment,
        /** 繰り返す項目（`items`・`key`。[Row.MAX_ITEMS] 個まで）。既定は空。 */
        val entries: kotlin.collections.List<SduiListEntry> = emptyList(),
    ) : SduiComponent

    /** 子を横に並べる。ノードに `template` があれば、子の代わりに [entries] の数だけ `template` を並べる（仕様 13 節「並びの繰り返し」）。 */
    public data class Row @JvmOverloads constructor(
        /** 子と子の間隔（pt / dp）。 */
        val spacing: Double,
        /** 子の縦方向の揃え（`START` は上、`END` は下）。[wrap] なら行の中での揃え。既定は `CENTER`。 */
        val alignment: SduiAlignment,
        /** 入らない子を次の行に送るか（折り返しの並び。置き方は [SduiFlowLayout]）。既定は `false`。 */
        val wrap: Boolean = false,
        /** [wrap] のときの行と行の間（pt / dp）。既定は 0。 */
        val lineSpacing: Double = 0.0,
        /** 繰り返す項目（`items`・`key`。[MAX_ITEMS] 個まで）。既定は空。 */
        val entries: kotlin.collections.List<SduiListEntry> = emptyList(),
        /** [wrap] のときの 1 列の最小の幅（pt / dp。1 以上）。あれば、子を同じ幅の列に並べる（[SduiFlowLayout.columns]）。 */
        val minColumnWidth: Double? = null,
        /** [wrap] のときの、行の幅の中での行の寄せ方（`START` は書き始めの側。[minColumnWidth] があれば効かない）。既定は `START`。 */
        val lineAlignment: SduiAlignment = SduiAlignment.START,
    ) : SduiComponent {
        public companion object {
            /** `row`・`column` が繰り返す項目の数の上限（スクロールせずに全部を描くので、`list` より小さい）。超えた分は描かない。 */
            public const val MAX_ITEMS: Int = 100
        }
    }

    /** 子を重ねる（後の子が手前）。[alignment] の既定は `TOP_START`。 */
    public data class Stack(val alignment: SduiStackAlignment) : SduiComponent

    /** 子のうち、[axis] の向きに中身の大きさのまま入る最初の 1 つだけを描く（どれも入らなければ最後の子。仕様 13 節）。 */
    public data class FirstFit(val axis: SduiAxis) : SduiComponent {
        public companion object {
            /** 重ねられる `firstFit` の段数（自分を含む）。これより深いものは測らず、最後の子を描いて報告する。 */
            public const val MAX_DEPTH: Int = 4

            /** [MAX_DEPTH] を超えたときの報告の文。 */
            public const val TOO_DEEP: String = "firstFit is nested more than $MAX_DEPTH levels; the last child is drawn without measuring"
        }
    }

    /** `column` / `row` の中で残りの場所を埋める空き。[minLength] は最小の長さ（pt / dp）で、既定は 0。 */
    public data class Spacer(val minLength: Double = 0.0) : SduiComponent

    /** 中身をスクロールさせる。 */
    public data class Scroll(
        /** スクロールの向き。 */
        val axis: SduiAxis,
        /** スクロールバーを出すか。Compose には標準のスクロールバーが無いので無視する（仕様 8 節）。 */
        val showsIndicators: Boolean,
        /** 子の交わる向きの揃え（横なら縦の揃えで `START` は上、縦なら横の揃え）。既定は `START`。 */
        val alignment: SduiAlignment = SduiAlignment.START,
        /** スクロールの様子を書く先（仕様 13 節）。`null` なら書かない。自分でスクロールする縦の `scroll` だけが書く。 */
        val scrollState: SduiScrollStateBinding? = null,
        /**
         * 上に重ねた固定のヘッダーの高さ（pt / dp。仕様 13 節）。貼り付く子（`sticky`）・`scrollTo` で止める位置・
         * `scrollState` の `section` の線を、上端からこれだけ下げる。自分でスクロールする縦の `scroll` だけで効く。既定は 0。
         */
        val stickyInset: Double = 0.0,
    ) : SduiComponent

    /** 区切り線。 */
    public data class Divider(
        /** 線の太さ（pt / dp）。 */
        val thickness: Double,
        /** 線の色。`null` ならプラットフォームの既定。 */
        val color: SduiColor?,
    ) : SduiComponent

    /** 進み具合のバー・円（13 節）。読み上げでは、進み具合を「何パーセント」と読む（名前は `accessibilityLabel`。12.1 節）。 */
    public data class Progress(
        /** 進み具合（0〜1）。`null` なら終わりの見えない形（流れるバー・回る円）。 */
        val value: Double? = null,
        /** 形（`props.shape`。`style` は名前付きのスタイル（15.1 節）に使うので別の名前にする）。 */
        val shape: SduiProgressShape = SduiProgressShape.BAR,
        /** 進んだ所の色。`null` ならプラットフォームの既定（iOS はアクセントの色、Android は Material の primary）。 */
        val color: SduiColor? = null,
        /** 残りの所（下地）の色。`null` ならプラットフォームの既定。 */
        val trackColor: SduiColor? = null,
    ) : SduiComponent

    /** その場に出す月のカレンダー（13.1 節）。升目・選べる日・印・押したときに書く値は [SduiCalendar.kt] の関数で決める（Swift と同じ名前）。 */
    public data class Calendar(
        val bind: JsonPath?,
        /** `true` なら始まりと終わりの 2 日を選ぶ（`bind` の値は `{"start": …, "end": …}`）。 */
        val isRange: Boolean = false,
        val min: SduiDate? = null,
        val max: SduiDate? = null,
        val disabledDates: Set<SduiDate> = emptySet(),
        val labels: kotlin.collections.Map<SduiDate, String> = emptyMap(),
        val weekStart: SduiWeekStart = SduiWeekStart.SUNDAY,
        val language: SduiDateFormat.Language = SduiDateFormat.Language.EN,
        /** 今日の印を付ける日。`null` なら端末の今日。 */
        val today: SduiDate? = null,
        val disabled: Boolean = false,
        val tint: SduiColor? = null,
    ) : SduiComponent {
        public fun selection(value: JsonValue, location: String, report: SduiIssueReporter?): SduiCalendarSelection? =
            calendarSelection(this, value, location, report)
        public fun isSelectable(day: SduiDate): Boolean = calendarSelectable(this, day)
        public fun select(day: SduiDate, current: JsonValue): JsonValue? = calendarSelect(this, day, current)
        public fun mark(day: SduiDate, selection: SduiCalendarSelection?): SduiCalendarMark = calendarMark(day, selection)
        public val firstMonth: SduiCalendarMonth get() = min?.let(SduiCalendarMonth::of) ?: SduiCalendarMonth.FIRST
        public val lastMonth: SduiCalendarMonth get() = max?.let(SduiCalendarMonth::of) ?: SduiCalendarMonth.LAST
        public fun openingMonth(selection: SduiCalendarSelection?, deviceToday: SduiDate?): SduiCalendarMonth =
            calendarOpeningMonth(this, selection, deviceToday)
        public fun month(month: SduiCalendarMonth, movedBy: Int): SduiCalendarMonth? =
            month.adding(movedBy)?.takeIf { it >= firstMonth && it <= lastMonth }
        public fun weeks(month: SduiCalendarMonth): kotlin.collections.List<kotlin.collections.List<SduiDate?>> = calendarWeeks(this, month)
        public val weekdayNames: kotlin.collections.List<String> get() = calendarWeekdayNames(this)
        public fun title(month: SduiCalendarMonth): String = calendarTitle(this, month)
        public fun accessibilityLabel(day: SduiDate): String = calendarSpoken(this, day)
        public val previousMonthLabel: String get() = SduiDateWords.of(language).previousMonth
        public val nextMonthLabel: String get() = SduiDateWords.of(language).nextMonth

        public companion object {
            /** `disabledDates`・`labels` に書ける日の数の上限。 */
            public const val MAX_DATES: Int = 1000
        }
    }

    /** 中身（子を横に並べたもの）を帯の中で横に流し続ける（13 節）。位置は [offset] で決め、両プラットフォームで同じにする。 */
    public class Marquee(
        speed: Double = DEFAULT_SPEED,
        /** 中身が進む向き。既定は `START`（書き始めの端へ向かう）。 */
        public val direction: SduiMarqueeDirection = SduiMarqueeDirection.START,
        /** 子と子の間隔（pt / dp。`row` と同じ）。 */
        public val spacing: Double = 0.0,
        /** 子の縦方向の揃え（`row` と同じ）。既定は `CENTER`。 */
        public val alignment: SduiAlignment = SduiAlignment.CENTER,
    ) : SduiComponent {
        /** 流れる速さ（pt / dp 毎秒）。0 以下・数でなければ [DEFAULT_SPEED]、[MAX_SPEED] を超えれば [MAX_SPEED]。 */
        public val speed: Double = if (speed.isFinite() && speed > 0) minOf(speed, MAX_SPEED) else DEFAULT_SPEED

        /** 時刻 [seconds] の中身の先頭の位置（書き終わりの向きが正。Swift の `offset(atSeconds:contentWidth:frameWidth:paused:)` と同じ）。 */
        public fun offset(seconds: Double, contentWidth: Double, frameWidth: Double, paused: Boolean): Double =
            marqueeOffset(this, seconds, contentWidth, frameWidth, paused)

        override fun equals(other: Any?): Boolean =
            other is Marquee && other.speed == speed && other.direction == direction && other.spacing == spacing && other.alignment == alignment

        override fun hashCode(): Int = listOf(speed, direction, spacing, alignment).hashCode()
        override fun toString(): String = "Marquee(speed=$speed, direction=$direction, spacing=$spacing, alignment=$alignment)"

        public companion object {
            /** `speed` の既定と上限（pt / dp 毎秒）。 */
            public const val DEFAULT_SPEED: Double = 30.0
            public const val MAX_SPEED: Double = 1000.0
        }
    }

    /** QR コード（13 節）。[value] が空なら何も描かない。升目は [code]（[SduiQRCode]。空・長すぎるときは `null`）。 */
    public data class QRCode(
        val value: String,
        val errorCorrection: SduiQRCode.ErrorCorrection = SduiQRCode.ErrorCorrection.MEDIUM,
        /** 黒の升目の色。`null` なら黒（`#000000`）。白の升目は塗らない（背景が見える）。 */
        val color: SduiColor? = null,
    ) : SduiComponent {
        /** 升目。同じ値と段階なら作り直さない（直近のものを覚える）。 */
        public val code: SduiQRCode? get() = qrCodeOf(value, errorCorrection)

        public companion object {
            /** 大きさを書かないときの一辺（pt / dp）。 */
            public const val DEFAULT_SIZE: Double = 160.0
        }
    }

    /** 1 次元のバーコード（13 節）。[value] が空なら何も描かない。線は [code]（[SduiBarcode]。空・符号にできないときは `null`）。 */
    public data class Barcode(
        val value: String,
        val format: SduiBarcode.Format = SduiBarcode.Format.CODE128,
        /** 線の色。`null` なら黒（`#000000`）。隙間は塗らない（背景が見える）。 */
        val color: SduiColor? = null,
    ) : SduiComponent {
        /** 線。符号にするのは軽い（80 文字まで）ので覚えない。 */
        public val code: SduiBarcode? get() = if (value.isEmpty()) null else SduiBarcode.encode(value, format)

        public companion object {
            /** 大きさを書かないときの幅と高さ（pt / dp）。 */
            public const val DEFAULT_WIDTH: Double = 240.0
            public const val DEFAULT_HEIGHT: Double = 80.0
        }
    }

    /** 行と列のある表（13 節）。[rows] はどの行も [columns] と同じ数のセル。列の幅は [SduiTableLayout.columnWidths] で決める。 */
    public data class Table(
        val columns: kotlin.collections.List<SduiTableColumn>,
        val rows: kotlin.collections.List<kotlin.collections.List<SduiTableCell>> = emptyList(),
        val header: Boolean = true,
        val striped: Boolean = false,
        val gridLines: SduiTableGridLines = SduiTableGridLines.ROWS,
        val headerBackground: SduiColor = TABLE_HEADER_BACKGROUND,
        val stripeColor: SduiColor = TABLE_STRIPE_COLOR,
        /** 区切りの線の色。`null` ならプラットフォームの既定（`divider` と同じ）。 */
        val dividerColor: SduiColor? = null,
        val cellPadding: SduiEdgeInsets = TABLE_CELL_PADDING,
        /** 見出しの行の文字の色。`null` なら列の `color`、それも無ければノードの文字の色。 */
        val headerColor: SduiColor? = null,
        /** 1 列目を見出しの列にするか（データの行の 1 列目を semibold にし、行の見出しとして読み上げる）。 */
        val rowHeader: Boolean = false,
        /** 横に収まらないとき、表が自分で横にスクロールし、書き始め側のこの数の列を止めておく（0 なら止めない。列の数より少ない）。 */
        val frozenColumns: Int = 0,
        /** 止めた列の下に敷く地。`null` ならプラットフォームの画面の地の色。 */
        val frozenBackground: SduiColor? = null,
        /**
         * [rows] の行ごとの、JSON に書いた行と `rows` の中の番号（`onRowTap` の `item`・`index`。読めない行を飛ばすので番号は
         * [rows] の位置と違うことがある）。足りない行は押しても何もしない。
         */
        val rowSources: kotlin.collections.List<SduiTableRowSource> = emptyList(),
        /** 並べ替えの状態 `{column, descending}` を読み書きする `state` の下のパス（[SduiTableSort]）。`null` なら並べ替えない。 */
        val bind: JsonPath? = null,
    ) : SduiComponent {
        /**
         * データの行 [row]（[rows] の位置。見出しを数えない）を押したときの `onRowTap` で読める値（`item`・`index`）。
         * 出どころの無い行なら `null`（押しても何もしない。外の `item` を漏らさない）。
         */
        public fun locals(row: Int): kotlin.collections.Map<String, JsonValue>? = rowSources.getOrNull(row)?.let(::tableLocals)

        /** 列・行の数の上限と、色・余白の既定（見出しは薄い灰色、縞はそれより薄い灰色、余白は横 12・縦 8）。 */
        public companion object {
            public const val MAX_COLUMNS: Int = 12
            public const val MAX_ROWS: Int = 500
            public val DEFAULT_HEADER_BACKGROUND: SduiColor get() = TABLE_HEADER_BACKGROUND
            public val DEFAULT_STRIPE_COLOR: SduiColor get() = TABLE_STRIPE_COLOR
            public val DEFAULT_CELL_PADDING: SduiEdgeInsets get() = TABLE_CELL_PADDING
        }
    }

    /** 数の並びのグラフ（13 節）。並べ方は [SduiChartLayout]。上限・既定の色と、値から導くもの（`axis`・`legend` など）は SduiChart.kt の拡張。 */
    public data class Chart(
        val variant: SduiChartVariant = SduiChartVariant.BAR, val labels: kotlin.collections.List<String>,
        val series: kotlin.collections.List<SduiChartSeries>, val stacked: Boolean = false, val min: Double? = null, val max: Double? = null,
        val showLegend: Boolean = variant.isCircular || series.size > 1, val showGrid: Boolean = true,
        val valuePrefix: String = "", val valueSuffix: String = "", val alt: String? = null,
        /** 棒・面をグラデーションで塗るか（棒は値の端から下端へ、面は描く所の上端から下端へ薄くする）。 */
        val gradient: Boolean = false,
        /** 線・面の線のつなぎ方。 */
        val curve: SduiChartCurve = SduiChartCurve.LINEAR,
        /** 押す・横になぞると、その項目の値を吹き出しで出すか。 */
        val tooltip: Boolean = false,
        /** 出たときに、棒を伸ばし・線を書き始め側から引き・円を回して描くか。 */
        val animate: Boolean = false,
    ) : SduiComponent { public companion object }

    /** 紙吹雪を一度だけ舞わせる（13 節）。各片は [pieces] で決め、両プラットフォームで同じにする（乱数は [seed] から作る mulberry32）。 */
    public class Confetti(
        count: Int = DEFAULT_COUNT,
        colors: kotlin.collections.List<SduiColor> = DEFAULT_COLORS,
        /** どこから出すか。 */
        public val origin: SduiConfettiOrigin = SduiConfettiOrigin.BOTTOM,
        duration: Double = DEFAULT_DURATION,
        delay: Double = 0.0,
        /** 乱数の種（0 以上 4294967295 以下。外の値は下の 32 ビット）。同じ種なら同じ舞い方になる。 */
        seed: Long = 0L,
        /** 変わると舞わせ直す値（式の結果。既定 `null`）。 */
        public val trigger: JsonValue = JsonValue.Null,
    ) : SduiComponent {
        /** 片の数（1 以上 [MAX_COUNT] 以下。外なら [DEFAULT_COUNT]）。 */
        public val count: Int = if (count in 1..MAX_COUNT) count else DEFAULT_COUNT

        /** 片の色（1 以上 [MAX_COLORS] 以下。空なら [DEFAULT_COLORS]）。 */
        public val colors: kotlin.collections.List<SduiColor> = if (colors.isEmpty()) DEFAULT_COLORS else colors.take(MAX_COLORS)

        /** 舞い始めてから消え終わるまで（ミリ秒。[MIN_DURATION] 以上 [MAX_DURATION] 以下。外なら [DEFAULT_DURATION]）。 */
        public val duration: Double = if (duration.isFinite() && duration in MIN_DURATION..MAX_DURATION) duration else DEFAULT_DURATION

        /** 出てから舞い始めるまで（ミリ秒。0 以上 [MAX_DELAY] 以下に収める）。 */
        public val delay: Double = if (delay.isFinite()) delay.coerceIn(0.0, MAX_DELAY) else 0.0

        /** 乱数の種（0 以上 4294967295 以下）。 */
        public val seed: Long = seed and 0xFFFFFFFFL

        /** 舞い始めてから [milliseconds] ミリ秒の、見えている片（Swift の `pieces(atMilliseconds:width:height:)` と同じ）。 */
        public fun pieces(milliseconds: Double, width: Double, height: Double): kotlin.collections.List<SduiConfettiPiece> =
            confettiPieces(this, milliseconds, width, height)

        override fun equals(other: Any?): Boolean =
            other is Confetti && other.count == count && other.colors == colors && other.origin == origin && other.duration == duration &&
                other.delay == delay && other.seed == seed && other.trigger == trigger
        override fun hashCode(): Int = listOf(count, colors, origin, duration, delay, seed, trigger).hashCode()

        /** 範囲（片の数・色の数・ミリ秒）と既定値。[STILL_MILLISECONDS] は動きを止めた UI のテストで描く時刻。既定の色は黄・赤・青・緑・紫・白。 */
        public companion object {
            public const val DEFAULT_COUNT: Int = 100
            public const val MAX_COUNT: Int = 300
            public const val MAX_COLORS: Int = 16
            public const val DEFAULT_DURATION: Double = 4000.0
            public const val MIN_DURATION: Double = 1000.0
            public const val MAX_DURATION: Double = 10000.0
            public const val MAX_DELAY: Double = 10000.0
            public const val STILL_MILLISECONDS: Double = 1000.0
            public val DEFAULT_COLORS: kotlin.collections.List<SduiColor> = confettiDefaultColors()
        }
    }

    /**
     * 読み込み中に出す、形だけの仮の表示（スケルトン。13 節）。明滅の明るさと行の幅はここで決め、両プラットフォームで同じにする。
     * [lines] は 1〜[MAX_LINES] に収める。
     */
    public class Skeleton(
        /** 形。 */
        public val shape: SduiSkeletonShape = SduiSkeletonShape.TEXT,
        lines: Int = 1,
        /** 塗りの色。`null` なら既定（[DEFAULT_COLOR]）。 */
        public val color: SduiColor? = null,
    ) : SduiComponent {
        /** 文字の行の数（`text` のときだけ使う。1〜[MAX_LINES]）。 */
        public val lines: Int = lines.coerceIn(1, MAX_LINES)

        /** `text` の高さ（行の高さと行の間の和）。 */
        public val textHeight: Double get() = lines * LINE_HEIGHT + (lines - 1) * LINE_SPACING

        /** [index] 行目（0 から）の幅の、枠の幅に対する割合。2 行以上の最後の行だけ短くする（段落の終わりに見せる）。 */
        public fun lineWidthFraction(index: Int): Double = if (lines > 1 && index == lines - 1) 0.6 else 1.0

        override fun equals(other: Any?): Boolean = other is Skeleton && other.shape == shape && other.lines == lines && other.color == color

        override fun hashCode(): Int = listOf(shape, lines, color).hashCode()
        override fun toString(): String = "Skeleton(shape=$shape, lines=$lines, color=$color)"

        public companion object {
            /** `lines` の上限。 */
            public const val MAX_LINES: Int = 20

            /** 文字の行の高さ・行の間・角の丸み（pt / dp）。 */
            public const val LINE_HEIGHT: Double = 12.0
            public const val LINE_SPACING: Double = 8.0
            public const val LINE_CORNER_RADIUS: Double = 4.0

            /** `rect` の角の丸みと、高さを書かなかったときの高さ（pt / dp）。 */
            public const val RECT_CORNER_RADIUS: Double = 8.0
            public const val RECT_HEIGHT: Double = 16.0

            /** `circle` の大きさを書かなかったときの直径（pt / dp）。 */
            public const val CIRCLE_SIZE: Double = 40.0

            /** 明滅の 1 周の秒数と、いちばん暗いときの不透明度。 */
            public const val PULSE_PERIOD: Double = 1.6
            public const val PULSE_MIN_OPACITY: Double = 0.4

            /** 既定の塗りの色（薄い灰色。明るい表示・暗い表示のどちらでも見える半透明。`progress` の溝と同じ灰）。 */
            public val DEFAULT_COLOR: SduiColor get() = SKELETON_DEFAULT_COLOR

            /**
             * 時刻 [seconds]（秒）の明滅の不透明度（[PULSE_MIN_OPACITY]〜1）。0 秒で 1、半周で最も暗く、1 周で 1 に戻る。
             * [reduceMotion]（端末の「アニメーションを削除」など）なら明滅せず、いつも 1。
             */
            public fun pulseOpacity(seconds: Double, reduceMotion: Boolean): Double = skeletonPulse(seconds, reduceMotion)
        }
    }

    /** 項目を縦（横）に並べる。見えている項目だけを描く（遅延描画）。項目が無いときはスロット `empty` を描く。 */
    public data class List @JvmOverloads constructor(
        /** 描く項目。 */
        val entries: kotlin.collections.List<SduiListEntry> = emptyList(),
        /** 並べる向き。 */
        val axis: SduiAxis = SduiAxis.VERTICAL,
        /** 項目と項目の間隔（pt / dp）。 */
        val spacing: Double = 0.0,
        /** 見出しで区切ったかたまり（`section` を書いた縦の `list` だけ。仕様 14.1 節）。空なら区切らずに並べる。 */
        val sections: kotlin.collections.List<SduiListSection> = emptyList(),
        /** スクロールの様子を書く先（仕様 13 節）。`null` なら書かない。縦の `list` だけが書く。 */
        val scrollState: SduiScrollStateBinding? = null,
        /** 並べ始める端（仕様 14.1 節）。`BOTTOM` は縦の `list` だけ（横では `TOP`）。 */
        val anchor: SduiListAnchor = SduiListAnchor.TOP,
        /** 行を指で並べ替える（仕様 14.1 節）。`null` なら並べ替えられない。見出しで区切らない縦の `list` だけ。 */
        val reorder: SduiListReorder? = null,
    ) : SduiComponent {
        internal companion object {
            /** 項目の数の上限。超えた分は描かずに報告する。 */
            const val MAX_ITEMS: Int = 10_000
        }
    }

    /** 項目を格子に並べる（縦にスクロール）。見えている項目だけを描く。 */
    public data class Grid @JvmOverloads constructor(
        /** 描く項目。 */
        val entries: kotlin.collections.List<SduiListEntry> = emptyList(),
        /** 列の数（1〜12）。[minColumnWidth] があれば、幅が決まらない所だけで使う。 */
        val columns: Int = 2,
        /** 項目と項目の間隔（縦横とも。pt / dp）。 */
        val spacing: Double = 0.0,
        /** スクロールの様子を書く先（仕様 13 節）。`null` なら書かない。 */
        val scrollState: SduiScrollStateBinding? = null,
        /** 1 列の最小の幅（pt / dp。1 以上）。あれば、列の数を幅から決める（[SduiFlowLayout.columns]）。 */
        val minColumnWidth: Double? = null,
    ) : SduiComponent {
        internal companion object {
            const val MAX_COLUMNS: Int = 12
        }
    }

    /**
     * 横にめくる、1 項目 = 1 ページの並び（14.3 節）。項目が無いときはスロット `empty` を描く。
     * 今のページは [bind] の Store の値で、めくって止まったら番号（0 から）を書いてから `onChange` を実行する。
     */
    public data class Pager(
        /** 描く項目（1 項目が 1 ページ）。 */
        val entries: kotlin.collections.List<SduiListEntry> = emptyList(),
        /** 今のページを読み書きする Store のパス（`state.` から始まる）。`null` ならレンダラの中だけで持つ。 */
        val bind: JsonPath? = null,
        /** ページの印（点）を出すか。ページが 2 つ以上のときだけ出す。 */
        val showsIndicator: Boolean = true,
        /** 今でないページの点の色。 */
        val indicatorColor: SduiColor = DEFAULT_INDICATOR_COLOR,
        /** 今のページの点の色。 */
        val indicatorActiveColor: SduiColor = DEFAULT_INDICATOR_ACTIVE_COLOR,
    ) : SduiComponent {
        public companion object {
            /** [indicatorColor] の既定（`#C8C8C8`）。 */
            public val DEFAULT_INDICATOR_COLOR: SduiColor = SduiColor(0xC8, 0xC8, 0xC8)

            /** [indicatorActiveColor] の既定（`#5F6368`）。 */
            public val DEFAULT_INDICATOR_ACTIVE_COLOR: SduiColor = SduiColor(0x5F, 0x63, 0x68)

            /**
             * `bind` の値と項目の数 [count] から、出すページ（0 から）を決めます。`null` と項目が無いときは 0。
             * 整数は 0〜[count]-1 に収める（報告しない。項目が減ったときのため）。整数でない値は `invalidProp` を
             * [location]（`<ノード>.props.bind`）に報告して 0。
             */
            public fun page(value: JsonValue, count: Int, location: String, report: SduiIssueReporter?): Int {
                val last = count - 1
                return when {
                    value is JsonValue.Number && value.value == kotlin.math.truncate(value.value) && !value.value.isInfinite() ->
                        if (last < 0) 0 else value.value.coerceIn(0.0, last.toDouble()).toInt()
                    value == JsonValue.Null -> 0
                    else -> {
                        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, location, "a pager page is an integer"))
                        0
                    }
                }
            }

            /**
             * めくって止まったページ [settled] を書くか決める（14.3 節）。書くならその番号、書かないなら `null`（Store も `onChange` も動かさない）。
             * [bound] が偽（`bind` が無い）なら書かない。今の Store の値 [value] から [page] で決めたページと同じなら書かない
             * （範囲外の値は収めたページと比べるので、めくらない限り書き戻さない。ここでは報告しない）。
             */
            public fun settle(settled: Int, value: JsonValue, count: Int, bound: Boolean): Int? =
                if (!bound || settled == page(value, count, "", null)) null else settled
        }
    }

    /**
     * 指で左右に払って 1 枚ずつ選ぶ、重ねたカード（14.4 節）。いちばん上のカードの番号は [SduiSwipeDeck.top] で決め、払い切ったら
     * 次の番号を [bind] に書いてから `onSwipeLeft` / `onSwipeRight` を実行する。残りのカードが無ければスロット `empty` を描く。
     */
    public data class SwipeCards(
        /** 描く項目（1 項目が 1 枚）。 */
        val entries: kotlin.collections.List<SduiListEntry> = emptyList(),
        /** いちばん上のカードの番号を読み書きする Store のパス（`state.` から始まる）。`null` ならレンダラの中だけで持つ。 */
        val bind: JsonPath? = null,
        /** 重ねて描く枚数（いちばん上を含む。1〜[SduiSwipeDeck.MAX_VISIBLE_COUNT]）。 */
        val visibleCount: Int = SduiSwipeDeck.DEFAULT_VISIBLE_COUNT,
        /** 払い切ったとみなす横の動き（カードの幅に対する割合。0 より大きく 1 以下）。 */
        val threshold: Double = SduiSwipeDeck.DEFAULT_THRESHOLD,
        /** 読み上げで、左へ払う操作の名前。 */
        val leftLabel: String = SduiSwipeDeck.DEFAULT_LEFT_LABEL,
        /** 読み上げで、右へ払う操作の名前。 */
        val rightLabel: String = SduiSwipeDeck.DEFAULT_RIGHT_LABEL,
    ) : SduiComponent

    /**
     * `async`（データソースの状態で `content`・`loading`・`error` を出し分ける）。`props` は持たない。
     * 出し分けは [SduiAsyncPhase.of]、`source`・スロットはノードから読む。
     */
    public data object Async : SduiComponent

    /**
     * 文字の入力（13.1 節。1 行か、[maxRows] が 2 以上なら複数行）。入力は [bind] の Store のパスに書く。レンダラは [bind] の値を購読して表示し、
     * 入力のたびに [edit] で受け付けるかを決めて `SduiStore.set` で書き、その後で `onChange` を実行する。
     * 作るときは `SduiComponent.TextField(...)`（[Companion.invoke]）で、行の数をならしてから持つ（Swift の `init` と同じ）。
     */
    @ConsistentCopyVisibility
    public data class TextField private constructor(
        /** 入力を書く Store のパス（`state.` から始まる）。読めなければ `null` で、入力できない。 */
        val bind: JsonPath?,
        /** 空のときに出す文字。 */
        val placeholder: String,
        /** キーボードの種類。 */
        val keyboard: SduiKeyboard,
        /** 自動入力の種類（iOS の `textContentType`、Android の autofill）。`null` なら指定なし。 */
        val contentType: SduiContentType?,
        /** 入力を伏せる（パスワード）。 */
        val secure: Boolean,
        /** 入力できる長さ（コードポイントの数）。`null` なら制限しない。 */
        val maxLength: Int?,
        /** `true` なら入力できない。 */
        val disabled: Boolean,
        /** 少なくとも出す行の数（1〜[MAX_ROWS_CAP]）。 */
        val minRows: Int,
        /** 高さを伸ばす行の数の上限（[minRows]〜[MAX_ROWS_CAP]）。超えた分は欄の中でスクロールする。1 なら 1 行の欄。 */
        val maxRows: Int,
        /** キーボードの確定キーの種類。`null` なら OS の既定（1 行は「完了」、複数行は改行）。 */
        val submitLabel: SduiSubmitLabel?,
        /** 自動修正を効かせるか。`null` なら欄の種類で決める（`autocorrects`）。 */
        val autocorrect: Boolean?,
        /** 自動の大文字化。`null` なら欄の種類で決める（`capitalization`）。 */
        val autocapitalize: SduiAutocapitalize?,
    ) : SduiComponent {
        /** 複数行の欄か（[maxRows] が 2 以上）。 */
        public val isMultiline: Boolean get() = maxRows > 1

        /** 確定キー（Return）で改行するか。複数行で [submitLabel] が無いときだけ改行し、それ以外は改行せずに `onSubmit` を実行する（仕様 13.1 節）。 */
        public val returnInsertsNewline: Boolean get() = isMultiline && submitLabel == null

        /**
         * 今の表示 [current] に対する入力 [input] を受け付けるなら、Store に書く文字列を返します。`null` なら Store を変えず、
         * `onChange` も実行しません（レンダラは表示を [current] に戻す）。
         * - [current] と同じ（コードポイントの並びで比べる）なら書かない。
         * - [maxLength] を超える（コードポイントで数える）なら受け付けない（途中で切ると、結合文字や絵文字の途中で切れうるため）。
         *   ただし [current] より短くなる入力は受け付ける（値がすでに超えていても消せるように）。
         * 入力は正規化しません。
         */
        public fun edit(input: String, current: String): String? {
            if (input == current) return null
            val limit = maxLength ?: return input
            val count = input.codePointCount(0, input.length)
            return if (count > limit && count >= current.codePointCount(0, current.length)) null else input
        }

        /** [accept] の結果。[write] は Store に書いて `onChange` を実行する文字列、[revert] は表示を戻す先（どちらも `null` なら何もしない）。 */
        public data class Acceptance(val write: String?, val revert: String?)

        /**
         * 欄に打たれた [input] を、今の値 [current] に対して確かめます（13.1 節。レンダラはこの結果のとおりに書き・表示を戻す）。
         * - 受け付けた（[edit] が文字列を返した）なら書く。表示は戻さない。
         * - 受け付けないなら書かず、表示を [current] に戻す。ただし変換中（[composing]。IME の未確定の文字がある）は表示を戻さない
         *   （変換を壊さない）。確定したときに、もう一度 [composing] を偽にして呼ぶ。
         * - [current] と同じ入力（表示を合わせただけ）は何もしない。
         */
        public fun accept(input: String, current: String, composing: Boolean): Acceptance {
            if (input == current) return Acceptance(null, null)
            val accepted = edit(input, current) ?: return Acceptance(null, if (composing) null else current)
            return Acceptance(accepted, null)
        }

        public companion object {

            /**
             * `bind` の値が [value] に変わったとき、欄の表示 [shown] をそれに合わせるか（13.1 節）。
             * - 表示と同じなら合わせない。
             * - 変換中（[composing]）でなければ合わせる。
             * - 変換中は、ほかのアクションが書いた（[outside]。その欄の入力・`onChange` の列ではない。`SduiChainActivity`）ときだけ
             *   合わせ、変換を終える（送信のボタンで欄を空にしたときなど）。その欄の `onChange` が書き換えたときは打っている文字が勝つ。
             */
            public fun syncsDisplay(shown: String, value: String, composing: Boolean, outside: Boolean): Boolean {
                if (shown == value) return false
                return !composing || outside
            }

            /** [maxLength] の上限。 */
            public const val MAX_LENGTH_CAP: Int = 10_000

            /** [minRows]・[maxRows] の上限。 */
            public const val MAX_ROWS_CAP: Int = 100

            /**
             * 行の数をならして作る。[minRows] は 1〜[MAX_ROWS_CAP] に、[maxRows] は [minRows]〜[MAX_ROWS_CAP] に収める。[secure] なら 1 行にする
             * （伏せ字の複数行の欄は両 OS に無い。読むときは `resolve` が報告する）。
             */
            public operator fun invoke(
                bind: JsonPath?,
                placeholder: String = "",
                keyboard: SduiKeyboard = SduiKeyboard.TEXT,
                contentType: SduiContentType? = null,
                secure: Boolean = false,
                maxLength: Int? = null,
                disabled: Boolean = false,
                minRows: Int = 1,
                maxRows: Int = minRows,
                submitLabel: SduiSubmitLabel? = null,
                autocorrect: Boolean? = null,
                autocapitalize: SduiAutocapitalize? = null,
            ): TextField {
                val lower = if (secure) 1 else minRows.coerceIn(1, MAX_ROWS_CAP)
                val upper = if (secure) 1 else maxRows.coerceIn(lower, MAX_ROWS_CAP)
                return TextField(bind, placeholder, keyboard, contentType, secure, maxLength, disabled, lower, upper, submitLabel, autocorrect, autocapitalize)
            }

            /**
             * `bind` の値から、表示する文字列を作ります。文字列はそのまま、`null` は空、数値・bool は `${}` の埋め込みと
             * 同じ形。配列・オブジェクトは `invalidProp` を [location]（`<ノード>.props.bind`）に報告して空にします。
             */
            public fun text(value: JsonValue, location: String, report: SduiIssueReporter?): String = when (value) {
                JsonValue.Null -> ""
                is JsonValue.Str -> value.value
                is JsonValue.Array, is JsonValue.Object -> {
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, location, "a text field shows a string, number or bool"))
                    ""
                }
                else -> SduiTemplate.embed(value)
            }
        }
    }

    /** オン・オフの切り替え（13.1 節）。 */
    public data class Toggle(
        /** 状態を書く Store のパス（`state.` から始まる）。読めなければ `null` で、切り替えられない。 */
        val bind: JsonPath?,
        /** 横に出す文字。 */
        val label: String = "",
        /** `true` なら切り替えられない。 */
        val disabled: Boolean = false,
        /** オンのときのスイッチ（チェックボックスならチェックの箱）の色。`null` なら OS の既定。 */
        val tint: SduiColor? = null,
        /** 見た目（スイッチかチェックボックスか）。 */
        val variant: SduiToggleVariant = SduiToggleVariant.SWITCH,
    ) : SduiComponent {
        public companion object {
            /** `bind` の値から、オンかを決めます。`null` はオフ。bool 以外は `invalidProp` を [location] に報告してオフ。 */
            public fun isOn(value: JsonValue, location: String, report: SduiIssueReporter?): Boolean = when (value) {
                is JsonValue.Bool -> value.value
                JsonValue.Null -> false
                else -> {
                    report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, location, "a toggle shows a bool"))
                    false
                }
            }
        }
    }

    /** 画面の中に重ねるパネル（引き出し・シート。13 節）。[bind] が開いているか、[edge] が出てくる辺。判定は `SduiPanel.kt`。 */
    public data class Panel(val bind: JsonPath?, val edge: SduiPanelEdge = SduiPanelEdge.BOTTOM) : SduiComponent { public companion object }

    /**
     * 数値・数値の範囲を選ぶ（13.1 節）。値は [bind] に書く。[isRange] が偽なら数値 1 つ、真なら `[下限, 上限]` の配列。
     * レンダラは `bind` の値から [value]（範囲なら [bounds]）で位置を決め、動かされたら [slide] で書く値を決めて書く。`onChange` は
     * 指を離したときに 1 回だけ、動かし始めたときの値から変わっていれば実行する（[shouldRunOnChange]）。
     * 作るときは `SduiComponent.Slider(...)`（[Companion.invoke]）で、値をならしてから持つ（Swift の `init` と同じ）。
     */
    @ConsistentCopyVisibility
    public data class Slider private constructor(
        /** 値を書く Store のパス（`state.` から始まる）。読めなければ `null` で、動かせない。 */
        val bind: JsonPath?,
        /** 選べる最小の値。 */
        val min: Double,
        /** 選べる最大の値（`min` 以上）。 */
        val max: Double,
        /** 刻み（`min` から数える。正の数）。`null` なら刻まない。 */
        val step: Double?,
        /** `true` なら下限と上限の 2 つのつまみで範囲を選ぶ（`props.range`）。 */
        val isRange: Boolean,
        /** `true` なら動かせない。 */
        val disabled: Boolean,
        /** 選んだ所（つまみと、つまみまでの溝）の色。`null` なら OS の既定。 */
        val tint: SduiColor?,
    ) : SduiComponent {
        /**
         * `bind` の値から、つまみの位置（[isRange] が偽のとき）を決めます。`null` は `min`。数値は刻みに合わせ、`min`〜`max` の外なら
         * 収めて `invalidProp` を [location]（`<ノード>.props.bind`）に報告します（刻みに合っていないだけなら報告しない）。数値でなければ報告して `min`。
         */
        public fun value(value: JsonValue, location: String, report: SduiIssueReporter?): Double = sliderValue(this, value, location, report)

        /**
         * `bind` の値から、2 つのつまみの位置（[isRange] が真のとき）を決めます。`null` は `min..max`。2 つの数値の配列は、それぞれ
         * 刻みに合わせて `min`〜`max` に収め（外なら報告）、下限が上限より大きければ入れ替えて報告します。それ以外は報告して `min..max`。
         */
        public fun bounds(value: JsonValue, location: String, report: SduiIssueReporter?): ClosedFloatingPointRange<Double> =
            sliderBounds(this, value, location, report)

        /**
         * 動かされた位置 [raw] を、`min`〜`max` に収めて刻みに合わせます。刻みは `min`・`min + step`・`min + 2 × step`… と `max`
         * （`max - min` が刻みで割り切れなくても `max` は選べる）の中で最も近いもの（真ん中ならば大きい方）。
         * 刻みは 10 進の小数として数える（`0.1` 刻みの 3 つ目は `0.30000000000000004` ではなく `0.3`）。
         */
        public fun snap(raw: Double): Double = sliderSnap(this, raw)

        /** つまみ（[isRange] が偽のとき）が [raw] の位置まで動かされたときに、`bind` に書く値を返します。`null` なら書かない（今の値 [current] から決めた位置と同じ）。 */
        public fun slide(raw: Double, current: JsonValue): JsonValue? {
            val next = snap(raw)
            return if (next == value(current, "", null)) null else JsonValue.Number(next)
        }

        /**
         * 範囲のつまみ [thumb] が [raw] の位置まで動かされたときに、`bind` に書く `[下限, 上限]` を返します。下限のつまみは上限を、
         * 上限のつまみは下限を越えない（越えたら、もう片方と同じ位置で止める）。`null` なら書かない（今の値から決めた位置と同じ）。
         */
        public fun slide(thumb: SduiSliderThumb, raw: Double, current: JsonValue): JsonValue? = sliderSlideRange(this, thumb, raw, current)

        /**
         * 読み上げの「増やす」「減らす」（Android はキーボードの矢印も）で 1 段動かしたときに書く値を返します。1 段は隣の刻み
         * （刻みが無ければ `max - min` の 10 分の 1）。[thumb] は範囲のときのつまみ（範囲でなければ無視し、範囲で `null` なら下限）。
         * `null` なら書かない（端で止まっている・範囲のつまみがもう片方に当たっている）。
         */
        public fun nudge(thumb: SduiSliderThumb?, up: Boolean, current: JsonValue): JsonValue? = sliderNudge(this, thumb, up, current)

        public companion object {
            /** `min`・`max` に書ける大きさ（絶対値）。幅が倍精度で数えられるように、これより大きい数は報告して収める。 */
            public const val MAX_MAGNITUDE: Double = 1e15

            /**
             * 値をならして作る。`min`・`max` は `±MAX_MAGNITUDE` に収め（数でなければ 0・1）、`max` が `min` より小さければ `max` を `min` にする
             * （読むときは `resolve` が報告する）。`step` が正の有限の数でなければ刻まない。
             */
            public operator fun invoke(
                bind: JsonPath?,
                min: Double = 0.0,
                max: Double = 1.0,
                step: Double? = null,
                isRange: Boolean = false,
                disabled: Boolean = false,
                tint: SduiColor? = null,
            ): Slider {
                val lower = if (min.isFinite()) min.coerceIn(-MAX_MAGNITUDE, MAX_MAGNITUDE) else 0.0
                val upper = if (max.isFinite()) max.coerceIn(-MAX_MAGNITUDE, MAX_MAGNITUDE) else 1.0
                return Slider(
                    bind, unsigned(lower), unsigned(maxOf(upper, lower)), step?.takeIf { it.isFinite() && it > 0 }, isRange, disabled, tint,
                )
            }

            /** 範囲で、押した横の座標 [x] に近いつまみ（[lower]・[upper] はつまみの中心の座標）。2 つの差が 1 未満（重なっている）なら `null` で、最初に動かした向き（[thumbMovingBy]）で決める。 */
            public fun nearestThumb(x: Double, lower: Double, upper: Double): SduiSliderThumb? = sliderNearestThumb(x, lower, upper)

            /** 重なったつまみを、横に [dx] 動かしたときに動かすつまみ。書き始め側から書き終わり側へ動かしたら上限、逆なら下限（[rightToLeft] なら左が書き終わり側）。[dx] が 0 なら `null`。 */
            public fun thumbMovingBy(dx: Double, rightToLeft: Boolean): SduiSliderThumb? {
                if (dx == 0.0) return null
                return if (if (rightToLeft) dx < 0 else dx > 0) SduiSliderThumb.UPPER else SduiSliderThumb.LOWER
            }

            /**
             * 指を離したときに `onChange` を実行するか。動かし始めたときの Store の値 [atStart] と、今の値 [atEnd] が式の `==`
             * （配列は要素ごと）で違えば実行する（動かして元の位置に戻したなら実行しない）。
             */
            public fun shouldRunOnChange(atStart: JsonValue, atEnd: JsonValue): Boolean = !atStart.strictlyEquals(atEnd)

            private fun unsigned(n: Double): Double = if (n == 0.0) 0.0 else n
        }
    }

    /**
     * 選択肢から 1 つを選ぶ（13.1 節）。選んだ選択肢の `value` を [bind] に書く。レンダラは `bind` の値から [selectedIndex] で
     * 選んでいる選択肢を決めて表示し、選ばれたら [select] で書くかを決めて書き、その後で `onChange` を実行する。
     */
    public data class Picker(
        /** 選んだ値を書く Store のパス（`state.` から始まる）。読めなければ `null` で、選べない。 */
        val bind: JsonPath?,
        /** 選択肢（読めないもの・`value` が前と同じものは除いた後）。 */
        val options: kotlin.collections.List<Option> = emptyList(),
        /** どれも選んでいないときに出す文字。 */
        val placeholder: String = "",
        /** `true` なら選べない。 */
        val disabled: Boolean = false,
    ) : SduiComponent {
        /** 選択肢。[value] は選んだときに `bind` に書く値（文字列・数値・bool）、[label] は表示する文字。 */
        public data class Option(val value: JsonValue, val label: String)

        /**
         * [index] の選択肢が選ばれたときに、`bind` に書く値を返します。`null` なら Store を変えず、`onChange` も実行しません
         * （範囲の外の添字・今の値 [current] と等しい値）。
         */
        public fun select(index: Int, current: JsonValue): JsonValue? {
            val value = options.getOrNull(index)?.value ?: return null
            return if (value.strictlyEquals(current)) null else value
        }

        public companion object {
            /** `options` の数の上限。超えた分は報告して読まない。 */
            public const val MAX_OPTIONS: Int = 1000

            /**
             * `bind` の値から、選んでいる選択肢の添字を決めます。`value` が式の `==` で等しい選択肢（文字列はコードポイントの並び、
             * 数値は整数・小数を区別しない）。`null`・どれとも等しくない値は `null`（報告しない。選択肢が後から読み込まれることがあるため）。
             * 配列・オブジェクトは `invalidProp` を [location]（`<ノード>.props.bind`）に報告して `null`。
             */
            public fun selectedIndex(value: JsonValue, options: kotlin.collections.List<Option>, location: String, report: SduiIssueReporter?): Int? =
                when (value) {
                    JsonValue.Null -> null
                    is JsonValue.Array, is JsonValue.Object -> {
                        report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, location, "a picker shows a string, number or bool"))
                        null
                    }
                    else -> options.indexOfFirst { it.value.strictlyEquals(value) }.takeIf { it >= 0 }
                }
        }
    }

    /**
     * 日付を選ぶ（13.1 節）。値は `"YYYY-MM-DD"` の文字列で [bind] に書く。日付の読み書きと範囲の判定はコアで行い、
     * レンダラは年・月・日を受け渡すだけにする（端末のロケール・暦・タイムゾーンに左右されないように）。
     */
    public data class DatePicker(
        /** 選んだ日付を書く Store のパス（`state.` から始まる）。読めなければ `null` で、選べない。 */
        val bind: JsonPath?,
        /** 何も選んでいないときに出す文字。 */
        val placeholder: String = "",
        /** 選べる最初の日（含む）。`null` なら制限しない。 */
        val min: SduiDate? = null,
        /** 選べる最後の日（含む）。`null` なら制限しない。 */
        val max: SduiDate? = null,
        /** `true` なら選べない。 */
        val disabled: Boolean = false,
        /** 選んでいる日の出し方（`format`・`locale`）。`null` なら `"YYYY-MM-DD"` のまま出す。 */
        val format: SduiDateFormat? = null,
    ) : SduiComponent {
        /** 選んでいる日 [date] を出す文字列。[format] があればその書式で、無ければ `"YYYY-MM-DD"`。 */
        public fun display(date: SduiDate): String = format?.format(date) ?: date.toString()

        /**
         * 日付を選ぶ部品に渡す範囲（両端を含む）。[min]・[max] を [EARLIEST_PICKABLE]〜[LATEST_PICKABLE] に収める。
         * [max] が [EARLIEST_PICKABLE] より前なら、[max] の 1 日だけ（[min] が [LATEST_PICKABLE] より後なら [min] の 1 日だけ）。
         * 値そのもの（`bind`）は、範囲の外でも読み書きできる。
         */
        public val pickableRange: ClosedRange<SduiDate>
            get() {
                val lower = maxOf(min ?: EARLIEST_PICKABLE, EARLIEST_PICKABLE)
                val upper = minOf(max ?: LATEST_PICKABLE, LATEST_PICKABLE)
                if (lower <= upper) return lower..upper
                return max?.let { it..it } ?: lower..lower
            }

        /**
         * 日付を選ぶ部品を開くときに選んでおく日。選んでいる日 [value]（無ければ端末の今日 [today]、それも無ければ範囲の最初の日）を
         * [pickableRange] に収めた日。
         */
        public fun openingDay(value: SduiDate?, today: SduiDate?): SduiDate {
            val range = pickableRange
            val day = value ?: today ?: return range.start
            return minOf(maxOf(day, range.start), range.endInclusive)
        }

        /** [date] を範囲（[min]・[max]）に収めた日付。 */
        public fun clamp(date: SduiDate): SduiDate = when {
            min != null && date < min -> min
            max != null && date > max -> max
            else -> date
        }

        /**
         * [date] が選ばれたときに、`bind` に書く文字列を返します。範囲に収めてから `"YYYY-MM-DD"` にし、今の値 [current] と
         * 同じ文字列なら `null`（Store を変えず、`onChange` も実行しない）。
         */
        public fun select(date: SduiDate, current: JsonValue): String? {
            val text = clamp(date).toString()
            return if (current is JsonValue.Str && current.value == text) null else text
        }

        public companion object {
            /** 日付を選ぶ部品で選べる最初の日。これより前は、端末の暦の部品（iOS・Android とも）がユリウス暦で数えるので選ばせない。 */
            public val EARLIEST_PICKABLE: SduiDate = SduiDate.valid(1582, 10, 15)

            /** 日付を選ぶ部品で選べる最後の日（[SduiDate] の最後の日）。 */
            public val LATEST_PICKABLE: SduiDate = SduiDate.valid(9999, 12, 31)

            /**
             * `bind` の値から、選んでいる日付を読みます。`null` は `null`（報告しない）。`"YYYY-MM-DD"` として読めない値は
             * `invalidProp` を [location]（`<ノード>.props.bind`）に報告して `null`。範囲の外でも、そのまま返す。
             */
            public fun date(value: JsonValue, location: String, report: SduiIssueReporter?): SduiDate? {
                if (value.isNull) return null
                value.stringValue?.let(SduiDate::parse)?.let { return it }
                report?.invoke(SduiIssue(SduiIssue.Code.INVALID_PROP, location, "a date picker shows a date as \"YYYY-MM-DD\""))
                return null
            }
        }
    }

    /** 組み込みでない `type`。アプリが登録したカスタムコンポーネント（#7）で描く。 */
    public data class Unknown(val type: String) : SduiComponent

    public companion object {
        /**
         * [type] と評価済みの [props] から読みます。[location] は `props` の場所（`body.children.0.props`）。
         * [type] は正規化せず、コードポイントの並びで比べる。長さ・色のトークンは [theme] で値に置き換える。
         */
        public fun resolve(
            type: String,
            props: kotlin.collections.Map<String, JsonValue>,
            location: String,
            theme: SduiTheme? = null,
            report: SduiIssueReporter?,
        ): SduiComponent = resolve(type, props, location, theme, null, report)

        /**
         * [resolve] と同じ。[entrySlot] を渡すと、`list`・`grid`・`pager` の項目を、`items`・`key` が前と同じ間は
         * 作り直さずに使い回す（仕様 14.1 節）。
         */
        public fun resolve(
            type: String,
            props: kotlin.collections.Map<String, JsonValue>,
            location: String,
            theme: SduiTheme?,
            entrySlot: SduiListEntryCache.Slot?,
            report: SduiIssueReporter?,
        ): SduiComponent {
            val r = PropReader(props, location, report, theme, entrySlot = entrySlot)
            return r.component(type, props, location, report)
        }
    }
}

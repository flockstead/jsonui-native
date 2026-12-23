#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `chart`（数の並びのグラフ。仕様 13 節）。軸の範囲・目盛り・積み上げ・円の割合・棒の位置はコアの
/// `JsonUIComponent.Chart`・`JsonUIChartLayout` が決め、ここは 1 枚の `Canvas` に描くだけ（Compose と同じ並べ方）。
///
/// - 幅は親いっぱい、高さは書かなければ 200。凡例（`showLegend`）は下に、色の丸と名前を折り返して並べる。
/// - 棒・線・面: 書き始め側に目盛りの文字、下に項目の名前（入らなければ間引く）、目盛りの横の線（`showGrid`）と 0 の線。
///   書き終わり側の向き（RTL）では左右を入れ替える。描く所の外へ出た値（`min`・`max` の外）は切る。
/// - 複合: 系列ごとの描き方（`series[].variant`）で、面の塗り → 棒 → 線の順に重ねる。`gradient` は棒・面を縦のグラデーションで、
///   `curve: smooth` は線をコアの制御点（`JsonUIChartLayout.smooth`）の 3 次曲線で描く。
/// - 円・ドーナツ: 真上から時計回り。ドーナツの穴は半径の 6 割。
/// - 読み上げでは 1 つの要素として、`alt`（無ければ「名前: 値」を並べたもの）を読む。
/// - `tooltip`: 押す・横になぞると項目を選び、吹き出し（コアの `tooltipContent(item:)`）を出す。同じ項目をもう一度押すと消す。
///   棒・線・面は選んだ項目に縦の線を引いてほかの棒を薄くし、円は選んだ切れを外へずらす。
/// - `animate`: 窓の見える範囲に初めて入ったとき（`appear` と同じ判定）、コアの `reveal` の進みで棒を伸ばし・線を書き始め側から見せ・円を回す（`TimelineView` で描き直す）。
///   「視差効果を減らす」と見本のスクショのテスト（``JsonUIMotion/pausedForScreenshots``）では動かさない。
struct JsonUIChartView: View {
    let chart: JsonUIComponent.Chart
    /// 高さを共通のスタイル（`height`・`aspectRatio`）で決めているか。
    let sizedHeight: Bool
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.colorScheme) private var colorScheme
    /// 吹き出しを出している項目（`tooltip` のときだけ）。
    @State private var selected: Int?
    /// 最後に描いた所（押した所の項目を決めるのに使う。描くたびに書き換え、描き直しは起こさない）。
    @State private var hitArea = JsonUIChartHitArea()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// 出たときの動きを始めた時刻（`animate` のとき、初めて出たときに決める）。
    @State private var startedAt: Date?
    /// 出たときの動きが終わったか（終わったら描き直しを止める）。
    @State private var revealed = false

    /// 出たときの動きを今から・今しているか。
    private var animates: Bool { chart.animate && !revealed && !reduceMotion && !JsonUIMotion.pausedForScreenshots }

    var body: some View {
        let selection = chart.tooltip ? selected.flatMap { chart.labels.indices.contains($0) ? $0 : nil } : nil
        // 見えるまで（時刻を決める前）は止めておく（見えないグラフを毎コマ描き直さない）。
        TimelineView(.animation(minimumInterval: nil, paused: !animates || startedAt == nil)) { timeline in
            // 進み（0〜1）。動かさないなら 1。出る前（時刻を決める前）は 0 で、描き上げた絵が一瞬見えないようにする。
            let elapsed = startedAt.map { timeline.date.timeIntervalSince($0) * 1000 } ?? 0
            let progress = animates ? CGFloat(JsonUIChartLayout.reveal(elapsed: elapsed, duration: JsonUIComponent.Chart.animationDuration)) : 1
            Canvas { context, size in
                var context = context
                let legendHeight = drawLegend(&context, size: size)
                let area = CGRect(x: 0, y: 0, width: size.width, height: max(size.height - legendHeight, 0))
                if chart.variant.isCircular {
                    drawPie(&context, in: area, selected: selection, progress: progress)
                } else {
                    drawCartesian(&context, in: area, selected: selection, progress: progress)
                }
            }
        }
        .onAppear {
            // 出たときに動かさないと決まったら、その場で描き上げた扱いにする（後で設定・JSON が変わっても、描かないまま止まらない）。
            // 動きの途中で消えて戻ったときも描き上げた絵にする。
            if !animates || startedAt != nil { revealed = true }
        }
        // 窓の見える範囲に初めて入ったら動き始める（スクロールの下の方のグラフが、見えない所で描き終わらないように。`appear` と同じ判定）。
        .modifier(JsonUIReachedProbe(enabled: animates && startedAt == nil) {
            if animates, startedAt == nil { startedAt = Date() }
        })
        .task(id: startedAt) {
            guard startedAt != nil else { return }
            // 途中で消えた（取り消された）ときも、描き上げた扱いにする（戻ったら動かさずに出す）。
            try? await Task.sleep(nanoseconds: UInt64(JsonUIComponent.Chart.animationDuration * 1_000_000))
            revealed = true
        }
        // 押す・横になぞると選ぶ（`tooltip` でなければ、どちらも付けない＝押す操作は今までどおり外へ通す）。
        .gesture(SpatialTapGesture().onEnded { select(at: $0.location, toggle: true) }, including: chart.tooltip ? .all : .subviews)
        .simultaneousGesture(
            DragGesture(minimumDistance: 10).onChanged { value in
                // 縦のスクロールを邪魔しないように、横に動いたときだけ追う。
                guard abs(value.translation.width) > abs(value.translation.height) else { return }
                select(at: value.location, toggle: false)
            },
            including: chart.tooltip ? .all : .subviews
        )
        .frame(maxWidth: .infinity)
        .frame(height: sizedHeight ? nil : JsonUIComponent.Chart.defaultHeight)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: chart.spokenSummary))
        // 読むものが無い（項目も alt も無い）なら、名前の無い要素を残さない。
        .accessibilityHidden(chart.spokenSummary.isEmpty)
    }

    private var rtl: Bool { layoutDirection == .rightToLeft }

    /// 位置 [location] の項目を選ぶ。[toggle] なら、選んでいる項目をもう一度押したとき・項目の外を押したときに消す。
    private func select(at location: CGPoint, toggle: Bool) {
        let item: Int?
        if chart.variant.isCircular {
            let pie = hitArea.pie
            item = JsonUIChartLayout.slice(
                dx: Double(location.x - pie.center.x), dy: Double(location.y - pie.center.y),
                radius: Double(pie.radius), hole: Double(pie.hole), slices: chart.slices
            )
        } else {
            let plot = hitArea.plot
            let offset = rtl ? plot.maxX - location.x : location.x - plot.minX
            let inside = location.y >= plot.minY && location.y <= plot.maxY
            item = inside && plot.width > 0 ? JsonUIChartLayout.item(at: Double(offset / plot.width), itemCount: chart.labels.count) : nil
        }
        if toggle {
            selected = item == selected ? nil : item
        } else if let item {
            selected = item
        }
    }

    /// 書き始め側からの位置 [x]（幅 [width] の範囲 [rect] の中）を、向きに合わせた左からの位置にする。
    private func mirrored(_ x: CGFloat, width: CGFloat = 0, in rect: CGRect) -> CGFloat {
        rtl ? rect.maxX - (x - rect.minX) - width : x
    }

    private func label(_ text: String, size: CGFloat) -> Text {
        // 文字の大きさの設定に従って大きくする（ほかの文字と同じ。Compose の sp と同じ）。名前・目盛り・凡例はどれも 1 行で、
        // 入らなければ末尾を … で切る（Compose と同じ）。1 行にするのは描く側：1 行の高さの枠に描くと、
        // GraphicsContext が枠に入らない所を … で切る（Text の lineLimit は View を返すので、ここでは使えない）。
        Text(verbatim: text)
            .font(.system(size: jsonUIScaledTextSize(Double(size), dynamicTypeSize: dynamicTypeSize)))
            .foregroundColor(.secondary)
    }

    /// 凡例を下に描き、使った高さを返す（凡例を出さないなら 0）。
    private func drawLegend(_ context: inout GraphicsContext, size: CGSize) -> CGFloat {
        let items = chart.legend
        guard chart.showLegend, !items.isEmpty else { return 0 }
        let swatch: CGFloat = 8, gap: CGFloat = 4, spacing: CGFloat = 12, lineGap: CGFloat = 4, top: CGFloat = 8
        // 1 行ずつ、入るだけ並べて折り返す。
        var lines: [[(text: GraphicsContext.ResolvedText, size: CGSize, color: Color)]] = [[]]
        var lineWidth: CGFloat = 0
        for item in items {
            let resolved = context.resolve(label(item.name, size: 12))
            var measured = resolved.measure(in: CGSize(width: CGFloat.infinity, height: .infinity))
            measured.width = min(measured.width, max(size.width - swatch - gap, 0))
            let width = swatch + gap + measured.width
            if !(lines.last?.isEmpty ?? true), lineWidth + spacing + width > size.width {
                lines.append([])
                lineWidth = 0
            }
            lineWidth += (lines[lines.count - 1].isEmpty ? 0 : spacing) + width
            lines[lines.count - 1].append((resolved, measured, item.color.swiftUI))
        }
        let heights = lines.map { line in max(line.map(\.size.height).max() ?? 0, swatch) }
        let total = top + heights.reduce(0, +) + lineGap * CGFloat(max(lines.count - 1, 0))
        var y = size.height - total + top
        let bounds = CGRect(origin: .zero, size: size)
        for (line, height) in zip(lines, heights) {
            var x: CGFloat = 0
            for entry in line {
                let width = swatch + gap + entry.size.width
                let left = mirrored(x, width: width, in: bounds)
                let swatchX = rtl ? left + width - swatch : left
                context.fill(Path(ellipseIn: CGRect(x: swatchX, y: y + (height - swatch) / 2, width: swatch, height: swatch)), with: .color(entry.color))
                let textX = rtl ? left : left + swatch + gap
                context.draw(entry.text, in: CGRect(x: textX, y: y + (height - entry.size.height) / 2, width: entry.size.width, height: entry.size.height))
                x += width + spacing
            }
            y += height + lineGap
        }
        return total
    }

    private func drawCartesian(_ context: inout GraphicsContext, in area: CGRect, selected: Int?, progress: CGFloat) {
        let axis = chart.axis
        let tickTexts = axis.ticks.map { context.resolve(label(chart.tickLabel($0, axis: axis), size: 11)) }
        let tickSizes = tickTexts.map { $0.measure(in: CGSize(width: CGFloat.infinity, height: .infinity)) }
        let labelHeight = tickSizes.map(\.height).max() ?? 13
        let yLabelWidth = tickSizes.map(\.width).max() ?? 0
        let names = chart.labels.map { context.resolve(label($0, size: 11)) }
        let nameSizes = names.map { $0.measure(in: CGSize(width: CGFloat.infinity, height: .infinity)) }
        let nameHeight = chart.labels.contains(where: { !$0.isEmpty }) ? max(nameSizes.map(\.height).max() ?? 0, labelHeight) : 0
        let gutter = yLabelWidth + 6
        let plot = CGRect(
            x: area.minX + (rtl ? 0 : gutter), y: area.minY + labelHeight / 2,
            width: max(area.width - gutter, 0), height: max(area.height - labelHeight / 2 - (nameHeight > 0 ? nameHeight + 4 : labelHeight / 2), 0)
        )
        hitArea.plot = plot
        guard plot.width > 0, plot.height > 0 else { return }
        func y(_ value: Double) -> CGFloat { plot.maxY - CGFloat(axis.fraction(value)) * plot.height }
        let gridColor = Color.secondary.opacity(0.3)
        // 目盛りの線と文字。目盛りの間が文字の高さより狭い（大きな文字など）ときは、文字だけ間引く（0 は残す）。
        let tickGap = axis.ticks.count > 1 ? abs(y(axis.ticks[1]) - y(axis.ticks[0])) : plot.height
        let tickStride = JsonUIChartLayout.labelStride(itemCount: axis.ticks.count, band: Double(tickGap), labelWidth: Double(labelHeight))
        for (i, tick) in axis.ticks.enumerated() {
            let ty = y(tick)
            if chart.showGrid {
                context.fill(Path(CGRect(x: plot.minX, y: ty - 0.5, width: plot.width, height: 1)), with: .color(gridColor))
            }
            guard JsonUIChartLayout.tickLabelShown(index: i, ticks: axis.ticks, stride: tickStride) else { continue }
            let size = tickSizes[i]
            let x = rtl ? plot.maxX + 6 : plot.minX - 6 - size.width
            context.draw(tickTexts[i], in: CGRect(x: x, y: ty - size.height / 2, width: size.width, height: size.height))
        }
        // 0 の線（範囲の外なら下端）。
        let zero = y(min(max(0, axis.lower), axis.upper))
        context.fill(Path(CGRect(x: plot.minX, y: zero - 0.5, width: plot.width, height: 1)), with: .color(Color.secondary.opacity(0.6)))
        // 項目の名前（入らなければ間引く）。
        let count = chart.labels.count
        if nameHeight > 0, count > 0 {
            let band = plot.width / CGFloat(count)
            let stride = JsonUIChartLayout.labelStride(itemCount: count, band: Double(band), labelWidth: Double(nameSizes.map(\.width).max() ?? 0))
            for i in Swift.stride(from: 0, to: count, by: stride) {
                let size = nameSizes[i]
                let center = mirrored(plot.minX + CGFloat(JsonUIChartLayout.center(item: i, itemCount: count)) * plot.width, in: plot)
                context.draw(names[i], in: CGRect(x: center - size.width / 2, y: plot.maxY + 4, width: size.width, height: size.height))
            }
        }
        var clipped = context
        clipped.clip(to: Path(plot))
        // 線・面は、出たときの動きの間、書き始め側から幅 × 進みだけを見せる。
        var drawn = clipped
        if progress < 1 {
            let width = plot.width * max(progress, 0)
            drawn.clip(to: Path(CGRect(x: mirrored(plot.minX, width: width, in: plot), y: plot.minY, width: width, height: plot.height)))
        }
        // 棒は、出たときの動きの間、軸の 0（範囲の外なら近い端）から伸ばす。積み上げの段も下端ごと縮めるので、段の間が開かない。
        let origin = min(max(0, axis.lower), axis.upper)
        func grown(_ v: Double) -> Double { origin + (v - origin) * Double(progress) }
        let segments = chart.segments
        func x(_ i: Int) -> CGFloat {
            mirrored(plot.minX + CGFloat(JsonUIChartLayout.center(item: i, itemCount: count)) * plot.width, in: plot)
        }
        let kinds = segments.indices.map { chart.seriesVariant($0) }
        // 面を先に全部塗り、棒、線（面の線を含む）の順に重ねる（複合のグラフでも線が棒に隠れない）。
        for (j, row) in segments.enumerated() where kinds[j] == .area {
            let color = chart.seriesColor(j).swiftUI
            for run in Self.runs(row) {
                // 上の線を書き始め側から引き、下端の線を戻ってつなぐ（積み上げなら下端も同じ曲線にする）。
                var path = Path()
                addLine(&path, run.map { CGPoint(x: x($0), y: y(row[$0]?.value ?? 0)) }, values: run.map { row[$0]?.value ?? 0 }, y: y, move: true)
                let back = Array(run.reversed())
                addLine(&path, back.map { CGPoint(x: x($0), y: y(row[$0]?.base ?? 0)) }, values: back.map { row[$0]?.base ?? 0 }, y: y, move: false)
                path.closeSubpath()
                if chart.gradient {
                    // 描く所の上端で色の 45%、下端で 0%。
                    let shading = GraphicsContext.Shading.linearGradient(
                        Gradient(colors: [color.opacity(0.45), color.opacity(0)]),
                        startPoint: CGPoint(x: plot.minX, y: plot.minY), endPoint: CGPoint(x: plot.minX, y: plot.maxY)
                    )
                    drawn.fill(path, with: shading)
                } else {
                    drawn.fill(path, with: .color(color.opacity(0.3)))
                }
            }
        }
        for (j, row) in segments.enumerated() where kinds[j] == .bar {
            for (i, segment) in row.enumerated() {
                // 選んだ項目があれば、ほかの項目の棒を薄くする。
                let color = chart.seriesColor(j).swiftUI.opacity(selected == nil || selected == i ? 1 : 0.35)
                guard let segment, segment.base.isFinite, segment.value.isFinite, let bar = chart.bar(item: i, series: j) else { continue }
                let width = CGFloat(bar.width) * plot.width
                let left = mirrored(plot.minX + CGFloat(bar.start) * plot.width, width: width, in: plot)
                let start = grown(segment.base), end = grown(segment.value)
                let top = y(max(start, end)), bottom = y(min(start, end))
                let rect = CGRect(x: left, y: top, width: width, height: bottom - top)
                if chart.gradient {
                    // 値の端で色そのまま、下端（積んだ下の端）で 40%。
                    let valueEnd = y(end), baseEnd = y(start)
                    let shading = GraphicsContext.Shading.linearGradient(
                        Gradient(colors: [color, color.opacity(0.4)]),
                        startPoint: CGPoint(x: left, y: valueEnd), endPoint: CGPoint(x: left, y: baseEnd)
                    )
                    clipped.fill(Path(rect), with: shading)
                } else {
                    clipped.fill(Path(rect), with: .color(color))
                }
            }
        }
        for (j, row) in segments.enumerated() where kinds[j] != .bar {
            let color = chart.seriesColor(j).swiftUI
            for run in Self.runs(row) {
                let points = run.map { CGPoint(x: x($0), y: y(row[$0]?.value ?? 0)) }
                var path = Path()
                addLine(&path, points, values: run.map { row[$0]?.value ?? 0 }, y: y, move: true)
                drawn.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                if count <= JsonUIChartView.maxDots || run.count == 1 {
                    for p in points {
                        drawn.fill(Path(ellipseIn: CGRect(x: p.x - 3, y: p.y - 3, width: 6, height: 6)), with: .color(color))
                    }
                }
            }
        }
        guard let selected else { return }
        // 選んだ項目の縦の線と、線・面の点の大きな丸。
        let guideX = x(selected)
        context.fill(Path(CGRect(x: guideX - 0.5, y: plot.minY, width: 1, height: plot.height)), with: .color(Color.secondary.opacity(0.6)))
        for (j, row) in segments.enumerated() where kinds[j] != .bar {
            guard selected < row.count, let segment = row[selected], segment.value.isFinite else { continue }
            let p = CGPoint(x: guideX, y: y(segment.value))
            clipped.fill(Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10)), with: .color(chart.seriesColor(j).swiftUI))
        }
        drawTooltip(&context, item: selected, anchor: guideX, top: plot.minY + 4, bounds: area)
    }

    /// 吹き出しを描く。横は [anchor] に真ん中を合わせて [bounds] に収め（コアの `tooltipStart`）、上端は [top]。
    /// 色は Material の inverseSurface にならい、明るい表示では暗い地に明るい文字、暗い表示では逆にする（Compose と同じ）。
    private func drawTooltip(_ context: inout GraphicsContext, item: Int, anchor: CGFloat, top: CGFloat, bounds: CGRect) {
        guard let content = chart.tooltipContent(item: item) else { return }
        let dark = colorScheme == .dark
        let surface = dark ? Color(red: 0xE6 / 255, green: 0xE1 / 255, blue: 0xE5 / 255) : Color(red: 0x31 / 255, green: 0x30 / 255, blue: 0x33 / 255)
        let ink = dark ? Color(red: 0x31 / 255, green: 0x30 / 255, blue: 0x33 / 255) : Color(red: 0xF4 / 255, green: 0xEF / 255, blue: 0xF4 / 255)
        let size12 = jsonUIScaledTextSize(12, dynamicTypeSize: dynamicTypeSize)
        let padding: CGFloat = 8, dot: CGFloat = 6, dotGap: CGFloat = 6, lineGap: CGFloat = 2
        let unbounded = CGSize(width: max(bounds.width - padding * 2 - dot - dotGap, 0), height: .infinity)
        var lines: [(text: GraphicsContext.ResolvedText, size: CGSize, color: Color?)] = []
        if !content.title.isEmpty {
            let title = context.resolve(Text(verbatim: content.title).font(.system(size: size12, weight: .semibold)).foregroundColor(ink))
            lines.append((title, title.measure(in: unbounded), nil))
        }
        for row in content.rows {
            var text = Text(verbatim: row.text).font(.system(size: size12, weight: .semibold)).foregroundColor(ink)
            if !row.name.isEmpty {
                text = Text(verbatim: row.name + " ").font(.system(size: size12)).foregroundColor(ink.opacity(0.8)) + text
            }
            let resolved = context.resolve(text)
            lines.append((resolved, resolved.measure(in: unbounded), row.color.swiftUI))
        }
        guard !lines.isEmpty else { return }
        let contentWidth = lines.map { $0.size.width + ($0.color == nil ? 0 : dot + dotGap) }.max() ?? 0
        let width = min(contentWidth + padding * 2, bounds.width)
        let height = lines.map(\.size.height).reduce(0, +) + lineGap * CGFloat(lines.count - 1) + padding * 2
        let startFromEdge = JsonUIChartLayout.tooltipStart(
            center: Double(rtl ? bounds.maxX - anchor : anchor - bounds.minX), width: Double(width), available: Double(bounds.width)
        )
        let left = mirrored(bounds.minX + CGFloat(startFromEdge), width: width, in: bounds)
        let box = CGRect(x: left, y: top, width: width, height: height)
        context.fill(Path(roundedRect: box, cornerRadius: 8), with: .color(surface))
        var y = top + padding
        for line in lines {
            var x = rtl ? box.maxX - padding : box.minX + padding
            if let color = line.color {
                let dotX = rtl ? x - dot : x
                context.fill(Path(ellipseIn: CGRect(x: dotX, y: y + (line.size.height - dot) / 2, width: dot, height: dot)), with: .color(color))
                x = rtl ? x - dot - dotGap : x + dot + dotGap
            }
            let textX = rtl ? x - line.size.width : x
            context.draw(line.text, in: CGRect(x: textX, y: y, width: line.size.width, height: line.size.height))
            y += line.size.height + lineGap
        }
    }

    /// 点 [points]（値 [values]）を通る線を [path] に足す。`curve: smooth` なら、コアの ``JsonUIChartLayout/smooth(_:)`` の制御点で
    /// 3 次曲線にする（横は点の間の 1/3 と 2/3）。[move] なら始めの点へ移ってから、そうでなければ今の点から始めの点へ直線でつないでから引く。
    private func addLine(_ path: inout Path, _ points: [CGPoint], values: [Double], y: (Double) -> CGFloat, move: Bool) {
        guard let first = points.first else { return }
        if move { path.move(to: first) } else { path.addLine(to: first) }
        guard chart.curve == .smooth, points.count > 2 else {
            for p in points.dropFirst() { path.addLine(to: p) }
            return
        }
        for (i, cubic) in JsonUIChartLayout.smooth(values).enumerated() {
            let a = points[i], b = points[i + 1]
            path.addCurve(
                to: b,
                control1: CGPoint(x: a.x + (b.x - a.x) / 3, y: y(cubic.control1)),
                control2: CGPoint(x: a.x + (b.x - a.x) * 2 / 3, y: y(cubic.control2))
            )
        }
    }

    /// 選んだ円の切れを外へずらす長さ。
    static let sliceLift: CGFloat = 6

    /// ドーナツの穴の半径（外の半径に対する割合）。
    static let donutHole: CGFloat = 0.6

    /// 点に丸を付ける項目の数の上限（多いと線が丸で埋まる）。
    static let maxDots = 24

    /// 値の続く項目の並び（値の無い項目で線を切る）。
    static func runs(_ row: [JsonUIChartSegment?]) -> [[Int]] {
        var runs: [[Int]] = []
        var current: [Int] = []
        for (i, segment) in row.enumerated() {
            if let segment, segment.base.isFinite, segment.value.isFinite {
                current.append(i)
            } else if !current.isEmpty {
                runs.append(current)
                current = []
            }
        }
        if !current.isEmpty { runs.append(current) }
        return runs
    }

    private func drawPie(_ context: inout GraphicsContext, in area: CGRect, selected: Int?, progress: CGFloat) {
        // 選んだ切れを外へずらす分だけ、円を小さくしておく。
        let radius = min(area.width, area.height) / 2 - (chart.tooltip ? JsonUIChartView.sliceLift : 0)
        let pieCenter = CGPoint(x: area.midX, y: area.midY)
        let hole = chart.variant == .donut ? max(radius, 0) * JsonUIChartView.donutHole : 0
        hitArea.pie = (pieCenter, max(radius, 0), hole)
        guard radius > 0 else { return }
        for (i, whole) in chart.slices.enumerated() where whole.end > whole.start {
            // 出たときの動きの間は、割合に進みを掛けて真上から回す。
            let slice = JsonUIChartSlice(start: whole.start * Double(progress), end: whole.end * Double(progress))
            guard slice.end > slice.start else { continue }
            // 選んだ切れは真ん中の角度の向きへずらす（真上から時計回り。y は下向き）。
            let mid = (slice.start + slice.end) * .pi - .pi / 2
            let lift = selected == i ? JsonUIChartView.sliceLift : 0
            let center = CGPoint(x: pieCenter.x + lift * CGFloat(cos(mid)), y: pieCenter.y + lift * CGFloat(sin(mid)))
            // 真上（-90 度）から時計回り（SwiftUI の座標は y が下向きなので、角度が増えると時計回り）。
            let start = Angle.degrees(slice.start * 360 - 90), end = Angle.degrees(slice.end * 360 - 90)
            var path = Path()
            if slice.end - slice.start >= 1 {
                // 1 周の円（値が 1 つだけ）。弧の始まりと終わりが重なるので、円として足す（Compose と同じ）。
                path.addEllipse(in: CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2))
                if hole > 0 { path.addEllipse(in: CGRect(x: center.x - hole, y: center.y - hole, width: hole * 2, height: hole * 2)) }
                context.fill(path, with: .color(chart.sliceColor(i).swiftUI), style: FillStyle(eoFill: true))
                continue
            }
            path.addArc(center: center, radius: radius, startAngle: start, endAngle: end, clockwise: false)
            if hole > 0 {
                path.addArc(center: center, radius: hole, startAngle: end, endAngle: start, clockwise: true)
            } else {
                path.addLine(to: center)
            }
            path.closeSubpath()
            context.fill(path, with: .color(chart.sliceColor(i).swiftUI))
        }
        if let selected {
            // 円は書き始め側の上の角に出す（円は真ん中にあるので、角は空いていることが多い）。
            drawTooltip(&context, item: selected, anchor: rtl ? area.maxX : area.minX, top: area.minY, bounds: area)
        }
    }
}
/// 最後に描いたグラフの、押した所を決めるための形（描く側が書き、押す操作が読む。描き直しは起こさない）。
final class JsonUIChartHitArea {
    /// 棒・線・面の描く所。
    var plot: CGRect = .zero
    /// 円の真ん中・外の半径・穴の半径。
    var pie: (center: CGPoint, radius: CGFloat, hole: CGFloat) = (.zero, 0, 0)
}
#endif

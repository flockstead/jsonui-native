import Foundation
import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/chart/layout.json`。Kotlin 側（`ChartLayoutTest`）と同じ表・同じ判定。
final class ChartLayoutTests: XCTestCase {
    func testLayoutMatchesTheSharedTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("chart/layout.json"))
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertGreaterThanOrEqual(cases.count, 20)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let expect = try XCTUnwrap(c["expect"], name)
            switch c["kind"]?.stringValue {
            case "chart":
                let values = try XCTUnwrap(c["values"]?.arrayValue, name).map { row in (row.arrayValue ?? []).map(\.numberValue) }
                let chart = JsonUIComponent.Chart(
                    variant: JsonUIChartVariant(rawValue: c["variant"]?.stringValue ?? "") ?? .bar,
                    labels: (values.first ?? []).map { _ in "" },
                    series: values.enumerated().map { j, v in
                        let kinds = c["seriesVariants"]?.arrayValue ?? []
                        let kind = j < kinds.count ? kinds[j].stringValue.flatMap(JsonUIChartVariant.init(rawValue:)) : nil
                        return JsonUIChartSeries(name: "", values: v, color: nil, variant: kind)
                    },
                    stacked: c["stacked"]?.boolValue ?? false, min: c["min"]?.numberValue, max: c["max"]?.numberValue,
                    valuePrefix: c["valuePrefix"]?.stringValue ?? "", valueSuffix: c["valueSuffix"]?.stringValue ?? ""
                )
                let axis = chart.axis
                close(axis.lower, expect["lower"]?.numberValue, name)
                close(axis.upper, expect["upper"]?.numberValue, name)
                let ticks = try XCTUnwrap(expect["ticks"]?.arrayValue, name).compactMap(\.numberValue)
                XCTAssertEqual(axis.ticks.count, ticks.count, name)
                for (a, e) in zip(axis.ticks, ticks) { close(a, e, name) }
                XCTAssertEqual(axis.ticks.map { chart.tickLabel($0, axis: axis) }, expect["tickLabels"]?.arrayValue?.compactMap(\.stringValue), name)
                let segments = try XCTUnwrap(expect["segments"]?.arrayValue, name)
                XCTAssertEqual(chart.segments.count, segments.count, name)
                for (row, expected) in zip(chart.segments, segments) {
                    let cells = expected.arrayValue ?? []
                    XCTAssertEqual(row.count, cells.count, name)
                    for (segment, cell) in zip(row, cells) {
                        guard let pair = cell.arrayValue else {
                            XCTAssertNil(segment, name)
                            continue
                        }
                        close(segment?.base, pair.first?.numberValue, name)
                        close(segment?.value, pair.last?.numberValue, name)
                    }
                }
                // 複合のグラフの棒（棒の系列でなければ null）。
                for (j, row) in (expect["bars"]?.arrayValue ?? []).enumerated() {
                    let cells = row.arrayValue
                    for i in chart.labels.indices {
                        let bar = chart.bar(item: i, series: j)
                        guard let pair = cells.flatMap({ i < $0.count ? $0[i].arrayValue : nil }) else {
                            XCTAssertNil(bar, name)
                            continue
                        }
                        close(bar?.start, pair.first?.numberValue, name)
                        close(bar?.width, pair.last?.numberValue, name)
                    }
                }
            case "smooth":
                let cubics = JsonUIChartLayout.smooth(try XCTUnwrap(c["values"]?.arrayValue, name).compactMap(\.numberValue))
                let expected = try XCTUnwrap(expect.arrayValue, name)
                XCTAssertEqual(cubics.count, expected.count, name)
                for (cubic, pair) in zip(cubics, expected) {
                    close(cubic.control1, pair.arrayValue?.first?.numberValue, name)
                    close(cubic.control2, pair.arrayValue?.last?.numberValue, name)
                }
            case "hit":
                let item = JsonUIChartLayout.item(at: c["position"]?.numberValue ?? .nan, itemCount: Int(c["itemCount"]?.numberValue ?? 0))
                XCTAssertEqual(item.map(Double.init), expect.numberValue, name)
            case "slice":
                let slices = (c["slices"]?.arrayValue ?? []).map {
                    JsonUIChartSlice(start: $0.arrayValue?.first?.numberValue ?? 0, end: $0.arrayValue?.last?.numberValue ?? 0)
                }
                let index = JsonUIChartLayout.slice(
                    dx: c["dx"]?.numberValue ?? 0, dy: c["dy"]?.numberValue ?? 0, radius: c["radius"]?.numberValue ?? 0,
                    hole: c["hole"]?.numberValue ?? 0, slices: slices
                )
                XCTAssertEqual(index.map(Double.init), expect.numberValue, name)
            case "reveal":
                close(JsonUIChartLayout.reveal(elapsed: c["elapsed"]?.numberValue ?? .nan, duration: c["duration"]?.numberValue ?? .nan), expect.numberValue, name)
            case "tooltipStart":
                let start = JsonUIChartLayout.tooltipStart(
                    center: c["center"]?.numberValue ?? 0, width: c["width"]?.numberValue ?? 0, available: c["available"]?.numberValue ?? 0
                )
                close(start, expect.numberValue, name)
            case "tooltip":
                let series = (c["series"]?.arrayValue ?? []).map { s in
                    JsonUIChartSeries(name: s["name"]?.stringValue ?? "", values: (s["values"]?.arrayValue ?? []).map(\.numberValue))
                }
                let chart = JsonUIComponent.Chart(
                    variant: JsonUIChartVariant(rawValue: c["variant"]?.stringValue ?? "") ?? .bar,
                    labels: (c["labels"]?.arrayValue ?? []).compactMap(\.stringValue), series: series,
                    valuePrefix: c["valuePrefix"]?.stringValue ?? "", valueSuffix: c["valueSuffix"]?.stringValue ?? ""
                )
                let tooltip = chart.tooltipContent(item: Int(c["item"]?.numberValue ?? 0))
                let actual: JsonValue = tooltip.map { t in
                    [
                        "title": .string(t.title),
                        "rows": .array(t.rows.map { ["name": .string($0.name), "text": .string($0.text), "color": .string($0.color.description)] }),
                    ]
                } ?? .null
                XCTAssertEqual(actual, expect, name)
            case "slices":
                let values = try XCTUnwrap(c["values"]?.arrayValue, name).map(\.numberValue)
                let slices = JsonUIChartLayout.slices(values)
                let expected = try XCTUnwrap(expect.arrayValue, name)
                XCTAssertEqual(slices.count, expected.count, name)
                for (slice, pair) in zip(slices, expected) {
                    close(slice.start, pair.arrayValue?.first?.numberValue, name)
                    close(slice.end, pair.arrayValue?.last?.numberValue, name)
                }
            case "bar":
                let bar = JsonUIChartLayout.bar(
                    item: Int(c["item"]?.numberValue ?? 0), series: Int(c["series"]?.numberValue ?? 0),
                    itemCount: Int(c["itemCount"]?.numberValue ?? 0), seriesCount: Int(c["seriesCount"]?.numberValue ?? 0),
                    stacked: c["stacked"]?.boolValue ?? false
                )
                close(bar.start, expect["start"]?.numberValue, name)
                close(bar.width, expect["width"]?.numberValue, name)
            case "stride":
                let stride = JsonUIChartLayout.labelStride(
                    itemCount: Int(c["itemCount"]?.numberValue ?? 0), band: c["band"]?.numberValue ?? 0,
                    labelWidth: c["labelWidth"]?.numberValue ?? 0
                )
                XCTAssertEqual(Double(stride), expect.numberValue, name)
            case "tickShown":
                let ticks = (c["ticks"]?.arrayValue ?? []).compactMap(\.numberValue)
                let stride = Int(c["stride"]?.numberValue ?? 1)
                let shown = ticks.indices.map { JsonUIChartLayout.tickLabelShown(index: $0, ticks: ticks, stride: stride) }
                XCTAssertEqual(shown, (expect.arrayValue ?? []).compactMap(\.boolValue), name)
            case "summary":
                let series = (c["series"]?.arrayValue ?? []).map { s in
                    JsonUIChartSeries(name: s["name"]?.stringValue ?? "", values: (s["values"]?.arrayValue ?? []).map(\.numberValue))
                }
                let chart = JsonUIComponent.Chart(
                    variant: JsonUIChartVariant(rawValue: c["variant"]?.stringValue ?? "") ?? .bar,
                    labels: (c["labels"]?.arrayValue ?? []).compactMap(\.stringValue), series: series,
                    valuePrefix: c["valuePrefix"]?.stringValue ?? "", valueSuffix: c["valueSuffix"]?.stringValue ?? "", alt: c["alt"]?.stringValue
                )
                XCTAssertEqual(chart.spokenSummary, expect.stringValue, name)
            default:
                XCTFail("\(name): unknown kind")
            }
        }
    }

    func testSummaryAndLegend() {
        let chart = JsonUIComponent.Chart(
            labels: ["1月", "2月"], series: [JsonUIChartSeries(name: "売上", values: [1200, nil]), JsonUIChartSeries(name: "利益", values: [-3.5, 4])],
            valuePrefix: "¥"
        )
        XCTAssertEqual(chart.spokenSummary, "1月: 売上 ¥1,200, 利益 -¥3.5; 2月: 売上 -, 利益 ¥4")
        XCTAssertTrue(chart.showLegend)
        XCTAssertEqual(chart.legend.map(\.color), [JsonUIComponent.Chart.palette[0], JsonUIComponent.Chart.palette[1]])
        let pie = JsonUIComponent.Chart(variant: .donut, labels: ["A", "B", "C"], series: [JsonUIChartSeries(name: "", values: [1, 2, nil])])
        XCTAssertEqual(pie.spokenSummary, "A: 1 (33%); B: 2 (67%); C: - (0%)")
        XCTAssertEqual(pie.legend.map(\.name), ["A", "B", "C"])
        XCTAssertEqual(JsonUIComponent.Chart(labels: [], series: [], alt: "説明").spokenSummary, "説明")
        XCTAssertEqual(pie.seriesColor(9), JsonUIComponent.Chart.palette[1])
    }

    private func close(_ actual: Double?, _ expected: Double?, _ name: String) {
        guard let actual, let expected else { return XCTAssertEqual(actual, expected, name) }
        XCTAssertEqual(actual, expected, accuracy: 1e-9 * max(1, abs(expected)), name)
    }
}

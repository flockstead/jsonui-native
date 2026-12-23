import XCTest
@testable import JsonUICore

final class StyleNaNTests: XCTestCase {
    func testGradientStopsRejectNaN() {
        let rows: [(String, [JsonValue])] = [
            ("first", [.number(.nan), 0.5, 1]),
            ("middle", [0.5, .number(.nan), 0.2]),
            ("last", [0, 0.5, .number(.nan)]),
        ]
        for (name, stops) in rows {
            for key in ["background", "color"] {
                let collector = IssueCollector()
                let props: [String: JsonValue] = [key: ["linear": ["colors": ["#000", "#888", "#FFF"], "stops": .array(stops)]]]
                let gradient = key == "background"
                    ? JsonUIStyle.resolve(props, location: "props", report: collector.report).backgroundGradient
                    : JsonUITextStyle.resolve(props, location: "props", report: collector.report).colorGradient
                XCTAssertEqual(gradient?.stops.map(\.location), [0, 0.5, 1], "\(key) \(name)")
                XCTAssertEqual(collector.issues.map(\.key), ["invalidProp@props.\(key).linear.stops"], "\(key) \(name)")
            }
        }
    }

    func testProgressValueIsNeverNaN() throws {
        func read(_ props: [String: JsonValue], _ location: String) throws -> (Double?, [String]) {
            let collector = IssueCollector()
            let component = JsonUIComponent.resolve(type: "progress", props: props, location: location, theme: nil, report: collector.report)
            guard case let .progress(progress) = component else {
                XCTFail("not a progress: \(component)")
                return (nil, [])
            }
            return (progress.value, collector.issues.map(\.key))
        }
        let high = try read(["value": .number(.infinity)], "props")
        XCTAssertEqual(high.0, 1)
        let (value, issues) = try read(["value": .number(.nan)], "props")
        XCTAssertTrue(value.map { $0 >= 0 && $0 <= 1 } ?? true, "value must be nil or 0...1, got \(String(describing: value))")
        XCTAssertEqual(issues, ["invalidProp@props.value"])
        var parseIssues: [JsonUIIssue] = []
        let node = try XCTUnwrap(JsonUINode.parse(["type": "progress", "props": ["value": "${state.ratio}"]], location: "body", issues: &parseIssues))
        let scope = JsonUIScope(values: ["state": ["ratio": .number(0.0 / 0.0)]])
        let (bound, _) = try read(node.resolvedProps(in: scope, location: "body.props", theme: nil, report: nil), "body.props")
        XCTAssertTrue(bound.map { $0 >= 0 && $0 <= 1 } ?? true, "value must be nil or 0...1, got \(String(describing: bound))")
    }
}

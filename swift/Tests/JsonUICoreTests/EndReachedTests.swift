import XCTest
@testable import JsonUICore

/// `schema/samples/lists/end-reached.json` と、Lean の模型が期待値を決めた `end-reached-model-random.json`。
/// Kotlin 側（`EndReachedTest`）と同じ表・同じ判定。
final class EndReachedTests: XCTestCase {
    func testEndReachedTable() throws {
        let table = try Samples.load(Samples.root.appendingPathComponent("lists/end-reached.json"))
        try steps(table)
        try steps(try Samples.load(Samples.root.appendingPathComponent("lists/end-reached-model-random.json")))
        try thresholds(table)
    }

    private func steps(_ table: JsonValue) throws {
        let cases = try XCTUnwrap(table["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let edge: JsonUIEndReachedGate.Edge = c["edge"]?.stringValue == "start" ? .start : .end
            var gate = JsonUIEndReachedGate(threshold: Int(try XCTUnwrap(c["threshold"]?.numberValue, name)), edge: edge)
            for (i, step) in (c["steps"]?.arrayValue ?? []).enumerated() {
                if let index = step["appeared"]?.numberValue {
                    let count = try XCTUnwrap(step["count"]?.numberValue, name)
                    let fire = gate.appeared(index: Int(index), count: Int(count))
                    XCTAssertEqual(fire, step["fire"]?.boolValue, "\(name) step \(i)")
                } else if let index = step["disappeared"]?.numberValue {
                    gate.disappeared(index: Int(index), count: step["count"]?.numberValue.map { Int($0) })
                } else if step["dropped"] != nil {
                    gate.dropped()
                } else if step["idle"] != nil {
                    XCTAssertEqual(gate.idle(), step["fire"]?.boolValue, "\(name) step \(i)")
                } else {
                    XCTFail("\(name): unknown step \(step)")
                }
            }
        }
    }

    private func thresholds(_ table: JsonValue) throws {
        let rows = try XCTUnwrap(table["thresholds"]?.arrayValue)
        XCTAssertFalse(rows.isEmpty)
        for row in rows {
            let collector = IssueCollector()
            let props = row["props"]?.objectValue ?? [:]
            let edge: JsonUIEndReachedGate.Edge = row["edge"]?.stringValue == "start" ? .start : .end
            let threshold = JsonUIEndReachedGate.threshold(props: props, location: "props", report: collector.report, edge: edge)
            XCTAssertEqual(Double(threshold), row["expect"]?.numberValue, "\(props)")
            let expected = (row["issues"]?.arrayValue ?? []).compactMap(\.stringValue)
            XCTAssertEqual(collector.issues.map { "\($0.code.rawValue)@\($0.location)" }, expected, "\(props)")
        }
    }

    /// `debounceMs` と `drop` の `onEndReached`：期限の `tick` で捨てられた実行も、列が終わったときに見直す（仕様 14.1 節）。
    /// レンダラは `trigger`・`tick` の後に `droppedLast` を見て `dropped` を呼ぶ（両方のアダプタの配線と同じ順）。
    /// 前は `trigger` が空を返したときだけ伝えていたので、debounce があると捨てたことが伝わらず、短い一覧が続きを読まなかった。
    func testDebouncedDropIsRetriedWhenTheRunEnds() {
        var events = JsonUIEventGate(concurrency: .drop, debounceMs: 100)
        var end = JsonUIEndReachedGate(threshold: 5)
        func tell(_ effects: [JsonUIEventGate.Effect]) -> [JsonUIEventGate.Effect] {
            if events.droppedLast { end.dropped() }
            return effects
        }
        XCTAssertTrue(end.appeared(index: 0, count: 3))
        XCTAssertEqual(tell(events.trigger(now: 0)), [.schedule(at: 100)])
        XCTAssertEqual(tell(events.tick(now: 100)), [.start(id: 1)])
        // 1 回目の列が走っている間に続きが届き、末尾の範囲がまだ見えている。
        XCTAssertTrue(end.appeared(index: 3, count: 6))
        XCTAssertEqual(tell(events.trigger(now: 150)), [.schedule(at: 250)])
        XCTAssertEqual(tell(events.tick(now: 250)), [])  // まだ走っているので捨てる。
        XCTAssertEqual(events.finished(id: 1), [])
        XCTAssertTrue(end.idle(), "the dropped run must be retried")
        XCTAssertEqual(tell(events.trigger(now: 300)), [.schedule(at: 400)])
        XCTAssertEqual(tell(events.tick(now: 400)), [.start(id: 2)])
        XCTAssertFalse(end.idle())
    }
}

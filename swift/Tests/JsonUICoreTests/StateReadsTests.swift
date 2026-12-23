import XCTest
@testable import JsonUICore

/// `schema/samples/screen/state-reads.json`（と模型の表 `reads-model-random.json`）。Kotlin 側（`StateReadsTest`）と同じ表・同じ判定。
final class StateReadsTests: XCTestCase {
    private func table(_ name: String = "state-reads.json") throws -> JsonValue {
        let file = try XCTUnwrap(Samples.files("screen").first { $0.lastPathComponent == name }, "\(name) is missing")
        return try Samples.load(file)
    }

    /// 読む範囲を表の形（キーの並びか "all"）にする。
    private func shape(_ reads: JsonUIStateReads) -> JsonValue {
        reads.all ? .string("all") : .array(reads.keys.map(JsonValue.string))
    }

    func testNodes() throws {
        try checkNodes("nodes", atLeast: 20) { $0.stateReads }
    }

    /// 画面の `data` を読む範囲（``JsonUINode/dataReads``。仕様 2.2 節）。
    func testDataNodes() throws {
        try checkNodes("dataNodes", atLeast: 15) { $0.dataReads }
    }

    /// `env` を読む範囲（``JsonUINode/envReads``。仕様 2.2 節）。
    func testEnvNodes() throws {
        try checkNodes("envNodes", atLeast: 5) { $0.envReads }
    }

    /// Lean の模型（formal/expression の Reads.lean）が決めた、式が読むキーの表 `reads-model-random.json`（同じ形）。
    func testModelNodes() throws {
        try checkNodes("nodes", atLeast: 50, file: "reads-model-random.json") { $0.stateReads }
        try checkNodes("dataNodes", atLeast: 50, file: "reads-model-random.json") { $0.dataReads }
    }

    private func checkNodes(
        _ key: String, atLeast minimum: Int, file: String = "state-reads.json", reads: (JsonUINode) -> JsonUIStateReads
    ) throws {
        let cases = try XCTUnwrap(table(file)[key]?.arrayValue)
        XCTAssertGreaterThan(cases.count, minimum)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let body = try JsonUIDocument.parse(c["document"] ?? .null).body
            var found: [(String, JsonValue)] = []
            func walk(_ node: JsonUINode, _ location: String) {
                let r = reads(node)
                if !r.isEmpty { found.append((location, shape(r))) }
                for (i, child) in node.children.enumerated() { walk(child, "\(location).children.\(i)") }
                for key in node.slots.keys.sorted() { if let slot = node.slots[key] { walk(slot, "\(location).\(key)") } }
            }
            walk(body, "body")
            let expect = try XCTUnwrap(c["expect"]?.objectValue, "\(name): expect must be an object")
            XCTAssertEqual(found.map(\.0).sorted(), expect.keys.sorted(), name)
            for (location, r) in found {
                XCTAssertTrue(expect.exactValue(forKey: location)?.strictlyEquals(r) == true, "\(name): \(location) read \(r)")
            }
        }
    }

    func testChanges() throws {
        let cases = try XCTUnwrap(table()["changes"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let changed = JsonUIStateReads.changedKeys(from: c["old"] ?? .null, to: c["new"] ?? .null)
            let actual: JsonValue = changed.map { .array($0.map(JsonValue.string)) } ?? .null
            XCTAssertTrue(actual.strictlyEquals(c["expect"] ?? .null), "\(name): \(actual)")
        }
    }

    /// アプリが渡す `env` の変化は、`now` を読むノードを描き直すかと、変わったキー（`now` だけなら空）にする（仕様 2.2 節・5.4 節）。
    func testEnvChanges() throws {
        let cases = try XCTUnwrap(table()["envChanges"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 8)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let change = JsonUIStateReads.envChange(from: c["old"] ?? .null, to: c["new"] ?? .null)
            let actual: JsonValue = change.map {
                .object(["now": .bool($0.now), "keys": .array($0.keys.map(JsonValue.string))])
            } ?? .null
            XCTAssertTrue(actual.strictlyEquals(try XCTUnwrap(c["expect"], name)), "\(name): \(actual)")
        }
    }

    /// ノードの `data`（nodeData）の変化は、変わったデータソースの名前（持ち主をまたいで合わせる）にする。
    func testNodeDataChanges() throws {
        let cases = try XCTUnwrap(table()["nodeDataChanges"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let changed = JsonUIStateReads.changedNodeDataNames(from: c["old"] ?? .null, to: c["new"] ?? .null)
            let actual: JsonValue = changed.map { .array($0.map(JsonValue.string)) } ?? .null
            XCTAssertTrue(actual.strictlyEquals(try XCTUnwrap(c["expect"], name)), "\(name): \(actual)")
        }
    }

    /// 読む範囲に入るキーが変わったときだけ描き直す（空の変化では描き直さない。キーはコードポイントの並びで比べる）。
    func testAffected() {
        let cat = JsonUIStateReads(key: "cat")
        XCTAssertTrue(cat.isAffected(by: ["cat"]))
        XCTAssertTrue(cat.isAffected(by: ["lp", "cat"]))
        XCTAssertFalse(cat.isAffected(by: ["lp"]))
        XCTAssertFalse(cat.isAffected(by: []))
        XCTAssertFalse(JsonUIStateReads(key: "が").isAffected(by: ["か\u{3099}"]))
        XCTAssertTrue(JsonUIStateReads.everything.isAffected(by: ["何か"]))
        XCTAssertFalse(JsonUIStateReads.everything.isAffected(by: []))
        XCTAssertFalse(JsonUIStateReads.none.isAffected(by: ["cat"]))
        XCTAssertNotEqual(JsonUIStateReads(key: "が"), JsonUIStateReads(key: "か\u{3099}"))
    }
}

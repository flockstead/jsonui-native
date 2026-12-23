import Foundation
import XCTest
@testable import JsonUICore

/// 文字列をコードポイントの並びで比べるための形（String の == は正規等価で比べるため）。
private func scalars(_ s: String) -> [UInt32] { s.unicodeScalars.map(\.value) }

final class DataScopeTests: XCTestCase {
    @MainActor
    func testDataScopeTables() async throws {
        let files = try Samples.files("datascope")
        XCTAssertFalse(files.isEmpty, "data scope tables are missing")
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let store = JsonUIStore()
                for (key, value) in c["screen"]?.objectValue ?? [:] {
                    store.setData(value, for: key)
                }
                var scope = JsonUIDataScope()
                for layer in c["layers"]?.arrayValue ?? [] {
                    let owner = try XCTUnwrap(layer["owner"]?.stringValue, name)
                    let names = try (layer["names"]?.arrayValue ?? []).map { try XCTUnwrap($0.stringValue, name) }
                    scope = scope.entering(owner: owner, names: names)
                    for (key, value) in layer["values"]?.objectValue ?? [:] {
                        store.setData(value, for: key, owner: owner)
                    }
                }
                let evaluation = store.scope(functions: testFunctions, data: scope)
                for e in c["expressions"]?.arrayValue ?? [] {
                    let expr = try XCTUnwrap(e["expr"]?.stringValue, name)
                    let actual = JsonUIBinding.compile(.string(expr), location: "e").evaluate(in: evaluation)
                    let expected = e["expected"] ?? .null
                    XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(expr) = \(actual), expected \(expected)")
                }
                for l in c["lookups"]?.arrayValue ?? [] {
                    let key = try XCTUnwrap(l["name"]?.stringValue, name)
                    let target = scope.target(of: key)
                    if l["hidden"]?.boolValue == true {
                        XCTAssertNil(target, "\(name): \(key) should be hidden")
                        continue
                    }
                    let found = try XCTUnwrap(target, "\(name): \(key) not found")
                    XCTAssertEqual(found.owner.map(scalars), l["owner"]?.stringValue.map(scalars), "\(name): owner of \(key)")
                    let path = try (l["path"]?.arrayValue ?? []).map { try XCTUnwrap($0.stringValue, name) }
                    XCTAssertEqual(found.path.segments.map(scalars), path.map(scalars), "\(name): path of \(key)")
                }
                let keys = (evaluation.values["data"]?.objectValue ?? [:]).keys.map(scalars).sorted { $0.lexicographicallyPrecedes($1) }
                let expectedKeys = try (c["dataKeys"]?.arrayValue ?? []).map { try XCTUnwrap($0.stringValue, name) }
                    .map(scalars).sorted { $0.lexicographicallyPrecedes($1) }
                XCTAssertEqual(keys, expectedKeys, "\(name): data keys")
            }
            // Lean の模型が決めた scope-model-random.json は owner の表を持たない（owners は scope.json だけ）。
            if file.lastPathComponent == "scope-model-random.json" { continue }
            let owners = try XCTUnwrap(Samples.load(file)["owners"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(owners.isEmpty, file.lastPathComponent)
            for o in owners {
                let location = try XCTUnwrap(o["location"]?.stringValue)
                let keys = try (o["itemKeys"]?.arrayValue ?? []).map { try XCTUnwrap($0.stringValue) }
                let actual = JsonUIDataScope.owner(location: location, itemKeys: keys)
                XCTAssertEqual(scalars(actual), scalars(o["expected"]?.stringValue ?? ""), "owner(\(location), \(keys))")
            }
        }
    }

    /// 式から nodeData は直接見えない。
    @MainActor
    func testNodeDataIsNotAName() async {
        let store = JsonUIStore()
        store.setData(["status": "success", "value": 1, "error": .null], for: "x", owner: "a")
        let value = JsonUIBinding.compile("${nodeData}", location: "e").evaluate(in: store.scope())
        XCTAssertEqual(value, .null)
    }

    /// ノードの data は nodeData.<owner> に書き、request は外側の範囲で評価する。
    @MainActor
    func testNodeDataSourcesWriteUnderTheOwner() async {
        let store = JsonUIStore()
        store.setData(["status": "success", "value": "外", "error": .null], for: "q")
        let outer = JsonUIDataScope()
        var issues: [JsonUIIssue] = []
        let data = JsonUIDataSources(
            store: store,
            sources: JsonUIDataSource.parseTable(["q": ["request": "${data.q.value}"]], location: "n.data", issues: &issues),
            fetcher: EchoFetcher(),
            owner: "block❤️",
            dataScope: outer
        )
        XCTAssertEqual(store.value(at: JsonPath(["nodeData", "block❤️", "q", "status"])), "idle")
        data.start()
        let probe = StreamProbe(store.values(at: JsonPath(["nodeData", "block❤️", "q", "value"])))
        var seen: JsonValue?
        while let value = await probe.next() {
            seen = value
            if value != .null { break }
        }
        XCTAssertEqual(seen, ["echo": "外"])
        XCTAssertEqual(store.value(at: JsonPath(["data", "q", "value"])), "外")
        let inner = outer.entering(owner: "block❤️", names: ["q"])
        XCTAssertEqual(JsonUIBinding.compile("${data.q.value.echo}", location: "e").evaluate(in: store.scope(data: inner)), "外")
        data.stop()
    }

    /// template の中のノードの data は、request から item・index が見え、報告の場所はそのノードの data。
    @MainActor
    func testNodeDataSourcesSeeLocalsAndReportTheirLocation() async {
        let store = JsonUIStore()
        var issues: [JsonUIIssue] = []
        let table = JsonUIDataSource.parseTable(["s": ["request": ["id": "${item.id}", "i": "${index}"]]], location: "n.data", issues: &issues)
        let owner = JsonUIDataScope.owner(location: "root.template", itemKeys: ["k:7"])
        let data = JsonUIDataSources(
            store: store, sources: table, fetcher: EchoFetcher(), owner: owner,
            locals: ["item": ["id": 7], "index": 2], location: "root.template.data"
        )
        data.start()
        let probe = StreamProbe(store.values(at: JsonPath(["nodeData", owner, "s", "value"])))
        var seen: JsonValue?
        while let value = await probe.next() {
            seen = value
            if value != .null { break }
        }
        XCTAssertEqual(seen, ["echo": ["id": 7, "i": 2]])
        data.stop()

        let collector = IssueCollector()
        let failing = JsonUIDataSources(
            store: store, sources: table, fetcher: nil, report: collector.report, owner: owner, location: "root.template.data"
        )
        failing.start()
        let status = StreamProbe(store.values(at: JsonPath(["nodeData", owner, "s", "status"])))
        while let value = await status.next(), value != "error" {}
        XCTAssertEqual(collector.issues.map(\.key), ["dataSourceFailed@root.template.data.s"])
        failing.stop()
    }
}

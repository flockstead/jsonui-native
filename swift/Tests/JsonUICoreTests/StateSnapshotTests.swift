import XCTest
@testable import JsonUICore

/// `schema/samples/state/` の表（state の保存と復元）。Kotlin 側（`StateSnapshotTest`）と同じ表・同じ判定。
final class StateSnapshotTests: XCTestCase {
    func testSnapshotTables() throws {
        let files = try Samples.files("state")
        XCTAssertFalse(files.isEmpty, "state tables are missing")
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let collector = IssueCollector()
                let initial = try XCTUnwrap(c["initial"], name)
                let maxBytes = c["maxBytes"]?.numberValue.map { Int($0) } ?? JsonUIStateSnapshot.maxBytes
                let actual: JsonValue
                switch c["fn"]?.stringValue {
                case "encode":
                    // 深い state は表のファイルの入れ子の上限に掛からないように、JSON の文字列（stateText）で書く
                    let state = try XCTUnwrap(c["state"] ?? c["stateText"]?.stringValue.map { try JsonValue.parse($0) }, name)
                    actual = JsonUIStateSnapshot.encode(initial: initial, state: state, report: collector.report, maxBytes: maxBytes)
                        .map(JsonValue.string) ?? .null
                case "decode":
                    let text = try XCTUnwrap(c["text"]?.stringValue, name)
                    let result = JsonUIStateSnapshot.decode(text, initial: initial, report: collector.report, maxBytes: maxBytes)
                    // 戻さないときは nil（JsonValue は nil リテラルで .null になれるので、.null を返していないかを見る）。
                    if c["expectedText"] == nil, c["expected"] == nil || c["expected"] == .null { XCTAssertNil(result, name) }
                    actual = result ?? .null
                default:
                    XCTFail("\(name): unknown fn")
                    continue
                }
                let expected = try c["expected"] ?? c["expectedText"]?.stringValue.map { try JsonValue.parse($0) } ?? .null
                XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
                XCTAssertEqual(
                    collector.issues.map(\.key).sorted(),
                    (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                    name
                )
            }
        }
    }

    /// 保存した文字列は、同じ初めの state で読むと元の state に戻る（往復）。
    func testEncodeThenDecodeRoundTrips() throws {
        let initial = try JsonValue.parse(#"{"n":0,"名前":""}"#)
        let state = try JsonValue.parse(#"{"n":3,"名前":"たろう❤️","list":[1,{"a":null}]}"#)
        let text = try XCTUnwrap(JsonUIStateSnapshot.encode(initial: initial, state: state, report: nil))
        let back = try XCTUnwrap(JsonUIStateSnapshot.decode(text, initial: initial, report: nil))
        XCTAssertTrue(back.strictlyEquals(state))
    }

    /// 保存した文字列は、同じ初めの state で読むと元の state に戻る。`setState` が通す深さの上限（512）の前後でも同じ（#457）。
    /// 包むと `state` が 1 段深くなるので、512 は読み戻せない。そのときは保存しないで報告する（Kotlin の同名のテストと同じ）。
    func testDeepStatesAreRestoredOrNotSavedAtTheDepthLimit() throws {
        let initial = JsonValue.object([:])
        for depth in [JsonUIStateLimits.maxDepth - 1, JsonUIStateLimits.maxDepth] {
            // 深さ depth の state: {"a": [[…]]}（オブジェクト 1 段 + 配列 depth - 1 段）。
            var inner = JsonValue.array([])
            for _ in 1 ..< depth - 1 { inner = .array([inner]) }
            let state = JsonValue.object(["a": inner])
            XCTAssertNil(JsonUIStateLimits.violation(of: state), "depth \(depth): setState が通す state")
            let saving = IssueCollector()
            let text = JsonUIStateSnapshot.encode(initial: initial, state: state, report: saving.report)
            if depth == JsonUIStateLimits.maxDepth {
                XCTAssertNil(text, "depth \(depth) cannot be read back, so it is not saved")
                XCTAssertEqual(saving.issues.map(\.key), ["invalidState@state"])
                continue
            }
            let restoring = IssueCollector()
            let back = JsonUIStateSnapshot.decode(try XCTUnwrap(text), initial: initial, report: restoring.report)
            XCTAssertEqual(saving.issues.map(\.key) + restoring.issues.map(\.key), [], "depth \(depth)")
            XCTAssertTrue(back?.strictlyEquals(state) ?? false, "depth \(depth): the saved state is not restored")
        }
    }

    /// 入れ子の深さは、文字列の中の括弧・エスケープした引用符を数えない。
    func testNestingDepthSkipsBracketsInStrings() {
        XCTAssertEqual(JsonUIStateSnapshot.nestingDepth(of: #"{"a":"[[{\"}]]","b":[["か\u3099😀"]]}"#), 3)
        XCTAssertEqual(JsonUIStateSnapshot.nestingDepth(of: #"{"a":"\\","b":[1]}"#), 2)
        XCTAssertEqual(JsonUIStateSnapshot.nestingDepth(of: "1"), 0)
    }
}

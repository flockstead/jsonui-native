import Foundation
import XCTest
@testable import SduiNativeCore

final class JsonValueTests: XCTestCase {
    func testParseDistinguishesBoolFromNumber() throws {
        XCTAssertEqual(try JsonValue.parse("[true, 1, 0, false, 1.5, null]"), [true, 1, 0, false, 1.5, nil])
    }

    func testParseRejectsInvalidJSON() {
        XCTAssertThrowsError(try JsonValue.parse("{"))
        XCTAssertThrowsError(try JsonValue.parse(""))
    }

    func testParseLimitsNesting() throws {
        // 上限ちょうどは読め、1 段深いとエラー。
        let n = JsonParser.maxDepth
        XCTAssertNoThrow(try JsonValue.parse(String(repeating: "[", count: n) + String(repeating: "]", count: n)))
        XCTAssertThrowsError(try JsonValue.parse(String(repeating: "[", count: n + 1) + String(repeating: "]", count: n + 1)))
    }

    func testCanonicalJSONSortsKeysAndEscapes() throws {
        let v = try JsonValue.parse(#"{"b":[1,2.5,"x\"\n\u0001"],"a":{"日本":true},"B":null}"#)
        XCTAssertEqual(v.canonicalJSON, #"{"B":null,"a":{"日本":true},"b":[1,2.5,"x\"\n\u0001"]}"#)
    }

    func testNumberFormat() {
        let cases: [(Double, String)] = [
            (0, "0"), (-0.0, "0"), (1, "1"), (-1, "-1"), (1.5, "1.5"), (0.1, "0.1"), (100, "100"),
            (1e20, "100000000000000000000"), (1e21, "1e+21"), (1.5e21, "1.5e+21"), (-1e21, "-1e+21"),
            (1e-6, "0.000001"), (1e-7, "1e-7"), (1.25e-7, "1.25e-7"), (123456789012, "123456789012"),
            (9007199254740992, "9007199254740992"), (1.7976931348623157e308, "1.7976931348623157e+308"),
            (Double.leastNonzeroMagnitude, "5e-324"), (.infinity, "null"), (.nan, "null"),
        ]
        for (value, expected) in cases {
            XCTAssertEqual(JsonNumberFormat.canonical(value), expected, "\(value)")
        }
    }

    func testStrictEqualsDoesNotNormalize() {
        let nfc = JsonValue.string("\u{304C}")
        let nfd = JsonValue.string("\u{304B}\u{3099}")
        XCTAssertFalse(nfc.strictlyEquals(nfd))
        XCTAssertTrue(JsonValue.number(1).strictlyEquals(.number(1.0)))
        XCTAssertTrue(JsonValue.object(["a": [1, nil]]).strictlyEquals(["a": [1, nil]]))
        XCTAssertFalse(JsonValue.object(["a": 1]).strictlyEquals(["b": 1]))
    }
}

final class JsonPathTests: XCTestCase {
    /// `schema/samples/paths/` の表。区切りは正規化せずに比べる（`String` の `==` を使わない）。
    func testPathTable() throws {
        let files = try Samples.files("paths")
        XCTAssertFalse(files.isEmpty, "path tables are missing")
        var total = 0
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let path = try XCTUnwrap(c["path"]?.stringValue, name)
                let actual = JsonPath(parsing: path).map { $0.segments.map { Array($0.unicodeScalars) } }
                // segments は必ず書く（null は「読めない」）。書き間違いで素通りしないように、キーが無いものは失敗にする。
                let raw = try XCTUnwrap(c["segments"], "\(name): segments is missing")
                let expected = try raw.arrayValue.map { try $0.map { try XCTUnwrap($0.stringValue, "\(name): a segment is not a string") }.map { Array($0.unicodeScalars) } }
                if raw.arrayValue == nil { XCTAssertTrue(raw.isNull, "\(name): segments must be an array or null") }
                XCTAssertEqual(actual, expected, name)
            }
        }
        XCTAssertGreaterThanOrEqual(total, 23)
    }

    func testParsing() {
        XCTAssertEqual(JsonPath(parsing: "a.b.0")?.segments, ["a", "b", "0"])
        XCTAssertEqual(JsonPath(parsing: "名前")?.segments, ["名前"])
        XCTAssertNil(JsonPath(parsing: ""))
        XCTAssertNil(JsonPath(parsing: "a..b"))
        XCTAssertNil(JsonPath(parsing: ".a"))
        XCTAssertNil(JsonPath(parsing: "a."))
    }

    func testIndexSegments() {
        XCTAssertEqual(JsonPath.index(of: "0"), 0)
        XCTAssertEqual(JsonPath.index(of: "12"), 12)
        XCTAssertNil(JsonPath.index(of: "01"))
        XCTAssertNil(JsonPath.index(of: "-1"))
        XCTAssertNil(JsonPath.index(of: "1a"))
        XCTAssertNil(JsonPath.index(of: ""))
        XCTAssertNil(JsonPath.index(of: "１"))
        XCTAssertEqual(JsonPath.index(of: "999999999"), 999_999_999)
        XCTAssertNil(JsonPath.index(of: "1000000000"))
    }

    func testGet() throws {
        let v: JsonValue = ["items": [["done": false], ["done": true]], "0": "key"]
        XCTAssertEqual(v.value(at: JsonPath(["items", "1", "done"])), true)
        XCTAssertEqual(v.value(at: JsonPath(["0"])), "key")
        XCTAssertNil(v.value(at: JsonPath(["items", "2"])))
        XCTAssertNil(v.value(at: JsonPath(["items", "x"])))
        XCTAssertEqual(v.value(at: .root), v)
    }

    func testSetCreatesObjectsAndReplacesArrayItems() throws {
        var v: JsonValue = ["items": [1, 2, 3]]
        v = try v.setting("x", at: JsonPath(["form", "email"]))
        v = try v.setting(9, at: JsonPath(["items", "2"]))
        XCTAssertEqual(v, ["items": [1, 2, 9], "form": ["email": "x"]])
        XCTAssertEqual(try JsonValue.null.setting(1, at: JsonPath(["a"])), ["a": 1])
        XCTAssertEqual(try JsonValue.number(1).setting(2, at: .root), 2)
    }

    func testSetErrors() {
        let v: JsonValue = ["items": [1, 2, 3], "n": 1]
        // 範囲の境界: 2 は置き換えられる、3（末尾の次）は範囲外。
        XCTAssertNoThrow(try v.setting(0, at: JsonPath(["items", "2"])))
        XCTAssertThrowsError(try v.setting(0, at: JsonPath(["items", "3"]))) { e in
            XCTAssertEqual(e as? JsonPathError, .indexOutOfRange(at: JsonPath(["items", "3"])))
        }
        XCTAssertThrowsError(try v.setting(0, at: JsonPath(["items", "a"])))
        XCTAssertThrowsError(try v.setting(0, at: JsonPath(["n", "x"]))) { e in
            XCTAssertEqual(e as? JsonPathError, .notAContainer(at: JsonPath(["n"])))
        }
    }

    /// 書けなかったときの説明は、両方の実装で同じ文言（報告にそのまま入る）。Kotlin は `CoreTest.writeErrorMessages`。
    func testWriteErrorMessages() {
        XCTAssertEqual("\(JsonPathError.notAContainer(at: JsonPath(["state", "n"])))", "not a container at 'state.n'")
        XCTAssertEqual("\(JsonPathError.indexOutOfRange(at: JsonPath(["items", "3"])))", "index out of range at 'items.3'")
        XCTAssertEqual("\(SduiStoreError.readOnly(JsonPath(["env", "locale"])))", "'env.locale' is read-only")
    }
}

final class ExpressionTests: XCTestCase {
    func testStepLimit() throws {
        let e = try SduiExpression(parsing: "1 + 1 + 1 + 1")
        // ノードは 7 個。上限ちょうどは通り、1 少ないと null になって報告される。
        let collector = IssueCollector()
        XCTAssertEqual(e.evaluate(in: SduiScope(maxSteps: 7), report: collector.report), 4)
        XCTAssertEqual(collector.issues, [])
        XCTAssertEqual(e.evaluate(in: SduiScope(maxSteps: 6), report: collector.report), nil)
        XCTAssertEqual(collector.issues.map(\.code), [.evaluationStepLimit])
    }

    func testBuiltinsWinOverAppFunctions() throws {
        let scope = SduiScope(functions: SduiFunctions([SduiFunction("length") { _ in 99 }]))
        XCTAssertEqual(try SduiExpression(parsing: "length('ab')").evaluate(in: scope), 2)
    }

    func testLocalsShadowOuterNames() throws {
        let scope = SduiScope(values: ["item": "outer", "state": ["a": 1]]).adding(["item": "inner"])
        XCTAssertEqual(try SduiExpression(parsing: "item").evaluate(in: scope), "inner")
        XCTAssertEqual(try SduiExpression(parsing: "state.a").evaluate(in: scope), 1)
    }

    func testErrorOffsets() {
        XCTAssertThrowsError(try SduiExpression(parsing: "1 + @")) { e in
            XCTAssertEqual((e as? SduiExpressionError)?.offset, 4)
        }
    }

    func testBindingKeepsConstantsConstant() {
        XCTAssertTrue(SduiBinding.compile(["a": [1, "x"], "b": "plain"], location: "p").isConstant)
        XCTAssertFalse(SduiBinding.compile(["a": [1, "${x}"]], location: "p").isConstant)
    }
}

/// AsyncStream の次の値を、時間切れ付きで待つ（壊れた実装でテストが止まり続けないように）。
final class StreamProbe: @unchecked Sendable {
    private var iterator: AsyncStream<JsonValue>.AsyncIterator

    init(_ stream: AsyncStream<JsonValue>) {
        iterator = stream.makeAsyncIterator()
    }

    /// 次の値。時間切れかストリームの終わりなら `nil`。
    func next(timeout seconds: Double = 2) async -> JsonValue? {
        await withTaskGroup(of: JsonValue?.self) { group in
            group.addTask {
                var it = self.iterator
                let value = await it.next()
                self.iterator = it
                return value
            }
            group.addTask {
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    /// ストリームが時間内に終わったか（値が来たら、または時間切れなら `false`）。
    func finishes(timeout seconds: Double = 2) async -> Bool {
        await withTaskGroup(of: Bool.self) { group in
            group.addTask {
                var it = self.iterator
                let value = await it.next()
                self.iterator = it
                return value == nil
            }
            group.addTask {
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                return false
            }
            let first = await group.next() ?? false
            group.cancelAll()
            return first
        }
    }
}

final class StoreTests: XCTestCase {
    @MainActor
    func testReadWriteAndScopes() async throws {
        let store = SduiStore(state: ["quantity": 1], env: ["locale": "ja-JP"])
        XCTAssertEqual(store.value(at: JsonPath(["state", "quantity"])), 1)
        XCTAssertEqual(store.value(at: JsonPath(["env", "locale"])), "ja-JP")
        XCTAssertEqual(store.value(at: JsonPath(["state", "missing"])), nil)
        try store.set(2, at: JsonPath(["state", "quantity"]))
        XCTAssertEqual(store.value(at: JsonPath(["state", "quantity"])), 2)
        XCTAssertThrowsError(try store.set(1, at: JsonPath(["env", "locale"]))) { e in
            XCTAssertEqual(e as? SduiStoreError, .readOnly(JsonPath(["env", "locale"])))
        }
        XCTAssertThrowsError(try store.set(1, at: JsonPath(["data", "x"])))
        XCTAssertThrowsError(try store.set(1, at: .root))
        store.updateEnv(["locale": "en-US"])
        XCTAssertEqual(store.value(at: JsonPath(["env", "locale"])), "en-US")
        store.setData(["status": "loading"], for: "product")
        XCTAssertEqual(store.value(at: JsonPath(["data", "product", "status"])), "loading")
    }

    @MainActor
    func testScopeExposesNamespaces() async throws {
        let store = SduiStore(state: ["a": 2], env: ["b": 3])
        let value = try SduiExpression(parsing: "state.a * env.b").evaluate(in: store.scope())
        XCTAssertEqual(value, 6)
    }

    @MainActor
    func testValuesStreamEmitsCurrentThenChangesOnly() async throws {
        let store = SduiStore(state: ["a": 1, "b": 1])
        let iterator = StreamProbe(store.values(at: JsonPath(["state", "a"])))
        let first = await iterator.next()
        XCTAssertEqual(first, 1)
        try store.set(5, at: JsonPath(["state", "b"])) // 別のパスの変化は流れない
        try store.set(1, at: JsonPath(["state", "a"])) // 同じ値も流れない
        try store.set(2, at: JsonPath(["state", "a"]))
        let second = await iterator.next()
        XCTAssertEqual(second, 2)
    }

    @MainActor
    func testStreamFinishesWhenStoreIsReleased() async throws {
        var store: SduiStore? = SduiStore(state: ["a": 0])
        let iterator = try StreamProbe(XCTUnwrap(store).values(at: JsonPath(["state", "a"])))
        _ = await iterator.next()
        store = nil
        let finished = await iterator.finishes()
        XCTAssertTrue(finished)
    }

    @MainActor
    func testBatchNotifiesOnce() async throws {
        let store = SduiStore(state: ["a": 0])
        let iterator = StreamProbe(store.values(at: JsonPath(["state", "a"])))
        _ = await iterator.next()
        try store.batch {
            try store.set(1, at: JsonPath(["state", "a"]))
            try store.set(2, at: JsonPath(["state", "a"]))
            try store.set(3, at: JsonPath(["state", "a"]))
        }
        let next = await iterator.next()
        XCTAssertEqual(next, 3)
    }

    @MainActor
    func testNormalizationOnlyChangeIsNotified() async throws {
        let store = SduiStore(state: ["s": "\u{304C}"])
        let iterator = StreamProbe(store.values(at: JsonPath(["state", "s"])))
        _ = await iterator.next()
        try store.set("\u{304B}\u{3099}", at: JsonPath(["state", "s"]))
        let next = await iterator.next()
        XCTAssertEqual(next?.stringValue?.unicodeScalars.count, 2)
    }

    /// 有限でない数（表には書けない。アプリの値から入る）は sortBy でそれ以外のまとまりに入り、元の並びのまま後ろに来る。
    func testSortByPutsNonFiniteNumbersLast() throws {
        var rows: [JsonValue] = []
        var finite: [JsonValue?] = []
        var nan: [JsonValue?] = []
        for i in 0..<40 {
            let id = JsonValue.number(Double(i))
            let k: Double = i % 3 == 0 ? .nan : Double(40 - i)
            rows.append(.object(["id": id, "k": .number(k)]))
            if i % 3 == 0 { nan.append(id) } else { finite.insert(id, at: 0) }
        }
        let scope = SduiScope(values: ["rows": .array(rows)])
        let result = try SduiExpression(parsing: "sortBy(rows, 'k')").evaluate(in: scope)
        let ids: [JsonValue?]? = result.arrayValue?.map { (row: JsonValue) -> JsonValue? in row.value(at: JsonPath(["id"])) }
        XCTAssertEqual(ids, finite + nan)
    }

    /// ±Infinity・null が混ざっても、有限でない数どうしを大小で比べず、元の並びのまま後ろに置く（比べ方が推移的でないと並びが崩れた）。
    func testSortByKeepsInfinitiesInOriginalOrder() throws {
        let keys: [JsonValue] = [.number(-.infinity), .null, .number(.infinity)]
        var rows: [JsonValue] = []
        for i in 0..<100 {
            rows.append(.object(["k": keys[i % 3], "i": .number(Double(i))]))
        }
        let scope = SduiScope(values: ["rows": .array(rows)])
        for source in ["sortBy(rows, 'k')", "sortBy(rows, 'k', 'desc')"] {
            let result = try SduiExpression(parsing: source).evaluate(in: scope)
            XCTAssertEqual(result, .array(rows), source)
        }
    }

    /// NaN（表には書けない。アプリの値から入る）と比べると、< <= > >= はどれも false（Swift は <= と >= が true だった）。
    func testComparisonsWithNaNAreFalse() throws {
        let scope = SduiScope(values: ["state": .object(["n": .number(.nan), "one": .number(1)])])
        for op in ["<", "<=", ">", ">="] {
            for source in ["state.n \(op) state.one", "state.one \(op) state.n", "state.n \(op) state.n"] {
                XCTAssertEqual(try SduiExpression(parsing: source).evaluate(in: scope), .bool(false), source)
            }
        }
    }

    /// NaN はどの値とも、自分とも等しくない（5.3 節。== で比べる配列の関数も同じ。Lean の模型の toggle_nan_duplicates）。
    func testNaNIsNeverEqual() throws {
        let scope = SduiScope(values: ["state": .object([
            "n": .number(.nan), "a": .array([.number(.nan)]), "objs": .array([.object(["k": .number(.nan)])]),
        ])])
        let cases: [(String, JsonValue)] = [
            ("state.n == state.n", .bool(false)),
            ("state.n != state.n", .bool(true)),
            ("state.a == state.a", .bool(false)),
            ("contains(state.a, state.n)", .bool(false)),
            ("length(remove(state.a, state.n))", .number(1)),
            ("length(toggle(state.a, state.n))", .number(2)),
            ("length(filter(state.objs, 'k', state.n))", .number(0)),
        ]
        for (source, expected) in cases {
            XCTAssertEqual(try SduiExpression(parsing: source).evaluate(in: scope), expected, source)
        }
    }
}

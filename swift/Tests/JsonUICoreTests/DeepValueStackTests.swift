import Foundation
import XCTest
@testable import JsonUICore

/// 上限の内側の深い値を、スタックの小さいスレッド（512 KB）で評価・比べ・手放しても落ちない（#469）。
///
/// 落ちるとテストのプロセスごと止まる（SIGBUS）ので、直す前の実装では赤になる（組み立て・評価・比べ・書き出しは
/// debug ビルドで落ちていた）。
final class DeepValueStackTests: XCTestCase {
    /// 510 段の配列（上限 512 の内側）。一番内側に `leaf` を置く。
    private static func deepArray(_ leaf: JsonValue, depth: Int = 510) -> JsonValue {
        var value = leaf
        for _ in 0 ..< depth { value = .array([value]) }
        return value
    }

    /// 510 段のオブジェクト。
    private static func deepObject(_ leaf: JsonValue, depth: Int = 510) -> JsonValue {
        var value = leaf
        for _ in 0 ..< depth { value = .object(["a": value]) }
        return value
    }

    /// 一番内側に `${x}` のある 510 段の値をバインディングに組み立てて評価する（`setState` の値は実行のたびに組み立てる）。
    func testDeepBindingEvaluatesOnSmallStack() throws {
        for make in [Self.deepArray, Self.deepObject] {
            let source = make("${x}", 510)
            let binding = JsonUIBinding.compile(source, location: "props")
            let scope = JsonUIScope(values: ["x": .number(1)])
            let expected = make(.number(1), 510)
            XCTAssertEqual(SmallStack.run { binding.evaluate(in: scope).strictlyEquals(expected) }, true)
            XCTAssertEqual(SmallStack.run { JsonUIBinding.compile(source, location: "props") == binding }, true)
        }
    }

    /// 深い値の正規化した JSON（`${}` への埋め込み・状態の保存で使う）。
    func testDeepValueWritesCanonicalJSONOnSmallStack() throws {
        let text = SmallStack.run { Self.deepObject(1).canonicalJSON }
        XCTAssertEqual(text, String(repeating: #"{"a":"#, count: 510) + "1" + String(repeating: "}", count: 510))
        let template = JsonUIBinding.compile("v=${v}", location: "props")
        let embedded = SmallStack.run { template.evaluate(in: JsonUIScope(values: ["v": Self.deepArray(1)])) }
        XCTAssertEqual(embedded, .string("v=" + String(repeating: "[", count: 510) + "1" + String(repeating: "]", count: 510)))
    }

    /// 深い値どうしの `strictlyEquals`。式の `==` と `contains` も同じ比べを使う。
    func testDeepValuesCompareOnSmallStack() throws {
        for make in [Self.deepArray, Self.deepObject] {
            let a = make("深い", 510)
            let b = make("深い", 510)
            let c = make("浅い", 510)
            let result = SmallStack.run { (a.strictlyEquals(b), a.strictlyEquals(c)) }
            XCTAssertEqual(result?.0, true)
            XCTAssertEqual(result?.1, false)
        }
        let scope = JsonUIScope(values: ["a": Self.deepArray(1), "b": Self.deepArray(1), "list": .array([Self.deepArray(1)])])
        let expression = try JsonUIExpression(parsing: "a == b && contains(list, b)")
        XCTAssertEqual(SmallStack.run { expression.evaluate(in: scope) }, .bool(true))
    }

    /// 浅い段（`shallowJSONDepth` 未満）と、すでに大きいスタックの上（`nil`）は投げず、超えて入ろうとしたら投げる。
    func testDescendThrowsOnlyPastLimit() throws {
        let limit = JsonUIDeepStack.shallowJSONDepth
        XCTAssertEqual(try JsonUIDeepStack.descend(0), 1)
        XCTAssertEqual(try JsonUIDeepStack.descend(limit - 1), limit)
        XCTAssertNil(try JsonUIDeepStack.descend(nil))
        XCTAssertThrowsError(try JsonUIDeepStack.descend(limit))
    }

    /// 容器が 47・48・49 段の値（境目は 48 段。49 段目から大きいスタックでやり直す）。
    ///
    /// 書き出し・比べ・評価の結果が `String(repeating:)` で作った期待値と同じで、作るスレッドは 48 段までは 0、49 段で 1 つ。
    func testThresholdDepthsOnSmallStack() throws {
        for depth in [47, 48, 49] {
            let spawns = depth > JsonUIDeepStack.shallowJSONDepth ? 1 : 0
            let array = Self.deepArray(1, depth: depth)
            let object = Self.deepObject(1, depth: depth)
            let arrayText = String(repeating: "[", count: depth) + "1" + String(repeating: "]", count: depth)
            let objectText = String(repeating: #"{"a":"#, count: depth) + "1" + String(repeating: "}", count: depth)
            XCTAssertEqual(SmallStack.counting { array.canonicalJSON }, [arrayText, "\(spawns)"], "\(depth)")
            XCTAssertEqual(SmallStack.counting { object.canonicalJSON }, [objectText, "\(spawns)"], "\(depth)")
            for (make, text) in [(Self.deepArray, arrayText), (Self.deepObject, objectText)] {
                let same = make(1, depth)
                let other = make(2, depth)
                let value = make(1, depth)
                XCTAssertEqual(SmallStack.counting { "\(value.strictlyEquals(same))" }, ["true", "\(spawns)"], "\(depth)")
                XCTAssertEqual(SmallStack.counting { "\(value.strictlyEquals(other))" }, ["false", "\(spawns)"], "\(depth)")
                // 合成の == と hash（Kotlin の equals・hashCode と同じく、比べの手間を増やさないよう再帰のまま）。
                XCTAssertEqual(SmallStack.run { value == same && value.hashValue == same.hashValue }, true)
                let binding = JsonUIBinding.compile(make("${x}", depth), location: "props")
                let scope = JsonUIScope(values: ["x": .number(1)])
                // 評価した値は、比べずに（比べもスレッドを作りうる）書き出しの文字列で確かめる。
                let evaluated = SmallStack.run { binding.evaluate(in: scope) }
                XCTAssertEqual(evaluated.map { $0.canonicalJSON }, text, "\(depth)")
                XCTAssertEqual(SmallStack.counting { _ = binding.evaluate(in: scope); return "" }, ["", "\(spawns)"], "\(depth)")
            }
        }
    }

    /// 境目の深さに容器が何千個も並んだ値でも、比べ・評価・書き出しで作るスレッドは 1 回に 1 つ。
    ///
    /// 容器ごとにスレッドを作ると、要素の数だけスレッドを作り、メインスレッドを何秒も止める（`JsonUINodeView` は
    /// 描画のたびに `locals` を比べる）。
    func testManyContainersPastLimitStartOneThreadEach() throws {
        let count = 5000
        func wide(_ leaf: JsonValue) -> JsonValue {
            // 47 段包んだ配列の中に `[leaf]` を並べる（並んだ容器は 49 段目で、どれも境目を越える）。
            var value = JsonValue.array(Array(repeating: .array([leaf]), count: count))
            for _ in 0 ..< JsonUIDeepStack.shallowJSONDepth - 1 { value = .array([value]) }
            return value
        }
        let a = wide(1)
        let b = wide(1)
        let text = String(repeating: "[", count: 48) + Array(repeating: "[1]", count: count).joined(separator: ",") + String(repeating: "]", count: 48)
        XCTAssertEqual(SmallStack.counting { "\(a.strictlyEquals(b))" }, ["true", "1"])
        XCTAssertEqual(SmallStack.counting { a.canonicalJSON }, [text, "1"])
        let source = wide("${x}")
        let compiled = SmallStack.counting { JsonUIBinding.compile(source, location: "props").isConstant ? "constant" : "template" }
        XCTAssertEqual(compiled, ["template", "1"])
        let binding = JsonUIBinding.compile(source, location: "props")
        let scope = JsonUIScope(values: ["x": .number(1)])
        XCTAssertEqual(SmallStack.counting { binding.evaluate(in: scope).canonicalJSON }, [text, "2"])
    }

    /// 深い値で入口からやり直しても、報告は 1 回ずつ、元の順で出る（1 回目の報告は捨てる）。
    func testRetryReportsEachIssueOnce() throws {
        let source = JsonValue.array(["${", Self.deepArray("${", depth: 60)])
        let issues = SmallStack.Holder<[String]>([])
        let report: JsonUIIssueReporter = { issue in issues.append(issue.location) }
        _ = SmallStack.run { JsonUIBinding.compile(source, location: "props", report: report) }
        let deepLocation = "props.1" + String(repeating: ".0", count: 60)
        XCTAssertEqual(issues.get(), ["props.0", deepLocation])

        // 評価の報告（未定義の名前）も同じ。
        let names = SmallStack.Holder<[String]>([])
        let evaluated = JsonUIBinding.compile(.array(["${nope()}", Self.deepArray("${nope()}", depth: 60)]), location: "props")
        _ = SmallStack.run { evaluated.evaluate(in: JsonUIScope(values: [:]), report: { issue in names.append(issue.location) }) }
        XCTAssertEqual(names.get(), ["props.0", deepLocation])
    }

    /// `setState` が書く前に数える `JsonUIStateLimits.measure` の再帰も、上限ちょうど（512 段）を 512 KB のスレッドで数えられる。
    func testStateLimitsMeasureOnSmallStack() throws {
        for make in [Self.deepArray, Self.deepObject] {
            let ok = make(1, JsonUIStateLimits.maxDepth)
            let over = make(1, JsonUIStateLimits.maxDepth + 1)
            XCTAssertEqual(SmallStack.run { (try? JsonUIStateLimits.measure(ok).get())?.depth }, JsonUIStateLimits.maxDepth)
            XCTAssertEqual(SmallStack.run { JsonUIStateLimits.violation(of: over) != nil }, true)
        }
    }

    /// 深い値を、最後の持ち主として 512 KB のスレッドで手放す。
    ///
    /// 手放しの再帰は 1 段が小さく（debug で 1 段 300 バイトほど。空の 512 KB のスレッドで落ちるのは 1,700 段ほどから）、
    /// 上限 512 段の内側では落ちない。手放しの手間を浅い値にも足さないよう、ここは再帰のままにし、その前提をこのテストで見張る。
    func testDeepValueReleasesOnSmallStack() throws {
        for make in [Self.deepArray, Self.deepObject] {
            let holder = SmallStack.Holder(make(1, 510))
            let released = SmallStack.run { () -> Bool in
                holder.drop()
                return true
            }
            XCTAssertEqual(released, true)
        }
    }
}

/// 512 KB のスタックのスレッドで走らせる手伝い。
enum SmallStack {
    /// `body` を 512 KB のスタックのスレッドで走らせ、結果を返す（時間切れは 60 秒で `nil`）。
    static func run<T: Sendable>(_ body: @escaping @Sendable () -> T) -> T? {
        let box = Holder<T?>(nil)
        let done = DispatchSemaphore(value: 0)
        let thread = Thread {
            box.set(body())
            done.signal()
        }
        thread.stackSize = 512 * 1024
        thread.start()
        guard done.wait(timeout: .now() + 60) == .success else {
            XCTFail("512 KB のスレッドで 60 秒たっても終わらない")
            return nil
        }
        return box.get() ?? nil
    }

    /// `body` を 512 KB のスタックのスレッドで走らせ、結果と、その間に `JsonUIDeepStack` が作ったスレッドの数を返す。
    static func counting(_ body: @escaping @Sendable () -> String) -> [String]? {
        run { () -> [String] in
            let before = JsonUIDeepStack.startedThreadCount
            let value = body()
            return [value, "\(JsonUIDeepStack.startedThreadCount - before)"]
        }
    }

    /// スレッドをまたいで値を持ち、手放す箱。
    final class Holder<T>: @unchecked Sendable {
        private let lock = NSLock()
        private var value: T?

        init(_ value: T) { self.value = value }

        func set(_ v: T) {
            lock.lock()
            value = v
            lock.unlock()
        }

        func get() -> T? {
            lock.lock()
            defer { lock.unlock() }
            return value
        }

        /// 配列の後ろに足す。
        func append<E>(_ element: E) where T == [E] {
            lock.lock()
            value?.append(element)
            lock.unlock()
        }

        /// 持っている値を手放す（最後の持ち主なら、呼んだスレッドで deinit が走る）。
        func drop() {
            lock.lock()
            let old = value
            value = nil
            lock.unlock()
            _ = old
        }
    }
}

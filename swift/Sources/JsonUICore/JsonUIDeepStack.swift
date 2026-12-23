import Foundation

/// 深い入れ子を再帰で読む処理を、大きいスタックのスレッドで走らせる（#449）。
///
/// iOS・macOS のメイン以外のスレッドの既定のスタックは 512 KB（iOS のメインスレッドは 1 MB）で、上限の内側の入れ子
/// （JSON 512 段・式の再帰 256 段・パターン 1000 文字）でも、再帰がスタックを使い切ってプロセスが落ちることがある。
/// 呼んだスレッドのスタックの大きさは選べないので、深くなりうる入力だけ、ここで作ったスレッドで処理し、終わるまで待つ。
/// 浅い入力は呼んだスレッドでそのまま走らせる（スレッドを作る手間をかけない）。
enum JsonUIDeepStack {
    /// 作るスレッドのスタック。仮想メモリを取るだけで、使った分しか実メモリを使わない。
    static let stackSize = 32 << 20

    /// これより深い JSON の入れ子は、大きいスタックで読む。
    static let shallowJSONDepth = 48

    /// 読んだ値をたどる再帰（比べ・評価・書き出し）が、呼んだスレッドで入ってよい入れ子の段数を超えたこと（#469）。
    struct TooDeep: Error {}

    /// 読んだ値をたどる再帰で、容器（配列・オブジェクト）の中へ 1 段入る前に呼ぶ。次の段の `depth` を返す。
    ///
    /// `depth` はここまでに入った容器の段数で、`nil` はもう大きいスタックの上にいる（数えない）こと。
    /// `shallowJSONDepth` 段を超えて入ろうとしたら `TooDeep` を投げ、`walk` の入口まで戻す。
    /// 浅い段では閉包もスレッドも作らない（描画のたびの評価・比べの手間を増やさない）。
    static func descend(_ depth: Int?) throws -> Int? {
        guard let depth else { return nil }
        guard depth < shallowJSONDepth else { throw TooDeep() }
        return depth + 1
    }

    /// 読んだ値をたどる再帰の入口（#469）。
    ///
    /// まず呼んだスレッドで `body(0)` を走らせる。途中で `descend` が `TooDeep` を投げたら（深い値）、それまでの結果を捨て、
    /// 大きいスタックのスレッドで `body(nil)` を 1 回だけやり直す。深い値でも作るスレッドは 1 回の呼び出しに 1 つで、
    /// 深い所に容器がいくつ並んでいても増えない。
    ///
    /// やり直しでは `descend` が投げないので、`body` は投げない。投げたら（起こらない）`fallback` を返す。
    static func walk<T>(fallback: @autoclosure () -> T, _ body: (Int?) throws -> T) -> T {
        if let value = try? body(0) { return value }
        let retried: T? = withoutActuallyEscaping(body) { escapable in
            // run は終わるまで待ってから戻り、Box.execute は signal の前に body への参照を手放すので、body はこの呼び出しの外へ逃げない。
            run(deep: true) { try? escapable(nil) }
        }
        return retried ?? fallback()
    }

    /// 報告を出しうる再帰の入口。やり直したとき、1 回目に出た報告が二重にならないように、1 回目の報告は溜めておき、
    /// 1 回目で終わったら順に渡し、やり直すなら捨てる（やり直しはすべての報告をもう一度出す）。
    ///
    /// 1 回目に呼んだアプリの関数は、やり直しでもう一度呼ばれる（深い値のときだけ）。
    static func walk<T>(
        report: JsonUIIssueReporter?,
        fallback: @autoclosure () -> T,
        _ body: (Int?, JsonUIIssueReporter?) throws -> T
    ) -> T {
        guard let report else { return walk(fallback: fallback()) { try body($0, nil) } }
        let held = HeldIssues()
        if let value = try? body(0, held.report) {
            held.flush(to: report)
            return value
        }
        let retried: T? = withoutActuallyEscaping(body) { escapable in
            // 上の walk と同じく、body はこの呼び出しの外へ逃げない。
            run(deep: true) { try? escapable(nil, report) }
        }
        return retried ?? fallback()
    }

    /// 作ったスレッドの数（テストで、深い値でもスレッドを作りすぎないことを確かめる）。
    static var startedThreadCount: Int {
        startedLock.lock()
        defer { startedLock.unlock() }
        return started
    }

    private static let startedLock = NSLock()
    // startedLock の内でだけ読み書きする。
    nonisolated(unsafe) private static var started = 0

    /// `body` を、`deep` なら大きいスタックのスレッドで、そうでなければこのスレッドで走らせ、結果を返す。
    static func runThrowing<T>(deep: Bool, _ body: @escaping () throws -> T) throws -> T {
        guard deep else { return try body() }
        startedLock.lock()
        started += 1
        startedLock.unlock()
        let box = Box(body)
        let done = DispatchSemaphore(value: 0)
        let thread = Thread {
            box.execute()
            done.signal()
        }
        thread.stackSize = stackSize
        thread.start()
        done.wait()
        // execute は signal の前に必ず結果を入れる。入っていなければ（起こらない）、このスレッドで走らせる。
        guard let result = box.take() else { return try body() }
        return try result.get()
    }

    /// 例外を投げない処理の版。
    static func run<T>(deep: Bool, _ body: @escaping () -> T) -> T {
        guard deep else { return body() }
        let outcome: Result<T, Never>? = try? runThrowing(deep: true) { Result<T, Never>.success(body()) }
        // body は投げないので、try? が nil になることはない。なれば（起こらない）、このスレッドで走らせる。
        guard case let .success(value)? = outcome else { return body() }
        return value
    }

    /// JSON のバイト列の入れ子の最大の深さ（文字列の中の括弧は数えない）。再帰しないで数える。
    static func jsonDepth(_ bytes: [UInt8]) -> Int {
        var depth = 0
        var deepest = 0
        var inString = false
        var escaped = false
        for b in bytes {
            if inString {
                if escaped {
                    escaped = false
                } else if b == UInt8(ascii: "\\") {
                    escaped = true
                } else if b == UInt8(ascii: "\"") {
                    inString = false
                }
                continue
            }
            switch b {
            case UInt8(ascii: "\""): inString = true
            case UInt8(ascii: "["), UInt8(ascii: "{"):
                depth += 1
                deepest = max(deepest, depth)
            case UInt8(ascii: "]"), UInt8(ascii: "}"): depth -= 1
            default: break
            }
        }
        return deepest
    }

    /// 読んだ JSON の値の入れ子の最大の深さ（スカラーは 0）。`limit` を超えたら数えるのをやめて `limit + 1` を返す。再帰しないで数える。
    static func depth(of value: JsonValue, limit: Int) -> Int {
        var deepest = 0
        var stack: [(JsonValue, Int)] = [(value, 0)]
        while let top = stack.popLast() {
            let (v, d) = top
            switch v {
            case let .array(items):
                deepest = max(deepest, d + 1)
                if deepest > limit { return limit + 1 }
                for item in items { stack.append((item, d + 1)) }
            case let .object(fields):
                deepest = max(deepest, d + 1)
                if deepest > limit { return limit + 1 }
                for item in fields.values { stack.append((item, d + 1)) }
            default:
                break
            }
        }
        return deepest
    }

    /// 1 回目の `walk` の報告を溜めておく。
    ///
    /// `@unchecked Sendable` の不変条件: 中身はロックの内でだけ読み書きする（報告は別のスレッドからも来うる）。
    private final class HeldIssues: @unchecked Sendable {
        private let lock = NSLock()
        private var issues: [JsonUIIssue] = []

        var report: JsonUIIssueReporter {
            { [self] issue in
                lock.lock()
                issues.append(issue)
                lock.unlock()
            }
        }

        func flush(to report: JsonUIIssueReporter) {
            lock.lock()
            let held = issues
            issues = []
            lock.unlock()
            for issue in held { report(issue) }
        }
    }

    /// 別のスレッドへ処理を渡し、結果を受け取る箱。
    ///
    /// `@unchecked Sendable` の不変条件: `execute` は作ったスレッドが 1 回だけ呼び、`take` は呼んだスレッドが
    /// セマフォで `execute` の終わりを待ってから呼ぶ。セマフォが前後を決めるので、同時に触ることはない。
    private final class Box<T>: @unchecked Sendable {
        private var body: (() throws -> T)?
        private var result: Result<T, Error>?

        init(_ body: @escaping () throws -> T) {
            self.body = body
        }

        func execute() {
            guard let body else { return }
            // 処理を手放してから走らせる（呼んだ側の値を、待ち終わった後まで持ち続けない）。
            self.body = nil
            result = Result { try body() }
        }

        func take() -> Result<T, Error>? {
            defer { result = nil }
            return result
        }
    }
}

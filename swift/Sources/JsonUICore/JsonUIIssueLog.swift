import Foundation

/// 報告を手元に溜めるログ（開発中に、画面の JSON の誤りを見るため。#19）。
///
/// `reporter` を報告先に渡すと、同じ報告（`code`・`location`・`message` が同じ）を 1 行にまとめ、来た回数を数えます。
/// 描き直しのたびに同じ報告が来ても行は増えません。行は初めて来た順で、`capacity` を超えたら古い行から捨てます
/// （捨てた行の数は `droppedCount`）。`next` を渡すと、報告をそのまま渡し続けます（アプリのログ・集計と並べて使う）。
///
/// どのスレッドから報告してもよい。中はロックで守る。
public final class JsonUIIssueLog: @unchecked Sendable {
    /// まとめた 1 行。`==` は `JsonUIIssue` の `==`（Swift の文字列の比べ方で、NFC と NFD を同じとみなす）なので、
    /// ログが別の行にまとめた 2 つが `==` で等しくなりうる。
    public struct Entry: Sendable, Hashable {
        public var issue: JsonUIIssue
        /// 来た回数（1 以上）。
        public var count: Int

        /// `code@location: message`。2 回以上なら末尾に ` (×回数)` を付ける。
        public var line: String {
            count > 1 ? "\(issue.description) (×\(count))" : issue.description
        }
    }

    /// 行の数の既定の上限。
    public static let defaultCapacity = 200

    /// 行の数の上限（1 以上）。
    public let capacity: Int
    private let next: JsonUIIssueReporter?

    // 不変条件: 下の 4 つと `subscribers` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var stored: [Entry] = []
    /// 報告の中身ごとの、`stored` の中の位置（`offset` を引く前）。
    private var index: [Key: Int] = [:]
    private var offset = 0
    private var dropped = 0
    private var subscribers: [Int: AsyncStream<[Entry]>.Continuation] = [:]
    private var lastSubscriberID = 0

    /// `capacity` は 1 未満なら 1 にする。
    public init(capacity: Int = JsonUIIssueLog.defaultCapacity, forwardingTo next: JsonUIIssueReporter? = nil) {
        self.capacity = max(1, capacity)
        self.next = next
    }

    deinit {
        for continuation in subscribers.values { continuation.finish() }
    }

    /// 報告先に渡すもの。ログが捨てられた後に呼ばれても、`next` には渡す。
    public var reporter: JsonUIIssueReporter {
        { [weak self, next] issue in
            self?.record(issue)
            next?(issue)
        }
    }

    /// まとめた行（初めて来た順）。
    public var entries: [Entry] { lock.withLock { stored } }

    /// `capacity` を超えて捨てた行の数。
    public var droppedCount: Int { lock.withLock { dropped } }

    /// 購読している数（テスト用）。
    var subscriberCount: Int { lock.withLock { subscribers.count } }

    /// 各行の `line`。
    public var lines: [String] { entries.map(\.line) }

    /// 行を変わるたびに流します。今の行を最初に流します（溜まったら最新だけ）。
    public func updates() -> AsyncStream<[Entry]> {
        let (stream, continuation) = AsyncStream<[Entry]>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let id: Int = lock.withLock {
            lastSubscriberID += 1
            subscribers[lastSubscriberID] = continuation
            continuation.yield(stored)
            return lastSubscriberID
        }
        continuation.onTermination = { [weak self] _ in
            guard let self else { return }
            self.lock.withLock { _ = self.subscribers.removeValue(forKey: id) }
        }
        return stream
    }

    /// 行と数をすべて消す。
    public func clear() {
        lock.withLock {
            stored = []
            index = [:]
            offset = 0
            dropped = 0
            publish()
        }
    }

    private func record(_ issue: JsonUIIssue) {
        lock.withLock {
            let key = Key(issue)
            if let position = index[key] {
                stored[position - offset].count += 1
            } else {
                if stored.count >= capacity {
                    let oldest = stored.removeFirst()
                    index[Key(oldest.issue)] = nil
                    offset += 1
                    dropped += 1
                }
                index[key] = offset + stored.count
                stored.append(Entry(issue: issue, count: 1))
            }
            publish()
        }
    }

    /// 報告を比べる鍵。文字列は正規化せず、バイトの並びで比べる（`String` の `==` は NFC と NFD を同じとみなす）。
    private struct Key: Hashable {
        var code: String
        var location: [UInt8]
        var message: [UInt8]

        init(_ issue: JsonUIIssue) {
            code = issue.code.rawValue
            location = Array(issue.location.utf8)
            message = Array(issue.message.utf8)
        }
    }

    /// `lock` を持って呼ぶ。
    private func publish() {
        for continuation in subscribers.values { continuation.yield(stored) }
    }
}

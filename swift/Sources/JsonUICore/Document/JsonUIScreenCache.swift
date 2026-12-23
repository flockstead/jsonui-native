import Foundation

/// 画面のキャッシュから読んだもの。
public struct JsonUIScreenCacheEntry: Sendable, Hashable {
    /// ドキュメントの JSON（取得で得たもの）。
    public var document: JsonValue
    /// 書いた時刻。
    public var storedAt: Date

    public init(document: JsonValue, storedAt: Date) {
        self.document = document
        self.storedAt = storedAt
    }
}

/// 画面のドキュメントのキャッシュ（`docs/spec/screen-loading.md`）。アプリが実装します（ディスク・データベースなど）。
///
/// 鍵は `JsonUIScreenLoader` に渡したリクエストです。ログイン状態・言語などで中身が変わるなら、それもリクエストに入れるか、
/// キャッシュの側で鍵に足してください。1 つの `JsonUIScreenLoader` は、前の `write` が終わってから次の `write` を呼びます（呼んだ順に 1 つずつ）。`write` が戻らないと、その画面の後の書き込みは呼ばれないので、必ず戻るようにしてください（時間切れを付けるなど）。別の画面が同じリクエストを同時に書くこともあるので、ディスクなどに書くときは、遅れて終わった古い書き込みで新しいものを上書きしないようにしてください（呼んだ順に書くなど）。投げたエラーは報告（`screenLoadFailed`）に流し、読めなかったときはキャッシュが無いものとして続けます。
public protocol JsonUIScreenCache: Sendable {
    /// リクエストのドキュメントを読む。無ければ `nil`。
    func read(_ request: JsonValue) async throws -> JsonUIScreenCacheEntry?
    /// 取得したドキュメントを書く。
    func write(_ request: JsonValue, document: JsonValue) async throws
}

/// メモリに置くだけのキャッシュ（アプリを閉じると消える）。テストと、ディスクに残さなくてよい画面に。
public actor JsonUIMemoryScreenCache: JsonUIScreenCache {
    /// 鍵はリクエストの正準の JSON の UTF-8 のバイト列（コードポイントで分ける。`JsonValue` や `String` の鍵は正準等価な
    /// リクエストを 1 つにまとめてしまう。`-0` と `0` は同じ鍵。Kotlin と同じ。#546）。
    private var entries: [[UInt8]: JsonUIScreenCacheEntry] = [:]
    private let now: @Sendable () -> Date

    /// `now` は書いた時刻を決める時計（テストで差し替える）。
    public init(now: @escaping @Sendable () -> Date = { Date() }) {
        self.now = now
    }

    public func read(_ request: JsonValue) -> JsonUIScreenCacheEntry? {
        entries[Self.key(request)]
    }

    public func write(_ request: JsonValue, document: JsonValue) {
        entries[Self.key(request)] = JsonUIScreenCacheEntry(document: document, storedAt: now())
    }

    private static func key(_ request: JsonValue) -> [UInt8] {
        Array(request.canonicalJSON.utf8)
    }
}

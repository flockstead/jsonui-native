import Foundation

/// 画面ごとの値のツリー。ルートは `{ "state": …, "data": …, "env": … }` です。
///
/// 公開する操作は「読む・購読する・書く」の 3 つだけにしています。再描画の仕組み（iOS 16 の
/// `ObservableObject`、iOS 17 以降の Observation）は UI 層の中に閉じ込め、ここには出しません。
@MainActor
public final class SduiStore {
    /// JSON から書き換えられる名前空間。
    nonisolated public static let stateScope = "state"
    /// データソースの結果。データソースだけが書く。
    nonisolated public static let dataScope = "data"
    /// アプリが渡す読み取り専用の値。
    nonisolated public static let envScope = "env"
    /// ノードに書いたデータソースの結果（`nodeData.<owner>.<名前>`）。式からは直接見えず、
    /// `SduiDataScope` を通して `data.<名前>` として見える。
    nonisolated public static let nodeDataScope = "nodeData"

    private var root: JsonValue
    private let subscribers = SubscriberRegistry()
    private var batchDepth = 0
    private var pendingNotify = false

    public init(state: JsonValue = .object([:]), env: JsonValue = .object([:])) {
        root = .object([
            Self.stateScope: state,
            Self.dataScope: .object([:]),
            Self.envScope: env,
            Self.nodeDataScope: .object([:]),
        ])
    }

    /// パスの値を読みます。無ければ `null`。
    public func value(at path: JsonPath) -> JsonValue {
        root.value(at: path) ?? .null
    }

    /// パスの値を購読します。今の値を最初に流し、その後は値が変わったときだけ流します。
    /// 購読をやめる（`for await` を抜ける・`Task` を取り消す）と、Store からも外れます。
    public func values(at path: JsonPath) -> AsyncStream<JsonValue> {
        let (stream, continuation) = AsyncStream<JsonValue>.makeStream(bufferingPolicy: .bufferingNewest(1))
        let current = value(at: path)
        let id = subscribers.add(path: path, continuation: continuation, last: current)
        continuation.yield(current)
        continuation.onTermination = { [subscribers] _ in subscribers.remove(id) }
        return Self.distinct(stream)
    }

    /// 購読者が最後に受け取った値と同じ値を捨てた流れ。`notify` が比べるのは最後に `yield` した値なので、購読者が受け取る前に
    /// A → B → A と書くと、バッファ（最新の 1 つ）に残った A が、購読者の持っている A と同じでも流れてしまう（Kotlin の
    /// `StateFlow` + `distinctUntilChanged` は流さない）。受け取る側でもう一度比べて、両方で同じ約束にする。
    private static func distinct(_ stream: AsyncStream<JsonValue>) -> AsyncStream<JsonValue> {
        let state = DistinctValues(stream.makeAsyncIterator())
        return AsyncStream(unfolding: { await state.next() })
    }

    deinit {
        // Store が無くなったら購読も終える（`for await` が抜けられるように）。
        subscribers.finishAll()
    }

    /// `state` の下に書きます。`state` 以外（`data`・`env`）への書き込みはエラーです。
    public func set(_ value: JsonValue, at path: JsonPath) throws {
        guard path.segments.first == Self.stateScope else {
            throw SduiStoreError.readOnly(path)
        }
        try write(value, at: path)
    }

    /// アプリが `env` を差し替えます。
    public func updateEnv(_ env: JsonValue) {
        // ルートの直下は必ずオブジェクトなので失敗しない。
        try? write(env, at: JsonPath([Self.envScope]))
    }

    /// `body` の中の書き込みをまとめ、購読者への通知を最後の 1 回にします（ランタイム専用）。
    package func batch<T>(_ body: () throws -> T) rethrows -> T {
        batchDepth += 1
        defer {
            batchDepth -= 1
            if batchDepth == 0, pendingNotify {
                pendingNotify = false
                notify()
            }
        }
        return try body()
    }

    /// データソースの結果を書きます（ランタイム専用）。`owner` があればノードの `data`（`nodeData.<owner>.<名前>`）に書く。
    func setData(_ value: JsonValue, for source: String, owner: String? = nil) {
        let path = owner.map { JsonPath([Self.nodeDataScope, $0, source]) } ?? JsonPath([Self.dataScope, source])
        // ルートの直下は必ずオブジェクトで、途中が無ければ作って進むので失敗しない。
        try? write(value, at: path)
    }

    private func write(_ value: JsonValue, at path: JsonPath) throws {
        root = try root.setting(value, at: path)
        if batchDepth > 0 {
            pendingNotify = true
        } else {
            notify()
        }
    }

    private func notify() {
        for (id, subscriber) in subscribers.snapshot() {
            let current = value(at: subscriber.path)
            if !current.strictlyEquals(subscriber.last) {
                subscribers.setLast(current, for: id)
                subscriber.continuation.yield(current)
            }
        }
    }

    /// 式の評価に使うスコープ（`state` / `data` / `env` のその時点の値）。
    /// レンダラ（`SduiNative`）が props を評価するために公開しています。
    /// `data` を持つノードの子孫では、`data` にそのノードの範囲（`SduiDataScope`）を渡します（内側の名前が優先）。
    /// `strings` は `t(key, 値…)` が引く文言の表（16 節）。
    public func scope(
        functions: SduiFunctions = SduiFunctions(),
        data: SduiDataScope = SduiDataScope(),
        strings: SduiStrings = SduiStrings()
    ) -> SduiScope {
        SduiScope(
            values: [
                Self.stateScope: value(at: JsonPath([Self.stateScope])),
                Self.dataScope: data.overlay(value(at: JsonPath([Self.dataScope])), in: self),
                Self.envScope: value(at: JsonPath([Self.envScope])),
            ],
            functions: functions,
            strings: strings
        )
    }
}

public enum SduiStoreError: Error, Sendable, Equatable, CustomStringConvertible {
    /// `state` 以外への書き込み。
    case readOnly(JsonPath)

    /// 報告に入れる説明（Kotlin の `SduiStoreException` と同じ文言）。
    public var description: String {
        switch self {
        case let .readOnly(path): return "'\(path)' is read-only"
        }
    }
}

/// 購読者の表。`deinit`（main actor の外で走る）と `onTermination` からも触るので、ロックで守った参照型にする。
private final class SubscriberRegistry: @unchecked Sendable {
    struct Subscriber {
        let path: JsonPath
        let continuation: AsyncStream<JsonValue>.Continuation
        var last: JsonValue
    }

    private let lock = NSLock()
    private var entries: [Int: Subscriber] = [:]
    private var nextID = 0

    func add(path: JsonPath, continuation: AsyncStream<JsonValue>.Continuation, last: JsonValue) -> Int {
        lock.lock()
        defer { lock.unlock() }
        let id = nextID
        nextID += 1
        entries[id] = Subscriber(path: path, continuation: continuation, last: last)
        return id
    }

    func remove(_ id: Int) {
        lock.lock()
        defer { lock.unlock() }
        entries[id] = nil
    }

    func snapshot() -> [Int: Subscriber] {
        lock.lock()
        defer { lock.unlock() }
        return entries
    }

    func setLast(_ value: JsonValue, for id: Int) {
        lock.lock()
        defer { lock.unlock() }
        entries[id]?.last = value
    }

    func finishAll() {
        lock.lock()
        let all = entries.values
        entries.removeAll()
        lock.unlock()
        // finish は onTermination（remove）を呼ぶので、ロックの外で呼ぶ。
        for s in all { s.continuation.finish() }
    }
}

/// `SduiStore.distinct` の、元の流れの読み手と、最後に渡した値。
///
/// 不変条件: `AsyncStream(unfolding:)` の `next` は、1 つの購読者（`for await`）から 1 回ずつ順に呼ばれる
/// （`AsyncStream` は複数の購読者で読むものではない）。同時に触られないので、鍵を持たない。
private final class DistinctValues: @unchecked Sendable {
    private var iterator: AsyncStream<JsonValue>.Iterator
    private var delivered: JsonValue?

    init(_ iterator: AsyncStream<JsonValue>.Iterator) {
        self.iterator = iterator
    }

    func next() async -> JsonValue? {
        while let value = await iterator.next() {
            if let delivered, delivered.strictlyEquals(value) { continue }
            delivered = value
            return value
        }
        return nil
    }
}

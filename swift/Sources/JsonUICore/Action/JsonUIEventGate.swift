/// 同じイベントが続けて来たときに、アクション列の実行をどうするかを決めます（`concurrency`・`debounceMs`）。
///
/// 時刻を受け取って指示を返すだけの純粋な型で、タイマーも `Task` も持ちません。レンダラはイベントが来たら
/// `trigger`、実行が終わったら `finished`、予約した時刻になったら `tick` を呼び、返った指示どおりに
/// 実行を始める・取り消す・タイマーを予約します。決まりは `docs/spec/schema-v1.md` の 10 節と、
/// 共有の表 `schema/samples/events/` にあります。
///
/// - 時刻は単調な時計（`ContinuousClock` など）のミリ秒で、`trigger` と `tick` に同じ時計を使ってください。
/// - 状態を持つので、イベントごとに 1 つを持ち続け、コピーを書き換えないでください。メインスレッドから呼びます。
/// - 画面の JSON が差し替わって設定が変わったら、前のゲートで実行中のものを取り消してから作り直してください。
public struct JsonUIEventGate: Sendable {
    /// レンダラへの指示。
    public enum Effect: Sendable, Hashable {
        /// 番号 `id` の実行を始める。
        case start(id: Int)
        /// 番号 `id` の実行を取り消す。
        case cancel(id: Int)
        /// この時刻（ミリ秒）に `tick` を呼ぶ。前に予約したものは捨ててよい（呼ばれても何もしない）。
        case schedule(at: Int)
    }

    public let concurrency: JsonUIConcurrency
    /// 0 以下なら debounce しない。
    public let debounceMs: Int

    private var running: Int?
    private var deadline: Int?
    private var lastID = 0

    /// 実行中の列か、debounce で待っているイベントがあるか。引っ張って更新（`onRefresh`）のインジケータを
    /// 出し続けるかの判定に使う（仕様 14.1 節）。
    public var isBusy: Bool { running != nil || deadline != nil }

    /// 直前の `trigger`・`tick` で、前の列がまだ走っていたので入力を捨てたか（`concurrency` が `drop`）。
    /// `debounceMs` があると捨てるのは期限の `tick` なので、`onEndReached` の見直し（仕様 14.1 節）はこれで見分ける。
    /// `finished` では変わらない。
    public private(set) var droppedLast = false

    public init(concurrency: JsonUIConcurrency = .drop, debounceMs: Int? = nil) {
        self.concurrency = concurrency
        self.debounceMs = max(debounceMs ?? 0, 0)
    }

    /// アクション列に書かれた設定で作ります。
    public init(for list: JsonUIActionList) {
        self.init(concurrency: list.concurrency, debounceMs: list.debounceMs)
    }

    /// イベントが来た。
    public mutating func trigger(now: Int) -> [Effect] {
        droppedLast = false
        if debounceMs > 0 {
            // 時刻はアプリが渡す値なので、足して溢れたら最大値に丸める（落とさない）。
            let (sum, overflow) = now.addingReportingOverflow(debounceMs)
            let at = overflow ? Int.max : sum
            deadline = at
            return [.schedule(at: at)]
        }
        return fire()
    }

    /// 予約した時刻になった。待っているイベントがあり、その期限を過ぎていれば実行する。
    /// 期限より前なら、同じ期限をもう一度予約する（タイマーが早く起きてもイベントを失わない）。
    public mutating func tick(now: Int) -> [Effect] {
        droppedLast = false
        guard let d = deadline else { return [] }
        guard now >= d else { return [.schedule(at: d)] }
        deadline = nil
        return fire()
    }

    /// 番号 `id` の実行が終わった（成功・失敗・取り消しを問わない）。
    public mutating func finished(id: Int) -> [Effect] {
        if running == id { running = nil }
        return []
    }

    private mutating func fire() -> [Effect] {
        var effects: [Effect] = []
        if let current = running {
            switch concurrency {
            case .drop:
                droppedLast = true
                return []
            case .replace:
                effects.append(.cancel(id: current))
            }
        }
        lastID += 1
        running = lastID
        effects.append(.start(id: lastID))
        return effects
    }
}

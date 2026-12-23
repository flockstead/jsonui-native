/// ノードの締め切り（`expiresAt`）に達したときに 1 回だけ走るイベント `onExpire` の判定（仕様 1.1 節「締め切りのイベント」）。
///
/// - 判定に使う今の時刻は `env.now`（ライブラリが秒の切れ目ごとに進める値か、アプリが入れた値）だけ。端末の時計は読まない。
/// - `env.now ≥ 締め切り` なら走る（ちょうど同じ時刻でも走る）。越えた瞬間ではなく「達しているか」で決めるので、
///   開いた時点ですでに過ぎていても、裏から戻ったときも、最初の判定で走る。
/// - 1 回だけにするため、判定が返す ``Mark``（走った締め切りと、前に判定した `expiresAt` の値）をレンダラが画面の側に
///   覚えて、次の判定に渡す。同じ締め切りではもう走らず、締め切りの値が変われば、新しい値でもう一度 1 回走れる。
///   ただし走ったときと同じ `env.now` の間は、別の締め切りでも走らず、`env.now` が進んでから走る（`onExpire` が
///   `expiresAt` を過ぎた別の時刻に書き換えても、同じ時刻の間に走り続けない）。
/// - 読めない `expiresAt` は、値が前の判定と変わったときだけ報告する（`env.now` が進むたびには報告しない）。
///
/// レンダラは、`expiresAt` と `onExpire` のあるノードを描いている間、`env.now` か `expiresAt` の値が変わるたびに
/// ``decide(expiresAt:now:mark:location:report:)`` を呼び、返った ``Decision/mark`` を覚え、``Decision/fires`` なら
/// `onExpire` の列を実行する。覚える単位はノードの場所と、囲む `list` / `grid` の項目のキー
/// （`JsonUIDataScope.owner(location:itemKeys:)`。連打の扱いのゲートと同じ）（Kotlin の `JsonUIExpiry` と同じ）。
public enum JsonUIExpiry {
    /// ノードの締め切りのキー（報告の場所 `<ノード>.expiresAt` に使う）。
    public static let key = "expiresAt"
    /// 締め切りに達したときのイベント。
    public static let event = "onExpire"

    /// 1 つのノード（項目）について、画面が判定の間に覚えるもの。作るのは ``decide(expiresAt:now:mark:location:report:)`` だけ。
    public struct Mark: Sendable, Hashable {
        /// 最後に `onExpire` を走らせた締め切り（エポックからのミリ秒）。まだ走っていなければ `nil`。
        public let fired: Double?
        /// 前の判定で渡された `expiresAt` の値（同じ読めない値を繰り返し報告しないため。比べ方は式の `==`）。
        let checked: JsonValue
        /// 最後に `onExpire` を走らせたときの `env.now`。同じ `env.now` の間はもう走らせない（`onExpire` が `expiresAt` を
        /// 過ぎた別の時刻に書き換え続けても、`env.now` が進むまで止まる）。
        let at: Double?

        init(fired: Double?, checked: JsonValue, at: Double?) {
            self.fired = fired
            self.checked = checked
            self.at = at
        }
    }

    /// 判定の結果。
    public struct Decision: Sendable, Hashable {
        /// `onExpire` を今走らせるか。
        public let fires: Bool
        /// 次の判定に渡す ``Mark``。
        public let mark: Mark

        init(fires: Bool, mark: Mark) {
            self.fires = fires
            self.mark = mark
        }
    }

    /// `expiresAt` を評価した値から締め切り（エポックからのミリ秒）を読む。読み方は式の `timestamp(値)` と同じで、
    /// 数値（有限で絶対値が 10^15 以下）か、時差の付いた日時の文字列。`null` は締め切りが無い（報告しない）。
    /// それ以外（読めない文字列・bool・配列など）は、`report` が真なら `invalidProp` を `location`（`<ノード>.expiresAt`）に報告して `nil`。
    static func deadline(_ value: JsonValue, location: String, report: JsonUIIssueReporter?) -> Double? {
        if value == .null { return nil }
        if let ms = JsonUITimeFunctions.millis(value) { return ms }
        report?(JsonUIIssue(.invalidProp, at: location, "expiresAt must be epoch milliseconds or a date-time with an offset"))
        return nil
    }

    /// `onExpire` を今走らせるか。
    ///
    /// - `expiresAt`: ノードの `expiresAt` を評価した値。読めなければ走らせず、`mark` の値と違うときだけ報告する。
    /// - `now`: 式から見える `env.now`。有限の数値でなければ（`null` など）走らせない（報告しない）。
    /// - `mark`: このノードの前の判定が返した ``Mark``（最初は `nil`）。走った締め切りが今の締め切りと同じか、走ったときの `env.now` が今と同じなら走らせない。
    public static func decide(
        expiresAt: JsonValue, now: JsonValue, mark: Mark?, location: String, report: JsonUIIssueReporter?
    ) -> Decision {
        let fired = mark?.fired
        let unchanged = Decision(fires: false, mark: Mark(fired: fired, checked: expiresAt, at: mark?.at))
        let repeated = mark?.checked.strictlyEquals(expiresAt) ?? false
        guard let deadline = deadline(expiresAt, location: location, report: repeated ? nil : report) else { return unchanged }
        guard case let .number(time) = now, time.isFinite, time >= deadline, fired != deadline else { return unchanged }
        // 同じ env.now でもう走っていれば、env.now が進むまで待つ（onExpire が締め切りを書き換えて走り続けないため）。
        guard mark?.at != time else { return unchanged }
        return Decision(fires: true, mark: Mark(fired: deadline, checked: expiresAt, at: time))
    }

    /// `node` が締め切りのイベントを持つか: `expiresAt` を書き、`onExpire` の列が空でないとき。持つノードは、描いている間
    /// `env.now` が進むたびに判定し直すので、`env.now` を読むノードとみなす（``JsonUINowClock/reads(node:)``）。
    public static func watches(_ node: JsonUINode) -> Bool {
        node.expiresAt != nil && !(node.events[event]?.isEmpty ?? true)
    }

    /// 画面のドキュメントの JSON のオブジェクトが、締め切りのイベントを持つノードか（``JsonUINowClock/reads(_:)`` が見る）。
    /// パースしたノードの ``watches(_:)`` と同じ答え: `type` が部品の使い方（`@component/`）でない文字列で、`expiresAt` が
    /// `null` でなく、`onExpire` をアクション列として読んで空でないとき（読むときの報告は捨てる。パースのときに報告する）。
    static func watches(json fields: [String: JsonValue]) -> Bool {
        guard let type = fields.exactValue(forKey: "type")?.stringValue, !type.hasPrefix(JsonUIComponentTable.prefix),
              let expiresAt = fields.exactValue(forKey: key), expiresAt != .null,
              let actions = fields.exactValue(forKey: event), actions != .null
        else { return false }
        var ignored: [JsonUIIssue] = []
        return !JsonUIActionList.parse(actions, location: event, issues: &ignored).isEmpty
    }
}

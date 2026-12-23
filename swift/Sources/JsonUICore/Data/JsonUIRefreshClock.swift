/// `refreshInterval`（11.3 節）の時を測る時計。`JsonUIDataSources` が使う（テストでは差し替える）。
protocol JsonUIRefreshClock: Sendable {
    /// 今の時刻（秒）。戻らない時計で測る（端末の時刻を変えても変わらない）。端末が眠っている間は進めない（Android の uptime と同じ）。
    @MainActor func now() -> Double
    /// `seconds` 秒待つ。取り消されたら `CancellationError` で抜ける。
    @MainActor func sleep(_ seconds: Double) async throws
}

/// 端末の戻らない時計（`SuspendingClock`）。
struct JsonUISystemRefreshClock: JsonUIRefreshClock {
    private let origin = SuspendingClock.now

    func now() -> Double {
        let elapsed = origin.duration(to: SuspendingClock.now).components
        return Double(elapsed.seconds) + Double(elapsed.attoseconds) / 1e18
    }

    func sleep(_ seconds: Double) async throws {
        try await Task.sleep(for: .seconds(max(seconds, 0)), clock: .suspending)
    }
}

/// アプリのハンドラが返す、アクションの結果。
public enum JsonUIActionResult: Sendable, Hashable {
    /// 処理した。続くアクションに進む。値を読むのは `alert`（選ばれたボタンの番号。ボタンを選ばずに閉じたら `null`）と
    /// `custom`（`onSuccess` の中の `result`）だけで、ほかのアクションでは値を読まない。
    case handled(JsonValue = .null)
    /// 失敗した。アクション列はそこで止まる（`finally` は実行する）。`custom` なら、止まる前に `onFailure` を実行する
    /// （`result.error.message` と `result.error.data` で読める）。エラーは今は報告しない（アプリが自分で知っている失敗のため）。
    case failed(JsonUIError)
    /// 処理しなかった。ライブラリは `actionNotHandled` を報告して、続くアクションに進む。
    case notHandled
}

/// アプリが返す・投げるエラー。`request`・`custom` の `onFailure` では `result.error.message` と `result.error.data` で読めます。
public struct JsonUIError: Error, Sendable, Hashable, CustomStringConvertible {
    /// 人が読むための説明。
    public var message: String
    /// JSON に渡したい付随の値（エラーコードなど）。
    public var data: JsonValue

    public init(_ message: String, data: JsonValue = .null) {
        self.message = message
        self.data = data
    }

    public var description: String { message }
}

/// `navigate`・`openURL`・`back`・`track`・`alert`・`toast`・`share`・`copy`・`haptic`・`openSettings`・`requestReview`・`custom` と、
/// ライブラリが知らないアクションを処理する、アプリの実装。
///
/// `share`・`copy`・`haptic`・`openSettings`・`requestReview` は、ハンドラが `.notHandled` を返すと、ライブラリの画面（`JsonUIView`）が
/// OS の標準で処理します（共有シート・クリップボード・触覚・このアプリの設定画面・レビュー依頼）。アプリの出し方にしたいときだけ
/// 処理してください。
///
/// `alert` はダイアログを出し、利用者がボタンを選ぶまで待ってから、その番号（0 から）を `.handled(.number(i))` で返します。
/// ボタンの `onTap` はランナーが実行するので、ハンドラは実行しません。`custom` の `onSuccess`・`onFailure` も同じで、
/// ハンドラは `.handled(値)`・`.failed(エラー)` を返すだけです。
///
/// 渡すアクションのパラメータは、`${}` を評価し終えた値です。関心のないアクションには `.notHandled` を返してください。
public protocol JsonUIActionHandler: Sendable {
    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult
}

/// リクエストを実際に送る、アプリの実装。ライブラリは HTTP を叩かず、リクエストの記述（JSON）をそのまま渡します。
///
/// 失敗は `throw` で伝えます。`JsonUIError` を投げると、`message` と `data` が JSON から読めます。
///
/// 1 回きりの取得なら `fetch` だけを書きます。アプリのキャッシュを購読できるなら `values` も書き、
/// キャッシュが更新されるたびに新しい値を流します（`data.<名前>.value` がそのたびに変わる）。
/// データソースは、`values` が列を返せばそれを読み、`nil`（既定）なら `fetch` を 1 回呼びます。
public protocol JsonUIDataFetcher: Sendable {
    /// 1 回きりの取得。
    func fetch(_ request: JsonValue) async throws -> JsonValue
    /// 購読型の取得（設計書 7.6 節）。購読しないリクエストには `nil` を返します（既定）。
    ///
    /// データソースが消える・取得し直すときは、列の読み手が取り消されます。`onTermination` で購読を外してください
    /// （どのスレッドからも呼ばれうるので、待たずに戻ってください）。キャッシュの購読なら、溜まりすぎないよう
    /// `bufferingPolicy: .bufferingNewest(1)` で作るのがおすすめです。値を 1 つも流さずに終えると、
    /// データソースは `no value` の失敗になります。
    func values(_ request: JsonValue) -> AsyncThrowingStream<JsonValue, any Error>?
}

extension JsonUIDataFetcher {
    /// 購読しない（`fetch` を 1 回呼ぶ）。
    public func values(_ request: JsonValue) -> AsyncThrowingStream<JsonValue, any Error>? {
        nil
    }
}

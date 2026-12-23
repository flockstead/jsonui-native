/// パース・評価の途中で見つかった問題。
///
/// JsonUI は不正な JSON・式でもクラッシュせず、既定値で続けたうえでこの形で報告します。
/// `code` と `location` は Kotlin 側と同じ文字列になります（共有のテスト表で比べます）。
public struct JsonUIIssue: Sendable, Hashable, CustomStringConvertible {
    /// 報告の種類。同じスキーマの版の中でも増える（仕様 17 節）ので、`switch` では `default` で受ける。
    public enum Code: String, Sendable, CaseIterable {
        /// `version` が整数でない。
        case invalidVersion
        /// このライブラリが知らない新しい `version`。読める範囲で読む。
        case unsupportedVersion
        /// `state` がオブジェクトでない。
        case invalidState
        /// ノードの形が不正（`type` が無い、`children` が配列でない など）。読み飛ばす。
        case invalidNode
        /// `props` の値が読めない（スタイルの色・長さの誤り など）。指定が無いものとして描く。
        case invalidProp
        /// テーマ（`JsonUITheme(json:)`）の値が読めない。その値は無いものとして扱う。
        case invalidTheme
        /// アクションの形が不正（必須のパラメータが無い など）。読み飛ばす。
        case invalidAction
        /// データソースの宣言が不正。読み飛ばす。
        case invalidDataSource
        /// 画面ドキュメントの `navigation` の値が不正。その値は既定値にし、読めないボタンは読み飛ばす（1.4 節）。
        case invalidNavigation
        /// アプリの骨格のドキュメント（``JsonUIAppDocument``。18 節）の値が不正。そのタブ・値を読み飛ばす。
        case invalidApp
        /// 式の構文エラー。式は `null` になる。
        case expressionSyntax
        /// 式が長すぎる。式は `null` になる。
        case expressionTooLong
        /// 式の入れ子が深すぎる。式は `null` になる。
        case expressionTooDeep
        /// 登録されていない関数の呼び出し。結果は `null`。
        case unknownFunction
        /// 評価のステップ数（`matches` の照合の仕事量を含む）の上限を超えた。結果は `null`。
        case evaluationStepLimit
        /// `matches` のパターンが文法に合わない、または上限を超える。結果は `null`。
        case invalidPattern
        /// `t(key, 値…)` のキーが文言の表に無い（結果は `null`）、または文言の `{番号}` に当たる引数が無い（空文字にする）。
        case missingString
        /// アプリが登録した関数が失敗した（Kotlin で例外を投げた）。結果は `null`。Swift の関数は投げないので出ない。
        case functionFailed
        /// `call` の名前がドキュメントの `actions` に無い。何もせず次へ進む。
        case unknownAction
        /// アクションを処理するもの（アプリのハンドラ・Fetcher・データソース）が無い、または処理しなかった。
        case actionNotHandled
        /// アクションを実行できなかった（`setState` で書けないパス など）。アクション列はそこで止まる。
        case actionFailed
        /// `call` の入れ子、または 1 回の実行のアクションの数が上限を超えた。アクション列はそこで止まる。
        case actionLimit
        /// データソースを読めなかった（Fetcher が無い、`JsonUIError` 以外の失敗）。`data.<名前>.status` は `error`。
        case dataSourceFailed
        /// 画面のドキュメントを読めなかった（`JsonUIScreenLoader`。キャッシュの読み書きの失敗、`JsonUIError` 以外の取得の失敗、
        /// パースできないドキュメント）。出せるもの（キャッシュ・フォールバック）があれば出し続ける。
        case screenLoadFailed
        /// 動画を再生できなかった（アプリの動画のプロバイダが知らせた取得・再生の失敗。仕様 13 節）。`poster` を出し続ける。
        case mediaFailed
    }

    public let code: Code
    /// 問題のある場所。ドキュメントの中のパス（`body.children.0.onTap`）。
    public let location: String
    /// 人が読むための説明。テストでは比べない。
    public let message: String

    public init(_ code: Code, at location: String, _ message: String) {
        self.code = code
        self.location = location
        self.message = message
    }

    /// `code@location` の形。共有のテスト表はこの形で期待値を書く。
    public var key: String { "\(code.rawValue)@\(location)" }

    public var description: String { "\(key): \(message)" }
}

/// 問題の報告先。
public typealias JsonUIIssueReporter = @Sendable (JsonUIIssue) -> Void

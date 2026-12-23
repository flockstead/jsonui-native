package io.github.flockstead.jsonui.core

/**
 * パース・評価の途中で見つかった問題。
 *
 * JsonUI は不正な JSON・式でもクラッシュせず、既定値で続けたうえでこの形で報告します。
 * [code] と [location] は Swift 側と同じ文字列になります（共有のテスト表で比べます）。
 */
public data class JsonUIIssue(
    val code: Code,
    /** 問題のある場所。ドキュメントの中のパス（`body.children.0.onTap`）。 */
    val location: String,
    /** 人が読むための説明。テストでは比べない。 */
    val message: String,
) {
    /** 報告の種類。同じスキーマの版の中でも増える（仕様 17 節）ので、`when` では `else` で受ける。 */
    public enum class Code(
        public val rawValue: String,
    ) {
        /** `version` が整数でない。 */
        INVALID_VERSION("invalidVersion"),

        /** このライブラリが知らない新しい `version`。読める範囲で読む。 */
        UNSUPPORTED_VERSION("unsupportedVersion"),

        /** `state` がオブジェクトでない。 */
        INVALID_STATE("invalidState"),

        /** ノードの形が不正。読み飛ばす。 */
        INVALID_NODE("invalidNode"),

        /** `props` の値が読めない（スタイルの色・長さの誤り など）。指定が無いものとして描く。 */
        INVALID_PROP("invalidProp"),

        /** テーマ（[io.github.flockstead.jsonui.core.style.JsonUITheme.parse]）の値が読めない。その値は無いものとして扱う。 */
        INVALID_THEME("invalidTheme"),

        /** アクションの形が不正。読み飛ばす。 */
        INVALID_ACTION("invalidAction"),

        /** データソースの宣言が不正。読み飛ばす。 */
        INVALID_DATA_SOURCE("invalidDataSource"),

        /** 画面ドキュメントの `navigation` の値が不正。その値は既定値にし、読めないボタンは読み飛ばす（1.4 節）。 */
        INVALID_NAVIGATION("invalidNavigation"),

        /** アプリの骨格のドキュメント（[io.github.flockstead.jsonui.core.document.JsonUIAppDocument]。18 節）の値が不正。そのタブ・値を読み飛ばす。 */
        INVALID_APP("invalidApp"),

        /** 式の構文エラー。式は `null` になる。 */
        EXPRESSION_SYNTAX("expressionSyntax"),

        /** 式が長すぎる。式は `null` になる。 */
        EXPRESSION_TOO_LONG("expressionTooLong"),

        /** 式の入れ子が深すぎる。式は `null` になる。 */
        EXPRESSION_TOO_DEEP("expressionTooDeep"),

        /** 登録されていない関数の呼び出し。結果は `null`。 */
        UNKNOWN_FUNCTION("unknownFunction"),

        /** 評価のステップ数（`matches` の照合の仕事量を含む）の上限を超えた。結果は `null`。 */
        EVALUATION_STEP_LIMIT("evaluationStepLimit"),

        /** `matches` のパターンが文法に合わない、または上限を超える。結果は `null`。 */
        INVALID_PATTERN("invalidPattern"),

        /** `t(key, 値…)` のキーが文言の表に無い（結果は `null`）、または文言の `{番号}` に当たる引数が無い（空文字にする）。 */
        MISSING_STRING("missingString"),

        /** アプリが登録した関数が例外を投げた。結果は `null`。 */
        FUNCTION_FAILED("functionFailed"),

        /** `call` の名前がドキュメントの `actions` に無い。何もせず次へ進む。 */
        UNKNOWN_ACTION("unknownAction"),

        /** アクションを処理するもの（アプリのハンドラ・Fetcher・データソース）が無い、または処理しなかった。 */
        ACTION_NOT_HANDLED("actionNotHandled"),

        /** アクションを実行できなかった（`setState` で書けないパス など）。アクション列はそこで止まる。 */
        ACTION_FAILED("actionFailed"),

        /** `call` の入れ子、または 1 回の実行のアクションの数が上限を超えた。アクション列はそこで止まる。 */
        ACTION_LIMIT("actionLimit"),

        /** データソースを読めなかった（Fetcher が無い、`JsonUIError` 以外の失敗）。`data.<名前>.status` は `error`。 */
        DATA_SOURCE_FAILED("dataSourceFailed"),

        /**
         * 画面のドキュメントを読めなかった（[io.github.flockstead.jsonui.core.document.JsonUIScreenLoader]。キャッシュの読み書きの失敗、
         * [io.github.flockstead.jsonui.core.action.JsonUIError] 以外の取得の失敗、パースできないドキュメント）。出せるもの（キャッシュ・フォールバック）があれば出し続ける。
         */
        SCREEN_LOAD_FAILED("screenLoadFailed"),

        /** 動画を再生できなかった（アプリの動画のプロバイダが知らせた取得・再生の失敗。仕様 13 節）。`poster` を出し続ける。 */
        MEDIA_FAILED("mediaFailed"),
    }

    /** `code@location` の形。共有のテスト表はこの形で期待値を書く。 */
    public val key: String get() = "${code.rawValue}@$location"

    override fun toString(): String = "$key: $message"
}

/** 問題の報告先。 */
public typealias JsonUIIssueReporter = (JsonUIIssue) -> Unit

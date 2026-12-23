package io.github.flockstead.jsonui.core.testing

/**
 * 画面ドキュメントのユニットテストの 1 つの失敗（仕様 `docs/spec/screen-tests.md`）。
 *
 * @property step 失敗した手順の番号（`steps` の添字。テストそのもの・`given` の誤りは -1）。
 * @property check 何の確かめか。
 * @property target 確かめた先（`state` は `state.` から始まるパス、`visible`・`hidden`・`text` はノードの `id`、手順の失敗は指したノードの `id`、ほかは空）。
 * @property message 人が読む説明。両実装で同じ文言は約束しない。
 */
public data class JsonUIScreenTestFailure(
    val step: Int,
    val check: Check,
    val target: String,
    val message: String,
) {
    /** 何の確かめか。`step` は手順そのもの（書き方の誤り・押せないノードなど）、ほかは `expect` のキー。 */
    public enum class Check(
        /** JSON での書き方。 */
        public val rawValue: String,
    ) {
        /** 手順そのもの。 */
        STEP("step"),

        /** `expect.state`。 */
        STATE("state"),

        /** `expect.visible`。 */
        VISIBLE("visible"),

        /** `expect.hidden`。 */
        HIDDEN("hidden"),

        /** `expect.enabled`。 */
        ENABLED("enabled"),

        /** `expect.disabled`。 */
        DISABLED("disabled"),

        /** `expect.text`。 */
        TEXT("text"),

        /** `expect.props`。 */
        PROPS("props"),

        /** `expect.actions`。 */
        ACTIONS("actions"),

        /** `expect.requests`。 */
        REQUESTS("requests"),

        /** `expect.issues`。 */
        ISSUES("issues"),
    }
}

/** 画面ドキュメントのユニットテストの結果。[failures] が空なら通った。 */
public data class JsonUIScreenTestResult(
    val name: String?,
    val failures: List<JsonUIScreenTestFailure>,
) {
    public val passed: Boolean get() = failures.isEmpty()
}

/** 失敗を足す（何の確かめか・確かめた先・説明）。 */
internal typealias ScreenTestFail = (check: JsonUIScreenTestFailure.Check, target: String, message: String) -> Unit

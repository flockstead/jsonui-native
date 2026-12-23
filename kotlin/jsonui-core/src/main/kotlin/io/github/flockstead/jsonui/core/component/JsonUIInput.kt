package io.github.flockstead.jsonui.core.component

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionRunner
import io.github.flockstead.jsonui.core.style.PropReader

/** キーボードの種類（13.1 節）。 */
public enum class JsonUIKeyboard(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    TEXT("text"),
    EMAIL("email"),
    NUMBER("number"),
    DECIMAL("decimal"),
    PHONE("phone"),
    URL("url"),
}

/** キーボードの確定キーの種類（`textField` の `submitLabel`）。iOS の `UIReturnKeyType`、Android の `ImeAction` に対応づける（13.1 節）。 */
public enum class JsonUISubmitLabel(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    DONE("done"),
    NEXT("next"),
    SEND("send"),
    SEARCH("search"),
    GO("go"),
}

/** 自動の大文字化の種類（`textField` の `autocapitalize`）。iOS の `UITextAutocapitalizationType`、Android の `KeyboardCapitalization` に対応づける（13.1 節）。 */
public enum class JsonUIAutocapitalize(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    NONE("none"),
    WORDS("words"),
    SENTENCES("sentences"),
    CHARACTERS("characters"),
}

/** 自動入力の種類。iOS の `UITextContentType`、Android の autofill のヒントに対応づける（13.1 節）。 */
public enum class JsonUIContentType(
    /** JSON での書き方。 */
    public val rawValue: String,
) {
    NAME("name"),
    GIVEN_NAME("givenName"),
    FAMILY_NAME("familyName"),
    EMAIL("email"),
    USERNAME("username"),
    PASSWORD("password"),
    NEW_PASSWORD("newPassword"),
    ONE_TIME_CODE("oneTimeCode"),
    PHONE("phone"),
    POSTAL_CODE("postalCode"),
    ADDRESS_LINE1("addressLine1"),
    ADDRESS_LINE2("addressLine2"),
    CITY("city"),
    REGION("region"),
    COUNTRY("country"),
    CREDIT_CARD_NUMBER("creditCardNumber"),
}

/**
 * `textField` の `minRows`・`maxRows`（1〜100 の整数。既定は 1 と `minRows`）。`maxRows` が `minRows` より小さければ `maxRows` に報告して
 * `minRows` にする。[secure] なら 1 行にし、2 以上を書いていれば報告する。
 */
internal fun PropReader.textRows(secure: Boolean): Pair<Int, Int> {
    val cap = JsonUIComponent.TextField.MAX_ROWS_CAP

    fun parse(v: JsonValue): Int? = v.numberValue?.takeIf { it >= 1 && it <= cap && it == kotlin.math.truncate(it) }?.toInt()
    val lower = read("minRows", "an integer from 1 to $cap", ::parse)
    val upper = read("maxRows", "an integer from 1 to $cap", ::parse)
    if (secure) {
        for ((key, n) in listOf("minRows" to lower, "maxRows" to upper)) {
            if ((n ?: 1) > 1) reportAt(key, "a secure field has one line")
        }
        return 1 to 1
    }
    val min = lower ?: 1
    if (upper != null && upper < min) {
        reportAt("maxRows", "expected an integer not less than minRows")
        return min to min
    }
    return min to (upper ?: min)
}

/** 入力部品・スクロールが書く `state` の下のパスの読み方の説明（報告の文言）。 */
internal const val STATE_PATH_EXPECTATION: String =
    "a dot-separated path under state (at most ${JsonUIActionRunner.MAX_STATE_PATH_SEGMENTS} segments)"

/**
 * 入力部品の `bind`・`scrollState`・検索欄の `bind` のパス（`state.` を省いた形）を読みます。
 * 区切りが `setState` と同じ上限（256）を超えるものは読まない（書くたびに `state` がパスの深さまで入れ子になり、
 * 書き込み・比べ・保存の再帰がスタックを使い切るため）。
 */
internal fun parseStatePath(text: String): JsonPath? =
    JsonPath.parse(text)?.takeIf { it.segments.size <= JsonUIActionRunner.MAX_STATE_PATH_SEGMENTS }

/** `bind`（`state` の下のパス。`state.` は書かない）。無い・`null`・読めないときは報告して `null`。 */
internal fun PropReader.bind(): JsonPath? {
    val path = read("bind", STATE_PATH_EXPECTATION) { v -> v.stringValue?.let(::parseStatePath) }
    if (path == null && (props["bind"]?.isNull ?: true)) reportAt("bind", "an input needs 'bind'")
    return path?.let { JsonPath(listOf(JsonUIStore.STATE_SCOPE) + it.segments) }
}

/** 書かなくてもよい `bind`（`pager`）。無い・`null` は報告せずに `null`、読めないときは報告して `null`。 */
internal fun PropReader.optionalBind(): JsonPath? = optionalStatePath("bind")

/** 書かなくてもよい `state` の下のパス（`bind`・`scrollState`）。無い・`null` は報告せずに `null`、読めないときは報告して `null`。 */
internal fun PropReader.optionalStatePath(key: String): JsonPath? =
    read(key, STATE_PATH_EXPECTATION) { v -> v.stringValue?.let(::parseStatePath) }
        ?.let { JsonPath(listOf(JsonUIStore.STATE_SCOPE) + it.segments) }

/** `textField` の `props` を読む（仕様 13.1 節）。 */
internal fun PropReader.textField(): JsonUIComponent.TextField {
    val maxLength = read("maxLength", "an integer from 1 to ${JsonUIComponent.TextField.MAX_LENGTH_CAP}") { v ->
        v.numberValue?.takeIf { it >= 1 && it <= JsonUIComponent.TextField.MAX_LENGTH_CAP && it == kotlin.math.truncate(it) }?.toInt()
    }
    val secure = bool("secure") ?: false
    val (minRows, maxRows) = textRows(secure)
    return JsonUIComponent.TextField(
        bind = bind(),
        placeholder = text("placeholder"),
        keyboard = choice("keyboard", JsonUIKeyboard.entries) { it.rawValue } ?: JsonUIKeyboard.TEXT,
        contentType = choice("contentType", JsonUIContentType.entries) { it.rawValue },
        secure = secure,
        maxLength = maxLength,
        disabled = bool("disabled") ?: false,
        minRows = minRows,
        maxRows = maxRows,
        submitLabel = choice("submitLabel", JsonUISubmitLabel.entries) { it.rawValue },
        autocorrect = bool("autocorrect"),
        autocapitalize = choice("autocapitalize", JsonUIAutocapitalize.entries) { it.rawValue },
    )
}

/**
 * 文を打つ欄か（`autocorrect`・`autocapitalize` の既定を決める。仕様 13.1 節）。キーボードが `text` で、伏せ字でなく、
 * `contentType` がメール・ユーザー名・パスワード・ワンタイムコード・カード番号・郵便番号でないとき。
 */
public val JsonUIComponent.TextField.isProse: Boolean get() = keyboard == JsonUIKeyboard.TEXT && !secure && contentType !in CODE_LIKE

/** 自動修正を効かせるか。`autocorrect` を書いていればそれ、無ければ [isProse]。伏せ字の欄では常に効かせない。 */
public val JsonUIComponent.TextField.autocorrects: Boolean get() = !secure && (autocorrect ?: isProse)

/** 自動の大文字化。`autocapitalize` を書いていればそれ、無ければ [isProse] なら文の頭、そうでなければしない。 */
public val JsonUIComponent.TextField.capitalization: JsonUIAutocapitalize
    get() = autocapitalize ?: if (isProse) JsonUIAutocapitalize.SENTENCES else JsonUIAutocapitalize.NONE

/** 文でなくコード・識別子を打つ自動入力の種類（自動修正・大文字化の既定を切る）。 */
private val CODE_LIKE = setOf(
    JsonUIContentType.EMAIL,
    JsonUIContentType.USERNAME,
    JsonUIContentType.PASSWORD,
    JsonUIContentType.NEW_PASSWORD,
    JsonUIContentType.ONE_TIME_CODE,
    JsonUIContentType.CREDIT_CARD_NUMBER,
    JsonUIContentType.POSTAL_CODE,
)

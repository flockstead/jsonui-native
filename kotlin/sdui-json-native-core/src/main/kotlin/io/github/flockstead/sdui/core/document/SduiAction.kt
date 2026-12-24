package io.github.flockstead.sdui.core.document

import io.github.flockstead.sdui.core.JsonPath
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.component.SduiSwipeDirection
import io.github.flockstead.sdui.core.expression.SduiTemplate

/** `scrollTo` の行き先（評価する前）。Swift の `SduiScrollTo` と同じ。 */
public sealed interface SduiScrollTo {
    /** 先頭（横の並びでは書く向きの始まりの側。左から右の言語では左端）。 */
    public data object Top : SduiScrollTo

    /** 末尾（横の並びでは書く向きの終わりの側。左から右の言語では右端）。 */
    public data object Bottom : SduiScrollTo

    /** `scroll` のすぐ中の子の `id`、`list`・`grid` の項目のキー（`key` で引いた値）。`${}` を書ける。 */
    public data class Key(val value: JsonValue, val align: SduiScrollAlign = SduiScrollAlign.START) : SduiScrollTo
}

/** `scrollTo` の `key` の先を、並びの枠のどこに合わせるか（`align`）。Swift の `SduiScrollAlign` と同じ。 */
public enum class SduiScrollAlign {
    /** 並びの先頭の側（既定）。 */
    START,

    /** 並びの枠の真ん中。端まで動ききる項目は、端で止まる。 */
    CENTER,
}

/**
 * `setState` の書き先（`state.` を省いたパス）。Swift の `SduiStatePath` と同じ。
 */
public sealed interface SduiStatePath {
    /** パースのときに決まるパス。 */
    public data class Fixed(val path: JsonPath) : SduiStatePath

    /**
     * `${}` を含むパス（`liked.${item.id}`）。実行の直前に評価して埋め込みの文字列にし、ドット区切りのパスとして読む
     * （読めなければ `actionFailed`）。
     */
    public data class Template(val template: String) : SduiStatePath
}

/**
 * アクション（`onTap` などに書くもの）。
 *
 * 組み込みのアクションは型付きで、`custom` と未知の `type` は名前とパラメータのままアプリに渡します。
 * パラメータの中の `${}` は、実行するときに評価します（ここでは JSON のまま持ちます）。
 */
public sealed interface SduiAction {
    /** `type` の文字列。 */
    public val typeName: String

    /** `state` を書き換える。[path] は `state.` を省いたパス（`${}` を含めば実行のときに決める）。 */
    public data class SetState(val path: SduiStatePath, val value: JsonValue) : SduiAction {
        override val typeName: String get() = "setState"
    }

    /** データソースを取得し直す。 */
    public data class Reload(val source: String) : SduiAction {
        override val typeName: String get() = "reload"
    }

    /** データソースの続きのページを読み、前の値の後ろにつなぐ（`paging` を書いたデータソース。仕様 11.2 節）。 */
    public data class LoadMore(val source: String) : SduiAction {
        override val typeName: String get() = "loadMore"
    }

    /** 書き込み系のリクエストをアプリの Fetcher に送る。 */
    public data class Request(
        val request: JsonValue,
        val onSuccess: SduiActionList,
        val onFailure: SduiActionList,
    ) : SduiAction {
        override val typeName: String get() = "request"
    }

    /**
     * 画面遷移をアプリに頼む。[presentation] は開き方（上に積む・モーダル・下から出るシート・履歴を消して [route] の画面だけにする。
     * シートの高さと移り方も持つ）。
     * [onResult] は、開いた画面が `back` の `result` で値を返したときに、この画面で実行する列（一時スコープの `result` で
     * 返った値を読む。仕様 1.5 節）。[SduiPresentation.Root] では使わない（パースで報告する）。
     */
    public data class Navigate(
        val route: JsonValue,
        val params: JsonValue,
        val presentation: SduiPresentation = SduiPresentation.Push(),
        val onResult: SduiActionList = SduiActionList.EMPTY,
    ) : SduiAction {
        override val typeName: String get() = "navigate"
    }

    /** 外部 URL・ディープリンクを開く。 */
    public data class OpenURL(val url: JsonValue) : SduiAction {
        override val typeName: String get() = "openURL"
    }

    /**
     * 前の画面に戻る。[result] は開いた側（`navigate` の `onResult`）に返す値（式。実行のときに評価する）。
     * `null` は `result` を書いていない（値を返さない）。`result: null` は [JsonValue.Null] を返す。
     */
    public data class Back(val result: JsonValue? = null) : SduiAction {
        override val typeName: String get() = "back"
    }

    /** 解析イベントを送る。 */
    public data class Track(val name: JsonValue, val params: JsonValue) : SduiAction {
        override val typeName: String get() = "track"
    }

    /** 名前付きアクション（ドキュメントの `actions`）を呼ぶ。 */
    public data class Call(val name: String, val args: JsonValue) : SduiAction {
        override val typeName: String get() = "call"
    }

    /** 条件分岐。 */
    public data class If(val condition: JsonValue, val then: SduiActionList, val otherwise: SduiActionList) :
        SduiAction {
        override val typeName: String get() = "if"
    }

    /**
     * ダイアログを出すようアプリに頼む。アプリは選ばれたボタンの番号を `Handled(JsonValue.Number(i.toDouble()))` で返し、
     * ランナーがそのボタンの `onTap` を実行する（ボタンを選ばずに閉じたら `Handled(JsonValue.Null)`）。
     * [style] は出し方（中央のダイアログか、下から出る選択肢か）。
     */
    public data class Alert(
        val title: JsonValue,
        val message: JsonValue,
        val buttons: List<SduiAlertButton>,
        val style: SduiAlertStyle = SduiAlertStyle.ALERT,
    ) : SduiAction {
        override val typeName: String get() = "alert"
    }

    /** 短いお知らせ（トースト・スナックバー）を出すようアプリに頼む。 */
    public data class Toast(val message: JsonValue) : SduiAction {
        override val typeName: String get() = "toast"
    }

    /**
     * 文と URL を OS の共有シートで出す（仕様 1.3 節）。[text]・[url] の少なくとも一方を書く。
     * アプリのハンドラが処理しなければ（`NotHandled`）、ライブラリの画面が OS の共有シートを出す。
     */
    public data class Share(val text: JsonValue, val url: JsonValue) : SduiAction {
        override val typeName: String get() = "share"
    }

    /** 文をクリップボードに入れる。アプリのハンドラが処理しなければ、ライブラリの画面が OS のクリップボードに入れる。 */
    public data class Copy(val text: JsonValue) : SduiAction {
        override val typeName: String get() = "copy"
    }

    /** 触覚の反応（端末を短く震わせる）。アプリのハンドラが処理しなければ、ライブラリの画面が OS の触覚を鳴らす。 */
    public data class Haptic(val style: SduiHapticStyle) : SduiAction {
        override val typeName: String get() = "haptic"
    }

    /**
     * OS のこのアプリの設定画面（通知・位置などの許可を直す所）を開く（仕様 1.3 節）。
     * アプリのハンドラが処理しなければ、ライブラリの画面が OS の標準で開く。
     */
    public data object OpenSettings : SduiAction {
        override val typeName: String get() = "openSettings"
    }

    /**
     * OS のレビュー依頼を出す（出すか・いつ出すかは OS が決める。仕様 1.3 節）。
     * アプリのハンドラが処理しなければ、iOS はライブラリの画面が OS の標準で頼み、Android は `actionNotHandled` を報告して続ける
     * （Android の OS 自体にはレビュー依頼の仕組みが無く、ストアのライブラリが要るため）。
     */
    public data object RequestReview : SduiAction {
        override val typeName: String get() = "requestReview"
    }

    /**
     * 画面の中の `scroll`・`list`・`grid`（`id` が [target] のもの）のスクロールの位置を動かす（仕様 9 節）。
     * ライブラリが描いた画面が受け持ち、アプリのハンドラには渡さない。
     */
    public data class ScrollTo(val target: String, val to: SduiScrollTo, val animated: Boolean) : SduiAction {
        override val typeName: String get() = "scrollTo"
    }

    /**
     * 画面の中の `swipeCards`（`id` が [target] のもの）のいちばん上のカードを、[direction] へ指で払ったときと同じに飛ばす
     * （仕様 14.4 節）。ライブラリが描いた画面が受け持ち、アプリのハンドラには渡さない。
     */
    public data class SwipeCard(val target: String, val direction: SduiSwipeDirection) : SduiAction {
        override val typeName: String get() = "swipeCard"
    }

    /**
     * [id] の `textField` にフォーカスを移す（キーボードを出す）。[id] が `null` ならフォーカスを外す（キーボードを下げる）。
     * [id] は実行のときに評価する（仕様 10 節）。
     */
    public data class Focus(val id: JsonValue) : SduiAction {
        override val typeName: String get() = "focus"
    }

    /**
     * アプリ登録のハンドラに委譲する。ハンドラが `Handled(値)` を返したら [onSuccess] を、`Failed` を返したら [onFailure] を
     * 実行する（どちらも一時スコープの `result` で値を読む。[Request] と同じ形）。`NotHandled` ならどちらも実行せずに報告して続ける。
     * ハンドラは [onSuccess]・[onFailure] を実行せず、[name] と [params] で判断する（等価・`toString` には列も入る）。
     */
    public data class Custom(
        val name: String,
        val params: JsonValue,
        val onSuccess: SduiActionList = SduiActionList.EMPTY,
        val onFailure: SduiActionList = SduiActionList.EMPTY,
    ) : SduiAction {
        override val typeName: String get() = "custom"
    }

    /** このライブラリが知らない `type`。アプリに `custom` と同じ形で渡す。 */
    public data class Unknown(val type: String, val params: JsonValue) : SduiAction {
        override val typeName: String get() = type
    }

    public companion object {
        /** アクション 1 つをパースします。不正なものは報告して `null`。 */
        internal fun parse(value: JsonValue, location: String, issues: MutableList<SduiIssue>): SduiAction? {
            fun invalid(message: String): SduiAction? {
                issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, message)
                return null
            }
            val f = value.objectValue ?: return invalid("action must be an object")
            val type = f["type"]?.stringValue ?: return invalid("action needs a string 'type'")
            val params = f["params"] ?: JsonValue.Object(emptyMap())
            fun present(key: String): JsonValue? = f[key]?.takeIf { it != JsonValue.Null }
            return when (type) {
                "setState" -> parseSetState(f, ::invalid)
                "reload" -> {
                    val s = f["source"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return invalid("reload needs 'source'")
                    Reload(s)
                }
                "loadMore" -> {
                    val s = f["source"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return invalid("loadMore needs 'source'")
                    LoadMore(s)
                }
                "request" -> {
                    val r = present("request") ?: return invalid("request needs 'request'")
                    Request(
                        r,
                        SduiActionList.parse(f["onSuccess"], "$location.onSuccess", issues),
                        SduiActionList.parse(f["onFailure"], "$location.onFailure", issues),
                    )
                }
                "navigate" -> parseNavigate(f, params, location, issues)
                "openURL" -> OpenURL(present("url") ?: return invalid("openURL needs 'url'"))
                // キーがあれば（null を含めて）値を返す。
                "back" -> Back(f["result"])
                "track" -> Track(present("name") ?: return invalid("track needs 'name'"), params)
                "call" -> {
                    val name = f["name"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return invalid("call needs 'name'")
                    Call(name, f["args"] ?: JsonValue.Object(emptyMap()))
                }
                "if" -> {
                    val condition = f["condition"] ?: return invalid("if needs 'condition'")
                    If(
                        condition,
                        SduiActionList.parse(f["then"], "$location.then", issues),
                        SduiActionList.parse(f["else"], "$location.else", issues),
                    )
                }
                "alert" -> parseAlert(f, location, issues)
                "toast" -> Toast(present("message") ?: return invalid("toast needs 'message'"))
                // null は「フォーカスを外す」なので書ける。キーが無いのは書き忘れとして読まない。
                "focus" -> Focus(f["id"] ?: return invalid("focus needs 'id' (null to clear the focus)"))
                "share" -> {
                    val text = f["text"] ?: JsonValue.Null
                    val url = f["url"] ?: JsonValue.Null
                    if (text == JsonValue.Null && url == JsonValue.Null) return invalid("share needs 'text' or 'url'")
                    Share(text, url)
                }
                "copy" -> Copy(present("text") ?: return invalid("copy needs 'text'"))
                "haptic" -> Haptic(SduiHapticStyle.parse(f["style"], location, issues))
                "openSettings" -> OpenSettings
                "requestReview" -> RequestReview
                "scrollTo" -> parseScrollTo(f, ::invalid)
                "swipeCard" -> {
                    val target = f["target"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return invalid("swipeCard needs 'target'")
                    val raw = f["direction"]?.stringValue
                    val direction = SduiSwipeDirection.entries.firstOrNull { it.rawValue == raw }
                        ?: return invalid("swipeCard 'direction' must be 'left' or 'right'")
                    SwipeCard(target, direction)
                }
                "custom" -> {
                    val name = f["name"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return invalid("custom needs 'name'")
                    Custom(
                        name,
                        params,
                        SduiActionList.parse(f["onSuccess"], "$location.onSuccess", issues),
                        SduiActionList.parse(f["onFailure"], "$location.onFailure", issues),
                    )
                }
                // 未知のアクションは、type 以外のキーをそのまま渡す。
                else -> Unknown(type, JsonValue.Object(f - "type"))
            }
        }

        /** `setState` を読む。`path` はドット区切り。`${}` を含むパスは、実行のときに評価してから読む（仕様 9 節。list の項目ごとの値を書くため）。 */
        private fun parseSetState(
            f: Map<String, JsonValue>,
            invalid: (String) -> SduiAction?,
        ): SduiAction? {
            val raw = f["path"]?.stringValue
            val path =
                when {
                    raw == null -> null
                    SduiTemplate.hasMarker(raw) -> SduiStatePath.Template(raw)
                    else -> JsonPath.parse(raw)?.let { SduiStatePath.Fixed(it) }
                } ?: return invalid("setState needs a dot-separated 'path'")
            return SetState(path, f["value"] ?: JsonValue.Null)
        }

        /** `navigate` を読む。`presentation` は `push`（null・省略）・`modal`・`sheet`・`root`。 */
        private fun parseNavigate(
            f: Map<String, JsonValue>,
            params: JsonValue,
            location: String,
            issues: MutableList<SduiIssue>,
        ): SduiAction? {
            fun invalid(message: String): SduiAction? {
                issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, message)
                return null
            }
            val route = f["route"]?.takeIf { it != JsonValue.Null } ?: return invalid("navigate needs 'route'")
            // null（指定なし）だけが既定の push。文字列でない値は、知らない値と同じく不正（仕様 1.3 節）。
            val p = f["presentation"] ?: JsonValue.Null
            val opening = if (p == JsonValue.Null) SduiPresentation.Push() else p.stringValue?.let { SduiPresentation.of(it) }
            // detents は sheet、transition は push・modal のときだけ読む（ほかでは知らないパラメータと同じく読み飛ばす。sheet は
            // 下から出るシートそのものが動き、root は履歴を入れ替える）。
            val presentation = when (opening) {
                is SduiPresentation.Push -> SduiPresentation.Push(SduiNavigationTransition.parse(f["transition"], location, issues))
                is SduiPresentation.Modal -> SduiPresentation.Modal(SduiNavigationTransition.parse(f["transition"], location, issues))
                is SduiPresentation.Sheet -> SduiPresentation.Sheet(SduiSheet.parse(f["detents"], location, issues))
                SduiPresentation.Root -> SduiPresentation.Root
                null -> return invalid("presentation must be 'push', 'modal', 'sheet' or 'root'")
            }
            val onResult = SduiActionList.parse(f["onResult"], "$location.onResult", issues)
            // root は履歴を入れ替え、結果を返す前の画面が残らないので、onResult は走らない（読んで捨てる）。
            if (presentation == SduiPresentation.Root && !onResult.isEmpty) {
                issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, "$location.onResult", "onResult never runs with presentation 'root'")
                return Navigate(route, params, presentation)
            }
            return Navigate(route, params, presentation, onResult)
        }

        /** `alert` を読む。`title` が要る。ボタンが読めなければ（報告して）読まない。 */
        private fun parseAlert(
            f: Map<String, JsonValue>,
            location: String,
            issues: MutableList<SduiIssue>,
        ): SduiAction? {
            fun invalid(message: String): SduiAction? {
                issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, message)
                return null
            }
            val title = f["title"]?.takeIf { it != JsonValue.Null } ?: return invalid("alert needs 'title'")
            val buttons = parseAlertButtons(f["buttons"], location, issues) ?: return null
            return Alert(title, f["message"] ?: JsonValue.Null, buttons, SduiAlertStyle.parse(f["style"], location, issues))
        }

        /**
         * `scrollTo` を読む。`target` は空でない文字列。行き先は `to`（`top`・`bottom`）か `key` のどちらか 1 つ。
         * `animated` は bool（省略・`null` は `true`）。`align` は `start`・`center`（省略・`null` は `start`。`key` のときだけ効く）。
         */
        private fun parseScrollTo(f: Map<String, JsonValue>, invalid: (String) -> SduiAction?): SduiAction? {
            val target = f["target"]?.stringValue?.takeIf { it.isNotEmpty() } ?: return invalid("scrollTo needs 'target'")
            val to = f["to"] ?: JsonValue.Null
            val key = f["key"] ?: JsonValue.Null
            val align = when (f["align"] ?: JsonValue.Null) {
                JsonValue.Null, JsonValue.Str("start") -> SduiScrollAlign.START
                JsonValue.Str("center") -> SduiScrollAlign.CENTER
                else -> return invalid("scrollTo 'align' must be 'start' or 'center'")
            }
            val destination = when {
                to == JsonValue.Null && key == JsonValue.Null -> return invalid("scrollTo needs 'to' or 'key'")
                to == JsonValue.Null -> SduiScrollTo.Key(key, align)
                key != JsonValue.Null -> return invalid("scrollTo takes either 'to' or 'key', not both")
                to == JsonValue.Str("top") -> SduiScrollTo.Top
                to == JsonValue.Str("bottom") -> SduiScrollTo.Bottom
                else -> return invalid("scrollTo 'to' must be 'top' or 'bottom'")
            }
            val animated = when (val a = f["animated"] ?: JsonValue.Null) {
                JsonValue.Null -> true
                is JsonValue.Bool -> a.value
                else -> return invalid("scrollTo 'animated' must be a boolean")
            }
            return ScrollTo(target, destination, animated)
        }

        /**
         * `alert` のボタンを読む。形が誤っていたら報告して `null`（`alert` ごと読み飛ばす）。
         * 形を確かめ終えてから `onTap` を読むので、読み飛ばす `alert` の `onTap` の誤りは報告しない。
         */
        private fun parseAlertButtons(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): List<SduiAlertButton>? {
            fun invalid(message: String): List<SduiAlertButton>? {
                issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, message)
                return null
            }
            if (value == null || value == JsonValue.Null) return emptyList()
            val items = (value as? JsonValue.Array)?.items ?: return invalid("alert 'buttons' must be an array")
            val shapes = mutableListOf<Triple<Map<String, JsonValue>, JsonValue, SduiAlertButton.Role>>()
            for (item in items) {
                val b = item.objectValue ?: return invalid("alert button must be an object")
                val label = b["label"]?.takeIf { it != JsonValue.Null } ?: return invalid("alert button needs 'label'")
                val role = when (val r = b["role"]) {
                    null, JsonValue.Null -> SduiAlertButton.Role.DEFAULT
                    else -> SduiAlertButton.Role.entries.firstOrNull { it.rawValue == r.stringValue }
                        ?: return invalid("alert button 'role' must be 'default', 'cancel' or 'destructive'")
                }
                shapes += Triple(b, label, role)
            }
            if (shapes.count { it.third == SduiAlertButton.Role.CANCEL } > 1) {
                return invalid("alert can have at most one 'cancel' button")
            }
            return shapes.mapIndexed { i, (b, label, role) ->
                SduiAlertButton(label, role, SduiActionList.parse(b["onTap"], "$location.buttons.$i.onTap", issues))
            }
        }
    }
}

/** `haptic` の種類（仕様 1.3 節）。Swift の `SduiHapticStyle` と同じ。 */
public enum class SduiHapticStyle(public val rawValue: String) {
    /** 軽い反応（選択の切り替えなど）。 */
    LIGHT("light"),

    /** ふつうの反応。既定。 */
    MEDIUM("medium"),

    /** 成功の知らせ。 */
    SUCCESS("success"),

    /** 注意の知らせ。 */
    WARNING("warning"),

    /** 失敗の知らせ。 */
    ERROR("error"),
    ;

    internal companion object {
        /**
         * `haptic` の `style` を読む。省略・`null` は [MEDIUM]。知らない値・文字列でない値は `invalidAction` を報告して [MEDIUM] で読む
         * （`haptic` 自体は読む。新しい版で増える種類を、古いアプリがふつうの反応で鳴らせるように）。
         */
        fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiHapticStyle {
            if (value == null || value == JsonValue.Null) return MEDIUM
            entries.firstOrNull { it.rawValue == value.stringValue }?.let { return it }
            issues += SduiIssue(
                SduiIssue.Code.INVALID_ACTION,
                "$location.style",
                "haptic 'style' must be 'light', 'medium', 'success', 'warning' or 'error'",
            )
            return MEDIUM
        }
    }
}

/** `alert` の出し方（仕様 1.3 節）。Swift の `SduiAlertStyle` と同じ。 */
public enum class SduiAlertStyle(public val rawValue: String) {
    /** 画面の中央のダイアログ（iOS の `alert`、Android の `AlertDialog`）。既定。 */
    ALERT("alert"),

    /** 下から出る選択肢の並び（iOS の `confirmationDialog`、Android の下から出るシートの一覧）。 */
    ACTION_SHEET("actionSheet"),
    ;

    internal companion object {
        /**
         * `alert` の `style` を読む。省略・`null` は [ALERT]。知らない値・文字列でない値は `invalidAction` を報告して [ALERT] で読む
         * （`alert` 自体は読む。新しい版で増える出し方を、古いアプリがダイアログで出せるように）。
         */
        fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiAlertStyle {
            if (value == null || value == JsonValue.Null) return ALERT
            entries.firstOrNull { it.rawValue == value.stringValue }?.let { return it }
            issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, "$location.style", "alert 'style' must be 'alert' or 'actionSheet'")
            return ALERT
        }
    }
}

/** `alert` のボタン。 */
public data class SduiAlertButton(
    /**
     * ボタンの文字。ハンドラに渡すときは評価し終えた値で、文字列とは限らない（式の誤りなら `null`）。
     * 文字列でなければ、`${}` の埋め込みと同じ規則で文字列にして表示する。
     */
    val label: JsonValue,
    /** ボタンの役割。既定は [Role.DEFAULT]。 */
    val role: Role = Role.DEFAULT,
    /** 選ばれたときに実行するアクション列。ハンドラは実行しない（ランナーが実行する）。 */
    val onTap: SduiActionList = SduiActionList.EMPTY,
) {
    /** ボタンの役割。見た目（太字・赤など）と、取り消しのボタンの置き場所を決める。 */
    public enum class Role(public val rawValue: String) {
        /** ふつうのボタン。 */
        DEFAULT("default"),

        /** 取り消し。1 つの `alert` に 1 つまで。 */
        CANCEL("cancel"),

        /** 削除など、元に戻せない操作。 */
        DESTRUCTIVE("destructive"),
    }
}

/** 同時に来たイベントの扱い。 */
public enum class SduiConcurrency(public val rawValue: String) {
    /** 前のアクション列が終わるまで、次を無視する（既定）。 */
    DROP("drop"),

    /** 前のアクション列を取り消して、新しい方を走らせる。 */
    REPLACE("replace"),
}

/**
 * イベントに書くアクションの列。
 *
 * JSON では、アクション 1 つ・アクションの配列・`{"do": [...], "finally": [...]}` のどれでも書けます。
 */
public data class SduiActionList(
    /** 順に実行するアクション。失敗したらそこで止まる。 */
    val steps: List<SduiAction> = emptyList(),
    /** [steps] が成功しても失敗しても、最後に必ず実行するアクション。 */
    val finally: List<SduiAction> = emptyList(),
    val concurrency: SduiConcurrency = SduiConcurrency.DROP,
    /** `onChange` などで、最後のイベントからこの時間（ミリ秒）待ってから実行する。 */
    val debounceMs: Int? = null,
) {
    public val isEmpty: Boolean get() = steps.isEmpty() && finally.isEmpty()

    /**
     * 各アクションの場所（列の場所からの相対。`.0`・`.do.1`・空文字列）。パースしたときの JSON の書き方を覚えておき、
     * 実行時の報告もパース時と同じ場所にするために使う。`null` なら `.i`・`.finally.i`。等価性には含めない。
     */
    internal var stepLocations: List<String>? = null
    internal var finallyLocations: List<String>? = null

    internal fun stepLocation(i: Int): String = stepLocations?.getOrNull(i) ?: ".$i"

    internal fun finallyLocation(i: Int): String = finallyLocations?.getOrNull(i) ?: ".finally.$i"

    public companion object {
        public val EMPTY: SduiActionList = SduiActionList()

        private const val MAX_DEBOUNCE_MS = 600_000.0

        internal fun parse(value: JsonValue?, location: String, issues: MutableList<SduiIssue>): SduiActionList {
            if (value == null || value == JsonValue.Null) return EMPTY
            return when (value) {
                is JsonValue.Array -> {
                    val steps = parseSteps(value.items, location, issues, single = false)
                    SduiActionList(steps = steps.map { it.first }).located(location, steps, emptyList())
                }
                is JsonValue.Object -> {
                    val f = value.fields
                    if (f["type"] == null && (f["do"] != null || f["finally"] != null)) {
                        parseBlock(f, location, issues)
                    } else {
                        val steps = parseSteps(listOf(value), location, issues, single = true)
                        SduiActionList(steps = steps.map { it.first }).located(location, steps, emptyList())
                    }
                }
                else -> {
                    issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, "action must be an object or an array")
                    EMPTY
                }
            }
        }

        /** `{do, finally, concurrency, debounceMs}` の形の列を読む。 */
        private fun parseBlock(f: Map<String, JsonValue>, location: String, issues: MutableList<SduiIssue>): SduiActionList {
            val concurrency = f["concurrency"]?.let { parseConcurrency(it, "$location.concurrency", issues) } ?: SduiConcurrency.DROP
            val debounceMs = f["debounceMs"]?.let { parseDebounceMs(it, "$location.debounceMs", issues) }
            val steps = parseStepsValue(f["do"], "$location.do", issues)
            val finally = parseStepsValue(f["finally"], "$location.finally", issues)
            return SduiActionList(
                steps = steps.map { it.first },
                finally = finally.map { it.first },
                concurrency = concurrency,
                debounceMs = debounceMs,
            ).located(location, steps, finally)
        }

        /** `concurrency`（`drop`・`replace`）。読めなければ報告して `null`。 */
        private fun parseConcurrency(value: JsonValue, location: String, issues: MutableList<SduiIssue>): SduiConcurrency? {
            SduiConcurrency.entries.firstOrNull { it.rawValue == value.stringValue }?.let { return it }
            issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, "concurrency must be 'drop' or 'replace'")
            return null
        }

        /** `debounceMs`（0〜600000 の整数）。読めなければ報告して `null`。 */
        private fun parseDebounceMs(value: JsonValue, location: String, issues: MutableList<SduiIssue>): Int? {
            val n = value.numberValue
            if (n != null && n >= 0 && n % 1.0 == 0.0 && n <= MAX_DEBOUNCE_MS) return n.toInt()
            issues += SduiIssue(SduiIssue.Code.INVALID_ACTION, location, "debounceMs must be an integer in 0...600000")
            return null
        }

        private fun SduiActionList.located(
            base: String,
            steps: List<Pair<SduiAction, String>>,
            finally: List<Pair<SduiAction, String>>,
        ): SduiActionList = also {
            it.stepLocations = steps.map { (_, at) -> at.removePrefix(base) }
            it.finallyLocations = finally.map { (_, at) -> at.removePrefix(base) }
        }

        private fun parseStepsValue(
            value: JsonValue?,
            location: String,
            issues: MutableList<SduiIssue>,
        ): List<Pair<SduiAction, String>> {
            if (value == null || value == JsonValue.Null) return emptyList()
            if (value is JsonValue.Array) return parseSteps(value.items, location, issues, single = false)
            return parseSteps(listOf(value), location, issues, single = true)
        }

        private fun parseSteps(
            items: List<JsonValue>,
            location: String,
            issues: MutableList<SduiIssue>,
            single: Boolean,
        ): List<Pair<SduiAction, String>> = items.mapIndexedNotNull { i, item ->
            val at = if (single) location else "$location.$i"
            SduiAction.parse(item, at, issues)?.let { it to at }
        }
    }
}

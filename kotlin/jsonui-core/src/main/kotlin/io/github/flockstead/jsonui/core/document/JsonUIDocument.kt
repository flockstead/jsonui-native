package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonNumberFormat
import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.JsonUITemplate

/**
 * 画面ドキュメント（スキーマ v1 のルート）。
 *
 * ```json
 * { "version": 1, "state": {…}, "data": {…}, "actions": {…}, "navigation": {…}, "components": {…}, "body": { "type": "column", … } }
 * ```
 *
 * `components` の部品（仕様 1.6 節）は、パースのときに使う場所へ展開します（展開したノードは [JsonUINode.componentArgs] を持つ）。
 *
 * ノード単体の JSON（`{"type": "column", …}`）も、`body` だけを持つドキュメントとして読みます。
 */
@ConsistentCopyVisibility
public data class JsonUIDocument internal constructor(
    val version: Int,
    /** `state` の初期値（オブジェクト）。 */
    val state: JsonValue,
    /** 画面のルートで宣言したデータソース。 */
    val data: Map<String, JsonUIDataSource>,
    /** 名前付きアクション（`call` で呼ぶ）。 */
    val actions: Map<String, JsonUIActionList>,
    val body: JsonUINode,
    /** パースの途中で見つかった問題。描画はこれがあっても続けられます。 */
    val issues: List<JsonUIIssue>,
    /** 画面のタイトルとナビゲーションバー（1.4 節）。書いていなければ `null`。 */
    val navigation: JsonUINavigation? = null,
    /** 式が `env.now`（今の時刻）を読むか（[JsonUINowClock.reads]）。読む画面だけ、レンダラが `env.now` を進めて描き直す。 */
    val readsNow: Boolean = false,
) {
    /**
     * パースの結果を 1 行ずつの文字列にしたもの。共有のテスト表（`schema/samples/parse`）で、
     * Swift と Kotlin のパース結果が同じかを比べるために使います。形式は Swift 側の `outline()` と同じです。
     */
    internal fun outline(): List<String> {
        val lines = mutableListOf("version $version", "state ${state.canonicalJson}")
        outlineData(data, "data", lines)
        for (key in actions.keys.sorted()) lines += "actions.$key ${outlineList(actions.getValue(key))}"
        outlineNode(body, "body", lines)
        return lines
    }

    public companion object {
        /** このライブラリが読めるスキーマの版。 */
        public const val SUPPORTED_VERSION: Int = 1

        /**
         * JSON 文字列からパースします。
         *
         * @throws io.github.flockstead.jsonui.core.JsonValueParseException JSON として不正。
         * @throws JsonUIDocumentException ルートが読めない形。
         */
        public fun parse(json: String): JsonUIDocument = parse(JsonValue.parse(json))

        /** JSON のバイト列（UTF-8）からパースします。 */
        public fun parse(bytes: ByteArray): JsonUIDocument = parse(JsonValue.parse(bytes))

        public fun parse(json: JsonValue): JsonUIDocument = parse(json, JsonUIComponentLibrary.EMPTY)

        /**
         * 部品の束（[JsonUIComponentLibrary]。画面とは別に配った部品）を使ってパースします。画面の `components` に無い名前の
         * `@component/名前` は、束の部品を展開します（仕様 1.6 節）。
         */
        public fun parse(json: String, componentLibrary: JsonUIComponentLibrary): JsonUIDocument = parse(JsonValue.parse(json), componentLibrary)

        /** JSON のバイト列（UTF-8）から、部品の束を使ってパースします。 */
        public fun parse(bytes: ByteArray, componentLibrary: JsonUIComponentLibrary): JsonUIDocument = parse(JsonValue.parse(bytes), componentLibrary)

        /** 読んだ JSON の値から、部品の束を使ってパースします。 */
        public fun parse(json: JsonValue, componentLibrary: JsonUIComponentLibrary): JsonUIDocument {
            val root = json.objectValue ?: throw JsonUIDocumentException.RootIsNotAnObject
            // ノード単体（旧形式）: ルートに type があり body が無い。
            if (root["body"] == null && root["type"] != null) return parseSingleNode(json, componentLibrary)

            val issues = mutableListOf<JsonUIIssue>()
            val version = parseVersion(root["version"], issues)
            val state = parseState(root["state"], issues)
            val data = JsonUIDataSource.parseTable(root["data"], "data", issues)

            val actions = parseActions(root["actions"], issues)

            val navigation = JsonUINavigation.parse(root["navigation"], "navigation", issues)

            val table = JsonUIComponentTable.parse(root["components"], issues, componentLibrary.tableEntries)
            val bodyValue = root["body"] ?: throw JsonUIDocumentException.InvalidBody
            val body = JsonUINode.parse(bodyValue, "body", issues, table) ?: throw JsonUIDocumentException.InvalidBody
            issues += table.expansionIssues
            return JsonUIDocument(version, state, data, actions, body, issues, navigation, JsonUINowClock.reads(json) || table.libraryReadsNow)
        }

        /** ノード単体（旧形式）のルートを、state・data・actions の無い画面として読む。 */
        private fun parseSingleNode(json: JsonValue, componentLibrary: JsonUIComponentLibrary): JsonUIDocument {
            val issues = mutableListOf<JsonUIIssue>()
            val table = JsonUIComponentTable().also { it.library = componentLibrary.tableEntries }
            val body = JsonUINode.parse(json, "body", issues, table) ?: throw JsonUIDocumentException.InvalidBody
            issues += table.expansionIssues
            return JsonUIDocument(
                SUPPORTED_VERSION,
                JsonValue.Object(emptyMap()),
                emptyMap(),
                emptyMap(),
                body,
                issues,
                readsNow = JsonUINowClock.reads(json) || table.libraryReadsNow,
            )
        }

        /** `version`。無ければ対応する版。1 以上の整数でなければ報告して対応する版、対応より新しければ報告してその版。 */
        private fun parseVersion(value: JsonValue?, issues: MutableList<JsonUIIssue>): Int {
            if (value == null) return SUPPORTED_VERSION
            val n = value.numberValue
            if (n == null || n % 1.0 != 0.0 || n < 1 || n > 1_000_000) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_VERSION, "version", "version must be a positive integer")
                return SUPPORTED_VERSION
            }
            val version = n.toInt()
            if (version > SUPPORTED_VERSION) {
                issues += JsonUIIssue(
                    JsonUIIssue.Code.UNSUPPORTED_VERSION,
                    "version",
                    "version $version is newer than $SUPPORTED_VERSION",
                )
            }
            return version
        }

        /** `state`。無い・`null` なら空のオブジェクト。オブジェクトでなければ報告して空のオブジェクト。 */
        private fun parseState(value: JsonValue?, issues: MutableList<JsonUIIssue>): JsonValue {
            if (value == null || value == JsonValue.Null) return JsonValue.Object(emptyMap())
            if (value !is JsonValue.Object) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_STATE, "state", "state must be an object")
                return JsonValue.Object(emptyMap())
            }
            return value
        }

        /** `actions`（名前の付いたアクション列の表）。キーは UTF-16 の順に読む（報告の順を決めるため）。オブジェクトでなければ報告して空。 */
        private fun parseActions(value: JsonValue?, issues: MutableList<JsonUIIssue>): Map<String, JsonUIActionList> {
            if (value == null || value == JsonValue.Null) return emptyMap()
            if (value !is JsonValue.Object) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_ACTION, "actions", "actions must be an object")
                return emptyMap()
            }
            val actions = mutableMapOf<String, JsonUIActionList>()
            for (key in value.fields.keys.sorted()) {
                actions[key] = JsonUIActionList.parse(value.fields[key], "actions.$key", issues)
            }
            return actions
        }

        internal fun outlineList(list: JsonUIActionList): String {
            var s = list.steps.joinToString(",") { it.typeName }
            if (list.finally.isNotEmpty()) s += " | finally " + list.finally.joinToString(",") { it.typeName }
            return s
        }

        private fun outlineData(data: Map<String, JsonUIDataSource>, location: String, lines: MutableList<String>) {
            for (key in data.keys.sorted()) {
                val source = data.getValue(key)
                var line = "$location.$key ${source.load.rawValue} reloadOn=${source.reloadOn.joinToString(",")}"
                source.paging?.let { p ->
                    // 値そのもの（空のパス）は "." と書く。
                    fun show(path: JsonPath?): String = path?.let { if (it.isRoot) "." else it.toString() }.orEmpty()
                    line += " paging=${show(p.items)},${show(p.cursor)},${show(p.hasMore)}"
                    if (p.direction == JsonUIDataSource.Paging.Direction.PREPEND) line += ",prepend"
                }
                source.refreshInterval?.let { line += " refresh=${JsonNumberFormat.canonical(it)}" }
                if (source.refreshIntervalExpression != null) line += " refresh=expr"
                lines += line
            }
        }

        private fun outlineNode(node: JsonUINode, location: String, lines: MutableList<String>) {
            var line = "$location ${node.type}"
            node.id?.let { line += " #$it" }
            if (node.visible != null) line += " visible"
            node.transition?.let { t ->
                line += " transition=${t.kind.rawValue}/${t.edge.rawValue}/${JsonValue.Number(t.animation.duration).canonicalJson}/${t.animation.curve.rawValue}"
            }
            node.appear?.let { a ->
                line += " appear=${a.kind.rawValue}/${a.edge.rawValue}/${JsonValue.Number(a.animation.duration).canonicalJson}/${a.animation.curve.rawValue}"
            }
            if (node.sticky != null) line += " sticky"
            node.scrollEffect?.let { e ->
                val parts = listOfNotNull(
                    "stretch".takeIf { e.stretch },
                    "parallax:${JsonValue.Number(e.parallax).canonicalJson}".takeIf { e.parallax > 0 },
                    "fade".takeIf { e.fade },
                )
                line += " scrollEffect=${parts.joinToString(",")}"
            }
            node.componentArgs?.let { line += " component=${it.name}" }
            lines += line
            outlineData(node.data, "$location.data", lines)
            for (key in node.events.keys.sorted()) lines += "$location.$key ${outlineList(node.events.getValue(key))}"
            node.menu.forEachIndexed { i, item ->
                lines += "$location.menu.$i ${item.role.rawValue}" + (item.icon?.let { " icon=$it" } ?: "")
                if (!item.onTap.isEmpty) lines += "$location.menu.$i.onTap ${outlineList(item.onTap)}"
            }
            node.swipeActions?.let { swipe ->
                lines += "$location.swipeActions" + if (swipe.fullSwipe) " fullSwipe" else ""
                for ((edge, items) in listOf("leading" to swipe.leading, "trailing" to swipe.trailing)) {
                    items.forEachIndexed { i, item ->
                        val at = "$location.swipeActions.$edge.$i"
                        lines += "$at ${item.role.rawValue}" + (item.icon?.let { " icon=$it" } ?: "")
                        if (!item.onTap.isEmpty) lines += "$at.onTap ${outlineList(item.onTap)}"
                    }
                }
            }
            node.children.forEachIndexed { i, child -> outlineNode(child, "$location.children.$i", lines) }
            for (key in node.slots.keys.sorted()) outlineNode(node.slots.getValue(key), "$location.$key", lines)
        }
    }
}

public sealed class JsonUIDocumentException(message: String) : Exception(message) {
    /** ルートが JSON のオブジェクトでない。 */
    public data object RootIsNotAnObject : JsonUIDocumentException("rootIsNotAnObject") {
        private fun readResolve(): Any = RootIsNotAnObject
    }

    /** `body`（またはノード単体のルート）が読めない。 */
    public data object InvalidBody : JsonUIDocumentException("invalidBody") {
        private fun readResolve(): Any = InvalidBody
    }
}

/** データソースの宣言。 */
@ConsistentCopyVisibility
public data class JsonUIDataSource internal constructor(
    /** アプリの Fetcher に渡すリクエストの記述。中身はライブラリでは解釈しない（`${}` は評価してから渡す）。 */
    val request: JsonValue,
    val load: Load,
    /** 変わったら取得し直す、Store のパス（`state.reviewSort`）。 */
    val reloadOn: List<JsonPath>,
    /** 取得前の値。 */
    val initial: JsonValue?,
    /** 続きのページを足す取り方（`loadMore`）。書いていなければ `null`（仕様 11.2 節）。 */
    val paging: Paging? = null,
    /**
     * 表示中に、前の取得が終わってからこの秒数ごとに取得し直す（仕様 11.3 節）。書いていなければ `null`。
     * 読んだ値は [MIN_REFRESH_INTERVAL]〜[MAX_REFRESH_INTERVAL] に収めてある。
     */
    val refreshInterval: Double? = null,
    /** 購読型の取得で値が届いたときの扱い（仕様 11.4 節）。既定は差し替え。 */
    val mode: Mode = Mode.REPLACE,
    /** [Mode.APPEND] で残す項目の数・コードポイントの数（1〜[MAX_APPEND_LIMIT]）。 */
    val limit: Int = DEFAULT_APPEND_LIMIT,
    /**
     * `refreshInterval` に `${式}` を書いたときの式（そのときの [refreshInterval] は `null`）。取得が終わるたびと、
     * 時が来たときに評価し直し、[resolveRefreshInterval] で秒にする（`null`・0 以下なら止める。仕様 11.3 節）。
     */
    val refreshIntervalExpression: JsonValue? = null,
) {
    /** 購読で届いた値の扱い。 */
    public enum class Mode(public val rawValue: String) {
        /** 差し替える（既定）。 */
        REPLACE("replace"),

        /** 今の値に足す（配列は後ろにつなぎ、文字列は連結する）。 */
        APPEND("append"),
    }

    /** 続きのページを足す取り方。パスはどれも取得した値（1 ページ分の応答）の中のパス。 */
    @ConsistentCopyVisibility
    public data class Paging internal constructor(
        /** 項目の配列のパス。空（`""`）なら値そのものが配列。 */
        val items: JsonPath,
        /** 次のページを指す値（カーソル）のパス。`request` の `${page.cursor}` に渡す。 */
        val cursor: JsonPath? = null,
        /** 続きがあるかの真偽のパス。書かなければ、最後のページが空になるまで続きがあるとみなす。 */
        val hasMore: JsonPath? = null,
        /** 続きのページを足す向き。既定は後ろ（[Direction.APPEND]）。 */
        val direction: Direction = Direction.APPEND,
    ) {
        /** 続きのページを、今の項目のどちら側に足すか（仕様 11.2 節）。 */
        public enum class Direction(public val rawValue: String) {
            /** 後ろに足す（新しいものが下に増える一覧。既定）。 */
            APPEND("append"),

            /** 前に足す（チャットの古いメッセージのように、上へ読み返す一覧）。 */
            PREPEND("prepend"),
        }

        internal companion object {
            private val KEYS = setOf("items", "cursor", "hasMore", "direction")

            fun parse(value: JsonValue, location: String, issues: MutableList<JsonUIIssue>): Paging? {
                fun invalid(at: String, message: String) {
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, at, message)
                }
                val f = value.objectValue ?: run {
                    invalid(location, "paging must be an object")
                    return null
                }

                // 読めなければ報告して Result.failure。無い・null は success(null)。空文字は allowRoot のときだけ値そのもの。
                fun path(key: String, allowRoot: Boolean): Result<JsonPath?> {
                    val raw = f[key]?.takeIf { it != JsonValue.Null } ?: return Result.success(null)
                    val s = raw.stringValue
                    if (allowRoot && s == "") return Result.success(JsonPath.ROOT)
                    val p = s?.let { JsonPath.parse(it) }
                    if (p != null) return Result.success(p)
                    invalid("$location.$key", "$key must be a dot path in the response")
                    return Result.failure(IllegalArgumentException(key))
                }
                for (key in f.keys.sorted()) {
                    if (key !in KEYS) invalid("$location.$key", "unknown paging key '$key'")
                }
                val items = path("items", allowRoot = true)
                val cursor = path("cursor", allowRoot = false).getOrNull()
                val hasMore = path("hasMore", allowRoot = false).getOrNull()
                val rawDirection = f["direction"]?.takeIf { it != JsonValue.Null }
                val direction = if (rawDirection == null) {
                    Direction.APPEND
                } else {
                    Direction.entries.firstOrNull { it.rawValue == rawDirection.stringValue } ?: run {
                        invalid("$location.direction", "direction must be 'append' or 'prepend'")
                        Direction.APPEND
                    }
                }
                // 読めない items は path() が報告済み。
                if (items.isFailure) return null
                val itemsPath = items.getOrNull() ?: run {
                    invalid("$location.items", "paging needs 'items'")
                    return null
                }
                return Paging(itemsPath, cursor, hasMore, direction)
            }
        }
    }

    public enum class Load(public val rawValue: String) {
        /** ノード（画面）が表示されたときに読む（既定）。 */
        ON_APPEAR("onAppear"),

        /** `reload` アクションで初めて読む。 */
        MANUAL("manual"),
    }

    public companion object {
        /** `refreshInterval` の下限（秒）。これより短い値は下限にして報告する（サーバへの負荷を抑えるため）。 */
        public const val MIN_REFRESH_INTERVAL: Double = 5.0

        /** `refreshInterval` の上限（秒。1 日）。 */
        public const val MAX_REFRESH_INTERVAL: Double = 86400.0

        /** `limit` の既定。 */
        public const val DEFAULT_APPEND_LIMIT: Int = 1000

        /** `limit` の上限（`list` の項目の上限と同じ）。 */
        public const val MAX_APPEND_LIMIT: Int = 10_000

        internal fun parseTable(value: JsonValue?, location: String, issues: MutableList<JsonUIIssue>): Map<String, JsonUIDataSource> {
            if (value == null || value == JsonValue.Null) return emptyMap()
            val table = value.objectValue ?: run {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, location, "data must be an object")
                return emptyMap()
            }
            val out = linkedMapOf<String, JsonUIDataSource>()
            for (key in table.keys.sorted()) {
                parse(table.getValue(key), "$location.$key", issues)?.let { out[key] = it }
            }
            return out
        }

        internal fun parse(value: JsonValue, location: String, issues: MutableList<JsonUIIssue>): JsonUIDataSource? {
            fun invalid(at: String, message: String) {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, at, message)
            }
            val f = value.objectValue ?: run {
                invalid(location, "data source must be an object")
                return null
            }
            val request = f["request"]?.takeIf { it != JsonValue.Null } ?: run {
                invalid(location, "data source needs 'request'")
                return null
            }
            var load = Load.ON_APPEAR
            f["load"]?.let { l ->
                val parsed = Load.entries.firstOrNull { it.rawValue == l.stringValue }
                if (parsed != null) load = parsed else invalid("$location.load", "load must be 'onAppear' or 'manual'")
            }
            val reloadOn = mutableListOf<JsonPath>()
            f["reloadOn"]?.let { r ->
                if (r is JsonValue.Array) {
                    r.items.forEachIndexed { i, item ->
                        // data.* を許すと、取得の結果がまた取得を呼んで止まらなくなるので、state と env だけにする。
                        val path = item.stringValue?.let { JsonPath.parse(it) }
                            ?.takeIf { it.segments.firstOrNull() == "state" || it.segments.firstOrNull() == "env" }
                        if (path == null) {
                            invalid("$location.reloadOn.$i", "reloadOn entries must be state.* or env.* paths")
                        } else if (path !in reloadOn) {
                            reloadOn += path
                        }
                    }
                } else {
                    invalid("$location.reloadOn", "reloadOn must be an array")
                }
            }
            val paging = f["paging"]?.takeIf { it != JsonValue.Null }?.let { Paging.parse(it, "$location.paging", issues) }
            var refreshIntervalExpression: JsonValue? = null
            val refreshInterval = f["refreshInterval"]?.takeIf { it != JsonValue.Null }?.let {
                if (it is JsonValue.Str && JsonUITemplate.hasMarker(it.value)) {
                    refreshIntervalExpression = it
                    null
                } else {
                    parseRefreshInterval(it, "$location.refreshInterval", issues)
                }
            }
            var mode = JsonUIDataSource.Mode.REPLACE
            f["mode"]?.takeIf { it != JsonValue.Null }?.let { m ->
                val parsed = Mode.entries.firstOrNull { it.rawValue == m.stringValue }
                if (parsed != null) mode = parsed else invalid("$location.mode", "mode must be 'replace' or 'append'")
            }
            if (mode == Mode.APPEND && paging != null) {
                invalid("$location.mode", "mode 'append' cannot be used with paging")
                mode = Mode.REPLACE
            }
            var limit = DEFAULT_APPEND_LIMIT
            f["limit"]?.takeIf { it != JsonValue.Null }?.let { l ->
                val n = (l as? JsonValue.Number)?.value?.takeIf { it.isFinite() && it == Math.floor(it) }
                if (n == null) {
                    invalid("$location.limit", "limit must be an integer")
                } else {
                    limit = n.coerceIn(1.0, MAX_APPEND_LIMIT.toDouble()).toInt()
                    if (limit.toDouble() != n) invalid("$location.limit", "limit must be between 1 and $MAX_APPEND_LIMIT")
                }
            }
            return JsonUIDataSource(request, load, reloadOn, f["initial"], paging, refreshInterval, mode, limit, refreshIntervalExpression)
        }

        /**
         * 式の `refreshInterval` を評価した値を秒にする（仕様 11.3 節）。`null`・0 以下の数は止める（`null`、報告しない）。
         * 0 より大きい数は [MIN_REFRESH_INTERVAL]〜[MAX_REFRESH_INTERVAL] に収め、外なら報告する。数でも `null` でもなければ報告して止める。
         */
        internal fun resolveRefreshInterval(value: JsonValue, location: String, issues: MutableList<JsonUIIssue>): Double? {
            if (value == JsonValue.Null) return null
            val n = (value as? JsonValue.Number)?.value?.takeIf { it.isFinite() } ?: run {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, location, "refreshInterval must evaluate to a number of seconds or null")
                return null
            }
            if (n <= 0) return null
            return parseRefreshInterval(value, location, issues)
        }

        /** `refreshInterval` を読む。数でなければ報告して `null`。範囲の外なら範囲に収めて報告する。 */
        internal fun parseRefreshInterval(value: JsonValue, location: String, issues: MutableList<JsonUIIssue>): Double? {
            val n = (value as? JsonValue.Number)?.value?.takeIf { it.isFinite() } ?: run {
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, location, "refreshInterval must be a number of seconds")
                return null
            }
            val clamped = n.coerceIn(MIN_REFRESH_INTERVAL, MAX_REFRESH_INTERVAL)
            if (clamped != n) {
                val min = JsonNumberFormat.canonical(MIN_REFRESH_INTERVAL)
                val max = JsonNumberFormat.canonical(MAX_REFRESH_INTERVAL)
                issues += JsonUIIssue(JsonUIIssue.Code.INVALID_DATA_SOURCE, location, "refreshInterval must be between $min and $max seconds")
            }
            return clamped
        }
    }
}

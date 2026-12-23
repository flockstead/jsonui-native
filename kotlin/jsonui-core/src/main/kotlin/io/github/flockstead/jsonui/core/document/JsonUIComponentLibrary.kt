package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue

/**
 * 画面とは別に配る部品の束（仕様 1.6 節「部品の束」）。いくつもの画面で使う部品を 1 つの JSON にまとめて配り、
 * どの画面からも `@component/名前` で使えるようにする。
 *
 * ```json
 * { "version": 1, "components": {
 *   "menuRow": { "args": { "title": "無題" }, "body": { "type": "text", "props": { "text": "${'$'}{args.title}" } } } } }
 * ```
 *
 * 取得とキャッシュはアプリが行い（ライブラリは HTTP を叩かない）、パースしたものを画面のパースに渡す
 * （[JsonUIDocument.parse] の `componentLibrary`、[JsonUIScreenLoader] の `componentLibrary`）。部品は画面をパースするときに
 * 展開するので、束を差し替えても、パース済みの画面は変わらない（束が変わったら画面をパースし直すのは、束を渡す側の責務）。
 * 中身で比べられる（同じ JSON から読んだ束は等しい）。Swift の `JsonUIComponentLibrary` と同じ。
 *
 * - 画面の `components` に同じ名前の部品があれば、画面の部品を使う。
 * - 束の部品の中で使う部品は、束の中だけから探す（使う画面によって中身が変わらない）。
 * - 束の誤りは、パースのときに [issues] に 1 回だけ出す（場所は束の JSON の中。`components.<名前>.body…`）。
 *   画面のパースでは、束の部品の中身の誤りを報告しない（展開の上限・循環は画面の報告に出す）。[issues] を報告の口へ流すのは、
 *   束を読んだアプリ（画面のパースもレンダラも流さない）。
 */
public class JsonUIComponentLibrary private constructor(
    /** 読んだ版。 */
    public val version: Int,
    private val definitions: Map<String, Definition>,
    /** パースの途中で見つかった問題。 */
    public val issues: List<JsonUIIssue>,
) {
    private data class Definition(val args: Map<String, JsonValue>, val body: JsonValue?, val readsNow: Boolean)

    override fun equals(other: Any?): Boolean =
        other is JsonUIComponentLibrary && version == other.version && definitions == other.definitions && issues == other.issues

    override fun hashCode(): Int = (version * 31 + definitions.hashCode()) * 31 + issues.hashCode()

    /** 束の部品の名前（UTF-16 の順）。 */
    public val names: List<String> get() = definitions.keys.sorted()

    /** 画面の部品の表に、束の部品として入れる形。 */
    internal val tableEntries: Map<String, JsonUIComponentTable.Definition> by lazy {
        definitions.mapValues { (_, d) -> JsonUIComponentTable.Definition(d.args, d.body, fromLibrary = true, readsNow = d.readsNow) }
    }

    public companion object {
        /** 読めるスキーマの版。 */
        public const val SUPPORTED_VERSION: Int = 1

        /** 部品の無い束。 */
        public val EMPTY: JsonUIComponentLibrary = JsonUIComponentLibrary(SUPPORTED_VERSION, emptyMap(), emptyList())

        /**
         * JSON 文字列からパースします。
         *
         * @throws io.github.flockstead.jsonui.core.JsonValueParseException JSON として不正。
         * @throws JsonUIDocumentException ルートがオブジェクトでない。
         */
        public fun parse(json: String): JsonUIComponentLibrary = parse(JsonValue.parse(json))

        /** JSON のバイト列（UTF-8）からパースします。 */
        public fun parse(bytes: ByteArray): JsonUIComponentLibrary = parse(JsonValue.parse(bytes))

        /** 読んだ JSON の値からパースします。ルートがオブジェクトでなければ [JsonUIDocumentException.RootIsNotAnObject] を投げます。 */
        public fun parse(json: JsonValue): JsonUIComponentLibrary {
            val root = json.objectValue ?: throw JsonUIDocumentException.RootIsNotAnObject
            val issues = mutableListOf<JsonUIIssue>()
            for (key in root.keys.sorted()) {
                if (key != "version" && key != "components") {
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_NODE, key, "unknown key '$key' in a component library")
                }
            }
            var version = SUPPORTED_VERSION
            // 画面の version と同じに読む（null も読めない値として報告する）。
            root["version"]?.let { v ->
                val n = v.numberValue
                if (n != null && n % 1.0 == 0.0 && n >= 1 && n <= 1_000_000) {
                    version = n.toInt()
                    if (version > SUPPORTED_VERSION) {
                        issues += JsonUIIssue(
                            JsonUIIssue.Code.UNSUPPORTED_VERSION,
                            "version",
                            "version $version is newer than $SUPPORTED_VERSION",
                        )
                    }
                } else {
                    issues += JsonUIIssue(JsonUIIssue.Code.INVALID_VERSION, "version", "version must be a positive integer")
                }
            }
            // 画面の `components` と同じに読み、中身を 1 回だけ確かめる（束の中の部品どうしで使える）。
            val table = JsonUIComponentTable.parse(root["components"], issues)
            val definitions = table.definitions.mapValues { (_, d) ->
                // 引数の既定値の `${}` は評価しない（文字のまま渡す）ので、中身だけを見る。
                Definition(d.args, d.body, JsonUINowClock.reads(JsonValue.Object(mapOf("body" to (d.body ?: JsonValue.Null)))))
            }
            return JsonUIComponentLibrary(version, definitions, issues)
        }
    }
}

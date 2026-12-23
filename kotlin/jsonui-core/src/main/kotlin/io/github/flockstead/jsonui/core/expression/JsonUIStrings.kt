package io.github.flockstead.jsonui.core.expression

import io.github.flockstead.jsonui.core.JsonValue

/**
 * 式の `t(key, 値…)` が引く、アプリの文言の表（16 節）。
 *
 * 端末やユーザー設定の言語に合わせた文言を、アプリが渡します（`strings.xml` を引く関数でも、
 * サーバから受け取った表でもよい）。言語を切り替えたら、新しい表を渡して描き直します。
 * 文言の中の `{0}`・`{1}`… は `t` の 2 つ目・3 つ目…の引数に置き換わります（`{{`・`}}` は `{`・`}` という文字）。
 *
 * @param lookup キーから文言を引く関数。無ければ `null` を返してください。
 */
public class JsonUIStrings(private val lookup: (String) -> String?) {
    /**
     * キー → 文言 の表で作ります。キーはコードポイントの並びが完全に同じものだけが当たります（正規化しない）。
     * Swift とそろえるため、正規等価なキー（NFC と NFD の「が」）は表にどちらか一方だけを置いてください。
     * 言語を切り替えるアプリは、今の言語を引く関数で作ってください（16 節）。
     */
    public constructor(table: Map<String, String> = emptyMap()) : this({ key: String -> table[key] })

    /** キーの文言。無ければ `null`。 */
    public fun string(key: String): String? = lookup(key)

    internal companion object {
        /**
         * `{番号}` を `args` の値で置き換えます。`args` に無い番号は空文字にして、その番号を `missing` に足します。
         * 結果が [JsonUITemplate.MAX_LENGTH]（UTF-16）を超えるときは、超えた時点でやめて `null` を返します
         * （`{0}{0}` の文言を入れ子の `t` で呼ぶと長さが倍々に伸びるので、連結と同じ上限で止める）。
         */
        fun format(template: String, args: List<JsonValue>, missing: MutableList<Int>): String? {
            val out = StringBuilder(minOf(template.length, JsonUITemplate.MAX_LENGTH))
            var i = 0
            while (i < template.length) {
                val c = template[i]
                if (c == '{' && i + 1 < template.length && template[i + 1] == '{') {
                    if (out.length + 1 > JsonUITemplate.MAX_LENGTH) return null
                    out.append('{')
                    i += 2
                    continue
                }
                if (c == '}' && i + 1 < template.length && template[i + 1] == '}') {
                    if (out.length + 1 > JsonUITemplate.MAX_LENGTH) return null
                    out.append('}')
                    i += 2
                    continue
                }
                if (c == '{') {
                    var j = i + 1
                    var index = 0L
                    while (j < template.length && template[j] in '0'..'9') {
                        // 大きすぎる番号は引数の数を超えるので、桁あふれしないよう頭打ちにする。
                        index = minOf(index * 10 + (template[j] - '0'), Int.MAX_VALUE.toLong())
                        j++
                    }
                    if (j > i + 1 && j < template.length && template[j] == '}') {
                        if (index < args.size) {
                            val text = JsonUITemplate.embed(args[index.toInt()])
                            if (out.length + text.length > JsonUITemplate.MAX_LENGTH) return null
                            out.append(text)
                        } else {
                            missing += index.toInt()
                        }
                        i = j + 1
                        continue
                    }
                }
                if (out.length + 1 > JsonUITemplate.MAX_LENGTH) return null
                out.append(c)
                i++
            }
            return out.toString()
        }
    }
}

package io.github.flockstead.jsonui.core.document

import io.github.flockstead.jsonui.core.JsonPath
import io.github.flockstead.jsonui.core.JsonUIStore
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.expression.ExpressionNode
import io.github.flockstead.jsonui.core.expression.JsonUIBinding
import io.github.flockstead.jsonui.core.expression.JsonUITemplate
import kotlin.math.floor

/**
 * 式の `env.now`（今の時刻。エポックからのミリ秒。仕様 5.4 節「今の時刻」）を、ライブラリが入れて進めるための判定。
 *
 * - 画面の式が `env.now` を読むときだけ入れて進める（読まない画面は描き直さない）。
 * - アプリが `env` に `now` を入れていれば、その値を使い、ライブラリは進めない（スクショ・テストで時刻を止める）。
 * - 進めるのは 1 秒ごと、時計の秒の切れ目で（同じ画面の複数のカウントダウンが同時に変わる）。
 * - 進めるのは画面が見えていて、アプリが前面にいる間だけ（レンダラが決める）。
 *
 * 時計を読むのはレンダラ。ここの関数は今の時刻を引数で受け取る（Swift の `JsonUINowClock` と同じ）。
 */
public object JsonUINowClock {
    /** `env` のキー。 */
    public const val KEY: String = "now"

    /** 進める間隔（ミリ秒）。 */
    public const val INTERVAL: Double = 1000.0

    /**
     * 画面の式が `env.now` を読むか。`state` の初めの値は式として読まないので見ない。
     *
     * `env.now`・`env['now']` のほか、`env` を丸ごと渡す・`env[式]` で引く式も、読むものとみなす（描き直しが要るかもしれない）。
     * 構文エラーの式は読まないものとみなす（評価しても `null`）。締め切りのイベント（`expiresAt` と `onExpire`）を持つノードも、
     * `env.now` で判定するので読むものとみなす（[JsonUIExpiry]）。
     */
    public fun reads(json: JsonValue): Boolean {
        val root = (json as? JsonValue.Object)?.fields ?: return false
        return root.any { (key, value) -> key != "state" && containsReader(value) }
    }

    /**
     * [node] を描くときに評価する式が `env.now` を読むか（[JsonUINode.readsNow]。仕様 5.4 節）。`env.now` だけが進んだとき、
     * レンダラは画面全体ではなく、これが真のノードだけを描き直す。
     *
     * 見るのは、そのノードの `props`・`visible`・`sticky`・`menu` と `swipeActions` の見出し・ほかのキー（`async` の `source` など）・部品の `args` と、
     * 子とスロットの `visible`・`sticky`（親が子を並べるときに評価する）。子の中身は子が自分で見る。イベントのアクション列と
     * `data` の `request` は描くときに評価しないので見ない。読み方の判定は [reads] と同じ。締め切りのイベントを持つノード
     * （[JsonUIExpiry.watches]）は、`env.now` が進むたびに判定し直すので読むとみなす。
     */
    public fun reads(node: JsonUINode): Boolean {
        val own = JsonUIExpiry.watches(node) ||
            node.propsBinding.readsNow() ||
            node.visible?.readsNow() == true ||
            node.sticky?.readsNow() == true ||
            node.menu.any { it.label.readsNow() } ||
            node.swipeActions?.buttons.orEmpty().any { it.label.readsNow() } ||
            node.fields.values.any(::containsReader) ||
            node.componentArgs?.binding?.readsNow() == true
        if (own) return true
        // 空の並びは empty の主軸の大きさで残りを分け合うかを決めるので、empty の props・部品の args も見る（仕様 14.1 節。#554）。
        val empty = node.slots["empty"]
        if (empty != null && (empty.propsBinding.readsNow() || empty.componentArgs?.binding?.readsNow() == true)) return true
        val placed = node.children.asSequence() + node.slots.values.asSequence()
        return placed.any { it.visible?.readsNow() == true || it.sticky?.readsNow() == true }
    }

    private fun JsonUIBinding.readsNow(): Boolean = when (this) {
        is JsonUIBinding.Constant -> false
        is JsonUIBinding.Template -> template.readsNow
        is JsonUIBinding.Array -> items.any { it.readsNow() }
        is JsonUIBinding.Object -> fields.values.any { it.readsNow() }
    }

    /** テンプレートの部分が `env.now` を読むか（[JsonUITemplate.readsNow]）。 */
    internal fun reads(parts: List<JsonUITemplate.Part>): Boolean = parts.any { part ->
        part is JsonUITemplate.Part.Expression && part.expression?.node?.readsEnv(KEY) == true
    }

    private fun containsReader(value: JsonValue): Boolean = when (value) {
        is JsonValue.Str -> JsonUITemplate.parse(value.value) { _, _ -> }?.parts.orEmpty().any { part ->
            part is JsonUITemplate.Part.Expression && part.expression?.node?.readsEnv(KEY) == true
        }
        is JsonValue.Array -> value.items.any(::containsReader)
        is JsonValue.Object -> JsonUIExpiry.watches(value.fields) || value.fields.values.any(::containsReader)
        else -> false
    }

    /** ライブラリが `env.now` を進めるか: 画面が読み、アプリの `env` がオブジェクトで `now` を持たないとき。 */
    public fun ticks(readsNow: Boolean, appEnv: JsonValue): Boolean = readsNow && appEnv is JsonValue.Object && KEY !in appEnv.fields

    /** 式から見える `env`: 進めるときはアプリの `env` に今の時刻（ミリ秒。小数は切り捨て）を足したもの。進めないときはアプリの `env` のまま。 */
    public fun env(appEnv: JsonValue, readsNow: Boolean, now: Double): JsonValue {
        if (!ticks(readsNow, appEnv) || appEnv !is JsonValue.Object) return appEnv
        return JsonValue.Object(appEnv.fields + (KEY to JsonValue.Number(floor(now))))
    }

    /**
     * 秒の切れ目で進めるときに入れる時刻（ミリ秒）。端末の時計 [now] を、その秒の切れ目（1000 の倍数）に切り捨ててそろえる。
     * 起きる時刻は待ちの遅れで毎回ずれるので、時計の値をそのまま入れると、押したときの `env.now` から足した締め切りとの差が
     * 刻みごとに 1 秒より少し多く減り、1 秒未満を切り捨てる `formatDuration` の表示が 10 → 08 と飛ぶ。
     * [previous]（今入っている `env.now`）が有限の数で、そろえた値から 1 秒未満の先なら、それを返す（早く起きても時刻を戻さない）。
     * 1 秒以上先なら（端末の時計が後ろへ直された）、そろえた値を返す（前の値に止まったままにしない）。
     * [now] が有限でなければ、[previous] が有限の数ならそれ、でなければ [now] を切り捨てたもの。
     * 出直したとき・前面に戻ったときの最初の値はそろえず、[env] にそのまま今の時刻を渡す（仕様 5.4 節）。
     */
    public fun tick(previous: JsonValue, now: Double): Double {
        val last = (previous as? JsonValue.Number)?.value?.takeIf { it.isFinite() }
        if (!now.isFinite()) return last ?: floor(now)
        val aligned = floor(now / INTERVAL) * INTERVAL
        return if (last != null && last >= aligned && last < aligned + INTERVAL) last else aligned
    }

    /**
     * `reloadOn` で見張る値（仕様 11 節）。`env` を丸ごと見張るときは `now` を除いて比べる（`env.now` が進むたびに読み直さない。
     * 今の時刻で読み直したいなら `env.now` と書く）。ほかのパスはそのまま。
     */
    public fun watched(value: JsonValue, path: JsonPath): JsonValue {
        if (path.segments != listOf(JsonUIStore.ENV_SCOPE) || value !is JsonValue.Object || KEY !in value.fields) return value
        return JsonValue.Object(value.fields - KEY)
    }

    /**
     * `env` が [old] から [new] に変わったとき、変わったのが `now` だけか（[watched] で `now` を除いて比べ、同じなら真）。
     * 真なら、レンダラは `env.now` を読むノード（[JsonUINode.readsNow]）だけを描き直し、偽なら変わったキーを読むノードを描き直す（仕様 2.2 節・5.4 節）。
     * 比べ方は式の `==`（[JsonValue.strictlyEquals]。NFC と NFD は別、数は値で比べる）。
     */
    public fun onlyNowChanged(old: JsonValue, new: JsonValue): Boolean {
        val path = JsonPath.of(JsonUIStore.ENV_SCOPE)
        return watched(old, path).strictlyEquals(watched(new, path))
    }

    /** 次に進めるまでの待ち（ミリ秒）。次の秒の切れ目まで（ちょうど切れ目なら 1 秒後）。1〜1000。 */
    public fun delay(now: Double): Double {
        if (!now.isFinite()) return INTERVAL
        val rest = now - floor(now / INTERVAL) * INTERVAL
        return INTERVAL - floor(rest)
    }
}

/** `env` の [key] を読むか（`env` を丸ごと使う・式で引くときも読むとみなす）。 */
internal fun ExpressionNode.readsEnv(key: String): Boolean = when (this) {
    is ExpressionNode.Literal -> false
    is ExpressionNode.Identifier -> name == "env"
    is ExpressionNode.Member -> if (base == ExpressionNode.Identifier("env")) name == key else base.readsEnv(key)
    is ExpressionNode.Index -> {
        val literal = (index as? ExpressionNode.Literal)?.value as? JsonValue.Str
        if (base == ExpressionNode.Identifier("env") && literal != null) literal.value == key else base.readsEnv(key) || index.readsEnv(key)
    }
    is ExpressionNode.Call -> args.any { it.readsEnv(key) }
    is ExpressionNode.Unary -> operand.readsEnv(key)
    is ExpressionNode.Binary -> left.readsEnv(key) || right.readsEnv(key)
    is ExpressionNode.Conditional -> condition.readsEnv(key) || then.readsEnv(key) || otherwise.readsEnv(key)
}

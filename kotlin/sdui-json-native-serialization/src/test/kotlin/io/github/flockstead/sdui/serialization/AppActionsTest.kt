package io.github.flockstead.sdui.serialization

import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.core.SduiIssue
import io.github.flockstead.sdui.core.action.SduiActionHandler
import io.github.flockstead.sdui.core.action.SduiActionResult
import io.github.flockstead.sdui.core.action.SduiError
import io.github.flockstead.sdui.core.document.SduiAction
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.serializer
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlin.time.Instant

/** 文字列の値の enum（Swift は `String` の生の値の enum）。 */
@Serializable
private enum class TableColumns {
    @SerialName("2")
    TWO,

    @SerialName("3")
    THREE,
}

/** 表の型（Swift の `AppActionsTests` と同じ宣言）。 */
@Serializable
private sealed interface TableAction : SduiAppAction {
    @Serializable
    data class AddFavorite(val id: String) : TableAction

    @Serializable
    data class SetCount(val count: Int) : TableAction

    @Serializable
    data object Logout : TableAction

    @Serializable
    data class Rate(val stars: Int, val comment: String? = null) : TableAction

    @Serializable
    data class SetLimits(val limits: Map<String, Int>) : TableAction

    @Serializable
    data class SetId(val id: Long) : TableAction

    @Serializable
    data class Tune(val rate: Double? = null) : TableAction

    @Serializable
    data class Search(@SerialName("キーワード") val keyword: String) : TableAction

    @Serializable
    data class Contact(val kind: TableContactKind) : TableAction

    @Serializable
    data class Remind(val at: Instant) : TableAction

    @Serializable
    data class SetTags(val tags: List<Int>) : TableAction

    @Serializable
    data class SetColumns(val columns: TableColumns) : TableAction

    @Serializable
    data class SetCaps(val caps: TableCaps) : TableAction
}

/** 表の文字列の enum（Swift は `String` の raw value）。 */
@Serializable
private enum class TableContactKind {
    @SerialName("でんわ")
    PHONE,
}

/** 辞書を 1 つだけ包んだ型（JSON では中身の辞書をそのまま書く。Swift の `Caps` と同じ形）。 */
@Serializable
@JvmInline
private value class TableCaps(val byName: Map<String, Int>)

/** sealed でない型（読めない）。 */
@Serializable
private data class NotSealed(val id: String) : SduiAppAction

/** 別の sealed に同じ名前の子がある型（読めない）。 */
@Serializable
private sealed interface Clashing : SduiAppAction {
    @Serializable
    sealed interface Cart : Clashing {
        @Serializable
        data object Add : Cart
    }

    @Serializable
    sealed interface Favorite : Clashing {
        @Serializable
        data object Add : Favorite
    }
}

/** 表の decoded の形。 */
private fun TableAction.described(): JsonValue = when (this) {
    is TableAction.AddFavorite -> JsonValue.Object(mapOf("id" to JsonValue.Str(id)))
    is TableAction.SetCount -> JsonValue.Object(mapOf("count" to JsonValue.Number(count.toDouble())))
    TableAction.Logout -> JsonValue.Object(emptyMap())
    is TableAction.Rate -> JsonValue.Object(
        mapOf("stars" to JsonValue.Number(stars.toDouble()), "comment" to (comment?.let { JsonValue.Str(it) } ?: JsonValue.Null)),
    )
    is TableAction.SetLimits -> JsonValue.Object(
        mapOf("limits" to JsonValue.Object(limits.mapValues { JsonValue.Number(it.value.toDouble()) })),
    )
    is TableAction.SetId -> JsonValue.Object(mapOf("id" to JsonValue.Str(id.toString())))
    is TableAction.Tune -> JsonValue.Object(mapOf("rate" to (rate?.let { JsonValue.Number(it) } ?: JsonValue.Null)))
    is TableAction.Search -> JsonValue.Object(mapOf("キーワード" to JsonValue.Str(keyword)))
    is TableAction.Contact -> JsonValue.Object(mapOf("kind" to JsonValue.Str("でんわ")))
    is TableAction.Remind -> JsonValue.Object(mapOf("at" to JsonValue.Number(at.toEpochMilliseconds().toDouble())))
    is TableAction.SetTags -> JsonValue.Object(mapOf("tags" to JsonValue.Array(tags.map { JsonValue.Number(it.toDouble()) })))
    is TableAction.SetColumns -> JsonValue.Object(mapOf("columns" to JsonValue.Str(if (columns == TableColumns.TWO) "2" else "3")))
    is TableAction.SetCaps -> JsonValue.Object(
        mapOf("caps" to JsonValue.Object(caps.byName.mapValues { JsonValue.Number(it.value.toDouble()) })),
    )
}

/** 表の params に、JSON に書けない数（`nonFinite` のキー → `"NaN"`・`"Infinity"`・`"-Infinity"`）を入れる。 */
private fun paramsWithNonFinite(c: JsonValue): JsonValue {
    val params = c["params"] ?: JsonValue.Null
    val numbers = c["nonFinite"]?.objectValue ?: return params
    val fields = params.objectValue ?: return params
    return JsonValue.Object(fields + numbers.mapNotNull { (key, text) -> text.stringValue?.toDoubleOrNull()?.let { key to JsonValue.Number(it) } })
}

/** 親をクラスの中に置き、子をその外（同じパッケージ）に置いた型。 */
private class ScreenModel {
    @Serializable
    sealed interface Action : SduiAppAction
}

@Serializable
private data object Reload : ScreenModel.Action

/** `.` を含む書いた名前（そのまま使う）。 */
@Serializable
@SerialName("shop.open")
private data class ShopOpen(val id: String) : ScreenModel.Action

@Serializable
private data class Address(val label: String, val zip: String?, val parts: List<String> = listOf("が", "❤️"))

private fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(pairs.toMap())

/** `schema/samples/app-types/actions.json`。Swift 側（`AppActionsTests`）と同じ表・同じ判定。 */
class AppActionsTest {
    private fun cases(): List<JsonValue> {
        val root = File(System.getProperty("sdui.samplesDir") ?: fail("sdui.samplesDir is not set"))
        val table = JsonValue.parse(File(root, "app-types/actions.json").readBytes())
        return table["cases"]?.arrayValue ?: fail("cases are missing")
    }

    @Test
    fun decodesTheTable() {
        val cases = cases()
        assertTrue(cases.size > 20)
        val handler = sduiAppActions<TableAction> { }
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val action = c["action"]?.stringValue ?: fail(name)
            val expect = c["expect"] ?: JsonValue.Null
            when (val result = handler.decode(action, paramsWithNonFinite(c))) {
                is SduiAppDecoding.Decoded -> {
                    val decoded = expect["decoded"] ?: fail("$name: got ${result.value}")
                    assertTrue(decoded.strictlyEquals(result.value.described()), "$name: got ${result.value}")
                }
                SduiAppDecoding.Unknown -> assertEquals(JsonValue.Str("unknown"), expect, name)
                is SduiAppDecoding.Mismatch -> assertEquals(JsonValue.Str("mismatch"), expect, "$name: ${result.reason}")
            }
        }
    }

    @Test
    fun namesComeFromTheClassNames() {
        val parent = "com.example.AppAction"
        assertEquals("addFavorite", SduiAppDecoder.jsonName("com.example.AppAction.AddFavorite", parent))
        assertEquals("logout", SduiAppDecoder.jsonName("com.example.Logout", parent))
        assertEquals("leaf", SduiAppDecoder.jsonName("com.example.Other.Leaf", parent))
        assertEquals("add_favorite", SduiAppDecoder.jsonName("add_favorite", parent))
        // @SerialName で書いた `.` を含む名前はそのまま（親のパッケージで始まらない）。
        assertEquals("cafe.product", SduiAppDecoder.jsonName("cafe.product", parent))
        assertEquals("logout", SduiAppDecoder.jsonName("Outer.Logout", "Outer"))
        // 親のパッケージで始まる書いた名前は、コンパイラが付けた名前と見分けられないので縮める（契約）。
        assertEquals("product", SduiAppDecoder.jsonName("com.example.product", parent))
        // 既定のパッケージの親では、`.` を含む名前はどれも縮める（契約）。
        assertEquals("product", SduiAppDecoder.jsonName("cafe.product", "AppAction"))
        // パッケージを渡せば、親の serialName（クラスの中の親・@SerialName を付けた親）から推測しない。
        assertEquals("reload", SduiAppDecoder.jsonName("com.example.Reload", "com.example.Screen.Action", "com.example"))
        assertEquals("foo", SduiAppDecoder.jsonName("com.example.Action.Foo", "api.Action", "com.example"))
        assertEquals("cafe.product", SduiAppDecoder.jsonName("cafe.product", "Action", "com.example"))
    }

    /** 親をクラスの中に置き、子をその外に置いた型でも、子のクラスの名前で引く（親のパッケージは本物を使う）。 */
    @Test
    fun parentInsideAClass() {
        val decoder = SduiAppDecoder(serializer<ScreenModel.Action>())
        assertEquals("io.github.flockstead.sdui.serialization", decoder.packageName)
        assertTrue(decoder.knows("reload"))
        assertTrue(decoder.knows("shop.open"))
        assertEquals(SduiAppDecoding.Decoded(Reload), decoder.decode("reload", JsonValue.Object(emptyMap())))
    }

    /** 読めたら perform を呼んで Handled、形が合わなければ呼ばずに Failed、名前が無い custom とほかのアクションは next へ。 */
    @Test
    fun handlerRoutesByTheDecodingResult() = runBlocking {
        val performed = mutableListOf<TableAction>()
        val forwarded = mutableListOf<String>()
        val next = SduiActionHandler { action ->
            forwarded += action.typeName
            SduiActionResult.Handled(JsonValue.Str("next"))
        }
        val handler = sduiAppActions<TableAction>(next) { action ->
            performed += action
            if (action == TableAction.SetCount(0)) throw SduiError("zero", JsonValue.Number(1.0))
            if (action == TableAction.SetCount(-1)) throw IllegalStateException("boom")
            if (action == TableAction.SetCount(-2)) withTimeout(1) { kotlinx.coroutines.delay(1000) }
        }
        suspend fun run(name: String, params: JsonValue) = handler.handle(SduiAction.Custom(name, params))

        assertEquals(SduiActionResult.Handled(), run("addFavorite", obj("id" to JsonValue.Str("が"))))
        val mismatch = run("addFavorite", obj("id" to JsonValue.Number(1.0)))
        assertTrue(mismatch is SduiActionResult.Failed && mismatch.error.message.startsWith("addFavorite: params do not match"), "$mismatch")
        assertEquals(SduiActionResult.Failed(SduiError("zero", JsonValue.Number(1.0))), run("setCount", obj("count" to JsonValue.Number(0.0))))
        assertEquals(SduiActionResult.Failed(SduiError("setCount failed")), run("setCount", obj("count" to JsonValue.Number(-1.0))))
        // 取り消されていない列に届いた取り消しの例外（時間切れ）は、ふつうの失敗。
        assertEquals(SduiActionResult.Failed(SduiError("setCount failed")), run("setCount", obj("count" to JsonValue.Number(-2.0))))
        assertEquals(SduiActionResult.Handled(JsonValue.Str("next")), run("share", obj()))
        assertEquals(SduiActionResult.Handled(JsonValue.Str("next")), handler.handle(SduiAction.Toast(JsonValue.Str("x"))))
        assertEquals(
            listOf<TableAction>(TableAction.AddFavorite("が"), TableAction.SetCount(0), TableAction.SetCount(-1), TableAction.SetCount(-2)),
            performed,
        )
        assertEquals(listOf("custom", "toast"), forwarded)

        val alone = sduiAppActions<TableAction> { }
        assertEquals(SduiActionResult.NotHandled, alone.handle(SduiAction.Custom("share", obj())))
        Unit
    }

    /** 形が合わないときと、読めない形の型は、invalidAction を報告する（場所は custom:<名前>）。 */
    @Test
    fun reportsMismatchesAndUnsupportedTypes() = runBlocking {
        val issues = mutableListOf<SduiIssue>()
        val handler = sduiAppActions<TableAction>(report = { issues += it }) { }
        handler.handle(SduiAction.Custom("setCount", obj("count" to JsonValue.Str("3"))))
        handler.handle(SduiAction.Custom("share", obj()))
        assertEquals(listOf("invalidAction@custom:setCount"), issues.map { "${it.code.rawValue}@${it.location}" })

        issues.clear()
        val notSealed = sduiAppActions<NotSealed>(report = { issues += it }) { fail("must not run") }
        assertEquals(SduiActionResult.NotHandled, notSealed.handle(SduiAction.Custom("notSealed", obj("id" to JsonValue.Str("x")))))
        val clashing = sduiAppActions<Clashing>(report = { issues += it }) { fail("must not run") }
        assertEquals(SduiActionResult.NotHandled, clashing.handle(SduiAction.Custom("add", obj())))
        assertEquals(listOf("invalidAction@custom:notSealed", "invalidAction@custom:add"), issues.map { "${it.code.rawValue}@${it.location}" })
    }

    /** 列が取り消されたら、取り消しを投げ直す（失敗に変えない）。 */
    @Test
    fun cancellationOfTheRunIsRethrown() {
        val handler = sduiAppActions<TableAction> { throw CancellationException("cancelled") }
        var rethrown = false
        runBlocking {
            val job = launch {
                try {
                    coroutineContext[kotlinx.coroutines.Job]?.cancel()
                    handler.handle(SduiAction.Custom("logout", obj()))
                } catch (e: CancellationException) {
                    rethrown = true
                    throw e
                }
            }
            job.join()
        }
        assertTrue(rethrown)
    }

    /** result で渡した処理が返した値を Handled の値にする（null のプロパティはキーを書かない）。JSON にできない値は Failed にして報告する。 */
    @Test
    fun returnedValuesBecomeTheResult() = runBlocking {
        val issues = mutableListOf<SduiIssue>()
        val handler = sduiAppActions<TableAction>(report = { issues += it }, result = { action ->
            when (action) {
                is TableAction.AddFavorite -> sduiValue(Address(label = action.id, zip = null))
                is TableAction.SetCount -> sduiValue(if (action.count == -1) Double.NaN else action.count.toDouble())
                TableAction.Logout -> JsonValue.Null
                is TableAction.Rate -> action.described()
                is TableAction.SetLimits, is TableAction.SetId, is TableAction.Tune, is TableAction.Search, is TableAction.Contact,
                is TableAction.Remind, is TableAction.SetTags, is TableAction.SetColumns, is TableAction.SetCaps,
                -> JsonValue.Null
            }
        })
        suspend fun run(name: String, params: JsonValue) = handler.handle(SduiAction.Custom(name, params))

        val address = JsonValue.parse("""{"label": "東京都🗼", "parts": ["が", "❤️"]}""")
        assertEquals(SduiActionResult.Handled(address), run("addFavorite", obj("id" to JsonValue.Str("東京都🗼"))))
        assertEquals(SduiActionResult.Handled(JsonValue.Number(3.0)), run("setCount", obj("count" to JsonValue.Number(3.0))))
        assertEquals(SduiActionResult.Handled(JsonValue.Null), run("logout", obj()))
        assertEquals(
            SduiActionResult.Handled(obj("stars" to JsonValue.Number(5.0), "comment" to JsonValue.Null)),
            run("rate", obj("stars" to JsonValue.Number(5.0))),
        )
        assertEquals(
            SduiActionResult.Failed(SduiError("setCount: the result cannot be encoded")),
            run("setCount", obj("count" to JsonValue.Number(-1.0))),
        )
        assertEquals(listOf("invalidAction@custom:setCount"), issues.map { "${it.code.rawValue}@${it.location}" })
    }

    /** 後ろに置いたラムダは値を返さない形（最後の式が値でも、result は null）。 */
    @Test
    fun aTrailingLambdaDoesNotReturnTheResult() = runBlocking {
        val handler = sduiAppActions<TableAction> { JsonValue.Str("捨てる") }
        assertEquals(SduiActionResult.Handled(), handler.handle(SduiAction.Custom("logout", obj())))
    }

    /** コンストラクタの result の形も同じ。結果を返さない形の中の sduiValue の失敗は、ふつうの失敗（報告しない）。 */
    @Test
    fun constructorsAndEncodingFailuresInsidePerform() = runBlocking {
        val issues = mutableListOf<SduiIssue>()
        val withResult = SduiAppActions(serializer<TableAction>(), result = { JsonValue.Str("値") })
        assertEquals(SduiActionResult.Handled(JsonValue.Str("値")), withResult.handle(SduiAction.Custom("logout", obj())))
        val plain = SduiAppActions(serializer<TableAction>(), report = { issues += it }) { sduiValue(Double.NaN) }
        assertEquals(SduiActionResult.Failed(SduiError("logout failed")), plain.handle(SduiAction.Custom("logout", obj())))
        assertEquals(emptyList(), issues)
    }
}

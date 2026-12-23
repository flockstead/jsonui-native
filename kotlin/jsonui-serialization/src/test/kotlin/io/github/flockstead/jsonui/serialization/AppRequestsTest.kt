package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIDataFetcher
import io.github.flockstead.jsonui.core.action.JsonUIError
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** 表の型（Swift の `AppRequestsTests` と同じ宣言）。 */
@Serializable
private sealed interface TableRequest : JsonUIAppRequest {
    @Serializable
    data class Product(val id: String) : TableRequest

    @Serializable
    data class Reviews(val id: String, val cursor: String? = null) : TableRequest

    @Serializable
    data object Featured : TableRequest

    @Serializable
    data class Count(val limit: Int) : TableRequest

    @Serializable
    data object Raw : TableRequest

    /** JVM のクラス名に日本語を使わず、JSON の名前を @SerialName で書く（Swift は case ごはん）。 */
    @Serializable
    @SerialName("ごはん")
    data object Rice : TableRequest

    @Serializable
    data object Spellings : TableRequest
}

/** JSON の名前に `.` がある型（Swift の `DottedRequest` と同じ宣言。`@SerialName` で書く）。 */
@Serializable
private sealed interface DottedRequest : JsonUIAppRequest {
    @Serializable
    @SerialName("cafe.products")
    data object CafeProducts : DottedRequest

    @Serializable
    @SerialName("cafe.product")
    data class CafeProduct(val id: String) : DottedRequest
}

@Serializable
private data class Item(
    val id: String,
    val name: String,
    val price: Int,
    val tags: List<String>,
    val note: String?,
    val rating: Double,
    val inStock: Boolean,
    val counts: Map<String, Int>,
)

@Serializable
private data class Review(val stars: Int, val text: String, val helpful: Int = 0)

@Serializable
private data class Page(val items: List<Review>, val next: String?)

@Serializable
private sealed interface Discount {
    @Serializable
    data class Coupon(val type: String) : Discount
}

@Serializable
private data class DiscountResponse(val item: Discount)

/** 表の応答（Swift と同じ）。 */
private fun respond(request: TableRequest): JsonValue = when (request) {
    is TableRequest.Product -> jsonUIValue(Item(request.id, "珈琲", 480, listOf("hot", "🍵"), null, 4.5, true, mapOf("hot" to 1, "珈琲" to 2)))
    is TableRequest.Reviews -> jsonUIValue(Page(listOf(Review(5, request.id)), request.cursor))
    TableRequest.Featured -> jsonUIValue(listOf("が", "❤️"))
    is TableRequest.Count -> if (request.limit == -1) jsonUIValue(Double.NaN) else jsonUIValue(request.limit)
    TableRequest.Raw -> JsonValue.Object(
        mapOf("a" to JsonValue.Null, "b" to JsonValue.Array(listOf(JsonValue.Number(1.0), JsonValue.Object(mapOf("c" to JsonValue.Str("が")))))),
    )
    TableRequest.Rice -> jsonUIValue(listOf("🍚"))
    // 正規等価な 2 つの綴りのキー（NFC の「が」→ 1、NFD の「か + U+3099」→ 2 の順）。
    TableRequest.Spellings -> jsonUIValue(mapOf("\u304c" to 1, "\u304b\u3099" to 2))
}

/** 名前が型に無いリクエストを受ける。 */
private object Next : JsonUIDataFetcher {
    override suspend fun fetch(request: JsonValue): JsonValue = JsonValue.Str("next")

    override fun values(request: JsonValue): Flow<JsonValue> = flowOf(JsonValue.Str("subscribed"))
}

/** sealed でない型（読めない）。 */
@Serializable
private data class NotSealedRequest(val endpoint: String) : JsonUIAppRequest

@Serializable
private data class EnvSample(
    val locale: String,
    val loggedIn: Boolean,
    val unread: Int,
    val nickname: String?,
    @Serializable(with = JsonUIValueSerializer::class) val route: JsonValue,
)

private fun requestObj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(pairs.toMap())

private suspend fun failure(block: suspend () -> JsonValue): JsonUIError = try {
    fail("got ${block()}")
} catch (e: JsonUIError) {
    e
}

/** `schema/samples/app-types/requests.json`。Swift 側（`AppRequestsTests`）と同じ表・同じ判定。 */
class AppRequestsTest {
    private fun cases(): List<JsonValue> {
        val root = File(System.getProperty("jsonui.samplesDir") ?: fail("jsonui.samplesDir is not set"))
        val table = JsonValue.parse(File(root, "app-types/requests.json").readBytes())
        return table["cases"]?.arrayValue ?: fail("cases are missing")
    }

    @Test
    fun fetchesTheTable() = runBlocking {
        val cases = cases()
        assertTrue(cases.size > 20)
        val fetcher = jsonUIAppRequests<TableRequest>(Next) { respond(it) }
        for (c in cases) {
            val name = c["name"]?.stringValue ?: "?"
            val request = c["request"] ?: JsonValue.Null
            val expect = c["expect"] ?: JsonValue.Null
            // 購読は next の行だけ next に渡す。
            assertEquals(expect == JsonValue.Str("next"), fetcher.values(request) != null, "$name: values")
            try {
                val value = fetcher.fetch(request)
                if (expect == JsonValue.Str("next")) {
                    assertEquals(JsonValue.Str("next"), value, name)
                } else {
                    val response = expect["response"] ?: fail("$name: got $value")
                    assertTrue(response.strictlyEquals(value), "$name: got $value")
                }
            } catch (e: JsonUIError) {
                val message = expect["error"]?.stringValue
                if (message != null) {
                    assertEquals(JsonUIError(message), e, name)
                } else {
                    assertEquals(JsonValue.Str("mismatch"), expect, "$name: ${e.message}")
                    val endpoint = request["endpoint"]?.stringValue ?: "?"
                    assertTrue(e.message.startsWith("$endpoint: params do not match: "), "$name: ${e.message}")
                }
            }
        }
    }

    /** `@SerialName` で書いた `.` を含む名前はそのまま引く（最後の区切りだけの名前・クラスの名前では引かない。Swift と同じ）。 */
    @Test
    fun serialNamesWithDotsAreKept() = runBlocking {
        val fetcher = jsonUIAppRequests<DottedRequest>(Next) { request ->
            when (request) {
                DottedRequest.CafeProducts -> JsonValue.Str("all")
                is DottedRequest.CafeProduct -> JsonValue.Str(request.id)
            }
        }
        assertEquals(JsonValue.Str("all"), fetcher.fetch(requestObj("endpoint" to JsonValue.Str("cafe.products"))))
        val one = requestObj("endpoint" to JsonValue.Str("cafe.product"), "params" to requestObj("id" to JsonValue.Str("珈琲")))
        assertEquals(JsonValue.Str("珈琲"), fetcher.fetch(one))
        for (other in listOf("product", "products", "cafeProduct")) {
            val request = requestObj("endpoint" to JsonValue.Str(other), "params" to requestObj("id" to JsonValue.Str("x")))
            assertEquals(JsonValue.Str("next"), fetcher.fetch(request), other)
        }
        try {
            val value = fetcher.fetch(requestObj("endpoint" to JsonValue.Str("cafe.product")))
            fail("got $value")
        } catch (e: JsonUIError) {
            assertTrue(e.message.startsWith("cafe.product: params do not match: "), e.message)
        }
    }

    /** 購読を next に渡すときは、next の流れをそのまま返す。next が無ければ購読しない。 */
    @Test
    fun subscriptionsGoToNext() = runBlocking {
        val fetcher = jsonUIAppRequests<TableRequest>(Next) { respond(it) }
        val values = withTimeout(5_000) { fetcher.values(requestObj("endpoint" to JsonValue.Str("share")))?.toList() }
        assertEquals(listOf<JsonValue>(JsonValue.Str("subscribed")), values)
        assertNull(jsonUIAppRequests<TableRequest> { respond(it) }.values(requestObj("screen" to JsonValue.Str("home"))))
        assertNull(jsonUIAppRequests<NotSealedRequest>(Next) { JsonValue.Null }.values(requestObj("endpoint" to JsonValue.Str("x"))))
    }

    /** 形が合わない・応答を JSON にできない・読めない形の型は、invalidDataSource を報告する（場所は request:<名前>）。 */
    @Test
    fun reportsInvalidRequests() = runBlocking {
        val issues = mutableListOf<JsonUIIssue>()
        val fetcher = jsonUIAppRequests<TableRequest>(Next, report = { issues += it }) { respond(it) }
        val count = { n: JsonValue -> requestObj("endpoint" to JsonValue.Str("count"), "params" to requestObj("limit" to n)) }
        runCatching { fetcher.fetch(count(JsonValue.Str("3"))) }
        runCatching { fetcher.fetch(count(JsonValue.Number(-1.0))) }
        runCatching { fetcher.fetch(requestObj("endpoint" to JsonValue.Str("share"))) }
        runCatching { fetcher.fetch(requestObj("endpoint" to JsonValue.Str("featured"))) }
        val notSealed = jsonUIAppRequests<NotSealedRequest>(report = { issues += it }) { JsonValue.Null }
        runCatching { notSealed.fetch(requestObj("endpoint" to JsonValue.Str("x"))) }
        assertEquals(
            listOf("invalidDataSource@request:count", "invalidDataSource@request:count", "invalidDataSource@request:x"),
            issues.map { "${it.code.rawValue}@${it.location}" },
        )
    }

    /** next が無いときの失敗・perform のエラー・JSON にできない応答・読めない形の型。 */
    @Test
    fun failures() = runBlocking {
        val alone = jsonUIAppRequests<TableRequest> { request ->
            if (request == TableRequest.Count(0)) throw JsonUIError("zero", JsonValue.Number(1.0))
            if (request == TableRequest.Count(1)) jsonUIValue(Double.NaN) else JsonValue.Number(1.0)
        }
        assertEquals(
            JsonUIError("unknown endpoint: share", JsonValue.Str("share")),
            failure { alone.fetch(requestObj("endpoint" to JsonValue.Str("share"))) },
        )
        assertEquals(JsonUIError("unknown request"), failure { alone.fetch(requestObj("screen" to JsonValue.Str("home"))) })
        val count = { n: Double -> requestObj("endpoint" to JsonValue.Str("count"), "params" to requestObj("limit" to JsonValue.Number(n))) }
        assertEquals(JsonUIError("zero", JsonValue.Number(1.0)), failure { alone.fetch(count(0.0)) })
        assertEquals(JsonUIError("count: the response cannot be encoded"), failure { alone.fetch(count(1.0)) })

        val notSealed = jsonUIAppRequests<NotSealedRequest>(Next) { fail("must not run") }
        assertTrue(failure { notSealed.fetch(requestObj("endpoint" to JsonValue.Str("notSealedRequest"))) }.message.contains("is not a sealed"))
        // endpoint の無いリクエストは、読めない型でも next へ。
        assertEquals(JsonValue.Str("next"), notSealed.fetch(requestObj("screen" to JsonValue.Str("home"))))
    }

    /** 取り消しは失敗の文言に変えずに投げ直す。 */
    @Test
    fun cancellationIsRethrown() = runBlocking {
        val fetcher = jsonUIAppRequests<TableRequest> { throw CancellationException("cancelled") }
        try {
            fetcher.fetch(requestObj("endpoint" to JsonValue.Str("featured")))
            fail("must throw")
        } catch (e: CancellationException) {
            assertEquals("cancelled", e.message)
        }
    }

    /** env に渡す値を型で書ける（Swift の JsonValue(encoding:) と同じ）。null は書かず、JsonValue はそのまま、JSON にできない値は投げる。 */
    @Test
    fun encodingAnEnv() {
        val sample = EnvSample(locale = "ja", loggedIn = true, unread = 3, nickname = null, route = requestObj("id" to JsonValue.Str("が❤️")))
        val env = jsonUIValue(sample)
        val expected = JsonValue.parse("""{"locale": "ja", "loggedIn": true, "unread": 3, "route": {"id": "が❤️"}}""")
        assertTrue(expected.strictlyEquals(env), "$env")
        assertEquals(JsonValue.Str("そのまま"), jsonUIValue(JsonUIValueSerializer, JsonValue.Str("そのまま")))
        assertTrue(runCatching { jsonUIValue(JsonUIValueSerializer, JsonValue.Number(Double.NaN)) }.exceptionOrNull() is IllegalArgumentException)
        assertTrue(runCatching { jsonUIValue(mapOf("rate" to Double.NaN)) }.exceptionOrNull() is IllegalArgumentException)
    }

    /** sealed の子に、判別のキーと同じ名前のプロパティがあるときも、書いてあるとおり [IllegalArgumentException] にする。 */
    @Test
    fun aPropertyThatClashesWithTheDiscriminatorIsAnEncodingFailure() {
        val error = runCatching { jsonUIValue(DiscountResponse(Discount.Coupon("percent"))) }.exceptionOrNull()
        assertTrue(error is IllegalArgumentException, "$error")
    }

    /**
     * JsonUI の値として読めない数（有限でない `1e400`。`JsonValue.parse` は失敗にする）を含む JSON を [JsonUIValueSerializer] で
     * 読んだら、値を丸ごと黙って `null` にせず、読む側の失敗にする。
     */
    @Test
    fun unreadableNumbersInAJsonValueFieldFailInsteadOfBecomingNull() {
        val text = """{"locale": "ja", "loggedIn": true, "unread": 3, "nickname": null, "route": {"id": "が❤️", "price": 1e400}}"""
        assertTrue(runCatching { JsonValue.parse(text) }.isFailure, "JsonValue.parse must fail")
        val decoded = runCatching { Json.decodeFromString(EnvSample.serializer(), text) }
        assertTrue(decoded.exceptionOrNull() is SerializationException, "got $decoded")
    }
}

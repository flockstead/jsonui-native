package io.github.flockstead.jsonui.serialization

import io.github.flockstead.jsonui.core.JsonUIIssue
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.core.action.JsonUIActionResult
import io.github.flockstead.jsonui.core.document.JsonUIAction
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.serializer
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlin.test.fail

/** `Char` の値を持つアクション（kotlinx.serialization は `Char` を長さ 1 の文字列として読む）。 */
@Serializable
private sealed interface KeyAction : JsonUIAppAction {
    @Serializable
    data class Press(val key: Char) : KeyAction
}

/** `Char` の値を持つ行き先。 */
@Serializable
private sealed interface KeyRoute : JsonUIAppRoute {
    @Serializable
    data class Press(val key: Char) : KeyRoute
}

/** アプリがよく書く、`java.time.Instant` を文字列で読む serializer（読めない文字列は `DateTimeParseException` を投げる）。 */
private object InstantSerializer : KSerializer<Instant> {
    override val descriptor = PrimitiveSerialDescriptor("java.time.Instant", PrimitiveKind.STRING)

    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())

    override fun deserialize(decoder: Decoder): Instant = Instant.parse(decoder.decodeString())
}

/** 日時を持つアクション・行き先。 */
@Serializable
private sealed interface RemindAction : JsonUIAppAction {
    @Serializable
    data class Remind(@Serializable(with = InstantSerializer::class) val at: Instant) : RemindAction
}

@Serializable
private sealed interface RemindRoute : JsonUIAppRoute {
    @Serializable
    data class Remind(@Serializable(with = InstantSerializer::class) val at: Instant) : RemindRoute
}

/** 利用者が打った値（メール・パスワード）を `params` で受けるアクション。 */
@Serializable
private sealed interface LoginAction : JsonUIAppAction {
    @Serializable
    data class Login(val email: String, val password: String, val remember: Boolean) : LoginAction
}

/** 入れ子の値を持つアクション（理由の場所を確かめる）。 */
@Serializable
private data class Inner(val name: String, val n: Int)

@Serializable
private enum class Tone { WARM, COOL }

@Serializable
private sealed interface NestedAction : JsonUIAppAction {
    @Serializable
    data class Save(
        val inner: Inner,
        val list: List<Inner> = emptyList(),
        val counts: Map<String, Int> = emptyMap(),
        val tone: Tone? = null,
    ) : NestedAction
}

private fun obj(vararg pairs: Pair<String, JsonValue>): JsonValue = JsonValue.Object(pairs.toMap())

/**
 * サーバの JSON（`params`）が何であっても、型で読む部品は例外を外に出さず、形が合わないものとして扱う。
 * 理由の文言は、値（利用者が打った文字など）を写さない（Swift の理由は、キーの場所だけを書く）。
 */
class AppDecoderBoundaryTest {
    /** `Char` の `params` に空文字が来ると、kotlinx.serialization の `NoSuchElementException` が `decode` から漏れる。 */
    @Test
    fun anEmptyStringForACharDoesNotMatchInsteadOfThrowing() {
        val decoded = try {
            JsonUIAppDecoder(serializer<KeyAction>()).decode("press", obj("key" to JsonValue.Str("")))
        } catch (e: Exception) {
            fail("decode threw $e")
        }
        assertTrue(decoded is JsonUIAppDecoding.Mismatch, "$decoded")
    }

    /** ハンドラは perform を呼ばずに Failed にして `invalidAction` を報告する（例外を投げて報告の種類を変えない）。 */
    @Test
    fun theHandlerFailsAnEmptyCharWithAnInvalidActionReport() = runBlocking {
        val issues = mutableListOf<JsonUIIssue>()
        val handler = jsonUIAppActions<KeyAction>(report = { issues += it }) { fail("must not run") }
        val result = try {
            handler.handle(JsonUIAction.Custom("press", obj("key" to JsonValue.Str(""))))
        } catch (e: Exception) {
            fail("handle threw $e")
        }
        assertTrue(result is JsonUIActionResult.Failed && result.error.message.startsWith("press: params do not match: "), "$result")
        assertEquals(listOf("invalidAction@custom:press"), issues.map { "${it.code.rawValue}@${it.location}" })
    }

    /** 行き先の `match` は描画の中で呼ぶので、投げずに `Invalid` を返す。 */
    @Test
    fun routesMatchDoesNotThrowForAnEmptyChar() {
        val match = try {
            jsonUIAppRoutes<KeyRoute>().match("press", obj("key" to JsonValue.Str("")))
        } catch (e: Exception) {
            fail("match threw $e")
        }
        assertTrue(match is JsonUIAppRouteMatch.Invalid, "$match")
    }

    /** アプリの serializer が `SerializationException` 以外（`DateTimeParseException` など）を投げても、形が合わないものとして扱う（Swift の `decode` は何を投げられても `mismatch`）。 */
    @Test
    fun aSerializerThatThrowsAnythingElseStillMismatches() {
        val params = obj("at" to JsonValue.Str("tomorrow"))
        val decoded = try {
            JsonUIAppDecoder(serializer<RemindAction>()).decode("remind", params)
        } catch (e: Exception) {
            fail("decode threw $e")
        }
        assertTrue(decoded is JsonUIAppDecoding.Mismatch, "$decoded")
        val match = try {
            jsonUIAppRoutes<RemindRoute>().match("remind", params)
        } catch (e: Exception) {
            fail("match threw $e")
        }
        assertTrue(match is JsonUIAppRouteMatch.Invalid, "$match")
    }

    /** 形が合わない理由に、`params` の値（ほかのキーの値も）を入れない。理由は失敗の `message` と報告に流れる。 */
    @Test
    fun aMismatchReasonDoesNotEchoTheValuesOfTheParams() = runBlocking {
        // remember が null（`${state.remember}` が未設定のとき）。
        val params = JsonValue.parse("""{"email": "taro@example.com", "password": "ひみつ-s3cret", "remember": null}""")
        val issues = mutableListOf<JsonUIIssue>()
        val handler = jsonUIAppActions<LoginAction>(report = { issues += it }) { fail("must not run") }
        val result = handler.handle(JsonUIAction.Custom("login", params))
        val message = (result as? JsonUIActionResult.Failed)?.error?.message ?: fail("got $result")
        assertTrue(message.startsWith("login: params do not match: "), message)
        assertFalse(message.contains("s3cret"), "the failure message echoes a value: $message")
        assertFalse(message.contains("taro@example.com"), "the failure message echoes a value: $message")
        assertEquals(1, issues.size)
        assertFalse(issues.single().message.contains("s3cret"), "the report echoes a value: ${issues.single().message}")
    }

    /** 理由の場所は Swift の codingPath と同じく、キーと添字をつないだ全体（最後の 1 段だけにしない）。値は写さない。 */
    @Test
    fun aMismatchReasonNamesTheWholePlace() {
        val decoder = JsonUIAppDecoder(serializer<NestedAction>())
        fun reason(json: String): String {
            val decoded = decoder.decode("save", JsonValue.parse(json))
            return (decoded as? JsonUIAppDecoding.Mismatch)?.reason ?: fail("got $decoded")
        }
        assertEquals("'inner.n' is missing", reason("""{"inner": {"name": "ひみつ"}}"""))
        assertEquals("'inner.n' is null", reason("""{"inner": {"name": "x", "n": null}}"""))
        assertEquals("'inner.name' is null", reason("""{"inner": {"name": null, "n": 1}}"""))
        assertEquals("'inner' is null", reason("""{"inner": null}"""))
        assertEquals("'list.1.n' is missing", reason("""{"inner": {"name": "x", "n": 1}, "list": [{"name": "a", "n": 1}, {"name": "b"}]}"""))
        assertEquals("'counts.珈琲 ☕️' has a wrong type", reason("""{"inner": {"name": "x", "n": 1}, "counts": {"珈琲 ☕️": "2"}}"""))
        assertEquals("'tone' has a wrong type", reason("""{"inner": {"name": "x", "n": 1}, "tone": true}"""))
        // kotlinx.serialization の文言しか無い失敗（小数を整数に・知らない enum の値）は、値を写さない固定の文言。
        assertEquals("params do not match", reason("""{"inner": {"name": "x", "n": 1.5}}"""))
        assertEquals("params do not match", reason("""{"inner": {"name": "x", "n": 1}, "tone": "ひみつ-HOT"}"""))
    }

    /** null を許す enum の null は読める（null を許さない所の null だけが合わない）。 */
    @Test
    fun aNullForANullableEnumIsDecoded() {
        val decoded = JsonUIAppDecoder(serializer<NestedAction>())
            .decode("save", JsonValue.parse("""{"inner": {"name": "x", "n": 1}, "tone": null}"""))
        assertEquals(JsonUIAppDecoding.Decoded<NestedAction>(NestedAction.Save(Inner("x", 1))), decoded)
    }
}

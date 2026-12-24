package io.github.flockstead.sdui.core

import io.github.flockstead.sdui.core.document.SduiDocument
import io.github.flockstead.sdui.core.expression.SduiBinding
import io.github.flockstead.sdui.core.expression.SduiExpression
import io.github.flockstead.sdui.core.expression.SduiExpressionException
import io.github.flockstead.sdui.core.expression.SduiFunction
import io.github.flockstead.sdui.core.expression.SduiFunctions
import io.github.flockstead.sdui.core.expression.SduiScope
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun obj(vararg pairs: Pair<String, JsonValue>) = JsonValue.Object(mapOf(*pairs))

private fun num(n: Number) = JsonValue.Number(n.toDouble())

private fun str(s: String) = JsonValue.Str(s)

class JsonValueTest {
    @Test
    fun parseDistinguishesBoolFromNumber() {
        assertEquals(
            JsonValue.Array(listOf(JsonValue.Bool(true), num(1), num(0), JsonValue.Bool(false), num(1.5), JsonValue.Null)),
            JsonValue.parse("[true, 1, 0, false, 1.5, null]"),
        )
    }

    @Test
    fun parseRejectsInvalidJson() {
        assertFailsWith<JsonValueParseException> { JsonValue.parse("{") }
        assertFailsWith<JsonValueParseException> { JsonValue.parse("") }
    }

    @Test
    fun parseLimitsNesting() {
        // 上限ちょうどは読め、1 段深いとエラー。
        JsonValue.parse("[".repeat(JsonParser.MAX_DEPTH) + "]".repeat(JsonParser.MAX_DEPTH))
        assertFailsWith<JsonValueParseException> {
            JsonValue.parse("[".repeat(JsonParser.MAX_DEPTH + 1) + "]".repeat(JsonParser.MAX_DEPTH + 1))
        }
    }

    @Test
    fun canonicalJsonSortsKeysAndEscapes() {
        val v = JsonValue.parse("""{"b":[1,2.5,"x\"\n\u0001"],"a":{"日本":true},"B":null}""")
        assertEquals("""{"B":null,"a":{"日本":true},"b":[1,2.5,"x\"\n\u0001"]}""", v.canonicalJson)
    }

    @Test
    fun numberFormat() {
        val cases = listOf(
            0.0 to "0", -0.0 to "0", 1.0 to "1", -1.0 to "-1", 1.5 to "1.5", 0.1 to "0.1", 100.0 to "100",
            1e20 to "100000000000000000000", 1e21 to "1e+21", 1.5e21 to "1.5e+21", -1e21 to "-1e+21",
            1e-6 to "0.000001", 1e-7 to "1e-7", 1.25e-7 to "1.25e-7", 123456789012.0 to "123456789012",
            9007199254740992.0 to "9007199254740992", Double.MAX_VALUE to "1.7976931348623157e+308",
            Double.MIN_VALUE to "5e-324", Double.POSITIVE_INFINITY to "null", Double.NaN to "null",
        )
        for ((value, expected) in cases) assertEquals(expected, JsonNumberFormat.canonical(value), "$value")
    }

    @Test
    fun strictEqualsDoesNotNormalize() {
        assertFalse(str("が").strictlyEquals(str("が")))
        assertTrue(num(1).strictlyEquals(num(1.0)))
        assertTrue(num(0.0).strictlyEquals(num(-0.0)))
        assertFalse(obj("a" to num(1)).strictlyEquals(obj("b" to num(1))))
    }
}

class JsonPathTest {
    @Test
    fun parsing() {
        assertEquals(listOf("a", "b", "0"), JsonPath.parse("a.b.0")?.segments)
        assertEquals(listOf("名前"), JsonPath.parse("名前")?.segments)
        for (bad in listOf("", "a..b", ".a", "a.")) assertNull(JsonPath.parse(bad), bad)
    }

    @Test
    fun indexSegments() {
        assertEquals(0, JsonPath.index("0"))
        assertEquals(12, JsonPath.index("12"))
        for (bad in listOf("01", "-1", "1a", "", "１", "1000000000")) assertNull(JsonPath.index(bad), bad)
        assertEquals(999_999_999, JsonPath.index("999999999"))
    }

    @Test
    fun get() {
        val v = obj(
            "items" to JsonValue.Array(listOf(obj("done" to JsonValue.Bool(false)), obj("done" to JsonValue.Bool(true)))),
            "0" to str("key"),
        )
        assertEquals(JsonValue.Bool(true), v.valueAt(JsonPath.of("items", "1", "done")))
        assertEquals(str("key"), v.valueAt(JsonPath.of("0")))
        assertNull(v.valueAt(JsonPath.of("items", "2")))
        assertNull(v.valueAt(JsonPath.of("items", "x")))
        assertEquals(v, v.valueAt(JsonPath.ROOT))
    }

    @Test
    fun setCreatesObjectsAndReplacesArrayItems() {
        var v: JsonValue = obj("items" to JsonValue.Array(listOf(num(1), num(2), num(3))))
        v = v.setting(str("x"), JsonPath.of("form", "email"))
        v = v.setting(num(9), JsonPath.of("items", "2"))
        assertEquals(
            obj("items" to JsonValue.Array(listOf(num(1), num(2), num(9))), "form" to obj("email" to str("x"))),
            v,
        )
        assertEquals(obj("a" to num(1)), JsonValue.Null.setting(num(1), JsonPath.of("a")))
    }

    @Test
    fun setErrors() {
        val v = obj("items" to JsonValue.Array(listOf(num(1), num(2), num(3))), "n" to num(1))
        v.setting(num(0), JsonPath.of("items", "2"))
        assertEquals(
            JsonPathException.IndexOutOfRange(JsonPath.of("items", "3")),
            assertFailsWith<JsonPathException> { v.setting(num(0), JsonPath.of("items", "3")) },
        )
        assertFailsWith<JsonPathException> { v.setting(num(0), JsonPath.of("items", "a")) }
        assertEquals(
            JsonPathException.NotAContainer(JsonPath.of("n")),
            assertFailsWith<JsonPathException> { v.setting(num(0), JsonPath.of("n", "x")) },
        )
    }

    /** 書けなかったときの説明は、両方の実装で同じ文言（報告にそのまま入る）。Swift は `testWriteErrorMessages`。 */
    @Test
    fun writeErrorMessages() {
        assertEquals("not a container at 'state.n'", JsonPathException.NotAContainer(JsonPath.of("state", "n")).message)
        assertEquals("index out of range at 'items.3'", JsonPathException.IndexOutOfRange(JsonPath.of("items", "3")).message)
        assertEquals("'env.locale' is read-only", SduiStoreException.ReadOnly(JsonPath.of("env", "locale")).message)
    }
}

class ExpressionTest {
    @Test
    fun stepLimit() {
        val e = SduiExpression.parse("1 + 1 + 1 + 1")
        // ノードは 7 個。上限ちょうどは通り、1 少ないと null になって報告される。
        val issues = mutableListOf<SduiIssue>()
        assertEquals(num(4), e.evaluate(SduiScope(maxSteps = 7), report = { issues += it }))
        assertEquals(emptyList(), issues)
        assertEquals(JsonValue.Null, e.evaluate(SduiScope(maxSteps = 6), report = { issues += it }))
        assertEquals(listOf(SduiIssue.Code.EVALUATION_STEP_LIMIT), issues.map { it.code })
    }

    @Test
    fun builtinsWinOverAppFunctions() {
        val scope = SduiScope(functions = SduiFunctions(listOf(SduiFunction("length") { num(99) })))
        assertEquals(num(2), SduiExpression.parse("length('ab')").evaluate(scope))
    }

    @Test
    fun localsShadowOuterNames() {
        val scope = SduiScope(mapOf("item" to str("outer"), "state" to obj("a" to num(1)))).adding(mapOf("item" to str("inner")))
        assertEquals(str("inner"), SduiExpression.parse("item").evaluate(scope))
        assertEquals(num(1), SduiExpression.parse("state.a").evaluate(scope))
    }

    @Test
    fun errorOffsets() {
        assertEquals(4, assertFailsWith<SduiExpressionException> { SduiExpression.parse("1 + @") }.offset)
    }

    @Test
    fun bindingKeepsConstantsConstant() {
        assertTrue(SduiBinding.compile(obj("a" to JsonValue.Array(listOf(num(1), str("x"))), "b" to str("plain")), "p").isConstant)
        assertFalse(SduiBinding.compile(obj("a" to JsonValue.Array(listOf(num(1), str("\${x}")))), "p").isConstant)
    }
}

class StoreTest {
    private fun path(vararg s: String) = JsonPath.of(*s)

    @Test
    fun readWriteAndScopes() {
        val store = SduiStore(obj("quantity" to num(1)), obj("locale" to str("ja-JP")))
        assertEquals(num(1), store.value(path("state", "quantity")))
        assertEquals(str("ja-JP"), store.value(path("env", "locale")))
        assertEquals(JsonValue.Null, store.value(path("state", "missing")))
        store.set(num(2), path("state", "quantity"))
        assertEquals(num(2), store.value(path("state", "quantity")))
        assertEquals(
            SduiStoreException.ReadOnly(path("env", "locale")),
            assertFailsWith<SduiStoreException> { store.set(num(1), path("env", "locale")) },
        )
        assertFailsWith<SduiStoreException> { store.set(num(1), path("data", "x")) }
        assertFailsWith<SduiStoreException> { store.set(num(1), JsonPath.ROOT) }
        store.updateEnv(obj("locale" to str("en-US")))
        assertEquals(str("en-US"), store.value(path("env", "locale")))
        store.setData(obj("status" to str("loading")), "product")
        assertEquals(str("loading"), store.value(path("data", "product", "status")))
    }

    @Test
    fun scopeExposesNamespaces() {
        val store = SduiStore(obj("a" to num(2)), obj("b" to num(3)))
        assertEquals(num(6), SduiExpression.parse("state.a * env.b").evaluate(store.scope()))
    }

    @Test
    fun valuesFlowEmitsCurrentThenChangesOnly() = runBlocking {
        val store = SduiStore(obj("a" to num(1), "b" to num(1)))
        withTimeout(2_000) {
            val collected = async { store.values(path("state", "a")).take(2).toList() }
            yield()
            store.set(num(5), path("state", "b")) // 別のパスの変化は流れない
            yield()
            store.set(num(1), path("state", "a")) // 同じ値も流れない
            yield()
            store.set(num(2), path("state", "a"))
            assertEquals(listOf(num(1), num(2)), collected.await())
        }
    }

    @Test
    fun batchNotifiesOnce() = runBlocking {
        val store = SduiStore(obj("a" to num(0)))
        withTimeout(2_000) {
            val collected = async { store.values(path("state", "a")).take(2).toList() }
            yield()
            store.batch {
                store.set(num(1), path("state", "a"))
                store.set(num(2), path("state", "a"))
                store.set(num(3), path("state", "a"))
            }
            assertEquals(listOf(num(0), num(3)), collected.await())
        }
    }

    @Test
    fun normalizationOnlyChangeIsNotified() = runBlocking {
        val store = SduiStore(obj("s" to str("が")))
        withTimeout(2_000) {
            val collected = async { store.values(path("state", "s")).take(2).toList() }
            yield()
            store.set(str("が"), path("state", "s"))
            assertEquals(2, collected.await()[1].stringValue?.codePointCount(0, 2))
        }
    }

    @Test
    fun documentSampleFeedsStore() {
        val document = SduiDocument.parse("""{"state":{"q":1},"body":{"type":"text"}}""")
        val store = SduiStore(document.state)
        assertEquals(num(1), store.value(path("state", "q")))
    }

    /** 有限でない数（表には書けない。アプリの値から入る）は sortBy でそれ以外のまとまりに入り、元の並びのまま後ろに来る。 */
    @Test
    fun sortByPutsNonFiniteNumbersLast() {
        val rows = (0 until 40).map { i ->
            JsonValue.Object(mapOf("id" to num(i.toDouble()), "k" to num(if (i % 3 == 0) Double.NaN else (40 - i).toDouble())))
        }
        val scope = SduiScope(values = mapOf("rows" to JsonValue.Array(rows)))
        val result = SduiExpression.parse("sortBy(rows, 'k')").evaluate(scope) as? JsonValue.Array
        val ids = result?.items?.map { (it as? JsonValue.Object)?.fields?.get("id") }
        val finite = (0 until 40).filter { it % 3 != 0 }.reversed().map { num(it.toDouble()) }
        val nan = (0 until 40).filter { it % 3 == 0 }.map { num(it.toDouble()) }
        assertEquals(finite + nan, ids)
    }

    /** ±Infinity・null が混ざっても、有限でない数どうしを大小で比べず、元の並びのまま後ろに置く（比べ方が推移的でないと落ちた）。 */
    @Test
    fun sortByKeepsInfinitiesInOriginalOrder() {
        val keys = listOf(num(Double.NEGATIVE_INFINITY), JsonValue.Null, num(Double.POSITIVE_INFINITY))
        val rows = (0 until 100).map { i -> JsonValue.Object(mapOf("k" to keys[i % 3], "i" to num(i.toDouble()))) }
        val scope = SduiScope(values = mapOf("rows" to JsonValue.Array(rows)))
        for (source in listOf("sortBy(rows, 'k')", "sortBy(rows, 'k', 'desc')")) {
            assertEquals(JsonValue.Array(rows), SduiExpression.parse(source).evaluate(scope), source)
        }
    }

    /** NaN（表には書けない。アプリの値から入る）と比べると、< <= > >= はどれも false（Kotlin は NaN を最大としていた）。 */
    @Test
    fun comparisonsWithNaNAreFalse() {
        val state = JsonValue.Object(mapOf("n" to num(Double.NaN), "one" to num(1.0)))
        val scope = SduiScope(values = mapOf("state" to state))
        for (op in listOf("<", "<=", ">", ">=")) {
            for (source in listOf("state.n $op state.one", "state.one $op state.n", "state.n $op state.n")) {
                assertEquals(JsonValue.Bool(false), SduiExpression.parse(source).evaluate(scope), source)
            }
        }
    }

    /** NaN はどの値とも、自分とも等しくない（5.3 節。== で比べる配列の関数も同じ。Lean の模型の toggle_nan_duplicates）。 */
    @Test
    fun nanIsNeverEqual() {
        val state = JsonValue.Object(
            mapOf("n" to num(Double.NaN), "a" to JsonValue.Array(listOf(num(Double.NaN))), "objs" to JsonValue.Array(listOf(JsonValue.Object(mapOf("k" to num(Double.NaN)))))),
        )
        val scope = SduiScope(values = mapOf("state" to state))
        val cases = listOf(
            "state.n == state.n" to JsonValue.Bool(false),
            "state.n != state.n" to JsonValue.Bool(true),
            "state.a == state.a" to JsonValue.Bool(false),
            "contains(state.a, state.n)" to JsonValue.Bool(false),
            "length(remove(state.a, state.n))" to num(1.0),
            "length(toggle(state.a, state.n))" to num(2.0),
            "length(filter(state.objs, 'k', state.n))" to num(0.0),
        )
        for ((source, expected) in cases) {
            assertEquals(expected, SduiExpression.parse(source).evaluate(scope), source)
        }
    }
}

package io.github.flockstead.jsonui.example

import androidx.compose.ui.test.junit4.createComposeRule
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 配置の検査（[LayoutCheck]）が、過去に見本で起きた崩れを見つけられることを確かめる（#1075 の broken-variant）。
 *
 * 見本の画面を、直す前の JSON に戻して（[LayoutRegression.mutate]）スクショのテストと同じように描き、
 * 決めた種類の崩れ（[LayoutRegression.expect] で始まる行）が出ることを見る。直した今の見本が通ることは
 * [SampleScreenshotTest] が見る。スクショのテストを外すのは、そのスクショが見つけていた崩れをここに足してから。
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = SCREEN)
class LayoutRegressionTest(private val regression: LayoutRegression) {
    @get:Rule
    val rule = createComposeRule()

    @Test
    fun caught() {
        val found = capture(rule, regression.case, screenshot = false, mutate = regression.mutate)
        assertTrue(
            "${regression.name}：「${regression.expect}」の行が出ること（出たもの：$found）",
            found.any { it.startsWith(regression.expect) },
        )
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> = LayoutRegression.all.map { arrayOf<Any>(it) }
    }
}

/** 過去の崩れを見本に戻した版。[toString] がテストの名前。 */
class LayoutRegression(
    val name: String,
    val case: SampleCase,
    val expect: String,
    val mutate: (JSONObject) -> Unit,
) {
    override fun toString(): String = name

    companion object {
        val all: List<LayoutRegression> = listOf(
            // PR 1077 で見つけた：カタログの datePicker が見出しの横で spacer と幅を分け合って、選んだ日付が「12月10日(…」と切れていた
            // （今は見出しを上に置く）。
            LayoutRegression("1077-date-picker-spacer", SampleCase("catalog", "catalog-date-picker", 1f, night = false), "切れ(…):") { json ->
                val field = json.obj("body").path(0, 0, 1, 2)
                field.put("type", "row").put("props", JSONObject("""{"spacing": 16, "width": "fill", "alignment": "center"}"""))
                field.getJSONArray("children").insert(1, JSONObject("""{"type": "spacer"}"""))
            },
            // PR 1077 で見つけた：文字を大きくすると、スワイプのカードの値段が名前と spacer に押されて「¥2…」になっていた。
            LayoutRegression("1077-swipe-price", SampleCase("catalog", "catalog-swipe-cards", 1.3f, night = false), "切れ(…):") { json ->
                val row = json.obj("body").getJSONArray("children").getJSONObject(1).getJSONObject("template").path(1, 0)
                row.getJSONArray("children").getJSONObject(0).getJSONObject("props").remove("width")
                row.getJSONArray("children").insert(1, JSONObject("""{"type": "spacer"}"""))
            },
        )

        private fun JSONObject.obj(key: String): JSONObject = getJSONObject(key)

        /** `children` の番号をたどる。 */
        private fun JSONObject.path(vararg indices: Int): JSONObject =
            indices.fold(this) { node, i -> node.getJSONArray("children").getJSONObject(i) }

        private fun JSONArray.insert(index: Int, value: Any) {
            val items = (0 until length()).map { get(it) }.toMutableList()
            items.add(index, value)
            items.forEachIndexed { i, item -> put(i, item) }
        }
    }
}

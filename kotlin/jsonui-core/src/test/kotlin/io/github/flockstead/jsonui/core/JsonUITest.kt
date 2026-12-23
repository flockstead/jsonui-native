package io.github.flockstead.jsonui.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class JsonUITest {
    /** 版は SemVer で、`gradle.properties` の `VERSION_NAME`（公開する成果物の版）とそろっている（`scripts/version.sh`）。 */
    @Test
    fun versionMatchesGradleProperty() {
        val versionName = assertNotNull(System.getProperty("jsonui.versionName"), "Gradle から回してください（jsonui.versionName が無い）")
        assertEquals(versionName, JsonUI.VERSION)
        assertTrue(Regex("""(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?""").matches(JsonUI.VERSION), JsonUI.VERSION)
    }
}

package io.github.flockstead.sdui.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class SduiTest {
    /** 版は SemVer で、`gradle.properties` の `VERSION_NAME`（公開する成果物の版）とそろっている（`scripts/version.sh`）。 */
    @Test
    fun versionMatchesGradleProperty() {
        val versionName = assertNotNull(System.getProperty("sdui.versionName"), "Gradle から回してください（sdui.versionName が無い）")
        assertEquals(versionName, SduiNative.VERSION)
        assertTrue(Regex("""(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?""").matches(SduiNative.VERSION), SduiNative.VERSION)
    }
}

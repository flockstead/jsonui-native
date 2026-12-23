// package を書かない（既定のパッケージに置いた）アプリの型。
import io.github.flockstead.sdui.core.JsonValue
import io.github.flockstead.sdui.serialization.SduiAppAction
import io.github.flockstead.sdui.serialization.SduiAppDecoder
import io.github.flockstead.sdui.serialization.SduiAppDecoding
import io.github.flockstead.sdui.serialization.SduiAppRoute
import io.github.flockstead.sdui.serialization.sduiAppRoutes
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.serializer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** 既定のパッケージの sealed。子を中と外（同じファイルの一番上）に置く。 */
@Serializable
sealed interface RootAction : SduiAppAction {
    @Serializable
    data object Nested : RootAction
}

@Serializable
data object TopLevel : RootAction

/** 既定のパッケージでは、`.` の無い書いた名前もコンパイラが付けた名前と見分けられないので、先頭を小文字にする。 */
@Serializable
@SerialName("Shop")
data object ShopOpen : RootAction

@Serializable
sealed interface RootRoute : SduiAppRoute

@Serializable
data class TopProduct(val id: String) : RootRoute

class RootPackageNamesTest {
    /** 既定のパッケージでも、子のクラスの名前の先頭を小文字にした名前で引く（中の子も外の子も。Swift の case topLevel）。 */
    @Test
    fun childrenOutsideTheParentUseTheLowercasedName() {
        val decoder = SduiAppDecoder(serializer<RootAction>())
        assertTrue(decoder.knows("nested"))
        assertTrue(decoder.knows("topLevel"), "topLevel")
        assertEquals(SduiAppDecoding.Decoded(TopLevel), decoder.decode("topLevel", JsonValue.Object(emptyMap())))
        assertTrue(decoder.knows("shop"), "shop")
        assertFalse(decoder.knows("Shop"), "Shop")
        assertEquals("topProduct", sduiAppRoutes<RootRoute>().target(TopProduct("が")).route)
    }
}

// package を書かない（既定のパッケージに置いた）アプリの型。
import io.github.flockstead.jsonui.core.JsonValue
import io.github.flockstead.jsonui.serialization.JsonUIAppAction
import io.github.flockstead.jsonui.serialization.JsonUIAppDecoder
import io.github.flockstead.jsonui.serialization.JsonUIAppDecoding
import io.github.flockstead.jsonui.serialization.JsonUIAppRoute
import io.github.flockstead.jsonui.serialization.jsonUIAppRoutes
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.serializer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** 既定のパッケージの sealed。子を中と外（同じファイルの一番上）に置く。 */
@Serializable
sealed interface RootAction : JsonUIAppAction {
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
sealed interface RootRoute : JsonUIAppRoute

@Serializable
data class TopProduct(val id: String) : RootRoute

class RootPackageNamesTest {
    /** 既定のパッケージでも、子のクラスの名前の先頭を小文字にした名前で引く（中の子も外の子も。Swift の case topLevel）。 */
    @Test
    fun childrenOutsideTheParentUseTheLowercasedName() {
        val decoder = JsonUIAppDecoder(serializer<RootAction>())
        assertTrue(decoder.knows("nested"))
        assertTrue(decoder.knows("topLevel"), "topLevel")
        assertEquals(JsonUIAppDecoding.Decoded(TopLevel), decoder.decode("topLevel", JsonValue.Object(emptyMap())))
        assertTrue(decoder.knows("shop"), "shop")
        assertFalse(decoder.knows("Shop"), "Shop")
        assertEquals("topProduct", jsonUIAppRoutes<RootRoute>().target(TopProduct("が")).route)
    }
}

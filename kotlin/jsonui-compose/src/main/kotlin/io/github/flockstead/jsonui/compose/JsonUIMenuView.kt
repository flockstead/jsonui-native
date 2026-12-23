package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import io.github.flockstead.jsonui.core.JsonUIIssueReporter
import io.github.flockstead.jsonui.core.document.JsonUIMenuItem
import io.github.flockstead.jsonui.core.expression.JsonUIScope

/**
 * `button`・`icon` の `menu`（仕様 13 節）。[modifier] の枠全体を押すとメニューを重ねて出し、項目を選んだら閉じて
 * [select] に添字を渡す。項目の文字は開いているあいだ描くたびに評価する（[location] は `body.menu` など）。
 * [enabled] が偽（`button` の `disabled`）なら開かない。開いているかは [expandedState] に持つ（読み上げの「押す」操作でも開けるように、
 * ノードの側が持つ）。[content] は枠の内側に描く中身。
 */
@Composable
internal fun JsonUIMenuAnchor(
    items: List<JsonUIMenuItem>,
    scope: JsonUIScope,
    location: String,
    report: JsonUIIssueReporter?,
    enabled: Boolean,
    expandedState: MutableState<Boolean>,
    modifier: Modifier,
    select: (Int) -> Unit,
    content: @Composable () -> Unit,
) {
    var expanded by expandedState
    // 最小の制約も中身へ渡す（row の残りを分け合う weight・固定の大きさを、中身の枠が受け取れるように）。
    Box(modifier.clickable(enabled = enabled, role = Role.Button) { expanded = true }, propagateMinConstraints = true) {
        content()
        if (expanded && enabled) {
            // 窓の中に、開いた所の見た目（固定した見た目）を引き継ぐ。
            val appearance = jsonUIWindowAppearance()
            Popup(
                alignment = Alignment.TopStart,
                onDismissRequest = { expanded = false },
                properties = PopupProperties(focusable = true),
            ) {
                JsonUIFixedAppearance(appearance) {
                    JsonUIMenuList(items, scope, location, report) { index ->
                        expanded = false
                        select(index)
                    }
                }
            }
        }
    }
}

/** 重ねて出す項目の一覧。背景は明るい・暗いの表示で決め、文字色もそれに合わせる（ノードの色の指定で読めなくならないように）。 */
@Composable
private fun JsonUIMenuList(
    items: List<JsonUIMenuItem>,
    scope: JsonUIScope,
    location: String,
    report: JsonUIIssueReporter?,
    select: (Int) -> Unit,
) {
    val dark = isSystemInDarkTheme()
    val plain = if (dark) Color.White else Color.Black
    LazyColumn(
        Modifier
            .widthIn(min = 180.dp, max = 320.dp)
            .heightIn(max = 400.dp)
            .shadow(8.dp, MENU_ITEM_SHAPE)
            .background(if (dark) MENU_ITEM_DARK else Color.White, MENU_ITEM_SHAPE),
        contentPadding = PaddingValues(vertical = 6.dp),
    ) {
        itemsIndexed(items) { index, item ->
            val title = item.title(scope, report, "$location.$index")
            // 元に戻せない操作は赤（Material の error の色）。アイコンも同じ色で塗る。
            val color = if (item.role == JsonUIMenuItem.Role.DESTRUCTIVE) (if (dark) DESTRUCTIVE_DARK else DESTRUCTIVE_LIGHT) else plain
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button) { select(index) }
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MenuItemIcon(item.icon, color)
                BasicText(
                    title,
                    Modifier.weight(1f),
                    style = TextStyle(color = color, fontSize = 16.sp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** 項目のアイコン。アプリの絵を先に引き、無ければ同梱の絵。どちらにも無い名前は描かない（文字だけにする。Swift と同じ）。 */
@Composable
private fun MenuItemIcon(name: String?, color: Color) {
    if (name == null) return
    // 名前は正規化せず、コードポイントの並びで引く（icon と同じ。仕様 13.5 節）。
    val vector = LocalJsonUISettings.current.icons[name] ?: jsonUIBuiltInIcon(name) ?: return
    Image(
        painter = rememberVectorPainter(vector),
        contentDescription = null,
        modifier = Modifier.size(20.dp),
        colorFilter = ColorFilter.tint(color),
    )
}

private val MENU_ITEM_SHAPE = RoundedCornerShape(12.dp)
private val MENU_ITEM_DARK = Color(0xFF2C2C2E)
private val DESTRUCTIVE_LIGHT = Color(0xFFB3261E)
private val DESTRUCTIVE_DARK = Color(0xFFF2B8B5)

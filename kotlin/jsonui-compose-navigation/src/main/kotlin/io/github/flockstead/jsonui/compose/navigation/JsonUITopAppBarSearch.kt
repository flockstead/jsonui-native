package io.github.flockstead.jsonui.compose.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SearchBarDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.compose.JsonUINavigationBarState
import io.github.flockstead.jsonui.core.document.JsonUINavigationBar

/**
 * バーの検索欄（仕様 1.4 節の `search`）。Material 3 の検索欄（`SearchBarDefaults.InputField` を、たたんだ `SearchBar` と同じ
 * 形・色の面に置く）を、タイトルの行の下にいつも出す（iOS の `navigationBarDrawer(displayMode: .always)` に当たる）。
 *
 * - 打った文字は [JsonUINavigationBarState.searchInput] で `bind` に書く（`onChange`）。欄は自分の表示を持ち、`bind` の値が外から
 *   変わったときだけ合わせる（打っている途中の変換を壊さない）。
 * - 欄を選んでいる間は、頭のアイコンが ←（打ち消し）になる。押すと欄を空にして選択とキーボードを外し、`onCancel`
 *   （[JsonUINavigationBarState.searchCancel]。iOS のキャンセルと同じ）。
 * - 欄を選んでいて文字がある間は、末尾に ×（消す）を出す。押すと欄を空にする（`onChange`。選択はそのまま。iOS の欄の × と同じ）。
 * - 確定キー（検索）は `onSubmit`（[JsonUINavigationBarState.searchSubmit]）。キーボードは下げ、選択は残す（← で打ち消せる。iOS と同じ）。
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun JsonUITopAppBarSearch(
    state: JsonUINavigationBarState,
    search: JsonUINavigationBar.Search,
    background: Color,
) {
    var shown by remember { mutableStateOf(state.searchText() ?: search.text) }
    // bind の値が外から変わったら（ほかのアクションが空にしたなど）表示を合わせる。比べるのは Store の今の値（評価し直した
    // search.text は描き直しの後に届くので、その間に打った文字を戻さない）。
    LaunchedEffect(search.text) {
        val now = state.searchText() ?: search.text
        if (now != shown) shown = now
    }
    var active by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val cancel = {
        shown = ""
        active = false
        focus.clearFocus()
        keyboard?.hide()
        state.searchCancel()
    }
    Box(Modifier.fillMaxWidth().background(background).padding(start = 16.dp, end = 16.dp, bottom = 8.dp)) {
        Surface(
            shape = SearchBarDefaults.inputFieldShape,
            color = SearchBarDefaults.colors().containerColor,
            tonalElevation = SearchBarDefaults.TonalElevation,
        ) {
            SearchBarDefaults.InputField(
                query = shown,
                onQueryChange = {
                    shown = it
                    state.searchInput(it)
                    // onChange がその場で書き戻した（前後の空白を除いたなど）なら、その値に合わせる。
                    shown = state.searchText() ?: it
                },
                onSearch = {
                    keyboard?.hide()
                    state.searchSubmit()
                },
                expanded = active,
                onExpandedChange = { active = it },
                modifier = Modifier.fillMaxWidth(),
                placeholder = if (search.placeholder.isEmpty()) null else ({ Text(search.placeholder, maxLines = 1) }),
                leadingIcon = {
                    if (active) {
                        IconButton(onClick = cancel) {
                            Icon(painterResource(R.drawable.jsonui_ic_arrow_back), contentDescription = stringResource(R.string.jsonui_search_cancel))
                        }
                    } else {
                        Icon(painterResource(R.drawable.jsonui_ic_search), contentDescription = null)
                    }
                },
                // × は欄を選んでいる間だけ（iOS の欄と同じ）。
                trailingIcon = if (!active || shown.isEmpty()) {
                    null
                } else {
                    {
                        IconButton(onClick = {
                            shown = ""
                            state.searchInput("")
                        }) {
                            Icon(painterResource(R.drawable.jsonui_ic_close), contentDescription = stringResource(R.string.jsonui_search_clear))
                        }
                    }
                },
            )
        }
    }
}

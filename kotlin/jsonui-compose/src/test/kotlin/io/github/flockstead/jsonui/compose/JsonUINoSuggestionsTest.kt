package io.github.flockstead.jsonui.compose

import android.text.InputType
import android.view.View
import android.view.inputmethod.EditorInfo
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import io.github.flockstead.jsonui.core.document.JsonUIDocument
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 自動修正を切った `textField` は、IME に候補を出させない（`TYPE_TEXT_FLAG_NO_SUGGESTIONS`。仕様 13.1 節。#820）。
 * 自動修正のある欄（文を打つ欄の既定）には付けない。欄を押して IME を始め、画面の View から入力の接続を作って `EditorInfo` を読む。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-mdpi")
class JsonUINoSuggestionsTest {
    @get:Rule
    val rule = createComposeRule()

    private fun inputType(props: String): Int {
        val document = JsonUIDocument.parse(
            """{"state":{"code":""},"body":{"type":"textField","props":{"bind":"code",$props"width":"fill"}}}""",
        )
        var view: View? = null
        rule.setContent {
            view = LocalView.current
            Box(Modifier.size(320.dp, 200.dp)) { JsonUIView(document, Modifier.fillMaxSize()) }
        }
        rule.onNode(hasSetTextAction()).performClick()
        rule.waitForIdle()
        val info = EditorInfo()
        assertNotNull("入力の接続が作られない", view?.onCreateInputConnection(info))
        return info.inputType
    }

    @Test
    fun autocorrectOffAsksForNoSuggestions() {
        val type = inputType(""""autocorrect":false,"autocapitalize":"characters",""")
        assertEquals(InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS, type and InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS)
        // 大文字化の指定は残る。
        assertEquals(InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS, type and InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS)
    }

    @Test
    fun codeLikeFieldsAlsoAskForNoSuggestions() {
        val type = inputType(""""keyboard":"email",""")
        assertEquals(InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS, type and InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS)
    }

    @Test
    fun proseFieldsKeepSuggestions() {
        val type = inputType("")
        assertEquals(0, type and InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS)
        assertEquals(InputType.TYPE_TEXT_FLAG_AUTO_CORRECT, type and InputType.TYPE_TEXT_FLAG_AUTO_CORRECT)
    }
}

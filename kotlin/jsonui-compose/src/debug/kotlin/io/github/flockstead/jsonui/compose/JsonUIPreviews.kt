package io.github.flockstead.jsonui.compose

import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.tooling.preview.Preview
import io.github.flockstead.jsonui.core.document.JsonUIDocument

// Android Studio のプレビューで描き方を確かめるための見本（SwiftUI の JsonUIPreviews と同じ JSON）。
// debug のソースにだけ置き、配布物（release）には入れない。

private val PREVIEW_JSON: String = """
{
  "state": { "count": 0 },
  "body": {
    "type": "column",
    "props": { "spacing": 12, "padding": 16, "alignment": "start" },
    "children": [
      { "type": "text", "props": { "text": "こんにちは 👋", "fontSize": 24, "fontWeight": "bold" } },
      { "type": "text", "props": { "text": "押した回数: ${'$'}{state.count}", "color": "#666666" } },
      { "type": "row", "props": { "spacing": 8 }, "children": [
        { "type": "button", "props": { "title": "+1", "padding": { "horizontal": 12, "vertical": 6 }, "background": "#E8F0FE", "cornerRadius": 8 },
          "onTap": { "type": "setState", "path": "count", "value": "${'$'}{state.count + 1}" } },
        { "type": "button", "props": { "title": "リセット", "disabled": "${'$'}{state.count == 0}" },
          "onTap": { "type": "setState", "path": "count", "value": 0 } }
      ] },
      { "type": "divider" },
      { "type": "stack", "props": { "alignment": "bottomEnd", "width": "fill", "height": 120, "background": "#F1F3F4", "cornerRadius": 12 },
        "children": [ { "type": "text", "props": { "text": "右下", "padding": 8 } } ] }
    ]
  }
}
""".trimIndent()

@Preview(showBackground = true, widthDp = 360)
@Composable
private fun JsonUIViewPreview() {
    // 読めないときは、理由をそのまま見せる（見本の書き間違いに気づけるように）。
    runCatching { JsonUIDocument.parse(PREVIEW_JSON) }
        .onSuccess { JsonUIView(it) }
        .onFailure { BasicText("JSON を読めませんでした: ${it.message}") }
}

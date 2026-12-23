#if canImport(SwiftUI) && DEBUG
import SwiftUI

/// Xcode のプレビューで描き方を確かめるための見本。
struct JsonUIView_Previews: PreviewProvider {
    static let json = #"""
    {
      "state": { "count": 0 },
      "body": {
        "type": "column",
        "props": { "spacing": 12, "padding": 16, "alignment": "start" },
        "children": [
          { "type": "text", "props": { "text": "こんにちは 👋", "fontSize": 24, "fontWeight": "bold" } },
          { "type": "text", "props": { "text": "押した回数: ${state.count}", "color": "#666666" } },
          { "type": "row", "props": { "spacing": 8 }, "children": [
            { "type": "button", "props": { "title": "+1", "padding": { "horizontal": 12, "vertical": 6 }, "background": "#E8F0FE", "cornerRadius": 8 },
              "onTap": { "type": "setState", "path": "count", "value": "${state.count + 1}" } },
            { "type": "button", "props": { "title": "リセット", "disabled": "${state.count == 0}" },
              "onTap": { "type": "setState", "path": "count", "value": 0 } }
          ] },
          { "type": "divider" },
          { "type": "stack", "props": { "alignment": "bottomEnd", "width": "fill", "height": 120, "background": "#F1F3F4", "cornerRadius": 12 },
            "children": [ { "type": "text", "props": { "text": "右下", "padding": 8 } } ] }
        ]
      }
    }
    """#

    static var previews: some View {
        if let document = try? JsonUIDocument.parse(json) {
            JsonUIView(document: document)
        } else {
            SwiftUI.Text(verbatim: "JSON を読めませんでした")
        }
    }
}
#endif

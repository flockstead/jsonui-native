import Foundation
import SwiftUI

/// 過去に見本で起きた崩れを、直す前の JSON に戻した版（#1075 の broken-variant。Android の `LayoutRegressionTest` の組のうち iOS でも崩れるもの）。
///
/// ``SampleScreenshotTests`` の `testLayoutRegressions` が、見本の画面を [mutate] で戻して描き、配置の検査（``LayoutCheck``）が
/// [expect] のどれかで始まる行を出すことを確かめる。直した今の見本が通ることはスクショのテスト（配置の検査を含む）が見る。
/// スクショのテストを外すのは、そのスクショが見つけていた崩れをここに足してから。
struct LayoutRegression: CustomStringConvertible {
    let name: String
    let sample: SampleCase
    /// 出るべき行の頭（どれか 1 つ）。幅を取られた文字は Compose が … で切り、SwiftUI は次の行へ割るので、両方を挙げる。
    let expect: [String]
    let mutate: (NSMutableDictionary) -> Void

    var description: String { name }

    static var all: [LayoutRegression] { [
        // PR 1077 で見つけた：カタログの datePicker が見出しの横で spacer と幅を分け合って、選んだ日付が「12月10日(…」と切れていた
        // （今は見出しを上に置く）。
        LayoutRegression(name: "1077-date-picker-spacer", sample: .init(app: "catalog", screen: "catalog-date-picker", size: .large, dark: false), expect: ["切れ(…):", "割れ:"]) { json in
            guard let field = json.dict("body")?.at(0, 0, 1, 2) else { return }
            field["type"] = "row"
            field["props"] = parse(#"{"spacing": 16, "width": "fill", "alignment": "center"}"#)
            field.children?.insert(parse(#"{"type": "spacer"}"#), at: 1)
        },
        // PR 1077 で見つけた：文字を大きくすると、スワイプのカードの値段が名前と spacer に押されて「¥2…」になっていた。
        LayoutRegression(name: "1077-swipe-price", sample: .init(app: "catalog", screen: "catalog-swipe-cards", size: .xxxLarge, dark: false), expect: ["切れ(…):", "割れ:"]) { json in
            guard let deck = json.dict("body")?.children?[1] as? NSMutableDictionary, let row = deck.dict("template")?.at(1, 0) else { return }
            (row.children?[0] as? NSMutableDictionary)?.dict("props")?.removeObject(forKey: "width")
            row.children?.insert(parse(#"{"type": "spacer"}"#), at: 1)
        },
        // PR 1113 で見つけた：いちばん大きい文字で、スワイプのカードの説明が写真の下の枠に収まらず高さで切れていた（maxLines 2 で直した）。
        LayoutRegression(name: "1113-swipe-note", sample: .init(app: "catalog", screen: "catalog-swipe-cards", size: .accessibility2, dark: false), expect: ["切れ(…):", "割れ:"]) { json in
            guard let deck = json.dict("body")?.children?[1] as? NSMutableDictionary else { return }
            removeMaxLines(deck.dict("template"), text: "${item.note}")
        },
    ] }
}

private extension NSMutableDictionary {
    func dict(_ key: String) -> NSMutableDictionary? { self[key] as? NSMutableDictionary }

    var children: NSMutableArray? { self["children"] as? NSMutableArray }

    /// `children` の番号をたどる。
    func at(_ indices: Int...) -> NSMutableDictionary? {
        indices.reduce(Optional(self)) { node, i in
            guard let children = node?.children, i < children.count else { return nil }
            return children[i] as? NSMutableDictionary
        }
    }
}

/// [node] の下で文字が [text] の text から maxLines・minimumScaleFactor を外す（直す前に戻す）。
private func removeMaxLines(_ node: NSMutableDictionary?, text: String) {
    guard let node else { return }
    if let props = node.dict("props"), props["text"] as? String == text {
        props.removeObject(forKey: "maxLines")
        props.removeObject(forKey: "minimumScaleFactor")
    }
    for case let child as NSMutableDictionary in node.children ?? NSMutableArray() { removeMaxLines(child, text: text) }
    for key in ["template", "content"] { removeMaxLines(node.dict(key), text: text) }
}

private func parse(_ text: String) -> NSMutableDictionary {
    (try? JSONSerialization.jsonObject(with: Data(text.utf8), options: [.mutableContainers]) as? NSMutableDictionary) ?? NSMutableDictionary()
}

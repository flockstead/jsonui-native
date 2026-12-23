import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 読み上げの木の要素の範囲（`accessibilityFrame`）を、窓に描いた sdui-json-native の画面から確かめる（#472）。
///
/// 背景のある枠の中に読み上げの要素が 1 つだけあると、SwiftUI はその要素の範囲を枠（背景）いっぱいに広げていた
/// （部品カタログの「シートを開く」のボタンが 370×72pt になった）。ライブラリは背景のある枠を読み上げの入れ物にして、
/// 中の要素の範囲を要素の大きさのままにする。入れ物にするかはノードの定義で決め（式の値では付け外ししない）、
/// 祖先が子孫をまとめる・押せる役割を足す枠の中では入れ物にしない。
@MainActor
final class AccessibilityFrameTests: XCTestCase {
    override func setUp() async throws {
        try await super.setUp()
        // 支援の機能が動いていることにし、テストが終わったら元の値に戻す（あとで回るスクショのテストに残さない）。
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        addTeardownBlock { @MainActor in
            try AccessibilitySwitch.setEnabled(original)
        }
    }

    /// 背景・グラデーション・すりガラスのある幅いっぱいの枠に、ボタンだけを置く。ボタンの範囲は枠の幅（370pt 前後）より十分狭い。
    func testButtonInsideBackgroundKeepsItsOwnFrame() throws {
        let cases: [(name: String, props: String)] = [
            ("背景と余白と角丸", ##""width": "fill", "padding": 16, "background": "#EEEEEE", "cornerRadius": 12"##),
            ("背景だけ", ##""width": "fill", "background": "#EEEEEE""##),
            ("グラデーション", ##""width": "fill", "background": {"linear": {"colors": ["#FF0000", "#0000FF"]}}"##),
            ("すりガラス", ##""width": "fill", "padding": 16, "material": "regular""##),
            ("背景なし", ##""width": "fill""##),
        ]
        for item in cases {
            let json = """
            {"version": 1, "body": {"type": "column", "props": {\(item.props)}, "children": [
              {"type": "button", "props": {"title": "開く"}}
            ]}}
            """
            let frames = try render(json, until: { Self.element(labeled: "開く", in: $0) != nil }) { window in
                Self.elements(in: window).filter { $0.accessibilityLabel == "開く" }.map(\.accessibilityFrame)
            }
            XCTAssertEqual(frames.count, 1, "\(item.name): ボタンの要素が 1 つでない（\(frames)）")
            let frame = try XCTUnwrap(frames.first, item.name)
            // ボタンの文字の幅と余白で 100pt 前後。枠の幅（窓の幅 − 0）まで広がっていないこと。
            XCTAssertLessThan(frame.width, 200, "\(item.name): ボタンの範囲が枠いっぱいに広がっている（\(frame)）")
            XCTAssertLessThan(frame.height, 60, "\(item.name): ボタンの範囲が枠の余白まで広がっている（\(frame)）")
        }
    }

    /// 背景のある枠に要素が 2 つあれば、どちらも自分の大きさのまま（直す前から同じ。入れ物にしても変わらない）。
    func testTwoElementsInsideBackgroundKeepTheirFrames() throws {
        let json = """
        {"version": 1, "body": {"type": "column", "props": {"width": "fill", "padding": 16, "background": "#EEEEEE"}, "children": [
          {"type": "button", "props": {"title": "開く"}},
          {"type": "text", "props": {"text": "説明"}}
        ]}}
        """
        let frames = try render(json, until: { Self.element(labeled: "説明", in: $0) != nil }) { window in
            Self.elements(in: window).filter { ["開く", "説明"].contains($0.accessibilityLabel) }.map(\.accessibilityFrame)
        }
        XCTAssertEqual(frames.count, 2, "\(frames)")
        for frame in frames {
            XCTAssertLessThan(frame.width, 200, "\(frames)")
        }
    }

    /// 背景のある枠に onTap があれば、中の文字はボタンとして読む（背景の無い枠と同じ。入れ物にしても押せる役割が消えない）。
    /// 押せる枠の中の、背景のある子の枠も入れ物にしない（入れ物にすると、押せる役割の付いた要素から子が外れる）。
    func testTappableBackgroundStillReadsAsButton() throws {
        let cases = [
            ##"{"type": "text", "props": {"text": "カード"}}"##,
            ##"{"type": "column", "props": {"padding": 8, "background": "#DDDDDD"}, "children": [{"type": "text", "props": {"text": "カード"}}]}"##,
        ]
        for props in [##""padding": 16, "background": "#EEEEEE""##, ##""padding": 16"##] {
            for child in cases {
                let json = """
                {"version": 1, "body": {"type": "column", "props": {\(props)}, "onTap": [{"type": "setState", "path": "tapped", "value": true}], "children": [
                  \(child)
                ]}}
                """
                let traits = try render(json, until: { Self.element(containing: "カード", in: $0) != nil }) { window in
                    Self.elements(in: window).filter { $0.accessibilityLabel?.contains("カード") == true }.map(\.accessibilityTraits)
                }
                XCTAssertEqual(traits.count, 1, "\(props) \(child): \(traits)")
                XCTAssertTrue(traits.first?.contains(.button) == true, "\(props) \(child): ボタンとして読まない（\(traits)）")
            }
        }
    }

    /// 背景のある text・column に読み上げのラベルがあれば、そのラベルの 1 つの要素として読む（入れ物にしても差し替わる）。
    func testLabelOnBackgroundIsRead() throws {
        let json = """
        {"version": 1, "body": {"type": "column", "props": {"spacing": 8}, "children": [
          {"type": "text", "props": {"text": "元の文字", "background": "#EEEEEE", "accessibilityLabel": "差し替えた文字"}},
          {"type": "column", "props": {"background": "#EEEEEE", "accessibilityLabel": "まとめた枠"}, "children": [
            {"type": "text", "props": {"text": "中 1"}}, {"type": "text", "props": {"text": "中 2"}}
          ]}
        ]}}
        """
        let labels = try render(json, until: { Self.element(labeled: "まとめた枠", in: $0) != nil }) { window in
            Self.elements(in: window).compactMap(\.accessibilityLabel)
        }
        XCTAssertTrue(labels.contains("差し替えた文字"), "\(labels)")
        XCTAssertTrue(labels.contains("まとめた枠"), "\(labels)")
        XCTAssertFalse(labels.contains("元の文字"), "\(labels)")
        XCTAssertFalse(labels.contains("中 1"), "\(labels)")
    }

    /// 背景のある progress にラベルを書けば、進み具合の要素にそのラベルが付き、値も読む（`.keep`）。
    /// ヒントは `button` だけに効く（仕様 12.1 節。コアの `applied(toType:)` が捨てる）ので、progress のヒントは読まない。
    func testProgressWithBackgroundKeepsLabelAndValue() throws {
        let json = """
        {"version": 1, "body": {"type": "column", "props": {"width": "fill", "padding": 16}, "children": [
          {"type": "progress", "props": {"value": 0.5, "width": "fill", "padding": 8, "background": "#EEEEEE",
            "accessibilityLabel": "読み込み", "accessibilityHint": "しばらく待つ"}}
        ]}}
        """
        let found = try render(json, until: { Self.element(labeled: "読み込み", in: $0) != nil }) { window in
            Self.elements(in: window).filter { $0.accessibilityLabel == "読み込み" }
                .map { (label: $0.accessibilityLabel ?? "", value: $0.accessibilityValue, hint: $0.accessibilityHint) }
        }
        XCTAssertEqual(found.count, 1, "\(found)")
        XCTAssertFalse((found.first?.value ?? "").isEmpty, "進み具合の値を読まない（\(found)）")
        XCTAssertNil(found.first?.hint ?? nil, "\(found)")
    }

    /// 背景のある text・column に見出し（accessibilityHeading）だけを書けば、中の文字を 1 つの見出しの要素にまとめて読む。
    func testHeadingOnBackgroundCombinesChildren() throws {
        let json = """
        {"version": 1, "body": {"type": "column", "props": {"spacing": 8, "width": "fill"}, "children": [
          {"type": "text", "props": {"text": "単独の見出し", "width": "fill", "background": "#EEEEEE", "accessibilityHeading": true}},
          {"type": "column", "props": {"width": "fill", "padding": 16, "background": "#EEEEEE", "accessibilityHeading": true}, "children": [
            {"type": "text", "props": {"text": "見出し A"}},
            {"type": "column", "props": {"padding": 4, "background": "#DDDDDD"}, "children": [{"type": "text", "props": {"text": "見出し B"}}]}
          ]}
        ]}}
        """
        let found = try render(json, until: { Self.element(containing: "見出し A", in: $0) != nil }) { window in
            Self.elements(in: window).compactMap { element -> (label: String, header: Bool)? in
                guard let label = element.accessibilityLabel else { return nil }
                return (label, element.accessibilityTraits.contains(.header))
            }
        }
        let single = found.filter { $0.label.contains("単独の見出し") }
        XCTAssertEqual(single.count, 1, "\(found)")
        XCTAssertTrue(single.first?.header == true, "見出しとして読まない（\(found)）")
        let combined = found.filter { $0.label.contains("見出し A") || $0.label.contains("見出し B") }
        XCTAssertEqual(combined.count, 1, "中の文字が 1 つにまとまらない（\(found)）")
        XCTAssertTrue(combined.first?.label.contains("見出し A") == true && combined.first?.label.contains("見出し B") == true, "\(found)")
        XCTAssertTrue(combined.first?.header == true, "見出しとして読まない（\(found)）")
    }

    /// 背景のある見本の swipeCards のカードは、中の文字を 1 つにまとめ、払う操作（パス・気になる）を持つ。
    func testSwipeCardWithBackgroundKeepsActions() throws {
        let json = """
        {"version": 1, "state": {"items": [{"id": "a", "name": "一枚目"}, {"id": "b", "name": "二枚目"}], "deck": {"top": 0}},
         "body": {"type": "column", "props": {"padding": 16, "width": "fill"}, "children": [
          {"type": "swipeCards", "props": {"items": "${state.items}", "key": "id", "bind": "deck.top", "leftLabel": "パス", "rightLabel": "気になる", "width": "fill"},
           "template": {"type": "stack", "props": {"width": "fill", "height": 240, "alignment": "bottomStart", "background": "#EEEEEE", "cornerRadius": 12}, "children": [
             {"type": "column", "props": {"width": "fill", "padding": 16, "background": {"linear": {"colors": ["#00000000", "#000000AA"]}}}, "children": [
               {"type": "text", "props": {"text": "${item.name}"}}, {"type": "text", "props": {"text": "説明の文"}}
             ]}
           ]}}
        ]}}
        """
        let found = try render(json, until: { Self.element(containing: "一枚目", in: $0) != nil }) { window in
            Self.elements(in: window).filter { $0.accessibilityLabel?.contains("一枚目") == true }
                .map { (label: $0.accessibilityLabel ?? "", actions: ($0.accessibilityCustomActions ?? []).map(\.name)) }
        }
        XCTAssertEqual(found.count, 1, "\(found)")
        XCTAssertTrue(found.first?.label.contains("説明の文") == true, "カードの中の文字が分かれた（\(found)）")
        XCTAssertEqual(Set(found.first?.actions ?? []), ["パス", "気になる"], "\(found)")
    }

    /// 背景のある行に swipeActions があれば、行の文字を 1 つにまとめ、払う操作を読み上げの操作として持つ。
    func testSwipeRowWithBackgroundKeepsActions() throws {
        let json = """
        {"version": 1, "state": {"mails": [{"id": "m1", "from": "差出人 1", "subject": "件名 1"}]},
         "body": {"type": "list", "props": {"items": "${state.mails}", "key": "id", "width": "fill", "height": "fill"},
          "template": {"type": "row", "props": {"spacing": 12, "width": "fill", "background": "#FFFFFF", "padding": 10},
           "swipeActions": {"leading": [{"label": "既読", "onTap": {"type": "setState", "path": "read", "value": true}}],
                            "trailing": [{"label": "削除", "role": "destructive", "onTap": {"type": "setState", "path": "mails", "value": []}}]},
           "children": [
             {"type": "column", "props": {"padding": 4, "background": "#EEEEEE"}, "children": [{"type": "text", "props": {"text": "${item.from}"}}]},
             {"type": "text", "props": {"text": "${item.subject}"}}
           ]}}}
        """
        let found = try render(json, until: { Self.element(containing: "件名 1", in: $0) != nil }) { window in
            Self.elements(in: window).filter {
                $0.accessibilityLabel?.contains("件名 1") == true || $0.accessibilityLabel?.contains("差出人 1") == true
            }.map { (label: $0.accessibilityLabel ?? "", actions: ($0.accessibilityCustomActions ?? []).map(\.name)) }
        }
        // 行は 1 つの要素で、行の文字をまとめ、払う操作を持つ（文字が分かれれば、どちらかの文字だけの要素が出て数が増える）。
        XCTAssertEqual(found.count, 1, "\(found)")
        XCTAssertTrue(found.first.map { $0.label.contains("差出人 1") && $0.label.contains("件名 1") } == true, "\(found)")
        XCTAssertEqual(Set(found.first?.actions ?? []), ["既読", "削除"], "\(found)")
    }

    /// 部品カタログの払える一覧（catalog-list-swipe）は、1 行が 1 つの要素で、払う操作（ピン・削除・既読か未読）を持つ（#484）。
    /// Compose も行を 1 つの節点にまとめ（`mergeDescendants`）、同じ操作を `customActions` に載せる。
    func testCatalogSwipeListHasOneElementPerRow() throws {
        let url = SampleScreens.samples.appendingPathComponent("catalog/catalog-list-swipe.json")
        let json = try String(contentsOf: url, encoding: .utf8)
        let rows = try render(json, until: { window in
            Self.elements(in: window).contains { !($0.accessibilityCustomActions ?? []).isEmpty }
        }) { window in
            Self.elements(in: window).filter { !($0.accessibilityCustomActions ?? []).isEmpty }
                .map { (label: $0.accessibilityLabel ?? "", actions: ($0.accessibilityCustomActions ?? []).map(\.name)) }
        }
        XCTAssertFalse(rows.isEmpty)
        XCTAssertEqual(Set(rows.map(\.label)).count, rows.count, "同じ行が 2 つ以上の要素になった（\(rows)）")
        for row in rows {
            XCTAssertEqual(row.actions.count, 3, "\(row)")
            XCTAssertTrue(Set(row.actions).isSuperset(of: ["ピン", "削除"]), "\(row)")
            XCTAssertTrue(row.actions.contains("既読") || row.actions.contains("未読"), "\(row)")
        }
    }

    /// 背景を状態で null ⇄ 色に切り替えても、中の View を作り直さない（スクロールの View とその位置がそのまま）。
    /// View の形を式の値で分けると、切り替えのたびに中の木が作り直され、子の @State・スクロールの位置・フォーカスが消える。
    /// JSON にはノードの onAppear が無いので、作り直しはスクロールの View が同じものか・位置が残るかで見る。
    /// 色 ⇄ 色は形が変わらない場合の対照。
    func testTogglingBackgroundKeepsChildren() throws {
        for background in [##""background": "${state.sel ? '#FF0000' : null}""##, ##""background": "${state.sel ? '#FF0000' : '#00FF00'}""##] {
            try toggle(background)
        }
    }

    /// [background] を書いた枠の中に scroll を置き、位置を動かしてから、ボタンで状態を 2 回切り替える。
    private func toggle(_ background: String) throws {
        var lines: [String] = []
        for index in 0 ..< 30 {
            lines.append(##"{"type": "text", "props": {"text": "行 \##(index)", "height": 44}}"##)
        }
        let json = """
        {"version": 1, "state": {"sel": false}, "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
          {"type": "button", "props": {"title": "切り替え"}, "onTap": [{"type": "setState", "path": "sel", "value": "${!state.sel}"}]},
          {"type": "column", "props": {"width": "fill", "height": 300, \(background)}, "children": [
            {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [\(lines.joined(separator: ","))]}
          ]}
        ]}}
        """
        try render(json, until: { Self.scrollViews(in: $0).first != nil && Self.element(labeled: "切り替え", in: $0) != nil }) { window in
            guard let scroll = Self.scrollViews(in: window).first else { return XCTFail("スクロールが無い") }
            scroll.setContentOffset(CGPoint(x: 0, y: 200), animated: false)
            for round in 1 ... 2 {
                guard let toggle = Self.element(labeled: "切り替え", in: window) else { return XCTFail("ボタンが無い") }
                XCTAssertTrue(toggle.accessibilityActivate(), "ボタンを押せない")
                Self.wait(seconds: 0.5)
                let after = Self.scrollViews(in: window)
                XCTAssertEqual(after.count, 1, "\(round) 回目: \(after)")
                XCTAssertTrue(after.first === scroll, "\(background) \(round) 回目: スクロールの View が作り直された")
                XCTAssertEqual(after.first?.contentOffset.y ?? 0, 200, accuracy: 1, "\(round) 回目: スクロールの位置が戻った")
            }
        }
    }

    /// `row` で残りを分け合って `toggle` の取り分がスイッチより狭くなっても、スイッチを潰さず、末尾（行の終わり）に揃えたまま
    /// にする（仕様 13.1 節。`SduiMinimumWidthLayout`。#331）。取り分を 10pt にしたときの幅を最小の幅 m とみなし、
    /// m − 1・m・m + 1 と広い取り分で、要素の末尾の位置が変わらず、幅が m を下回らないこと（m の前後では高さも変わらないこと）を見る。
    func testToggleKeepsItsMinimumWidthInANarrowShare() throws {
        try checkToggleMinimumWidth(rightToLeft: false)
    }

    /// 右から左の言語でも、末尾（左）に揃えたまま、足りない分は先頭側（右）に出す（Compose の `placeRelative` と同じ。
    /// Android は `SduiStableLayoutTest.aToggleKeepsTheSwitchWidthRightToLeft`。#234）。
    func testToggleKeepsItsMinimumWidthInANarrowShareRightToLeft() throws {
        try checkToggleMinimumWidth(rightToLeft: true)
    }

    private func checkToggleMinimumWidth(rightToLeft: Bool) throws {
        func frame(share: CGFloat) throws -> CGRect {
            // 幅 300 の行に、幅 (300 − 取り分) の空の枠と toggle を並べる（間隔 0）。toggle の取り分は残りの幅。
            let json = """
            {"version": 1, "state": {"on": true}, "body": {"type": "column", "props": {"width": "fill", "alignment": "start"}, "children": [
              {"type": "row", "props": {"width": 300, "spacing": 0}, "children": [
                {"type": "column", "props": {"width": \(300 - share), "height": 10}},
                {"type": "toggle", "props": {"bind": "on", "label": "通知"}}
              ]}
            ]}}
            """
            let document = try SduiDocument.parse(Data(json.utf8))
            let view = SduiView(document: document).environment(\.layoutDirection, rightToLeft ? .rightToLeft : .leftToRight)
            let frames = try render(view: view, until: { Self.element(labeled: "通知", in: $0) != nil }) { window in
                Self.elements(in: window).filter { $0.accessibilityLabel == "通知" }.map(\.accessibilityFrame)
            }
            XCTAssertEqual(frames.count, 1, "取り分 \(share): \(frames)")
            return try XCTUnwrap(frames.first, "取り分 \(share)")
        }
        let narrow = try frame(share: 10)
        let minimum = narrow.width.rounded(.up)
        XCTAssertGreaterThan(minimum, 20, "スイッチが潰れている（\(narrow)）")
        for share in [minimum - 1, minimum, minimum + 1, 200] {
            let found = try frame(share: share)
            // 末尾は左から右なら右端、右から左なら左端。
            let end = rightToLeft ? (found.minX, narrow.minX) : (found.maxX, narrow.maxX)
            XCTAssertEqual(end.0, end.1, accuracy: 0.5, "取り分 \(share): 末尾が揃っていない（\(found) と \(narrow)）")
            // 最小の幅の前後では、高さを置く幅で測る（狭い取り分で測った高さにしない。広い取り分では文字の折り返しが変わりうるので比べない）。
            if share < 200 {
                XCTAssertEqual(found.height, narrow.height, accuracy: 0.5, "取り分 \(share): 高さが変わった（\(found) と \(narrow)）")
            }
            XCTAssertGreaterThanOrEqual(found.width, narrow.width - 0.5, "取り分 \(share): 最小の幅より狭い（\(found)）")
        }
    }

    /// スイッチを押しても、スイッチ自身と下の部品の位置は変わらない（Android の `SduiStableLayoutTest` と同じ形。#331）。
    func testSwitchingDoesNotMoveNeighbours() throws {
        let json = """
        {"version": 1, "state": {"on": false}, "body": {"type": "column", "children": [
          {"type": "toggle", "props": {"label": "通知を受け取る", "bind": "on"}},
          {"type": "text", "props": {"text": "下の文字"}}
        ]}}
        """
        try render(json, until: { Self.element(labeled: "下の文字", in: $0) != nil }) { window in
            let toggle = try XCTUnwrap(Self.element(labeled: "通知を受け取る", in: window))
            let toggleBefore = toggle.accessibilityFrame
            let valueBefore = toggle.accessibilityValue
            let belowBefore = try XCTUnwrap(Self.element(labeled: "下の文字", in: window)).accessibilityFrame
            XCTAssertTrue(toggle.accessibilityActivate(), "スイッチを押せない")
            Self.wait(seconds: 0.5)
            let toggleAfter = try XCTUnwrap(Self.element(labeled: "通知を受け取る", in: window))
            XCTAssertNotEqual(toggleAfter.accessibilityValue, valueBefore, "押しても切り替わらない（\(String(describing: valueBefore))）")
            Self.assertSameFrame(toggleAfter.accessibilityFrame, toggleBefore, "スイッチ")
            Self.assertSameFrame(try XCTUnwrap(Self.element(labeled: "下の文字", in: window)).accessibilityFrame, belowBefore, "下の文字")
        }
    }

    /**
     * 絵を入れ替えるアイコン（`heart` → `heart.fill`。出すほうは `transition: scale`）を切り替えても、行と下の部品は動かない
     * （#232 で、出し入れの間に下の要素がずれた。Android の `SduiStableLayoutTest` と同じ形。#331）。
     */
    func testSwappingAnIconDoesNotMoveNeighbours() throws {
        let json = """
        {"version": 1, "state": {"liked": false}, "body": {"type": "column", "children": [
          {"type": "button", "props": {"title": "いいねを切り替える"}, "onTap": {"type": "setState", "path": "liked", "value": "${!state.liked}"}},
          {"type": "row", "props": {"spacing": 4, "alignment": "center"},
           "children": [
            {"type": "stack", "props": {"alignment": "center"}, "children": [
              {"type": "icon", "props": {"name": "heart", "size": 18}, "visible": "${!state.liked}"},
              {"type": "icon", "props": {"name": "heart.fill", "size": 18}, "visible": "${state.liked}", "transition": "scale"}
            ]},
            {"type": "text", "props": {"text": "count ${state.liked ? 129 : 128}"}}
          ]},
          {"type": "text", "props": {"text": "下の文字"}}
        ]}}
        """
        try render(json, until: { Self.element(containing: "count 128", in: $0) != nil }) { window in
            let row = try XCTUnwrap(Self.element(containing: "count 128", in: window))
            let rowBefore = row.accessibilityFrame
            let belowBefore = try XCTUnwrap(Self.element(labeled: "下の文字", in: window)).accessibilityFrame
            // 行の onTap は読み上げの操作（accessibilityActivate）では押せない（SwiftUI の onTapGesture は指の位置で押す）ので、
            // 同じ値を書くボタンで切り替える（見るのは絵の入れ替えで周りが動かないこと。どこで押したかは関係ない）。
            let button = try XCTUnwrap(Self.element(labeled: "いいねを切り替える", in: window))
            XCTAssertTrue(button.accessibilityActivate(), "ボタンを押せない")
            // 出し入れの途中（既定の長さより短い時点）と、終わった後の両方で見る。
            Self.wait(seconds: 0.1)
            Self.assertSameFrame(try XCTUnwrap(Self.element(labeled: "下の文字", in: window)).accessibilityFrame, belowBefore, "途中の下の文字")
            Self.wait(seconds: 0.6)
            let rowAfter = try XCTUnwrap(Self.element(containing: "count 129", in: window), "押しても数が変わらない")
            XCTAssertEqual(rowAfter.accessibilityFrame.minY, rowBefore.minY, accuracy: 0.5, "行の位置が変わった")
            XCTAssertEqual(rowAfter.accessibilityFrame.height, rowBefore.height, accuracy: 0.5, "行の高さが変わった")
            Self.assertSameFrame(try XCTUnwrap(Self.element(labeled: "下の文字", in: window)).accessibilityFrame, belowBefore, "下の文字")
        }
    }

    /// タブを切り替えて戻っても、前のタブの画面を作り直さない（データを取り直さず、スクロールの位置も残す。仕様 18.1 節。
    /// Android の `SduiTabHostTest.returningToATabKeepsItsScreen` と同じ形。#331）。
    func testReturningToATabKeepsItsScreen() throws {
        let app = try SduiAppDocument.parse(Data("""
        {"version": 1, "tabs": [
          {"id": "a", "label": "タブA", "icon": "house", "route": "a"},
          {"id": "b", "label": "タブB", "icon": "magnifyingglass", "route": "b"}
        ]}
        """.utf8))
        let fetcher = CountingFetcher()
        func screen(_ route: String) throws -> SduiDocument {
            let other = route == "a" ? "b" : "a"
            var rows: [String] = []
            for index in 0 ..< 30 {
                rows.append(##"{"type": "text", "props": {"text": "\##(route) 行 \##(index)", "height": 44}}"##)
            }
            // 取得の結果は読み上げの木で見える所（スクロールの外）に出す。
            let json = """
            {"version": 1, "data": {"greeting": {"request": {"endpoint": "greeting", "params": {"route": "\(route)"}}}},
             "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
               {"type": "async", "source": "greeting", "content": {"type": "text", "props": {"text": "${data.greeting.value}"}}},
               {"type": "button", "props": {"title": "\(other) へ"}, "onTap": {"type": "navigate", "route": "\(other)", "presentation": "root"}},
               {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [\(rows.joined(separator: ","))]}
             ]}}
            """
            return try SduiDocument.parse(Data(json.utf8))
        }
        let documents = ["a": try screen("a"), "b": try screen("b")]
        let navigators = TabNavigators()
        let host = SduiTabHost(app: app) { entry, navigator in
            let _ = navigators.keep(navigator, for: entry.route)
            if let document = documents[entry.route] {
                SduiView(document: document)
            } else {
                Text(verbatim: "知らない画面 \(entry.route)")
            }
        }
        .sduiDataFetcher(fetcher)
        try render(view: host, until: { Self.element(labeled: "hello a", in: $0) != nil }) { window in
            let scroll = try XCTUnwrap(Self.scrollViews(in: window).first, "タブA のスクロールが無い")
            scroll.setContentOffset(CGPoint(x: 0, y: 200), animated: false)
            // タブのバーのボタンは読み上げの操作（accessibilityActivate）では切り替わらなかった（CI で確かめた）ので、
            // タブの最初の画面への root の navigate（仕様 18.1 節。タブを移る）で切り替える。最初の画面の state と View は残る。
            XCTAssertTrue(try XCTUnwrap(Self.element(labeled: "b へ", in: window), "b へ のボタンが無い").accessibilityActivate())
            // タブB に移ったかは、タブB の画面が取得したかで見る（読み上げの木は、新しく出たタブの分が揃うまで遅れることがある。CI で 3 秒では見えなかった）。
            Self.waitUntil { fetcher.counts()["b"] == 1 }
            XCTAssertEqual(fetcher.counts()["b"], 1, "タブB に移らない")
            // 取得はタブが入れ替わる前にも走りうるので、タブB のスクロールが窓に出てから戻る（タブA が隠れないまま通さない）。
            let shown = { Self.scrollViews(in: window).contains { $0 !== scroll } }
            Self.waitUntil(shown)
            XCTAssertTrue(shown(), "タブB の画面が出ない")
            Self.wait(seconds: 0.3)
            // 戻りは、タブB の画面を開く係から移る（ボタンの `navigate` と同じ入り口）。タブB の読み上げの木は混んだ CI で遅れて揃い、
            // 「a へ」のボタンを探すと見つからずに落ちた（#1776）。
            let opener = try XCTUnwrap(navigators["b"], "タブB の画面を開く係が無い")
            XCTAssertTrue(opener.navigate("a", presentation: .root), "タブA に移れない")
            Self.waitUntil { Self.element(labeled: "hello a", in: window) != nil }
            Self.wait(seconds: 0.3)
            XCTAssertNotNil(Self.element(labeled: "hello a", in: window), "タブA に戻らない")
            XCTAssertEqual(fetcher.counts(), ["a": 1, "b": 1], "タブを切り替えて取得し直した")
            let after = Self.scrollViews(in: window)
            XCTAssertTrue(after.contains { $0 === scroll }, "タブA のスクロールの View が作り直された")
            XCTAssertEqual(scroll.contentOffset.y, 200, accuracy: 1, "タブA のスクロールの位置が戻った")
        }
    }

    /// 引っ張って更新で `onRefresh` の列が 1 回だけ走り、インジケータが消えて元の位置に戻る（#331）。
    /// Android は `SduiRefreshTest.pullingAVerticalListRunsTheList`。
    ///
    /// 指で引っ張る操作はアプリの中のテストからは出せないので、SwiftUI の `refreshable` が置く `UIRefreshControl` に、
    /// 指を離したときと同じ `valueChanged` を送る。
    func testPullToRefreshRunsTheListOnceAndSettles() throws {
        let fetcher = CountingFetcher()
        var rows: [String] = []
        for index in 0 ..< 30 {
            rows.append(##"{"type": "text", "props": {"text": "行 \##(index)", "height": 44}}"##)
        }
        let document = try SduiDocument.parse(Data("""
        {"version": 1, "data": {"greeting": {"request": {"endpoint": "greeting", "params": {"route": "r"}}}},
         "body": {"type": "column", "props": {"width": "fill", "height": "fill"}, "children": [
           {"type": "async", "source": "greeting", "content": {"type": "text", "props": {"text": "${data.greeting.value}"}}},
           {"type": "scroll", "props": {"width": "fill", "height": "fill"}, "children": [\(rows.joined(separator: ","))],
            "onRefresh": {"type": "reload", "source": "greeting"}}
         ]}}
        """.utf8))
        let view = SduiView(document: document).sduiDataFetcher(fetcher)
        try render(view: view, until: { _ in fetcher.counts()["r"] == 1 }) { window in
            let scroll = try XCTUnwrap(Self.scrollViews(in: window).first, "スクロールが無い")
            let control = try XCTUnwrap(scroll.refreshControl, "引っ張って更新の UIRefreshControl が無い")
            let resting = scroll.contentOffset.y
            control.beginRefreshing()
            control.sendActions(for: .valueChanged)
            Self.waitUntil { fetcher.counts()["r"] == 2 && !control.isRefreshing }
            XCTAssertEqual(fetcher.counts()["r"], 2, "引っ張って更新で取得し直さない")
            XCTAssertFalse(control.isRefreshing, "列が終わってもインジケータが消えない")
            // 戻りのアニメーションを待ってから、位置と回数（2 回目の列が走っていない）を見る。
            Self.wait(seconds: 0.6)
            XCTAssertEqual(scroll.contentOffset.y, resting, accuracy: 1, "インジケータが消えても元の位置に戻らない")
            XCTAssertEqual(fetcher.counts()["r"], 2, "引っ張って更新の列が 2 回以上走った")
        }
    }

    /// [condition] が真になるまで（10 秒まで。混んだ CI の Mac でも足りる長さ）待つ。
    private static func waitUntil(_ condition: () -> Bool) {
        let deadline = Date().addingTimeInterval(10)
        while !condition(), Date() < deadline {
            wait(seconds: 0.05)
        }
    }

    private static func assertSameFrame(_ found: CGRect, _ expected: CGRect, _ name: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(found.minX, expected.minX, accuracy: 0.5, "\(name): \(found) と \(expected)", file: file, line: line)
        XCTAssertEqual(found.minY, expected.minY, accuracy: 0.5, "\(name): \(found) と \(expected)", file: file, line: line)
        XCTAssertEqual(found.width, expected.width, accuracy: 0.5, "\(name): \(found) と \(expected)", file: file, line: line)
        XCTAssertEqual(found.height, expected.height, accuracy: 0.5, "\(name): \(found) と \(expected)", file: file, line: line)
    }

    /// 新しい窓に描き、[ready] が真になるまで（5 秒まで）待ってから [read] で読む。
    private func render<T>(_ json: String, until ready: (UIWindow) -> Bool, read: (UIWindow) throws -> T) throws -> T {
        let document = try SduiDocument.parse(Data(json.utf8))
        return try render(view: SduiView(document: document), until: ready, read: read)
    }

    /// [view] を新しい窓に描き、[ready] が真になるまで（5 秒まで）待ってから [read] で読む。
    private func render<T>(view: some View, until ready: (UIWindow) -> Bool, read: (UIWindow) throws -> T) throws -> T {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: view)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        let deadline = Date().addingTimeInterval(5)
        while !ready(window), Date() < deadline {
            Self.wait(seconds: 0.05)
        }
        // 読み上げの木は描いたあとに少し遅れて揃うので、見つかってからもう一呼吸置く。
        Self.wait(seconds: 0.2)
        return try read(window)
    }

    private static func wait(seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }

    private static func element(labeled label: String, in root: NSObject) -> NSObject? {
        elements(in: root).first { $0.accessibilityLabel == label }
    }

    private static func element(containing text: String, in root: NSObject) -> NSObject? {
        elements(in: root).first { $0.accessibilityLabel?.contains(text) == true }
    }

    /// 窓の中のスクロールの View（UIKit の View の木だけをたどる）。
    private static func scrollViews(in root: UIView) -> [UIScrollView] {
        var found: [UIScrollView] = []
        var stack: [UIView] = [root]
        while let view = stack.popLast() {
            if let scroll = view as? UIScrollView, scroll.contentSize.height > scroll.bounds.height {
                found.append(scroll)
            }
            stack.append(contentsOf: view.subviews)
        }
        return found
    }

    /// 窓の中の読み上げの要素（入れ物の中もたどる）。入れ物そのもの（要素でないもの）は含めない。
    /// 読み上げと同じたどり方にする：入れ物が子の要素（`accessibilityElements`・`accessibilityElementCount`）を持てばそれだけを、
    /// 持たない View なら subviews をたどる。両方をたどると、同じ要素に 2 つの道で着いて 2 回数えてしまう（List の行。#484）。
    /// 同じ要素は 1 回だけ数える。
    private static func elements(in root: NSObject) -> [NSObject] {
        var found: [NSObject] = []
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        // 木が循環していても止まるよう、一度見たものはたどらず、たどる数にも上限を置く。
        while let node = stack.popLast(), seen.count < 10_000 {
            guard seen.insert(ObjectIdentifier(node)).inserted else { continue }
            if node.isAccessibilityElement {
                found.append(node)
            }
            if let children = node.accessibilityElements as? [NSObject], !children.isEmpty {
                stack.append(contentsOf: children)
                continue
            }
            let count = node.accessibilityElementCount()
            if count != NSNotFound, count > 0 {
                stack.append(contentsOf: (0 ..< count).compactMap { node.accessibilityElement(at: $0) as? NSObject })
            } else if let view = node as? UIView {
                stack.append(contentsOf: view.subviews)
            }
        }
        return found
    }
}

/// SwiftUI は、読み上げなどの支援の機能が動いているときにしか読み上げの木を作らない。テストの中では動いていないので、
/// シミュレータの支援の機能の土台（libAccessibility）に、このアプリで支援の機能が動いていることにさせる（テストのコードだけ）。
///
/// 関数が見つからなければ、テストを飛ばさずに落とす（わざと。飛ばすと、OS の版が変わって何も確かめていないのに緑になる）。
enum AccessibilitySwitch {
    private typealias Getter = @convention(c) () -> Bool
    private typealias Setter = @convention(c) (Bool) -> Void

    static func isEnabled() throws -> Bool {
        unsafeBitCast(try symbol("_AXSApplicationAccessibilityEnabled"), to: Getter.self)()
    }

    static func setEnabled(_ enabled: Bool) throws {
        unsafeBitCast(try symbol("_AXSApplicationAccessibilitySetEnabled"), to: Setter.self)(enabled)
    }

    private static func symbol(_ name: String) throws -> UnsafeMutableRawPointer {
        guard let handle = dlopen("/usr/lib/libAccessibility.dylib", RTLD_NOW), let symbol = dlsym(handle, name) else {
            throw TestSetupError("読み上げの木を作らせる関数 \(name) が見つからない（OS の版で変わったら、このテストの読み方を直す）")
        }
        return symbol
    }
}

/// テストの準備ができなかった（落とす）。ほかのテストのファイルも使う。
struct TestSetupError: Error, CustomStringConvertible {
    let description: String

    init(_ description: String) {
        self.description = description
    }
}

/// 描いた画面の route ごとに、その画面を開く係を持つ。
@MainActor
private final class TabNavigators {
    private var values: [String: SduiNavigator] = [:]

    func keep(_ navigator: SduiNavigator, for route: String) {
        values[route] = navigator
    }

    subscript(route: String) -> SduiNavigator? { values[route] }
}

/// route ごとの取得の回数を数え、`hello <route>` を返す取得。
private final class CountingFetcher: SduiDataFetcher, @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: Int] = [:]

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        let route = request["params"]?["route"]?.stringValue ?? "?"
        lock.withLock { values[route, default: 0] += 1 }
        return .string("hello \(route)")
    }

    func counts() -> [String: Int] {
        lock.withLock { values }
    }
}

import SduiNative
import SwiftUI
import UIKit
import XCTest

/// 画面のテストの実行器（`SduiScreenTest`）は描かずに答えを出すので、レンダラと食い違っても自分では気づけない。共有の表
/// （`schema/samples/screen-tests/`）の画面を本物の描画で開き、同じ手順を読み上げの操作と文字の入力で行って、出ているノード・文字・
/// `state`・アプリに渡ったアクションが実行器と同じか、実行器が断る手順は描画でも何も起こさないかを比べる
/// （Android は `SduiScreenTestRenderTest`）。
@MainActor
final class ScreenTestRenderTests: XCTestCase {
    /// 比べる所の数の下限（まねる所を減らして、何も比べずに緑になるのを防ぐ）。
    private static let minimumCompared = 300

    /// 読み上げの操作と文字でまねる手順。
    private static let mimicked: Set<String> = ["tap", "onTap", "onSubmit", "swipe", "input textField", "input toggle"]

    /// まねない手順。最初に出た所でその事例を止める。選ぶ・動かす入力は、値が入るかを描画と同じコアの関数で決めるので、ここでは比べない。
    private static let unmimickedKinds: Set<String> = [
        "input button", "input calendar", "input datePicker", "input navigation.search", "input pager", "input picker", "input slider",
        "menu", "onBlur", "onChange", "onDismiss", "onRefresh", "onReorder", "reorder", "swipeAction", "大きさの無い image",
        "input 改行（1 行の欄）",
    ]

    /// 描画で比べない事例（理由は Android の `NOT_DRAWN` と同じ）。
    private static let notDrawn = [
        "onResult の中の navigate が結果を返し続けるなら",
        "id と state のキーはコードポイントで比べる",
        "同じ部品を 2 回使う画面",
        "項目の番号の読み方の端",
        "ナビゲーションのバーのボタンは id で",
        "event と env の手順。画面の data は読み込む前",
        "reload・loadMore は取得をせず",
    ]

    private var differences: [String] = []
    private var unmimicked: Set<String> = []
    private var compared = 0

    override func setUp() async throws {
        try await super.setUp()
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        UIView.setAnimationsEnabled(false)
        addTeardownBlock { @MainActor in
            UIView.setAnimationsEnabled(true)
            try AccessibilitySwitch.setEnabled(original)
        }
    }

    func testTheRunnerAnswersLikeTheRenderer() async throws {
        // 事例が多いので、古い iOS 向けの分岐の回（scripts/ci-ios-device.sh）では回さない。
        try XCTSkipIf(ProcessInfo.processInfo.environment["SDUI_OLD_OS_PATHS"] == "1", "スクショの回で 1 度だけ比べる")
        try XCTSkipIf(ScreenshotFile.recording, "撮り直しの回では比べない")
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first, "窓の場面が無い")
        let table = SampleScreens.repository.appendingPathComponent("schema/samples/screen-tests/basic.json")
        let cases = try XCTUnwrap(JsonValue.parse(Data(contentsOf: table))["cases"]?.arrayValue)
        for item in cases {
            let name = item["name"]?.stringValue ?? ""
            if Self.notDrawn.contains(where: name.hasPrefix) { continue }
            let screen = try XCTUnwrap(item["screen"], name)
            let test = try XCTUnwrap(item["test"], name)
            let document = try SduiDocument.parse(Data(screen.canonicalJSON.utf8))
            let result = await SduiScreenTest.run(document, test: test)
            // 書き方の誤りで走らせないテストは比べない。
            if result.failures.contains(where: { $0.step < 0 }) { continue }

            let stage = try ScreenTestStage(screen: screen, given: test["given"])
            let window = UIWindow(windowScene: scene)
            // 全部のノードが窓に入る大きさにする（Android の窓と同じ）。
            window.frame = CGRect(x: 0, y: 0, width: 900, height: 3000)
            window.rootViewController = UIHostingController(rootView: stage.view)
            window.makeKeyAndVisible()
            await settle(stage, name)
            let steps = test["steps"]?.arrayValue ?? []
            let states = await play(Played(name: name, stage: stage, window: window), steps, result.failures)
            window.endEditing(true)
            window.isHidden = true
            window.rootViewController = nil
            await compareStates(name, document, test, steps, states)
        }
        XCTAssertEqual(differences, [], differences.joined(separator: "\n"))
        XCTAssertEqual(unmimicked.sorted(), Self.unmimickedKinds.sorted(), "まねない手順の種類が変わった")
        XCTAssertGreaterThanOrEqual(compared, Self.minimumCompared, "比べた所が少ない")
    }

    /// 描いている 1 つの事例。
    private struct Played {
        let name: String
        let stage: ScreenTestStage
        let window: UIWindow
    }

    /// 描画の `states`（手順ごとの `state`）を確かめとして手順の間に挟み、実行器の `state` が手順ごとに同じかを見る。
    private func compareStates(_ name: String, _ document: SduiDocument, _ test: JsonValue, _ steps: [JsonValue], _ states: [JsonValue]) async {
        var fields = test.objectValue ?? [:]
        fields["steps"] = .array(states.enumerated().flatMap { index, state -> [JsonValue] in [steps[index], ["expect": ["state": state]]] })
        let result = await SduiScreenTest.run(document, test: .object(fields))
        compared += states.count
        for failure in result.failures where failure.step % 2 == 1 {
            differences.append("\(name) #\(failure.step / 2) の後の state が描画と違う: \(failure.message)")
        }
    }

    /// 手順を順に行って比べ、手順ごとの後の `state` を返す。描画でまねられない手順が来たら、そこで止める（後の様子が揃わないため）。
    /// 指す所が描かれていないのは違いとして出す。
    private func play(_ played: Played, _ steps: [JsonValue], _ failures: [SduiScreenTestFailure]) async -> [JsonValue] {
        let stage = played.stage
        var states: [JsonValue] = []
        var seen = 0
        for (index, step) in steps.enumerated() {
            guard let fields = step.objectValue, fields.count == 1, let (kind, value) = fields.first else { return states }
            let failed = failures.filter { $0.step == index }
            let refused = failed.first { $0.check == .step }
            func differ(_ message: String) { differences.append("\(played.name) #\(index) \(message)") }
            switch kind {
            case "expect":
                for message in await expect(played, value, failed, seen: seen) { differ(message) }
                if value["actions"] != nil { seen = stage.calls.count }
            case "env":
                stage.env = .object((stage.env.objectValue ?? [:]).merging(value.objectValue ?? [:]) { $1 })
                await settle(stage, played.name)
            case "data":
                return states
            default:
                // 払い終えた山は何も描かないので、払う所が無い。
                if refused?.message.hasSuffix("残りのカードが無い") == true { return states }
                let before = (stage.calls.count, stage.state)
                let done = await operate(played, kind, value, refused: refused != nil)
                // 払ったカードは飛び終えてから書くので、その間の静けさでは止めない。
                await settle(stage, played.name, rounds: kind == "swipe" ? Self.swipeRounds : Self.quietRounds)
                if done == .nothingToPress { break }
                if refused == nil, done != .yes {
                    if done == .noPlace { differ("実行器は動かしたが、描画では指す所が無い: \(step.canonicalJSON)") }
                    return states
                }
                if let refused, done == .yes {
                    compared += 1
                    if before != (stage.calls.count, stage.state) {
                        differ("実行器は断るが、描画では動いた: \(refused.message)")
                        return states
                    }
                }
            }
            states.append(stage.state)
        }
        return states
    }

    /// 手順を読み上げの操作・文字の入力で行えたか。
    private enum Done {
        case yes
        /// 指す先が描かれていない・その部品に押す（打つ）所が無い。
        case noPlace
        /// 断る手順で、押す要素が無い（何も起きないのと同じ。比べた数には入れない）。
        case nothingToPress
        /// このテストがまねない種類の手順（`unmimicked` に残す）。
        case unmimicked
    }

    private func operate(_ played: Played, _ kind: String, _ value: JsonValue, refused: Bool) async -> Done {
        let name = kind == "event" ? value["name"]?.stringValue ?? "" : kind
        let id = value.stringValue ?? value["id"]?.stringValue ?? ""
        let frame = played.stage.find(id)
        let what = name == "input" ? "input \(frame?.type ?? id)" : name
        guard Self.mimicked.contains(what) else {
            unmimicked.insert(what)
            return .unmimicked
        }
        guard let frame else { return .noPlace }
        if frame.bounds.isEmpty {
            unmimicked.insert("大きさの無い \(frame.type)")
            return .unmimicked
        }
        switch what {
        case "tap", "onTap":
            // 押せない部品には読み上げの要素も無いことがある（断る手順なら、何も起きないのと同じ）。
            let found = refused
                ? self.element(at: frame.bounds, in: played.window)
                : await waited { self.element(at: frame.bounds, in: played.window) }
            guard let element = found else { return refused ? .nothingToPress : .noPlace }
            _ = element.accessibilityActivate()
            return .yes
        case "onSubmit":
            return submit(in: frame.bounds, played.window) ? .yes : .noPlace
        case "swipe":
            return await swipe(frame, left: value["direction"]?.stringValue == "left", played.window) ? .yes : .noPlace
        case "input textField":
            guard let text = value["value"]?.stringValue else { return .noPlace }
            // iOS の 1 行の欄は、入ってきた改行を空白に替える（OS の動き）。
            if text.contains("\n"), field(in: frame.bounds, played.window) is UITextField {
                unmimicked.insert("input 改行（1 行の欄）")
                return .unmimicked
            }
            return type(text, in: frame.bounds, played.window) ? .yes : .noPlace
        default:
            guard case let .bool(on)? = value["value"] else { return .noPlace }
            let switches = Self.views(in: played.window).compactMap { $0 as? UISwitch }
            guard let view = switches.first(where: { frame.bounds.insetBy(dx: -1, dy: -1).contains(Self.center($0)) }) else { return .noPlace }
            // 今と同じ値は、押さないのと同じ。
            if view.isOn == on { return .yes }
            guard let element = await waited({ self.element(at: frame.bounds, in: played.window) }) else { return .noPlace }
            _ = element.accessibilityActivate()
            return .yes
        }
    }

    /// 枠の真ん中にある、いちばん小さい読み上げの要素（指で押したときにいちばん内側へ届くのと同じ）。真ん中に無ければ、枠の中の最初のもの。
    private func element(at bounds: CGRect, in window: UIWindow) -> NSObject? {
        let all = Self.elements(in: window)
        let center = CGPoint(x: bounds.midX, y: bounds.midY)
        func area(_ element: NSObject) -> CGFloat { element.accessibilityFrame.width * element.accessibilityFrame.height }
        return all.filter { $0.accessibilityFrame.contains(center) }.min { area($0) < area($1) }
            ?? all.first { bounds.contains(CGPoint(x: $0.accessibilityFrame.midX, y: $0.accessibilityFrame.midY)) }
    }

    /// いちばん上のカードを、読み上げの操作（パス・気になる）で払う。
    private func swipe(_ frame: SduiLayoutRecorder.Frame, left: Bool, _ window: UIWindow) async -> Bool {
        guard case let .swipeCards(cards) = SduiComponent.resolve(type: frame.type, props: frame.props, location: "", report: nil) else {
            return false
        }
        let label = left ? cards.leftLabel : cards.rightLabel
        // 隣の山の操作を拾わないよう、真ん中が枠の中にある要素だけを見る。
        let found = await waited {
            Self.elements(in: window).filter { Self.isInside($0, frame.bounds) }
                .flatMap { $0.accessibilityCustomActions ?? [] }.first { $0.name == label }
        }
        guard let action = found else { return false }
        if let handler = action.actionHandler { return handler(action) }
        guard let target = action.target as? NSObject else { return false }
        _ = target.perform(action.selector, with: action)
        return true
    }

    /// 欄の違う所だけを選んで打つ（丸ごと入れ替えると、途中に打った改行が確定キーに見えない）。UIKit が人の入力で呼ぶ確かめを先に呼ぶ。
    private func type(_ text: String, in bounds: CGRect, _ window: UIWindow) -> Bool {
        guard let field = self.field(in: bounds, window), Self.isUsable(field) else { return false }
        let new = text as NSString
        let shown = ((field as? UITextField)?.text ?? (field as? UITextView)?.text ?? "") as NSString
        var head = 0
        while head < min(new.length, shown.length), new.character(at: head) == shown.character(at: head) { head += 1 }
        // サロゲートの組の途中で切らない。
        if head > 0, UTF16.isLeadSurrogate(new.character(at: head - 1)) { head -= 1 }
        var tail = 0
        while tail < min(new.length, shown.length) - head,
              new.character(at: new.length - 1 - tail) == shown.character(at: shown.length - 1 - tail) { tail += 1 }
        if tail > 0, UTF16.isTrailSurrogate(new.character(at: new.length - tail)) { tail -= 1 }
        let range = NSRange(location: head, length: shown.length - head - tail)
        let middle = new.substring(with: NSRange(location: head, length: new.length - head - tail))

        guard field.becomeFirstResponder(), let input = field as? any UITextInput,
              let start = input.position(from: input.beginningOfDocument, offset: range.location),
              let end = input.position(from: start, offset: range.length), let selected = input.textRange(from: start, to: end)
        else { return false }
        if let view = field as? UITextView, view.delegate?.textView?(view, shouldChangeTextIn: range, replacementText: middle) == false {
            return true
        }
        if let view = field as? UITextField,
           view.delegate?.textField?(view, shouldChangeCharactersIn: range, replacementString: middle) == false {
            return true
        }
        if range.length == 0, middle.isEmpty { return true }
        input.selectedTextRange = selected
        if middle.isEmpty { input.deleteBackward() } else { input.insertText(middle) }
        return true
    }

    /// 確定キー（キーボードの確定キーと同じ入り口）。複数行の欄は改行 1 文字で来る。
    private func submit(in bounds: CGRect, _ window: UIWindow) -> Bool {
        guard let field = self.field(in: bounds, window), Self.isUsable(field) else { return false }
        if let field = field as? UITextField {
            guard field.becomeFirstResponder() else { return false }
            _ = field.delegate?.textFieldShouldReturn?(field)
            return true
        }
        guard let view = field as? UITextView, view.becomeFirstResponder() else { return false }
        let end = NSRange(location: (view.text as NSString).length, length: 0)
        // 断られなければ改行が入る。断る手順（onSubmit の走らない欄）を比べるときに state を変えないよう、改行は入れない。
        _ = view.delegate?.textView?(view, shouldChangeTextIn: end, replacementText: "\n")
        return true
    }

    /// 指で選べる欄か。使えない欄（`bind` が読めないなど）も、コードからは入力を始められてしまう。
    private static func isUsable(_ field: UIView) -> Bool {
        guard field.isUserInteractionEnabled else { return false }
        return (field as? UITextField)?.isEnabled ?? (field as? UITextView)?.isEditable ?? false
    }

    private func field(in bounds: CGRect, _ window: UIWindow) -> UIView? {
        Self.views(in: window).first {
            ($0 is UITextField || $0 is UITextView) && bounds.insetBy(dx: -1, dy: -1).contains(Self.center($0))
        }
    }

    private func expect(_ played: Played, _ value: JsonValue, _ failed: [SduiScreenTestFailure], seen: Int) async -> [String] {
        let stage = played.stage
        var messages: [String] = []
        func failure(_ check: SduiScreenTestFailure.Check, _ target: String? = nil) -> SduiScreenTestFailure? {
            failed.first { $0.check == check && (target == nil || $0.target == target) }
        }
        for check in [SduiScreenTestFailure.Check.visible, .hidden] {
            for id in (value[check.rawValue]?.arrayValue ?? []).compactMap(\.stringValue) {
                let missed = failure(check, id)
                // 閉じた panel は大きさ 0 で、描画の記録に残らない（実行器は、ノードがあるので出ているとする）。中身は比べる。
                if stage.panels.contains(id), stage.find(id) == nil { continue }
                if let missed, !missed.message.hasSuffix("出ていない"), !missed.message.hasSuffix("出ている") { continue }
                compared += 1
                let shown = (check == .visible) == (missed == nil)
                if (stage.find(id) != nil) != shown { messages.append("\(id) は、実行器では出て\(shown ? "いる" : "いない")が、描画では違う") }
            }
        }
        for (id, want) in value["text"]?.objectValue ?? [:] {
            // 実行器は出ていないノードの文字も比べる（docs/spec/screen-tests.md の text）ので、描かれているものだけを見る。
            guard let text = want.stringValue, !text.isEmpty, let frame = stage.find(id), failure(.text, id) == nil else { continue }
            compared += 1
            if await waited({ self.isDrawn(text, in: frame.bounds, played.window) ? true : nil }) == nil {
                messages.append("\(id) の文字「\(text)」が描かれていない（\(frame.text ?? "")）")
            }
        }
        if let want = value["state"], failure(.state) == nil {
            compared += 1
            if !Self.contains(stage.state, want) {
                messages.append("state が違う: \(want.canonicalJSON) のはずが \(stage.state.canonicalJSON)")
            }
        }
        if let want = value["actions"]?.arrayValue, failure(.actions) == nil {
            compared += 1
            // ページ送りの続きも、取得としては読み直しと同じに見える。
            let types = want.map { ($0["type"]?.stringValue ?? "").replacingOccurrences(of: "loadMore", with: "reload") }
            let got = Array(stage.calls.dropFirst(seen))
            if got != types { messages.append("アクションが違う: \(types) のはずが \(got)") }
        }
        return messages
    }

    /// 枠の中の読み上げの要素か入力欄の文字が text と同じか。押せる枠の中の文字は 1 つの要素にまとまるので、区切ったどれかと同じならよい。
    private func isDrawn(_ text: String, in bounds: CGRect, _ window: UIWindow) -> Bool {
        if let field = self.field(in: bounds, window) {
            return ((field as? UITextField)?.text ?? (field as? UITextView)?.text) == text
        }
        return Self.elements(in: window).contains { element in
            guard Self.isInside(element, bounds) else { return false }
            return [element.accessibilityLabel, element.accessibilityValue].compactMap { $0 }.contains {
                $0 == text || $0.components(separatedBy: ", ").contains(text) || $0.components(separatedBy: "\n").contains(text)
            }
        }
    }

    /// 読み上げの木は遅れて揃うことがあるので、見つかるまで（3 秒まで）探し直す。
    private func waited<Found>(_ find: () -> Found?) async -> Found? {
        let deadline = Date().addingTimeInterval(3)
        while true {
            if let found = find() { return found }
            guard Date() < deadline else { return nil }
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
    }

    /// 要素の真ん中が枠の中にあるか。
    private static func isInside(_ element: NSObject, _ bounds: CGRect) -> Bool {
        let frame = element.accessibilityFrame
        return bounds.insetBy(dx: -1, dy: -1).contains(CGPoint(x: frame.midX, y: frame.midY))
    }

    /// `state`・渡ったアクション・出ているノードが動かなくなるまで（5 秒まで）待つ。
    private func settle(_ stage: ScreenTestStage, _ name: String, rounds: Int = ScreenTestRenderTests.quietRounds) async {
        func now() -> [String] {
            [stage.state.canonicalJSON, "\(stage.calls.count)"] + stage.recorder.frames.map { "\($0.location)\($0.itemKeys)\($0.bounds)" }
        }
        let deadline = Date().addingTimeInterval(5)
        var last = now()
        var quiet = 0
        while quiet < rounds, Date() < deadline {
            try? await Task.sleep(nanoseconds: 20_000_000)
            let next = now()
            quiet = next == last ? quiet + 1 : 0
            last = next
        }
        if quiet < rounds { print("warning: 5 秒たっても描画が落ち着かない: \(name)") }
    }

    /// 動かないまま過ごす回数（20 ms ずつ）。
    private static let quietRounds = 10

    /// 払った後に動かないまま過ごす回数。カードが飛ぶ時間（250 ms）より長くする。
    private static let swipeRounds = 25

    private static func contains(_ got: JsonValue?, _ want: JsonValue) -> Bool {
        guard case let .object(fields) = want else { return (got ?? .null) == want }
        return fields.allSatisfy { contains(got?[$0.key], $0.value) }
    }

    private static func center(_ view: UIView) -> CGPoint {
        let frame = view.convert(view.bounds, to: nil)
        return CGPoint(x: frame.midX, y: frame.midY)
    }

    private static func views(in root: UIView) -> [UIView] {
        [root] + root.subviews.flatMap { views(in: $0) }
    }

    /// 窓の中の読み上げの要素（たどり方は `AccessibilityFrameTests` と同じ）。
    private static func elements(in root: NSObject) -> [NSObject] {
        var found: [NSObject] = []
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        while let node = stack.popLast(), seen.count < 10_000 {
            guard seen.insert(ObjectIdentifier(node)).inserted else { continue }
            if node.isAccessibilityElement { found.append(node) }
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

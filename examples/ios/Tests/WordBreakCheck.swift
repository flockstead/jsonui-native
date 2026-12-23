import UIKit

/// 見本の画面で、英数字の語が行の途中で切れて折り返していないかを見る（「high」が「hig / h」になるなど。#751。
/// Android の `WordBreakCheck` と同じ考え）。
///
/// 幅が足りずに部品が潰れると、まず中の英数字の語が途中で切れる。スクショは撮った絵をそのまま期待画像にするので、
/// 潰れた絵でも撮り直せば緑になる。絵に頼らず、読み上げの木の文字の要素から崩れを見つける（読み上げの木を作らせるので、
/// 支援の機能を動いていることにしてから読む。``AccessibilitySwitch``）。
///
/// SwiftUI は文字の行の切れ目を外に出さないので、次の 2 通りで見る。
/// - 要素が行ごとの中身を返すとき（`UIAccessibilityReadingContent`）は、Android と同じく行の切れ目の両側が英数字かを見る。
/// - 返さないときは、空白を含まない英数字の文字（`bottomEnd`・`15%OFF`・`YKS-2412-0831` など、語の途中でしか折れない文字）だけを、
///   要素の大きさで見る。1 行と見なした字の大きさ（高さ ÷ 行の高さの比）で描いた幅が、要素の幅の 1.6 倍を超えたら、
///   2 行以上に折れている（1 行なら書体の違いがあっても 1.25 倍ほどに収まり、2 行なら 2 倍を超える）。
enum WordBreakCheck {
    /// [root] の下の文字の要素のうち、英数字の語の途中で折り返したもの（「語の前半 / 後半」か「文字（幅×高さ）」の形）。
    @MainActor
    static func brokenWords(in root: NSObject) -> [String] {
        elements(in: root).flatMap { element -> [String] in
            guard let label = element.accessibilityLabel, !label.isEmpty,
                  !element.accessibilityTraits.contains(.button) else { return [] }
            if let lines = lines(of: element), lines.count > 1 {
                return brokenWords(lines)
            }
            return isBroken(label: label, frame: element.accessibilityFrame) ? ["\(label)（\(Int(element.accessibilityFrame.width))×\(Int(element.accessibilityFrame.height))）"] : []
        }
    }

    /// 行ごとの中身（返さない要素は nil）。
    @MainActor
    private static func lines(of element: NSObject) -> [String]? {
        guard let reading = element as? UIAccessibilityReadingContent else { return nil }
        var lines: [String] = []
        for number in 0 ..< 200 {
            guard let line = reading.accessibilityContent(forLineNumber: number), !line.isEmpty else { break }
            lines.append(line)
        }
        return lines.isEmpty ? nil : lines
    }

    /// 行の並び [lines] の切れ目のうち、両側が英数字のもの。
    static func brokenWords(_ lines: [String]) -> [String] {
        zip(lines, lines.dropFirst()).compactMap { before, after in
            guard let last = before.last, let first = after.first, last.isAsciiWord, first.isAsciiWord else { return nil }
            let head = String(before.reversed().prefix { $0.isAsciiWord }.reversed())
            let tail = String(after.prefix { $0.isAsciiWord })
            return "\(head) / \(tail)（「\(lines.joined().prefix(40))」）"
        }
    }

    /// 空白を含まない英数字の文字 [label] が、要素の大きさ [frame] から見て 2 行以上に折れているか。
    static func isBroken(label: String, frame: CGRect) -> Bool {
        guard frame.width > 0, frame.height > 0, isUnbreakable(label) else { return false }
        let size: CGFloat = 100
        let font = UIFont.systemFont(ofSize: size)
        let width = (label as NSString).size(withAttributes: [.font: font]).width / size
        let lineHeight = font.lineHeight / size
        // 1 行と見なしたときの字の大きさと、その大きさで描いた幅。
        let assumed = frame.height / lineHeight
        return assumed * width > frame.width * 1.6
    }

    /// 語の途中でしか折れない文字（空白・日本語を含まず、2 文字以上の英数字の並びを含む）。
    static func isUnbreakable(_ label: String) -> Bool {
        guard label.count >= 2, label.allSatisfy({ ($0.isASCII && !$0.isWhitespace) || "¥€£".contains($0) }) else { return false }
        var run = 0
        for character in label {
            run = character.isAsciiWord ? run + 1 : 0
            if run >= 2 { return true }
        }
        return false
    }

    /// 読み上げの木の要素（AccessibilityFrameTests と同じたどり方）。
    @MainActor
    private static func elements(in root: NSObject) -> [NSObject] {
        var found: [NSObject] = []
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        // 木が循環していても止まるよう、一度見たものはたどらず、たどる数にも上限を置く。
        while let node = stack.popLast(), seen.count < 20_000 {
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

private extension Character {
    var isAsciiWord: Bool { isASCII && (isLetter || isNumber) }
}

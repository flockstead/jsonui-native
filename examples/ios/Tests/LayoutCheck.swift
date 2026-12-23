import CoreGraphics
import JsonUI

/// 見本の画面の配置の検査（#1075。Android の `LayoutCheck` と同じ規則）。スクショの絵に頼らず、描いた後のノードの枠
/// （``JsonUILayoutRecorder``）で崩れを見つける。
///
/// - 重なり：`text` どうしの枠が重なる（#763 の順位と NEW の札）。重ねて見せる部品（swipeCards・pager）の中どうし、
///   パネルの中と外、スクロールする中身とその上に重ねた固定の物（浮いたボタンなど）、list・grid の別の項目どうし、
///   scroll の別の子どうしは見ない。
/// - はみ出し：ノードの枠が親の枠の外へ出る（#714・#725 のジェスチャのバーの下、#488 の swipeCards の下の行）。
///   スクロールする部品（scroll・list・grid・pager・swipeCards・marquee）の中は、見えている所の外へ出るのがふつうなので見ない。
/// - 切れ：JSON に `maxLines` を書いていない文字が枠に収まらず切れた（カフェのホームの「設…」）。picker・datePicker が
///   中に描く文字（選んだ項目・日付）は、切れたらいつも崩れ（#714 の「クレジッ…」、カタログの日付の「12月10日(…」）。
///   SwiftUI は … で切れたかを外に出さないので、同じ文字を大きさを決めずに描いた大きさと比べた結果（``JsonUILayoutRecorder/Frame/truncated``）で見る。
/// - 割れ：`maxLines` を書いていない短い文字（札・ボタン。空白なしの 6 文字以下）が次の行へ折り返した（旅のホームの「受け取 / る」。
///   Compose は同じ崩れで … を付けて切るので Android は「切れ」で見つける。iOS の SwiftUI は文字を切らずに折り返して枠を高くする）。
///
/// 判定は ``check(_:)`` の純粋な関数（``LayoutCheckTests``）。
enum LayoutCheck {
    /// 1 つのノードの配置（``JsonUILayoutRecorder/Frame`` の判定に使う所だけ）。
    struct Box {
        var location: String
        var itemKeys: [String] = []
        var type: String
        var bounds: CGRect
        var maxLines: Int? = nil
        var text: String? = nil
        var truncated: Bool? = nil
        var wrapped: Bool? = nil
    }

    /// 枠の差・重なりを崩れとみなすいちばん小さい pt（文字の縁・丸めのゆらぎを外す。Android の 1.5px＝1dp と同じ）。
    private static let slack: CGFloat = 1

    /// 中身が見えている所の外へ出るのがふつうの部品（スクロール・めくる・流れる）。
    private static let scrolling: Set<String> = ["scroll", "list", "grid", "pager", "swipeCards", "marquee"]

    /// 中の物を重ねて見せる部品（中どうしの重なりを見ない）。
    private static let layered: Set<String> = ["pager", "swipeCards"]

    /// 項目を見える所に来てから置く並び（別の項目どうしの重なりを見ない）。
    private static let lazyStacks: Set<String> = ["list", "grid"]

    /// [a] と [b] が `scroll` の別の子の中のノードか（`scroll` のすぐ中の子の番号が違う）。iOS の縦の `scroll` は子を
    /// LazyVStack で描くので、list と同じく、見える所に来ていない子の古い枠が残る。
    private static func differentChildren(_ a: Box, _ b: Box, below scroll: Box) -> Bool {
        func child(_ box: Box) -> String? {
            let prefix = scroll.location + ".children."
            guard box.location.hasPrefix(prefix) else { return nil }
            return box.location.dropFirst(prefix.count).split(separator: ".").first.map(String.init)
        }
        guard let first = child(a), let second = child(b) else { return false }
        return first != second
    }

    /// [a] と [b] が並び [list] の別の項目の中のノードか（並びの次の段の項目のキーが違う）。
    private static func differentItems(_ a: Box, _ b: Box, below list: Box) -> Bool {
        let level = list.itemKeys.count
        return a.itemKeys.count > level && b.itemKeys.count > level && a.itemKeys[level] != b.itemKeys[level]
    }

    /// 中に文字を描く部品（選んだ項目・日付・升目の日と値段）。
    private static let innerText: Set<String> = ["picker", "datePicker", "calendar"]

    /// 画面の上に別の窓で重ねて出す部品（中と外の重なり・はみ出しを見ない）。
    private static let overlays: Set<String> = ["panel"]

    @MainActor
    static func boxes(_ recorder: JsonUILayoutRecorder) -> [Box] {
        recorder.frames.map {
            Box(location: $0.location, itemKeys: $0.itemKeys, type: $0.type, bounds: $0.bounds, maxLines: $0.maxLines, text: $0.text,
                truncated: $0.truncated, wrapped: $0.wrapped)
        }
    }

    /// [boxes] に規則を当てた結果（1 件 1 行）。[viewport] は窓の範囲（重なりは窓の中で見る。Lazy の並びが先に作った画面の外の項目は、
    /// 見える所へ来るまで置き直されず、onDisappear も呼ばれないまま古い枠が残るので）。
    static func check(_ boxes: [Box], viewport: CGRect = .infinite) -> [String] {
        var out: [String] = []
        let ancestors: [[Box]] = boxes.indices.map { index in
            boxes.indices.filter { $0 != index && boxes[$0].contains(boxes[index]) }.map { boxes[$0] }
                .sorted { $0.location.count < $1.location.count }
        }
        // 先祖のスクロールする部品の枠で切った、見えている所。
        let visible: [CGRect] = boxes.indices.map { index in
            ancestors[index].filter { scrolling.contains($0.type) }.reduce(boxes[index].bounds.intersection(viewport)) { $0.intersection($1.bounds) }
        }
        for (index, box) in boxes.enumerated() where !overlays.contains(box.type) {
            guard let parent = ancestors[index].last else { continue }
            // パネルの中身は別の窓に描く。
            if ancestors[index].contains(where: { scrolling.contains($0.type) }) || overlays.contains(parent.type) { continue }
            let beyond = [
                parent.bounds.minX - box.bounds.minX,
                parent.bounds.minY - box.bounds.minY,
                box.bounds.maxX - parent.bounds.maxX,
                box.bounds.maxY - parent.bounds.maxY,
            ].max() ?? 0
            if beyond > slack { out.append("はみ出し: \(box.describe) が親 \(parent.describe) の外へ \(Int(beyond))pt") }
        }
        let texts = boxes.indices.filter { boxes[$0].type == "text" }
        for (offset, i) in texts.enumerated() {
            for j in texts.dropFirst(offset + 1) {
                let a = boxes[i], b = boxes[j]
                if a.contains(b) || b.contains(a) { continue }
                if ancestors[i].contains(where: { layered.contains($0.type) && $0.contains(b) }) { continue }
                // Lazy の並び（list・grid）の別の項目どうしは見ない。並びは項目を順に置くので重ならず、まだ見える所に来ていない
                // 項目（先に作った右・下の項目）は置き直されないまま古い枠が残る（#1112。カタログの横の一覧で、4 つ目の項目の枠が
                // 3 つ目に重なって見えた。絵では重なっていない）。
                if ancestors[i].contains(where: { lazyStacks.contains($0.type) && $0.contains(b) && Self.differentItems(a, b, below: $0) }) { continue }
                // scroll の別の子どうしも同じ（並びは子を順に置くので重ならない。#1112。カタログの stickyInset で、まだ見える所に
                // 来ていない節の見出しの枠が前の節の位置に残り、前の節の最後の行に重なって見えた）。
                if ancestors[i].contains(where: { $0.type == "scroll" && $0.contains(b) && Self.differentChildren(a, b, below: $0) }) { continue }
                if ancestors[i].contains(where: { overlays.contains($0.type) }) != ancestors[j].contains(where: { overlays.contains($0.type) }) { continue }
                // スクロールする中身が、その上に重ねた固定の物（浮いたボタンなど）の下を通るのはふつう。
                if ancestors[i].contains(where: { scrolling.contains($0.type) }) != ancestors[j].contains(where: { scrolling.contains($0.type) }) { continue }
                let overlap = visible[i].intersection(visible[j])
                if !overlap.isNull, overlap.width > slack, overlap.height > slack { out.append("重なり: \(a.describe) と \(b.describe)") }
            }
        }
        for box in boxes where box.truncated == true {
            if box.type == "text", box.maxLines == nil {
                out.append("切れ(…): 「\(label(box.text))」（\(box.describe)、maxLines を書いていない）")
            } else if innerText.contains(box.type) {
                out.append("切れ(…): \(box.describe) の中の文字")
            }
        }
        for box in boxes where box.type == "text" && box.maxLines == nil && box.wrapped == true && box.truncated != true {
            guard let text = box.text, isShortLabel(text) else { continue }
            out.append("割れ: 「\(label(text))」（\(box.describe)、短い文字が幅を取られて次の行へ割れた）")
        }
        return out
    }

    /// 札・ボタンの文字とみなす短い文字（空白・改行を含まない、6 文字以下）。これが折り返すのは、横に並べた物に幅を取られた崩れ
    /// （旅のホームの「受け取 / る」）。長い文・空白のある文は、狭い所で折り返すのがふつう。
    static func isShortLabel(_ text: String) -> Bool {
        !text.isEmpty && text.count <= 6 && !text.contains(where: \.isWhitespace)
    }

    private static func label(_ text: String?) -> String {
        String((text ?? "").replacingOccurrences(of: "\n", with: " ").prefix(30))
    }
}

private extension LayoutCheck.Box {
    /// [other] がこのノードの中のノード（場所がこのノードの下で、項目のキーが同じ並びから始まる）。
    func contains(_ other: LayoutCheck.Box) -> Bool {
        other.location.hasPrefix(location + ".") && other.itemKeys.count >= itemKeys.count && Array(other.itemKeys.prefix(itemKeys.count)) == itemKeys
    }

    var describe: String { "\(type)(\(location)\(itemKeys.isEmpty ? "" : "\(itemKeys)"))" }
}

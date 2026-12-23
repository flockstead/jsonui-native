import CoreGraphics
import Foundation

/// 押せる部品が、状態バーの帯・ホームのバー（画面の下の家の印）の所に掛かっていないかの検査（#1252。テストの地図の穴 5「安全な所」）。
/// 期待画像と比べずに、描いた枠と窓の安全な所（`safeAreaInsets`）で見る。
///
/// - 見るのは押せるもの：画面の JSON で `onTap`・`onLongPress` を書いたノードと、押して使う部品（``inputs``）。
/// - 枠の上端が安全な所の上の縁より上（状態バーの帯。OS が上へ戻る操作に使う）、下端が下の縁より下（ホームのバー。OS の払う操作と
///   重なる）なら崩れ。`ignoresSafeArea` で中身ごと広げて、見出しのボタン・浮いたボタンが帯の裏へ出た形（#714・#725 のジェスチャの
///   バーの下は Android で起きた同じ崩れ）。
/// - スクロールする部品（``scrolling``）の中は見ない（動かせば安全な所に入る。払った後に帯の裏を通るのはふつう）。
/// - 窓の外の枠（描いたが見えていない）は見ない。
///
/// 見ないもの（呼ぶ側で外す）：OS のバー（ナビゲーションのバー）が上にある画面の上の縁、シート・パネルを開いた画面、部品の束の中の
/// ノード（画面の JSON から引けない）。Android は Robolectric の窓にバーの余白が無い（高さ 0）ので、iOS だけで見る
/// （Android の本物の余白は端末のテストの役目。``BandCheck`` と同じ）。
///
/// 判定は ``check(_:safe:viewport:)`` の純粋な関数（``SafeAreaCheckTests``）。
enum SafeAreaCheck {
    /// 1 つのノード（判定に使う所だけ）。
    struct Node {
        var location: String
        var type: String
        var id: String?
        var bounds: CGRect
        /// 押せるか（``tappable(_:)``）。
        var tappable: Bool
        /// スクロールする部品の中か。
        var scrolls: Bool
    }

    /// 枠の差を崩れとみなすいちばん小さい pt（丸めのゆらぎ。``LayoutCheck`` と同じ）。
    static let slack: CGFloat = 1

    /// 押して使う部品（`onTap` が無くても押せる）。
    static let inputs: Set<String> = ["button", "toggle", "textField", "picker", "datePicker", "slider", "calendar"]

    /// 中身が動いて安全な所に入る部品（``LayoutCheck`` の見えている所の外へ出るのがふつうの部品と同じ）。
    static let scrolling: Set<String> = ["scroll", "list", "grid", "pager", "swipeCards", "marquee"]

    /// 画面の JSON のノード [node] が押せるか。
    static func tappable(_ node: NSDictionary) -> Bool {
        if node["onTap"] != nil || node["onLongPress"] != nil { return true }
        return (node["type"] as? String).map { inputs.contains($0) } ?? false
    }

    /// [nodes] のうち、[safe]（窓の中の安全な所）の上下の外へ掛かる押せるもの（1 件 1 行）。[viewport]（窓）の外の枠は見ない。
    /// [checksTop] が false なら上の縁を見ない（OS のバーが上にある画面）。
    static func check(_ nodes: [Node], safe: CGRect, viewport: CGRect, checksTop: Bool = true) -> [String] {
        nodes.compactMap { node in
            guard node.tappable, !node.scrolls, node.bounds.width > 0, node.bounds.height > 0,
                  node.bounds.intersects(viewport) else { return nil }
            let name = "\(node.type)(\(node.id.map { "#\($0)" } ?? node.location))"
            let over = safe.minY - node.bounds.minY
            if checksTop, over > slack {
                return "安全な所の外: \(name) が状態バーの帯に \(Int(over.rounded()))pt 掛かる（帯は OS が上へ戻る操作に使い、押しにくい。ignoresSafeArea で中身ごと広げていないか）"
            }
            let under = node.bounds.maxY - safe.maxY
            if under > slack {
                return "安全な所の外: \(name) がホームのバーの所に \(Int(under.rounded()))pt 掛かる（OS の払う操作と重なり、押しにくい。ignoresSafeArea で中身ごと広げていないか）"
            }
            return nil
        }
    }

    /// 画面の JSON [screen] の、場所 [location]（`body.children.0` の形）のノード。引けなければ nil。
    static func node(at location: String, in screen: NSDictionary) -> NSDictionary? {
        var current: Any = screen
        for key in location.split(separator: ".") {
            if let index = Int(key), let array = current as? NSArray, array.count > index {
                current = array[index]
            } else if let dictionary = current as? NSDictionary, let next = dictionary[String(key)] {
                current = next
            } else {
                return nil
            }
        }
        return current as? NSDictionary
    }

    /// 場所 [location] の先祖（自分は含まない。`body.children.0.children.1` なら `body.children.0` と `body`）。
    static func ancestors(of location: String) -> [String] {
        let parts = location.split(separator: ".")
        return (1..<max(parts.count, 1)).map { parts.prefix($0).joined(separator: ".") }
    }
}

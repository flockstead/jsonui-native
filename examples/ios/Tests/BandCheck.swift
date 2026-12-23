import CoreGraphics
import Foundation

/// 状態バーの帯と、そのすぐ下の画面の上端の色に段差が無いかの検査（#1107。期待画像と比べずに、描いた絵の上で規則として見る）。
///
/// 見るのは、画面の上端（安全な所の上の縁）に接した横いっぱいのノードが、帯まで塗るつもりのとき（``reason(_:)``）だけ：
/// - すりガラス（`material`）を `backgroundIgnoresSafeArea` 無しで置いた（仕様 1.4 節で、すりガラスは帯を塗らない。#710：ひとことの
///   見出しで、帯の白と見出しの灰色がかった色の間に段差が出ていた）。
/// - `backgroundIgnoresSafeArea: top`（か `all`）を書いたのに、塗りが帯に届いていない。
/// 帯の下に別の色の見出し・帯を置いて帯を地の色のままにするのは、見た目の決めごととしてあり得るので見ない。
///
/// そのときに、すぐ下の数行と、状態バーの帯（窓の上端から安全な所の上の縁まで）のいちばん多い色を比べ、どれかの色の差が
/// ``maxStep`` を超えたら段差とする。段差は 10 前後と小さいので、文字の検査の物差し（見分けられるか）より細かく見る。
///
/// 見ないもの：OS のバー（ナビゲーションのバー）が上にある画面（ガラスのバーが帯ごと描き、上の端をぼかす）、帯の無い窓、
/// 部品の束の中のノード（画面の JSON から props を引けない）。
/// Android はテストの窓に状態バーの帯が無い（Robolectric で高さ 0）ので、iOS だけで見る。
///
/// 判定は ``check(_:bandHeight:)`` の純粋な関数（``BandCheckTests``）。
enum BandCheck {
    /// 同じ色とみなす、赤・緑・青のそれぞれの差のいちばん大きい値（0〜255。すりガラスの揺れより大きく、#710 の段差より小さい）。
    static let maxStep = 4

    /// 上端の下で見る行の数（縁のぼかしを外すため 1 行あけて数える）。
    static let rowsBelow = 3

    /// 画面の上端に接したノードの props [props] が、帯まで塗るつもりか。つもりなら、段差が出たときの理由。
    static func reason(_ props: [String: Any]) -> String? {
        if let edges = props["backgroundIgnoresSafeArea"] as? String, edges == "top" || edges == "all" {
            return "帯まで塗る backgroundIgnoresSafeArea が効いていない"
        }
        if props["material"] != nil { return "すりガラスは帯を塗らない。backgroundIgnoresSafeArea: top が要る" }
        return nil
    }

    /// 画面の JSON [screen] の、場所 [location]（`body.children.0` の形）のノードの props。引けなければ nil。
    static func props(at location: String, in screen: NSDictionary) -> [String: Any]? {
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
        return (current as? NSDictionary)?["props"] as? [String: Any]
    }

    /// 絵 [pixels] の上の [bandHeight] 画素の帯と、そのすぐ下の行の色を比べた結果（段差があれば 1 行）。
    static func check(_ pixels: ScreenshotFile.Pixels, bandHeight: Int) -> [String] {
        guard bandHeight > 0, bandHeight + 1 + rowsBelow <= pixels.height else { return [] }
        func mode(_ rows: Range<Int>) -> UInt32 {
            ContrastCheck.mode(rows.flatMap { y in (0..<pixels.width).map { x in pixels.rgb(x, y) } })
        }
        let band = mode(0..<bandHeight)
        let below = mode((bandHeight + 1)..<(bandHeight + 1 + rowsBelow))
        let step = [UInt32(16), 8, 0].map { abs(Int(band >> $0 & 0xFF) - Int(below >> $0 & 0xFF)) }.max() ?? 0
        guard step > maxStep else { return [] }
        return ["状態バーの帯の段差: 帯 \(ContrastCheck.hex(band))、すぐ下 \(ContrastCheck.hex(below))（差 \(step)）"]
    }
}

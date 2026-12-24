import Foundation

/// 無い id [target] に近い id を 3 つまで、辞書の順（UTF-16 の並び）に返す。近いのは、`/` の前の頭（部品を使う側の id）と
/// 同じもの、最後の区切りが同じもの、小文字にしてコードポイントで 2 つ以内の書き換えで同じになるもの。Kotlin・TS と同じ。
func screenTestNearIds(_ target: String, _ ids: [String]) -> [String] {
    let same = { (a: String, b: String) in a.unicodeScalars.elementsEqual(b.unicodeScalars) }
    let parts = target.components(separatedBy: "/")
    let head = parts.first ?? target
    let last = parts.last ?? target
    let lower = Array(target.lowercased().unicodeScalars)
    var seen = Set<[UInt16]>()
    let picked = ids.filter { id in
        guard seen.insert(Array(id.utf16)).inserted, !same(id, target) else { return false }
        return same(id, head) || same(id.components(separatedBy: "/").last ?? id, last)
            || screenTestEditDistance(Array(id.lowercased().unicodeScalars), lower) <= 2
    }
    return Array(picked.sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }.prefix(3))
}

/// コードポイントの並びの編集の距離（長さが 3 以上違えば 3）。
private func screenTestEditDistance(_ a: [Unicode.Scalar], _ b: [Unicode.Scalar]) -> Int {
    if abs(a.count - b.count) > 2 { return 3 }
    var row = Array(0...b.count)
    for i in stride(from: 1, through: a.count, by: 1) {
        var next = [i] + Array(repeating: 0, count: b.count)
        for j in stride(from: 1, through: b.count, by: 1) {
            next[j] = min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1))
        }
        row = next
    }
    return row[b.count]
}

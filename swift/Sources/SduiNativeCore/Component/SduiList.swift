import Foundation

/// `list` / `grid` の 1 項目。テンプレート（スロット `template`）を、ローカルの `item`・`index` で評価して描く。
///
/// 描画の ID には `id`（Unicode スカラーの並び）を使う。`key` の `String` の `==` は正規等価で比べるので、
/// NFC と NFD のキーが同じ ID になってしまう。
public struct SduiListEntry: Sendable, Hashable, Identifiable {
    /// `items` の中の添字（0 から）。ローカルの `index`。
    public var index: Int
    /// 項目の値。ローカルの `item`。
    public var item: JsonValue
    /// 項目を見分けるキー。`k:<値>`（`key` のパスで引いた値）か `i:<添字>`（引けない・重なったとき）。
    /// 項目が並び替わっても描画の状態を引き継ぐために使う。
    public var key: String
    /// 見出しで区切るときの、項目の区切りの値（`list` の `section` のパスで引いた文字列・数値の最短表現）。
    /// `section` を書いていない・引けないときは `nil`。続く項目どうしでこの値が同じ間を、1 つの区切りにする（``SduiListSection``）。
    public var section: String?

    /// 描画の ID。`key` を Unicode スカラーの並びで比べる（Kotlin の `String` と同じ比べ方）。
    public var id: [Unicode.Scalar] { Array(key.unicodeScalars) }

    /// テンプレートを評価するときのローカル（`item` と、数値の `index`）。
    public var locals: [String: JsonValue] { ["item": item, "index": .number(Double(index))] }

    public init(index: Int, item: JsonValue, key: String, section: String? = nil) {
        self.index = index
        self.item = item
        self.key = key
        self.section = section
    }
}

/// 縦の `list` の項目を、区切りの値（`section`。仕様 14.1 節）で区切ったひとかたまり。Kotlin の `SduiListSection` と同じ。
///
/// 見出し（スロット `sectionHeader`）は、次の区切りの見出しが来るまで、スクロールしても上端に残る（次の見出しに押し出される）。
/// レンダラはひとかたまりを、SwiftUI では `LazyVStack` の `Section`（`pinnedViews: .sectionHeaders`）、Compose では
/// `LazyColumn` の `stickyHeader` と `items` に写す（写し先は縦の `scroll` の `sticky` と同じ）。
///
/// ``SduiScrollSection`` と違い、見出しの項目も ``rows`` に入る（見出しは項目の値で描く別の行で、項目そのものではないため）。
public struct SduiListSection: Sendable, Hashable {
    /// 見出しを描く項目の番号（`entries` の添字。かたまりの先頭の項目）。区切りの値が無い（`nil`）かたまりでは `nil`（見出しを描かない）。
    public internal(set) var header: Int?
    /// かたまりの項目の番号（`entries` の添字。並びどおり。先頭の項目も入る）。空にはならない。
    public internal(set) var rows: [Int]

    init(header: Int?, rows: [Int]) {
        self.header = header
        self.rows = rows
    }

    /// `entries` を区切りの値（``SduiListEntry/section``）で区切る。続く項目どうしで値が同じ（コードポイントの並びで比べる。
    /// `nil` どうしも同じ）間を 1 つのかたまりにする。離れた所に同じ値があっても、まとめずに別のかたまりにする（並びは変えない）。
    /// 項目が無ければ空。
    public static func sections(of entries: [SduiListEntry]) -> [SduiListSection] {
        var result: [SduiListSection] = []
        var previous: String?
        for (index, entry) in entries.enumerated() {
            if !result.isEmpty, Self.same(previous, entry.section) {
                result[result.count - 1].rows.append(index)
            } else {
                result.append(SduiListSection(header: entry.section == nil ? nil : index, rows: [index]))
            }
            previous = entry.section
        }
        return result
    }

    /// 区切りの値が同じか。コードポイントの並びで比べる（正規等価の `==` は使わない）。配列を作らずに比べる（描き直しのたびに走るため）。
    private static func same(_ a: String?, _ b: String?) -> Bool {
        switch (a, b) {
        case (nil, nil): return true
        case let (a?, b?): return a.unicodeScalars.elementsEqual(b.unicodeScalars)
        default: return false
        }
    }
}

extension SduiComponent {
    /// 項目を縦（横）に並べる。見えている項目だけを描く（遅延描画）。項目が無いときはスロット `empty` を描く。
    public struct List: Sendable, Hashable {
        /// 描く項目。
        public var entries: [SduiListEntry]
        /// 並べる向き。
        public var axis: SduiAxis
        /// 項目と項目の間隔（pt / dp）。
        public var spacing: Double
        /// 見出しで区切ったかたまり（`section` を書いた縦の `list` だけ。仕様 14.1 節）。空なら区切らずに並べる。
        public var sections: [SduiListSection]
        /// スクロールの様子を書く先（仕様 13 節）。`nil` なら書かない。縦の `list` だけが書く。
        public var scrollState: SduiScrollStateBinding?
        /// 並べ始める端（仕様 14.1 節）。`bottom` は縦の `list` だけ（横では `top`）。
        public var anchor: SduiListAnchor = .top
        /// 行を指で並べ替える（仕様 14.1 節）。`nil` なら並べ替えられない。見出しで区切らない縦の `list` だけ。
        public var reorder: SduiListReorder?

        public init(entries: [SduiListEntry] = [], axis: SduiAxis = .vertical, spacing: Double = 0, sections: [SduiListSection] = []) {
            self.entries = entries
            self.axis = axis
            self.spacing = spacing
            self.sections = sections
        }

        /// 項目の数の上限。超えた分は描かずに報告する。
        static let maxItems = 10_000
    }

    /// 項目を格子に並べる（縦にスクロール）。見えている項目だけを描く。
    public struct Grid: Sendable, Hashable {
        /// 描く項目。
        public var entries: [SduiListEntry]
        /// 列の数（1〜12）。`minColumnWidth` があれば、幅が決まらない所だけで使う。
        public var columns: Int
        /// 1 列の最小の幅（pt / dp。1 以上）。あれば、列の数を幅から決める（``SduiFlowLayout/columns(width:spacing:minColumnWidth:limit:)``）。
        public var minColumnWidth: Double?
        /// 項目と項目の間隔（縦横とも。pt / dp）。
        public var spacing: Double
        /// スクロールの様子を書く先（仕様 13 節）。`nil` なら書かない。
        public var scrollState: SduiScrollStateBinding?

        public init(entries: [SduiListEntry] = [], columns: Int = 2, spacing: Double = 0) {
            self.entries = entries
            self.columns = columns
            self.spacing = spacing
        }

        static let maxColumns = 12
    }
}

extension PropReader {
    /// `items` と `key` から項目を作る。項目の数に比例する手間がかかるので、`entrySlot` があれば、
    /// `items`・`key` の値が前と同じ間は前の結果を使い回す（報告は前と同じものを流し直す）。
    /// [readsSection] が真（`list`）なら `section` も読む。`grid`・`pager` は読まない（スキーマにも無いキー）。
    func entries(readsSection: Bool, limit: Int = SduiComponent.List.maxItems) -> [SduiListEntry] {
        guard let slot = entrySlot else { return buildEntries(readsSection: readsSection, limit: limit) }
        return slot.cache.entries(
            slot: slot.name, items: props.exactValue(forKey: "items"), key: props.exactValue(forKey: "key"),
            section: readsSection ? props.exactValue(forKey: "section") : nil, location: location, report: report
        ) { recorder in
            var reader = self
            reader.report = recorder
            return reader.buildEntries(readsSection: readsSection, limit: limit)
        }
    }

    /// `row`・`column` が繰り返す項目（仕様 13 節「並びの繰り返し」）。`items` を書いていなければ、`key` も見ずに空。
    func repeatedEntries() -> [SduiListEntry] {
        guard props.exactValue(forKey: "items") != nil else { return [] }
        return entries(readsSection: false, limit: SduiComponent.Row.maxItems)
    }

    private func buildEntries(readsSection: Bool, limit: Int) -> [SduiListEntry] {
        var items = read("items", "an array") { $0.arrayValue } ?? []
        if items.count > limit {
            report?(SduiIssue(.invalidProp, at: "\(location).items", "only the first \(limit) items are shown"))
            items = Array(items.prefix(limit))
        }
        let keyPath = read("key", "a dot-separated path such as \"id\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
        let sectionPath = readsSection
            ? read("section", "a dot-separated path such as \"date\"") { $0.stringValue.flatMap { JsonPath(parsing: $0) } }
            : nil
        var seen: Set<[Unicode.Scalar]> = []
        var missing = false, duplicated = false
        var entries: [SduiListEntry] = []
        entries.reserveCapacity(items.count)
        for (index, item) in items.enumerated() {
            var key = "i:\(index)"
            if let keyPath {
                var found: String?
                switch item.value(at: keyPath) {
                case let .string(s)?: found = s
                case let .number(n)?: found = JsonNumberFormat.canonical(n)
                default: missing = true
                }
                // キーは正規化せずに比べる（NFC と NFD は別のキー）。接頭辞の付いた文字列で判定しない
                // （Swift の文字単位の比較では、先頭が結合文字のキーで `k:` と一致しない）。
                if let found {
                    let candidate = "k:" + found
                    if seen.insert(Array(candidate.unicodeScalars)).inserted {
                        key = candidate
                    } else {
                        duplicated = true
                    }
                }
            }
            // 区切りの値は文字列か数値（最短表現）だけ。ほかの値・引けないときは nil（見出しの無いかたまりになる。報告しない）
            var section: String?
            if let sectionPath {
                switch item.value(at: sectionPath) {
                case let .string(s)?: section = s
                case let .number(n)?: section = JsonNumberFormat.canonical(n)
                default: break
                }
            }
            entries.append(SduiListEntry(index: index, item: item, key: key, section: section))
        }
        if missing {
            report?(SduiIssue(.invalidProp, at: "\(location).key", "some items have no string or number at the key path"))
        }
        if duplicated {
            report?(SduiIssue(.invalidProp, at: "\(location).key", "some items have the same key"))
        }
        return entries
    }
}

/// `list`・`grid`・`pager` の項目を、`items`・`key` の値が変わらない間使い回す表（仕様 14.1 節）。
///
/// 項目を作る手間は項目の数に比例し（最大 10000）、描き直しは画面単位なので、どこか 1 か所が変わるたびに作り直すと重い。
/// 画面ごとに 1 つ持ち、ノードの場所（と `list` の中なら項目のキー）ごとの `Slot` を `SduiComponent.resolve` に渡す。
/// 場所ごとに前の 1 つだけを覚え、`items`・`key`・報告の場所が前と同じ（数値はビットの並び、文字列はコードポイントの並びで
/// 比べる）なら前の項目を返して、前と同じ報告を流し直す。場所が `maxSlots` を超えたら、覚えたものをすべて捨てる。
public final class SduiListEntryCache: @unchecked Sendable {
    /// 使い回す場所。
    public struct Slot: Sendable {
        let cache: SduiListEntryCache
        let name: String
    }

    private struct Saved {
        var items: JsonValue?
        var key: JsonValue?
        var section: JsonValue?
        var location: String
        var entries: [SduiListEntry]
        var issues: [SduiIssue]
    }

    /// 覚える場所の数の上限（入れ子の `list` の項目ごとに場所ができるので、際限なく増やさない）。
    static let maxSlots = 1_000
    /// 覚える項目の合計の上限（`list` 10 個ぶんの最大の項目数。サーバの JSON 次第でメモリが膨らまないように）。
    static let maxEntries = SduiComponent.List.maxItems * 10

    // 不変条件: `saved` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var saved: [String: Saved] = [:]
    private var entryCount = 0

    public init() {}

    /// 場所 `name`（ノードの場所と、`list` の中なら項目のキーを含めた、描画の中で一意な文字列）。
    public func slot(_ name: String) -> Slot {
        Slot(cache: self, name: name)
    }

    /// `type` のノードの場所。項目を持つ `list`・`grid`・`pager`・`swipeCards` だけに作り、ほかは `nil`（名前を組み立てる手間を省く）。
    /// `location` はノードの場所、`itemKeys` は囲む `list` の項目のキー（外側から順）。
    public func slot(type: String, location: String, itemKeys: [String]) -> Slot? {
        guard Self.listTypes.contains(where: { $0.unicodeScalars.elementsEqual(type.unicodeScalars) }) else { return nil }
        return slot(Self.slotName(location: location, itemKeys: itemKeys))
    }

    /// `node` の場所。``slot(type:location:itemKeys:)`` の種類に加えて、`template` を書いた `row`・`column`（項目の数だけ繰り返す並び）にも作る。
    public func slot(node: SduiNode, location: String, itemKeys: [String]) -> Slot? {
        guard node.repeatsTemplate else { return slot(type: node.type, location: location, itemKeys: itemKeys) }
        return slot(Self.slotName(location: location, itemKeys: itemKeys))
    }

    private static let listTypes = ["list", "grid", "pager", "swipeCards"]

    /// ノードの場所と、囲む `list` の項目のキー（外側から順）からの場所の名前。区切りに U+001F を使う（キーに入りうる文字と
    /// 重なっても、結果は `items`・`key`・場所で比べるので、使い回しが外れるだけで誤らない）。
    public static func slotName(location: String, itemKeys: [String]) -> String {
        ([location] + itemKeys).joined(separator: "\u{1F}")
    }

    /// 覚えている場所の数（テスト用）。
    var count: Int { lock.withLock { saved.count } }

    /// 覚えている項目の合計（テスト用）。
    var totalEntries: Int { lock.withLock { entryCount } }

    func entries(
        slot: String, items: JsonValue?, key: JsonValue?, section: JsonValue?, location: String, report: SduiIssueReporter?,
        build: (_ recorder: @escaping SduiIssueReporter) -> [SduiListEntry]
    ) -> [SduiListEntry] {
        let hit: Saved? = lock.withLock {
            guard let old = saved[slot], old.location.unicodeScalars.elementsEqual(location.unicodeScalars),
                  Self.same(old.items, items), Self.same(old.key, key), Self.same(old.section, section) else { return nil }
            return old
        }
        if let hit {
            hit.issues.forEach { report?($0) }
            return hit.entries
        }
        let recorder = IssueRecorder()
        let entries = build(recorder.record)
        let issues = recorder.issues
        issues.forEach { report?($0) }
        lock.withLock {
            let old = saved[slot]
            let rest = entryCount - (old?.entries.count ?? 0)
            if (old == nil && saved.count >= Self.maxSlots) || rest + entries.count > Self.maxEntries {
                saved.removeAll()
                entryCount = 0
            } else {
                entryCount = rest
            }
            saved[slot] = Saved(items: items, key: key, section: section, location: location, entries: entries, issues: issues)
            entryCount += entries.count
        }
        return entries
    }

    private static func same(_ a: JsonValue?, _ b: JsonValue?) -> Bool {
        switch (a, b) {
        case (nil, nil): true
        case let (a?, b?): a.isIdentical(to: b)
        default: false
        }
    }
}

/// 作るときの報告を集める。
private final class IssueRecorder: @unchecked Sendable {
    // 不変条件: `collected` は `lock` を持っている間だけ読み書きする。
    private let lock = NSLock()
    private var collected: [SduiIssue] = []
    var issues: [SduiIssue] { lock.withLock { collected } }
    var record: SduiIssueReporter { { [self] issue in lock.withLock { collected.append(issue) } } }
}

extension JsonValue {
    /// 同じ値か。数値はビットの並び（`-0` と `0` は別）、文字列とキーはコードポイントの並びで比べる。
    /// 配列が同じ記憶域を指していれば中を見ない（Store から読んだ値が変わっていない間は、ここで終わる）。
    func isIdentical(to other: JsonValue) -> Bool {
        switch (self, other) {
        case (.null, .null): true
        case let (.bool(a), .bool(b)): a == b
        case let (.number(a), .number(b)): a.bitPattern == b.bitPattern
        case let (.string(a), .string(b)): a.unicodeScalars.elementsEqual(b.unicodeScalars)
        case let (.array(a), .array(b)):
            a.count == b.count && (Self.sameStorage(a, b) || zip(a, b).allSatisfy { $0.isIdentical(to: $1) })
        case let (.object(a), .object(b)):
            a.count == b.count && a.allSatisfy { key, value in
                b.exactValue(forKey: key).map { value.isIdentical(to: $0) } ?? false
            }
        default: false
        }
    }

    private static func sameStorage(_ a: [JsonValue], _ b: [JsonValue]) -> Bool {
        a.withUnsafeBufferPointer { pa in b.withUnsafeBufferPointer { pb in pa.baseAddress == pb.baseAddress } }
    }
}

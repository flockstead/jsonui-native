import Foundation

/// 状態をたどる検査（`JsonUIScreenExplorer`）の、`paging` のあるデータソースの応答の候補（仕様 `docs/spec/screen-explore.md`、#1502）。
/// `data.<名前>` に出す `loadingMore`・`hasMore`・`moreError` を、ライブラリの決まり（仕様 11.2 節）どおりに作る。Kotlin の `ExplorePaging` と同じ。
enum ExplorePaging {
    /// 1 ページ目が届いた値：`status`・`value`・`error` を替え、続きは読んでいない（`loadingMore` 偽・`moreError` は null）。
    static func firstPage(_ base: [String: JsonValue], _ value: JsonValue, _ paging: JsonUIDataSource.Paging) -> JsonValue {
        page(base, value, hasMore: hasMore(paging, value, lastPageEmpty: pageItems(paging, value)?.isEmpty ?? true))
    }

    /// 1 ページ目が届いている（`status` が `success`・`value` があり、続きを読んでいない）ときの続きの手：続きの読み込み中、続きの失敗、
    /// 1 ページ目のままなら成功の見本を続きのページとして足した値（向きは `direction`。項目が配列でない見本・空の見本は足さない）。
    /// 足すのは 1 回だけ（足した値からは足さない。たどる状態が増え続けないように）。
    static func more(_ current: JsonValue, _ successes: [JsonValue], _ paging: JsonUIDataSource.Paging, failure: JsonValue) -> [JsonValue] {
        guard case let .object(base) = current else { return [] }
        let value = base.exactValue(forKey: "value") ?? .null
        guard base.exactValue(forKey: "status")?.stringValue == "success", value != .null,
              base.exactValue(forKey: "loadingMore") != .bool(true)
        else { return [] }
        var loading = base
        loading["loadingMore"] = .bool(true)
        loading["moreError"] = .null
        var failed = base
        failed["loadingMore"] = .bool(false)
        failed["moreError"] = failure
        var out: [JsonValue] = [.object(loading), .object(failed)]
        guard successes.contains(where: { $0.strictlyEquals(value) }), let now = pageItems(paging, value) else { return out }
        for sample in successes {
            guard let added = pageItems(paging, sample), !added.isEmpty else { continue }
            let joined = paging.direction == .prepend ? added + now : now + added
            guard let next = replaced(sample, paging.items.segments[...], with: .array(joined)) else { continue }
            out.append(page(base, next, hasMore: hasMore(paging, next, lastPageEmpty: false)))
        }
        return out
    }

    private static func page(_ base: [String: JsonValue], _ value: JsonValue, hasMore: Bool) -> JsonValue {
        var out = base
        out["status"] = .string("success")
        out["value"] = value
        out["error"] = .null
        out["loadingMore"] = .bool(false)
        out["hasMore"] = .bool(hasMore)
        out["moreError"] = .null
        return .object(out)
    }

    private static func pageItems(_ paging: JsonUIDataSource.Paging, _ value: JsonValue) -> [JsonValue]? {
        if case let .array(items)? = value.value(at: paging.items) { return items }
        return nil
    }

    /// `JsonUIDataSourceState.hasMore` と同じ決まり。
    private static func hasMore(_ paging: JsonUIDataSource.Paging, _ value: JsonValue, lastPageEmpty: Bool) -> Bool {
        guard let items = pageItems(paging, value), items.count < JsonUIDataSourceState.maxPagedItems else { return false }
        if let path = paging.hasMore { return value.value(at: path) == .bool(true) }
        return !lastPageEmpty
    }

    /// `value` の `segments` の所を `new` にした値。途中がオブジェクトでない・キーが無ければ `nil`。
    private static func replaced(_ value: JsonValue, _ segments: ArraySlice<String>, with new: JsonValue) -> JsonValue? {
        guard let key = segments.first else { return new }
        guard case var .object(fields) = value, let child = fields.exactValue(forKey: key),
              let inner = replaced(child, segments.dropFirst(), with: new)
        else { return nil }
        fields[key] = inner
        return .object(fields)
    }
}

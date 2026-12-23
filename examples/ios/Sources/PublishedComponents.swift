import Foundation
import SduiNative

/// 見本のアプリが使う部品の束（仕様 1.6 節、#757）。配信の manifest の `components` に載った束をみな取り、1 つの束にまとめる
/// （どの画面がどの束を使うかは見本では決めず、まとめて引く。Android のサンプルの `PublishedComponents` と同じ）。
///
/// 読むのはアプリを開いて最初に画面を読むときの 1 回だけ。保存した版（manifest と、それに載った束のすべて）があれば、それを
/// すぐ使い、裏で配信から取り直して保存する（中身が変わっていれば、それ以後にパースする画面から新しい束を使う。もう描いた画面は
/// 開き直すまで古い束のまま）。保存した版が揃っていなければ配信から取り、取れなければ保存した版、
/// それも無ければ空の束。
actor PublishedComponents {
    static let shared = PublishedComponents()

    private var loading: Task<SduiComponentLibrary, Never>?

    /// まとめた束（初めて呼んだときに読む）。
    func library() async -> SduiComponentLibrary {
        if let loading { return await loading.value }
        let task = Task { await Self.load() }
        loading = task
        return await task.value
    }

    private func replace(_ library: SduiComponentLibrary) {
        loading = Task { library }
    }

    private static func sameLibraries(_ a: [(name: String, json: JsonValue)], _ b: [(name: String, json: JsonValue)]) -> Bool {
        a.count == b.count && zip(a, b).allSatisfy { $0.name == $1.name && $0.json == $1.json }
    }

    private static func load() async -> SduiComponentLibrary {
        if let saved = await savedLibraries() {
            // 保存した版で先に出し、裏で取り直す。中身が変わっていたら、それ以後に読む画面（裏で取り直した画面を含む）は
            // 新しい束でパースする（新しい画面を古い束で読んで、足された部品が出ないことを避ける）。
            Task.detached(priority: .utility) {
                let fresh = await fetchLibraries()
                guard !fresh.isEmpty, !sameLibraries(fresh, saved) else { return }
                let merged = await merge(fresh)
                await shared.replace(merged)
            }
            return await merge(saved)
        }
        return await merge(fetchLibraries())
    }

    /// 保存した manifest に載った束が、みな保存してあればそれを返す（1 つでも欠ければ `nil`）。
    private static func savedLibraries() async -> [(name: String, json: JsonValue)]? {
        guard let data = await PublishedCache.cached("manifest") else { return nil }
        guard let manifest = try? JsonValue.parse(data) else {
            print("SduiNative: saved manifest is unreadable")
            return nil
        }
        var libraries: [(name: String, json: JsonValue)] = []
        for name in libraryNames(manifest) {
            guard let data = await PublishedCache.cached("components/\(name)") else { return nil }
            guard let json = try? JsonValue.parse(data) else {
                print("SduiNative: saved component library \(name) is unreadable")
                return nil
            }
            libraries.append((name, json))
        }
        return libraries
    }

    /// 配信から manifest と束を取り直して保存する。取れなかった束は保存した版で補う。
    private static func fetchLibraries() async -> [(name: String, json: JsonValue)] {
        var names: [String] = []
        if let data = try? await PublishedCache.fetch("manifest"), let manifest = try? JsonValue.parse(data) {
            names = libraryNames(manifest)
        }
        var libraries: [(name: String, json: JsonValue)] = []
        for name in names {
            let path = "components/\(name)"
            let fetched = try? await PublishedCache.fetch(path)
            let cached = fetched == nil ? await PublishedCache.cached(path) : nil
            guard let data = fetched ?? cached, let json = try? JsonValue.parse(data) else {
                print("SduiNative: component library \(name) is unavailable")
                continue
            }
            libraries.append((name, json))
        }
        return libraries
    }

    private static func libraryNames(_ manifest: JsonValue) -> [String] {
        (manifest["components"]?.objectValue?.keys).map { $0.filter(isPublishedScreenName).sorted() } ?? []
    }

    private static func merge(_ libraries: [(name: String, json: JsonValue)]) async -> SduiComponentLibrary {
        await Task.detached(priority: .userInitiated) { mergedComponentLibrary(libraries) }.value
    }
}

/// いくつかの部品の束を 1 つにまとめて読む。束は名前の順に見て、同じ部品の名前は先の束のものを使う（`tools/editor` の `mergeLibraries` と同じ）。
/// 束の問題はログに出す。
func mergedComponentLibrary(_ libraries: [(name: String, json: JsonValue)]) -> SduiComponentLibrary {
    var components: [String: JsonValue] = [:]
    for library in libraries.sorted(by: { $0.name < $1.name }) {
        for (name, definition) in library.json["components"]?.objectValue ?? [:] where components[name] == nil {
            components[name] = definition
        }
    }
    if components.isEmpty { return .empty }
    do {
        let parsed = try SduiComponentLibrary.parse(JsonValue.object(["version": 1, "components": .object(components)]))
        parsed.issues.forEach { print("SduiNative: component library:", $0) }
        return parsed
    } catch {
        print("SduiNative: component library is unreadable:", error)
        return .empty
    }
}

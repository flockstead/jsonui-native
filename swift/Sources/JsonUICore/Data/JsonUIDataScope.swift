/// ノードに書いた `data` の見える範囲（`docs/spec/schema-v1.md` の 11.1 節）。
///
/// ノードの `data` は、そのノードの子孫からだけ見えます。名前が重なったら内側が優先です。
/// レンダラは、`data` を持つノードに入るたびに `entering(owner:names:)` で 1 段足し、子孫の式は
/// `JsonUIStore.scope(functions:data:)` で評価します。値は Store の `nodeData.<owner>.<名前>` に置かれます
/// （そのノードの `JsonUIDataSources` を `owner` 付きで作る）。
public struct JsonUIDataScope: Sendable, Equatable {
    /// 1 つのノードの `data`。
    public struct Layer: Sendable, Equatable {
        /// ノードを区別する文字列。`JsonUIDataScope.owner(location:itemKeys:)` で作る。
        public let owner: String
        /// 宣言した名前。
        public let names: [String]

        public init(owner: String, names: [String]) {
            self.owner = owner
            self.names = names
        }
    }

    /// 名前が指すデータソース。
    public enum Target: Sendable, Equatable {
        /// 画面の `data`。
        case screen(name: String)
        /// ノード `owner` の `data`。
        case node(owner: String, name: String)

        /// 値が置かれる Store のパス。
        public var path: JsonPath {
            switch self {
            case let .screen(name): JsonPath([JsonUIStore.dataScope, name])
            case let .node(owner, name): JsonPath([JsonUIStore.nodeDataScope, owner, name])
            }
        }

        /// 持ち主のノード。画面の `data` なら `nil`。
        public var owner: String? {
            switch self {
            case .screen: nil
            case let .node(owner, _): owner
            }
        }
    }

    /// 外側から順の段。
    public private(set) var layers: [Layer] = []

    /// 画面の `data` だけが見える範囲。
    public init() {}

    /// `owner` のノードの `data`（名前 `names`）に入った範囲を返します。名前が無ければ何も足しません。
    public func entering(owner: String, names: some Sequence<String>) -> JsonUIDataScope {
        let list = Array(names)
        guard !list.isEmpty else { return self }
        var copy = self
        copy.layers.append(Layer(owner: owner, names: list))
        return copy
    }

    /// `name` のデータソース（内側から探す）。名前は完全一致（コードポイントの並び）で引きます。
    /// 内側に正規等価で綴りの違う名前が宣言されていたら、外側の `name` は隠されていて見えないので `nil`。
    /// どの段にも無ければ画面の `data`。
    public func target(of name: String) -> Target? {
        for layer in layers.reversed() {
            if layer.names.contains(where: { $0.unicodeScalars.elementsEqual(name.unicodeScalars) }) {
                return .node(owner: layer.owner, name: name)
            }
            // Swift の String の == は正規等価で比べる。
            if layer.names.contains(where: { $0 == name }) { return nil }
        }
        return .screen(name: name)
    }

    /// ノードを区別する `owner` を作ります。`location` はノードの場所（`root.children.0` など）、`itemKeys` は
    /// そのノードを囲む `list` / `grid` の項目のキー（外側から順。`JsonUIListEntry.key`）。
    ///
    /// キーはコードポイントを 16 進で並べるので、正規等価で綴りの違うキー（NFC と NFD）も別の `owner` になります。
    public static func owner(location: String, itemKeys: [String]) -> String {
        var result = location
        for key in itemKeys {
            result += "/" + key.unicodeScalars.map { String($0.value, radix: 16) }.joined(separator: "-")
        }
        return result
    }

    /// 式から見える `data`。画面の `data` に、外側から順に各段の名前の値を重ねる（無ければ `null`）。
    @MainActor
    func overlay(_ screen: JsonValue, in store: JsonUIStore) -> JsonValue {
        guard !layers.isEmpty else { return screen }
        var fields = screen.objectValue ?? [:]
        for layer in layers {
            for name in layer.names {
                // 正規等価な外側のキーを外してから入れる（綴りは内側のものにする）。
                fields.removeValue(forKey: name)
                fields[name] = store.value(at: JsonPath([JsonUIStore.nodeDataScope, layer.owner, name]))
            }
        }
        return .object(fields)
    }
}

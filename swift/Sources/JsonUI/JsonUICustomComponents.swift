#if canImport(SwiftUI)
import SwiftUI

/// アプリが登録したコンポーネント（仕様 13.3 節）を描くビューを作る関数。共通のスタイル（`padding`・`background`・
/// `width` など）・`onAppear`・`visible` はライブラリが受け持つので、ここでは中身だけを作る。
public typealias JsonUIComponentBuilder = @MainActor (_ node: JsonUICustomNode) -> AnyView

/// 組み込みでない `type` → 描くビューの表（Kotlin の `JsonUIComponents` と同じ）。
///
/// ```swift
/// var components = JsonUIComponents()
/// components.register("rating") { node in
///     AnyView(StarRating(value: node.props.integer("value", in: 0...5) ?? 0))
/// }
/// JsonUIView(document: document).jsonUIComponents(components)
/// ```
///
/// `type` は正規化せず、コードポイントの並びで比べる。組み込みの `type`（`text` など）は登録しても使わない（組み込みが優先する）。
public struct JsonUIComponents: Sendable {
    /// キーはコードポイントの並び（`String` の `==` は正規等価で比べるため、そのままでは使わない）。
    private var builders: [[Unicode.Scalar]: JsonUIComponentBuilder] = [:]

    /// 空の表。
    public init() {}

    /// `type` と描くビューの組から作る（`["rating": { … }]` と書ける）。同じ `type` は後のものが優先する。
    /// 辞書ではなく組の並びで受ける（`Dictionary` は正規等価な名前を同じキーとみなすため）。
    public init(_ builders: KeyValuePairs<String, JsonUIComponentBuilder>) {
        for (type, builder) in builders { register(type, builder) }
    }

    /// `type` を描くビューを登録する。同じ `type` を登録し直すと、後のものに替わる。
    public mutating func register(_ type: String, _ builder: @escaping JsonUIComponentBuilder) {
        builders[Array(type.unicodeScalars)] = builder
    }

    /// `type` に登録したもの。無ければ `nil`。
    public func builder(for type: String) -> JsonUIComponentBuilder? {
        builders[Array(type.unicodeScalars)]
    }

    /// `inner` の登録を足したもの（同じ `type` は `inner` が優先する）。
    public func merging(_ inner: JsonUIComponents) -> JsonUIComponents {
        var merged = self
        merged.builders.merge(inner.builders) { _, new in new }
        return merged
    }
}

/// アプリが登録したコンポーネントに渡す、描くノード（Kotlin の `JsonUICustomNode` と同じ）。
///
/// `props` は評価済みで、`JsonUIProps` の読み方で読む（読めない値は報告に流れ、画面ごとに同じ報告は 1 回）。
/// 子・スロットはライブラリが描いたビューとして受け取り、イベントは `fire` で実行する。
///
/// - `fire` はイベントのコールバック（ボタンの action など）からだけ呼ぶ（描画の中で呼ぶと、描き直しのたびに実行される）。
/// - `child` / `slot` は、同じ番号・名前で 1 回だけ使う（2 回使うと同じノードが 2 つになり、`onAppear` も 2 回実行される）。
/// - 子・スロットは `stack` の中と同じ扱いで描く（`spacer` は `minLength` の大きさだけを取る）。
@MainActor
public struct JsonUICustomNode {
    /// ノードの `type`。
    public let type: String
    /// ノードの `id`。
    public let id: String?
    /// 評価済みの `props`（名前付きのスタイル（仕様 15.1 節）を重ねた後のもの。スタイルのキーも含む）。
    public let props: JsonUIProps
    let node: JsonUINode
    let location: String
    let locals: [String: JsonValue]
    let itemKeys: [String]
    let context: JsonUIRenderContext
    let fireEvent: @MainActor (String) -> Void

    /// `children` の数。
    public var childCount: Int { node.children.count }

    /// `index` 番目の子を描くビュー。範囲の外なら何も描かない。
    public func child(_ index: Int) -> AnyView {
        guard node.children.indices.contains(index) else { return AnyView(EmptyView()) }
        return AnyView(JsonUINodeView(
            node: node.children[index], location: "\(location).children.\(index)", locals: locals, itemKeys: itemKeys,
            context: context
        ))
    }

    /// スロット（ノードを値に持つ、共通でないキー）の名前。UTF-16 の順。
    public var slotNames: [String] {
        node.slots.keys.sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }
    }

    /// `name` のスロットがあるか（名前はコードポイントの並びで比べる）。
    public func hasSlot(_ name: String) -> Bool {
        slotNode(name) != nil
    }

    /// `name` のスロットを描くビュー。無ければ何も描かない。
    public func slot(_ name: String) -> AnyView {
        guard let found = slotNode(name) else { return AnyView(EmptyView()) }
        return AnyView(JsonUINodeView(
            node: found.node, location: "\(location).\(found.key)", locals: locals, itemKeys: itemKeys, context: context
        ))
    }

    /// `event`（`onTap` など）のアクション列があるか。
    public func hasEvent(_ event: String) -> Bool {
        !(node.events.first { $0.key.unicodeScalars.elementsEqual(event.unicodeScalars) }?.value.isEmpty ?? true)
    }

    /// `event` のアクション列を実行する（連打の扱いは組み込みのイベントと同じ。仕様 10 節）。無ければ何もしない。
    public func fire(_ event: String) {
        // 名前はコードポイントの並びで引き、JSON に書いた綴りで実行する（Dictionary の [] は正規等価で引くため）。
        guard let key = node.events.keys.first(where: { $0.unicodeScalars.elementsEqual(event.unicodeScalars) }) else { return }
        fireEvent(key)
    }

    private func slotNode(_ name: String) -> (key: String, node: JsonUINode)? {
        node.slots.first { $0.key.unicodeScalars.elementsEqual(name.unicodeScalars) }.map { (key: $0.key, node: $0.value) }
    }
}

private struct ComponentsKey: EnvironmentKey {
    static let defaultValue = JsonUIComponents()
}

extension EnvironmentValues {
    var jsonUIComponents: JsonUIComponents {
        get { self[ComponentsKey.self] }
        set { self[ComponentsKey.self] = newValue }
    }
}

extension View {
    /// 組み込みでない `type` を描くビューを登録する（仕様 13.3 節）。外側で登録したものに足す（同じ `type` は内側が優先する）。
    public func jsonUIComponents(_ components: JsonUIComponents) -> some View {
        transformEnvironment(\.jsonUIComponents) { $0 = $0.merging(components) }
    }
}
#endif

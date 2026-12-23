import Foundation

/// タブごとの画面の履歴（仕様 18.1 節）。``JsonUIAppDocument`` のタブごとに ``JsonUINavigationStack`` を持ち、選んでいるタブの
/// 切り替えと、`navigate` の `root` でのタブの移動を、描く配管（SwiftUI の `TabView`、Compose の `NavigationBar`）から切り離して決める。
///
/// - タブを切り替えても、ほかのタブの履歴はそのまま残す。
/// - 選んでいるタブをもう一度選ぶと、そのタブの最初の画面に戻る（積んだ画面もモーダルも閉じる）。
/// - `navigate` の `presentation: "root"` で、`route` がどれかのタブの最初の画面なら、そのタブに移る。移る前のタブと移った先の
///   タブは、どちらも最初の画面に戻る（`params` が `null` でなければ、移った先はその `params` の画面で作り直す）。
/// - それ以外の `navigate`・`back` などは、選んでいるタブの履歴に当てる。
public struct JsonUITabNavigation: Sendable, Hashable {
    /// タブの最初の画面（`route`・`params`）。添字はアプリのタブの並び。
    public let roots: [Root]
    /// タブごとの履歴（`roots` と同じ並び・同じ数）。
    public private(set) var stacks: [JsonUINavigationStack]
    /// 選んでいるタブの添字。
    public private(set) var selected: Int

    /// タブの最初の画面。
    public struct Root: Sendable, Hashable {
        public let route: String
        public let params: JsonValue

        public init(route: String, params: JsonValue = .null) {
            self.route = route
            self.params = params
        }
    }

    /// `app` のタブで作る。最初は `app.initialTab` を選ぶ。
    public init(app: JsonUIAppDocument) {
        self.init(validRoots: app.tabs.map { Root(route: $0.route, params: $0.params) }, selected: app.initialTab)
    }

    /// タブの最初の画面の並びで作る。`roots` が空なら `nil`。`selected` が範囲の外なら最初のタブ。
    public init?(roots: [Root], selected: Int = 0) {
        guard !roots.isEmpty else { return nil }
        self.init(validRoots: roots, selected: selected)
    }

    /// `roots` は空でない（呼ぶ側が確かめる。アプリのドキュメントはタブが 1 つ以上のときだけ作れる）。
    private init(validRoots roots: [Root], selected: Int) {
        self.roots = roots
        stacks = roots.map { JsonUINavigationStack(root: $0.route, params: $0.params) }
        self.selected = roots.indices.contains(selected) ? selected : 0
    }

    /// 選んでいるタブの履歴。
    public var current: JsonUINavigationStack { stacks[selected] }

    /// タブを選ぶ（下のタブを押したとき）。選んでいるタブなら、その最初の画面に戻る。範囲の外・何も変わらないなら `false`。
    @discardableResult
    public mutating func select(_ index: Int) -> Bool {
        guard roots.indices.contains(index) else { return false }
        if index == selected { return returnToRoot(index, params: .null) }
        selected = index
        return true
    }

    /// OS の戻る操作を、選んでいるタブの最初の画面で受けたとき。選んでいるタブが最初の画面だけ（積んだ画面・モーダル・シートが無い）で、
    /// `start`（最初に選ぶタブ。``JsonUIAppDocument/initialTab``）でなければ、`start` のタブに移って `true`（Material の決まり。
    /// 履歴はどのタブもそのまま）。そうでなければ `false`。`start` が範囲の外なら最初のタブ。iOS には OS の戻る操作が無いので、
    /// SwiftUI の入れ物は使わない（Kotlin の `backToStart` と表をそろえるために置く）。
    @discardableResult
    public mutating func backToStart(_ start: Int) -> Bool {
        let target = roots.indices.contains(start) ? start : 0
        guard current.entries.count == 1, selected != target else { return false }
        selected = target
        return true
    }

    /// `navigate` を当てる。履歴か選んでいるタブが変わったら `true`（上限で積めないときは `false`）。
    @discardableResult
    public mutating func navigate(_ route: String, params: JsonValue = .null, presentation: JsonUIPresentation = .push()) -> Bool {
        if presentation == .root, let target = tabIndex(forRoot: route) {
            let left = returnToRoot(selected, params: .null)
            let moved = target != selected
            selected = target
            let arrived = returnToRoot(target, params: params)
            return left || moved || arrived
        }
        return stacks[selected].navigate(route, params: params, presentation: presentation)
    }

    /// 選んでいるタブの履歴を変える（`back`・閉じる・OS の戻る操作）。変わったら `true`。
    @discardableResult
    public mutating func changeCurrent(_ operation: (inout JsonUINavigationStack) -> Bool) -> Bool {
        operation(&stacks[selected])
    }

    /// `index` のタブの履歴を変える（裏のタブの画面が閉じるアニメーションの後に届いた操作など）。範囲の外なら `false`。
    @discardableResult
    public mutating func change(tab index: Int, _ operation: (inout JsonUINavigationStack) -> Bool) -> Bool {
        guard stacks.indices.contains(index) else { return false }
        return operation(&stacks[index])
    }

    /// 保存した選択と履歴から作り直す。数が合わない・範囲の外なら `nil`。
    public static func restore(roots: [Root], stacks: [JsonUINavigationStack], selected: Int) -> JsonUITabNavigation? {
        guard !roots.isEmpty, stacks.count == roots.count, roots.indices.contains(selected) else { return nil }
        var navigation = JsonUITabNavigation(validRoots: roots, selected: selected)
        navigation.stacks = stacks
        return navigation
    }

    /// この `navigate` がタブの移動になるか（`presentation` が ``JsonUIPresentation/root`` で、`route` がどれかのタブの最初の画面）。
    /// 入れ物は、ほかの `navigate` を選んでいるタブの履歴にそのまま当てる。
    public func switchesTab(_ route: String, presentation: JsonUIPresentation) -> Bool {
        presentation == .root && tabIndex(forRoot: route) != nil
    }

    private func tabIndex(forRoot route: String) -> Int? {
        // 選んでいるタブが同じ route なら、そのタブを優先する。
        if sameText(roots[selected].route, route) { return selected }
        return roots.firstIndex { sameText($0.route, route) }
    }

    /// `index` のタブを最初の画面に戻す。最初の画面がタブの最初の画面のままなら、その画面を残して上を閉じる
    /// （画面の state を残す）。`root` で入れ替えた後・`params` を渡したときは、タブの最初の画面で作り直す。
    /// `route`・`params` は正規化せずに比べる（`params` は正規化した JSON のコードポイントの並び。Kotlin と同じ）。
    private mutating func returnToRoot(_ index: Int, params: JsonValue) -> Bool {
        let root = roots[index]
        let stack = stacks[index]
        // `params` を渡していない（`null`）か空（`{}`。JSON の `navigate` で `params` を書かないとパーサーが `{}` にする）なら、
        // 最初の画面に戻る（作り直さない。18.1 節。#521）。
        let given = params.objectValue?.isEmpty == true ? JsonValue.null : params
        if given == .null, let first = stack.entries.first, sameText(first.route, root.route),
           sameText(first.params.canonicalJSON, root.params.canonicalJSON) {
            return stacks[index].pop(to: first.id)
        }
        return stacks[index].reset(root.route, params: given == .null ? root.params : given)
    }
}

import Foundation

/// ライブラリ標準の画面の履歴（仕様 1.5 節）。`navigate`・`back` で積む・戻る・モーダルで開く・閉じる・入れ替えるを、
/// 画面を描く配管（SwiftUI の `NavigationStack` とシート、Compose の Navigation 3）から切り離して決める。
///
/// 履歴は画面の並び（`entries`）。``Entry/modal`` の画面はモーダルの始まりで、そこから次のモーダルの始まりの前までが 1 枚のモーダル
/// （中で積んだ画面を含む）。項目の `id` は 0 から順に振り、消えた番号は使い直さない（同じ `route` を 2 回積んでも、
/// 画面の状態の入れ物を分けられる）。積める画面は ``maxEntries`` まで（`onAppear` で `navigate` し続ける画面でも止まる）。
///
/// 結果の受け渡し（`navigate` の `onResult` と `back` の `result`）も預かる。`onResult` を付けて開いた画面が `back` で値を返すと、
/// 開いた画面（戻った先）への ``ResultDelivery`` を ``pendingResult`` に置く。開いた側の画面が ``takeResult(for:)`` で受け取り、
/// `onResult` を実行する（開いた側の画面が描かれていない間も、値は消えない）。結果を待つ画面は、並びの中で開いた画面の
/// すぐ上にいる（並びは上からしか縮まない）ので、受け取る前に開いた画面だけが消えることは無い。
/// 結果を待つことと受け取る前の結果は ``restore(_:awaitingResults:)`` で戻さない（プロセスの作り直し・保存からの読み戻しの後は、値を返しても
/// `onResult` は走らない）。アクション列は保存できる形にしないので、保存するのは待っていた画面の `id`（``awaitingResults``）だけで、
/// ``restore(_:awaitingResults:)`` で戻すと、その画面が値を返したときに ``losesResult(_:)`` が `true` になる（捨てたことを報告する）。
public struct JsonUINavigationStack: Sendable, Hashable {
    /// 履歴の 1 項目。
    public struct Entry: Sendable, Hashable, Identifiable {
        /// 履歴の中で一意の番号。
        public let id: Int
        /// `navigate` の `route`。
        public let route: String
        /// `navigate` の `params`（無ければ `null`）。
        public let params: JsonValue
        /// 開き方。履歴の最初の画面だけが ``JsonUIPresentation/root``。
        public let presentation: JsonUIPresentation

        public init(id: Int, route: String, params: JsonValue = .null, presentation: JsonUIPresentation) {
            self.id = id
            self.route = route
            self.params = params
            self.presentation = presentation
        }

        /// モーダルの始まりか（下から出るシートの始まりも含む）。
        public var modal: Bool {
            switch presentation {
            case .modal, .sheet: true
            case .push, .root: false
            }
        }

        /// 下から出るシートの始まりなら、その出し方。ほかは `nil`。
        public var sheet: JsonUISheet? {
            if case let .sheet(sheet) = presentation { sheet } else { nil }
        }

        /// 開いたときの移り方（`navigate` の `transition`）。戻るときはこの逆に動く。
        public var transition: JsonUINavigationTransition { presentation.transition }
    }

    /// 画面の左上に出すボタン（仕様 1.4 節の `back: auto`）。
    public enum Leading: String, Sendable, Hashable, CaseIterable {
        /// 出さない（履歴の最初の画面）。
        case none
        /// 戻る（モーダルの中を含め、積んだ画面の 2 枚目以降）。
        case back
        /// 閉じる（モーダルの最初の画面）。
        case close
    }

    /// 開いた画面が返した値を、開いた側の画面で受け取るもの。
    public struct ResultDelivery: Sendable, Hashable {
        /// 受け取る画面（`onResult` を付けて開いた画面）の `id`。
        public let entryID: Int
        /// 開いた側の `navigate` の `onResult`。
        public let onResult: JsonUIActionList
        /// `back` の `result` を評価した値。
        public let result: JsonValue

        public init(entryID: Int, onResult: JsonUIActionList, result: JsonValue) {
            self.entryID = entryID
            self.onResult = onResult
            self.result = result
        }
    }

    /// 積める画面の数の上限（最初の画面を含む）。
    public static let maxEntries = 100

    /// 画面の並び。最初の画面がいつもある（空にならない）。
    public private(set) var entries: [Entry]
    /// 次に積む画面の番号。
    private var nextID: Int
    /// 結果を待つ画面の `id` から、開いた側の `onResult`（空でないものだけ）。
    private var requests: [Int: JsonUIActionList] = [:]
    /// 結果を待っていたが、保存からの読み戻しで `onResult` を失った画面の `id`。
    private var lostResults: Set<Int> = []
    /// 開いた側がまだ受け取っていない結果（いつも 1 つまで。新しい結果が前の結果を置き換える）。
    /// 受け取る画面が履歴から消えたら捨てる。
    public private(set) var pendingResult: ResultDelivery?

    /// 最初の画面だけの履歴。最初の画面の `id` は 0。
    public init(root: String, params: JsonValue = .null) {
        entries = [Entry(id: 0, route: root, params: params, presentation: .root)]
        nextID = 1
    }

    /// 保存した `entries` と、保存したときに結果を待っていた画面（``awaitingResults``）から作り直す（プロセスの作り直しの後など）。
    /// 空・`id` が重なる・上限を超える・最初の画面だけが ``JsonUIPresentation/root`` になっていないときは `nil`。
    /// 結果を待っていた画面が値を返しても `onResult` は走らず、``losesResult(_:)`` が `true` になる。並びに無い `id` と最初の画面は無視する。
    public static func restore(_ entries: [Entry], awaitingResults: Set<Int> = []) -> JsonUINavigationStack? {
        guard let first = entries.first, entries.count <= maxEntries,
              entries.enumerated().allSatisfy({ ($0.element.presentation == .root) == ($0.offset == 0) }),
              Set(entries.map(\.id)).count == entries.count,
              let last = entries.map(\.id).max(), last < Int.max else { return nil }
        var stack = JsonUINavigationStack(root: first.route)
        stack.entries = entries
        stack.nextID = last + 1
        stack.lostResults = awaitingResults.intersection(entries.dropFirst().map(\.id))
        return stack
    }

    /// 開いた側が値を待っている画面の `id`（保存からの読み戻しで `onResult` を失ったものを含む）。保存するときに使う。
    public var awaitingResults: Set<Int> {
        Set(requests.keys).union(lostResults)
    }

    /// `id` の画面を開いた側が値を待っていたが、保存からの読み戻しで `onResult` を失ったか。
    /// その画面が値を返すとき、ホストが捨てたことを報告するのに使う。
    public func losesResult(_ id: Int) -> Bool {
        lostResults.contains(id)
    }

    /// `navigate` を当てる。履歴が変わったら `true`（上限で積めないときは `false`）。開いた画面が `back` で値を返したら、
    /// 今の画面（いちばん上）で `onResult` を実行するよう預かる。`onResult` が空・``JsonUIPresentation/root``（履歴を入れ替える）・
    /// 開けなかったとき・`from`（`navigate` を送った画面の `id`）がいちばん上でないとき（送った画面の上に別の画面がもう開いている。
    /// 結果を送った画面でない画面で走らせない）は預からない。
    @discardableResult
    public mutating func navigate(
        _ route: String, params: JsonValue = .null, presentation: JsonUIPresentation = .push(), onResult: JsonUIActionList = .empty,
        from: Int? = nil
    ) -> Bool {
        if presentation == .root { return reset(route, params: params) }
        let fromTop = from == nil || from == entries.last?.id
        guard append(route, params: params, presentation: presentation) else { return false }
        if !onResult.isEmpty, fromTop, let opened = entries.last { requests[opened.id] = onResult }
        return true
    }

    /// この履歴から `next` に移るときに動かす画面（仕様 1.3 節の `transition`）。いちばん上に新しい画面が開いたなら、その画面。
    /// 画面が閉じたなら、閉じた画面のうちいちばん下のもの（モーダルを中で積んだ画面ごと閉じたら、モーダルの始まり。開いたときの逆に
    /// 動かす）。いちばん上が残ったまま、下の画面だけが入れ替わった・変わらないなら `nil`。Kotlin の `movingEntry(to)` と同じ。
    public func movingEntry(to next: JsonUINavigationStack) -> Entry? {
        let before = Set(entries.map(\.id))
        if let top = next.entries.last, !before.contains(top.id) { return top }
        let after = Set(next.entries.map(\.id))
        return entries.first { !after.contains($0.id) }
    }

    /// この履歴から `next` に移るときの動き。``movingEntry(to:)`` の移り方で、動かす画面が無ければ標準（`root` で入れ替えた画面も
    /// 移り方を持たないので標準）。Kotlin の `transition(to)` と同じ。
    public func transition(to next: JsonUINavigationStack) -> JsonUINavigationTransition {
        movingEntry(to: next)?.transition ?? .standard
    }

    /// 今の画面の上に積む（モーダルの中ならそのモーダルの中に）。上限なら積まずに `false`。
    @discardableResult
    public mutating func push(_ route: String, params: JsonValue = .null) -> Bool {
        append(route, params: params, presentation: .push())
    }

    /// モーダルで開く。上限なら開かずに `false`。
    @discardableResult
    public mutating func present(_ route: String, params: JsonValue = .null) -> Bool {
        append(route, params: params, presentation: .modal())
    }

    /// 下から出るシートで開く（モーダルの 1 つとして数え、閉じ方・左上のボタンはモーダルと同じ）。上限なら開かずに `false`。
    @discardableResult
    public mutating func present(_ route: String, params: JsonValue = .null, sheet: JsonUISheet) -> Bool {
        append(route, params: params, presentation: .sheet(sheet))
    }

    /// 開いているモーダルをすべて閉じ、履歴を `route` の画面だけにする。いつも `true`。
    @discardableResult
    public mutating func reset(_ route: String, params: JsonValue = .null) -> Bool {
        entries = [Entry(id: nextID, route: route, params: params, presentation: .root)]
        advance()
        prune()
        return true
    }

    /// 1 つ前の画面に戻る（モーダルの最初の画面ならそのモーダルを閉じる）。最初の画面だけなら何もせず `false`
    /// （アプリが画面を閉じる・アプリを抜けるなどを決める）。`result` があれば（`null` を含む）、閉じた画面を `onResult` 付きで開いた画面に返す
    /// （``pendingResult`` に置く）。`onResult` を付けずに開いた画面からの値は捨てる。
    @discardableResult
    public mutating func back(result: JsonValue? = .none) -> Bool {
        guard let top = entries.last else { return false }
        return close(top.id, result: result)
    }

    /// `id` の画面とその上を閉じる（その画面から送った `back`・←・×）。`result` があれば（`null` を含む）、`id` の画面を
    /// `onResult` 付きで開いた画面（すぐ下の画面）に返す（上に積んだ画面が待っていた結果は捨てる）。
    /// `id` が無い・最初の画面なら何もせず `false`（何度呼んでも下の画面は閉じない）。
    @discardableResult
    public mutating func close(_ id: Int, result: JsonValue? = nil) -> Bool {
        guard let index = entries.firstIndex(where: { $0.id == id }), index > 0 else { return false }
        entries.removeSubrange(index...)
        if let result, let onResult = requests[id] {
            pendingResult = ResultDelivery(entryID: entries[index - 1].id, onResult: onResult, result: result)
        }
        prune()
        return true
    }

    /// `id` の画面への受け取っていない結果を受け取る（``pendingResult`` から消す）。無ければ `nil`。
    public mutating func takeResult(for id: Int) -> ResultDelivery? {
        guard let delivery = pendingResult, delivery.entryID == id else { return nil }
        pendingResult = nil
        return delivery
    }

    /// いちばん上のモーダルを、中で積んだ画面ごと閉じる（iOS のシートを下に払ったとき）。モーダルが無ければ `false`。
    @discardableResult
    public mutating func dismiss() -> Bool {
        guard let start = entries.lastIndex(where: \.modal) else { return false }
        entries.removeSubrange(start...)
        prune()
        return true
    }

    /// `id` の画面まで戻る（その画面より上を消す。OS の戻るジェスチャーで履歴が縮んだとき）。
    /// `id` が無い・いちばん上なら `false`。
    @discardableResult
    public mutating func pop(to id: Int) -> Bool {
        guard let index = entries.firstIndex(where: { $0.id == id }), index < entries.count - 1 else { return false }
        entries.removeSubrange((index + 1)...)
        prune()
        return true
    }

    /// `index` 番目の画面の左上のボタン。範囲の外は ``Leading/none``。
    public func leading(at index: Int) -> Leading {
        guard entries.indices.contains(index) else { return .none }
        if entries[index].modal { return .close }
        return index == 0 ? .none : .back
    }

    /// シートごとの画面の並び。最初の並びは最初の画面から、2 つめ以降はシートの始まりから（シートでないモーダルは、
    /// その前の並びに入る）。Android の標準の遷移が、シートの中から開いた画面をそのシートの中に出すのに使う。
    public var sheetLayers: [[Entry]] {
        var result: [[Entry]] = []
        for entry in entries {
            if entry.sheet != nil || result.isEmpty {
                result.append([entry])
            } else {
                result[result.count - 1].append(entry)
            }
        }
        return result
    }

    /// モーダルごとの画面の並び。最初の並びは最初の画面から、2 つめ以降はモーダルの始まりから。
    public var layers: [[Entry]] {
        var result: [[Entry]] = []
        for entry in entries {
            if entry.modal || result.isEmpty {
                result.append([entry])
            } else {
                result[result.count - 1].append(entry)
            }
        }
        return result
    }

    /// `presentation`（``JsonUIPresentation/root`` でないもの）の画面をいちばん上に足す。上限なら足さずに `false`。
    private mutating func append(_ route: String, params: JsonValue, presentation: JsonUIPresentation) -> Bool {
        guard entries.count < Self.maxEntries else { return false }
        entries.append(Entry(id: nextID, route: route, params: params, presentation: presentation))
        advance()
        return true
    }

    /// 履歴から消えた画面の、結果を待つことと受け取っていない結果を捨てる。
    private mutating func prune() {
        let ids = Set(entries.map(\.id))
        requests = requests.filter { ids.contains($0.key) }
        lostResults = lostResults.intersection(ids)
        if let delivery = pendingResult, !ids.contains(delivery.entryID) { pendingResult = nil }
    }

    /// 番号を進める。`Int.max` の後は進めない（そこまで積むことは無い）。
    private mutating func advance() {
        if nextID < Int.max { nextID += 1 }
    }
}

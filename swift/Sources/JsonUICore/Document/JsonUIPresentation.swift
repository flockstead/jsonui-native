/// 画面の開き方（`navigate` と URL の対応表の `presentation`。仕様 1.3 節）。Kotlin の `JsonUIPresentation` と同じ。
///
/// 開き方ごとに、意味のある指定だけを持つ（シートの高さは `sheet` だけ、移り方は `push`・`modal` だけ）。
public enum JsonUIPresentation: Sendable, Hashable {
    /// 今の画面の上に積む（既定）。モーダルの中なら、そのモーダルの中に積む。
    case push(transition: JsonUINavigationTransition = .standard)
    /// モーダルで開く。
    case modal(transition: JsonUINavigationTransition = .standard)
    /// 下から出るシートで開く。値は止まれる高さ。モーダルの 1 つとして数える。
    case sheet(JsonUISheet = .standard)
    /// 開いているモーダルを閉じ、履歴を消して、その画面だけにする。タブの最初の画面なら、そのタブに移る（仕様 18.1 節）。
    case root

    /// JSON での書き方。
    public var rawValue: String {
        switch self {
        case .push: "push"
        case .modal: "modal"
        case .sheet: "sheet"
        case .root: "root"
        }
    }

    /// 開くときの移り方。移り方を選べない `sheet`・`root` は ``JsonUINavigationTransition/standard``。
    public var transition: JsonUINavigationTransition {
        switch self {
        case let .push(transition), let .modal(transition): transition
        case .sheet, .root: .standard
        }
    }

    /// `rawValue` の開き方（高さ・移り方は既定）。知らない値は `nil`。
    public init?(rawValue: String) {
        switch rawValue {
        case "push": self = .push()
        case "modal": self = .modal()
        case "sheet": self = .sheet()
        case "root": self = .root
        default: return nil
        }
    }
}

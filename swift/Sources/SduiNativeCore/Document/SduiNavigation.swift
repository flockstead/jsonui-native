import Foundation

/// 画面ドキュメントの `navigation`（仕様 1.4 節）。画面のタイトルと、ナビゲーションバーの出し方・左右のボタンを書く。
///
/// ```json
/// "navigation": {
///   "title": "${state.name}",
///   "bar": "visible",
///   "back": "auto",
///   "actions": [{ "id": "share", "label": "共有", "icon": "share", "onTap": [{ "type": "shareSheet", "text": "…" }] },
///               { "id": "cart", "label": "カート", "icon": "cart", "badge": "${env.cartCount}", "onTap": [{ "type": "navigate", "route": "cart" }] }]
/// }
/// ```
///
/// 描くのはアプリのナビゲーション（SwiftUI の `navigationTitle`・`toolbar`、Compose の TopAppBar）。
/// ライブラリはここで、式を評価した値（``SduiNavigationBar``）を出すだけにする。Kotlin の `SduiNavigation` と同じ。
public struct SduiNavigation: Sendable, Hashable {
    /// バーを出すか。
    public enum Bar: String, Sendable, Hashable, CaseIterable {
        /// 出す（既定）。
        case visible
        /// 出さない（画面の中で自分で描く）。
        case hidden
    }

    /// 戻るボタン（← ・‹）を出すか。押したときは `back` アクションと同じ。
    public enum Back: String, Sendable, Hashable, CaseIterable {
        /// 戻れる画面があれば出す（既定）。
        case auto
        /// 出さない。
        case hidden
    }

    /// バーの背景の出し方（仕様 1.4 節）。画像を敷いた画面で、バーを透かすのに使う。
    public enum BarStyle: String, Sendable, Hashable, CaseIterable {
        /// OS・アプリの既定（既定。書かないときと同じ）。
        case automatic
        /// いつも背景を付ける（端まで巻き戻しても透けない）。
        case standard
        /// いつも透かす（背景を付けない）。
        case transparent
        /// スクロールの先頭では透かし、中身が下に潜ったら背景を付ける。
        case scrollEdge
    }

    /// タイトルの出し方（仕様 1.4 節）。
    public enum TitleDisplay: String, Sendable, Hashable, CaseIterable {
        /// バーの中の小さなタイトル（既定。書かないときと同じ。両 OS で同じ出し方にするため、OS・アプリの既定には任せない）。
        case inline
        /// バーの下に大きなタイトルを出し、中身を上へスクロールするとバーの中の小さなタイトルに縮む。
        case large
    }

    /// バーのボタン（評価する前）。アプリは ``resolve(in:report:)`` の結果（``SduiNavigationBar/Item``）を使う。
    struct Action: Sendable, Hashable {
        /// 書いてある列のキー（`actions` か `leadingActions`）。
        let key: String
        let id: String
        let label: SduiBinding
        let icon: SduiBinding?
        let badge: SduiBinding?
        let onTap: SduiActionList
        /// 元の JSON の添字（報告の場所に使う）。
        let index: Int

        /// 報告・アクションの場所の頭（`navigation.actions.0`）。
        var location: String { "navigation.\(key).\(index)" }
    }

    /// 題の代わりに出す画像（評価する前）。アプリは ``resolve(in:report:)`` の結果（``SduiNavigationBar/TitleImage``）を使う。
    struct TitleImage: Sendable, Hashable {
        let url: SduiBinding
        let aspectRatio: Double
    }

    /// バーの検索欄（評価する前）。アプリは ``resolve(in:report:)`` の結果（``SduiNavigationBar/Search``）を使う。
    struct Search: Sendable, Hashable {
        /// 入力を書く Store のパス（`state.` から始まる）。
        let bind: JsonPath
        let placeholder: SduiBinding?
        let onChange: SduiActionList
        let onSubmit: SduiActionList
        let onCancel: SduiActionList
    }

    let title: SduiBinding?
    public let bar: Bar
    public let back: Back
    public let barStyle: BarStyle
    /// この画面を出している間の見た目（`system` なら固定しない。仕様 1.4 節）。
    public let appearance: SduiAppearance
    /// タイトルの出し方（仕様 1.4 節）。`titleImage` のある画面はいつも `inline`。
    public let titleDisplay: TitleDisplay
    let titleImage: TitleImage?
    let actions: [Action]
    let leadingActions: [Action]
    let search: Search?

    /// 左のボタンがあるか（レンダラが、閉じるボタンとの並びを決めるのに使う）。
    package var hasLeadingActions: Bool { !leadingActions.isEmpty }

    /// 左右のボタンすべて（右側が先）。画面のテスト・たどる検査が使う。
    var buttons: [Action] { actions + leadingActions }

    /// アイコンの名前の形（`share`・`heart.fill`）。名前があるかは描く側が決める（`schema/icons.json`）。
    static func isIconName(_ s: String) -> Bool {
        var body = Array(s.unicodeScalars)
        let fill = Array(".fill".unicodeScalars)
        if body.count > fill.count, Array(body.suffix(fill.count)) == fill {
            body.removeLast(fill.count)
        }
        // ASCII の小文字・大文字・数字（0x61〜0x7A・0x41〜0x5A・0x30〜0x39）。
        guard let first = body.first, (0x61...0x7A).contains(first.value) else { return false }
        return body.allSatisfy { (0x61...0x7A).contains($0.value) || (0x41...0x5A).contains($0.value) || (0x30...0x39).contains($0.value) }
    }

    /// `${` を含む文字列は式として扱い、名前の形かは評価してから確かめる（`$${` の文字そのものも含む。仕様 1.4 節）。
    static func hasExpression(_ s: String) -> Bool {
        zip(s.utf16, s.utf16.dropFirst()).contains { $0 == 0x24 && $1 == 0x7B }
    }

    /// 無い・`null` なら `nil`。形の誤りは `invalidNavigation` を報告して、その部分を既定値にする。
    static func parse(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> SduiNavigation? {
        guard let value, value != .null else { return nil }
        guard case let .object(f) = value else {
            issues.append(SduiIssue(.invalidNavigation, at: location, "navigation must be an object"))
            return nil
        }

        var title: SduiBinding?
        switch f["title"] {
        case nil, .null?: break
        case .array?, .object?:
            issues.append(SduiIssue(.invalidNavigation, at: "\(location).title", "title must be a string, number or bool"))
        case let v?:
            title = SduiNode.compileCollecting(v, location: "\(location).title", into: &issues)
        }

        let bar = choice(f["bar"], default: Bar.visible, at: "\(location).bar", issues: &issues)
        let back = choice(f["back"], default: Back.auto, at: "\(location).back", issues: &issues)
        let barStyle = choice(f["barStyle"], default: BarStyle.automatic, at: "\(location).barStyle", issues: &issues)
        let appearance = choice(f["appearance"], default: SduiAppearance.system, at: "\(location).appearance", issues: &issues)
        let titleDisplay = choice(f["titleDisplay"], default: TitleDisplay.inline, at: "\(location).titleDisplay", issues: &issues)

        let titleImage = parseTitleImage(f["titleImage"], location: "\(location).titleImage", issues: &issues)
        // `id` は左右を合わせて一意。重なったら右側（`actions`）のものを使う。
        var seen: [String] = []
        let actions = parseActions(f["actions"], key: "actions", location: "\(location).actions", seen: &seen, issues: &issues)
        let leadingActions = parseActions(
            f["leadingActions"], key: "leadingActions", location: "\(location).leadingActions", seen: &seen, issues: &issues
        )
        let search = parseSearch(f["search"], location: "\(location).search", issues: &issues)
        return SduiNavigation(
            title: title, bar: bar, back: back, barStyle: barStyle, appearance: appearance,
            titleDisplay: titleImage == nil ? titleDisplay : .inline, titleImage: titleImage, actions: actions, leadingActions: leadingActions,
            search: search
        )
    }

    /// `titleImage`（仕様 1.4 節）。無い・`null` なら `nil`。形の誤りは報告して `nil`（題の文字を出す）。
    private static func parseTitleImage(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> TitleImage? {
        guard let value, value != .null else { return nil }
        guard case let .object(f) = value else {
            issues.append(SduiIssue(.invalidNavigation, at: location, "titleImage must be an object"))
            return nil
        }
        guard let url = f["url"], url.stringValue != nil else {
            issues.append(SduiIssue(.invalidNavigation, at: "\(location).url", Self.titleImageURLMessage))
            return nil
        }
        guard let ratio = f["aspectRatio"]?.numberValue, ratio.isFinite, ratio > 0 else {
            issues.append(SduiIssue(.invalidNavigation, at: "\(location).aspectRatio", "titleImage needs a positive number 'aspectRatio' (width / height)"))
            return nil
        }
        return TitleImage(url: SduiNode.compileCollecting(url, location: "\(location).url", into: &issues), aspectRatio: ratio)
    }

    private static let titleImageURLMessage = "titleImage needs a string 'url'"

    /// `actions`・`leadingActions` の列。読めないボタンは報告して読み飛ばす。`seen` は先に読んだボタンの `id`。
    private static func parseActions(
        _ value: JsonValue?, key: String, location: String, seen: inout [String], issues: inout [SduiIssue]
    ) -> [Action] {
        var actions: [Action] = []
        switch value {
        case nil, .null?: break
        case let .array(items)?:
            for (i, item) in items.enumerated() {
                let at = "\(location).\(i)"
                guard case let .object(a) = item else {
                    issues.append(SduiIssue(.invalidNavigation, at: at, "an action must be an object"))
                    continue
                }
                guard let id = a["id"]?.stringValue, !id.isEmpty else {
                    issues.append(SduiIssue(.invalidNavigation, at: "\(at).id", "an action needs a non-empty string 'id'"))
                    continue
                }
                // 読み上げに要るので必須。重なりより先に見る（形の誤りは、重なっていてもその場所に報告する）。
                guard let labelValue = a["label"], labelValue.stringValue != nil || labelValue.numberValue != nil || labelValue.boolValue != nil else {
                    issues.append(SduiIssue(.invalidNavigation, at: "\(at).label", "an action needs a 'label' (string, number or bool)"))
                    continue
                }
                // 同じ id は先のものを使う（正規化せず、コードポイントの並びで比べる）。
                guard !seen.contains(where: { $0.unicodeScalars.elementsEqual(id.unicodeScalars) }) else {
                    issues.append(SduiIssue(.invalidNavigation, at: "\(at).id", "duplicate action id '\(id)'"))
                    continue
                }
                let label = SduiNode.compileCollecting(labelValue, location: "\(at).label", into: &issues)
                var icon: SduiBinding?
                switch a["icon"] {
                case nil, .null?: break
                case let .string(s)? where isIconName(s) || hasExpression(s):
                    icon = SduiNode.compileCollecting(.string(s), location: "\(at).icon", into: &issues)
                default:
                    issues.append(SduiIssue(.invalidNavigation, at: "\(at).icon", "icon must be an icon name like 'share' or 'heart.fill'"))
                }
                var badge: SduiBinding?
                switch a["badge"] {
                case nil, .null?: break
                case .array?, .object?:
                    issues.append(SduiIssue(.invalidNavigation, at: "\(at).badge", SduiBadge.message))
                case let b?:
                    badge = SduiNode.compileCollecting(b, location: "\(at).badge", into: &issues)
                }
                seen.append(id)
                let onTap = SduiActionList.parse(a["onTap"], location: "\(at).onTap", issues: &issues)
                actions.append(Action(key: key, id: id, label: label, icon: icon, badge: badge, onTap: onTap, index: i))
            }
        default:
            issues.append(SduiIssue(.invalidNavigation, at: location, "\(key) must be an array"))
        }
        return actions
    }

    /// `search`（仕様 1.4 節）。無い・`null` なら `nil`。オブジェクトでない・`bind` が読めないときは報告して `nil`（検索欄を出さない）。
    /// `placeholder` は `title` と同じ形（配列・オブジェクトは報告して無し）。
    private static func parseSearch(_ value: JsonValue?, location: String, issues: inout [SduiIssue]) -> Search? {
        guard let value, value != .null else { return nil }
        guard case let .object(f) = value else {
            issues.append(SduiIssue(.invalidNavigation, at: location, "search must be an object"))
            return nil
        }
        // `${}` は書けない（バーの検索欄は画面に 1 つで、組み立てる要が無い。式のまま読むとパスの綴りになってしまう）。
        guard let raw = f["bind"]?.stringValue, !hasExpression(raw), let bind = JsonPath(statePath: raw) else {
            issues.append(SduiIssue(.invalidNavigation, at: "\(location).bind", "search needs 'bind' (\(JsonPath.statePathExpectation), without ${})"))
            return nil
        }
        var placeholder: SduiBinding?
        switch f["placeholder"] {
        case nil, .null?: break
        case .array?, .object?:
            issues.append(SduiIssue(.invalidNavigation, at: "\(location).placeholder", "placeholder must be a string, number or bool"))
        case let v?:
            placeholder = SduiNode.compileCollecting(v, location: "\(location).placeholder", into: &issues)
        }
        return Search(
            bind: JsonPath([SduiStore.stateScope] + bind.segments),
            placeholder: placeholder,
            onChange: SduiActionList.parse(f["onChange"], location: "\(location).onChange", issues: &issues),
            onSubmit: SduiActionList.parse(f["onSubmit"], location: "\(location).onSubmit", issues: &issues),
            onCancel: SduiActionList.parse(f["onCancel"], location: "\(location).onCancel", issues: &issues)
        )
    }

    private static func choice<T: RawRepresentable & CaseIterable>(
        _ value: JsonValue?, default fallback: T, at location: String, issues: inout [SduiIssue]
    ) -> T where T.RawValue == String {
        guard let value, value != .null else { return fallback }
        if let s = value.stringValue, let found = T.allCases.first(where: { $0.rawValue.unicodeScalars.elementsEqual(s.unicodeScalars) }) {
            return found
        }
        let names = T.allCases.map(\.rawValue).joined(separator: ", ")
        issues.append(SduiIssue(.invalidNavigation, at: location, "must be one of \(names)"))
        return fallback
    }

    /// 式を `scope` で評価して、バーに描く値にします。描き直すたびに呼んでよいが、評価の誤りはそのたびに報告します。
    ///
    /// `scope` は画面の本文と同じもの（`state`・`data`・`env` と、アプリの関数・文言の表）を渡す。
    /// 報告の場所は `navigation.…`（ドキュメントのルートの `navigation`）。
    ///
    /// - タイトル: 文字列・数値・bool は `${}` の埋め込みと同じ形。`null` はタイトル無し。配列・オブジェクトは報告してタイトル無し。
    /// - 題の画像: `url` が空でない文字列のときだけ。`null`・空文字は報告せずに画像無し（題の文字を出す）。それ以外は報告して画像無し。
    /// - ボタンの文字: 同じ形。`null` は空文字。配列・オブジェクトは報告して空文字。
    /// - アイコン: アイコンの名前の形の文字列だけ。それ以外は報告してアイコン無し（文字で描く）。`null` は報告せずにアイコン無し。
    /// - バッジ: タブのバッジと同じ（``SduiAppDocument/resolve(in:report:)``）。`null`・`false`・空文字・1 未満の数・整数でない数は
    ///   出さない。`true` は印だけ（``SduiNavigationBar/Item/badge`` が空文字）。1 以上の整数は数字（99 を超えたら `99+`）、文字列は
    ///   そのまま。配列・オブジェクトは報告して出さない。
    /// - 検索欄の文字: `bind` の値。文字列はそのまま、`null`・無いは空、数値・bool は `${}` の埋め込みと同じ形。配列・オブジェクトは
    ///   報告して空。案内の文字（`placeholder`）はタイトルと同じ形（`null` は空）。
    public func resolve(in scope: SduiScope, report: SduiIssueReporter? = nil) -> SduiNavigationBar {
        var resolvedTitle: String?
        if let title {
            switch title.evaluate(in: scope, report: report) {
            case .null: break
            case .array, .object:
                report?(SduiIssue(.invalidNavigation, at: "navigation.title", "title must be a string, number or bool"))
            case let v: resolvedTitle = SduiTemplate.embed(v)
            }
        }
        func item(_ action: Action) -> SduiNavigationBar.Item {
            let at = action.location
            let label: String
            switch action.label.evaluate(in: scope, report: report) {
            case .array, .object:
                report?(SduiIssue(.invalidNavigation, at: "\(at).label", "label must be a string, number or bool"))
                label = ""
            case let v: label = SduiTemplate.embed(v)
            }
            var icon: String?
            if let binding = action.icon {
                switch binding.evaluate(in: scope, report: report) {
                case .null: break
                case let .string(s) where Self.isIconName(s): icon = s
                default:
                    report?(SduiIssue(.invalidNavigation, at: "\(at).icon", "icon must be an icon name like 'share' or 'heart.fill'"))
                }
            }
            let badge = action.badge.flatMap { binding in
                SduiBadge.text(binding.evaluate(in: scope, report: report)) {
                    report?(SduiIssue(.invalidNavigation, at: "\(at).badge", SduiBadge.message))
                }
            }
            return SduiNavigationBar.Item(
                id: action.id, label: label, icon: icon, badge: badge, onTap: action.onTap, onTapLocation: "\(at).onTap"
            )
        }
        return SduiNavigationBar(
            title: resolvedTitle, bar: bar, back: back, barStyle: barStyle, appearance: appearance, titleDisplay: titleDisplay,
            titleImage: titleImage.flatMap { resolveTitleImage($0, in: scope, report: report) },
            centersTitle: titleImage != nil, items: actions.map(item), leadingItems: leadingActions.map(item),
            search: search.map { resolveSearch($0, in: scope, report: report) }
        )
    }

    private func resolveTitleImage(_ image: TitleImage, in scope: SduiScope, report: SduiIssueReporter?) -> SduiNavigationBar.TitleImage? {
        switch image.url.evaluate(in: scope, report: report) {
        case .null: return nil
        case let .string(url): return url.isEmpty ? nil : SduiNavigationBar.TitleImage(url: url, aspectRatio: image.aspectRatio)
        default:
            report?(SduiIssue(.invalidNavigation, at: "navigation.titleImage.url", Self.titleImageURLMessage))
            return nil
        }
    }

    private func resolveSearch(_ search: Search, in scope: SduiScope, report: SduiIssueReporter?) -> SduiNavigationBar.Search {
        let at = SduiNavigationBar.Search.location
        let text: String
        if let shown = SduiNavigationBar.Search.text(of: JsonValue.object(scope.values).value(at: search.bind) ?? .null) {
            text = shown
        } else {
            report?(SduiIssue(.invalidNavigation, at: "\(at).bind", "a search field shows a string, number or bool"))
            text = ""
        }
        var placeholder = ""
        if let binding = search.placeholder {
            switch binding.evaluate(in: scope, report: report) {
            case .null: break
            case .array, .object:
                report?(SduiIssue(.invalidNavigation, at: "\(at).placeholder", "placeholder must be a string, number or bool"))
            case let v: placeholder = SduiTemplate.embed(v)
            }
        }
        return SduiNavigationBar.Search(
            bind: search.bind, text: text, placeholder: placeholder, onChange: search.onChange, onSubmit: search.onSubmit, onCancel: search.onCancel
        )
    }
}

/// ``SduiNavigation`` の式を評価した、バーに描く値。Kotlin の `SduiNavigationBar` と同じ。
public struct SduiNavigationBar: Sendable, Hashable {
    /// バーのボタン（右側の ``items`` と左側の ``leadingItems``）。
    public struct Item: Sendable, Hashable {
        /// 同じ画面の中で一意の名前。
        public let id: String
        /// ボタンの文字。アイコンで描くときは読み上げに使う。
        public let label: String
        /// アイコンの名前（`share`・`heart.fill`）。`nil` なら文字で描く。
        public let icon: String?
        /// バッジ。`nil` は出さない、空文字は印（点）だけ、それ以外はその文字（タブの ``SduiAppTab/badge`` と同じ）。
        public let badge: String?
        /// 押したときに実行するアクション列。
        public let onTap: SduiActionList
        /// ``onTap`` の場所（`navigation.actions.<元の添字>.onTap`。左側のボタンは `navigation.leadingActions.…`）。`SduiActionRunner` に渡すと、実行時の報告がパースと同じ場所になる。
        public let onTapLocation: String

        init(
            id: String, label: String, icon: String? = nil, badge: String? = nil, onTap: SduiActionList = .empty, onTapLocation: String = ""
        ) {
            self.id = id
            self.label = label
            self.icon = icon
            self.badge = badge
            self.onTap = onTap
            self.onTapLocation = onTapLocation
        }
    }

    /// 題の代わりに出す画像（仕様 1.4 節の `titleImage`）。読み上げと、画像を出せないときの文字は ``SduiNavigationBar/title``。
    public struct TitleImage: Sendable, Hashable {
        /// 画像の高さの上限（pt / dp）。バーの高さは変えない。幅は高さと ``aspectRatio`` で決め、入らなければ比を保って縮める。
        public static let maxHeight: Double = 32

        /// 画像の URL（空でない）。取得はアプリが `image` の部品と同じ仕組みで行う。
        public let url: String
        /// 幅 ÷ 高さ（0 より大きい）。
        public let aspectRatio: Double

        init(url: String, aspectRatio: Double) {
            self.url = url
            self.aspectRatio = aspectRatio
        }
    }

    /// 画面のタイトル。`nil` なら出さない。
    public let title: String?
    public let bar: SduiNavigation.Bar
    public let back: SduiNavigation.Back
    /// バーの背景の出し方（`automatic` は OS・アプリの既定）。
    public let barStyle: SduiNavigation.BarStyle
    /// この画面を出している間の見た目（`light`・`dark`。`system` なら固定しない）。中の既定の色・バー・状態バーの文字を
    /// この見た目にする（仕様 1.4 節）。
    public let appearance: SduiAppearance
    /// タイトルの出し方（既定は `inline`）。
    public let titleDisplay: SduiNavigation.TitleDisplay
    /// 題の代わりに出す画像。`nil` なら題の文字を出す。
    public let titleImage: TitleImage?
    /// 題をバーの真ん中に置くか（`titleImage` が読めた画面。画像を出せずに題の文字を出すときも動かさない。仕様 1.4 節）。
    /// iOS の標準のバーは、いつも真ん中に置く。
    public let centersTitle: Bool
    /// バーの右側のボタン。
    public let items: [Item]
    /// バーの左側のボタン（戻る・閉じるボタンの後ろに、並びどおりに出す）。
    public let leadingItems: [Item]
    /// バーの検索欄。`nil` なら出さない。
    public let search: Search?

    /// バーの検索欄（仕様 1.4 節の `search`）。入力は ``bind`` に書き、その後で ``onChange`` を実行する（`textField` と同じ）。
    public struct Search: Sendable, Hashable {
        /// 報告・アクションの場所の頭（`navigation.search`）。`onChange` は `navigation.search.onChange` の場所・ゲートで実行する。
        public static let location = "navigation.search"

        /// 入力を書く Store のパス（`state.` から始まる）。
        public let bind: JsonPath
        /// 今の欄の文字（``bind`` の値）。
        public let text: String
        /// 空のときに出す文字。
        public let placeholder: String
        /// 入力のたびに（``bind`` に書いた後で）実行するアクション列。
        public let onChange: SduiActionList
        /// キーボードの確定キー（検索）で実行するアクション列。
        public let onSubmit: SduiActionList
        /// 打ち消し（iOS のキャンセル、Android の ←）で、欄を空にした後に実行するアクション列。
        public let onCancel: SduiActionList

        init(
            bind: JsonPath, text: String = "", placeholder: String = "",
            onChange: SduiActionList = .empty, onSubmit: SduiActionList = .empty, onCancel: SduiActionList = .empty
        ) {
            self.bind = bind
            self.text = text
            self.placeholder = placeholder
            self.onChange = onChange
            self.onSubmit = onSubmit
            self.onCancel = onCancel
        }

        /// `bind` の値から欄の文字を作ります。文字列はそのまま、`null` は空、数値・bool は `${}` の埋め込みと同じ形。
        /// 配列・オブジェクトは `nil`（``SduiNavigation/resolve(in:report:)`` は報告して空にする）。
        public static func text(of value: JsonValue) -> String? {
            switch value {
            case .null: return ""
            case let .string(s): return s
            case .array, .object: return nil
            default: return SduiTemplate.embed(value)
            }
        }

        /// 欄に打たれた `input` を ``bind`` に書くか。今の文字 `current`（`bind` の今の値を ``text(of:)`` にしたもの）と同じ
        /// （コードポイントの並びで比べる）なら `nil`（書かず、`onChange` も実行しない）。それ以外は `input` をそのまま書く
        /// （正規化・前後の空白の除去はしない）。
        public static func edit(_ input: String, current: String) -> String? {
            input.unicodeScalars.elementsEqual(current.unicodeScalars) ? nil : input
        }
    }

    /// ルートの背景で状態バーの帯を塗る画面か（仕様 1.4 節）。上のバーを隠し（`bar: hidden`）、透かさない（`barStyle` が
    /// `transparent`・`scrollEdge` でない）画面。中の縦のスクロールを安全領域の上の線で切るのは、バーを隠した画面すべて
    /// （`barStyle` によらない。iOS は `SduiView` が切る）。
    public var paintsStatusBarBand: Bool {
        bar == .hidden && barStyle != .transparent && barStyle != .scrollEdge
    }

    init(
        title: String? = nil, bar: SduiNavigation.Bar = .visible, back: SduiNavigation.Back = .auto,
        barStyle: SduiNavigation.BarStyle = .automatic, appearance: SduiAppearance = .system,
        titleDisplay: SduiNavigation.TitleDisplay = .inline, titleImage: TitleImage? = nil,
        centersTitle: Bool = false, items: [Item] = [], leadingItems: [Item] = [], search: Search? = nil
    ) {
        self.title = title
        self.bar = bar
        self.back = back
        self.barStyle = barStyle
        self.appearance = appearance
        self.titleDisplay = titleDisplay
        self.titleImage = titleImage
        self.centersTitle = centersTitle
        self.items = items
        self.leadingItems = leadingItems
        self.search = search
    }
}

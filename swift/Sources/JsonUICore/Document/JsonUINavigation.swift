import Foundation

/// 画面ドキュメントの `navigation`（仕様 1.4 節）。画面のタイトルと、ナビゲーションバーの出し方・右側のボタンを書く。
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
/// ライブラリはここで、式を評価した値（``JsonUINavigationBar``）を出すだけにする。Kotlin の `JsonUINavigation` と同じ。
public struct JsonUINavigation: Sendable, Hashable {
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

    /// バーの右側のボタン（評価する前）。アプリは ``resolve(in:report:)`` の結果（``JsonUINavigationBar/Item``）を使う。
    struct Action: Sendable, Hashable {
        let id: String
        let label: JsonUIBinding
        let icon: JsonUIBinding?
        let badge: JsonUIBinding?
        let onTap: JsonUIActionList
        /// 元の JSON の添字（報告の場所に使う）。
        let index: Int
    }

    /// バーの検索欄（評価する前）。アプリは ``resolve(in:report:)`` の結果（``JsonUINavigationBar/Search``）を使う。
    struct Search: Sendable, Hashable {
        /// 入力を書く Store のパス（`state.` から始まる）。
        let bind: JsonPath
        let placeholder: JsonUIBinding?
        let onChange: JsonUIActionList
        let onSubmit: JsonUIActionList
        let onCancel: JsonUIActionList
    }

    let title: JsonUIBinding?
    public let bar: Bar
    public let back: Back
    public let barStyle: BarStyle
    /// この画面を出している間の見た目（`system` なら固定しない。仕様 1.4 節）。
    public let appearance: JsonUIAppearance
    /// タイトルの出し方（仕様 1.4 節）。
    public let titleDisplay: TitleDisplay
    let actions: [Action]
    let search: Search?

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
    static func parse(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> JsonUINavigation? {
        guard let value, value != .null else { return nil }
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidNavigation, at: location, "navigation must be an object"))
            return nil
        }

        var title: JsonUIBinding?
        switch f["title"] {
        case nil, .null?: break
        case .array?, .object?:
            issues.append(JsonUIIssue(.invalidNavigation, at: "\(location).title", "title must be a string, number or bool"))
        case let v?:
            title = JsonUINode.compileCollecting(v, location: "\(location).title", into: &issues)
        }

        let bar = choice(f["bar"], default: Bar.visible, at: "\(location).bar", issues: &issues)
        let back = choice(f["back"], default: Back.auto, at: "\(location).back", issues: &issues)
        let barStyle = choice(f["barStyle"], default: BarStyle.automatic, at: "\(location).barStyle", issues: &issues)
        let appearance = choice(f["appearance"], default: JsonUIAppearance.system, at: "\(location).appearance", issues: &issues)
        let titleDisplay = choice(f["titleDisplay"], default: TitleDisplay.inline, at: "\(location).titleDisplay", issues: &issues)

        var actions: [Action] = []
        switch f["actions"] {
        case nil, .null?: break
        case let .array(items)?:
            var seen: [String] = []
            for (i, item) in items.enumerated() {
                let at = "\(location).actions.\(i)"
                guard case let .object(a) = item else {
                    issues.append(JsonUIIssue(.invalidNavigation, at: at, "an action must be an object"))
                    continue
                }
                guard let id = a["id"]?.stringValue, !id.isEmpty else {
                    issues.append(JsonUIIssue(.invalidNavigation, at: "\(at).id", "an action needs a non-empty string 'id'"))
                    continue
                }
                // 読み上げに要るので必須。重なりより先に見る（形の誤りは、重なっていてもその場所に報告する）。
                guard let labelValue = a["label"], labelValue.stringValue != nil || labelValue.numberValue != nil || labelValue.boolValue != nil else {
                    issues.append(JsonUIIssue(.invalidNavigation, at: "\(at).label", "an action needs a 'label' (string, number or bool)"))
                    continue
                }
                // 同じ id は先のものを使う（正規化せず、コードポイントの並びで比べる）。
                guard !seen.contains(where: { $0.unicodeScalars.elementsEqual(id.unicodeScalars) }) else {
                    issues.append(JsonUIIssue(.invalidNavigation, at: "\(at).id", "duplicate action id '\(id)'"))
                    continue
                }
                let label = JsonUINode.compileCollecting(labelValue, location: "\(at).label", into: &issues)
                var icon: JsonUIBinding?
                switch a["icon"] {
                case nil, .null?: break
                case let .string(s)? where isIconName(s) || hasExpression(s):
                    icon = JsonUINode.compileCollecting(.string(s), location: "\(at).icon", into: &issues)
                default:
                    issues.append(JsonUIIssue(.invalidNavigation, at: "\(at).icon", "icon must be an icon name like 'share' or 'heart.fill'"))
                }
                var badge: JsonUIBinding?
                switch a["badge"] {
                case nil, .null?: break
                case .array?, .object?:
                    issues.append(JsonUIIssue(.invalidNavigation, at: "\(at).badge", JsonUIBadge.message))
                case let b?:
                    badge = JsonUINode.compileCollecting(b, location: "\(at).badge", into: &issues)
                }
                seen.append(id)
                let onTap = JsonUIActionList.parse(a["onTap"], location: "\(at).onTap", issues: &issues)
                actions.append(Action(id: id, label: label, icon: icon, badge: badge, onTap: onTap, index: i))
            }
        default:
            issues.append(JsonUIIssue(.invalidNavigation, at: "\(location).actions", "actions must be an array"))
        }
        let search = parseSearch(f["search"], location: "\(location).search", issues: &issues)
        return JsonUINavigation(
            title: title, bar: bar, back: back, barStyle: barStyle, appearance: appearance, titleDisplay: titleDisplay, actions: actions,
            search: search
        )
    }

    /// `search`（仕様 1.4 節）。無い・`null` なら `nil`。オブジェクトでない・`bind` が読めないときは報告して `nil`（検索欄を出さない）。
    /// `placeholder` は `title` と同じ形（配列・オブジェクトは報告して無し）。
    private static func parseSearch(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> Search? {
        guard let value, value != .null else { return nil }
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidNavigation, at: location, "search must be an object"))
            return nil
        }
        // `${}` は書けない（バーの検索欄は画面に 1 つで、組み立てる要が無い。式のまま読むとパスの綴りになってしまう）。
        guard let raw = f["bind"]?.stringValue, !hasExpression(raw), let bind = JsonPath(statePath: raw) else {
            issues.append(JsonUIIssue(.invalidNavigation, at: "\(location).bind", "search needs 'bind' (\(JsonPath.statePathExpectation), without ${})"))
            return nil
        }
        var placeholder: JsonUIBinding?
        switch f["placeholder"] {
        case nil, .null?: break
        case .array?, .object?:
            issues.append(JsonUIIssue(.invalidNavigation, at: "\(location).placeholder", "placeholder must be a string, number or bool"))
        case let v?:
            placeholder = JsonUINode.compileCollecting(v, location: "\(location).placeholder", into: &issues)
        }
        return Search(
            bind: JsonPath([JsonUIStore.stateScope] + bind.segments),
            placeholder: placeholder,
            onChange: JsonUIActionList.parse(f["onChange"], location: "\(location).onChange", issues: &issues),
            onSubmit: JsonUIActionList.parse(f["onSubmit"], location: "\(location).onSubmit", issues: &issues),
            onCancel: JsonUIActionList.parse(f["onCancel"], location: "\(location).onCancel", issues: &issues)
        )
    }

    private static func choice<T: RawRepresentable & CaseIterable>(
        _ value: JsonValue?, default fallback: T, at location: String, issues: inout [JsonUIIssue]
    ) -> T where T.RawValue == String {
        guard let value, value != .null else { return fallback }
        if let s = value.stringValue, let found = T.allCases.first(where: { $0.rawValue.unicodeScalars.elementsEqual(s.unicodeScalars) }) {
            return found
        }
        let names = T.allCases.map(\.rawValue).joined(separator: ", ")
        issues.append(JsonUIIssue(.invalidNavigation, at: location, "must be one of \(names)"))
        return fallback
    }

    /// 式を `scope` で評価して、バーに描く値にします。描き直すたびに呼んでよいが、評価の誤りはそのたびに報告します。
    ///
    /// `scope` は画面の本文と同じもの（`state`・`data`・`env` と、アプリの関数・文言の表）を渡す。
    /// 報告の場所は `navigation.…`（ドキュメントのルートの `navigation`）。
    ///
    /// - タイトル: 文字列・数値・bool は `${}` の埋め込みと同じ形。`null` はタイトル無し。配列・オブジェクトは報告してタイトル無し。
    /// - ボタンの文字: 同じ形。`null` は空文字。配列・オブジェクトは報告して空文字。
    /// - アイコン: アイコンの名前の形の文字列だけ。それ以外は報告してアイコン無し（文字で描く）。`null` は報告せずにアイコン無し。
    /// - バッジ: タブのバッジと同じ（``JsonUIAppDocument/resolve(in:report:)``）。`null`・`false`・空文字・1 未満の数・整数でない数は
    ///   出さない。`true` は印だけ（``JsonUINavigationBar/Item/badge`` が空文字）。1 以上の整数は数字（99 を超えたら `99+`）、文字列は
    ///   そのまま。配列・オブジェクトは報告して出さない。
    /// - 検索欄の文字: `bind` の値。文字列はそのまま、`null`・無いは空、数値・bool は `${}` の埋め込みと同じ形。配列・オブジェクトは
    ///   報告して空。案内の文字（`placeholder`）はタイトルと同じ形（`null` は空）。
    public func resolve(in scope: JsonUIScope, report: JsonUIIssueReporter? = nil) -> JsonUINavigationBar {
        var resolvedTitle: String?
        if let title {
            switch title.evaluate(in: scope, report: report) {
            case .null: break
            case .array, .object:
                report?(JsonUIIssue(.invalidNavigation, at: "navigation.title", "title must be a string, number or bool"))
            case let v: resolvedTitle = JsonUITemplate.embed(v)
            }
        }
        let items = actions.map { action -> JsonUINavigationBar.Item in
            let at = "navigation.actions.\(action.index)"
            let label: String
            switch action.label.evaluate(in: scope, report: report) {
            case .array, .object:
                report?(JsonUIIssue(.invalidNavigation, at: "\(at).label", "label must be a string, number or bool"))
                label = ""
            case let v: label = JsonUITemplate.embed(v)
            }
            var icon: String?
            if let binding = action.icon {
                switch binding.evaluate(in: scope, report: report) {
                case .null: break
                case let .string(s) where Self.isIconName(s): icon = s
                default:
                    report?(JsonUIIssue(.invalidNavigation, at: "\(at).icon", "icon must be an icon name like 'share' or 'heart.fill'"))
                }
            }
            let badge = action.badge.flatMap { binding in
                JsonUIBadge.text(binding.evaluate(in: scope, report: report)) {
                    report?(JsonUIIssue(.invalidNavigation, at: "\(at).badge", JsonUIBadge.message))
                }
            }
            return JsonUINavigationBar.Item(
                id: action.id, label: label, icon: icon, badge: badge, onTap: action.onTap, onTapLocation: "\(at).onTap"
            )
        }
        return JsonUINavigationBar(
            title: resolvedTitle, bar: bar, back: back, barStyle: barStyle, appearance: appearance, titleDisplay: titleDisplay, items: items,
            search: search.map { resolveSearch($0, in: scope, report: report) }
        )
    }

    private func resolveSearch(_ search: Search, in scope: JsonUIScope, report: JsonUIIssueReporter?) -> JsonUINavigationBar.Search {
        let at = JsonUINavigationBar.Search.location
        let text: String
        if let shown = JsonUINavigationBar.Search.text(of: JsonValue.object(scope.values).value(at: search.bind) ?? .null) {
            text = shown
        } else {
            report?(JsonUIIssue(.invalidNavigation, at: "\(at).bind", "a search field shows a string, number or bool"))
            text = ""
        }
        var placeholder = ""
        if let binding = search.placeholder {
            switch binding.evaluate(in: scope, report: report) {
            case .null: break
            case .array, .object:
                report?(JsonUIIssue(.invalidNavigation, at: "\(at).placeholder", "placeholder must be a string, number or bool"))
            case let v: placeholder = JsonUITemplate.embed(v)
            }
        }
        return JsonUINavigationBar.Search(
            bind: search.bind, text: text, placeholder: placeholder, onChange: search.onChange, onSubmit: search.onSubmit, onCancel: search.onCancel
        )
    }
}

/// ``JsonUINavigation`` の式を評価した、バーに描く値。Kotlin の `JsonUINavigationBar` と同じ。
public struct JsonUINavigationBar: Sendable, Hashable {
    /// バーの右側のボタン。
    public struct Item: Sendable, Hashable {
        /// 同じ画面の中で一意の名前。
        public let id: String
        /// ボタンの文字。アイコンで描くときは読み上げに使う。
        public let label: String
        /// アイコンの名前（`share`・`heart.fill`）。`nil` なら文字で描く。
        public let icon: String?
        /// バッジ。`nil` は出さない、空文字は印（点）だけ、それ以外はその文字（タブの ``JsonUIAppTab/badge`` と同じ）。
        public let badge: String?
        /// 押したときに実行するアクション列。
        public let onTap: JsonUIActionList
        /// ``onTap`` の場所（`navigation.actions.<元の添字>.onTap`）。`JsonUIActionRunner` に渡すと、実行時の報告がパースと同じ場所になる。
        public let onTapLocation: String

        init(
            id: String, label: String, icon: String? = nil, badge: String? = nil, onTap: JsonUIActionList = .empty, onTapLocation: String = ""
        ) {
            self.id = id
            self.label = label
            self.icon = icon
            self.badge = badge
            self.onTap = onTap
            self.onTapLocation = onTapLocation
        }
    }

    /// 画面のタイトル。`nil` なら出さない。
    public let title: String?
    public let bar: JsonUINavigation.Bar
    public let back: JsonUINavigation.Back
    /// バーの背景の出し方（`automatic` は OS・アプリの既定）。
    public let barStyle: JsonUINavigation.BarStyle
    /// この画面を出している間の見た目（`light`・`dark`。`system` なら固定しない）。中の既定の色・バー・状態バーの文字を
    /// この見た目にする（仕様 1.4 節）。
    public let appearance: JsonUIAppearance
    /// タイトルの出し方（既定は `inline`）。
    public let titleDisplay: JsonUINavigation.TitleDisplay
    public let items: [Item]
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
        public let onChange: JsonUIActionList
        /// キーボードの確定キー（検索）で実行するアクション列。
        public let onSubmit: JsonUIActionList
        /// 打ち消し（iOS のキャンセル、Android の ←）で、欄を空にした後に実行するアクション列。
        public let onCancel: JsonUIActionList

        init(
            bind: JsonPath, text: String = "", placeholder: String = "",
            onChange: JsonUIActionList = .empty, onSubmit: JsonUIActionList = .empty, onCancel: JsonUIActionList = .empty
        ) {
            self.bind = bind
            self.text = text
            self.placeholder = placeholder
            self.onChange = onChange
            self.onSubmit = onSubmit
            self.onCancel = onCancel
        }

        /// `bind` の値から欄の文字を作ります。文字列はそのまま、`null` は空、数値・bool は `${}` の埋め込みと同じ形。
        /// 配列・オブジェクトは `nil`（``JsonUINavigation/resolve(in:report:)`` は報告して空にする）。
        public static func text(of value: JsonValue) -> String? {
            switch value {
            case .null: return ""
            case let .string(s): return s
            case .array, .object: return nil
            default: return JsonUITemplate.embed(value)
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
    /// （`barStyle` によらない。iOS は `JsonUIView` が切る）。
    public var paintsStatusBarBand: Bool {
        bar == .hidden && barStyle != .transparent && barStyle != .scrollEdge
    }

    init(
        title: String? = nil, bar: JsonUINavigation.Bar = .visible, back: JsonUINavigation.Back = .auto,
        barStyle: JsonUINavigation.BarStyle = .automatic, appearance: JsonUIAppearance = .system,
        titleDisplay: JsonUINavigation.TitleDisplay = .inline, items: [Item] = [], search: Search? = nil
    ) {
        self.title = title
        self.bar = bar
        self.back = back
        self.barStyle = barStyle
        self.appearance = appearance
        self.titleDisplay = titleDisplay
        self.items = items
        self.search = search
    }
}

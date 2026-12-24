import Foundation

/// アプリの骨格のドキュメント（仕様 18 節）。下のタブの並び・名前・アイコン・各タブの最初の画面・バッジを、画面ドキュメントとは
/// 別の JSON で決める（アプリを出し直さずにタブを変えるため）。
///
/// ```json
/// { "version": 1, "initialTab": "home", "tabs": [
///   { "id": "home", "label": "ホーム", "icon": "house", "route": "home" },
///   { "id": "inbox", "label": "通知", "icon": "bell", "route": "inbox", "badge": "${env.unread}" } ] }
/// ```
///
/// 描くのはレンダラのタブの入れ物（SwiftUI の `SduiTabHost`、Compose の `SduiTabHost`）。ここでは JSON を読み、
/// ラベルとバッジの式を評価した値（``SduiAppTab``）を出すだけにする。Kotlin の `SduiAppDocument` と同じ。
public struct SduiAppDocument: Sendable, Hashable {
    /// 読めるスキーマの版。
    public static let supportedVersion = 1
    /// タブの数の上限（iOS の `TabView` が「その他」にまとめずに並べられる数、Material のナビゲーションバーの推奨の上限）。
    public static let maxTabs = 5

    /// 1 つのタブ（評価する前）。
    public struct Tab: Sendable, Hashable {
        /// アプリの中で一意の名前。
        public let id: String
        let label: SduiBinding
        /// アイコンの名前（`house`・`bell`）。`nil` なら文字だけ。
        public let icon: String?
        /// 選んでいるときのアイコンの名前。`nil` ならレンダラが決める（`icon` + `.fill` が組み込みにあればそれ、無ければ `icon`）。
        public let selectedIcon: String?
        /// アイコンの画像（`iconImage`）。`nil` なら名前の絵だけ。
        public let iconImage: SduiAppIconImage?
        /// タブの最初の画面の `route`。
        public let route: String
        /// 最初の画面の `params`（無ければ `null`）。
        public let params: JsonValue
        let badge: SduiBinding?
        /// 元の JSON の添字（報告の場所に使う）。
        let index: Int
    }

    /// 読んだ版。
    public let version: Int
    /// タブ（1 つ以上、``maxTabs`` まで）。
    public let tabs: [Tab]
    /// 最初に選ぶタブの添字。
    public let initialTab: Int
    /// アプリ全体の見た目（タブのバーと画面。仕様 18 節）。`nil` ならテーマの `appearance` に従う。
    public let appearance: SduiAppearance?
    /// アプリが使うテーマの名前（仕様 18 節）。`nil` ならホストの既定のテーマ。ライブラリはテーマを取りに行かない（取って `sduiTheme` に渡すのはアプリ）。
    public let theme: String?
    /// 下のタブのバーの色（仕様 18 節）。`nil` なら OS の既定。
    public let tabBar: SduiAppTabBar?
    /// タブを切り替えるときの動き（仕様 18 節）。書いていなければ ``SduiAppTabTransition/standard``。
    public let tabTransition: SduiAppTabTransition
    /// 上のバー（画面のタイトルのバー）の色（仕様 18 節）。`nil` なら OS の既定。
    public let navigationBar: SduiAppNavigationBar?
    /// URL から開く画面の対応表（仕様 18.2 節）。書いていなければ ``SduiDeepLinks/empty``。読んだときの報告は ``issues`` に入る。
    public let links: SduiDeepLinks
    /// パースの途中で見つかった問題。
    public let issues: [SduiIssue]

    /// JSON のバイト列からパースします。JSON として不正・ルートがオブジェクトでない・使えるタブが 1 つも無いときだけエラーになります。
    public static func parse(_ data: Data) throws -> SduiAppDocument {
        try parse(JsonValue.parse(data))
    }

    public static func parse(_ string: String) throws -> SduiAppDocument {
        try parse(Data(string.utf8))
    }

    public static func parse(_ json: JsonValue) throws -> SduiAppDocument {
        guard case let .object(root) = json else { throw SduiAppDocumentError.rootIsNotAnObject }
        var issues: [SduiIssue] = []
        for key in root.keys.sorted(by: JsonValue.utf16Less) where !rootKeys.contains(key) {
            issues.append(SduiIssue(.invalidApp, at: key, "unknown key '\(key)'"))
        }
        // 報告はキーの順（version → tabs → … → tabTransition）に並ぶ。
        let version = parseVersion(root["version"], issues: &issues)
        let tabs = parseTabs(root["tabs"], issues: &issues)
        let initial = parseInitialTab(root["initialTab"], tabs: tabs, issues: &issues)
        let appearance = parseAppearance(root["appearance"], issues: &issues)
        let theme = parseTheme(root["theme"], issues: &issues)
        let tabBar = parseTabBar(root["tabBar"], issues: &issues)
        let navigationBar = parseNavigationBar(root["navigationBar"], issues: &issues)
        let tabTransition = parseTabTransition(root["tabTransition"], issues: &issues)
        let links = SduiDeepLinks.parse(root["links"], issues: &issues)
        guard !tabs.isEmpty else { throw SduiAppDocumentError.noTabs(issues: issues) }
        return SduiAppDocument(
            version: version, tabs: tabs, initialTab: initial, appearance: appearance, theme: theme, tabBar: tabBar,
            tabTransition: tabTransition, navigationBar: navigationBar, links: SduiDeepLinks(links: links, issues: []), issues: issues
        )
    }

    /// `version`。無い・`null` なら読める版。1〜1,000,000 の整数でなければ報告して読める版。読める版より新しければ報告する。
    private static func parseVersion(_ value: JsonValue?, issues: inout [SduiIssue]) -> Int {
        guard let value, value != .null else { return supportedVersion }
        guard let n = value.numberValue, n == n.rounded(), n >= 1, n <= 1_000_000 else {
            issues.append(SduiIssue(.invalidVersion, at: "version", "version must be a positive integer"))
            return supportedVersion
        }
        let version = Int(n)
        if version > supportedVersion {
            issues.append(SduiIssue(.unsupportedVersion, at: "version", "version \(version) is newer than \(supportedVersion)"))
        }
        return version
    }

    /// `tabs`。読めないタブと、``maxTabs`` を超えた分は報告して読み飛ばす。
    private static func parseTabs(_ value: JsonValue?, issues: inout [SduiIssue]) -> [Tab] {
        switch value {
        case let .array(items)?:
            var tabs: [Tab] = []
            var seen: [String] = []
            for (i, item) in items.enumerated() {
                guard let tab = parseTab(item, index: i, seen: &seen, issues: &issues) else { continue }
                // 上限を超えた分は読み飛ばす（形の誤りは上限より先に、その場所に報告する）。
                if tabs.count >= maxTabs {
                    issues.append(SduiIssue(.invalidApp, at: "tabs.\(i)", "an app can have at most \(maxTabs) tabs"))
                    continue
                }
                tabs.append(tab)
                seen.append(tab.id)
            }
            return tabs
        case nil, .null?:
            issues.append(SduiIssue(.invalidApp, at: "tabs", "an app needs 'tabs'"))
        default:
            issues.append(SduiIssue(.invalidApp, at: "tabs", "tabs must be an array"))
        }
        return []
    }

    /// `initialTab`（タブの id）の添字。無い・読めない・その id のタブが無いなら最初のタブ（読めない・無いときは報告する）。
    private static func parseInitialTab(_ value: JsonValue?, tabs: [Tab], issues: inout [SduiIssue]) -> Int {
        switch value {
        case nil, .null?:
            return 0
        case let .string(id)?:
            if let i = tabs.firstIndex(where: { sameText($0.id, id) }) { return i }
            issues.append(SduiIssue(.invalidApp, at: "initialTab", "no tab has the id '\(id)'"))
        default:
            issues.append(SduiIssue(.invalidApp, at: "initialTab", "initialTab must be a tab id"))
        }
        return 0
    }

    /// `appearance`。無い・`null`・知らない値なら `nil`（知らない値は報告する）。
    private static func parseAppearance(_ value: JsonValue?, issues: inout [SduiIssue]) -> SduiAppearance? {
        switch value {
        case nil, .null?:
            return nil
        case let .string(s)? where SduiAppearance.allCases.contains(where: { sameText($0.rawValue, s) }):
            return SduiAppearance.allCases.first { sameText($0.rawValue, s) }
        default:
            issues.append(SduiIssue(.invalidApp, at: "appearance", "appearance must be one of system, light, dark"))
            return nil
        }
    }

    /// `theme`。無い・`null` なら `nil`。空でない文字列でなければ報告して `nil`。
    private static func parseTheme(_ value: JsonValue?, issues: inout [SduiIssue]) -> String? {
        switch value {
        case nil, .null?:
            return nil
        case let .string(name)? where !name.isEmpty:
            return name
        default:
            issues.append(SduiIssue(.invalidApp, at: "theme", "theme must be a non-empty theme name"))
            return nil
        }
    }

    /// `tabBar`。色が 1 つも読めなければ `nil`（OS の既定）。
    private static func parseTabBar(_ value: JsonValue?, issues: inout [SduiIssue]) -> SduiAppTabBar? {
        guard let bar = barObject(value, prefix: "tabBar", keys: tabBarKeys, issues: &issues) else { return nil }
        let tint = barColor(bar, prefix: "tabBar", key: "tint", issues: &issues)
        let background = barColor(bar, prefix: "tabBar", key: "background", issues: &issues)
        guard tint.color != nil || tint.token != nil || background.color != nil || background.token != nil else { return nil }
        return SduiAppTabBar(tint: tint.color, background: background.color, tintToken: tint.token, backgroundToken: background.token)
    }

    /// `navigationBar`。色が読めなければ `nil`（OS の既定）。
    private static func parseNavigationBar(_ value: JsonValue?, issues: inout [SduiIssue]) -> SduiAppNavigationBar? {
        guard let bar = barObject(value, prefix: "navigationBar", keys: navigationBarKeys, issues: &issues) else { return nil }
        let background = barColor(bar, prefix: "navigationBar", key: "background", issues: &issues)
        let tint = barColor(bar, prefix: "navigationBar", key: "tint", issues: &issues)
        let title = barColor(bar, prefix: "navigationBar", key: "title", issues: &issues)
        let parts = [background, tint, title]
        guard parts.contains(where: { $0.color != nil || $0.token != nil }) else { return nil }
        return SduiAppNavigationBar(
            background: background.color, tint: tint.color, title: title.color,
            backgroundToken: background.token, tintToken: tint.token, titleToken: title.token
        )
    }

    /// バーの設定のオブジェクト（無い・`null` なら `nil`、オブジェクトでなければ報告して `nil`）。知らないキーは報告する。
    private static func barObject(
        _ value: JsonValue?, prefix: String, keys: Set<String>, issues: inout [SduiIssue]
    ) -> [String: JsonValue]? {
        switch value {
        case nil, .null?:
            return nil
        case let .object(bar)?:
            for key in bar.keys.sorted(by: JsonValue.utf16Less) where !keys.contains(key) {
                issues.append(SduiIssue(.invalidApp, at: "\(prefix).\(key)", "unknown key '\(key)'"))
            }
            return bar
        default:
            issues.append(SduiIssue(.invalidApp, at: prefix, "\(prefix) must be an object"))
            return nil
        }
    }

    /// バーの色: 色か、テーマの `@color/<名前>`（名前を残し、描くときにテーマで引く）。読めなければ報告して両方 `nil`。
    private static func barColor(
        _ bar: [String: JsonValue], prefix: String, key: String, issues: inout [SduiIssue]
    ) -> (color: SduiColor?, token: String?) {
        switch bar[key] {
        case nil, .null?:
            return (nil, nil)
        case let value? where SduiToken.parse(value)?.group == .color:
            return (nil, SduiToken.parse(value)?.name)
        case let .string(s)?:
            if let c = SduiColor.parse(s) { return (c, nil) }
        default:
            break
        }
        issues.append(SduiIssue(.invalidApp, at: "\(prefix).\(key)", "\(key) must be a color like #RRGGBB or a @color/ token"))
        return (nil, nil)
    }

    /// `tabTransition`。無い・`null` なら標準。
    private static func parseTabTransition(_ value: JsonValue?, issues: inout [SduiIssue]) -> SduiAppTabTransition {
        switch value {
        case nil, .null?:
            return .standard
        case let .string(s)? where SduiAppTabTransition.allCases.contains(where: { sameText($0.rawValue, s) }):
            return SduiAppTabTransition.allCases.first { sameText($0.rawValue, s) } ?? .standard
        default:
            // 知らない値は、新しい版で増える動きを古いアプリが OS の標準で出せるように、標準にする。
            issues.append(SduiIssue(.invalidApp, at: "tabTransition", "tabTransition must be one of standard, none"))
            return .standard
        }
    }

    private static let rootKeys: Set<String> = ["version", "tabs", "initialTab", "appearance", "theme", "tabBar", "navigationBar", "tabTransition", "links"]
    private static let tabBarKeys: Set<String> = ["tint", "background"]
    private static let navigationBarKeys: Set<String> = ["background", "tint", "title"]
    private static let tabKeys: Set<String> = ["id", "label", "icon", "selectedIcon", "iconImage", "route", "params", "badge"]

    private static func parseTab(_ item: JsonValue, index: Int, seen: inout [String], issues: inout [SduiIssue]) -> Tab? {
        let at = "tabs.\(index)"
        func invalid(_ location: String, _ message: String) {
            issues.append(SduiIssue(.invalidApp, at: location, message))
        }
        guard case let .object(f) = item else {
            invalid(at, "a tab must be an object")
            return nil
        }
        for key in f.keys.sorted(by: JsonValue.utf16Less) where !tabKeys.contains(key) {
            invalid("\(at).\(key)", "unknown key '\(key)'")
        }
        guard case let .string(id)? = f["id"], !id.isEmpty else {
            invalid("\(at).id", "a tab needs a non-empty string 'id'")
            return nil
        }
        guard let l = f["label"], l.isScalarLabel else {
            invalid("\(at).label", "a tab needs a 'label' (string, number or bool)")
            return nil
        }
        guard case let .string(route)? = f["route"], !route.isEmpty else {
            invalid("\(at).route", "a tab needs a non-empty string 'route'")
            return nil
        }
        // 同じ id は先のものを使う（正規化せず、UTF-16 の並びで比べる）。
        if seen.contains(where: { sameText($0, id) }) {
            invalid("\(at).id", "duplicate tab id '\(id)'")
            return nil
        }
        let icon = parseIcon(f["icon"], at: "\(at).icon", issues: &issues)
        let selectedIcon = parseIcon(f["selectedIcon"], at: "\(at).selectedIcon", issues: &issues)
        let iconImage = parseIconImage(f["iconImage"], at: "\(at).iconImage", issues: &issues)
        var badge: SduiBinding?
        switch f["badge"] {
        case nil, .null?:
            break
        case let b? where b.isScalarLabel:
            badge = SduiNode.compileCollecting(b, location: "\(at).badge", into: &issues)
        default:
            invalid("\(at).badge", SduiBadge.message)
        }
        let label = SduiNode.compileCollecting(l, location: "\(at).label", into: &issues)
        return Tab(
            id: id, label: label, icon: icon, selectedIcon: selectedIcon, iconImage: iconImage, route: route,
            params: f["params"] ?? .null, badge: badge, index: index
        )
    }

    private static func parseIcon(_ value: JsonValue?, at location: String, issues: inout [SduiIssue]) -> String? {
        switch value {
        case nil, .null?:
            return nil
        case let .string(s)? where SduiNavigation.isIconName(s):
            return s
        default:
            issues.append(SduiIssue(.invalidApp, at: location, "icon must be an icon name like 'house' or 'bell.fill'"))
            return nil
        }
    }

    private static let iconImageKeys: Set<String> = ["url", "selectedUrl"]

    /// `iconImage`。無い・`null` なら `nil`。形が違う・`url` が読めないときは報告して `nil`（名前の絵で描く）。
    private static func parseIconImage(_ value: JsonValue?, at location: String, issues: inout [SduiIssue]) -> SduiAppIconImage? {
        switch value {
        case nil, .null?:
            return nil
        case let .object(f)?:
            for key in f.keys.sorted(by: JsonValue.utf16Less) where !iconImageKeys.contains(key) {
                issues.append(SduiIssue(.invalidApp, at: "\(location).\(key)", "unknown key '\(key)'"))
            }
            guard case let .string(url)? = f["url"], !url.isEmpty else {
                issues.append(SduiIssue(.invalidApp, at: "\(location).url", "iconImage needs a non-empty string 'url'"))
                return nil
            }
            switch f["selectedUrl"] {
            case nil, .null?:
                return SduiAppIconImage(url: url)
            case let .string(selected)? where !selected.isEmpty:
                return SduiAppIconImage(url: url, selectedUrl: selected)
            default:
                issues.append(SduiIssue(.invalidApp, at: "\(location).selectedUrl", "selectedUrl must be a non-empty string"))
                return SduiAppIconImage(url: url)
            }
        default:
            issues.append(SduiIssue(.invalidApp, at: location, "iconImage must be an object with 'url'"))
            return nil
        }
    }

    /// `route` がタブの最初の画面の `route` であるタブの添字（いくつもあれば先のもの）。無ければ `nil`。
    public func tabIndex(forRoot route: String) -> Int? {
        tabs.firstIndex { sameText($0.route, route) }
    }

    /// ラベルとバッジの式を `scope` で評価して、描く値にします。描き直すたびに呼んでよいが、評価の誤りはそのたびに報告します。
    ///
    /// `scope` にはアプリの `env`（未読の件数など）と、アプリの関数・文言の表を入れる（画面の `state` は無い）。
    /// 報告の場所は `tabs.<元の添字>.label`・`tabs.<元の添字>.badge`。
    ///
    /// - ラベル: 文字列・数値・bool は `${}` の埋め込みと同じ形。`null` は空文字。配列・オブジェクトは報告して空文字。
    /// - バッジ: `null`・`false`・空文字・1 未満の数・整数でない数は出さない。`true` は印だけ（``SduiAppTab/badge`` が空文字）。
    ///   1 以上の整数は数字（99 を超えたら `99+`）、文字列はそのまま。配列・オブジェクトは報告して出さない。
    public func resolve(in scope: SduiScope, report: SduiIssueReporter? = nil) -> [SduiAppTab] {
        tabs.map { tab in
            let at = "tabs.\(tab.index)"
            let label = Self.labelText(tab.label.evaluate(in: scope, report: report), at: at, report: report)
            let badge = tab.badge.flatMap { Self.badgeText($0.evaluate(in: scope, report: report), at: at, report: report) }
            return SduiAppTab(
                id: tab.id, label: label, icon: tab.icon, selectedIcon: tab.selectedIcon,
                iconImage: tab.iconImage, route: tab.route, params: tab.params, badge: badge, location: at
            )
        }
    }

    /// 評価したラベルの値を描く文字にする。配列・オブジェクトは報告して空文字。
    private static func labelText(_ value: JsonValue, at: String, report: SduiIssueReporter?) -> String {
        switch value {
        case .array, .object:
            report?(SduiIssue(.invalidApp, at: "\(at).label", "label must be a string, number or bool"))
            return ""
        default:
            return SduiTemplate.embed(value)
        }
    }

    /// 評価したバッジの値を描く文字にする（`nil` は出さない、空文字は印だけ）。配列・オブジェクトは報告して出さない。
    private static func badgeText(_ value: JsonValue, at: String, report: SduiIssueReporter?) -> String? {
        SduiBadge.text(value) {
            report?(SduiIssue(.invalidApp, at: "\(at).badge", SduiBadge.message))
        }
    }
}

/// ``SduiAppDocument`` のタブの式を評価した、描く値。Kotlin の `SduiAppTab` と同じ。
public struct SduiAppTab: Sendable, Hashable, Identifiable {
    /// アプリの中で一意の名前。
    public let id: String
    /// タブの名前。アイコンで描くときも読み上げに使う。
    public let label: String
    /// アイコンの名前。`nil` なら文字だけ。
    public let icon: String?
    /// 選んでいるときのアイコンの名前（書いていなければ `nil`）。
    public let selectedIcon: String?
    /// アイコンの画像（書いていなければ `nil`）。
    public let iconImage: SduiAppIconImage?
    /// タブの最初の画面の `route`。
    public let route: String
    /// 最初の画面の `params`。
    public let params: JsonValue
    /// バッジ。`nil` は出さない、空文字は印（点）だけ、それ以外はその文字。
    public let badge: String?
    /// 骨格の中の場所（`tabs.<元の添字>`）。画像を取れなかったときの報告に使う。
    public let location: String

    /// 描く画像の URL（仕様 18 節）。選んでいるときは `selectedUrl`、無い・まだ読めていないなら `url`。選んでいないときは `url`。
    /// 読めている画像が無ければ `nil`（``iconName(selected:exists:)`` の絵で描く）。`loaded` は、その URL の画像を読めているか。
    public func iconImageUrl(selected: Bool, loaded: (String) -> Bool) -> String? {
        guard let iconImage else { return nil }
        if selected, let url = iconImage.selectedUrl, loaded(url) { return url }
        return loaded(iconImage.url) ? iconImage.url : nil
    }

    /// 描くアイコンの名前（仕様 18 節）。選んでいるときは `selectedIcon`、無ければ `icon` + `.fill`（`exists` がその絵を
    /// 持つと言えば）、無ければ `icon`。選んでいないときは `icon`。`nil` なら文字だけ。
    /// `exists` は、アプリが登録した絵か組み込みにその名前があるか。
    public func iconName(selected: Bool, exists: (String) -> Bool) -> String? {
        guard selected else { return icon }
        if let selectedIcon { return selectedIcon }
        guard let icon else { return nil }
        let filled = icon + ".fill"
        return exists(filled) ? filled : icon
    }
}

/// 下のタブのアイコンの画像（仕様 18 節の `iconImage`）。絵の形だけを使い、名前のアイコンと同じ色で塗る。Kotlin の `SduiAppIconImage` と同じ。
public struct SduiAppIconImage: Sendable, Hashable {
    /// 画像の URL。
    public let url: String
    /// 選んでいるときの画像の URL。`nil` なら `url`。
    public let selectedUrl: String?

    public init(url: String, selectedUrl: String? = nil) {
        self.url = url
        self.selectedUrl = selectedUrl
    }

    /// 取る画像の URL（同じものは 1 つにまとめる）。
    public var urls: [String] {
        guard let selectedUrl, !sameText(selectedUrl, url) else { return [url] }
        return [url, selectedUrl]
    }
}

/// タブを切り替えるときの動き（仕様 18 節）。Kotlin の `SduiAppTabTransition` と同じ。
public enum SduiAppTabTransition: String, Sendable, Hashable, CaseIterable {
    /// その OS の標準（既定）。iOS は `TabView` の標準どおり、すぐ切り替える。Android は Material の「フェードスルー」
    /// （前の画面が薄れて消えてから、次の画面が少し小さい所から浮かび上がる）。
    case standard
    /// 動かさず、すぐ切り替える。
    case none
}

public enum SduiAppDocumentError: Error, Sendable, Equatable {
    /// ルートが JSON のオブジェクトでない。
    case rootIsNotAnObject
    /// 使えるタブが 1 つも無い。`issues` はそれまでに見つかった問題（どのタブがなぜ読めなかったか）。
    case noTabs(issues: [SduiIssue])
}

/// 文字列を正規化せずに比べる（Swift の `==` は正規等価で比べるので、NFD の「か + U+3099」と「が」が同じになってしまう）。
func sameText(_ a: String, _ b: String) -> Bool {
    a.unicodeScalars.elementsEqual(b.unicodeScalars)
}

private extension JsonValue {
    /// ラベルに書ける値（文字列・数値・bool）。
    var isScalarLabel: Bool {
        switch self {
        case .string, .number, .bool: true
        default: false
        }
    }
}

/// 下のタブのバーの色（仕様 18 節）。どちらも `nil` なら OS の既定（iOS の `TabView`、Android の Material 3 の `NavigationBar`）。
/// 色はテーマの `@color/<名前>` でも書ける。そのときは名前を `tintToken`・`backgroundToken` に残し、描くときに
/// `resolved(theme:scheme:report:)` でテーマから引く。Kotlin の `SduiAppTabBar` と同じ。
public struct SduiAppTabBar: Sendable, Hashable {
    /// 選んでいるタブのアイコンと文字の色。
    public var tint: SduiColor?
    /// バーの背景の色。
    public var background: SduiColor?
    /// `tint` を `@color/<名前>` で書いたときの名前（そのとき `tint` は `nil`）。
    public var tintToken: String?
    /// `background` を `@color/<名前>` で書いたときの名前（そのとき `background` は `nil`）。
    public var backgroundToken: String?

    public init(tint: SduiColor? = nil, background: SduiColor? = nil, tintToken: String? = nil, backgroundToken: String? = nil) {
        self.tint = tint
        self.background = background
        self.tintToken = tintToken
        self.backgroundToken = backgroundToken
    }

    /// テーマの色を引いた、描く色（トークンは無くなる）。`theme` の `scheme` の見た目の色（ダークなら `darkColors` が勝つ。
    /// 仕様 15.3 節）で引く。テーマが無い・その名前の色が無ければ、その色は `nil`（OS の既定）にして、
    /// `invalidApp@tabBar.<キー>` を `report` に流す。
    public func resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = nil) -> SduiAppTabBar {
        guard tintToken != nil || backgroundToken != nil else { return self }
        let colors = theme?.resolved(for: scheme).colors ?? [:]
        func look(_ token: String?, _ literal: SduiColor?, _ key: String) -> SduiColor? {
            guard let token else { return literal }
            if let color = colors.exactValue(forKey: token) { return color }
            report?(SduiIssue(.invalidApp, at: "tabBar.\(key)", "@color/\(token) is not in the theme"))
            return nil
        }
        return SduiAppTabBar(tint: look(tintToken, tint, "tint"), background: look(backgroundToken, background, "background"))
    }
}

/// 上のバー（画面のタイトルのバー。iOS の `NavigationStack` のバー、Android の Material 3 の `TopAppBar`）の色（仕様 18 節）。
/// `nil` なら OS の既定。色はテーマの `@color/<名前>` でも書ける。そのときは名前を `backgroundToken`・`tintToken`・`titleToken` に
/// 残し、描くときに `resolved(theme:scheme:report:)` でテーマから引く。`tint` はバーのボタン（戻る・閉じる・`actions`）の色、`title` は
/// 題の文字の色で、書かなければ見た目の向き（ライト・ダーク）に合った OS の色。iOS は `tint` をバーにだけ掛け、画面の中のボタンには
/// 伝えない。Kotlin の `SduiAppNavigationBar` と同じ。
public struct SduiAppNavigationBar: Sendable, Hashable {
    /// バーの背景の色。
    public var background: SduiColor?
    /// `background` を `@color/<名前>` で書いたときの名前（そのとき `background` は `nil`）。
    public var backgroundToken: String?
    /// バーのボタン（戻る・閉じる・`actions`）の色。
    public var tint: SduiColor?
    /// `tint` を `@color/<名前>` で書いたときの名前（そのとき `tint` は `nil`）。
    public var tintToken: String?
    /// 題の文字の色。
    public var title: SduiColor?
    /// `title` を `@color/<名前>` で書いたときの名前（そのとき `title` は `nil`）。
    public var titleToken: String?

    public init(
        background: SduiColor? = nil, tint: SduiColor? = nil, title: SduiColor? = nil,
        backgroundToken: String? = nil, tintToken: String? = nil, titleToken: String? = nil
    ) {
        self.background = background
        self.backgroundToken = backgroundToken
        self.tint = tint
        self.tintToken = tintToken
        self.title = title
        self.titleToken = titleToken
    }

    /// テーマの色を引いた、描く色（トークンは無くなる）。引き方は `SduiAppTabBar.resolved(theme:scheme:report:)` と同じ。
    /// その名前の色が無ければその色は `nil`（OS の既定）にして、`invalidApp@navigationBar.<キー>` を `report` に流す。
    public func resolved(theme: SduiTheme?, scheme: SduiColorScheme, report: SduiIssueReporter? = nil) -> SduiAppNavigationBar {
        guard backgroundToken != nil || tintToken != nil || titleToken != nil else { return self }
        let colors = theme?.resolved(for: scheme).colors
        func look(_ token: String?, _ color: SduiColor?, _ key: String) -> SduiColor? {
            guard let token else { return color }
            let found = colors?.exactValue(forKey: token)
            if found == nil {
                report?(SduiIssue(.invalidApp, at: "navigationBar.\(key)", "@color/\(token) is not in the theme"))
            }
            return found
        }
        return SduiAppNavigationBar(
            background: look(backgroundToken, background, "background"),
            tint: look(tintToken, tint, "tint"),
            title: look(titleToken, title, "title")
        )
    }
}

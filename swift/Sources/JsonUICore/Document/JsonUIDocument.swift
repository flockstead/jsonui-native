import Foundation

/// 画面ドキュメント（スキーマ v1 のルート）。
///
/// ```json
/// { "version": 1, "state": {…}, "data": {…}, "actions": {…}, "navigation": {…}, "components": {…}, "body": { "type": "column", … } }
/// ```
///
/// `components` の部品（仕様 1.6 節）は、パースのときに使う場所へ展開します（展開したノードは ``JsonUINode/componentArgs`` を持つ）。
///
/// ノード単体の JSON（`{"type": "column", …}`）も、`body` だけを持つドキュメントとして読みます。
public struct JsonUIDocument: Sendable {
    /// このライブラリが読めるスキーマの版。
    public static let supportedVersion = 1

    public internal(set) var version: Int
    /// `state` の初期値（オブジェクト）。
    public internal(set) var state: JsonValue
    /// 画面のルートで宣言したデータソース。
    public internal(set) var data: [String: JsonUIDataSource]
    /// 名前付きアクション（`call` で呼ぶ）。
    public internal(set) var actions: [String: JsonUIActionList]
    public internal(set) var body: JsonUINode
    /// 画面のタイトルとナビゲーションバー（1.4 節）。書いていなければ `nil`。
    public internal(set) var navigation: JsonUINavigation? = nil
    /// パースの途中で見つかった問題。描画はこれがあっても続けられます。
    public internal(set) var issues: [JsonUIIssue]
    /// 式が `env.now`（今の時刻）を読むか（`JsonUINowClock.reads`）。読む画面だけ、レンダラが `env.now` を進めて描き直す。
    public internal(set) var readsNow = false

    /// JSON のバイト列からパースします。JSON として不正、またはルートが読めない形のときだけエラーになります。
    public static func parse(_ data: Data) throws -> JsonUIDocument {
        try parse(data, componentLibrary: .empty)
    }

    public static func parse(_ string: String) throws -> JsonUIDocument {
        try parse(Data(string.utf8))
    }

    public static func parse(_ json: JsonValue) throws -> JsonUIDocument {
        try parse(json, componentLibrary: .empty)
    }

    /// 部品の束（``JsonUIComponentLibrary``。画面とは別に配った部品）を使ってパースします。画面の `components` に無い名前の
    /// `@component/名前` は、束の部品を展開します（仕様 1.6 節）。
    public static func parse(_ data: Data, componentLibrary library: JsonUIComponentLibrary) throws -> JsonUIDocument {
        // 読んだ JSON の値も大きいスタックのスレッドで作って捨てる（深い値を手放す再帰も、小さいスタックでは落ちうる）。
        try JsonUIDeepStack.runThrowing(deep: true) { try parseOnThisThread(JsonParser.parse(Array(data)), library: library) }
    }

    /// JSON の文字列から、部品の束を使ってパースします。
    public static func parse(_ string: String, componentLibrary library: JsonUIComponentLibrary) throws -> JsonUIDocument {
        try parse(Data(string.utf8), componentLibrary: library)
    }

    /// 読んだ JSON の値から、部品の束を使ってパースします。
    public static func parse(_ json: JsonValue, componentLibrary library: JsonUIComponentLibrary) throws -> JsonUIDocument {
        // 部品の木・式・バインディングを再帰で読むので、いつも大きいスタックのスレッドで読む（入れ子が上限の内側でも、
        // 小さいスタックのスレッドで落ちた。#449）。画面を読むのは画面を開くときだけなので、スレッドを作る手間は小さい。
        try JsonUIDeepStack.runThrowing(deep: true) { try parseOnThisThread(json, library: library) }
    }

    private static func parseOnThisThread(_ json: JsonValue, library: JsonUIComponentLibrary) throws -> JsonUIDocument {
        guard case let .object(root) = json else {
            throw JsonUIDocumentError.rootIsNotAnObject
        }
        // ノード単体（旧形式）: ルートに type があり body が無い。
        if root["body"] == nil, root["type"] != nil {
            return try parseSingleNode(json, library: library)
        }

        var issues: [JsonUIIssue] = []
        let version = parseVersion(root["version"], issues: &issues)
        let state = parseState(root["state"], issues: &issues)
        let data = JsonUIDataSource.parseTable(root["data"], location: "data", issues: &issues)

        let actions = parseActions(root["actions"], issues: &issues)

        let navigation = JsonUINavigation.parse(root["navigation"], location: "navigation", issues: &issues)

        let components = JsonUIComponentTable.parse(root["components"], library: library.tableEntries, issues: &issues)
        guard let bodyValue = root["body"],
              let body = JsonUINode.parse(bodyValue, location: "body", issues: &issues, components: components)
        else {
            throw JsonUIDocumentError.invalidBody
        }
        issues.append(contentsOf: components.expansionIssues)
        return JsonUIDocument(
            version: version, state: state, data: data, actions: actions, body: body, navigation: navigation, issues: issues,
            readsNow: JsonUINowClock.reads(json) || components.libraryReadsNow
        )
    }

    /// ノード単体（旧形式）のルートを、state・data・actions の無い画面として読む。
    private static func parseSingleNode(_ json: JsonValue, library: JsonUIComponentLibrary) throws -> JsonUIDocument {
        var issues: [JsonUIIssue] = []
        let components = JsonUIComponentTable()
        components.library = library.tableEntries
        guard let body = JsonUINode.parse(json, location: "body", issues: &issues, components: components) else {
            throw JsonUIDocumentError.invalidBody
        }
        issues.append(contentsOf: components.expansionIssues)
        return JsonUIDocument(
            version: supportedVersion, state: .object([:]), data: [:], actions: [:], body: body, issues: issues,
            readsNow: JsonUINowClock.reads(json) || components.libraryReadsNow
        )
    }

    /// `version`。無ければ対応する版。1 以上の整数でなければ報告して対応する版、対応より新しければ報告してその版。
    private static func parseVersion(_ value: JsonValue?, issues: inout [JsonUIIssue]) -> Int {
        guard let value else { return supportedVersion }
        guard let n = value.numberValue, n == n.rounded(), n >= 1, n <= 1_000_000 else {
            issues.append(JsonUIIssue(.invalidVersion, at: "version", "version must be a positive integer"))
            return supportedVersion
        }
        let version = Int(n)
        if version > supportedVersion {
            issues.append(JsonUIIssue(.unsupportedVersion, at: "version", "version \(version) is newer than \(supportedVersion)"))
        }
        return version
    }

    /// `state`。無い・`null` なら空のオブジェクト。オブジェクトでなければ報告して空のオブジェクト。
    private static func parseState(_ value: JsonValue?, issues: inout [JsonUIIssue]) -> JsonValue {
        guard let value, value != .null else { return .object([:]) }
        guard case .object = value else {
            issues.append(JsonUIIssue(.invalidState, at: "state", "state must be an object"))
            return .object([:])
        }
        return value
    }

    /// `actions`（名前の付いたアクション列の表）。キーは UTF-16 の順に読む（報告の順を決めるため）。オブジェクトでなければ報告して空。
    private static func parseActions(_ value: JsonValue?, issues: inout [JsonUIIssue]) -> [String: JsonUIActionList] {
        guard let value, value != .null else { return [:] }
        guard case let .object(table) = value else {
            issues.append(JsonUIIssue(.invalidAction, at: "actions", "actions must be an object"))
            return [:]
        }
        var actions: [String: JsonUIActionList] = [:]
        for key in table.keys.sorted(by: JsonValue.utf16Less) {
            actions[key] = JsonUIActionList.parse(table[key], location: "actions.\(key)", issues: &issues)
        }
        return actions
    }
}

public enum JsonUIDocumentError: Error, Sendable, Equatable {
    /// ルートが JSON のオブジェクトでない。
    case rootIsNotAnObject
    /// `body`（またはノード単体のルート）が読めない。
    case invalidBody
}

/// データソースの宣言。
public struct JsonUIDataSource: Sendable, Hashable {
    public enum Load: String, Sendable, Hashable {
        /// ノード（画面）が表示されたときに読む（既定）。
        case onAppear
        /// `reload` アクションで初めて読む。
        case manual
    }

    /// アプリの Fetcher に渡すリクエストの記述。中身はライブラリでは解釈しない（`${}` は評価してから渡す）。
    public internal(set) var request: JsonValue
    public internal(set) var load: Load
    /// 変わったら取得し直す、Store のパス（`state.reviewSort`）。
    public internal(set) var reloadOn: [JsonPath]
    /// 取得前の値。
    public internal(set) var initial: JsonValue?
    /// 続きのページを足す取り方（`loadMore`）。書いていなければ `nil`（仕様 11.2 節）。
    public internal(set) var paging: Paging? = nil
    /// 表示中に、前の取得が終わってからこの秒数ごとに取得し直す（仕様 11.3 節）。書いていなければ `nil`。
    /// 読んだ値は `minRefreshInterval`〜`maxRefreshInterval` に収めてある。
    public internal(set) var refreshInterval: Double? = nil
    /// 購読型の取得で値が届いたときの扱い（仕様 11.4 節）。既定は差し替え。
    public internal(set) var mode: Mode = .replace
    /// `mode` が `append` のときに残す項目の数・コードポイントの数（1〜`maxAppendLimit`）。
    public internal(set) var limit: Int = JsonUIDataSource.defaultAppendLimit
    /// `refreshInterval` に `${式}` を書いたときの式（そのときの `refreshInterval` は `nil`）。取得が終わるたびと、
    /// 時が来たときに評価し直し、`resolveRefreshInterval` で秒にする（`null`・0 以下なら止める。仕様 11.3 節）。
    public internal(set) var refreshIntervalExpression: JsonValue? = nil

    /// 購読で届いた値の扱い。
    public enum Mode: String, Sendable, Hashable {
        /// 差し替える（既定）。
        case replace
        /// 今の値に足す（配列は後ろにつなぎ、文字列は連結する）。
        case append
    }

    /// `limit` の既定。
    public static let defaultAppendLimit = 1000
    /// `limit` の上限（`list` の項目の上限と同じ）。
    public static let maxAppendLimit = 10000

    /// `refreshInterval` の下限（秒）。これより短い値は下限にして報告する（サーバへの負荷を抑えるため）。
    public static let minRefreshInterval: Double = 5
    /// `refreshInterval` の上限（秒。1 日）。
    public static let maxRefreshInterval: Double = 86400

    /// 続きのページを足す取り方。パスはどれも取得した値（1 ページ分の応答）の中のパス。
    public struct Paging: Sendable, Hashable {
        /// 項目の配列のパス。空（`""`）なら値そのものが配列。
        public let items: JsonPath
        /// 次のページを指す値（カーソル）のパス。`request` の `${page.cursor}` に渡す。
        public let cursor: JsonPath?
        /// 続きがあるかの真偽のパス。書かなければ、最後のページが空になるまで続きがあるとみなす。
        public let hasMore: JsonPath?
        /// 続きのページを足す向き。既定は後ろ（`append`）。
        public let direction: Direction

        /// 続きのページを、今の項目のどちら側に足すか（仕様 11.2 節）。
        public enum Direction: String, Sendable, Hashable {
            /// 後ろに足す（新しいものが下に増える一覧。既定）。
            case append
            /// 前に足す（チャットの古いメッセージのように、上へ読み返す一覧）。
            case prepend
        }

        init(items: JsonPath, cursor: JsonPath? = nil, hasMore: JsonPath? = nil, direction: Direction = .append) {
            self.items = items
            self.cursor = cursor
            self.hasMore = hasMore
            self.direction = direction
        }

        static func parse(_ value: JsonValue, location: String, issues: inout [JsonUIIssue]) -> Paging? {
            guard case let .object(f) = value else {
                issues.append(JsonUIIssue(.invalidDataSource, at: location, "paging must be an object"))
                return nil
            }
            /// 読めなければ報告して `nil`。無い・`null` は `.some(nil)`。空文字は `allowRoot` のときだけ値そのもの。
            func path(_ key: String, allowRoot: Bool) -> JsonPath?? {
                guard let raw = f[key], raw != .null else { return .some(nil) }
                if allowRoot, raw.stringValue == "" { return .some(.root) }
                if let s = raw.stringValue, let p = JsonPath(parsing: s) { return .some(p) }
                issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).\(key)", "\(key) must be a dot path in the response"))
                return nil
            }
            for key in f.keys.sorted(by: JsonValue.utf16Less) where !["items", "cursor", "hasMore", "direction"].contains(key) {
                issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).\(key)", "unknown paging key '\(key)'"))
            }
            let items = path("items", allowRoot: true)
            let cursor = path("cursor", allowRoot: false) ?? nil
            let hasMore = path("hasMore", allowRoot: false) ?? nil
            var direction = Direction.append
            if let raw = f["direction"], raw != .null {
                if let s = raw.stringValue, let d = Direction(rawValue: s) {
                    direction = d
                } else {
                    issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).direction", "direction must be 'append' or 'prepend'"))
                }
            }
            guard let items else { return nil }
            guard let items else {
                issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).items", "paging needs 'items'"))
                return nil
            }
            return Paging(items: items, cursor: cursor, hasMore: hasMore, direction: direction)
        }
    }

    static func parseTable(_ value: JsonValue?, location: String, issues: inout [JsonUIIssue]) -> [String: JsonUIDataSource] {
        guard let value, value != .null else { return [:] }
        guard case let .object(table) = value else {
            issues.append(JsonUIIssue(.invalidDataSource, at: location, "data must be an object"))
            return [:]
        }
        var out: [String: JsonUIDataSource] = [:]
        for key in table.keys.sorted(by: JsonValue.utf16Less) {
            if let source = parse(table[key] ?? .null, location: "\(location).\(key)", issues: &issues) {
                out[key] = source
            }
        }
        return out
    }

    static func parse(_ value: JsonValue, location: String, issues: inout [JsonUIIssue]) -> JsonUIDataSource? {
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidDataSource, at: location, "data source must be an object"))
            return nil
        }
        guard let request = f["request"], request != .null else {
            issues.append(JsonUIIssue(.invalidDataSource, at: location, "data source needs 'request'"))
            return nil
        }
        var load = Load.onAppear
        if let l = f["load"] {
            if let s = l.stringValue, let parsed = Load(rawValue: s) {
                load = parsed
            } else {
                issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).load", "load must be 'onAppear' or 'manual'"))
            }
        }
        var reloadOn: [JsonPath] = []
        if let r = f["reloadOn"] {
            if case let .array(items) = r {
                for (i, item) in items.enumerated() {
                    // data.* を許すと、取得の結果がまた取得を呼んで止まらなくなるので、state と env だけにする。
                    if let s = item.stringValue, let path = JsonPath(parsing: s),
                       path.segments.first == "state" || path.segments.first == "env" {
                        if !reloadOn.contains(path) { reloadOn.append(path) }
                    } else {
                        issues.append(JsonUIIssue(
                            .invalidDataSource, at: "\(location).reloadOn.\(i)", "reloadOn entries must be state.* or env.* paths"
                        ))
                    }
                }
            } else {
                issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).reloadOn", "reloadOn must be an array"))
            }
        }
        var paging: Paging?
        if let p = f["paging"], p != .null {
            paging = Paging.parse(p, location: "\(location).paging", issues: &issues)
        }
        var refreshInterval: Double?
        var refreshIntervalExpression: JsonValue?
        if let r = f["refreshInterval"], r != .null {
            if case let .string(text) = r, JsonUITemplate.hasMarker(text) {
                refreshIntervalExpression = r
            } else {
                refreshInterval = parseRefreshInterval(r, location: "\(location).refreshInterval", issues: &issues)
            }
        }
        var mode = Mode.replace
        if let m = f["mode"], m != .null {
            if let s = m.stringValue, let parsed = Mode(rawValue: s) {
                mode = parsed
            } else {
                issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).mode", "mode must be 'replace' or 'append'"))
            }
        }
        if mode == .append, paging != nil {
            issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).mode", "mode 'append' cannot be used with paging"))
            mode = .replace
        }
        var limit = defaultAppendLimit
        if let l = f["limit"], l != .null {
            if case let .number(n) = l, n.isFinite, n == n.rounded(.down) {
                let clamped = min(max(n, 1), Double(maxAppendLimit))
                limit = Int(clamped)
                if clamped != n {
                    issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).limit", "limit must be between 1 and \(maxAppendLimit)"))
                }
            } else {
                issues.append(JsonUIIssue(.invalidDataSource, at: "\(location).limit", "limit must be an integer"))
            }
        }
        return JsonUIDataSource(
            request: request, load: load, reloadOn: reloadOn, initial: f["initial"], paging: paging, refreshInterval: refreshInterval,
            mode: mode, limit: limit, refreshIntervalExpression: refreshIntervalExpression
        )
    }

    /// 式の `refreshInterval` を評価した値を秒にする（仕様 11.3 節）。`null`・0 以下の数は止める（`nil`、報告しない）。
    /// 0 より大きい数は `minRefreshInterval`〜`maxRefreshInterval` に収め、外なら報告する。数でも `null` でもなければ報告して止める。
    static func resolveRefreshInterval(_ value: JsonValue, location: String, issues: inout [JsonUIIssue]) -> Double? {
        if value == .null { return nil }
        guard case let .number(n) = value, n.isFinite else {
            issues.append(JsonUIIssue(.invalidDataSource, at: location, "refreshInterval must evaluate to a number of seconds or null"))
            return nil
        }
        if n <= 0 { return nil }
        return parseRefreshInterval(value, location: location, issues: &issues)
    }

    /// `refreshInterval` を読む。数でなければ報告して `nil`。範囲の外なら範囲に収めて報告する。
    static func parseRefreshInterval(_ value: JsonValue, location: String, issues: inout [JsonUIIssue]) -> Double? {
        guard case let .number(n) = value, n.isFinite else {
            issues.append(JsonUIIssue(.invalidDataSource, at: location, "refreshInterval must be a number of seconds"))
            return nil
        }
        let clamped = min(max(n, minRefreshInterval), maxRefreshInterval)
        if clamped != n {
            issues.append(JsonUIIssue(
                .invalidDataSource, at: location,
                "refreshInterval must be between \(JsonNumberFormat.canonical(minRefreshInterval)) and \(JsonNumberFormat.canonical(maxRefreshInterval)) seconds"
            ))
        }
        return clamped
    }
}

import Foundation

/// URL から開く画面の対応表（アプリの骨格の `links`。仕様 18.2 節）。ディープリンク・ユニバーサルリンク・プッシュ通知の URL から、
/// `navigate` の行き先（`route`・`params`・`presentation`）を決める。表をサーバから配れば、新しい画面へのリンクを足すのに
/// アプリを出し直さなくてよい。
///
/// ```json
/// [ { "pattern": "/items/{id}", "route": "item", "params": { "id": "{id}" } },
///   { "pattern": "/news", "route": "news", "presentation": "modal" } ]
/// ```
///
/// アプリは受け取った URL を ``match(_:canOpen:)`` に渡し、返った行き先をナビゲーションのホストに渡す。当たらなければ `nil`
/// （アプリが決める）。URL は自前で分けて読む（OS の URL の型の違いで結果が変わらないように）。Kotlin の `JsonUIDeepLinks` と同じ。
public struct JsonUIDeepLinks: Sendable, Hashable {
    /// 読む対応の数の上限。
    public static let maxLinks = 100

    /// 1 つの対応。
    public struct Link: Sendable, Hashable {
        /// URL のパスのパターン（`/items/{id}`）。
        public let pattern: String
        /// 開く画面の `route`。
        public let route: String
        /// 開く画面の `params` のひな形（文字列の中の `{名前}` を、URL から取った値に置き換える）。
        public let params: JsonValue
        /// 開き方。
        public let presentation: JsonUIPresentation
        let segments: [Segment]
    }

    /// パターンの 1 区切り。
    enum Segment: Sendable, Hashable {
        /// そのままの文字列（パーセントエンコードを解いたもの）と同じ区切り。
        case literal(String)
        /// どんな区切りにも当たり、その値を名前で取る。
        case capture(String)
    }

    /// URL から決めた行き先（``JsonUIDeepLinks/match(_:canOpen:)`` が作る）。
    public struct Target: Sendable, Hashable {
        /// 開く画面の `route`。
        public let route: String
        /// 開く画面の `params`（ひな形の `{名前}` を置き換えたもの）。
        public let params: JsonValue
        /// 開き方。
        public let presentation: JsonUIPresentation

        init(route: String, params: JsonValue = .null, presentation: JsonUIPresentation = .push()) {
            self.route = route
            self.params = params
            self.presentation = presentation
        }
    }

    /// 読めた対応（書いた順。``maxLinks`` まで）。
    public let links: [Link]
    /// パースの途中で見つかった問題（場所は `links.<添字>.<キー>`）。アプリの骨格から読んだときは空で、報告は
    /// ``JsonUIAppDocument/issues`` に入る。
    public let issues: [JsonUIIssue]

    /// 対応の無い表。
    public static let empty = JsonUIDeepLinks(links: [], issues: [])

    /// `links` の配列の JSON のテキストから読みます。JSON として不正なときだけエラーになります。
    public static func parse(_ data: Data) throws -> JsonUIDeepLinks {
        try parse(JsonValue.parse(data))
    }

    /// `links` の配列の JSON の文字列から読みます。JSON として不正なときだけエラーになります。
    public static func parse(_ string: String) throws -> JsonUIDeepLinks {
        try parse(Data(string.utf8))
    }

    /// `links` の値（対応の配列）を読みます。`nil`・`null` なら空。配列でなければ `invalidApp@links` を報告して空。
    /// 読めない対応は報告して読み飛ばします（仕様 18.2 節）。
    public static func parse(_ value: JsonValue?) -> JsonUIDeepLinks {
        var issues: [JsonUIIssue] = []
        let links = parse(value, issues: &issues)
        return JsonUIDeepLinks(links: links, issues: issues)
    }

    static func parse(_ value: JsonValue?, issues: inout [JsonUIIssue]) -> [Link] {
        switch value {
        case nil, .null?:
            return []
        case let .array(items)?:
            var links: [Link] = []
            for (i, item) in items.enumerated() {
                guard let link = parseLink(item, location: "links.\(i)", issues: &issues) else { continue }
                // 上限を超えた分は読み飛ばす（形の誤りは上限より先に、その場所に報告する）。
                if links.count >= maxLinks {
                    issues.append(JsonUIIssue(.invalidApp, at: "links.\(i)", "an app can have at most \(maxLinks) links"))
                    continue
                }
                links.append(link)
            }
            return links
        default:
            issues.append(JsonUIIssue(.invalidApp, at: "links", "links must be an array"))
            return []
        }
    }

    private static let linkKeys: Set<String> = ["pattern", "route", "params", "presentation"]

    private static func parseLink(_ value: JsonValue, location: String, issues: inout [JsonUIIssue]) -> Link? {
        guard case let .object(f) = value else {
            issues.append(JsonUIIssue(.invalidApp, at: location, "a link must be an object"))
            return nil
        }
        for key in f.keys.sorted(by: JsonValue.utf16Less) where !linkKeys.contains(key) {
            issues.append(JsonUIIssue(.invalidApp, at: "\(location).\(key)", "unknown key '\(key)'"))
        }
        let pattern = f["pattern"]?.stringValue
        let segments = pattern.flatMap(parsePattern)
        if segments == nil {
            issues.append(JsonUIIssue(.invalidApp, at: "\(location).pattern", "pattern must be a path like '/items/{id}'"))
        }
        let route = f["route"]?.stringValue.flatMap { $0.isEmpty ? nil : $0 }
        if route == nil {
            issues.append(JsonUIIssue(.invalidApp, at: "\(location).route", "a link needs a non-empty 'route'"))
        }
        var presentation = JsonUIPresentation.push()
        if let p = f["presentation"], p != .null {
            if let read = p.stringValue.flatMap(JsonUIPresentation.init(rawValue:)) {
                presentation = read
            } else {
                issues.append(JsonUIIssue(.invalidApp, at: "\(location).presentation", "presentation must be 'push', 'modal', 'sheet' or 'root'"))
            }
        }
        guard let pattern, let segments, let route else { return nil }
        return Link(pattern: pattern, route: route, params: f["params"] ?? .null, presentation: presentation, segments: segments)
    }

    /// パターンを区切りに分けます。`/` で始まらない・`?`・`#` を含む・`{名前}` の形でない `{`・`}` がある・同じ名前を 2 回取る・
    /// パーセントエンコードが壊れているなら `nil`。空の区切り（続く `/`・末尾の `/`）は数えない。
    static func parsePattern(_ pattern: String) -> [Segment]? {
        let bytes = Array(pattern.utf8)
        guard bytes.first == slash, !bytes.contains(question), !bytes.contains(hash) else { return nil }
        var segments: [Segment] = []
        var names: Set<String> = []
        for raw in split(bytes[...], on: slash) where !raw.isEmpty {
            if raw.contains(openBrace) || raw.contains(closeBrace) {
                guard raw.count >= 3, raw.first == openBrace, raw.last == closeBrace,
                      let name = captureName(raw.dropFirst().dropLast()), names.insert(name).inserted
                else { return nil }
                segments.append(.capture(name))
            } else {
                guard let text = decode(raw, plusIsSpace: false) else { return nil }
                segments.append(.literal(text))
            }
        }
        return segments
    }

    /// [url] に当たる最初の対応から、行き先を決めます。当たる対応が無い・URL が読めない・最初に当たった対応の `route` を
    /// [canOpen] が断ったときは `nil`（仕様 18.2 節）。
    ///
    /// - `http`・`https` の URL はパスだけを見る（ホストは見ない。どのホストの URL を渡すかはアプリが決める）。ほかのスキームの
    ///   URL（`myapp://items/1`）は、`//` の後のホストの部分をパスの最初の区切りとして見る（`/items/1`）。`/` で始まる文字列は
    ///   パスとして読む。
    /// - パスは `/` で区切り、空の区切りは数えない（末尾の `/`・続く `/` を無視）。区切りごとにパーセントエンコードを解いてから、
    ///   大文字小文字を区別して比べる。`#` からは見ない。
    /// - `?` からのクエリの値も名前で取れる（`+` は空白。同じ名前はパスで取った値が先、クエリの中では先のもの）。
    public func match(_ url: String, canOpen: (String) -> Bool = { _ in true }) -> Target? {
        guard let request = Self.request(url) else { return nil }
        for link in links {
            guard var values = Self.capture(link.segments, request.path) else { continue }
            guard canOpen(link.route) else { return nil }
            for (key, value) in request.query where values[key] == nil {
                values[key] = value
            }
            return Target(route: link.route, params: Self.fill(link.params, values), presentation: link.presentation)
        }
        return nil
    }

    /// URL を、解いたパスの区切りとクエリ（名前と値の組。書いた順）に分ける。読めなければ `nil`。
    static func request(_ url: String) -> (path: [String], query: [(String, String)])? {
        var bytes = Array(url.utf8)[...]
        if let i = bytes.firstIndex(of: hash) { bytes = bytes[..<i] }
        var queryBytes: ArraySlice<UInt8> = []
        if let i = bytes.firstIndex(of: question) {
            queryBytes = bytes[(i + 1)...]
            bytes = bytes[..<i]
        }
        var path: ArraySlice<UInt8>
        if bytes.first == slash {
            path = bytes
        } else {
            // スキーム（英字で始まり、英数字・`+`・`-`・`.`）の後に `://` が続くものだけを読む。
            guard let colonAt = bytes.firstIndex(of: colon), bytes[colonAt...].starts(with: [colon, slash, slash]),
                  isScheme(bytes[..<colonAt])
            else { return nil }
            let rest = bytes[(colonAt + 3)...]
            let slashAt = rest.firstIndex(of: slash) ?? rest.endIndex
            let scheme = String(decoding: bytes[..<colonAt], as: UTF8.self).lowercased()
            if scheme == "http" || scheme == "https" {
                path = rest[slashAt...]
            } else {
                // ホストの部分を最初の区切りにする（`myapp://items/1` は `/items/1`）。
                path = ArraySlice([slash] + rest)
            }
        }
        var segments: [String] = []
        for raw in split(path, on: slash) where !raw.isEmpty {
            guard let text = decode(raw, plusIsSpace: false) else { return nil }
            segments.append(text)
        }
        var query: [(String, String)] = []
        for pair in split(queryBytes, on: ampersand) where !pair.isEmpty {
            let eq = pair.firstIndex(of: equals)
            // 解けない組と、名前が空の組は読み飛ばす。
            guard let key = decode(pair[..<(eq ?? pair.endIndex)], plusIsSpace: true), !key.isEmpty,
                  let value = eq.map({ decode(pair[($0 + 1)...], plusIsSpace: true) }) ?? ""
            else { continue }
            query.append((key, value))
        }
        return (segments, query)
    }

    /// パターンの区切りがパスの区切りにちょうど当たれば、取った値（名前 → 値）。当たらなければ `nil`。
    static func capture(_ segments: [Segment], _ path: [String]) -> [String: String]? {
        guard segments.count == path.count else { return nil }
        var values: [String: String] = [:]
        for (segment, part) in zip(segments, path) {
            switch segment {
            case let .literal(text):
                // Swift の `==` は正規化して比べるので、バイトで比べる（Kotlin と同じく、正規化しない）。
                guard Array(text.utf8) == Array(part.utf8) else { return nil }
            case let .capture(name):
                values[name] = part
            }
        }
        return values
    }

    /// ひな形の文字列の `{名前}` を置き換える。文字列がちょうど `{名前}` なら、その値（取っていなければ `null`）。文字列の一部なら
    /// 値の文字列（取っていなければ空文字）。名前の形でない `{…}` はそのまま。配列・オブジェクトの中も置き換える。
    static func fill(_ template: JsonValue, _ values: [String: String]) -> JsonValue {
        switch template {
        case let .string(s):
            let scalars = Array(s.unicodeScalars)
            if scalars.count >= 3, scalars.first == "{", scalars.last == "}", let name = captureName(scalars[1..<(scalars.count - 1)]) {
                return values[name].map(JsonValue.string) ?? .null
            }
            var out = String.UnicodeScalarView()
            var i = 0
            while i < scalars.count {
                if scalars[i] == "{", let close = scalars[(i + 1)...].firstIndex(of: "}"),
                   let name = captureName(scalars[(i + 1)..<close]) {
                    out.append(contentsOf: (values[name] ?? "").unicodeScalars)
                    i = close + 1
                } else {
                    out.append(scalars[i])
                    i += 1
                }
            }
            return .string(String(out))
        case let .array(items):
            return .array(items.map { fill($0, values) })
        case let .object(fields):
            return .object(fields.mapValues { fill($0, values) })
        default:
            return template
        }
    }

    // MARK: - バイト列の小道具

    private static let slash = UInt8(ascii: "/")
    private static let question = UInt8(ascii: "?")
    private static let hash = UInt8(ascii: "#")
    private static let colon = UInt8(ascii: ":")
    private static let ampersand = UInt8(ascii: "&")
    private static let equals = UInt8(ascii: "=")
    private static let openBrace = UInt8(ascii: "{")
    private static let closeBrace = UInt8(ascii: "}")

    private static func split(_ bytes: ArraySlice<UInt8>, on separator: UInt8) -> [ArraySlice<UInt8>] {
        bytes.split(separator: separator, omittingEmptySubsequences: false)
    }

    /// 名前（英字か `_` で始まり、英数字と `_`）なら、その文字列。
    private static func captureName(_ bytes: ArraySlice<UInt8>) -> String? {
        guard let first = bytes.first, isAlpha(first) || first == UInt8(ascii: "_"),
              bytes.allSatisfy({ isAlpha($0) || isDigit($0) || $0 == UInt8(ascii: "_") })
        else { return nil }
        return String(decoding: bytes, as: UTF8.self)
    }

    /// 文字の並びが名前の形なら、その文字列。
    private static func captureName(_ scalars: ArraySlice<Unicode.Scalar>) -> String? {
        guard scalars.allSatisfy(\.isASCII) else { return nil }
        return captureName(ArraySlice(scalars.map { UInt8($0.value) }))
    }

    private static func isScheme(_ bytes: ArraySlice<UInt8>) -> Bool {
        guard let first = bytes.first, isAlpha(first) else { return false }
        return bytes.allSatisfy { isAlpha($0) || isDigit($0) || $0 == UInt8(ascii: "+") || $0 == UInt8(ascii: "-") || $0 == UInt8(ascii: ".") }
    }

    private static func isAlpha(_ b: UInt8) -> Bool { (b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A) }
    private static func isDigit(_ b: UInt8) -> Bool { b >= 0x30 && b <= 0x39 }

    private static func hexValue(_ b: UInt8) -> UInt8? {
        switch b {
        case 0x30...0x39: b - 0x30
        case 0x41...0x46: b - 0x41 + 10
        case 0x61...0x66: b - 0x61 + 10
        default: nil
        }
    }

    /// パーセントエンコードを解く（`plusIsSpace` なら `+` は空白）。`%` の後に 16 進の 2 桁が無い・UTF-8 として読めないなら `nil`。
    static func decode(_ bytes: ArraySlice<UInt8>, plusIsSpace: Bool) -> String? {
        var out: [UInt8] = []
        out.reserveCapacity(bytes.count)
        var i = bytes.startIndex
        while i < bytes.endIndex {
            let b = bytes[i]
            if b == UInt8(ascii: "%") {
                guard i + 2 < bytes.endIndex, let high = hexValue(bytes[i + 1]), let low = hexValue(bytes[i + 2]) else { return nil }
                out.append(high << 4 | low)
                i += 3
            } else {
                out.append(plusIsSpace && b == UInt8(ascii: "+") ? 0x20 : b)
                i += 1
            }
        }
        // 読めない並びは置き換え文字になるので、書き戻して同じバイト列かで確かめる。
        let text = String(decoding: out, as: UTF8.self)
        return Array(text.utf8) == out ? text : nil
    }
}

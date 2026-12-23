import Foundation

/// 画面とは別に配る部品の束（仕様 1.6 節「部品の束」）。いくつもの画面で使う部品を 1 つの JSON にまとめて配り、
/// どの画面からも `@component/名前` で使えるようにする。
///
/// ```json
/// { "version": 1, "components": {
///   "menuRow": { "args": { "title": "無題" }, "body": { "type": "text", "props": { "text": "${args.title}" } } } } }
/// ```
///
/// 取得とキャッシュはアプリが行い（ライブラリは HTTP を叩かない）、パースしたものを画面のパースに渡す
/// （`JsonUIDocument.parse(_:componentLibrary:)`、``JsonUIScreenLoader`` の `componentLibrary`）。部品は画面をパースするときに
/// 展開するので、束を差し替えても、パース済みの画面は変わらない（束が変わったら画面をパースし直すのは、束を渡す側の責務）。
/// 中身で比べられる（同じ JSON から読んだ束は等しい）。Kotlin の `JsonUIComponentLibrary` と同じ。
///
/// - 画面の `components` に同じ名前の部品があれば、画面の部品を使う。
/// - 束の部品の中で使う部品は、束の中だけから探す（使う画面によって中身が変わらない）。
/// - 束の誤りは、パースのときに ``issues`` に 1 回だけ出す（場所は束の JSON の中。`components.<名前>.body…`）。
///   画面のパースでは、束の部品の中身の誤りを報告しない（展開の上限・循環は画面の報告に出す）。``issues`` を報告の口へ
///   流すのは、束を読んだアプリ（画面のパースもレンダラも流さない）。
public struct JsonUIComponentLibrary: Sendable, Hashable {
    /// 読めるスキーマの版。
    public static let supportedVersion = 1
    /// 部品の無い束。
    public static let empty = JsonUIComponentLibrary(version: supportedVersion, definitions: [:], issues: [])

    /// 読んだ版。
    public let version: Int
    let definitions: [String: Definition]
    /// パースの途中で見つかった問題。
    public let issues: [JsonUIIssue]

    struct Definition: Sendable, Hashable {
        var args: [String: JsonValue]
        var body: JsonValue?
        var readsNow: Bool

        func strictlyEquals(_ other: Definition) -> Bool {
            readsNow == other.readsNow && JsonValue.object(args).strictlyEquals(.object(other.args))
                && (body ?? .null).strictlyEquals(other.body ?? .null) && (body == nil) == (other.body == nil)
        }
    }

    /// 中身が同じか。`==` と違い、文字列の合成の違い（NFC の「が」と NFD の「か + U+3099」）も区別します（Kotlin の `==` と同じ）。
    package func strictlyEquals(_ other: JsonUIComponentLibrary) -> Bool {
        version == other.version && issues == other.issues && definitions.count == other.definitions.count
            && definitions.allSatisfy { name, definition in
                other.definitions.exactValue(forKey: name).map(definition.strictlyEquals) ?? false
            }
    }

    /// 束の部品の名前（UTF-16 の順）。
    public var names: [String] { definitions.keys.sorted(by: JsonValue.utf16Less) }

    /// JSON のバイト列からパースします。JSON として不正・ルートがオブジェクトでないときだけエラーになります。
    public static func parse(_ data: Data) throws -> JsonUIComponentLibrary {
        // 読んだ JSON の値も大きいスタックのスレッドで作って捨てる（#449）。
        try JsonUIDeepStack.runThrowing(deep: true) { try parseOnThisThread(JsonParser.parse(Array(data))) }
    }

    /// JSON の文字列からパースします。
    public static func parse(_ string: String) throws -> JsonUIComponentLibrary {
        try parse(Data(string.utf8))
    }

    /// 読んだ JSON の値からパースします。ルートがオブジェクトでなければ ``JsonUIDocumentError/rootIsNotAnObject`` を投げます。
    public static func parse(_ json: JsonValue) throws -> JsonUIComponentLibrary {
        // 部品の木を再帰で確かめるので、画面と同じく大きいスタックのスレッドで読む（#449）。
        try JsonUIDeepStack.runThrowing(deep: true) { try parseOnThisThread(json) }
    }

    private static func parseOnThisThread(_ json: JsonValue) throws -> JsonUIComponentLibrary {
        guard case let .object(root) = json else { throw JsonUIDocumentError.rootIsNotAnObject }
        var issues: [JsonUIIssue] = []
        for key in root.keys.sorted(by: JsonValue.utf16Less) where key != "version" && key != "components" {
            issues.append(JsonUIIssue(.invalidNode, at: key, "unknown key '\(key)' in a component library"))
        }
        var version = supportedVersion
        // 画面の version と同じに読む（null も読めない値として報告する）。
        if let v = root["version"] {
            if let n = v.numberValue, n == n.rounded(), n >= 1, n <= 1_000_000 {
                version = Int(n)
                if version > supportedVersion {
                    issues.append(JsonUIIssue(.unsupportedVersion, at: "version", "version \(version) is newer than \(supportedVersion)"))
                }
            } else {
                issues.append(JsonUIIssue(.invalidVersion, at: "version", "version must be a positive integer"))
            }
        }
        // 画面の `components` と同じに読み、中身を 1 回だけ確かめる（束の中の部品どうしで使える）。
        let table = JsonUIComponentTable.parse(root["components"], issues: &issues)
        var definitions: [String: Definition] = [:]
        for (name, definition) in table.definitions {
            // 引数の既定値の `${}` は評価しない（文字のまま渡す）ので、中身だけを見る。
            let readsNow = JsonUINowClock.reads(.object(["body": definition.body ?? .null]))
            definitions[name] = Definition(args: definition.args, body: definition.body, readsNow: readsNow)
        }
        return JsonUIComponentLibrary(version: version, definitions: definitions, issues: issues)
    }

    /// 画面の部品の表に、束の部品として入れる形。
    var tableEntries: [String: JsonUIComponentTable.Definition] {
        definitions.mapValues {
            JsonUIComponentTable.Definition(args: $0.args, body: $0.body, fromLibrary: true, readsNow: $0.readsNow)
        }
    }
}

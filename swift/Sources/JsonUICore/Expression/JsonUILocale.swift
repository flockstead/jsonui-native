import Foundation

/// 今の言語（BCP 47 の言語タグ。仕様 16 節）。
///
/// ライブラリは HTTP を叩かないので、言語をサーバに伝えるのはアプリの取得係です。この型は、その値の読み方と
/// 付け方をそろえます。
///
/// - 端末の言語は ``device``。アプリ内の言語設定があれば、その値で作って上書きします。
/// - 画面とデータを取るリクエストに ``headerName``（`Accept-Language`）として ``tag`` を付けます。見出しを付けられない
///   取得では ``appendingQuery(to:)`` で URL に `?locale=` を付けます。
/// - 同じ値を式の `env.locale` に入れます（``tag``）。言語を切り替えたら `env.locale` を変え、
///   `reloadOn: ["env.locale"]` のデータソースを取り直させます。
///
/// ```swift
/// let locale = JsonUILocale(tag: settings.language ?? "") ?? .device
/// request.setValue(locale.tag, forHTTPHeaderField: JsonUILocale.headerName)
/// JsonUIView(document: document, env: ["locale": .string(locale.tag)])
/// ```
public struct JsonUILocale: Sendable, Hashable, CustomStringConvertible {
    /// 形をそろえた言語タグ（`ja-JP`・`zh-Hant-TW`・`en`）。
    public let tag: String

    /// 言語タグの長さの上限（文字数）。
    public static let maxLength = 64
    /// 言語を伝える見出しの名前。
    public static let headerName = "Accept-Language"
    /// 言語を伝えるクエリの名前（`?locale=ja-JP`）。見出しと両方あるときは、クエリが勝つ。
    public static let queryName = "locale"
    /// 端末の言語が読めないときの言語。
    public static let fallback = JsonUILocale(normalized: "en")

    /// 言語タグを読みます。`_` は `-` に読み、大文字小文字を BCP 47 の慣習にそろえます（言語は小文字、4 文字の文字種は
    /// 頭だけ大文字、2 文字の地域は大文字。`ja_jp` → `ja-JP`）。読めない（空・ASCII の英数字でない・区切りが続く・
    /// 長すぎる・`und`）なら `nil`。表は `schema/samples/locale/tags.json`。
    public init?(tag: String) {
        guard let normalized = Self.normalize(tag) else { return nil }
        self.tag = normalized
    }

    private init(normalized: String) {
        self.tag = normalized
    }

    /// 言語の部分（`ja-JP` なら `ja`）。
    public var language: String {
        String(tag.prefix { $0 != "-" })
    }

    public var description: String { tag }

    /// 端末の言語（利用者が設定した言語の順の 1 つ目。iOS のアプリごとの言語の設定も含む）。読めなければ `en`。
    public static var device: JsonUILocale {
        Locale.preferredLanguages.lazy.compactMap { JsonUILocale(tag: $0) }.first ?? fallback
    }

    /// URL に `locale=<タグ>` のクエリを付けます。前からある `locale` のクエリは外し、`#` の後ろは触りません。
    /// 表は `schema/samples/locale/tags.json` の `query`。
    public func appendingQuery(to url: String) -> String {
        var rest = Substring(url)
        var fragment: Substring?
        if let hash = rest.firstIndex(of: "#") {
            fragment = rest[rest.index(after: hash)...]
            rest = rest[..<hash]
        }
        var path = rest
        var query: Substring = ""
        if let mark = rest.firstIndex(of: "?") {
            path = rest[..<mark]
            query = rest[rest.index(after: mark)...]
        }
        var pairs = query.split(separator: "&", omittingEmptySubsequences: true).filter { pair in
            pair.prefix { $0 != "=" } != Substring(Self.queryName)
        }.map(String.init)
        pairs.append("\(Self.queryName)=\(tag)")
        var result = String(path) + "?" + pairs.joined(separator: "&")
        if let fragment { result += "#" + fragment }
        return result
    }

    /// 言語タグの形をそろえる（読めなければ `nil`）。ASCII だけを見るので、端末のロケールによらない。
    static func normalize(_ input: String) -> String? {
        let scalars = Array(input.unicodeScalars)
        guard !scalars.isEmpty, scalars.count <= maxLength else { return nil }
        var subtags: [[Unicode.Scalar]] = [[]]
        for scalar in scalars {
            if scalar == "-" || scalar == "_" {
                subtags.append([])
            } else if isASCIILetter(scalar) || ("0"..."9").contains(scalar) {
                subtags[subtags.count - 1].append(scalar)
            } else {
                return nil
            }
        }
        guard subtags.allSatisfy({ (1...8).contains($0.count) }) else { return nil }
        // 1 つ目は言語（2〜8 文字の英字）。`und`（決まっていない）は言語として使えないので断る。
        let first = subtags[0]
        guard first.count >= 2, first.allSatisfy(isASCIILetter) else { return nil }
        let language = lower(first)
        guard language != "und" else { return nil }
        var out = [language]
        var inExtension = false
        for subtag in subtags.dropFirst() {
            if subtag.count == 1 { inExtension = true }
            if inExtension {
                out.append(lower(subtag))
            } else if subtag.count == 4, subtag.allSatisfy(isASCIILetter) {
                out.append(upper([subtag[0]]) + lower(Array(subtag.dropFirst())))
            } else if subtag.count == 2, subtag.allSatisfy(isASCIILetter) {
                out.append(upper(subtag))
            } else {
                out.append(lower(subtag))
            }
        }
        return out.joined(separator: "-")
    }

    private static func isASCIILetter(_ s: Unicode.Scalar) -> Bool {
        ("a"..."z").contains(s) || ("A"..."Z").contains(s)
    }

    // ASCII だけの文字列なので、String の大文字小文字の変換（ロケールによらない）をそのまま使う。
    private static func lower(_ s: [Unicode.Scalar]) -> String {
        String(String.UnicodeScalarView(s)).lowercased()
    }

    private static func upper(_ s: [Unicode.Scalar]) -> String {
        String(String.UnicodeScalarView(s)).uppercased()
    }
}

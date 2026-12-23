import Foundation

/// アプリが登録したカスタムコンポーネント（#7）の、評価済みの `props` を型ごとに読む（仕様 13.3 節。Kotlin の `JsonUIProps` と同じ）。
///
/// どの読み方も、キーが無い・`null` なら `nil` で報告しない。読めない値は `<location>.<key>` に `invalidProp` を報告して `nil`。
/// キーは正規化せず、コードポイントの並びで比べる。文字列から数値・bool への読み替えはしない。
///
/// 読むたびに報告するので、`props` の評価結果が変わったときだけ読む（描き直しのたびに読むと、同じ報告が出続ける）。
public struct JsonUIProps: Sendable {
    /// 評価済みの `props`。
    public let values: [String: JsonValue]
    /// `props` の場所（`body.children.0.props`）。報告はこの下（`<location>.<key>`）に出す。
    public let location: String
    private let reader: PropReader

    /// `values` を読む。長さ・色のトークンは `theme` で値に置き換え、読めない値は `report` に流す。
    public init(_ values: [String: JsonValue], location: String, theme: JsonUITheme? = nil, report: JsonUIIssueReporter?) {
        self.values = values
        self.location = location
        reader = PropReader(props: values, location: location, theme: theme, report: report)
    }

    /// 32 ビットの整数の範囲（``integer(_:in:)`` の既定）。
    public static let int32Range: ClosedRange<Int32> = Int32.min...Int32.max

    /// 値をそのまま。`null` は `nil`。`-0` はそろえない（数として比べるなら ``number(_:in:)`` で読む）。
    public func value(_ key: String) -> JsonValue? {
        reader.read(key, "any value") { $0 }
    }

    /// 文字列だけ。
    public func string(_ key: String) -> String? {
        reader.read(key, "a string") { $0.stringValue }
    }

    /// 文字。数値・bool は `${}` の埋め込みと同じ形にする。配列・オブジェクトは報告する。
    public func text(_ key: String) -> String? {
        reader.read(key, "a string, number or bool") { value -> String? in
            switch value {
            case .array, .object: nil
            default: JsonUITemplate.embed(value)
            }
        }
    }

    /// 数値。`range`（両端を含む）を渡せば、その外は報告する。`-0` は `0` にそろえる。
    public func number(_ key: String, in range: ClosedRange<Double>? = nil) -> Double? {
        let expected = range.map { "a number from \(Self.format($0.lowerBound)) to \(Self.format($0.upperBound))" } ?? "a number"
        return reader.number(key, expected) { range?.contains($0) ?? true }
    }

    /// 整数の値（`3.0` も整数）。`range`（両端を含む）の外は報告する。範囲は Kotlin と同じく 32 ビットの中で書き、既定は 32 ビットの全体。
    public func integer(_ key: String, in range: ClosedRange<Int32> = Self.int32Range) -> Int? {
        reader.read(key, "an integer from \(range.lowerBound) to \(range.upperBound)") { value -> Int? in
            // Int(exactly:) は整数でない値・大きすぎる値で nil になる。範囲は Int のまま比べる（Double に丸めない）。
            guard let n = value.numberValue, let i = Int(exactly: n), i >= Int(range.lowerBound), i <= Int(range.upperBound) else { return nil }
            return i
        }
    }

    /// `true` / `false`。
    public func bool(_ key: String) -> Bool? {
        reader.bool(key)
    }

    /// 色（12 節）か、テーマの `@color/…`。
    public func color(_ key: String) -> JsonUIColor? {
        reader.color(key)
    }

    /// 長さ（0〜10000）か、テーマの `@space/…`・`@radius/…`。
    public func length(_ key: String) -> Double? {
        reader.length(key)
    }

    /// `names` のどれか。大文字小文字を区別し、正規化しない（コードポイントの並びで比べる）。`names` が空なら、どの値も読めない。
    public func choice(_ key: String, _ names: [String]) -> String? {
        reader.read(key, names.joined(separator: ", ")) { value in
            value.stringValue.flatMap { name in names.first { $0.unicodeScalars.elementsEqual(name.unicodeScalars) } }
        }
    }

    /// 配列をそのまま。
    public func array(_ key: String) -> [JsonValue]? {
        reader.read(key, "an array") { $0.arrayValue }
    }

    /// オブジェクトをそのまま。中のキーは `Dictionary` の `[]`（正規等価で引く）ではなく、コードポイントの並びで比べて引くこと。
    /// 中の値を同じ決まりで読むなら ``props(_:)``。
    public func fields(_ key: String) -> [String: JsonValue]? {
        reader.read(key, "an object") { $0.objectValue }
    }

    /// オブジェクトの中を、同じ決まりで読む読み手。報告の場所は `<location>.<key>.<中のキー>`、テーマと報告先は引き継ぐ。
    public func props(_ key: String) -> JsonUIProps? {
        fields(key).map { JsonUIProps($0, location: "\(location).\(key)", theme: reader.theme, report: reader.report) }
    }

    /// アプリ独自の確かめで読めなかったことを、`<location>.<key>` に `invalidProp` として報告する。
    public func report(_ key: String, _ message: String) {
        reader.report?(JsonUIIssue(.invalidProp, at: "\(location).\(key)", message))
    }

    /// 範囲の端を、4 節の数値の形で書く。
    private static func format(_ n: Double) -> String {
        JsonUITemplate.embed(.number(n))
    }
}

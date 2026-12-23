/// 式の `t(key, 値…)` が引く、アプリの文言の表（16 節）。
///
/// 端末やユーザー設定の言語に合わせた文言を、アプリが渡します（`Localizable.strings` を引く関数でも、
/// サーバから受け取った表でもよい）。言語を切り替えたら、新しい表を渡して描き直します。
/// 文言の中の `{0}`・`{1}`… は `t` の 2 つ目・3 つ目…の引数に置き換わります（`{{`・`}}` は `{`・`}` という文字）。
public struct JsonUIStrings: Sendable {
    private let lookup: @Sendable (String) -> String?

    /// キーから文言を引く関数で作ります。無ければ `nil` を返してください。
    public init(_ lookup: @escaping @Sendable (String) -> String?) {
        self.lookup = lookup
    }

    /// キー → 文言 の表で作ります。キーはコードポイントの並びが完全に同じものだけが当たります（正規化しない）。
    /// Swift の Dictionary は正規等価なキー（NFC と NFD の「が」）を 2 つ持てないので、表にはどちらか一方だけを置いてください。
    /// 言語を切り替えるアプリは、今の言語を引く関数で作る `init(_ lookup:)` を使ってください（16 節）。
    public init(_ table: [String: String] = [:]) {
        self.lookup = { key in
            // Swift の Dictionary は正規等価なキーを同一視するので、置いてある綴りと完全に同じかを確かめる。
            guard let index = table.index(forKey: key) else { return nil }
            let (stored, value) = table[index]
            return stored.unicodeScalars.elementsEqual(key.unicodeScalars) ? value : nil
        }
    }

    /// キーの文言。無ければ `nil`。
    public func string(for key: String) -> String? { lookup(key) }

    /// `{番号}` を `args` の値で置き換えます。`args` に無い番号は空文字にして、その番号を `missing` に足します。
    /// 結果が `JsonUITemplate.maxLength`（UTF-16）を超えるときは、超えた時点でやめて `nil` を返します
    /// （`{0}{0}` の文言を入れ子の `t` で呼ぶと長さが倍々に伸びるので、連結と同じ上限で止める）。
    static func format(_ template: String, args: [JsonValue], missing: inout [Int]) -> String? {
        let s = Array(template.unicodeScalars)
        var out = String.UnicodeScalarView()
        var length = 0
        var i = 0
        func fits(_ added: Int) -> Bool {
            length += added
            return length <= JsonUITemplate.maxLength
        }
        while i < s.count {
            let c = s[i]
            if c == "{", i + 1 < s.count, s[i + 1] == "{" {
                guard fits(1) else { return nil }
                out.append("{")
                i += 2
                continue
            }
            if c == "}", i + 1 < s.count, s[i + 1] == "}" {
                guard fits(1) else { return nil }
                out.append("}")
                i += 2
                continue
            }
            if c == "{" {
                var j = i + 1
                var index = 0
                while j < s.count, (0x30 ... 0x39).contains(s[j].value) {
                    // 大きすぎる番号は引数の数を超えるので、桁あふれしないよう頭打ちにする。
                    index = min(index * 10 + Int(s[j].value - 0x30), Int(Int32.max))
                    j += 1
                }
                if j > i + 1, j < s.count, s[j] == "}" {
                    if index < args.count {
                        let text = JsonUITemplate.embed(args[index])
                        guard fits(text.utf16.count) else { return nil }
                        out.append(contentsOf: text.unicodeScalars)
                    } else {
                        missing.append(index)
                    }
                    i = j + 1
                    continue
                }
            }
            guard fits(c.value > 0xFFFF ? 2 : 1) else { return nil }
            out.append(c)
            i += 1
        }
        return String(out)
    }
}

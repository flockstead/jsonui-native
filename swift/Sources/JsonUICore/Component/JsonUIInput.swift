/// 入力系コンポーネント（`textField`・`toggle`）。決まりは `docs/spec/schema-v1.md` の 13.1 節。
///
/// 入力は `bind` の Store のパスに書きます。レンダラは `bind` の値を購読して表示し、入力のたびに
/// `edit(_:)`（`textField`）で受け付けるかを決めて `JsonUIStore.set` で書き、その後で `onChange` を実行します。
extension JsonUIComponent {
    /// 1 行の文字の入力。
    public struct TextField: Sendable, Hashable {
        /// `maxLength` の上限。
        public static let maxLengthCap = 10_000

        /// 入力を書く Store のパス（`state.` から始まる）。読めなければ `nil` で、入力できない。
        public var bind: JsonPath?
        /// 空のときに出す文字。
        public var placeholder: String
        /// キーボードの種類。
        public var keyboard: JsonUIKeyboard
        /// 自動入力の種類（iOS の `textContentType`、Android の autofill）。`nil` なら指定なし。
        public var contentType: JsonUIContentType?
        /// 入力を伏せる（パスワード）。
        public var secure: Bool
        /// 入力できる長さ（コードポイントの数）。`nil` なら制限しない。
        public var maxLength: Int?
        /// `true` なら入力できない。
        public var disabled: Bool
        /// 少なくとも出す行の数（1〜`maxRowsCap`）。
        public private(set) var minRows: Int
        /// 高さを伸ばす行の数の上限（`minRows`〜`maxRowsCap`）。超えた分は欄の中でスクロールする。1 なら 1 行の欄。
        public private(set) var maxRows: Int
        /// キーボードの確定キーの種類。`nil` なら OS の既定（1 行は「完了」、複数行は改行）。
        public var submitLabel: JsonUISubmitLabel?
        /// 自動修正（予測変換の置き換え）を効かせるか。`nil` なら欄の種類で決める（`autocorrects`）。
        public var autocorrect: Bool?
        /// 自動の大文字化。`nil` なら欄の種類で決める（`capitalization`）。
        public var autocapitalize: JsonUIAutocapitalize?

        /// `minRows`・`maxRows` の上限。
        public static let maxRowsCap = 100

        /// `minRows` は 1〜`maxRowsCap` に、`maxRows` は `minRows`〜`maxRowsCap` に収める。`secure` なら 1 行にする
        /// （伏せ字の複数行の欄は両 OS に無い。読むときは `resolve` が報告する）。`autocorrect`・`autocapitalize` は
        /// `nil` なら欄の種類で決める。
        public init(
            bind: JsonPath?, placeholder: String = "", keyboard: JsonUIKeyboard = .text,
            contentType: JsonUIContentType? = nil, secure: Bool = false, maxLength: Int? = nil, disabled: Bool = false,
            minRows: Int = 1, maxRows: Int = 1, submitLabel: JsonUISubmitLabel? = nil,
            autocorrect: Bool? = nil, autocapitalize: JsonUIAutocapitalize? = nil
        ) {
            self.bind = bind
            self.placeholder = placeholder
            self.keyboard = keyboard
            self.contentType = contentType
            self.secure = secure
            self.maxLength = maxLength
            self.disabled = disabled
            let lower = secure ? 1 : Swift.min(Swift.max(minRows, 1), Self.maxRowsCap)
            self.minRows = lower
            self.maxRows = secure ? 1 : Swift.min(Swift.max(maxRows, lower), Self.maxRowsCap)
            self.submitLabel = submitLabel
            self.autocorrect = autocorrect
            self.autocapitalize = autocapitalize
        }

        /// 複数行の欄か（`maxRows` が 2 以上）。
        public var isMultiline: Bool { maxRows > 1 }

        /// 確定キー（Return）で改行するか。複数行で `submitLabel` が無いときだけ改行し、それ以外は改行せずに `onSubmit` を実行する
        /// （仕様 13.1 節）。
        public var returnInsertsNewline: Bool { isMultiline && submitLabel == nil }

        /// 文を打つ欄か（`autocorrect`・`autocapitalize` の既定を決める。仕様 13.1 節）。キーボードが `text` で、伏せ字でなく、
        /// `contentType` がメール・ユーザー名・パスワード・ワンタイムコード・カード番号・郵便番号でないとき。
        public var isProse: Bool {
            keyboard == .text && !secure && !(contentType.map(Self.codeLike.contains) ?? false)
        }

        /// 自動修正を効かせるか。`autocorrect` を書いていればそれ、無ければ `isProse`。伏せ字の欄では常に効かせない。
        public var autocorrects: Bool { !secure && (autocorrect ?? isProse) }

        /// 自動の大文字化。`autocapitalize` を書いていればそれ、無ければ `isProse` なら文の頭、そうでなければしない。
        public var capitalization: JsonUIAutocapitalize { autocapitalize ?? (isProse ? .sentences : .none) }

        /// 文でなくコード・識別子を打つ自動入力の種類（自動修正・大文字化の既定を切る）。
        private static let codeLike: Set<JsonUIContentType> = [
            .email, .username, .password, .newPassword, .oneTimeCode, .creditCardNumber, .postalCode,
        ]

        /// `bind` の値から、表示する文字列を作ります。文字列はそのまま、`null` は空、数値・bool は `${}` の埋め込みと
        /// 同じ形。配列・オブジェクトは `invalidProp` を `location`（`<ノード>.props.bind`）に報告して空にします。
        public static func text(of value: JsonValue, location: String, report: JsonUIIssueReporter?) -> String {
            switch value {
            case .null: return ""
            case let .string(s): return s
            case .array, .object:
                report?(JsonUIIssue(.invalidProp, at: location, "a text field shows a string, number or bool"))
                return ""
            default: return JsonUITemplate.embed(value)
            }
        }

        /// 今の表示 `current` に対する入力 `input` を受け付けるなら、Store に書く文字列を返します。`nil` なら Store を変えず、
        /// `onChange` も実行しません（レンダラは表示を `current` に戻す）。
        /// - `current` と同じ（コードポイントの並びで比べる）なら書かない。
        /// - `maxLength` を超える（コードポイントで数える）なら受け付けない（途中で切ると、結合文字や絵文字の途中で切れうるため）。
        ///   ただし `current` より短くなる入力は受け付ける（値がすでに超えていても消せるように）。
        /// 入力は正規化しません。
        public func edit(_ input: String, current: String) -> String? {
            if input.unicodeScalars.elementsEqual(current.unicodeScalars) { return nil }
            if let maxLength {
                let count = input.unicodeScalars.count
                if count > maxLength, count >= current.unicodeScalars.count { return nil }
            }
            return input
        }

        /// 打たれた入力を確かめた結果（`accept(_:current:composing:)` が返す）。
        public struct Acceptance: Sendable, Hashable {
            /// Store に書いて `onChange` を実行する文字列。`nil` なら何もしない。
            public var write: String?
            /// 表示を戻す先。`nil` なら表示はそのまま。
            public var revert: String?

            public init(write: String?, revert: String?) {
                self.write = write
                self.revert = revert
            }
        }

        /// 欄に打たれた `input` を、今の値 `current` に対して確かめます（13.1 節。レンダラはこの結果のとおりに書き・表示を戻す）。
        /// - 受け付けた（`edit(_:current:)` が文字列を返した）なら書く。表示は戻さない。
        /// - 受け付けないなら書かず、表示を `current` に戻す。ただし変換中（`composing`。IME の未確定の文字がある）は表示を戻さない
        ///   （変換を壊さない）。確定したときに、もう一度 `composing` を偽にして呼ぶ。
        /// - `current` と同じ入力（表示を合わせただけ。コードポイントの並びで比べる）は何もしない。
        public func accept(_ input: String, current: String, composing: Bool) -> Acceptance {
            if input.unicodeScalars.elementsEqual(current.unicodeScalars) { return Acceptance(write: nil, revert: nil) }
            guard let accepted = edit(input, current: current) else {
                return Acceptance(write: nil, revert: composing ? nil : current)
            }
            return Acceptance(write: accepted, revert: nil)
        }

        /// `bind` の値が `value` に変わったとき、欄の表示 `shown` をそれに合わせるか（13.1 節）。
        /// - 表示と同じ（コードポイントの並びで比べる）なら合わせない。
        /// - 変換中（`composing`）でなければ合わせる。
        /// - 変換中は、ほかのアクションが書いた（`outside`。その欄の入力・`onChange` の列ではない。`JsonUIChainActivity`）ときだけ
        ///   合わせ、変換を終える（送信のボタンで欄を空にしたときなど）。その欄の `onChange` が書き換えたときは打っている文字が勝つ。
        public static func syncsDisplay(shown: String, value: String, composing: Bool, outside: Bool) -> Bool {
            if shown.unicodeScalars.elementsEqual(value.unicodeScalars) { return false }
            return !composing || outside
        }
    }

    /// オン・オフの切り替え。
    public struct Toggle: Sendable, Hashable {
        /// 状態を書く Store のパス（`state.` から始まる）。読めなければ `nil` で、切り替えられない。
        public var bind: JsonPath?
        /// 横に出す文字。
        public var label: String
        /// `true` なら切り替えられない。
        public var disabled: Bool
        /// オンのときのスイッチ（チェックボックスならチェックの箱）の色。`nil` なら OS の既定。
        public var tint: JsonUIColor?
        /// 見た目（スイッチかチェックボックスか）。
        public var variant: JsonUIToggleVariant

        public init(
            bind: JsonPath?, label: String = "", disabled: Bool = false, tint: JsonUIColor? = nil, variant: JsonUIToggleVariant = .switch
        ) {
            self.bind = bind
            self.label = label
            self.disabled = disabled
            self.tint = tint
            self.variant = variant
        }

        /// `bind` の値から、オンかを決めます。`null` はオフ。bool 以外は `invalidProp` を `location` に報告してオフ。
        public static func isOn(of value: JsonValue, location: String, report: JsonUIIssueReporter?) -> Bool {
            switch value {
            case let .bool(b): return b
            case .null: return false
            default:
                report?(JsonUIIssue(.invalidProp, at: location, "a toggle shows a bool"))
                return false
            }
        }
    }
}

/// `toggle` の見た目（`variant`）。Kotlin の `JsonUIToggleVariant` と同じ。
public enum JsonUIToggleVariant: String, Sendable, Hashable, CaseIterable {
    /// スイッチ（既定）。文字を先頭、スイッチを末尾に置く。
    case `switch`
    /// チェックボックス。箱を先頭、文字を後ろに置く。
    case checkbox
}

/// 自動の大文字化の種類（`textField` の `autocapitalize`）。iOS の `UITextAutocapitalizationType`、Android の
/// `KeyboardCapitalization` に対応づける（13.1 節）。
public enum JsonUIAutocapitalize: String, Sendable, Hashable, CaseIterable {
    case none
    case words
    case sentences
    case characters
}

/// キーボードの確定キーの種類（`textField` の `submitLabel`）。iOS の `UIReturnKeyType`、Android の `ImeAction` に対応づける。
public enum JsonUISubmitLabel: String, Sendable, Hashable, CaseIterable {
    case done, next, send, search, go
}

/// キーボードの種類。
public enum JsonUIKeyboard: String, Sendable, Hashable, CaseIterable {
    case text, email, number, decimal, phone, url
}

/// 自動入力の種類。iOS の `UITextContentType`、Android の autofill のヒントに対応づける。
public enum JsonUIContentType: String, Sendable, Hashable, CaseIterable {
    case name, givenName, familyName, email, username, password, newPassword, oneTimeCode
    case phone, postalCode, addressLine1, addressLine2, city, region, country, creditCardNumber
}

extension PropReader {
    /// `textField` の `minRows`・`maxRows`（1〜100 の整数。既定は 1 と `minRows`）。`maxRows` が `minRows` より小さければ
    /// `maxRows` に報告して `minRows` にする。`secure` なら 1 行にし、2 以上を書いていれば報告する。
    func textRows(secure: Bool) -> (min: Int, max: Int) {
        let cap = JsonUIComponent.TextField.maxRowsCap
        func parse(_ value: JsonValue) -> Int? {
            guard case let .number(n) = value, n >= 1, n <= Double(cap), n.rounded(.towardZero) == n else { return nil }
            return Int(n)
        }
        let lower = read("minRows", "an integer from 1 to \(cap)", parse)
        let upper = read("maxRows", "an integer from 1 to \(cap)", parse)
        if secure {
            for (key, n) in [("minRows", lower), ("maxRows", upper)] where (n ?? 1) > 1 {
                report?(JsonUIIssue(.invalidProp, at: "\(location).\(key)", "a secure field has one line"))
            }
            return (1, 1)
        }
        let min = lower ?? 1
        if let upper, upper < min {
            report?(JsonUIIssue(.invalidProp, at: "\(location).maxRows", "expected an integer not less than minRows"))
            return (min, min)
        }
        return (min, upper ?? min)
    }

    /// `bind`（`state` の下のパス。`state.` は書かない）。無い・`null`・読めないときは報告して `nil`。
    func bind() -> JsonPath? {
        let path = read("bind", JsonPath.statePathExpectation) { value in
            value.stringValue.flatMap(JsonPath.init(statePath:))
        }
        if path == nil, props.exactValue(forKey: "bind")?.isNull ?? true {
            report?(JsonUIIssue(.invalidProp, at: "\(location).bind", "an input needs 'bind'"))
        }
        return path.map { JsonPath([JsonUIStore.stateScope] + $0.segments) }
    }
}

extension JsonPath {
    /// 入力部品・スクロールが書く `state` の下のパスの読み方の説明（報告の文言）。
    static let statePathExpectation = "a dot-separated path under state (at most \(JsonUIStateLimits.maxPathSegments) segments)"

    /// 入力部品の `bind`・`scrollState`・検索欄の `bind` のパス（`state.` を省いた形）を読みます。
    /// 区切りが `setState` と同じ上限（256）を超えるものは読まない（書くたびに `state` がパスの深さまで入れ子になり、
    /// 書き込み・比べ・保存の再帰がスタックを使い切るため）。
    init?(statePath text: String) {
        guard let path = JsonPath(parsing: text), path.segments.count <= JsonUIStateLimits.maxPathSegments else { return nil }
        self = path
    }
}

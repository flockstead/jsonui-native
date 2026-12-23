import Foundation

/// アプリのアクション（`custom`）を、型で宣言するための印。
///
/// アプリのアクションを 1 つの `enum` で宣言し、`Decodable` を合成させます。case の名前が JSON の `name`、
/// case の値のラベルが `params` のキーになります（名前の文字列をコードに書かない）。
///
/// ```swift
/// enum AppAction: JsonUIAppAction {
///     case addFavorite(id: String)            // { "type": "custom", "name": "addFavorite", "params": { "id": "…" } }
///     case rate(stars: Int, comment: String?) // 値が Optional のキーは省ける
///     case logout                             // params は空でよい（余分なキーは読まない）
/// }
/// ```
///
/// - 値にはラベルを付けてください（ラベルの無い値は `_0` のキーになる）。
/// - 整数は幅を書いてください（Kotlin の `Int` は 32 ビットなので、そろえるなら `Int32`。64 ビットなら `Int64` と Kotlin の `Long`）。
/// - 数・真偽値のキーに文字列（`"3"`・`"true"`）が来たら、形が合わないとみなします（Kotlin も同じ）。
/// - JSON の名前を case の名前と変えたいときは、`CodingKeys` で書きます（`case addFavorite = "add_favorite"`）。
/// - `enum` で書き、`Decodable` は合成に任せてください。名前が型にあるかは、合成した `enum` の `Decodable` が、
///   いちばん外のキー（case の名前）を読めるかで見ます。そうでない型（`String` の生の値の enum・struct・手で書いた
///   `init(from:)`）は読めないので、`custom` を受けるたびに `invalidAction` を報告して、次のハンドラへ渡します。
public protocol JsonUIAppAction: Decodable, Sendable {}

/// アプリのアクションの型（``JsonUIAppAction``）で `custom` を受けるハンドラ。
///
/// 名前が型にある `custom` だけを `params` から読んで `perform` に渡し、ほかのアクションは `next` に渡します。
///
/// ```swift
/// let handler = JsonUIAppActions(AppAction.self, next: navigation) { action in
///     switch action {               // case を足すと、書き忘れはコンパイルで分かる
///     case let .addFavorite(id): try await favorites.add(id)
///     case let .rate(stars, comment): try await reviews.post(stars, comment)
///     case .logout: await session.logout()
///     }
/// }
/// ```
///
/// 結果を画面に返すときは、`perform` の代わりに `result:` で処理を渡し、`Encodable` の値を返します（`custom` の `onSuccess`
/// が `result` で読む）。`perform` なら、`result` は `null` です（Kotlin の `jsonUIAppActions(result = …)` と同じ）。
/// 値を返すときは `result:` のラベルを付けてください。ラベルを省いた後ろのクロージャは、`Void` の形として読めるなら
/// （1 行の式も含む）`perform` になり、値は捨てられます。`Void` で読めない（値を `return` する複数行の）ときだけ `result:` の形です。
///
/// ```swift
/// let handler = JsonUIAppActions(AppAction.self, result: { action in
///     switch action {
///     case .pickAddress: try await addressPicker.pick()   // Address は Encodable
///     }
/// })
/// ```
///
/// - 読めて処理が返ったら `handled`。`result:` で渡した処理が返した値は JSON にして `result` に入れる（`JsonUIAppRequests` の応答と同じ形で、
///   `nil` のプロパティはキーを書かない）。JSON にできない（`Double.nan` など）ときは `failed`
///   （`"<名前>: the result cannot be encoded"`）にし、理由を `report` に `invalidAction`（場所は `custom:<名前>`）で報告する。
/// - `perform` が投げたら `failed`（列が止まる。`JsonUIError` ならそのまま、
///   ほかのエラーは `"<名前> failed"` の文言にする）。
/// - 名前はあるが `params` の形が合わなければ、`perform` を呼ばずに `failed`（`"<名前>: params do not match: …"`）。
///   サーバの JSON の誤りなので、`report` に `invalidAction`（場所は `custom:<名前>`）も報告する。
/// - 名前が型に無い `custom` と、`custom` 以外は `next` に渡す（`next` が無ければ `notHandled`）。
public struct JsonUIAppActions<Action: JsonUIAppAction>: JsonUIActionHandler {
    private let next: (any JsonUIActionHandler)?
    private let report: JsonUIIssueReporter?
    private let perform: @MainActor @Sendable (Action) async throws -> (any Encodable)?
    /// 型が読める形（合成した `Decodable` の enum）か。
    private let supported: Bool

    /// - Parameters:
    ///   - type: アプリのアクションの型。
    ///   - next: 型に無い `custom` と、ほかのアクションを渡すハンドラ。
    ///   - report: `params` の形が合わない・型が読めない形のときの報告先（`jsonUIAppActions(_:perform:)` は画面の報告先を使う）。
    ///   - perform: 読めたアクションを処理する（`onSuccess` の `result` は `null`）。
    public init(
        _ type: Action.Type = Action.self,
        next: (any JsonUIActionHandler)? = nil,
        report: JsonUIIssueReporter? = nil,
        perform: @escaping @MainActor @Sendable (Action) async throws -> Void
    ) {
        self.init(next: next, report: report, encoding: { action -> (any Encodable)? in
            try await perform(action)
            return nil
        })
    }

    /// - Parameters:
    ///   - type: アプリのアクションの型。
    ///   - next: 型に無い `custom` と、ほかのアクションを渡すハンドラ。
    ///   - report: `params` の形が合わない・型が読めない形・結果を JSON にできないときの報告先。
    ///   - result: 読めたアクションを処理し、`onSuccess` の `result` にする値を返す（`JsonValue` も可）。ラベルを付けて渡す
    ///     （ラベルの無い後ろのクロージャは、`Void` で読めるなら `perform` の形を選ぶ）。
    @_disfavoredOverload
    public init(
        _ type: Action.Type = Action.self,
        next: (any JsonUIActionHandler)? = nil,
        report: JsonUIIssueReporter? = nil,
        result: @escaping @MainActor @Sendable (Action) async throws -> any Encodable
    ) {
        self.init(next: next, report: report, encoding: { action -> (any Encodable)? in try await result(action) })
    }

    private init(
        next: (any JsonUIActionHandler)?,
        report: JsonUIIssueReporter?,
        encoding: @escaping @MainActor @Sendable (Action) async throws -> (any Encodable)?
    ) {
        self.next = next
        self.report = report
        perform = encoding
        supported = JsonUIAppDecoder.isSynthesizedEnum(Action.self)
    }

    @MainActor
    public func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        guard case let .custom(name, params, _, _) = action else { return await forward(action) }
        guard supported else {
            report?(JsonUIIssue(
                .invalidAction, at: "custom:\(name)", "\(Action.self) is not an enum with a synthesized Decodable"
            ))
            return await forward(action)
        }
        switch Self.decode(name: name, params: params) {
        case .unknown:
            return await forward(action)
        case let .mismatch(reason):
            let message = "\(name): params do not match: \(reason)"
            report?(JsonUIIssue(.invalidAction, at: "custom:\(name)", message))
            return .failed(JsonUIError(message))
        case let .decoded(decoded):
            let value: (any Encodable)?
            do {
                value = try await perform(decoded)
            } catch let error as JsonUIError {
                return .failed(error)
            } catch {
                // 取り消し（CancellationError）もここに来る。取り消された列ではランナーが結果を読まない。
                return .failed(JsonUIError("\(name) failed"))
            }
            guard let value else { return .handled() }
            do {
                return .handled(try JsonValue(encodingResponse: value))
            } catch {
                let message = "\(name): the result cannot be encoded"
                report?(JsonUIIssue(.invalidAction, at: "custom:\(name)", "\(message): \(error)"))
                return .failed(JsonUIError(message))
            }
        }
    }

    private func forward(_ action: JsonUIAction) async -> JsonUIActionResult {
        await next?.handle(action) ?? .notHandled
    }

    /// `name` と `params` を `Action` に読む。
    static func decode(name: String, params: JsonValue) -> JsonUIAppDecoding<Action> {
        JsonUIAppDecoder.decode(Action.self, name: name, params: params)
    }
}

import Foundation

/// アプリの API のリクエスト（`data` と `request` アクションの `request`）を、型で宣言するための印。
///
/// リクエストを 1 つの `enum` で宣言し、`Decodable` を合成させます。case の名前が JSON の `endpoint`、
/// case の値のラベルが `params` のキーになります（``JsonUIAppAction`` と同じ決まり）。
///
/// ```swift
/// enum AppRequest: JsonUIAppRequest {
///     case product(id: String)                  // { "endpoint": "product", "params": { "id": "…" } }
///     case reviews(id: String, cursor: String?) // 値が Optional のキーは省ける
///     case featured                             // params は省ける
/// }
/// ```
///
/// - 値にはラベルを付け、整数は幅を書いてください（Kotlin とそろえるなら `Int32`）。
/// - JSON の名前を case の名前と変えたいときは、`CodingKeys` で書きます。
/// - `enum` で書き、`Decodable` は合成に任せてください（``JsonUIAppAction`` と同じ。読めない型は取得のたびに失敗にする）。
public protocol JsonUIAppRequest: Decodable, Sendable {}

/// アプリの API のリクエストの型（``JsonUIAppRequest``）で取得する Fetcher。
///
/// `{"endpoint": <名前>, "params": {…}}` の形のリクエストのうち、名前が型にあるものだけを読んで `perform` に渡し、
/// 返した値を JSON にして画面に渡します。ほかのリクエスト（`{"screen": …}` など）は `next` に渡します。
///
/// ```swift
/// let fetcher = JsonUIAppRequests(AppRequest.self, next: cdn) { request in
///     switch request {              // case を足すと、書き忘れはコンパイルで分かる
///     case let .product(id): try await api.product(id)          // 戻り値は Encodable（Product など）
///     case let .reviews(id, cursor): try await api.reviews(id, cursor: cursor)
///     case .featured: try await api.featured()
///     }
/// }
/// ```
///
/// - `perform` が返した値は `JSONEncoder` で JSON にします（``JsonValue`` を返せば、そのまま渡す）。`nil` の `Optional` は
///   キーを書かず、既定値のあるプロパティは書きます（Kotlin も同じ）。辞書のキーは `String` にしてください（enum をキーにする
///   なら `CodingKeyRepresentable` を宣言する。そうでないと配列になる）。値の付いた case の enum は応答に入れないでください
///   （Kotlin の sealed と形が変わる）。`Date` は ISO 8601 の文字列（ミリ秒まで）です。文字列のまま比べず、式の
///   `timestamp()` で読んでください。JSON にできない値（`Double.nan` など）は `"<名前>: the response cannot be encoded"`
///   の失敗にし、理由を `report` に `invalidDataSource` で報告します。
/// - `perform` が投げたら、そのまま投げます（`JsonUIError` なら `message` と `data` が JSON から読める）。
/// - 名前はあるが `params` の形が合わなければ、`perform` を呼ばずに `"<名前>: params do not match: …"` の失敗。
///   サーバの JSON の誤りなので、`report` に `invalidDataSource`（場所は `request:<名前>`）も報告する。
///   `params` が無いリクエストは、空の `params` とみなします。省けるキーは `Optional` だけです（値の既定値は読まない）。
/// - 型が読めない形（合成した enum でない）なら、`endpoint` のあるリクエストはどれも失敗にし、`invalidDataSource` を報告する
///   （型の宣言の誤りなので、`next` には渡さない）。
/// - 名前が型に無いリクエスト・`endpoint` が文字列でないリクエストは `next` に渡す。`next` が無ければ
///   `unknown endpoint: <名前>`（`data` は名前）か `unknown request` の失敗。
/// - 購読（``JsonUIDataFetcher/values(_:)``）は、型にあるリクエストでは使わず、`fetch` を 1 回呼びます。ほかは `next` の購読に渡します。
public struct JsonUIAppRequests<Request: JsonUIAppRequest>: JsonUIDataFetcher {
    private let next: (any JsonUIDataFetcher)?
    private let report: JsonUIIssueReporter?
    private let perform: @Sendable (Request) async throws -> any Encodable
    /// 型が読める形（合成した `Decodable` の enum）か。
    private let supported: Bool

    /// - Parameters:
    ///   - type: リクエストの型。
    ///   - next: 型に無いリクエストを渡す Fetcher。
    ///   - report: `params` の形が合わない・型が読めない形・応答を JSON にできないときの報告先。
    ///   - perform: 読めたリクエストを取得し、応答を返す。
    public init(
        _ type: Request.Type = Request.self,
        next: (any JsonUIDataFetcher)? = nil,
        report: JsonUIIssueReporter? = nil,
        perform: @escaping @Sendable (Request) async throws -> any Encodable
    ) {
        self.next = next
        self.report = report
        self.perform = perform
        supported = JsonUIAppDecoder.isSynthesizedEnum(Request.self)
    }

    public func fetch(_ request: JsonValue) async throws -> JsonValue {
        switch route(request) {
        case let .next(endpoint):
            if let next { return try await next.fetch(request) }
            if let endpoint { throw JsonUIError("unknown endpoint: \(endpoint)", data: .string(endpoint)) }
            throw JsonUIError("unknown request")
        case let .failure(endpoint, message):
            report?(JsonUIIssue(.invalidDataSource, at: "request:\(endpoint)", message))
            throw JsonUIError(message)
        case let .request(endpoint, decoded):
            let response = try await perform(decoded)
            do {
                return try JsonValue(encodingResponse: response)
            } catch {
                let message = "\(endpoint): the response cannot be encoded"
                report?(JsonUIIssue(.invalidDataSource, at: "request:\(endpoint)", "\(message): \(error)"))
                throw JsonUIError(message)
            }
        }
    }

    public func values(_ request: JsonValue) -> AsyncThrowingStream<JsonValue, any Error>? {
        guard case .next = route(request) else { return nil }
        return next?.values(request)
    }

    /// リクエストの行き先。
    enum Route {
        /// 型に無い（`endpoint` は名前。文字列でなければ `nil`）。
        case next(endpoint: String?)
        /// 型にあるが読めない（値は失敗の文言）。
        case failure(endpoint: String, String)
        /// 読めた。
        case request(endpoint: String, Request)
    }

    /// リクエストの行き先を決める。
    func route(_ request: JsonValue) -> Route {
        guard let endpoint = request["endpoint"]?.stringValue else { return .next(endpoint: nil) }
        guard supported else {
            return .failure(endpoint: endpoint, "\(Request.self) is not an enum with a synthesized Decodable")
        }
        let params = request["params"] ?? .object([:])
        switch JsonUIAppDecoder.decode(Request.self, name: endpoint, params: params) {
        case .unknown:
            return .next(endpoint: endpoint)
        case let .mismatch(reason):
            return .failure(endpoint: endpoint, "\(endpoint): params do not match: \(reason)")
        case let .decoded(decoded):
            return .request(endpoint: endpoint, decoded)
        }
    }
}

extension JsonValue {
    /// `Encodable` の応答を JsonUI の値にする（``JsonUIAppRequests`` の応答の決まり）。``JsonValue`` はそのまま。
    init(encodingResponse value: any Encodable) throws {
        if let value = value as? JsonValue {
            self = value
            return
        }
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(Date.ISO8601FormatStyle(includingFractionalSeconds: true).format(date))
        }
        self = try JsonValue.parse(encoder.encode(value))
    }
}

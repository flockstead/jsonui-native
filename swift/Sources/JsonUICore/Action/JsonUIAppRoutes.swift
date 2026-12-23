import Foundation

/// アプリが自分で描く画面（JsonUI でない画面）の行き先を、型で宣言するための印。
///
/// アプリの画面を 1 つの `enum` で宣言し、`Codable` を合成させます。case の名前が `navigate` の `route`、case の値の
/// ラベルが `params` のキーになります（``JsonUIAppAction`` と同じ決まり）。配信の画面（サーバで増やせる画面）は型に
/// 並べず、今のとおり名前の文字列で開きます。
///
/// ```swift
/// enum AppRoute: JsonUIAppRoute {
///     case settings                          // { "type": "navigate", "route": "settings" }
///     case product(id: String)               // { "type": "navigate", "route": "product", "params": { "id": "…" } }
///     case search(query: String?)            // 値が Optional のキーは省ける
/// }
/// ```
///
/// - 値にはラベルを付け、整数は幅を書いてください（Kotlin とそろえるなら `Int32`）。
/// - JSON の名前を case の名前と変えたいときは、`CodingKeys` で書きます。
/// - `enum` で書き、`Codable` は合成に任せてください（読めない型は、どの名前も型に無いとみなして報告する）。
public protocol JsonUIAppRoute: Codable, Sendable {}

/// `navigate` の `route` と `params` を、アプリの画面の型に当てた結果。
public enum JsonUIAppRouteMatch<Route: JsonUIAppRoute>: Sendable {
    /// アプリの画面。
    case route(Route)
    /// 名前は型にあるが、`params` の形が合わない（サーバの JSON の誤り）。値は理由。アプリはエラーの画面などを出す。
    case invalid(String)
    /// 名前が型に無い（配信の画面など）。
    case other
}

/// アプリの画面へ移るときの `route` と `params`（``JsonUIAppRoutes/target(_:)`` が作る）。
public struct JsonUIAppRouteTarget: Sendable, Hashable {
    /// `navigate` の `route`。
    public let route: String
    /// `navigate` の `params`（値の無い case なら空のオブジェクト）。
    public let params: JsonValue

    public init(route: String, params: JsonValue) {
        self.route = route
        self.params = params
    }
}

/// アプリの画面の型（``JsonUIAppRoute``）で、`navigate` の行き先を読み書きする。
///
/// ```swift
/// let routes = JsonUIAppRoutes(AppRoute.self, report: reporter)
/// JsonUINavigationHost(root: "home", canOpen: { routes.contains($0) || screens.contains($0) }) { entry, navigator in
///     switch routes.match(entry) {
///     case let .route(route):            // case を足すと、書き忘れはコンパイルで分かる
///         switch route {
///         case .settings: SettingsView()
///         case let .product(id): ProductView(id: id)
///         case let .search(query): SearchView(query: query)
///         }
///     case .invalid: ErrorView()
///     case .other: AppScreen(entry: entry)   // 配信の画面
///     }
/// }
/// // アプリのコードから移るときも、型で書く。
/// let target = try routes.target(.product(id: "p-1"))
/// navigator.navigate(target.route, params: target.params)
/// ```
///
/// - `params` が無い（`null`）行き先は、空の `params` とみなします。余分なキーは読みません。
/// - 名前はあるが `params` の形が合わなければ ``JsonUIAppRouteMatch/invalid(_:)`` で、`report` に `invalidNavigation`
///   （場所は `route:<名前>`）を報告します。
/// - 型が読めない形（合成した enum でない）なら、どの名前も型に無いとみなし、``match(_:params:)`` のたびに
///   `invalidNavigation` を報告します。
/// - ``match(_:params:)`` は画面を描くたびに呼ばれうるので、同じ報告が重なりえます（報告先で `issue.key` で重ねない）。
public struct JsonUIAppRoutes<Route: JsonUIAppRoute>: Sendable {
    private let report: JsonUIIssueReporter?
    /// 型が読める形（合成した `Decodable` の enum）か。
    private let supported: Bool

    /// - Parameters:
    ///   - type: アプリの画面の型。
    ///   - report: `params` の形が合わない・型が読めない形のときの報告先。
    public init(_ type: Route.Type = Route.self, report: JsonUIIssueReporter? = nil) {
        self.report = report
        supported = JsonUIAppDecoder.isSynthesizedEnum(Route.self)
    }

    /// `name` がアプリの画面の名前か（`canOpen` に使う。`params` は見ない）。
    public func contains(_ name: String) -> Bool {
        supported && JsonUIAppDecoder.knows(name, in: Route.self)
    }

    /// `name` と `params` を、アプリの画面の型に当てる。
    public func match(_ name: String, params: JsonValue = .null) -> JsonUIAppRouteMatch<Route> {
        guard supported else {
            report?(JsonUIIssue(.invalidNavigation, at: "route:\(name)", "\(Route.self) is not an enum with a synthesized Codable"))
            return .other
        }
        switch JsonUIAppDecoder.decode(Route.self, name: name, params: params == .null ? .object([:]) : params) {
        case .unknown:
            return .other
        case let .mismatch(reason):
            let message = "\(name): params do not match: \(reason)"
            report?(JsonUIIssue(.invalidNavigation, at: "route:\(name)", message))
            return .invalid(message)
        case let .decoded(route):
            return .route(route)
        }
    }

    /// 履歴の 1 項目を、アプリの画面の型に当てる。
    public func match(_ entry: JsonUINavigationStack.Entry) -> JsonUIAppRouteMatch<Route> {
        match(entry.route, params: entry.params)
    }

    /// `route` へ移るときの `route` と `params`。`nil` の `Optional` はキーを書きません。JSON にできない値
    /// （`Double.nan` など）や、合成した enum でない型は投げます。
    public func target(_ route: Route) throws -> JsonUIAppRouteTarget {
        guard supported else { throw JsonUIError("\(Route.self) is not an enum with a synthesized Codable") }
        // 合成した enum の Encodable は { "<case の名前>": { <値のラベル>: … } } の形を書く。
        let encoded = try JsonValue(encodingResponse: route)
        guard let object = encoded.objectValue, object.count == 1, let first = object.first, first.value.objectValue != nil else {
            throw JsonUIError("\(Route.self) is not an enum with a synthesized Codable")
        }
        return JsonUIAppRouteTarget(route: first.key, params: first.value)
    }
}

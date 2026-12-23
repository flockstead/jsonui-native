#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// アプリが JsonUI に渡す設定をまとめた値（Compose の `JsonUIConfiguration(…) { }` に当たる）。
///
/// 1 つ作っておき、JsonUI の画面ごとに ``SwiftUI/View/jsonUIConfiguration(_:)`` で渡します。既存の UIKit のアプリに
/// 画面を 1 つずつ入れるとき（画面ごとに `UIHostingController` を作るとき）に、修飾子を画面ごとに並べずに済みます。
///
/// ```swift
/// let jsonUI = JsonUIConfiguration(
///     dataFetcher: MyFetcher(api: apiClient),
///     actionHandler: MyActionHandler(router: router),
///     theme: appTheme,
///     issueReporter: { issue in logger.report(issue) }
/// )
/// let controller = UIHostingController(rootView: JsonUIScreenView(request: ["screen": "campaign"]).jsonUIConfiguration(jsonUI))
/// navigationController.pushViewController(controller, animated: true)
/// ```
///
/// `nil` の項目は渡さず、外側（この修飾子より外）で渡したものをそのまま使います。`components`・`fonts`・`icons` は
/// 外側で渡したものに足します（同じ名前は内側が優先する）。どの項目も、同じ名前の修飾子（`jsonUIDataFetcher(_:)` など）と
/// 同じ意味です。
public struct JsonUIConfiguration: Sendable {
    /// `data` のデータソースと `request` アクションのリクエストを送る fetcher（``SwiftUI/View/jsonUIDataFetcher(_:)``）。
    public var dataFetcher: (any JsonUIDataFetcher)?
    /// `navigate`・`back`・`openURL`・`custom` などをアプリが処理するハンドラ（``SwiftUI/View/jsonUIActionHandler(_:)``）。
    public var actionHandler: (any JsonUIActionHandler)?
    /// 式の `t(key, 値…)` が引く文言の表（``SwiftUI/View/jsonUIStrings(_:)``）。
    public var strings: JsonUIStrings?
    /// 報告を受け取る関数（``SwiftUI/View/jsonUIIssueReporter(_:)``）。
    public var issueReporter: JsonUIIssueReporter?
    /// 式から呼べるアプリの関数（``SwiftUI/View/jsonUIFunctions(_:)``）。
    public var functions: JsonUIFunctions?
    /// `@color/…` などが引くテーマ（``SwiftUI/View/jsonUITheme(_:)``）。
    public var theme: JsonUITheme?
    /// `image` を描くビューを作る関数（``SwiftUI/View/jsonUIImageProvider(_:)``）。
    public var imageProvider: JsonUIImageProvider?
    /// `async` の `loading` / `error` のスロットが無いときに描くもの（``SwiftUI/View/jsonUIAsyncPlaceholder(_:)``）。
    public var asyncPlaceholder: JsonUIAsyncPlaceholder?
    /// 組み込みでない `type` を描くビュー（``SwiftUI/View/jsonUIComponents(_:)``）。外側で渡したものに足す。
    public var components: JsonUIComponents?
    /// `fontFamily: "@font/<名前>"` が引く書体（``SwiftUI/View/jsonUIFonts(_:)``）。外側で渡したものに足す。
    public var fonts: [String: String]?
    /// `icon` の名前で引く絵（``SwiftUI/View/jsonUIIcons(_:)``）。外側で渡したものに足す。
    public var icons: [String: Image]?
    /// `video` を再生するビューを作る関数（``SwiftUI/View/jsonUIVideoProvider(_:)``）。
    public var videoProvider: JsonUIVideoProvider?
    /// `map` を描くビューを作る関数（``SwiftUI/View/jsonUIMapProvider(_:)``）。
    public var mapProvider: JsonUIMapProvider?

    /// 渡したい項目だけを指定して作る（ほかは `nil` で、外側のものを使う）。
    public init(
        dataFetcher: (any JsonUIDataFetcher)? = nil,
        actionHandler: (any JsonUIActionHandler)? = nil,
        strings: JsonUIStrings? = nil,
        issueReporter: JsonUIIssueReporter? = nil,
        functions: JsonUIFunctions? = nil,
        theme: JsonUITheme? = nil,
        imageProvider: JsonUIImageProvider? = nil,
        asyncPlaceholder: JsonUIAsyncPlaceholder? = nil,
        components: JsonUIComponents? = nil,
        fonts: [String: String]? = nil,
        icons: [String: Image]? = nil,
        videoProvider: JsonUIVideoProvider? = nil,
        mapProvider: JsonUIMapProvider? = nil
    ) {
        self.dataFetcher = dataFetcher
        self.actionHandler = actionHandler
        self.strings = strings
        self.issueReporter = issueReporter
        self.functions = functions
        self.theme = theme
        self.imageProvider = imageProvider
        self.asyncPlaceholder = asyncPlaceholder
        self.components = components
        self.fonts = fonts
        self.icons = icons
        self.videoProvider = videoProvider
        self.mapProvider = mapProvider
    }

    /// 環境に書き込む（`nil` の項目は触らない。足し合わせる項目は、それぞれの修飾子と同じ足し方にする）。
    func apply(to environment: inout EnvironmentValues) {
        if let dataFetcher { environment.jsonUIDataFetcher = dataFetcher }
        if let actionHandler { environment.jsonUIActionHandler = actionHandler }
        if let strings { environment.jsonUIStrings = strings }
        if let issueReporter { environment.jsonUIIssueReporter = issueReporter }
        if let functions { environment.jsonUIFunctions = functions }
        if let theme { environment.jsonUITheme = theme }
        if let imageProvider { environment.jsonUIImageProvider = imageProvider }
        if let asyncPlaceholder { environment.jsonUIAsyncPlaceholder = asyncPlaceholder }
        if let components { environment.jsonUIComponents = environment.jsonUIComponents.merging(components) }
        if let fonts {
            for (name, face) in fonts { environment.jsonUIFonts[Array(name.unicodeScalars)] = face }
        }
        if let icons {
            for (name, image) in icons { environment.jsonUIIcons[Array(name.unicodeScalars)] = image }
        }
        if let videoProvider { environment.jsonUIVideoProvider = videoProvider }
        if let mapProvider { environment.jsonUIMapProvider = mapProvider }
    }
}

extension View {
    /// アプリの設定（``JsonUIConfiguration``）をまとめて渡す。`nil` の項目は外側のものをそのまま使う。
    public func jsonUIConfiguration(_ configuration: JsonUIConfiguration) -> some View {
        transformEnvironment(\.self) { configuration.apply(to: &$0) }
    }
}
#endif

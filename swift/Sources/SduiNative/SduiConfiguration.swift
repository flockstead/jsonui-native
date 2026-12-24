#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// アプリが sdui-json-native に渡す設定をまとめた値（Compose の `SduiConfiguration(…) { }` に当たる）。
///
/// 1 つ作っておき、sdui-json-native の画面ごとに ``SwiftUI/View/sduiConfiguration(_:)`` で渡します。既存の UIKit のアプリに
/// 画面を 1 つずつ入れるとき（画面ごとに `UIHostingController` を作るとき）に、修飾子を画面ごとに並べずに済みます。
///
/// ```swift
/// let sdui = SduiConfiguration(
///     dataFetcher: MyFetcher(api: apiClient),
///     actionHandler: MyActionHandler(router: router),
///     theme: appTheme,
///     issueReporter: { issue in logger.report(issue) }
/// )
/// let controller = UIHostingController(rootView: SduiScreenView(request: ["screen": "campaign"]).sduiConfiguration(sdui))
/// navigationController.pushViewController(controller, animated: true)
/// ```
///
/// `nil` の項目は渡さず、外側（この修飾子より外）で渡したものをそのまま使います。`components`・`fonts`・`icons` は
/// 外側で渡したものに足します（同じ名前は内側が優先する）。どの項目も、同じ名前の修飾子（`sduiDataFetcher(_:)` など）と
/// 同じ意味です。
public struct SduiConfiguration: Sendable {
    /// `data` のデータソースと `request` アクションのリクエストを送る fetcher（``SwiftUI/View/sduiDataFetcher(_:)``）。
    public var dataFetcher: (any SduiDataFetcher)?
    /// `navigate`・`back`・`openURL`・`custom` などをアプリが処理するハンドラ（``SwiftUI/View/sduiActionHandler(_:)``）。
    public var actionHandler: (any SduiActionHandler)?
    /// 式の `t(key, 値…)` が引く文言の表（``SwiftUI/View/sduiStrings(_:)``）。
    public var strings: SduiStrings?
    /// 報告を受け取る関数（``SwiftUI/View/sduiIssueReporter(_:)``）。
    public var issueReporter: SduiIssueReporter?
    /// 式から呼べるアプリの関数（``SwiftUI/View/sduiFunctions(_:)``）。
    public var functions: SduiFunctions?
    /// `@color/…` などが引くテーマ（``SwiftUI/View/sduiTheme(_:)``）。
    public var theme: SduiTheme?
    /// `image` を描くビューを作る関数（``SwiftUI/View/sduiImageProvider(_:)``）。
    public var imageProvider: SduiImageProvider?
    /// `async` の `loading` / `error` のスロットが無いときに描くもの（``SwiftUI/View/sduiAsyncPlaceholder(_:)``）。
    public var asyncPlaceholder: SduiAsyncPlaceholder?
    /// 組み込みでない `type` を描くビュー（``SwiftUI/View/sduiComponents(_:)``）。外側で渡したものに足す。
    public var components: SduiComponents?
    /// `fontFamily: "@font/<名前>"` が引く書体（``SwiftUI/View/sduiFonts(_:)``）。外側で渡したものに足す。
    public var fonts: [String: String]?
    /// `icon` の名前で引く絵（``SwiftUI/View/sduiIcons(_:)``）。外側で渡したものに足す。
    public var icons: [String: Image]?
    /// `video` を再生するビューを作る関数（``SwiftUI/View/sduiVideoProvider(_:)``）。
    public var videoProvider: SduiVideoProvider?
    /// `map` を描くビューを作る関数（``SwiftUI/View/sduiMapProvider(_:)``）。
    public var mapProvider: SduiMapProvider?
    /// 下のタブのアイコンの画像を取る関数（``SwiftUI/View/sduiTabIconLoader(_:)``）。
    public var tabIconLoader: SduiTabIconLoader?

    /// 渡したい項目だけを指定して作る（ほかは `nil` で、外側のものを使う）。
    public init(
        dataFetcher: (any SduiDataFetcher)? = nil,
        actionHandler: (any SduiActionHandler)? = nil,
        strings: SduiStrings? = nil,
        issueReporter: SduiIssueReporter? = nil,
        functions: SduiFunctions? = nil,
        theme: SduiTheme? = nil,
        imageProvider: SduiImageProvider? = nil,
        asyncPlaceholder: SduiAsyncPlaceholder? = nil,
        components: SduiComponents? = nil,
        fonts: [String: String]? = nil,
        icons: [String: Image]? = nil,
        videoProvider: SduiVideoProvider? = nil,
        mapProvider: SduiMapProvider? = nil,
        tabIconLoader: SduiTabIconLoader? = nil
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
        self.tabIconLoader = tabIconLoader
    }

    /// 環境に書き込む（`nil` の項目は触らない。足し合わせる項目は、それぞれの修飾子と同じ足し方にする）。
    func apply(to environment: inout EnvironmentValues) {
        if let dataFetcher { environment.sduiDataFetcher = dataFetcher }
        if let actionHandler { environment.sduiActionHandler = actionHandler }
        if let strings { environment.sduiStrings = strings }
        if let issueReporter { environment.sduiIssueReporter = issueReporter }
        if let functions { environment.sduiFunctions = functions }
        if let theme { environment.sduiTheme = theme }
        if let imageProvider { environment.sduiImageProvider = imageProvider }
        if let asyncPlaceholder { environment.sduiAsyncPlaceholder = asyncPlaceholder }
        if let components { environment.sduiComponents = environment.sduiComponents.merging(components) }
        if let fonts {
            for (name, face) in fonts { environment.sduiFonts[Array(name.unicodeScalars)] = face }
        }
        if let icons {
            for (name, image) in icons { environment.sduiIcons[Array(name.unicodeScalars)] = image }
        }
        if let videoProvider { environment.sduiVideoProvider = videoProvider }
        if let mapProvider { environment.sduiMapProvider = mapProvider }
        if let tabIconLoader { environment.sduiTabIconLoader = tabIconLoader }
    }
}

extension View {
    /// アプリの設定（``SduiConfiguration``）をまとめて渡す。`nil` の項目は外側のものをそのまま使う。
    public func sduiConfiguration(_ configuration: SduiConfiguration) -> some View {
        transformEnvironment(\.self) { configuration.apply(to: &$0) }
    }
}
#endif

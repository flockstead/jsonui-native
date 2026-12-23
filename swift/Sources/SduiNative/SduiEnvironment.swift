#if canImport(SwiftUI)
import SwiftUI

/// 画像を描くビューを作る、アプリの実装。ライブラリは HTTP を叩かないので、画像の取得・キャッシュはアプリが持つ。
///
/// 既定では画像を取得せず、場所だけを取る空の枠を描く（`alt` を読み上げのラベルにする）。
///
/// ```swift
/// .sduiImageProvider { image in
///     AnyView(MyCachedImage(url: image.url, contentMode: image.contentMode, alt: image.alt))
/// }
/// ```
public typealias SduiImageProvider = @MainActor (_ image: SduiComponent.Image) -> AnyView

/// `video` を再生するビューを作る、アプリの実装（仕様 13 節）。ライブラリは動画を取得しないので、再生と取得はアプリが持つ。
/// 同梱の ``SduiAVPlayerVideo``（AVFoundation で再生する）を渡せば、そのまま再生できる。
///
/// 既定では再生せず、`poster` だけを描く。どの動画を再生するかはライブラリが決め（``SduiVideoState/shouldPlay``）、
/// プロバイダは利用者の操作・終わり・失敗を ``SduiVideoState`` の関数で知らせる。プロバイダのビューは `poster` の上に重ね、
/// 最初のコマを描けるまでは透明にする（`poster` が見えるように）。
///
/// ```swift
/// .sduiVideoProvider { state in AnyView(SduiAVPlayerVideo(state: state)) }
/// ```
public typealias SduiVideoProvider = @MainActor (_ state: SduiVideoState) -> AnyView

/// `async` の `loading` / `error` のスロットが無いときと、``SduiScreenView`` に出すものが無いときに描く、アプリの既定の
/// プレースホルダ（仕様 14.2 節）。受け取るのは `.loading` / `.error` だけ（`content` のスロットはパースで必ずあるものとし、
/// 無ければ何も描かない）。渡さなければ、`loading` は `ProgressView`、`error` は何も描かない。
/// `retry` は取得し直す（「もう一度」のボタンが呼ぶ）。`async` ならその `source` のデータソース（`reload` アクションと同じ）、
/// ``SduiScreenView`` なら画面。何度呼んでもよく、結果は待たない。
public typealias SduiAsyncPlaceholder = @MainActor (_ phase: SduiAsyncPhase, _ retry: @escaping @MainActor () -> Void) -> AnyView

private struct AsyncPlaceholderKey: EnvironmentKey {
    static let defaultValue: SduiAsyncPlaceholder? = nil
}

private struct ActionHandlerKey: EnvironmentKey {
    static let defaultValue: (any SduiActionHandler)? = nil
}

private struct DataFetcherKey: EnvironmentKey {
    static let defaultValue: (any SduiDataFetcher)? = nil
}

private struct StringsKey: EnvironmentKey {
    static let defaultValue = SduiStrings()
}

private struct IssueReporterKey: EnvironmentKey {
    // 渡し忘れても JSON の誤りに気づけるよう、開発のビルドではコンソールに出す（本番のビルドでは何もしない）。
    #if DEBUG
    static let defaultValue: SduiIssueReporter? = { issue in print("SduiNative:", issue) }
    #else
    static let defaultValue: SduiIssueReporter? = nil
    #endif
}

private struct FunctionsKey: EnvironmentKey {
    static let defaultValue = SduiFunctions()
}

private struct ThemeKey: EnvironmentKey {
    static let defaultValue: SduiTheme? = nil
}

private struct FontsKey: EnvironmentKey {
    /// 名前はコードポイントの並びで引く（Swift の String の == は正規化して比べるため。Kotlin と同じにする）。
    static let defaultValue: [[Unicode.Scalar]: String] = [:]
}

private struct IconsKey: EnvironmentKey {
    /// 名前はコードポイントの並びで引く（Swift の String の == は正規化して比べるため。Kotlin と同じにする）。
    static var defaultValue: [[Unicode.Scalar]: Image] { [:] }
}

private struct ImageProviderKey: EnvironmentKey {
    static let defaultValue: SduiImageProvider? = nil
}

private struct VideoProviderKey: EnvironmentKey {
    static let defaultValue: SduiVideoProvider? = nil
}

extension EnvironmentValues {
    var sduiIcons: [[Unicode.Scalar]: Image] {
        get { self[IconsKey.self] }
        set { self[IconsKey.self] = newValue }
    }

    var sduiFonts: [[Unicode.Scalar]: String] {
        get { self[FontsKey.self] }
        set { self[FontsKey.self] = newValue }
    }

    var sduiActionHandler: (any SduiActionHandler)? {
        get { self[ActionHandlerKey.self] }
        set { self[ActionHandlerKey.self] = newValue }
    }

    var sduiDataFetcher: (any SduiDataFetcher)? {
        get { self[DataFetcherKey.self] }
        set { self[DataFetcherKey.self] = newValue }
    }

    var sduiStrings: SduiStrings {
        get { self[StringsKey.self] }
        set { self[StringsKey.self] = newValue }
    }

    var sduiIssueReporter: SduiIssueReporter? {
        get { self[IssueReporterKey.self] }
        set { self[IssueReporterKey.self] = newValue }
    }

    var sduiFunctions: SduiFunctions {
        get { self[FunctionsKey.self] }
        set { self[FunctionsKey.self] = newValue }
    }

    var sduiTheme: SduiTheme? {
        get { self[ThemeKey.self] }
        set { self[ThemeKey.self] = newValue }
    }

    var sduiAsyncPlaceholder: SduiAsyncPlaceholder? {
        get { self[AsyncPlaceholderKey.self] }
        set { self[AsyncPlaceholderKey.self] = newValue }
    }

    var sduiImageProvider: SduiImageProvider? {
        get { self[ImageProviderKey.self] }
        set { self[ImageProviderKey.self] = newValue }
    }

    var sduiVideoProvider: SduiVideoProvider? {
        get { self[VideoProviderKey.self] }
        set { self[VideoProviderKey.self] = newValue }
    }
}

extension View {
    /// `fontFamily: "@font/<名前>"` が引く書体を渡す（名前 → フォントの名前（`Font.custom` に渡すもの）。仕様 12 節）。
    /// 外側で渡したものに足す（同じ名前は内側が優先する）。登録の無い名前は標準の書体で描く。名前は正規化せず、
    /// コードポイントの並びで比べる。
    public func sduiFonts(_ fonts: [String: String]) -> some View {
        transformEnvironment(\.sduiFonts) { current in
            for (name, face) in fonts { current[Array(name.unicodeScalars)] = face }
        }
    }

    /// `icon` の名前で引く絵を渡す（名前 → `Image`。仕様 13.5 節）。組み込みの絵（SF Symbols）を上書きし、新しい名前を足す。
    /// 外側で渡したものに足す（同じ名前は内側が優先する）。絵はテンプレートとして `color` で塗り替える。
    public func sduiIcons(_ icons: [String: Image]) -> some View {
        transformEnvironment(\.sduiIcons) { current in
            for (name, image) in icons { current[Array(name.unicodeScalars)] = image }
        }
    }

    /// `navigate`・`openURL`・`custom` などをアプリが処理するハンドラを渡す。
    public func sduiActionHandler(_ handler: any SduiActionHandler) -> some View {
        environment(\.sduiActionHandler, handler)
    }

    /// アプリのアクションの型（`SduiAppAction`）で `custom` を受ける。名前が型にある `custom` だけを読んで `perform` に渡し、
    /// ほかは外側（この修飾子より外に書いた `sduiActionHandler(_:)`）のハンドラに渡す（`SduiAppActions`）。
    /// `params` の形が合わないときは、外側の `sduiIssueReporter(_:)` に `invalidAction` を報告する。
    ///
    /// ```swift
    /// SduiView(document: doc)
    ///     .sduiAppActions(AppAction.self) { action in
    ///         switch action {
    ///         case let .addFavorite(id): try await favorites.add(id)
    ///         case .logout: await session.logout()
    ///         }
    ///     }
    ///     .sduiActionHandler(navigation) // navigate・track など
    /// ```
    public func sduiAppActions<Action: SduiAppAction>(
        _ type: Action.Type,
        perform: @escaping @MainActor @Sendable (Action) async throws -> Void
    ) -> some View {
        modifier(SduiAppActionsModifier<Action>(handler: { next, report in
            SduiAppActions(Action.self, next: next, report: report, perform: perform)
        }))
    }

    /// 型で宣言したアプリのアクション（``SduiAppAction``）を受け、`result` が返した値を `custom` の `onSuccess` の `result`
    /// にする。ラベル `result:` を付けて渡す（ラベルの無い後ろのクロージャは、`Void` で読めるなら上の
    /// ``sduiAppActions(_:perform:)`` を選ぶ）。
    ///
    /// ```swift
    /// .sduiAppActions(AppAction.self, result: { action in
    ///     switch action {
    ///     case .pickAddress: try await addressPicker.pick()
    ///     }
    /// })
    /// ```
    @_disfavoredOverload
    public func sduiAppActions<Action: SduiAppAction>(
        _ type: Action.Type,
        result: @escaping @MainActor @Sendable (Action) async throws -> any Encodable
    ) -> some View {
        modifier(SduiAppActionsModifier<Action>(handler: { next, report in
            SduiAppActions(Action.self, next: next, report: report, result: result)
        }))
    }

    /// `data` のデータソースと `request` アクションのリクエストを送る fetcher を渡す（ライブラリは HTTP を叩かない）。
    /// 渡さなければ、データソースは `no fetcher` の失敗、`request` は `actionNotHandled` になる（仕様 9・11 節）。
    public func sduiDataFetcher(_ fetcher: any SduiDataFetcher) -> some View {
        environment(\.sduiDataFetcher, fetcher)
    }

    /// 式の `t(key, 値…)` が引く文言の表を渡す（仕様 16 節）。言語を切り替えるアプリは、今の言語の文言を引く関数で作る。
    public func sduiStrings(_ strings: SduiStrings) -> some View {
        environment(\.sduiStrings, strings)
    }

    /// 報告（パースの問題・式のエラー・読めない props・アクションの失敗）を受け取る。メインスレッドから呼ばれる。
    /// 渡さなければ、開発のビルド（`DEBUG`）ではコンソールに出し、本番のビルドでは捨てる。
    public func sduiIssueReporter(_ report: @escaping SduiIssueReporter) -> some View {
        environment(\.sduiIssueReporter, report)
    }

    /// 式から呼べるアプリの関数を渡す。
    public func sduiFunctions(_ functions: SduiFunctions) -> some View {
        environment(\.sduiFunctions, functions)
    }

    /// `@color/…`・`@space/…`・`@radius/…`・`@typography/…`・`@style/…` が引くテーマを渡す。
    public func sduiTheme(_ theme: SduiTheme) -> some View {
        environment(\.sduiTheme, theme)
    }

    /// `async` の `loading` / `error` のスロットが無いときに描くものを渡す。
    public func sduiAsyncPlaceholder(_ placeholder: @escaping SduiAsyncPlaceholder) -> some View {
        environment(\.sduiAsyncPlaceholder, placeholder)
    }

    /// `image` を描くビューを作る関数を渡す（画像の取得はアプリが行う）。
    public func sduiImageProvider(_ provider: @escaping SduiImageProvider) -> some View {
        environment(\.sduiImageProvider, provider)
    }

    /// `video` を再生するビューを作る関数を渡す（動画の取得と再生はアプリが行う。同梱の ``SduiAVPlayerVideo`` も使える）。
    public func sduiVideoProvider(_ provider: @escaping SduiVideoProvider) -> some View {
        environment(\.sduiVideoProvider, provider)
    }
}

/// 外側のハンドラを `next` にして、`SduiAppActions` を中に渡す。
private struct SduiAppActionsModifier<Action: SduiAppAction>: ViewModifier {
    /// 外側のハンドラと報告先から、型のハンドラを作る。
    let handler: @MainActor (_ next: (any SduiActionHandler)?, _ report: SduiIssueReporter?) -> SduiAppActions<Action>
    @Environment(\.sduiActionHandler) private var outer
    @Environment(\.sduiIssueReporter) private var report

    func body(content: Content) -> some View {
        content.environment(\.sduiActionHandler, handler(outer, report))
    }
}
#endif

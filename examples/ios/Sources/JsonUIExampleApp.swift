import JsonUI
import SwiftUI

/// サンプルの一覧・画面・URL のデモを出すアプリ（Android の `examples/android` と同じ構成）。
@main
struct JsonUIExampleApp: App {
    var body: some Scene {
        WindowGroup {
            SampleList()
        }
    }
}

/// アプリが自分で描く画面（JsonUI でない画面）の行き先を型で宣言したもの（Android の `SampleRoute` と同じ宣言）。
/// JSON の `navigate` の `route` は case の名前（`CodingKeys` で変えたものはその名前）。配信の画面は型に並べず、名前の文字のまま開く。
enum SampleRoute: JsonUIAppRoute, Hashable {
    /// 一覧の画面（履歴のいちばん下）。`navigate` の `home`（`presentation: "root"` でログアウトのあとなど）もここ。
    case home
    /// Web エディタで公開した画面の一覧。
    case published

    enum CodingKeys: String, CodingKey {
        case home
        case published = "Web エディタで公開した画面"
    }
}

/// サンプルのアプリの画面の型。`params` の形が合わない行き先は、ログに出す。
let sampleRoutes = JsonUIAppRoutes(SampleRoute.self) { issue in print("JsonUI:", issue) }

extension JsonUINavigator {
    /// アプリの画面へ移る（行き先の名前と `params` は型から作る）。
    @discardableResult
    func navigate(_ route: SampleRoute) -> Bool {
        do {
            let target = try sampleRoutes.target(route)
            return navigate(target.route, params: target.params)
        } catch {
            print("JsonUI: cannot open \(route):", error)
            return false
        }
    }
}

/// 一覧のホストが URL から開く画面の対応（同梱の `links.json`。Android のサンプルと同じ表）。読めなければログに出して空。
let exampleLinks: JsonUIDeepLinks = {
    do {
        guard let url = Bundle.main.url(forResource: "links", withExtension: "json") else {
            print("JsonUI: links.json is not bundled")
            return .empty
        }
        let links = try JsonUIDeepLinks.parse(Data(contentsOf: url))
        links.issues.forEach { print("JsonUI: links:", $0) }
        return links
    } catch {
        print("JsonUI: cannot read links.json:", error)
        return .empty
    }
}()

/// 一覧の画面の名前（履歴のいちばん下）。値の無い case なので作れないことは無いが、作れなければログに出して `home` にする。
let homeRoute: String = {
    do {
        return try sampleRoutes.target(.home).route
    } catch {
        print("JsonUI: cannot name the home route:", error)
        return "home"
    }
}()

/// アプリが JsonUI に渡す実装。実装は 1 回だけ作る（描き直しのたびに作ると、開いている画面も描き直される）。
@MainActor
final class AppModel: ObservableObject {
    let messages = Messages()
    private(set) lazy var handler = DemoHandler(show: { [messages] in messages.show($0) })
    /// 型で宣言したアプリの処理（`DemoAction`）。知らせを出し、出した文言を `custom` の `onSuccess` の `result` に返す。
    var performAction: @MainActor @Sendable (DemoAction) async throws -> any Encodable {
        { [messages] action in
            messages.show(action.message)
            return action.message
        }
    }
}

/// サンプルの一覧から画面を開くアプリ。遷移はライブラリ標準の `JsonUINavigationHost`（`NavigationStack` とシート）に任せる。
/// JSON の `navigate` も一覧のタップも同じ履歴に積み、`presentation: "modal"` の画面はシートで出して × で閉じる
/// （Android のサンプルと同じ構成）。
struct SampleList: View {
    @StateObject private var model = AppModel()
    /// 全画面で出している公開アプリ。
    @State private var openedApp: OpenedApp?
    /// 全画面で出している UIKit のアプリの見本（#893）。
    @State private var showsUIKit = false
    /// OS から届いた URL（`jsonui-example://…`）。開けたかどうかが返ったら消す（同じ URL を続けて開けるように）。
    @State private var link: String?

    var body: some View {
        // アプリの画面・公開画面の名前（エディタの矢印の行き先）だけを開く。ほかの行き先はハンドラ（知らせ）へ。
        // URL は、公開アプリを開いていればそのアプリ（骨格の links）で、開いていなければ一覧の対応（links.json）で引く。
        JsonUINavigationHost(root: homeRoute, canOpen: {
            sampleRoutes.contains($0) || isPublishedScreenName($0)
        }, links: exampleLinks, link: openedApp == nil ? link : nil, onLink: linkHandled) { entry, navigator in
            screen(entry, navigator)
        }
        // 開いた画面すべてに、アプリの実装を渡す（ライブラリは HTTP を叩かない）。
        .jsonUIDataFetcher(DemoFetcher.shared)
        // 型で宣言したアプリの処理（DemoAction）。出した知らせの文言を、画面の onSuccess の result に返す。ほかは外側の DemoHandler へ。
        .jsonUIAppActions(DemoAction.self, result: model.performAction)
        .jsonUIActionHandler(model.handler)
        .jsonUIIssueReporter { issue in print("JsonUI:", issue) }
        .jsonUIImageProvider { image in AnyView(SampleImage(image: image)) }
        // 動画は同梱の AVFoundation のプロバイダで再生する（選んだときだけ取得する）。
        .jsonUIVideoProvider { state in AnyView(JsonUIAVPlayerVideo(state: state)) }
        .jsonUIMapProvider { state in AnyView(JsonUIMapKitMap(state: state)) }
        .overlay(alignment: .top) { MessageView(messages: model.messages) }
        // 冷えた起動（URL で起動した）ときも、温かいとき（動いているところに URL が来た）も、ここに届く。
        .onOpenURL { url in link = url.absoluteString }
        // 測るモード（scripts/measure-ios.sh）。起動したら決めた画面を開く。
        .onAppear {
            guard MeasureMode.start() else { return }
            if let app = MeasureMode.app { openedApp = OpenedApp(name: app) } else { link = MeasureMode.url }
        }
        .fullScreenCover(item: $openedApp) { opened in
            PublishedApp(name: opened.name, link: link, onLink: linkHandled) { openedApp = nil }
                .jsonUIDataFetcher(DemoFetcher.shared)
                .jsonUIAppActions(DemoAction.self, result: model.performAction)
                .jsonUIActionHandler(model.handler)
                .jsonUIIssueReporter { issue in print("JsonUI:", issue) }
                .jsonUIImageProvider { image in AnyView(SampleImage(image: image)) }
                .jsonUIVideoProvider { state in AnyView(JsonUIAVPlayerVideo(state: state)) }
                .jsonUIMapProvider { state in AnyView(JsonUIMapKitMap(state: state)) }
                .overlay(alignment: .top) { MessageView(messages: model.messages) }
        }
    }

    /// URL を開き終えた。開けなければ知らせを出す（本物のアプリでは、ブラウザで開くなどを決める）。
    private func linkHandled(_ url: String, _ opened: Bool) {
        link = nil
        if !opened { model.messages.show("開けない URL です: \(url)") }
    }

    /// 履歴の 1 項目の画面。アプリの画面（型にある名前）・公開画面（それ以外の名前）。
    @ViewBuilder
    private func screen(_ entry: JsonUINavigationStack.Entry, _ navigator: JsonUINavigator) -> some View {
        switch sampleRoutes.match(entry) {
        case .route(.home):
            List {
                ForEach(HomeSection.all) { section in
                    Section(section.title) {
                        ForEach(section.items) { item in
                            Button {
                                switch item.target {
                                case let .route(route): _ = navigator.navigate(route)
                                case let .sample(route): navigator.navigate(route)
                                case let .app(name): openedApp = OpenedApp(name: name)
                                case .uikit: showsUIKit = true
                                }
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.title).foregroundStyle(.primary)
                                    Text(item.subtitle).font(.subheadline).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("JsonUI サンプル")
            .fullScreenCover(isPresented: $showsUIKit) {
                UIKitEmbeddingSample { showsUIKit = false }.ignoresSafeArea()
            }
        case .route(.published): PublishedScreenList(open: { _ = navigator.navigate($0) }, openApp: { openedApp = OpenedApp(name: $0) })
        // アプリの画面の名前だが params の形が合わない（JSON の誤り。報告はログに出した）。
        case let .invalid(reason): Text(reason).foregroundStyle(.secondary).padding()
        // 公開画面。`navigate` の `params` は、画面の式から `env.route.<名前>` で読める。
        case .other: PublishedScreen(name: entry.route, params: entry.params)
        }
    }
}

/// 最初の画面の区切り（Android の `HOME_SECTIONS` と同じ）。部品カタログ（部品ごとに 1 画面）・既存のアプリに
/// 入れる見本・エディタで公開した画面など。カタログなどの画面は、配信（Web エディタで公開したもの）から読む。
struct HomeSection: Identifiable {
    /// 一覧の 1 行。
    struct Item: Identifiable {
        /// 開く先。履歴に積む公開画面・アプリの画面か、全画面で出す公開したアプリ。
        enum Target: Hashable {
            case route(String)
            case sample(SampleRoute)
            case app(String)
            /// 既存の UIKit のアプリに JsonUI の画面を 1 つ入れる見本（全画面で出す）。
            case uikit
        }

        let title: String
        let subtitle: String
        let target: Target
        var id: Target { target }
    }

    let title: String
    let items: [Item]
    var id: String { title }

    static let all: [HomeSection] = [
        HomeSection(title: "部品カタログ", items: [
            Item(title: "部品カタログ", subtitle: "組み込みの部品とアクションを 1 つずつ", target: .app("catalog")),
        ]),
        HomeSection(title: "既存のアプリに入れる", items: [
            Item(title: "UIKit のアプリに 1 画面", subtitle: "UINavigationController に JSON の画面を積み、バーと戻る結果をつなぐ", target: .uikit),
        ]),
        HomeSection(title: "Web エディタ", items: [
            Item(title: publishedRoute, subtitle: "エディタで公開した画面・アプリをすぐ確かめる", target: .sample(.published)),
        ]),
    ]
}

/// 画面の上端（状態バーの下）に 2 秒出す知らせ（`toast`・`navigate` などの見本。Android の `SampleMessages` と同じ位置・長さ）。
/// 下に出すと、下に固定したボタン（カートに入れる）やタブのバーに重なって隠すので、上端に出す（#765）。
@MainActor
final class Messages: ObservableObject {
    @Published private(set) var text: String?
    private var hide: Task<Void, Never>?

    func show(_ text: String) {
        self.text = text
        hide?.cancel()
        hide = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            self?.text = nil
        }
    }
}

/// 知らせだけを見る（知らせが変わっても、一覧や開いている画面は描き直さない）。
struct MessageView: View {
    @ObservedObject var messages: Messages

    var body: some View {
        if let text = messages.text {
            Text(text)
                .padding(12)
                .background(.regularMaterial, in: Capsule())
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}

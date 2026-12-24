import SduiNative
import SwiftUI

/// 商品の画面。JSON は同梱の guide-coffee.json、データは CoffeeFetcher、押したときの動きは CoffeeActions が受け持つ。
struct GuideCoffeeScreen: View {
    private static let document = Result {
        guard let url = Bundle.main.url(forResource: "guide-coffee", withExtension: "json") else { throw SduiError("guide-coffee.json is not bundled") }
        return try SduiDocument.parse(Data(contentsOf: url))
    }

    let productId: String
    @State private var message: String?

    var body: some View {
        switch Self.document {
        case let .success(document):
            SduiView(document: document, env: ["route": ["productId": .string(productId)]])
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .sduiDataFetcher(CoffeeFetcher())
                .sduiActionHandler(CoffeeActions { message = $0 })
                .sduiImageProvider { image in AnyView(CoffeeImage(image: image)) }
                .sduiTheme(coffeeTheme)
                .sduiIssueReporter { issue in print("SDUI: \(issue)") } // 本番では集計に送る
                .alert(message ?? "", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {}
        case let .failure(error):
            Text(String(describing: error))
        }
    }
}

/// 取得。ここでは決まった答えを返す。本物のアプリでは API を呼び、応答の本文を `JsonValue.parse` で読んで返す。
struct CoffeeFetcher: SduiDataFetcher {
    func fetch(_ request: JsonValue) async throws -> JsonValue {
        switch request["endpoint"]?.stringValue {
        case "product":
            return [
                "id": request["params"]?["id"] ?? .null,
                "name": "深煎りブレンド",
                "price": 680,
                "imageUrl": "https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=1200&h=900&fit=crop",
            ]
        case "cart.add":
            return ["count": 1]
        default:
            throw SduiError("unknown request")
        }
    }
}

/// 押したときの動き。ここでは文字で知らせるだけにする。本物のアプリでは `navigate` で画面を開く。
struct CoffeeActions: SduiActionHandler {
    let show: @MainActor (String) -> Void

    @MainActor
    func handle(_ action: SduiAction) async -> SduiActionResult {
        switch action {
        case let .toast(message):
            show(message.stringValue ?? "")
            return .handled()
        case let .navigate(route, _, _, _):
            show("\(route.stringValue ?? "") を開きます")
            return .handled()
        default:
            return .notHandled
        }
    }
}

/// 画像。大きさは JSON で決まる枠に合わせ、はみ出した所は切る。
struct CoffeeImage: View {
    let image: SduiComponent.Image

    var body: some View {
        Color.clear
            .overlay {
                AsyncImage(url: image.url.flatMap { URL(string: $0) }) { loaded in
                    loaded.resizable().aspectRatio(contentMode: image.contentMode == .fill ? .fill : .fit)
                } placeholder: {
                    Color.gray.opacity(0.15)
                }
            }
            .clipped()
            .accessibilityElement()
            .accessibilityAddTraits(.isImage)
            .accessibilityLabel(image.alt ?? "")
            .accessibilityHidden(image.alt == nil)
    }
}

/// アプリのデザインの値。JSON からは `@color/price` のように名前で読む。`button` は、書かなくてもこの見た目になる。
let coffeeTheme = SduiTheme(
    colors: ["brand": SduiColor(red: 0x6B, green: 0x4A, blue: 0x2F), "price": SduiColor(red: 0xB3, green: 0x26, blue: 0x1E)],
    styles: [
        "primaryButton": ["background": "@color/brand", "color": "#FFFFFF", "cornerRadius": 12, "padding": ["horizontal": 20, "vertical": 12]],
        "link": ["background": "#00000000", "color": "@color/brand", "padding": 0],
    ],
    defaults: ["button": ["primaryButton"]]
)

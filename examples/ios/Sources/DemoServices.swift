import JsonUI
import UIKit

enum DemoFetcher {
    /// サンプルの取得係。`demo-responses.json` の値を返す。
    static let shared: any JsonUIDataFetcher =
        DemoTableFetcher()
}

/// リクエストに `demo-responses.json` の値を返す（`endpoint` で引く。`params` は見ない）。
/// 本物のアプリでは、ここも自分の API クライアントを呼ぶ。読み込み中の表示が見えるよう、少し待ってから返す。
struct DemoTableFetcher: JsonUIDataFetcher {
    /// 1 回だけ読む（読めなければ、取得のたびにその失敗を返す）。
    private let responses: Result<JsonValue, JsonUIError>

    init() {
        if let url = Bundle.main.url(forResource: "demo-responses", withExtension: "json"),
           let data = try? Data(contentsOf: url), let table = try? JsonValue.parse(data) {
            responses = .success(table)
        } else {
            responses = .failure(JsonUIError("cannot read demo-responses.json"))
        }
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        try await Task.sleep(for: .milliseconds(600))
        guard let endpoint = request["endpoint"]?.stringValue else { throw JsonUIError("request has no endpoint") }
        let table = try responses.get()
        guard let value = table[endpoint] else { throw JsonUIError("unknown endpoint: \(endpoint)", data: .string(endpoint)) }
        return value
    }
}

/// ライブラリが処理しないアクションを、サンプルでは知らせ・ブラウザに写す（Android のサンプルと同じ）。型で宣言した `custom`
/// は内側の `DemoAction` が受け、ここには型に無い名前の `custom`（エディタで公開した画面のものなど）だけが来る。`navigate`・`back` は
/// `JsonUINavigationHost` が処理し、開かない行き先と最初の画面での `back` だけがここに来る。
struct DemoHandler: JsonUIActionHandler {
    let show: @MainActor @Sendable (String) -> Void

    private static let openableSchemes: Set<String> = ["http", "https", "mailto", "tel"]

    @MainActor
    func handle(_ action: JsonUIAction) async -> JsonUIActionResult {
        switch action {
        case let .navigate(route, _, _, _):
            show("navigate: \(route.stringValue ?? route.canonicalJSON)")
            return .handled()
        case let .openURL(url):
            // URL はサーバの JSON が決めるので、開けなくても落とさない。
            // 開いてよいスキームだけにする（ほかのアプリを勝手に起こす URL を通さない）。本番のアプリではホストも確かめる。
            guard let text = url.stringValue, let target = URL(string: text), Self.openableSchemes.contains(target.scheme?.lowercased() ?? "") else {
                return .failed(JsonUIError("bad url"))
            }
            let opened = await UIApplication.shared.open(target)
            return opened ? .handled() : .failed(JsonUIError("cannot open: \(text)"))
        case let .toast(message):
            show(message.stringValue ?? "")
            return .handled()
        case let .track(name, params):
            print("JsonUI: track", name.canonicalJSON, params.canonicalJSON)
            return .handled()
        case let .custom(name, params, _, _):
            show(params["message"]?.stringValue ?? name)
            return .handled()
        case let .alert(title, message, buttons, style):
            return await showAlert(title: title, message: message, buttons: buttons, style: style)
        default:
            return .notHandled
        }
    }
}

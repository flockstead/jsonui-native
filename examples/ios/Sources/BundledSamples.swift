import Foundation
import SduiNative

/// アプリに同梱した見本の画面（`tools/editor/samples`）で、配信の代わりに答える（Android の `SampleAssets` と同じ）。
/// `path` は配信の `/v1/` より後ろ。無ければ配信と同じく、状態コード 404 を `data` に入れて失敗にする。
func bundledSample(_ path: String) throws -> Data {
    let notFound = SduiError("HTTP 404", data: .number(404))
    guard let root = Bundle.main.url(forResource: "samples", withExtension: nil) else {
        print("SduiNative: samples is not bundled")
        throw notFound
    }
    let files = FileManager.default
    let top = try files.contentsOfDirectory(atPath: root.path)
    /// 画面名 → `<アプリ>/<画面>.json`。
    var screens: [String: String] = [:]
    for directory in top where !directory.contains(".") {
        for file in try files.contentsOfDirectory(atPath: root.appendingPathComponent(directory).path) where file.hasSuffix(".json") {
            screens[String(file.dropLast(".json".count))] = "\(directory)/\(file)"
        }
    }
    let parts = path.split(separator: "/", maxSplits: 1).map(String.init)
    let name = parts.count == 2 ? parts[1] : ""
    let file: String?
    switch parts.first {
    case "manifest":
        // 配信の manifest と同じ形（`screens`・`apps`・`components` の名前の表）。
        func table(_ names: [String]) -> [String: [String: String]] { Dictionary(uniqueKeysWithValues: names.map { ($0, [:]) }) }
        func names(_ suffix: String) -> [String] { top.filter { $0.hasSuffix(suffix) }.map { String($0.dropLast(suffix.count)) } }
        return try JSONEncoder().encode([
            "screens": table(Array(screens.keys)), "apps": table(names(".app.json")), "components": table(names(".components.json")),
        ])
    case "theme": file = "catalog.theme.json"
    case "screens": file = screens[name]
    case "apps": file = "\(name).app.json"
    case "themes": file = "\(name).theme.json"
    case "components": file = "\(name).components.json"
    default: file = nil
    }
    guard let file, let data = files.contents(atPath: root.appendingPathComponent(file).path) else { throw notFound }
    return data
}

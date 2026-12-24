import Foundation
import SduiNative
@testable import SduiExample

/// スクショのテストが描く、見本の画面（`tools/editor/samples`）の読み込み（Android の `SampleScreens` と同じ）。
///
/// シミュレータの上のテストは Mac のファイルを読めるので、リポジトリの中の見本をそのまま読む（バンドルに写さない）。
/// 見本の画面はファイル名が画面名で、`<アプリ>.app.json` があるアプリは下のタブの骨格で描く。
enum SampleScreens {
    /// 撮るときの `env.now`（2026-11-28T12:00:00+09:00）。今の時刻で進めると、カウントダウンの画面が撮るたびに変わる。Android の `SampleScreens.fixedNow` と同じ。
    static let fixedNow: Int64 = 1_795_834_800_000

    /// リポジトリのいちばん上。CI ではビルドとテストを別の場所のチェックアウトで行うので、台本が `SDUI_REPOSITORY` で渡す。
    /// 渡されなければ、このファイル（`examples/ios/Tests/` にある）の場所から決める。
    static let repository = ProcessInfo.processInfo.environment["SDUI_REPOSITORY"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        ?? URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static let samples = repository.appendingPathComponent("tools/editor/samples")

    /// 見本のアプリの名前（`samples/` の下のフォルダ。並びはテストの順を決まったものにするため）。
    static func apps() throws -> [String] {
        try FileManager.default.contentsOfDirectory(at: samples, includingPropertiesForKeys: [.isDirectoryKey])
            .filter { (try? $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }
            .map(\.lastPathComponent)
            .sorted()
    }

    /// アプリの画面名（ファイル名から `.json` を除いたもの）。
    static func screens(_ app: String) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: samples.appendingPathComponent(app).path)
            .filter { $0.hasSuffix(".json") }
            .map { String($0.dropLast(".json".count)) }
            .sorted()
    }

    /// 期待画像を撮り続ける画面か。部品カタログの `examples/shared/catalog-pictures.json` に書いた画面だけ（OS 標準の部品・絵の
    /// 中身・影・ぼかし・グラデーションなど、描画の記録 ``PaintRecord`` が書けない見た目を見せる画面）。ほかのカタログの画面と
    /// アプリの見本は、記録と配置・色の検査で確かめる（Android の `SampleScreens.pictured` と同じ表）。
    static func pictured(_ app: String, _ screen: String) throws -> Bool {
        guard app == "catalog" else { return false }
        let file = repository.appendingPathComponent("examples/shared/catalog-pictures.json")
        let table = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any]
        guard let screens = table?["screens"] as? [String: Any] else {
            throw CocoaError(.fileReadCorruptFile, userInfo: [NSFilePathErrorKey: file.path])
        }
        return screens[screen] != nil
    }

    /// 画面を読む。読んだものは覚えて使い回す（スクショのテストは 1 枚描くたびにアプリの全画面を読み直していて、部品カタログ（約 65 画面）では
    /// 1 枚あたり 65 回、全部の段で 2 万回ほど読んでいた。見本のファイルはテストの間に変わらない）。
    static func document(_ app: String, _ screen: String) throws -> SduiDocument {
        try documents.value("\(app)/\(screen)") {
            try SduiDocument.parse(Data(contentsOf: samples.appendingPathComponent("\(app)/\(screen).json")), componentLibrary: componentLibrary)
        }
    }

    /// 読んだ画面（``document(_:_:)``）。
    private static let documents = DocumentCache()

    /// 画面の JSON を [mutate] で書き換えてから読む（過去の崩れを戻した版。``SampleScreenshotTests`` の `testDarkBadgeRegression`）。
    static func document(_ app: String, _ screen: String, mutate: (NSMutableDictionary) -> Void) throws -> SduiDocument {
        try SduiDocument.parse(JSONSerialization.data(withJSONObject: json(app, screen, mutate: mutate)), componentLibrary: componentLibrary)
    }

    /// 画面の JSON そのもの（[mutate] で書き換えた後）。テストが書いた props を場所から引く（``BandCheck``）。
    static func json(_ app: String, _ screen: String, mutate: (NSMutableDictionary) -> Void = { _ in }) throws -> NSMutableDictionary {
        let data = try Data(contentsOf: samples.appendingPathComponent("\(app)/\(screen).json"))
        guard let json = try JSONSerialization.jsonObject(with: data, options: [.mutableContainers]) as? NSMutableDictionary else {
            throw CocoaError(.fileReadCorruptFile)
        }
        mutate(json)
        return json
    }

    /// 配信の部品の束（`<名前>.components.json`、`/v1/components/<名前>` に置くもの）を、アプリと同じく 1 つにまとめたもの。
    static let componentLibrary: SduiComponentLibrary = {
        let files = (try? FileManager.default.contentsOfDirectory(atPath: samples.path)) ?? []
        let libraries = files.filter { $0.hasSuffix(".components.json") }.compactMap { file -> (name: String, json: JsonValue)? in
            guard let data = try? Data(contentsOf: samples.appendingPathComponent(file)), let json = try? JsonValue.parse(data) else { return nil }
            return (String(file.dropLast(".components.json".count)), json)
        }
        return mergedComponentLibrary(libraries)
    }()

    /// スクショのテストの取得係。
    static func fetcher() throws -> any SduiDataFetcher {
        try SampleTableFetcher()
    }

    /// アプリの骨格（無ければ `nil`。骨格の無い見本は画面の履歴だけで描く）。
    static func appDocument(_ app: String) throws -> SduiAppDocument? {
        let url = samples.appendingPathComponent("\(app).app.json")
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try SduiAppDocument.parse(Data(contentsOf: url))
    }

    /// アプリの画面を描くテーマ。骨格が `theme` を書いていればその名前のテーマ（`<名前>.theme.json`、配信の `/v1/themes/<名前>`）、
    /// 書いていなければ既定のテーマ（`catalog.theme.json`、配信の `/v1/theme`）。見本のアプリと同じ選び方。
    static func theme(_ app: String, report: @escaping SduiIssueReporter) throws -> SduiTheme {
        let file = try appDocument(app)?.theme.map { "\($0).theme.json" } ?? "catalog.theme.json"
        let data = try Data(contentsOf: samples.appendingPathComponent(file))
        return SduiTheme.parse(try JsonValue.parse(data), report: report)
    }
}

/// 見本のアプリの取得係（``DemoFetcher`` と同じ答え）を、ネットワークを使わず待たずに返す。`demo-responses.json` の値を `endpoint` で引く。
struct SampleTableFetcher: SduiDataFetcher {
    private let responses: JsonValue

    init() throws {
        let file = SampleScreens.repository.appendingPathComponent("examples/shared/demo-responses.json")
        responses = try JsonValue.parse(Data(contentsOf: file))
    }

    func fetch(_ request: JsonValue) async throws -> JsonValue {
        guard let endpoint = request["endpoint"]?.stringValue else { throw SduiError("request has no endpoint") }
        guard let value = responses[endpoint] else { throw SduiError("unknown endpoint: \(endpoint)") }
        return value
    }
}

/// 読んだ画面を覚える箱（テストはメインスレッドの外からも読むので、鍵をかけて使う）。
private final class DocumentCache: @unchecked Sendable {
    private let lock = NSLock()
    private var documents: [String: SduiDocument] = [:]

    func value(_ key: String, _ make: () throws -> SduiDocument) throws -> SduiDocument {
        lock.lock()
        defer { lock.unlock() }
        if let document = documents[key] { return document }
        let document = try make()
        documents[key] = document
        return document
    }
}

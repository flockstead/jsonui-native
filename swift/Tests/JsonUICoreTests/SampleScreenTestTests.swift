import Foundation
import XCTest
@testable import JsonUICore

/// ライブラリ自身の見本の画面（`tools/editor/samples`）の画面のユニットテスト（`tools/editor/screen-tests`、#1125）を
/// Swift のコアの実行器で回す。Kotlin は同じファイルを `jsonui-test.jar` のコマンドで回す（`SampleScreenTestsTest`）。
///
/// コマンドの `--data`（データの契約 `examples/shared/data-contract.json`）と `--component-library`（`<アプリ>.components.json`）と
/// 同じく、テストの `given.data` に書いていないデータソースは契約の見本の応答で始め、画面は部品の束と読む。
final class SampleScreenTestTests: XCTestCase {
    private static let repo = Samples.root.deletingLastPathComponent().deletingLastPathComponent()
    private static let screens = repo.appendingPathComponent("tools/editor/samples")
    private static let tests = repo.appendingPathComponent("tools/editor/screen-tests")
    private static let contract = repo.appendingPathComponent("examples/shared/data-contract.json")

    @MainActor
    func testSampleScreens() async throws {
        let responses = try Self.contractResponses()
        let apps = try FileManager.default
            .contentsOfDirectory(at: Self.tests, includingPropertiesForKeys: [.isDirectoryKey])
            .filter { (try? $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
        XCTAssertTrue(apps.contains { $0.lastPathComponent == "catalog" }, "見本のテストのフォルダが見つからない: \(Self.tests.path)")
        var total = 0
        var failures: [String] = []
        for app in apps {
            let libraryURL = Self.screens.appendingPathComponent("\(app.lastPathComponent).components.json")
            let library = FileManager.default.fileExists(atPath: libraryURL.path)
                ? try JsonUIComponentLibrary.parse(Data(contentsOf: libraryURL))
                : JsonUIComponentLibrary.empty
            // コマンドと同じく、入れ子のフォルダも読み、アプリのフォルダからの相対パスの順に回す。
            let files = (FileManager.default.enumerator(at: app, includingPropertiesForKeys: nil)?.allObjects as? [URL] ?? [])
                .filter { $0.pathExtension == "json" }
                .sorted { $0.path < $1.path }
            XCTAssertFalse(files.isEmpty, "\(app.lastPathComponent): テストのファイルが無い")
            for file in files {
                let value = try Samples.load(file)
                let screen = try XCTUnwrap(value["screen"]?.stringValue, "\(file.lastPathComponent): screen")
                let screenURL = Self.screens.appendingPathComponent(app.lastPathComponent).appendingPathComponent("\(screen).json")
                let document = try JsonUIDocument.parse(Data(contentsOf: screenURL), componentLibrary: library)
                XCTAssertEqual(document.issues.map(\.location), [], "\(screen): 画面の読み込みで報告が出た")
                for written in try XCTUnwrap(value["tests"]?.arrayValue, "\(file.lastPathComponent): tests") {
                    total += 1
                    let test = Self.withContractDefaults(document, written, responses: responses)
                    let label = "\(app.lastPathComponent)/\(file.lastPathComponent): \(written["name"]?.stringValue ?? "")"
                    guard let result = await withTimeout(10, { await JsonUIScreenTest.run(document, test: test) }) else {
                        failures.append("\(label): timed out")
                        continue
                    }
                    for f in result.failures {
                        failures.append("\(label): 手順 \(f.step) \(f.check.rawValue) \(f.target): \(f.message)")
                    }
                }
            }
        }
        XCTAssertEqual(failures, [])
        XCTAssertGreaterThanOrEqual(total, 14)
    }

    /// 契約の `responses` の `match` と `sample` の組。
    private static func contractResponses() throws -> [([String: JsonValue], JsonValue)] {
        let value = try JsonValue.parse(Data(contentsOf: contract))
        // コマンドの契約の読み方（DataContract.parse）と同じく、match が空・sample が無い項目は読めない契約にする。
        return try XCTUnwrap(value["responses"]?.arrayValue).enumerated().map { i, item in
            let match = try XCTUnwrap(item["match"]?.objectValue, "responses/\(i): match が無い")
            let sample = try XCTUnwrap(item.objectValue?.exactValue(forKey: "sample"), "responses/\(i): sample が無い")
            if match.isEmpty { XCTFail("responses/\(i): match が空") }
            return (match, sample)
        }
    }

    /// コマンドの `--data` と同じ: 画面のデータソースのうち、`request` が契約に当たり `given.data` に無いものを
    /// `{"status": "success", "value": <見本>}` で始める。
    private static func withContractDefaults(_ document: JsonUIDocument, _ test: JsonValue, responses: [([String: JsonValue], JsonValue)]) -> JsonValue {
        // given・given.data の形が違うテストはそのまま返し、実行器に誤りを報告させる（コマンドと同じ）。
        guard var fields = test.objectValue else { return test }
        if let g = fields["given"], g.objectValue == nil { return test }
        var given = fields["given"]?.objectValue ?? [:]
        if let d = given["data"], d.objectValue == nil { return test }
        var data = given["data"]?.objectValue ?? [:]
        let written = data.count
        for (name, source) in document.data where data[name] == nil {
            guard let request = source.request.objectValue,
                  let sample = responses.first(where: { match, _ in
                      match.allSatisfy { key, want in request.exactValue(forKey: key)?.strictlyEquals(want) == true }
                  })?.1
            else { continue }
            data[name] = .object(["status": .string("success"), "value": sample])
        }
        if data.count == written { return test }
        given["data"] = .object(data)
        fields["given"] = .object(given)
        return .object(fields)
    }
}

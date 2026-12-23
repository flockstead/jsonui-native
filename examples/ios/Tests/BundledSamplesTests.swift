import SduiNative
import XCTest

@testable import SduiExample

/// 配信の住所が無いときに読む、アプリに同梱した見本（``bundledSample``）。
final class BundledSamplesTests: XCTestCase {
    private struct Manifest: Decodable {
        let screens: [String: [String: String]]
        let apps: [String: [String: String]]
    }

    func testAnswersLikeTheDelivery() throws {
        let manifest = try JSONDecoder().decode(Manifest.self, from: bundledSample("manifest"))
        XCTAssertNotNil(manifest.screens["catalog-text"])
        XCTAssertNotNil(manifest.apps["catalog"])
        for name in manifest.screens.keys {
            XCTAssertFalse(try bundledSample("screens/\(name)").isEmpty, name)
        }
        for path in ["apps/catalog", "theme", "themes/catalog"] {
            XCTAssertNoThrow(try JSONSerialization.jsonObject(with: bundledSample(path)), path)
        }
    }

    func testUnknownNamesAre404() {
        for path in ["screens/no-such-screen", "screens", "apps/", "unknown", ""] {
            XCTAssertThrowsError(try bundledSample(path), path) { error in
                XCTAssertEqual((error as? SduiError)?.data, .number(404), path)
            }
        }
    }
}

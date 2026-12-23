import Foundation
import JsonUI
@testable import JsonUIExample
import XCTest

/// 見本のアプリの能力宣言（`examples/shared/capabilities.json`。公開前の検査 `check-screens --capabilities` が読む）の `custom` が、
/// アプリの型 ``DemoAction`` と同じこと（#1081。Android の `CapabilitiesContractTest` と同じ）。宣言から名前を消す・引数の名前や型を
/// 変える・型に足して宣言を直し忘れる（``DemoAction/names`` に足したとき）と、ここで落ちる。
final class CapabilitiesContractTests: XCTestCase {
    func testDeclarationMatchesDemoAction() throws {
        let url = SampleScreens.repository.appendingPathComponent("examples/shared/capabilities.json")
        let declared = try JsonValue.parse(Data(contentsOf: url))
        XCTAssertEqual(JsonUIAppCapabilities.differences(declared, actions: DemoAction.self, names: DemoAction.names), [])
    }
}

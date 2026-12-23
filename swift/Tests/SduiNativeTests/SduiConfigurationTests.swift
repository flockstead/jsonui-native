#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI
import XCTest
@testable import SduiNative

/// `SduiConfiguration`: 指定した項目だけを環境に書き、`nil` は外側のものを残す。足す項目は外側に足す。
@MainActor
final class SduiConfigurationTests: XCTestCase {
    @MainActor
    private final class Handler: SduiActionHandler {
        func handle(_ action: SduiAction) async -> SduiActionResult { .handled() }
    }

    func testWritesOnlyGivenValues() {
        let outerTheme = SduiTheme(colors: ["brand": SduiColor(red: 1, green: 2, blue: 3)])
        let outerHandler = Handler()
        var environment = EnvironmentValues()
        environment.sduiTheme = outerTheme
        environment.sduiActionHandler = outerHandler
        environment.sduiStrings = SduiStrings(["挨拶": "外"])

        let innerTheme = SduiTheme(colors: ["ブランド❤️": SduiColor(red: 9, green: 8, blue: 7)])
        SduiConfiguration(theme: innerTheme).apply(to: &environment)

        XCTAssertEqual(environment.sduiTheme, innerTheme)
        // 渡していない項目は外側のまま。
        XCTAssertTrue(environment.sduiActionHandler as? Handler === outerHandler)
        XCTAssertEqual(environment.sduiStrings.string(for: "挨拶"), "外")
        XCTAssertNil(environment.sduiDataFetcher)
    }

    private struct Fetcher: SduiDataFetcher {
        func fetch(_ request: JsonValue) async throws -> JsonValue { .null }
    }

    /// 渡せる値の書き忘れ（`if let` の抜け）を拾う。
    func testWritesEveryOptionalValue() {
        var environment = EnvironmentValues()
        SduiConfiguration(
            dataFetcher: Fetcher(),
            issueReporter: { _ in },
            imageProvider: { _ in AnyView(EmptyView()) },
            asyncPlaceholder: { _, _ in AnyView(EmptyView()) },
            videoProvider: { _ in AnyView(EmptyView()) },
            mapProvider: { _ in AnyView(EmptyView()) }
        ).apply(to: &environment)
        XCTAssertNotNil(environment.sduiDataFetcher)
        XCTAssertNotNil(environment.sduiIssueReporter)
        XCTAssertNotNil(environment.sduiImageProvider)
        XCTAssertNotNil(environment.sduiAsyncPlaceholder)
        XCTAssertNotNil(environment.sduiVideoProvider)
        XCTAssertNotNil(environment.sduiMapProvider)
    }

    func testEmptyConfigurationChangesNothing() {
        let theme = SduiTheme(spaces: ["m": 12])
        var environment = EnvironmentValues()
        environment.sduiTheme = theme
        SduiConfiguration().apply(to: &environment)
        XCTAssertEqual(environment.sduiTheme, theme)
        XCTAssertNil(environment.sduiActionHandler)
        XCTAssertTrue(environment.sduiFonts.isEmpty)
    }

    func testMergesFontsIconsAndComponents() {
        var environment = EnvironmentValues()
        environment.sduiFonts = [Array("見出し".unicodeScalars): "Outer-Bold", Array("本文".unicodeScalars): "Outer"]
        var outerComponents = SduiComponents()
        outerComponents.register("badge") { _ in AnyView(EmptyView()) }
        environment.sduiComponents = outerComponents

        var innerComponents = SduiComponents()
        innerComponents.register("か\u{3099}ード") { _ in AnyView(EmptyView()) }
        SduiConfiguration(
            components: innerComponents,
            fonts: ["見出し": "Inner-Bold", "か\u{3099}": "Inner-NFD"],
            icons: ["❤️": Image(systemName: "heart")]
        ).apply(to: &environment)

        // 同じ名前は内側が優先し、外側の残りは残る。名前は正規化しない（NFD のまま引く）。
        XCTAssertEqual(environment.sduiFonts[Array("見出し".unicodeScalars)], "Inner-Bold")
        XCTAssertEqual(environment.sduiFonts[Array("本文".unicodeScalars)], "Outer")
        XCTAssertEqual(environment.sduiFonts[Array("か\u{3099}".unicodeScalars)], "Inner-NFD")
        XCTAssertNil(environment.sduiFonts[Array("が".unicodeScalars)])
        XCTAssertNotNil(environment.sduiIcons[Array("❤️".unicodeScalars)])
        XCTAssertNotNil(environment.sduiComponents.builder(for: "badge"))
        XCTAssertNotNil(environment.sduiComponents.builder(for: "か\u{3099}ード"))
    }
}
#endif

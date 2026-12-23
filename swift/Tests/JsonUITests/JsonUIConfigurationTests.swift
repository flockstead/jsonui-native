#if canImport(SwiftUI)
import JsonUICore
import SwiftUI
import XCTest
@testable import JsonUI

/// `JsonUIConfiguration`: 指定した項目だけを環境に書き、`nil` は外側のものを残す。足す項目は外側に足す。
@MainActor
final class JsonUIConfigurationTests: XCTestCase {
    @MainActor
    private final class Handler: JsonUIActionHandler {
        func handle(_ action: JsonUIAction) async -> JsonUIActionResult { .handled() }
    }

    func testWritesOnlyGivenValues() {
        let outerTheme = JsonUITheme(colors: ["brand": JsonUIColor(red: 1, green: 2, blue: 3)])
        let outerHandler = Handler()
        var environment = EnvironmentValues()
        environment.jsonUITheme = outerTheme
        environment.jsonUIActionHandler = outerHandler
        environment.jsonUIStrings = JsonUIStrings(["挨拶": "外"])

        let innerTheme = JsonUITheme(colors: ["ブランド❤️": JsonUIColor(red: 9, green: 8, blue: 7)])
        JsonUIConfiguration(theme: innerTheme).apply(to: &environment)

        XCTAssertEqual(environment.jsonUITheme, innerTheme)
        // 渡していない項目は外側のまま。
        XCTAssertTrue(environment.jsonUIActionHandler as? Handler === outerHandler)
        XCTAssertEqual(environment.jsonUIStrings.string(for: "挨拶"), "外")
        XCTAssertNil(environment.jsonUIDataFetcher)
    }

    private struct Fetcher: JsonUIDataFetcher {
        func fetch(_ request: JsonValue) async throws -> JsonValue { .null }
    }

    /// 渡せる値の書き忘れ（`if let` の抜け）を拾う。
    func testWritesEveryOptionalValue() {
        var environment = EnvironmentValues()
        JsonUIConfiguration(
            dataFetcher: Fetcher(),
            issueReporter: { _ in },
            imageProvider: { _ in AnyView(EmptyView()) },
            asyncPlaceholder: { _, _ in AnyView(EmptyView()) },
            videoProvider: { _ in AnyView(EmptyView()) },
            mapProvider: { _ in AnyView(EmptyView()) }
        ).apply(to: &environment)
        XCTAssertNotNil(environment.jsonUIDataFetcher)
        XCTAssertNotNil(environment.jsonUIIssueReporter)
        XCTAssertNotNil(environment.jsonUIImageProvider)
        XCTAssertNotNil(environment.jsonUIAsyncPlaceholder)
        XCTAssertNotNil(environment.jsonUIVideoProvider)
        XCTAssertNotNil(environment.jsonUIMapProvider)
    }

    func testEmptyConfigurationChangesNothing() {
        let theme = JsonUITheme(spaces: ["m": 12])
        var environment = EnvironmentValues()
        environment.jsonUITheme = theme
        JsonUIConfiguration().apply(to: &environment)
        XCTAssertEqual(environment.jsonUITheme, theme)
        XCTAssertNil(environment.jsonUIActionHandler)
        XCTAssertTrue(environment.jsonUIFonts.isEmpty)
    }

    func testMergesFontsIconsAndComponents() {
        var environment = EnvironmentValues()
        environment.jsonUIFonts = [Array("見出し".unicodeScalars): "Outer-Bold", Array("本文".unicodeScalars): "Outer"]
        var outerComponents = JsonUIComponents()
        outerComponents.register("badge") { _ in AnyView(EmptyView()) }
        environment.jsonUIComponents = outerComponents

        var innerComponents = JsonUIComponents()
        innerComponents.register("か\u{3099}ード") { _ in AnyView(EmptyView()) }
        JsonUIConfiguration(
            components: innerComponents,
            fonts: ["見出し": "Inner-Bold", "か\u{3099}": "Inner-NFD"],
            icons: ["❤️": Image(systemName: "heart")]
        ).apply(to: &environment)

        // 同じ名前は内側が優先し、外側の残りは残る。名前は正規化しない（NFD のまま引く）。
        XCTAssertEqual(environment.jsonUIFonts[Array("見出し".unicodeScalars)], "Inner-Bold")
        XCTAssertEqual(environment.jsonUIFonts[Array("本文".unicodeScalars)], "Outer")
        XCTAssertEqual(environment.jsonUIFonts[Array("か\u{3099}".unicodeScalars)], "Inner-NFD")
        XCTAssertNil(environment.jsonUIFonts[Array("が".unicodeScalars)])
        XCTAssertNotNil(environment.jsonUIIcons[Array("❤️".unicodeScalars)])
        XCTAssertNotNil(environment.jsonUIComponents.builder(for: "badge"))
        XCTAssertNotNil(environment.jsonUIComponents.builder(for: "か\u{3099}ード"))
    }
}
#endif

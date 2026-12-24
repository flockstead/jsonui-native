import XCTest
@testable import SduiNativeCore

/// `schema/samples/style/` の表。Kotlin 側（`StyleTest`）と同じ表・同じ判定。
final class StyleTests: XCTestCase {
    func testStyleTables() throws {
        let files = try Samples.files("style")
        XCTAssertFalse(files.isEmpty, "style tables are missing")
        var total = 0
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            XCTAssertFalse(cases.isEmpty, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let props = try XCTUnwrap(c["props"]?.objectValue, "\(name): props is missing")
                let theme = try Self.theme(c, name)
                let collector = IssueCollector()
                let style = SduiStyle.resolve(props, location: "props", theme: theme, report: collector.report)
                let text = SduiTextStyle.resolve(props, location: "props", theme: theme, report: collector.report)
                let actual = Self.describe(style, text)
                let expected = c["expect"] ?? .object([:])
                XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
                XCTAssertEqual(
                    collector.issues.map(\.key).sorted(),
                    (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                    name
                )
            }
        }
        XCTAssertGreaterThan(total, 50)
    }

    /// 表の `theme`（あれば）をテーマとして読む。表のテーマに問題があってはいけない。
    static func theme(_ c: JsonValue, _ name: String) throws -> SduiTheme? {
        guard let json = c["theme"] else { return nil }
        let collector = IssueCollector()
        let theme = SduiTheme.parse(json, report: collector.report)
        XCTAssertEqual(collector.issues.map(\.key), [], "\(name): the table's theme has issues")
        return theme
    }

    /// コードで作ったテーマも、スタイルのキーでないもの・null・styles に無い defaults の名前は使わない（報告しない。仕様 15.1 節）。
    func testCodeBuiltThemeStylesUseOnlyStyleProps() {
        let theme = SduiTheme(
            styles: ["a": ["style": "@style/b", "bind": "state.x", "color": .null, "padding": 8]],
            defaults: ["button": ["missing", "a"]]
        )
        let collector = IssueCollector()
        XCTAssertEqual(SduiStyle.expand(["style": "@style/a"], type: "text", location: "props", theme: theme, report: collector.report), ["padding": 8])
        XCTAssertEqual(SduiStyle.expand([:], type: "button", location: "props", theme: theme, report: collector.report), ["padding": 8])
        XCTAssertEqual(collector.issues.map(\.key), [])
    }

    /// `defaults.button` を書けば、使える名前が 1 つも無くても組み込みの既定の代わりになる（文字だけ。仕様 15.1・15.2 節）。
    /// コードで作ったテーマは報告せず、JSON から読んだテーマはパースで `invalidTheme` を報告する。
    func testDefaultsWithNoUsableNameTurnTheStandardOff() {
        let collector = IssueCollector()
        let coded = SduiTheme(defaults: ["button": ["missing"]])
        XCTAssertEqual(SduiStyle.expand(["title": "OK"], type: "button", location: "props", theme: coded, report: collector.report), ["title": "OK"])
        XCTAssertEqual(collector.issues.map(\.key), [])
        let parsed = SduiTheme.parse(["defaults": ["button": "@style/missing"]], report: collector.report)
        XCTAssertEqual(collector.issues.map(\.key), ["invalidTheme@theme.defaults.button"])
        XCTAssertEqual(SduiStyle.expand(["title": "OK"], type: "button", location: "props", theme: parsed, report: collector.report), ["title": "OK"])
        // 書いていなければ組み込みの既定が付く（上の 2 つが組み込みを消していることの対照）。
        XCTAssertNotNil(SduiStyle.expand(["title": "OK"], type: "button", location: "props", theme: SduiTheme(), report: nil)["background"])
    }

    /// `schema/samples/theme/` の表。
    func testThemeTables() throws {
        let files = try Samples.files("theme")
        XCTAssertFalse(files.isEmpty, "theme tables are missing")
        var total = 0
        var expandRows = 0
        var resolveRows = 0
        for file in files {
            let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue, file.lastPathComponent)
            for c in cases {
                total += 1
                let name = "\(file.lastPathComponent): \(c["name"]?.stringValue ?? "?")"
                let collector = IssueCollector()
                let theme = SduiTheme.parse(c["theme"] ?? .null, report: collector.report)
                if let props = c["props"]?.objectValue {
                    // 名前付きのスタイルの行（styles.json）。表のテーマに問題があってはいけない。
                    XCTAssertEqual(collector.issues.map(\.key), [], "\(name): the table's theme has issues")
                    expandRows += 1
                    let type = try XCTUnwrap(c["type"]?.stringValue, name)
                    let expanded = SduiStyle.expand(props, type: type, location: "props", theme: theme, report: collector.report)
                    // 組み込みの既定が重なる行は、プラットフォームごとの期待値（iOS の値。仕様 15.2 節）。
                    // 行の形: expect か、expectIOS と expectAndroid の組の、どちらか一方だけ。
                    XCTAssertTrue(
                        (c["expect"] != nil) != (c["expectIOS"] != nil && c["expectAndroid"] != nil)
                            && (c["expectIOS"] != nil) == (c["expectAndroid"] != nil),
                        "\(name): write either expect or both expectIOS and expectAndroid"
                    )
                    let expected = c["expectIOS"] ?? c["expect"] ?? .null
                    XCTAssertTrue(JsonValue.object(expanded).strictlyEquals(expected), "\(name): \(expanded), expected \(expected)")
                    XCTAssertEqual(
                        collector.issues.map(\.key).sorted(),
                        (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                        name
                    )
                    continue
                }
                func table<V>(_ t: [String: V], _ f: (V) -> JsonValue) -> JsonValue { .object(t.mapValues(f)) }
                let actual: JsonValue = [
                    "colors": table(theme.colors) { .string($0.description) },
                    "spaces": table(theme.spaces) { .number($0) },
                    "radii": table(theme.radii) { .number($0) },
                    "typography": table(theme.typography) { t in
                        var o: [String: JsonValue] = [:]
                        if let s = t.fontSize { o["fontSize"] = .number(s) }
                        if let w = t.fontWeight { o["fontWeight"] = .number(Double(w)) }
                        return .object(o)
                    },
                    "styles": table(theme.styles) { .object($0) },
                    "defaults": table(theme.defaults) { .array($0.map(JsonValue.string)) },
                    "darkColors": table(theme.darkColors) { .string($0.description) },
                    "appearance": .string(theme.appearance.rawValue),
                ]
                let expected = c["expect"] ?? .null
                XCTAssertTrue(actual.strictlyEquals(expected), "\(name): \(actual), expected \(expected)")
                // 端末がライト / ダークのときの描く見た目と色（仕様 15.3 節）。
                if c["resolve"] != nil { resolveRows += 1 }
                for (system, want) in c["resolve"]?.objectValue ?? [:] {
                    let systemScheme = try XCTUnwrap(SduiColorScheme(rawValue: system), name)
                    let scheme = theme.colorScheme(system: systemScheme)
                    XCTAssertEqual(scheme.rawValue, want["scheme"]?.stringValue, "\(name): \(system)")
                    let colors = theme.resolved(for: scheme)
                    XCTAssertEqual(colors.darkColors, [:], "\(name): \(system)")
                    let got = table(colors.colors) { .string($0.description) }
                    XCTAssertTrue(got.strictlyEquals(want["colors"] ?? .null), "\(name): \(system): \(got)")
                }
                XCTAssertEqual(
                    collector.issues.map(\.key).sorted(),
                    (c["issues"]?.arrayValue ?? []).compactMap(\.stringValue).sorted(),
                    name
                )
            }
        }
        XCTAssertGreaterThanOrEqual(total, 12)
        XCTAssertGreaterThanOrEqual(expandRows, 30, "named style cases")
        XCTAssertGreaterThanOrEqual(resolveRows, 7, "appearance cases with resolve")
    }

    /// 固定した見た目と、コードで作ったテーマの `darkColors` だけにある名前（ダークのときだけある。仕様 15.3 節）。
    func testAppearanceAndDarkOnlyColors() {
        XCTAssertNil(SduiTheme().fixedScheme)
        XCTAssertEqual(SduiTheme(appearance: .light).fixedScheme, .light)
        XCTAssertEqual(SduiTheme(appearance: .dark).fixedScheme, .dark)
        let red = SduiColor(red: 255, green: 0, blue: 0)
        let theme = SduiTheme(darkColors: ["glow": red])
        XCTAssertNil(theme.resolved(for: .light).colors["glow"])
        XCTAssertEqual(theme.resolved(for: .dark).colors["glow"], red)
        let collector = IssueCollector()
        let dark = SduiStyle.resolve(["background": "@color/glow"], location: "props", theme: theme.resolved(for: .dark), report: collector.report)
        XCTAssertEqual(collector.issues.map(\.key), [])
        XCTAssertNotNil(dark.background)
        _ = SduiStyle.resolve(["background": "@color/glow"], location: "props", theme: theme.resolved(for: .light), report: collector.report)
        XCTAssertEqual(collector.issues.map(\.key), ["invalidProp@props.background"])
    }

    /// コードで作ったテーマの範囲外の値は、テーマに無いものとして報告する（表のテーマは JSON から読むので届かない）。
    func testOutOfRangeThemeValues() {
        let theme = SduiTheme(
            spaces: ["neg": -1, "max": 10_000, "big": 10_001, "nan": .nan, "mz": -0.0],
            typography: ["bad": SduiTypography(fontWeight: 150), "zero": SduiTypography(fontSize: 0), "ok": SduiTypography(fontSize: 12)]
        )
        let collector = IssueCollector()
        let props: [String: JsonValue] = [
            "padding": "@space/neg", "width": "@space/max", "height": "@space/big", "cornerRadius": "@space/nan",
            "opacity": 1, "border": ["color": "#000", "width": "@space/mz"],
        ]
        let style = SduiStyle.resolve(props, location: "props", theme: theme, report: collector.report)
        XCTAssertNil(style.padding)
        XCTAssertEqual(style.width, .fixed(10_000))
        XCTAssertNil(style.height)
        XCTAssertNil(style.cornerRadius)
        XCTAssertEqual(style.border?.width, 0)
        XCTAssertEqual(style.border?.width.sign, .plus)
        for (token, ok) in [("bad", false), ("zero", false), ("ok", true)] {
            let text = SduiTextStyle.resolve(["typography": .string("@typography/\(token)")], location: "props", theme: theme, report: collector.report)
            XCTAssertEqual(text.fontSize, ok ? 12 : nil, token)
        }
        XCTAssertEqual(
            collector.issues.map(\.key).sorted(),
            ["invalidProp@props.cornerRadius", "invalidProp@props.height", "invalidProp@props.padding",
             "invalidProp@props.typography", "invalidProp@props.typography"]
        )
    }

    /// 長さの -0 は 0 として読む（表の比べ方では -0 と 0 を見分けられないので、符号を直接見る）。
    func testNegativeZeroDurationIsReadAsZero() throws {
        let style = SduiStyle.resolve(["animation": ["duration": .number(-0.0)]], location: "props", report: nil)
        XCTAssertEqual(style.animation?.duration.sign, .plus)
        let document = try SduiDocument.parse(["body": ["type": "text", "transition": ["type": "fade", "duration": .number(-0.0)]]])
        XCTAssertEqual(document.body.transition?.animation.duration, 0)
        XCTAssertEqual(document.body.transition?.animation.duration.sign, .plus)
    }

    func testColorDescription() {
        XCTAssertEqual(SduiColor(red: 0, green: 15, blue: 16).description, "#000F10FF")
        XCTAssertEqual(SduiColor.parse("#0f1"), SduiColor(red: 0, green: 255, blue: 17))
    }

    /// 解釈の結果を、表の expect と同じ形の JSON にする（指定されたものだけ）。
    static func describe(_ style: SduiStyle, _ text: SduiTextStyle) -> JsonValue {
        var out: [String: JsonValue] = [:]
        func size(_ s: SduiSize) -> JsonValue {
            switch s {
            case let .fixed(n): .number(n)
            case .fill: "fill"
            }
        }
        if let p = style.padding {
            out["padding"] = ["top": .number(p.top), "start": .number(p.start), "bottom": .number(p.bottom), "end": .number(p.end)]
        }
        if let w = style.width { out["width"] = size(w) }
        if let n = style.minWidth { out["minWidth"] = .number(n) }
        if let n = style.maxWidth { out["maxWidth"] = .number(n) }
        if let n = style.minHeight { out["minHeight"] = .number(n) }
        if let n = style.maxHeight { out["maxHeight"] = .number(n) }
        if let h = style.height { out["height"] = size(h) }
        if let r = style.aspectRatio { out["aspectRatio"] = .number(r) }
        if let c = style.background { out["background"] = .string(c.description) }
        if let g = style.backgroundGradient {
            out["background"] = Self.gradientJSON(g)
        }
        // 数で書いたときは数、角ごとのオブジェクトで書いたときはオブジェクト（どちらか一方だけが値を持つ）。
        if let c = style.corners {
            out["cornerRadius"] = style.cornerRadius != nil ? "both cornerRadius and corners" : [
                "topStart": .number(c.topStart), "topEnd": .number(c.topEnd), "bottomStart": .number(c.bottomStart), "bottomEnd": .number(c.bottomEnd),
            ]
        } else if let r = style.cornerRadius {
            out["cornerRadius"] = .number(r)
        }
        if let o = style.offset { out["offset"] = ["x": .number(o.x), "y": .number(o.y)] }
        if let b = style.border { out["border"] = ["width": .number(b.width), "color": .string(b.color.description)] }
        if let o = style.opacity { out["opacity"] = .number(o) }
        if let s = style.shadow {
            out["shadow"] = ["color": .string(s.color.description), "blur": .number(s.blur), "x": .number(s.x), "y": .number(s.y)]
        }
        if let a = style.animation { out["animation"] = ["duration": .number(a.duration), "curve": .string(a.curve.rawValue)] }
        if let b = style.blur { out["blur"] = .number(b) }
        if let m = style.material { out["material"] = .string(m.rawValue) }
        if let e = style.ignoresSafeArea { out["ignoresSafeArea"] = .string(e.rawValue) }
        if let e = style.backgroundIgnoresSafeArea {
            out["backgroundIgnoresSafeArea"] = .string(e.rawValue)
            // 塗りを実際に広げる辺（ignoresSafeArea・角丸などで変わる）。
            out["extendedBackgroundEdges"] = style.extendedBackgroundEdges.map { .string($0.rawValue) } ?? .null
        }
        if let f = text.fontSize { out["fontSize"] = .number(f) }
        if let w = text.fontWeight { out["fontWeight"] = .number(Double(w)) }
        if let c = text.color { out["color"] = .string(c.description) }
        if let g = text.colorGradient {
            // グラデーションの文字の color は最初の色（違えば表と合わないキーを足して落とす）。
            if text.color != g.stops.first?.color { out["colorIsNotFirstStop"] = true }
            out["color"] = Self.gradientJSON(g)
        }
        if let a = text.textAlign { out["textAlign"] = .string(a.rawValue) }
        if let m = text.maxLines { out["maxLines"] = .number(Double(m)) }
        if let f = text.minimumScaleFactor { out["minimumScaleFactor"] = .number(f) }
        if let o = text.textOverflow {
            out["textOverflow"] = .string(o.rawValue)
            // … なしで切るのが実際に効くか（縮める指定があれば効かない）。
            if o == .clip { out["clipsOverflow"] = .bool(text.clipsOverflow) }
        }
        switch style.textScaling {
        case .system?: out["textScaling"] = "system"
        case .fixed?: out["textScaling"] = "fixed"
        case let .upTo(scale)?: out["textScaling"] = .number(scale)
        case nil: break
        }
        if let f = text.fontFamily { out["fontFamily"] = .string(f.rawValue) }
        if let i = text.italic { out["italic"] = .bool(i) }
        if let h = text.lineHeight { out["lineHeight"] = .number(h) }
        if let l = text.letterSpacing { out["letterSpacing"] = .number(l) }
        if let t = text.textDecoration { out["textDecoration"] = .string(t.rawValue) }
        return .object(out)
    }
}

/// `schema/samples/points/points.json`。Kotlin 側（`PointTest`）と同じ表・同じ判定。
final class PointTests: XCTestCase {
    func testPointTable() throws {
        let file = try XCTUnwrap(try Samples.files("points").first { $0.lastPathComponent == "points.json" })
        let cases = try XCTUnwrap(Samples.load(file)["cases"]?.arrayValue)
        XCTAssertEqual(cases.count, 18)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let point = try XCTUnwrap(SduiStackAlignment(rawValue: c["point"]?.stringValue ?? ""), name)
            let actual = point.point(rightToLeft: c["rightToLeft"] == .bool(true))
            XCTAssertEqual(actual.x, c["x"]?.numberValue, name)
            XCTAssertEqual(actual.y, c["y"]?.numberValue, name)
            XCTAssertEqual(point.opposite.rawValue, c["opposite"]?.stringValue, name)
        }
    }
}

extension StyleTests {
    /// グラデーションを表の形に。線形は `{linear: {stops, from, to}}`、放射状は `{radial: {stops, center: [x, y], radius}}`。
    static func gradientJSON(_ g: SduiGradient) -> JsonValue {
        let stops: [JsonValue] = g.stops.map { ["color": .string($0.color.description), "location": .number($0.location)] }
        if let r = g.radial {
            return ["radial": ["stops": .array(stops), "center": [.number(r.x), .number(r.y)], "radius": .number(r.radius)]]
        }
        return ["linear": ["stops": .array(stops), "from": .string(g.from.rawValue), "to": .string(g.to.rawValue)]]
    }
}

/// 共有の表 `schema/samples/corners/fit.json`（角ごとの半径を枠に収める）。Kotlin の `cornerFitTable` と同じ。
final class CornerFitTableTests: XCTestCase {
    func testCornerFitTable() throws {
        let file = try XCTUnwrap(Samples.files("corners").first { $0.lastPathComponent == "fit.json" })
        let cases = try XCTUnwrap(try Samples.load(file)["cases"]?.arrayValue)
        XCTAssertFalse(cases.isEmpty)
        /// 数か、"Infinity" / "NaN" と書いた数。
        func number(_ value: JsonValue?) throws -> Double {
            switch value {
            case let .number(n): return n
            case .string("Infinity"): return .infinity
            case .string("NaN"): return .nan
            default: throw NSError(domain: "CornerFitTableTests", code: 1, userInfo: [NSLocalizedDescriptionKey: "not a number: \(String(describing: value))"])
            }
        }
        func radii(_ value: JsonValue?) throws -> SduiCornerRadii {
            SduiCornerRadii(
                topStart: try number(value?["topStart"]), topEnd: try number(value?["topEnd"]),
                bottomStart: try number(value?["bottomStart"]), bottomEnd: try number(value?["bottomEnd"])
            )
        }
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            let actual = try radii(c["corners"]).fitted(width: try number(c["width"]), height: try number(c["height"]))
            let expect = try radii(c["expect"])
            XCTAssertEqual(actual.topStart, expect.topStart, accuracy: 1e-9, name)
            XCTAssertEqual(actual.topEnd, expect.topEnd, accuracy: 1e-9, name)
            XCTAssertEqual(actual.bottomStart, expect.bottomStart, accuracy: 1e-9, name)
            XCTAssertEqual(actual.bottomEnd, expect.bottomEnd, accuracy: 1e-9, name)
        }
    }
}

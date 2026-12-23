import Foundation
@testable import MiniSVG
import XCTest

/// 共有の表 `svg/tables/` を読む。Kotlin の `SvgTableTest` と同じ表・同じ比べ方。
///
/// `expect` は文書を JSON に書き出したもの（`dump`）と比べる。オブジェクトは `expect` に書いたキーだけを比べ、配列は長さも
/// 比べ、数は 1e-6 までの差を同じとみなす。`issues` は「種類 何が @ 場所」の並びをそのまま比べる。
final class SVGTableTests: XCTestCase {
    private static let tables = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("tables")

    private func load(_ name: String) throws -> [String: Any] {
        let data = try Data(contentsOf: SVGTableTests.tables.appendingPathComponent(name))
        return try XCTUnwrap(try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) as? [String: Any])
    }

    func testEveryTableIsRead() throws {
        // 表を足したのに読むテストを書き忘れないように、知らない表があれば落とす。
        let names = try FileManager.default.contentsOfDirectory(atPath: SVGTableTests.tables.path).sorted()
        // render.json は描き手のテスト（SVGRenderTests・Android の SvgCanvasTest）が読む。
        XCTAssertEqual(names, ["color.json", "parse.json", "render.json"])
    }

    /// 入力：`svg`（文字列）・`svgRepeat`（[文字列, 回数] の並びをつないだもの）・`svgBase64`（バイト列）のどれか。
    private func input(_ c: [String: Any], _ name: String) throws -> Data {
        if let svg = c["svg"] as? String { return Data(svg.utf8) }
        if let base64 = c["svgBase64"] as? String { return try XCTUnwrap(Data(base64Encoded: base64), name) }
        let parts = try XCTUnwrap(c["svgRepeat"] as? [[Any]], "\(name): svg is missing")
        var out = ""
        for p in parts {
            let text = try XCTUnwrap(p[0] as? String, name)
            let times = try XCTUnwrap((p[1] as? NSNumber)?.intValue, name)
            out += String(repeating: text, count: times)
        }
        return Data(out.utf8)
    }

    func testParseTable() throws {
        let cases = try XCTUnwrap(try load("parse.json")["cases"] as? [[String: Any]])
        XCTAssertGreaterThan(cases.count, 10)
        for c in cases {
            let name = try XCTUnwrap(c["name"] as? String)
            let svg = try input(c, name)
            let color = (c["currentColor"] as? String).flatMap(SVGValues.color) ?? SVGDocument.Color(red: 0, green: 0, blue: 0)
            let result = SVGDocument.parse(svg, currentColor: color)
            // expect と issues は必ず書く（書き忘れで素通りしないように）。
            let expect = try XCTUnwrap(c["expect"], "\(name): expect is missing")
            let issues = try XCTUnwrap(c["issues"] as? [String], "\(name): issues is missing")
            if expect is NSNull {
                XCTAssertNil(result.document, "\(name): document")
            } else {
                let doc = try XCTUnwrap(result.document, "\(name): document is nil (\(result.issues))")
                try match(expect, dump(doc), "\(name): ")
                for v in c["viewport"] as? [[String: Any]] ?? [] {
                    let size = try XCTUnwrap(v["size"] as? [Double], name)
                    let m = doc.viewportTransform(width: size[0], height: size[1])
                    try match(try XCTUnwrap(v["matrix"], name), matrix(m), "\(name): viewport \(size) ")
                }
            }
            let actual = result.issues.map { "\($0.code.rawValue) \($0.detail) @ \($0.location)" }
            XCTAssertEqual(actual, issues, "\(name): issues")
        }
    }

    func testColorTable() throws {
        let cases = try XCTUnwrap(try load("color.json")["cases"] as? [[String: Any]])
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let text = try XCTUnwrap(c["text"] as? String)
            let expect = try XCTUnwrap(c["expect"], "\(text): expect is missing")
            let actual = SVGValues.color(text)?.description
            XCTAssertEqual(actual, expect as? String, text)
        }
    }

    func testNamedColorsHave148Entries() {
        XCTAssertEqual(SVGValues.named.count, 148)
    }

    // MARK: - 書き出し

    private func matrix(_ m: SVGDocument.Matrix) -> [Any] { [m.a, m.b, m.c, m.d, m.e, m.f] }

    private func dump(_ doc: SVGDocument) -> [String: Any] {
        [
            "width": doc.width,
            "height": doc.height,
            "viewBox": doc.viewBox.map { [$0.x, $0.y, $0.width, $0.height] as Any } ?? NSNull(),
            "preserveAspectRatio": doc.preserveAspectRatio.align.rawValue + (doc.preserveAspectRatio.slice ? " slice" : " meet"),
            "children": doc.children.map(node),
        ]
    }

    private func path(_ segments: [SVGDocument.PathSegment]) -> [Any] {
        segments.flatMap { s -> [Any] in
            switch s {
            case let .move(x, y): return ["M", x, y]
            case let .line(x, y): return ["L", x, y]
            case let .cubic(x1, y1, x2, y2, x, y): return ["C", x1, y1, x2, y2, x, y]
            case .close: return ["Z"]
            }
        }
    }

    private func clip(_ c: SVGDocument.Clip?) -> Any {
        guard let c else { return NSNull() }
        return c.paths.map { p -> [String: Any] in ["path": path(p.path), "transform": matrix(p.transform), "rule": p.rule.rawValue] }
    }

    private func stops(_ s: [SVGDocument.GradientStop]) -> [Any] { s.map { [$0.offset, $0.color.description] as [Any] } }

    private func paint(_ p: SVGDocument.Paint) -> Any {
        switch p {
        case let .solid(color): return color.description
        case let .linearGradient(g):
            return ["linear": [g.x1, g.y1, g.x2, g.y2], "stops": stops(g.stops), "spread": g.spread.rawValue, "transform": matrix(g.transform)]
        case let .radialGradient(g):
            return [
                "radial": [g.cx, g.cy, g.r, g.fx, g.fy, g.fr], "stops": stops(g.stops), "spread": g.spread.rawValue,
                "transform": matrix(g.transform),
            ]
        }
    }

    private func node(_ n: SVGDocument.Node) -> Any {
        switch n {
        case let .group(g):
            return ["group": ["transform": matrix(g.transform), "opacity": g.opacity, "clip": clip(g.clip), "children": g.children.map(node)] as [String: Any]]
        case let .shape(s):
            let fill: Any = s.fill.map { f -> Any in ["paint": paint(f.paint), "opacity": f.opacity, "rule": f.rule.rawValue] } ?? NSNull()
            let stroke: Any = s.stroke.map { k -> Any in
                [
                    "paint": paint(k.paint), "opacity": k.opacity, "width": k.width, "cap": k.cap.rawValue, "join": k.join.rawValue,
                    "miterLimit": k.miterLimit, "dashes": k.dashes, "dashOffset": k.dashOffset,
                ] as [String: Any]
            } ?? NSNull()
            return [
                "path": path(s.path), "transform": matrix(s.transform), "fill": fill, "stroke": stroke,
                "opacity": s.opacity, "clip": clip(s.clip),
            ] as [String: Any]
        }
    }

    // MARK: - 比べ方

    private struct Mismatch: Error, CustomStringConvertible {
        let description: String
    }

    /// JSON の数か（表に真偽値は書かない）。
    private func number(_ v: Any) -> Double? {
        if let d = v as? Double { return d }
        if let i = v as? Int { return Double(i) }
        return (v as? NSNumber)?.doubleValue
    }

    private func match(_ expect: Any, _ actual: Any, _ at: String) throws {
        if let e = expect as? [String: Any] {
            guard let a = actual as? [String: Any] else { throw Mismatch(description: "\(at): expected an object, got \(actual)") }
            for (key, value) in e {
                guard let v = a[key] else { throw Mismatch(description: "\(at)\(key): missing in \(a)") }
                try match(value, v, "\(at)\(key).")
            }
        } else if let e = expect as? [Any] {
            guard let a = actual as? [Any] else { throw Mismatch(description: "\(at): expected an array, got \(actual)") }
            guard e.count == a.count else { throw Mismatch(description: "\(at): length \(e.count) != \(a.count) (\(a))") }
            for i in 0..<e.count { try match(e[i], a[i], "\(at)\(i).") }
        } else if expect is NSNull {
            guard actual is NSNull else { throw Mismatch(description: "\(at): expected null, got \(actual)") }
        } else if let s = expect as? String {
            guard let a = actual as? String, a == s else { throw Mismatch(description: "\(at): expected \(s), got \(actual)") }
        } else if let e = number(expect) {
            guard let a = number(actual) else { throw Mismatch(description: "\(at): expected \(e), got \(actual)") }
            // NaN も違うとみなす（`abs(e - a) > 1e-6` だと NaN が素通りする）。
            if !(abs(e - a) <= 1e-6) { throw Mismatch(description: "\(at): expected \(e), got \(a)") }
        } else {
            throw Mismatch(description: "\(at): unknown expectation \(expect)")
        }
    }
}

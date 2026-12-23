import XCTest
@testable import JsonUICore

/// 共有の表 `schema/samples/map/camera.json`（地図の縮尺とピンの置き方）。Kotlin の `MapTest` と同じ。
final class MapTests: XCTestCase {
    func testCameraTable() throws {
        let file = try XCTUnwrap(Samples.files("map").first { $0.lastPathComponent == "camera.json" })
        let cases = try XCTUnwrap(try Samples.load(file)["cases"]?.arrayValue)
        XCTAssertGreaterThan(cases.count, 10)
        for c in cases {
            let name = c["name"]?.stringValue ?? "?"
            func numbers(_ key: String) throws -> [Double] {
                try XCTUnwrap(c[key]?.arrayValue?.compactMap(\.numberValue), "\(name): \(key)")
            }
            func number(_ value: JsonValue?) throws -> Double { try XCTUnwrap(value?.numberValue, name) }
            let size = try numbers("size"), zoom = try number(c["zoom"])
            let expect = try XCTUnwrap(c["expect"], name)
            switch c["fn"]?.stringValue {
            case "point":
                let p = try numbers("coordinate"), center = try numbers("center")
                let point = JsonUIMapCamera.point(
                    of: JsonUIMapCoordinate(latitude: p[0], longitude: p[1]), center: JsonUIMapCoordinate(latitude: center[0], longitude: center[1]),
                    zoom: zoom, width: size[0], height: size[1]
                )
                let want = try XCTUnwrap(expect["point"]?.arrayValue?.compactMap(\.numberValue), name)
                XCTAssertEqual(point.x, want[0], accuracy: 1e-6, name)
                XCTAssertEqual(point.y, want[1], accuracy: 1e-6, name)
                XCTAssertEqual(JsonUIMapCamera.contains(point, width: size[0], height: size[1]), expect["contains"]?.boolValue, name)
            case "span":
                let latitude = try number(c["latitude"])
                XCTAssertEqual(JsonUIMapCamera.longitudeSpan(zoom: zoom, width: size[0]), try number(expect["longitude"]), accuracy: 1e-6, name)
                XCTAssertEqual(
                    JsonUIMapCamera.latitudeSpan(latitude: latitude, zoom: zoom, height: size[1]), try number(expect["latitude"]), accuracy: 1e-6, name
                )
            default:
                XCTFail("\(name): unknown fn")
            }
        }
    }

    /// ピンを押したときに読める値は、JSON に書いた要素のままと配列の中の番号。
    func testPinLocals() {
        let item: JsonValue = ["latitude": 1, "longitude": 2, "id": "a"]
        let pin = JsonUIMapPin(index: 3, coordinate: JsonUIMapCoordinate(latitude: 1, longitude: 2), item: item)
        XCTAssertEqual(JsonUIComponent.Map.locals(of: pin), ["item": item, "index": 3])
    }
}

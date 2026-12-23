import Foundation

/// 地図とピン `map`（`docs/spec/schema-v1.md` の 13 節「地図」）。
///
/// 真ん中・縮尺・ピンの読み方と、ピンを枠のどこに置くか（Web メルカトル。``JsonUIMapCamera``）はここで決めます。地図の絵はアプリの
/// プロバイダが描き、プロバイダが無いときはレンダラがここで決めた位置にピンだけを置きます。
extension JsonUIComponent {
    public struct Map: Sendable, Hashable {
        /// 真ん中。
        public var center: JsonUIMapCoordinate
        /// 縮尺（Web メルカトルの段。0〜20）。
        public var zoom: Double
        /// ピン（JSON の順。後のものが手前）。
        public var pins: [JsonUIMapPin]
        /// 指で動かす・拡大できるか。
        public var interactive: Bool
        /// 地図全体の読み上げの名前（空文字は既定にしてある）。
        public var alt: String

        /// `pins` に書けるピンの数の上限。
        public static let maxPins = 500
        /// `zoom` の既定。
        public static let defaultZoom = 14.0
        /// `zoom` に書ける範囲。
        public static let zoomRange = 0.0...20.0
        /// `alt` の既定。
        public static let defaultAlt = "Map"

        public init(
            center: JsonUIMapCoordinate = JsonUIMapCoordinate(latitude: 0, longitude: 0), zoom: Double = Self.defaultZoom,
            pins: [JsonUIMapPin] = [], interactive: Bool = true, alt: String = Self.defaultAlt
        ) {
            self.center = center
            self.zoom = zoom
            self.pins = pins
            self.interactive = interactive
            self.alt = alt
        }

        /// ピン `pin` を押したときの `onPinTap` で読める値（`item` は JSON に書いた要素のまま、`index` は配列の中の番号）。
        public static func locals(of pin: JsonUIMapPin) -> [String: JsonValue] {
            ["item": pin.item, "index": .number(Double(pin.index))]
        }
    }
}

/// 緯度・経度（度）。
public struct JsonUIMapCoordinate: Sendable, Hashable {
    public var latitude: Double
    public var longitude: Double

    public init(latitude: Double, longitude: Double) {
        self.latitude = latitude
        self.longitude = longitude
    }
}

/// 地図のピン 1 本。
public struct JsonUIMapPin: Sendable, Hashable, Identifiable {
    /// `pins` の配列の中の番号（読めない要素を除いても詰めない）。
    public var index: Int
    public var coordinate: JsonUIMapCoordinate
    /// 読み上げ・地図の上の名前。
    public var title: String
    /// ピンの色。
    public var tint: JsonUIColor
    /// JSON に書いた要素のまま（`onPinTap` の `item`）。
    public var item: JsonValue

    /// `title` の既定。
    public static let defaultTitle = "Pin"
    /// `tint` の既定（`#EA4335`）。
    public static let defaultTint = JsonUIColor(red: 0xEA, green: 0x43, blue: 0x35)

    public var id: Int { index }

    public init(index: Int, coordinate: JsonUIMapCoordinate, title: String = Self.defaultTitle, tint: JsonUIColor = Self.defaultTint, item: JsonValue) {
        self.index = index
        self.coordinate = coordinate
        self.title = title
        self.tint = tint
        self.item = item
    }
}

/// 枠の中の位置（左上が 0。書き始め側によらず左から）。
public struct JsonUIMapPoint: Sendable, Hashable {
    public var x: Double
    public var y: Double

    public init(x: Double, y: Double) {
        self.x = x
        self.y = y
    }
}

/// Web メルカトルの縮尺と、緯度・経度から枠の中の位置への置き方（仕様 13 節「地図」）。
///
/// `zoom` の段では、世界（経度 −180〜180、緯度 ±``maxLatitude``）を一辺 256 × 2^`zoom` の正方形に描きます。
public enum JsonUIMapCamera {
    /// Web メルカトルで描ける緯度の上限（度）。
    public static let maxLatitude = 85.05112878

    /// `zoom` の段の世界の一辺の長さ。
    public static func worldSize(zoom: Double) -> Double {
        256 * pow(2, zoom)
    }

    /// 世界の正方形の中の位置（左上が 0）。緯度は ±``maxLatitude`` に収め、経度は −180〜180 に収める。
    public static func project(_ coordinate: JsonUIMapCoordinate, zoom: Double) -> JsonUIMapPoint {
        let size = worldSize(zoom: zoom)
        let longitude = Swift.min(Swift.max(coordinate.longitude, -180), 180)
        let latitude = Swift.min(Swift.max(coordinate.latitude, -maxLatitude), maxLatitude) * .pi / 180
        let x = (longitude + 180) / 360 * size
        let y = (1 - log(tan(latitude) + 1 / cos(latitude)) / .pi) / 2 * size
        return JsonUIMapPoint(x: x, y: y)
    }

    /// `coordinate` を、真ん中 `center`・縮尺 `zoom`・大きさ `width` × `height` の枠の中のどこに置くか。
    ///
    /// 経度は 180 度をまたいで近い側に置く（真ん中から東西に世界の半分まで）。枠の外の位置もそのまま返す（描くかは ``contains(_:width:height:)``）。
    public static func point(of coordinate: JsonUIMapCoordinate, center: JsonUIMapCoordinate, zoom: Double, width: Double, height: Double) -> JsonUIMapPoint {
        let size = worldSize(zoom: zoom)
        let p = project(coordinate, zoom: zoom), c = project(center, zoom: zoom)
        var dx = p.x - c.x
        if dx > size / 2 { dx -= size } else if dx < -size / 2 { dx += size }
        return JsonUIMapPoint(x: width / 2 + dx, y: height / 2 + (p.y - c.y))
    }

    /// 位置が枠の中（両端を含む）か。
    public static func contains(_ point: JsonUIMapPoint, width: Double, height: Double) -> Bool {
        point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height
    }

    /// 幅 `width` の枠に見える経度の幅（度。360 で止める）。
    public static func longitudeSpan(zoom: Double, width: Double) -> Double {
        Swift.min(Swift.max(width, 0) * 360 / worldSize(zoom: zoom), 360)
    }

    /// 真ん中の緯度 `latitude`・高さ `height` の枠に見える緯度の幅（度。上下の端の緯度の差で、描ける緯度の範囲で止める）。
    public static func latitudeSpan(latitude: Double, zoom: Double, height: Double) -> Double {
        let size = worldSize(zoom: zoom)
        let c = project(JsonUIMapCoordinate(latitude: latitude, longitude: 0), zoom: zoom)
        func latitudeAt(y: Double) -> Double {
            let n = Double.pi * (1 - 2 * Swift.min(Swift.max(y, 0), size) / size)
            return atan(sinh(n)) * 180 / .pi
        }
        let half = Swift.max(height, 0) / 2
        return latitudeAt(y: c.y - half) - latitudeAt(y: c.y + half)
    }
}

extension PropReader {
    /// `map` の `props` を読む。
    func map() -> JsonUIComponent.Map {
        JsonUIComponent.Map(
            center: JsonUIMapCoordinate(
                latitude: number("latitude", "a latitude from -90 to 90") { (-90...90).contains($0) } ?? 0,
                longitude: number("longitude", "a longitude from -180 to 180") { (-180...180).contains($0) } ?? 0
            ),
            zoom: zoom(), pins: pins(), interactive: bool("interactive") ?? true,
            alt: read("alt", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 } ?? JsonUIComponent.Map.defaultAlt
        )
    }

    /// `zoom`: 数でなければ報告して既定、0〜20 の外なら報告して収める。
    func zoom() -> Double {
        let range = JsonUIComponent.Map.zoomRange
        guard let n = read("zoom", "a zoom from 0 to 20", { $0.numberValue.flatMap { $0.isNaN ? nil : $0 } }) else {
            return JsonUIComponent.Map.defaultZoom
        }
        if range.contains(n) { return Self.unsigned(n) }
        report?(JsonUIIssue(code, at: "\(location).zoom", "expected a zoom from 0 to 20"))
        return Swift.min(Swift.max(n, range.lowerBound), range.upperBound)
    }

    /// `pins`: 500 個を超えたら先に 1 回報告して 501 個目からは読まず、読めない要素は `pins.<i>` に報告して除く。
    func pins() -> [JsonUIMapPin] {
        guard let list = read("pins", "an array of pins", { $0.arrayValue }) else { return [] }
        let cap = JsonUIComponent.Map.maxPins
        if list.count > cap { report?(JsonUIIssue(code, at: "\(location).pins", "at most \(cap) pins")) }
        var out: [JsonUIMapPin] = []
        for (i, element) in list.prefix(cap).enumerated() {
            let at = "\(location).pins.\(i)"
            guard let object = element.objectValue,
                  let latitude = object.exactValue(forKey: "latitude")?.numberValue, (-90...90).contains(latitude),
                  let longitude = object.exactValue(forKey: "longitude")?.numberValue, (-180...180).contains(longitude)
            else {
                report?(JsonUIIssue(code, at: at, "expected {latitude: -90...90, longitude: -180...180}"))
                continue
            }
            let title = read(object.exactValue(forKey: "title"), at: "\(at).title", "a string") { $0.stringValue }.flatMap { $0.isEmpty ? nil : $0 }
            let tint = read(object.exactValue(forKey: "tint"), at: "\(at).tint", Self.colorOrTokenExpected, colorOrToken)
            out.append(JsonUIMapPin(
                index: i, coordinate: JsonUIMapCoordinate(latitude: Self.unsigned(latitude), longitude: Self.unsigned(longitude)),
                title: title ?? JsonUIMapPin.defaultTitle, tint: tint ?? JsonUIMapPin.defaultTint, item: element
            ))
        }
        return out
    }
}

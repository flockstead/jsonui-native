#if canImport(SwiftUI) && canImport(MapKit)
import JsonUICore
import MapKit
import SwiftUI

/// `map` を MapKit で描く、同梱の地図のプロバイダ（仕様 13 節「地図」）。
///
/// 地図の絵は MapKit が Apple の地図から取得する（ライブラリの既定では使わず、アプリが ``View/jsonUIMapProvider(_:)`` で選んだときだけ）。
/// 範囲は真ん中と縮尺から ``JsonUIMapCamera`` で決め、`interactive` なら指で動かせる。動かした位置は描き直しても保ち、
/// 真ん中・縮尺の値（と枠の大きさ）が変わったときにその位置へ戻す。ピンの重なりの順は MapKit が決める。
/// iOS 17 以降の `Map { Annotation }` へは、下限を上げるときに移す。
///
/// ```swift
/// .jsonUIMapProvider { state in AnyView(JsonUIMapKitMap(state: state)) }
/// ```
public struct JsonUIMapKitMap: View {
    let state: JsonUIMapState
    /// 利用者が動かした範囲。`nil` なら `props` の範囲。真ん中・縮尺の値が変わったら捨てる。
    @State private var moved: MKCoordinateRegion?

    public init(state: JsonUIMapState) {
        self.state = state
    }

    public var body: some View {
        GeometryReader { proxy in
            let camera = Camera(map: state.map)
            let size = proxy.size
            let region = Binding<MKCoordinateRegion>(
                get: { moved ?? camera.region(size: size) },
                set: { next in
                    // 大きさの決まる前の範囲（幅 0）は覚えない（決まった後に props の範囲で描き直す）。
                    guard size.width > 0, size.height > 0 else { return }
                    moved = next
                }
            )
            Map(
                coordinateRegion: region, interactionModes: state.map.interactive ? .all : [],
                annotationItems: state.map.pins
            ) { pin in
                MapAnnotation(
                    coordinate: CLLocationCoordinate2D(latitude: pin.coordinate.latitude, longitude: pin.coordinate.longitude),
                    anchorPoint: CGPoint(x: 0.5, y: 1)
                ) {
                    JsonUIMapPinButton(pin: pin, tap: state.tapPin)
                }
            }
            .onChange(of: camera) { _ in moved = nil }
            .onChange(of: size) { _ in moved = nil }
        }
    }

    /// `props` の真ん中と縮尺。
    struct Camera: Equatable {
        let center: JsonUIMapCoordinate
        let zoom: Double

        init(map: JsonUIComponent.Map) {
            center = map.center
            zoom = map.zoom
        }

        /// 大きさ `size` の枠に見える範囲（仕様 13 節の縮尺）。
        func region(size: CGSize) -> MKCoordinateRegion {
            let latitude = Swift.min(Swift.max(center.latitude, -JsonUIMapCamera.maxLatitude), JsonUIMapCamera.maxLatitude)
            return MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: latitude, longitude: center.longitude),
                // MapKit は範囲を真ん中 ± 幅の半分で読むので、±90 度を超えないように収める（メルカトルの幅は上下で対称でない）。
                span: MKCoordinateSpan(
                    latitudeDelta: Swift.min(
                        JsonUIMapCamera.latitudeSpan(latitude: latitude, zoom: zoom, height: Double(size.height)), 2 * (90 - abs(latitude))
                    ),
                    longitudeDelta: JsonUIMapCamera.longitudeSpan(zoom: zoom, width: Double(size.width))
                )
            )
        }
    }
}
#endif

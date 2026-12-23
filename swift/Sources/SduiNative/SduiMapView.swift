#if canImport(SwiftUI)
import SduiNativeCore
import SwiftUI

/// アプリの地図のプロバイダに渡す、1 つの `map` の中身と、ピンを押したときの知らせ先（仕様 13 節「地図」）。
///
/// プロバイダは ``map`` の真ん中・縮尺（``SduiMapCamera`` で範囲にできる）・ピンを描き、ピンが押されたら ``tapPin`` を呼ぶ
/// （ライブラリが `onPinTap` を実行する）。作るのはライブラリだけ（項目を足しても壊れないように、生成は公開しない）。
public struct SduiMapState {
    /// 描く地図の `props`。
    public let map: SduiComponent.Map
    /// ピンが押された。
    public let tapPin: @MainActor (_ pin: SduiMapPin) -> Void

    init(map: SduiComponent.Map, tapPin: @escaping @MainActor (_ pin: SduiMapPin) -> Void) {
        self.map = map
        self.tapPin = tapPin
    }
}

/// `map` を描くビューを作る、アプリの実装（仕様 13 節「地図」）。地図の絵（タイル）の取得はプロバイダの地図が行い、ライブラリは取得しない。
/// 同梱の ``SduiMapKitMap``（MapKit で描く）を渡せば、そのまま描ける。
///
/// 既定（渡さないとき）と見本のスクショのテストでは、淡い色の下地にピンだけを置いた代わりの絵を描く。
///
/// ```swift
/// .sduiMapProvider { state in AnyView(SduiMapKitMap(state: state)) }
/// ```
public typealias SduiMapProvider = @MainActor (_ state: SduiMapState) -> AnyView

private struct MapProviderKey: EnvironmentKey {
    static let defaultValue: SduiMapProvider? = nil
}

extension EnvironmentValues {
    var sduiMapProvider: SduiMapProvider? {
        get { self[MapProviderKey.self] }
        set { self[MapProviderKey.self] = newValue }
    }
}

extension View {
    /// `map` を描くビューを作る関数を渡す（地図の絵の取得はプロバイダの地図が行う。同梱の ``SduiMapKitMap`` も使える）。
    public func sduiMapProvider(_ provider: @escaping SduiMapProvider) -> some View {
        environment(\.sduiMapProvider, provider)
    }
}

/// `map` の中身。プロバイダがあればそれで描き、無い・スクショのテストでは代わりの絵を描く。読み上げは地図全体を `alt` の
/// 入れ物にし、中にピンをボタンとして並べる。
struct SduiMapView: View {
    let map: SduiComponent.Map
    let tapPin: @MainActor (SduiMapPin) -> Void
    @Environment(\.sduiMapProvider) private var provider

    var body: some View {
        Group {
            if let provider, !SduiMotion.pausedForScreenshots {
                provider(SduiMapState(map: map, tapPin: tapPin))
            } else {
                SduiMapPlaceholder(map: map, tapPin: tapPin)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(SwiftUI.Text(verbatim: map.alt))
    }
}

/// プロバイダが無いときの代わりの絵。下地の上に、枠に入るピンを Web メルカトルの位置（``SduiMapCamera``）に置く。動かせない。
struct SduiMapPlaceholder: View {
    let map: SduiComponent.Map
    let tapPin: @MainActor (SduiMapPin) -> Void
    @Environment(\.colorScheme) private var colorScheme

    /// ピンの絵の一辺。
    static let pinSize: CGFloat = 28

    var body: some View {
        GeometryReader { proxy in
            let width = Double(proxy.size.width), height = Double(proxy.size.height)
            ZStack(alignment: .topLeading) {
                // 下地は #3C4043（暗い表示）/ #E8EAED（明るい表示）。Compose と同じ。
                (colorScheme == .dark ? Color(red: 60 / 255, green: 64 / 255, blue: 67 / 255) : Color(red: 232 / 255, green: 234 / 255, blue: 237 / 255))
                ForEach(map.pins) { pin in
                    let point = SduiMapCamera.point(of: pin.coordinate, center: map.center, zoom: map.zoom, width: width, height: height)
                    if SduiMapCamera.contains(point, width: width, height: height) {
                        SduiMapPinButton(pin: pin, tap: tapPin)
                            .position(x: point.x, y: point.y - Self.pinSize / 2)
                    }
                }
            }
            // 位置は左からなので、右から左の言語でも裏返さない（仕様 13 節「地図」）。
            .environment(\.layoutDirection, .leftToRight)
        }
    }
}

/// ピン 1 本（先が座標を指す絵）。押すと `onPinTap`、読み上げは `title` の名前のボタン。
struct SduiMapPinButton: View {
    let pin: SduiMapPin
    let tap: @MainActor (SduiMapPin) -> Void

    var body: some View {
        Button { tap(pin) } label: {
            Image(systemName: "mappin.circle.fill")
                .resizable()
                .scaledToFit()
                .frame(width: SduiMapPlaceholder.pinSize, height: SduiMapPlaceholder.pinSize)
                .foregroundStyle(Color.white, pin.tint.swiftUI)
                .shadow(color: .black.opacity(0.25), radius: 1, y: 1)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(SwiftUI.Text(verbatim: pin.title))
    }
}

extension SduiNodeView {
    /// 地図（仕様 13 節「地図」）。枠は image と同じく JSON だけで決める。ピンを押したら、そのピンの `item`・`index` で `onPinTap`。
    @ViewBuilder
    func mapContent(_ map: SduiComponent.Map, style: SduiStyle, propsLocation: String) -> some View {
        SduiMediaFrame(frame: SduiImageFrame.resolve(style, location: propsLocation, report: context.report)) {
            SduiMapView(map: map, tapPin: { fire("onPinTap", extra: SduiComponent.Map.locals(of: $0)) })
        }
    }
}
#endif

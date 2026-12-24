#if canImport(SwiftUI)
import CoreGraphics
import SduiNativeCore
import SwiftUI

/// 下のタブのアイコンの画像（仕様 18 節の `iconImage`）を取るアプリの実装。ライブラリは HTTP を叩かないので、取得・キャッシュは
/// アプリが持つ。`sduiImageProvider(_:)` と別なのは、OS のタブのバーがビューでなく絵しか受け取らないため。
///
/// 返した絵の形（不透明な所）だけを使い、名前のアイコンと同じ色で塗って、長い辺を 24pt に収める（72px 以上の絵を返すと、
/// どの端末でもぼけない）。取れないときは `nil` を返すか、エラーを投げる（報告して、`icon` の名前の絵のまま描く）。
///
/// ```swift
/// .sduiTabIconLoader { url in
///     guard let url = URL(string: url) else { return nil }
///     let (data, _) = try await URLSession.shared.data(from: url)
///     return UIImage(data: data)?.cgImage
/// }
/// ```
public typealias SduiTabIconLoader = @MainActor (_ url: String) async throws -> CGImage?

private struct TabIconLoaderKey: EnvironmentKey {
    static let defaultValue: SduiTabIconLoader? = nil
}

extension EnvironmentValues {
    var sduiTabIconLoader: SduiTabIconLoader? {
        get { self[TabIconLoaderKey.self] }
        set { self[TabIconLoaderKey.self] = newValue }
    }
}

extension View {
    /// 下のタブのアイコンの画像（骨格の `iconImage`。仕様 18 節）を取る関数を渡す。渡さなければ、`icon` の名前の絵で描く。
    public func sduiTabIconLoader(_ loader: @escaping SduiTabIconLoader) -> some View {
        environment(\.sduiTabIconLoader, loader)
    }
}

/// ``SduiTabHost`` のタブのアイコンの画像。取れた絵を持ち、取れなかったものは、選んでいるタブが変わったときに取り直す。
@MainActor
final class SduiTabIconModel: ObservableObject {
    /// 取れた絵（URL はコードポイントの並びで引く。正規化しない）。
    @Published private(set) var images: [[Unicode.Scalar]: CGImage] = [:]
    private var loading: Set<[Unicode.Scalar]> = []
    /// 最後に知らされた、選んでいるタブ（取っている間に変わったら、失敗した後に続けて取り直す）。
    private var selected = 0
    private var reported: Set<[Unicode.Scalar]> = []

    /// まだ取れていない画像を取り始める。取っている途中のものは、そのまま続ける。
    func load(_ tabs: [SduiAppTab], selected: Int, loader: SduiTabIconLoader?, report: SduiIssueReporter?) {
        self.selected = selected
        for tab in tabs {
            for url in tab.iconImage?.urls ?? [] {
                let key = Array(url.unicodeScalars)
                guard images[key] == nil, !loading.contains(key) else { continue }
                let location = "\(tab.location).iconImage"
                guard let loader else {
                    fail(key, at: location, "no tab icon loader; pass one with sduiTabIconLoader", report)
                    continue
                }
                loading.insert(key)
                Task { [weak self] in
                    while let tried = self?.selected {
                        var message = "the tab icon image could not be loaded"
                        var image: CGImage?
                        do {
                            image = try await loader(url)
                        } catch {
                            message += ": \(error)"
                        }
                        guard let self else { return }
                        if let image, image.width > 0, image.height > 0 {
                            self.images[key] = image
                            break
                        }
                        self.fail(key, at: location, message, report)
                        // 取っている間にタブが変わっていたら、続けて取り直す（変わっていなければ、次に変わったときに取り直す）。
                        if self.selected == tried { break }
                    }
                    self?.loading.remove(key)
                }
            }
        }
    }

    /// 描く画像（選び方はコアの ``SduiAppTab/iconImageUrl(selected:loaded:)``）。無ければ名前の絵で描く。
    func image(for tab: SduiAppTab, selected: Bool) -> CGImage? {
        tab.iconImageUrl(selected: selected) { images[Array($0.unicodeScalars)] != nil }
            .flatMap { images[Array($0.unicodeScalars)] }
    }

    /// 同じ画像の失敗は 1 回だけ報告する（取り直すたびに繰り返さない）。
    private func fail(_ key: [Unicode.Scalar], at location: String, _ message: String, _ report: SduiIssueReporter?) {
        if reported.insert(key).inserted { report?(SduiIssue(.invalidApp, at: location, message)) }
    }
}

/// タブのアイコンの画像を取り始めるきっかけ（出たとき、取る画像・選んでいるタブ・関数の有無が変わったとき）。
struct SduiTabIconLoading: ViewModifier {
    let tabs: [SduiAppTab]
    let selected: Int
    let model: SduiTabIconModel
    @Environment(\.sduiTabIconLoader) private var loader
    @Environment(\.sduiIssueReporter) private var report

    private struct Trigger: Equatable {
        let urls: [[Unicode.Scalar]]
        let selected: Int
        let hasLoader: Bool
    }

    func body(content: Content) -> some View {
        let urls = tabs.flatMap { $0.iconImage?.urls ?? [] }.map { Array($0.unicodeScalars) }
        content.task(id: Trigger(urls: urls, selected: selected, hasLoader: loader != nil)) {
            model.load(tabs, selected: selected, loader: loader, report: report)
        }
    }
}

/// タブのバーに渡す絵。長い辺を 24pt に収め、名前のアイコンと同じ色で塗る。
@MainActor
enum SduiTabIconImage {
    static let side: CGFloat = 24

    static func image(_ image: CGImage) -> Image {
        let scale = CGFloat(max(image.width, image.height)) / side
        #if canImport(UIKit)
        return Image(uiImage: UIImage(cgImage: image, scale: scale, orientation: .up).withRenderingMode(.alwaysTemplate))
        #else
        return Image(decorative: image, scale: scale).renderingMode(.template)
        #endif
    }

    /// 名前の絵が無いタブが、画像を取るまで場所を空けておく透明な絵（取れたときに名前の位置を動かさない）。
    static let placeholder: CGImage? = CGContext(
        data: nil, width: 24, height: 24, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )?.makeImage()
}
#endif

import AVFoundation
import AVKit
import JsonUI
import SwiftUI
import UIKit
import XCTest

/// `pager` の中の自動再生の `video`（仕様 13 節・14.3 節、#1628）。同梱のプロバイダ（`JsonUIAVPlayerVideo`）で、めくった先の動画を
/// 本当に再生するかを `AVPlayer` で確かめる。ライブラリの判定（どれを再生するか）が正しくても、プロバイダが受け取った新しい
/// `shouldPlay` を読まずに 1 つ前の値で動くと、めくりの後に描き直しが続かない画面（店の商品の写真）では再生しない。
extension DeviceFlowTests {
    /// 1 枚目が画像・2 枚目が自動再生の動画の `pager`（店の商品の写真と同じ形）で、2 枚目へめくると動画を再生し、1 枚目へ戻すと止める。
    func testAutoplayVideoInPagerPlaysOnTheShownPage() throws {
        let original = try AccessibilitySwitch.isEnabled()
        try AccessibilitySwitch.setEnabled(true)
        defer { try? AccessibilitySwitch.setEnabled(original) }
        // 動画はファイルにもエンコーダにも頼らず、メモリの中の mp4 を AVAssetResourceLoader で渡す（CI の Mac でも同じに動く）。
        let clip = InMemoryClip()
        let json = #"""
        {"state":{"page":0,"slides":[{"url":"https://example.com/p.png","kind":"image"},{"url":"https://example.com/b.mp4","kind":"video"}]},
         "body":{"type":"scroll","children":[{"type":"column","children":[
          {"type":"pager","props":{"items":"${state.slides}","key":"url","bind":"page","width":"fill","height":300},
           "template":{"type":"stack","props":{"width":"fill","height":"fill"},"children":[
            {"type":"image","visible":"${item.kind != 'video'}","props":{"url":"${item.url}","width":"fill","height":"fill"}},
            {"type":"video","visible":"${item.kind == 'video'}","props":{"url":"${item.url}","autoplay":true,"loop":true,"muted":true,"controls":false,"width":"fill","height":"fill"}}]}},
          {"type":"button","props":{"title":"1 枚目"},"onTap":{"type":"setState","path":"page","value":0}},
          {"type":"button","props":{"title":"2 枚目"},"onTap":{"type":"setState","path":"page","value":1}}
        ]}]}}
        """#
        // 自前の窓の UIHostingController には場面が scenePhase を渡さないので、前面にいることにする（アプリの中の画面と同じ）。
        let root = JsonUIView(document: try JsonUIDocument.parse(json))
            .environment(\.scenePhase, .active)
            .jsonUIVideoProvider { state in
                AnyView(JsonUIAVPlayerVideo(state: state) { _ in clip.asset() })
            }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw XCTSkip("窓の場面が無い（テストはアプリの中で回す）")
        }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: root)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.rootViewController = nil
        }
        // 1 枚目を描き終えて落ち着くまで待つ（ここで再生していたら誤り）。
        RunLoop.current.run(until: Date().addingTimeInterval(2))
        XCTAssertFalse(Self.playing(in: window), "1 枚目（画像）で動画を再生する")

        try tap("2 枚目", in: window)
        XCTAssertTrue(Self.waitUntil(seconds: 5) { Self.playing(in: window) }, "2 枚目へめくっても動画を再生しない")

        try tap("1 枚目", in: window)
        XCTAssertTrue(Self.waitUntil(seconds: 5) { !Self.playing(in: window) }, "1 枚目へ戻しても動画を止めない")
    }

    /// 窓の中のどれかの `AVPlayer` が再生しようとしているか（`rate` が 0 でない）。
    private static func playing(in window: UIWindow) -> Bool {
        var stack = [window.rootViewController].compactMap { $0 }
        while let controller = stack.popLast() {
            if let player = (controller as? AVPlayerViewController)?.player, player.rate != 0 { return true }
            stack.append(contentsOf: controller.children)
        }
        return false
    }

    private func tap(_ label: String, in window: UIWindow) throws {
        let button = try XCTUnwrap(Self.waitFor(seconds: 5) { Self.accessibilityElement(labeled: label, in: window) }, "「\(label)」が無い")
        button.accessibilityActivate()
    }

    private static func accessibilityElement(labeled label: String, in root: NSObject) -> NSObject? {
        var seen: Set<ObjectIdentifier> = []
        var stack: [NSObject] = [root]
        while let node = stack.popLast(), seen.count < 10_000 {
            guard seen.insert(ObjectIdentifier(node)).inserted else { continue }
            if node.isAccessibilityElement, node.accessibilityLabel == label { return node }
            if let children = node.accessibilityElements as? [NSObject], !children.isEmpty {
                stack.append(contentsOf: children)
                continue
            }
            let count = node.accessibilityElementCount()
            if count != NSNotFound, count > 0 {
                stack.append(contentsOf: (0 ..< count).compactMap { node.accessibilityElement(at: $0) as? NSObject })
            } else if let view = node as? UIView {
                stack.append(contentsOf: view.subviews)
            }
        }
        return nil
    }
}

/// 1 秒の小さな動画（16×16 の黒、10 コマ）を、ファイルを書かずに `AVURLAsset` として渡す。中身は前もって作った mp4 の
/// バイト列で、独自のスキームの URL への読み込みを `AVAssetResourceLoader` の委譲が受けて、メモリから返す。
private final class InMemoryClip: NSObject, AVAssetResourceLoaderDelegate, @unchecked Sendable {
    private let data = Data(base64Encoded: """
        AAAAHGZ0eXBtcDQyAAAAAWlzb21tcDQxbXA0MgAAA0xtb292AAAAbG12aGQAAAAA50qUV+dKlFgAAAJYAAACWAABAAABAAAAAAAA
        AAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAC2HRy
        YWsAAABcdGtoZAAAAAHnSpRX50qUWAAAAAEAAAAAAAACWAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAA
        AAAAAAAAAEAAAAAAEAAAABAAAAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAAAlgAAAB4AAEAAAAAAlBtZGlhAAAAIG1kaGQAAAAA
        50qUV+dKlFgAAAJYAAACWFXEAAAAAAAxaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAENvcmUgTWVkaWEgVmlkZW8AAAAB921p
        bmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAbdzdGJsAAAAoXN0c2QA
        AAAAAAAAAQAAAJFhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAA
        AAAAAAAAAAAAAAAAAAAAGP//AAAAJ2F2Y0MBZAAL/+EADCdkAAusVlDDeBZgpQEABCjuPLD9+PgAAAAACmZpZWwBAAAAAApjaHJt
        AAAAAAAYc3R0cwAAAAAAAAABAAAACgAAADwAAABgY3R0cwAAAAAAAAAKAAAAAQAAAHgAAAABAAABLAAAAAEAAAB4AAAAAQAAAAAA
        AAABAAAAPAAAAAEAAAEsAAAAAQAAAHgAAAABAAAAAAAAAAEAAAA8AAAAAQAAAHgAAAAUc3RzcwAAAAAAAAABAAAAAQAAABZzZHRw
        AAAAACAQEBgYEBAYGBAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAoAAAABAAAAPHN0c3oAAAAAAAAAAAAAAAoAAABwAAAAGQAAABcA
        AAAXAAAAFQAAABgAAAAVAAAAFQAAABUAAAAYAAAAFHN0Y28AAAAAAAAAAQAAA3gAAAABbWRhdAAAAAAAAAFLAAAANgYFLUdWStxc
        TEM/lO/FETzRQ6gBAAADAAEDAAADAAECAAHmAAsAAAMAAAMAAAMBmgwDkT8BgAAAADIluCAf3gjlTP+CzB6bUkQAUXvbWI96Chke
        5rmDp9W2soHzYayoY2+o56cAADaAFcM9GAAAABUh4RBftmvQThCQ4oAJBgIMbf+KiVYAAAATIaiChL/pgRBKgAP11NwNXYpAQAAA
        ABMBqMGP/+ySRogABRubzxO4yXeAAAAAEQGow4//Uw15ABOuNf8XmhpMAAAAFCHjIaIl/wHKPoAD99iV9FXuFVuAAAAAESGpBoS/
        SUv6AA/XjCHtyGWOAAAAEQGpRYk/XJ/rABhcExR+/zFQAAAAEQGpR4k/XJ/rABhcExR+/zFQAAAAFCHlJaIl/wHKPoAD99iV9FXu
        FVuA
        """, options: .ignoreUnknownCharacters)!
    private let queue = DispatchQueue(label: "pager-video-clip")

    /// 委譲は弱く持たれるので、このクリップを生かしておく間だけ読める。
    func asset() -> AVURLAsset {
        let asset = AVURLAsset(url: URL(string: "jsonui-test-clip://clip/clip.mp4")!)
        asset.resourceLoader.setDelegate(self, queue: queue)
        return asset
    }

    func resourceLoader(_ resourceLoader: AVAssetResourceLoader,
                        shouldWaitForLoadingOfRequestedResource request: AVAssetResourceLoadingRequest) -> Bool {
        if let info = request.contentInformationRequest {
            info.contentType = AVFileType.mp4.rawValue
            info.contentLength = Int64(data.count)
            info.isByteRangeAccessSupported = true
        }
        if let range = request.dataRequest {
            let start = Int(range.requestedOffset)
            let end = range.requestsAllDataToEndOfResource ? data.count : min(data.count, start + range.requestedLength)
            if start < end { range.respond(with: data.subdata(in: start ..< end)) }
        }
        request.finishLoading()
        return true
    }
}

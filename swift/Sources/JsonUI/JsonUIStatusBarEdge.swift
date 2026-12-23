#if canImport(SwiftUI)
import SwiftUI

// 上のバーを隠した画面の、状態バーの帯の扱い（仕様 1.4 節・12 節の `ignoresSafeArea`）。Android と同じ見え方にする。
//
// - 縦のスクロールの中身は、安全領域の上の線で切る（`barStyle` が `transparent`・`scrollEdge` の画面も同じ）（SwiftUI の `ScrollView` は、安全領域の端に接すると状態バーの裏まで
//   中身を通す。Compose のスクロールは自分の枠で切る）。スクロールに `ignoresSafeArea: top` を書けば、枠が画面の上端まで
//   広がるので、今までどおり状態バーの裏まで通る。
// - 画面のルートの `background`（色かグラデーション）を状態バーの帯まで広げる（帯とルートの枠を 1 つの範囲として塗る）。
//   バーを透かす画面（`barStyle` が `transparent`・`scrollEdge`）では広げない（帯まで塗るのは `backgroundIgnoresSafeArea: top`）。
//
// バーを出す画面では何もしない（中身がバーの下を通るのは OS の標準）。

private struct ClipsTopSafeAreaKey: EnvironmentKey {
    static let defaultValue = false
}

private struct ExtendsBackgroundToTopKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// 上のバーを隠した画面の中か。中の縦のスクロールを、安全領域の上の線で切る。
    var jsonUIClipsTopSafeArea: Bool {
        get { self[ClipsTopSafeAreaKey.self] }
        set { self[ClipsTopSafeAreaKey.self] = newValue }
    }

    /// 次に描くノードが、上のバーを隠した画面のルートか。その `background` を状態バーの帯まで広げる。
    /// ルートのスタイルが受け取り、子には `false` で渡す（子の背景は広げない）。
    var jsonUIExtendsBackgroundToTop: Bool {
        get { self[ExtendsBackgroundToTopKey.self] }
        set { self[ExtendsBackgroundToTopKey.self] = newValue }
    }
}

/// 上の縁だけで切る形（左右・下にはみ出す影や引っ張りの表示は切らない）。
private struct TopEdgeClip: Shape {
    func path(in rect: CGRect) -> Path {
        // 左右・下は十分に広く取る（長さの上限 10000pt より大きく）。
        let far: CGFloat = 100_000
        return Path(CGRect(x: rect.minX - far, y: rect.minY, width: rect.width + far * 2, height: rect.height + far))
    }
}

/// 縦のスクロールに付ける。上のバーを隠した画面の中なら、枠の上の縁で中身を切る。
struct JsonUITopSafeAreaClip: ViewModifier {
    let vertical: Bool
    @Environment(\.jsonUIClipsTopSafeArea) private var clips

    @ViewBuilder
    func body(content: Content) -> some View {
        if clips, vertical {
            content.clipShape(TopEdgeClip())
        } else {
            content
        }
    }
}
#endif

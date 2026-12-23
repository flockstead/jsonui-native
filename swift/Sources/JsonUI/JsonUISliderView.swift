#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `slider`（仕様 13.1 節）。書く値・`onChange` を実行するかはコアの `Slider` が決める。指で動かしている間は `write` で `bind` に
/// 書き続け、指を離したときに、動かし始めたときの値から変わっていれば `finish`（`onChange`）を呼ぶ。読み上げの「増やす」「減らす」では
/// 1 段動かしてすぐ `finish` を呼ぶ。
///
/// - 1 つの値: iOS の標準の `Slider`。刻みは `bind` に書く前にコアで合わせ、つまみは書いた値の位置に出す。
/// - 範囲: iOS 16 に標準の部品が無いので、標準の `Slider` と同じ形（高さ 4pt の溝と、白い丸い 28pt のつまみ 2 つ）を自前で描く。
struct JsonUISliderView: View {
    let slider: JsonUIComponent.Slider
    /// 出す位置。1 つの値なら `min...値`、範囲なら `下限...上限`（`Slider.value`・`Slider.bounds` で決めたもの）。
    let shown: ClosedRange<Double>
    /// 今の `bind` の値。描き直しを待たずに Store から読み直す（速く動かしたときに古い値で比べない）。
    let latest: () -> JsonValue
    let write: (JsonValue) -> Void
    let finish: () -> Void

    /// 動かし始めたときの `bind` の値（動かしていなければ `nil`）。
    @State private var start: JsonValue?
    /// 指で動かしている間（`onEditingChanged` が真の間）。
    @State private var editing = false
    /// 指を離したら増やして、標準の `Slider` を作り直す（刻みの中で離して書かなかったとき、つまみを `bind` の値の位置に戻す）。
    @State private var revision = 0

    private var enabled: Bool { !slider.disabled && slider.bind != nil && slider.max > slider.min }

    var body: some View {
        Group {
            if slider.isRange {
                JsonUIRangeSlider(slider: slider, shown: shown, enabled: enabled, latest: latest, write: write, finish: finish)
            } else {
                single
            }
        }
        .disabled(!enabled)
    }

    private var single: some View {
        let binding = Binding<Double>(
            get: { shown.upperBound },
            set: { raw in
                // 動かし始めの合図より先に値が来ても、動かし始めの値を取り損ねない。
                if start == nil { start = latest() }
                if let next = slider.slide(to: raw, current: latest()) { write(next) }
                // 指で動かしていないのに値が来た（キーボードなど）。同じ順番の中で動かし始めの合図が来なければ、1 段の操作として終える。
                if !editing { DispatchQueue.main.async { if !editing { end() } } }
            }
        )
        return Slider(
            value: binding,
            in: slider.min...Swift.max(slider.max, slider.min + 1),
            onEditingChanged: { isEditing in
                editing = isEditing
                if isEditing {
                    if start == nil { start = latest() }
                } else {
                    end()
                    revision += 1
                }
            }
        )
        .id(revision)
        .tint(slider.tint?.swiftUI)
        .accessibilityValue(SwiftUI.Text(verbatim: JsonNumberFormat.canonical(shown.upperBound)))
        .accessibilityAdjustableAction { direction in nudge(nil, direction) }
    }

    /// 動かし終えた。動かし始めの値から変わっていれば `onChange`。
    private func end() {
        if let start, JsonUIComponent.Slider.shouldRunOnChange(atStart: start, atEnd: latest()) { finish() }
        start = nil
    }

    private func nudge(_ thumb: JsonUISliderThumb?, _ direction: AccessibilityAdjustmentDirection) {
        let up: Bool
        switch direction {
        case .increment: up = true
        case .decrement: up = false
        @unknown default: return
        }
        guard let next = slider.nudge(thumb, up: up, current: latest()) else { return }
        write(next)
        finish()
    }
}

/// 範囲のスライダー。押した所に近いつまみ（2 つが重なっていれば、最初に動かした向き）を動かす。標準の `Slider` と同じく、押して離した
/// だけでは動かさず、縦に動かし始めたら親のスクロールに譲る。
private struct JsonUIRangeSlider: View {
    let slider: JsonUIComponent.Slider
    let shown: ClosedRange<Double>
    let enabled: Bool
    let latest: () -> JsonValue
    let write: (JsonValue) -> Void
    let finish: () -> Void

    @Environment(\.layoutDirection) private var layoutDirection
    /// 動かしている操作（押し始めた所・動かし始めたときの `bind` の値・動かしているつまみ。重なっていてまだ決まっていなければ `nil`）。
    /// `ignored` は縦に動かし始めた操作（何もしない）。取り消されて `onEnded` が来なかった操作は、次の操作の押し始めの所が違うことで見分ける。
    @State private var drag: (origin: CGPoint, start: JsonValue, thumb: JsonUISliderThumb?, ignored: Bool)?

    static let thumbSize: CGFloat = 28
    static let trackHeight: CGFloat = 4

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            ZStack(alignment: .topLeading) {
                Capsule().fill(JsonUIProgressView.defaultTrack)
                    .frame(width: width, height: Self.trackHeight)
                    .offset(y: (Self.thumbSize - Self.trackHeight) / 2)
                let lower = x(shown.lowerBound, width), upper = x(shown.upperBound, width)
                Rectangle().fill(slider.tint?.swiftUI ?? .accentColor)
                    .frame(width: abs(upper - lower), height: Self.trackHeight)
                    .offset(x: Swift.min(lower, upper), y: (Self.thumbSize - Self.trackHeight) / 2)
                thumb(.lower, value: shown.lowerBound, at: lower)
                thumb(.upper, value: shown.upperBound, at: upper)
            }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 4).onChanged { changed($0, width: width) }.onEnded { _ in ended() })
        }
        .frame(height: Self.thumbSize)
        // 使えないときに薄くするのは JsonUINodeView（背景・枠線を含めて。dimsWhenDisabled）。
    }

    private func thumb(_ thumb: JsonUISliderThumb, value: Double, at center: CGFloat) -> some View {
        Circle()
            .fill(Color.white)
            .overlay(Circle().stroke(Color.black.opacity(0.04), lineWidth: 0.5))
            .shadow(color: .black.opacity(0.15), radius: 4, y: 2)
            .frame(width: Self.thumbSize, height: Self.thumbSize)
            .offset(x: center - Self.thumbSize / 2)
            // 下限・上限のつまみを、この順に別の要素として値を読む。
            .accessibilityElement()
            .accessibilityValue(SwiftUI.Text(verbatim: JsonNumberFormat.canonical(value)))
            .accessibilityAdjustableAction { direction in
                let up: Bool
                switch direction {
                case .increment: up = true
                case .decrement: up = false
                @unknown default: return
                }
                guard enabled, let next = slider.nudge(thumb, up: up, current: latest()) else { return }
                write(next)
                finish()
            }
    }

    /// 位置 `value` のつまみの中心の横の座標（左から）。中心は、両端からつまみの半分だけ内側を動く。
    private func x(_ value: Double, _ width: CGFloat) -> CGFloat {
        let span = slider.max - slider.min
        let fraction = span > 0 ? CGFloat(Swift.min(Swift.max((value - slider.min) / span, 0), 1)) : 0
        let along = Self.thumbSize / 2 + fraction * Swift.max(width - Self.thumbSize, 0)
        return layoutDirection == .rightToLeft ? width - along : along
    }

    /// 横の座標 `x` の位置（`min`〜`max`）。
    private func value(_ x: CGFloat, _ width: CGFloat) -> Double {
        let usable = Swift.max(width - Self.thumbSize, 1)
        let along = layoutDirection == .rightToLeft ? width - x : x
        let fraction = Swift.min(Swift.max((along - Self.thumbSize / 2) / usable, 0), 1)
        return slider.min + Double(fraction) * (slider.max - slider.min)
    }

    private func changed(_ gesture: DragGesture.Value, width: CGFloat) {
        guard enabled else { return }
        if let current = drag, current.origin != gesture.startLocation {
            // 前の操作は取り消された（onEnded が来なかった）。終えたものとして扱う。
            ended()
        }
        if drag == nil {
            let start = latest()
            let now = slider.bounds(of: start, location: "", report: nil)
            let dx = gesture.translation.width, dy = gesture.translation.height
            drag = (
                gesture.startLocation, start,
                JsonUIComponent.Slider.nearestThumb(
                    at: Double(gesture.startLocation.x), lower: Double(x(now.lowerBound, width)), upper: Double(x(now.upperBound, width))
                ),
                abs(dy) > abs(dx)
            )
        }
        guard var current = drag, !current.ignored else { return }
        if current.thumb == nil {
            current.thumb = JsonUIComponent.Slider.thumb(
                movingBy: Double(gesture.location.x - gesture.startLocation.x), rightToLeft: layoutDirection == .rightToLeft
            )
            drag = current
        }
        guard let thumb = current.thumb else { return }
        if let next = slider.slide(thumb, to: value(gesture.location.x, width), current: latest()) { write(next) }
    }

    private func ended() {
        guard let current = drag else { return }
        drag = nil
        if !current.ignored, JsonUIComponent.Slider.shouldRunOnChange(atStart: current.start, atEnd: latest()) { finish() }
    }
}
#endif

#if canImport(SwiftUI)
import JsonUICore
import SwiftUI

/// `cornerRadius` の形（仕様 12 節）。角ごとの半径で、左右は書字方向に従う（Compose の `RoundedCornerShape` の start・end と
/// 同じ）。角は円弧。
///
/// 半径が枠に収まらないときの縮め方はコアの ``JsonUICornerRadii/fitted(width:height:)``（Compose と同じ）。4 つが同じ半径の
/// ときは `RoundedRectangle` と同じ形（短い辺の半分まで）。
struct JsonUICornerShape: InsettableShape {
    var topStart: CGFloat
    var topEnd: CGFloat
    var bottomStart: CGFloat
    var bottomEnd: CGFloat
    /// 右から左の画面か（start を右にする）。
    var rightToLeft: Bool
    /// 枠線を内側に描くために縮めた量。
    var insetAmount: CGFloat = 0

    init(_ corners: JsonUICornerRadii?, rightToLeft: Bool) {
        topStart = CGFloat(corners?.topStart ?? 0)
        topEnd = CGFloat(corners?.topEnd ?? 0)
        bottomStart = CGFloat(corners?.bottomStart ?? 0)
        bottomEnd = CGFloat(corners?.bottomEnd ?? 0)
        self.rightToLeft = rightToLeft
    }

    // 角ごとの半径と縮めた量を動かせるようにする（`animation`。RoundedRectangle の inset した形が cornerSize と inset の
    // 量を動かすのと同じ。量を動かさないと、枠線の太さを動かす間に線が枠からはみ出す）。
    var animatableData: AnimatablePair<AnimatablePair<AnimatablePair<CGFloat, CGFloat>, AnimatablePair<CGFloat, CGFloat>>, CGFloat> {
        get { AnimatablePair(AnimatablePair(AnimatablePair(topStart, topEnd), AnimatablePair(bottomStart, bottomEnd)), insetAmount) }
        set {
            topStart = newValue.first.first.first
            topEnd = newValue.first.first.second
            bottomStart = newValue.first.second.first
            bottomEnd = newValue.first.second.second
            insetAmount = newValue.second
        }
    }

    func inset(by amount: CGFloat) -> JsonUICornerShape {
        var shape = self
        shape.insetAmount += amount
        return shape
    }

    func path(in rect: CGRect) -> Path {
        // 4 つが同じ半径なら RoundedRectangle に任せる（前と同じ形・同じ画素にする）。
        if topStart == topEnd, topStart == bottomStart, topStart == bottomEnd {
            return RoundedRectangle(cornerRadius: max(0, topStart), style: .circular).inset(by: insetAmount).path(in: rect)
        }
        let frame = rect.insetBy(dx: insetAmount, dy: insetAmount)
        guard frame.width > 0, frame.height > 0 else { return Path() }
        // 枠で決めた半径を縮めた分だけ小さくし（strokeBorder が RoundedRectangle を縮めるのと同じ）、縮めた枠にもう一度収める
        // （0 で止めた角の分だけ組の和が枠を超えて、弧が逆に回らないように）。
        let outer = JsonUICornerRadii(
            topStart: Double(topStart), topEnd: Double(topEnd), bottomStart: Double(bottomStart), bottomEnd: Double(bottomEnd)
        ).fitted(width: Double(rect.width), height: Double(rect.height))
        let amount = Double(insetAmount)
        let r = JsonUICornerRadii(
            topStart: outer.topStart - amount, topEnd: outer.topEnd - amount,
            bottomStart: outer.bottomStart - amount, bottomEnd: outer.bottomEnd - amount
        ).fitted(width: Double(frame.width), height: Double(frame.height))
        // 左上・右上・右下・左下（右から左の画面では start と end を入れ替える）。
        let topLeft = CGFloat(rightToLeft ? r.topEnd : r.topStart)
        let topRight = CGFloat(rightToLeft ? r.topStart : r.topEnd)
        let bottomRight = CGFloat(rightToLeft ? r.bottomStart : r.bottomEnd)
        let bottomLeft = CGFloat(rightToLeft ? r.bottomEnd : r.bottomStart)
        var path = Path()
        path.move(to: CGPoint(x: frame.minX + topLeft, y: frame.minY))
        path.addLine(to: CGPoint(x: frame.maxX - topRight, y: frame.minY))
        path.addArc(center: CGPoint(x: frame.maxX - topRight, y: frame.minY + topRight), radius: topRight,
                    startAngle: .degrees(-90), endAngle: .degrees(0), clockwise: false)
        path.addLine(to: CGPoint(x: frame.maxX, y: frame.maxY - bottomRight))
        path.addArc(center: CGPoint(x: frame.maxX - bottomRight, y: frame.maxY - bottomRight), radius: bottomRight,
                    startAngle: .degrees(0), endAngle: .degrees(90), clockwise: false)
        path.addLine(to: CGPoint(x: frame.minX + bottomLeft, y: frame.maxY))
        path.addArc(center: CGPoint(x: frame.minX + bottomLeft, y: frame.maxY - bottomLeft), radius: bottomLeft,
                    startAngle: .degrees(90), endAngle: .degrees(180), clockwise: false)
        path.addLine(to: CGPoint(x: frame.minX, y: frame.minY + topLeft))
        path.addArc(center: CGPoint(x: frame.minX + topLeft, y: frame.minY + topLeft), radius: topLeft,
                    startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
        path.closeSubpath()
        return path
    }
}
#endif

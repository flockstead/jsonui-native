#if canImport(CoreGraphics)
import CoreGraphics

extension SVGDocument {
    /// 文書を `context` の (0, 0)〜`size` に描きます（`viewportTransform` で合わせ、外ははみ出さないように切り抜く）。
    ///
    /// `context` は上が y = 0 の座標のもの（UIKit の描画・SwiftUI の `GraphicsContext.withCGContext` が渡すもの）。
    /// グラデーションの `spread` は、`reflect`・`repeat` も `pad` として描きます（Android の `draw` と同じ）。
    /// Kotlin の `SvgDocument.draw`（minisvg-android）と同じ描き方。
    public func draw(in context: CGContext, size: CGSize) {
        guard size.width > 0, size.height > 0, size.width.isFinite, size.height.isFinite else { return }
        context.saveGState()
        defer { context.restoreGState() }
        context.clip(to: CGRect(origin: .zero, size: size))
        context.concatenate(viewportTransform(width: Double(size.width), height: Double(size.height)).cgAffineTransform)
        for node in children { SVGCoreGraphics.draw(node, in: context) }
    }
}

extension SVGDocument.Matrix {
    /// CoreGraphics の行列（並びは同じ）。
    public var cgAffineTransform: CGAffineTransform {
        CGAffineTransform(a: CGFloat(a), b: CGFloat(b), c: CGFloat(c), d: CGFloat(d), tx: CGFloat(e), ty: CGFloat(f))
    }
}

/// CoreGraphics でなぞる。判断は読み手（`SVGDocument.parse`）が済ませているので、ここは木をそのまま描くだけ。
enum SVGCoreGraphics {
    typealias Doc = SVGDocument

    static func draw(_ node: Doc.Node, in context: CGContext) {
        switch node {
        case let .group(group):
            context.saveGState()
            defer { context.restoreGState() }
            context.concatenate(group.transform.cgAffineTransform)
            if let clip = group.clip { self.clip(clip, in: context) }
            withOpacity(group.opacity, in: context) {
                for child in group.children { draw(child, in: context) }
            }
        case let .shape(shape):
            context.saveGState()
            defer { context.restoreGState() }
            context.concatenate(shape.transform.cgAffineTransform)
            if let clip = shape.clip { self.clip(clip, in: context) }
            let path = cgPath(shape.path)
            withOpacity(shape.opacity, in: context) {
                if let fill = shape.fill { self.fill(path, fill, in: context) }
                if let stroke = shape.stroke { self.stroke(path, stroke, in: context) }
            }
        }
    }

    /// 不透明度が 1 未満なら、まとめて描いてから掛ける（重なった所が濃くならないように）。
    private static func withOpacity(_ opacity: Double, in context: CGContext, _ body: () -> Void) {
        guard opacity < 1 else {
            body()
            return
        }
        context.saveGState()
        context.setAlpha(CGFloat(max(opacity, 0)))
        context.beginTransparencyLayer(auxiliaryInfo: nil)
        context.setAlpha(1)
        body()
        context.endTransparencyLayer()
        context.restoreGState()
    }

    static func cgPath(_ segments: [Doc.PathSegment]) -> CGPath {
        let path = CGMutablePath()
        for segment in segments {
            switch segment {
            case let .move(x, y): path.move(to: CGPoint(x: x, y: y))
            case let .line(x, y): path.addLine(to: CGPoint(x: x, y: y))
            case let .cubic(x1, y1, x2, y2, x, y):
                path.addCurve(to: CGPoint(x: x, y: y), control1: CGPoint(x: x1, y: y1), control2: CGPoint(x: x2, y: y2))
            case .close: path.closeSubpath()
            }
        }
        return path
    }

    private static func rule(_ rule: Doc.FillRule) -> CGPathFillRule { rule == .evenOdd ? .evenOdd : .winding }

    /// 切り抜きの形を合わせた（和）ものの内側だけを描くようにする。形ごとに塗りの規則が違ってもよいように、先に和を取る。
    private static func clip(_ clip: Doc.Clip, in context: CGContext) {
        var union: CGPath?
        for item in clip.paths {
            var transform = item.transform.cgAffineTransform
            guard let path = cgPath(item.path).copy(using: &transform) else { continue }
            // 和を取ると塗りの規則が要らない形になる（1 つだけでも規則を当てた形に直す）。
            union = union.map { $0.union(path, using: rule(item.rule)) } ?? path.union(CGMutablePath(), using: rule(item.rule))
        }
        // どの形も変換できなければ何も描かない（Android と同じ）。
        guard let union else {
            context.clip(to: .zero)
            return
        }
        context.addPath(union)
        context.clip(using: .winding)
    }

    private static func cgColor(_ color: Doc.Color, opacity: Double) -> CGColor {
        CGColor(
            srgbRed: CGFloat(color.red) / 255, green: CGFloat(color.green) / 255, blue: CGFloat(color.blue) / 255,
            alpha: CGFloat(color.alpha) / 255 * CGFloat(min(max(opacity, 0), 1))
        )
    }

    private static func fill(_ path: CGPath, _ fill: Doc.Fill, in context: CGContext) {
        if case let .solid(color) = fill.paint {
            context.setFillColor(cgColor(color, opacity: fill.opacity))
            context.addPath(path)
            context.fillPath(using: rule(fill.rule))
            return
        }
        context.saveGState()
        defer { context.restoreGState() }
        context.addPath(path)
        context.clip(using: rule(fill.rule))
        gradient(fill.paint, opacity: fill.opacity, in: context)
    }

    private static func stroke(_ path: CGPath, _ stroke: Doc.Stroke, in context: CGContext) {
        context.saveGState()
        defer { context.restoreGState() }
        context.setLineWidth(CGFloat(stroke.width))
        context.setLineCap(stroke.cap == .round ? .round : stroke.cap == .square ? .square : .butt)
        context.setLineJoin(stroke.join == .round ? .round : stroke.join == .bevel ? .bevel : .miter)
        context.setMiterLimit(CGFloat(stroke.miterLimit))
        if !stroke.dashes.isEmpty {
            context.setLineDash(phase: CGFloat(stroke.dashOffset), lengths: stroke.dashes.map { CGFloat($0) })
        }
        context.addPath(path)
        if case let .solid(color) = stroke.paint {
            context.setStrokeColor(cgColor(color, opacity: stroke.opacity))
            context.strokePath()
            return
        }
        // グラデーションの線は、線の形にしてから切り抜いて塗る。
        context.replacePathWithStrokedPath()
        context.clip()
        gradient(stroke.paint, opacity: stroke.opacity, in: context)
    }

    static func floatFinite(_ values: [Double]) -> Bool { values.allSatisfy { Float($0).isFinite } }

    /// 半透明の段があるとき、段の間を細かく分けて、アルファを掛けた色で混ぜた結果に近づける（CGGradient はアルファを掛けずに混ぜるが、
    /// SVG・Android はアルファを掛けて混ぜる。透明な段へ向かう色が黒ずまないように）。
    static func premultipliedStops(_ stops: [Doc.GradientStop]) -> [Doc.GradientStop] {
        guard stops.contains(where: { $0.color.alpha < 255 }) else { return stops }
        let steps = 16
        var out: [Doc.GradientStop] = []
        for (a, b) in zip(stops, stops.dropFirst()) {
            for k in 0..<steps {
                let t = Double(k) / Double(steps)
                let alpha = Double(a.color.alpha) * (1 - t) + Double(b.color.alpha) * t
                func channel(_ x: Int, _ y: Int) -> Int {
                    guard alpha > 0 else { return 0 }
                    let premultiplied = Double(x * a.color.alpha) * (1 - t) + Double(y * b.color.alpha) * t
                    return Int((premultiplied / alpha).rounded())
                }
                let color = Doc.Color(
                    red: channel(a.color.red, b.color.red), green: channel(a.color.green, b.color.green),
                    blue: channel(a.color.blue, b.color.blue), alpha: Int(alpha.rounded())
                )
                out.append(Doc.GradientStop(offset: a.offset + (b.offset - a.offset) * t, color: color))
            }
        }
        if let last = stops.last { out.append(last) }
        return out
    }

    /// いまの切り抜きの中をグラデーションで塗る。
    private static func gradient(_ paint: Doc.Paint, opacity: Double, in context: CGContext) {
        let stops: [Doc.GradientStop]
        let transform: Doc.Matrix
        switch paint {
        case .solid: return
        case let .linearGradient(g):
            stops = g.stops
            transform = g.transform
        case let .radialGradient(g):
            stops = g.stops
            transform = g.transform
        }
        // 長さ 0 の線形・半径が 0 の放射状は、最後の色で塗る（SVG の決まり。Android と同じ）。
        // float にしてあふれる座標も同じに扱う（Android は float で描き、あふれるとシェーダを作れないので、両 OS をそろえる）。
        let degenerate: Bool
        switch paint {
        case .solid: degenerate = false
        case let .linearGradient(g):
            degenerate = g.x1 == g.x2 && g.y1 == g.y2
                || !SVGCoreGraphics.floatFinite([g.x1, g.y1, g.x2, g.y2, Double(Float(g.x2) - Float(g.x1)), Double(Float(g.y2) - Float(g.y1))])
        case let .radialGradient(g):
            degenerate = !(Float(g.r) > 0) || !SVGCoreGraphics.floatFinite([g.cx, g.cy, g.r, g.fx, g.fy, g.fr])
        }
        if degenerate, let last = stops.last {
            context.setFillColor(cgColor(last.color, opacity: opacity))
            context.fill(context.boundingBoxOfClipPath)
            return
        }
        let expanded = premultipliedStops(stops)
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let gradient = CGGradient(
                  colorsSpace: space, colors: expanded.map { cgColor($0.color, opacity: 1) } as CFArray,
                  locations: expanded.map { CGFloat($0.offset) }
              ) else { return }
        context.setAlpha(CGFloat(min(max(opacity, 0), 1)))
        context.concatenate(transform.cgAffineTransform)
        let options: CGGradientDrawingOptions = [.drawsBeforeStartLocation, .drawsAfterEndLocation]
        switch paint {
        case .solid: break
        case let .linearGradient(g):
            context.drawLinearGradient(gradient, start: CGPoint(x: g.x1, y: g.y1), end: CGPoint(x: g.x2, y: g.y2), options: options)
        case let .radialGradient(g):
            context.drawRadialGradient(
                gradient, startCenter: CGPoint(x: g.fx, y: g.fy), startRadius: CGFloat(g.fr),
                endCenter: CGPoint(x: g.cx, y: g.cy), endRadius: CGFloat(g.r), options: options
            )
        }
    }
}
#endif

import Foundation

/// SVG の画像を、描く命令の木に読んだもの。
///
/// `parse` が XML を読み、スタイルの継承・`use`・グラデーションの参照・基本図形をすべて解いて、パス（`PathSegment`）と
/// 塗り（`Paint`）だけの木にする。描き手（iOS の CoreGraphics・Android の Canvas）はこの木をなぞるだけでよい。
/// Kotlin の `SvgDocument` と同じ形で、同じ入力から同じ木を返す（`svg/tables` の表で比べる）。
///
/// 座標は SVG の利用者空間（y が下向き）。`viewportTransform(width:height:)` で描く先の大きさに合わせる。
public struct SVGDocument: Sendable, Equatable {
    /// 画像のもとの幅（CSS の px）。`width`・`height`・`viewBox` から決める。
    public let width: Double
    /// 画像のもとの高さ（CSS の px）。
    public let height: Double
    /// `viewBox`。無ければ `nil`。
    public let viewBox: Rect?
    /// `preserveAspectRatio`。
    public let preserveAspectRatio: AspectRatio
    /// 描くもの。前から順に描く。
    public let children: [Node]

    /// 利用者空間を、幅 `width`・高さ `height` の描く先へ写す行列。
    ///
    /// `viewBox` があれば `preserveAspectRatio` に従って合わせ、無ければもとの大きさから縦横それぞれに伸ばす（画像として
    /// 倍率を上げて描くため）。大きさが 0 以下・数でなければ単位行列。
    public func viewportTransform(width: Double, height: Double) -> Matrix {
        let box = viewBox ?? Rect(x: 0, y: 0, width: self.width, height: self.height)
        let align: Align = viewBox == nil ? .none : preserveAspectRatio.align
        return SVGValues.fit(box, AspectRatio(align: align, slice: preserveAspectRatio.slice), width, height)
    }

    /// 四角。
    public struct Rect: Sendable, Equatable {
        public let x: Double
        public let y: Double
        public let width: Double
        public let height: Double
    }

    /// `preserveAspectRatio` の値。
    public struct AspectRatio: Sendable, Equatable {
        /// 寄せ方。
        public let align: Align
        /// `slice`（はみ出してでも埋める）なら `true`、`meet`（収める）なら `false`。
        public let slice: Bool
    }

    /// `preserveAspectRatio` の寄せ方。
    public enum Align: String, Sendable, CaseIterable {
        case none
        case xMinYMin, xMidYMin, xMaxYMin
        case xMinYMid, xMidYMid, xMaxYMid
        case xMinYMax, xMidYMax, xMaxYMax

        /// 余りのうち前に置く割合（横）。
        var fx: Double {
            switch self {
            case .none, .xMinYMin, .xMinYMid, .xMinYMax: return 0
            case .xMidYMin, .xMidYMid, .xMidYMax: return 0.5
            case .xMaxYMin, .xMaxYMid, .xMaxYMax: return 1
            }
        }

        /// 余りのうち前に置く割合（縦）。
        var fy: Double {
            switch self {
            case .none, .xMinYMin, .xMidYMin, .xMaxYMin: return 0
            case .xMinYMid, .xMidYMid, .xMaxYMid: return 0.5
            case .xMinYMax, .xMidYMax, .xMaxYMax: return 1
            }
        }
    }

    /// 2 次元のアフィン変換。点 (x, y) を (a·x + c·y + e, b·x + d·y + f) へ写す（SVG の `matrix(a b c d e f)` と同じ並び）。
    public struct Matrix: Sendable, Equatable {
        public let a: Double
        public let b: Double
        public let c: Double
        public let d: Double
        public let e: Double
        public let f: Double

        public init(a: Double, b: Double, c: Double, d: Double, e: Double, f: Double) {
            self.a = a
            self.b = b
            self.c = c
            self.d = d
            self.e = e
            self.f = f
        }

        /// 単位行列。
        public static let identity = Matrix(a: 1, b: 0, c: 0, d: 1, e: 0, f: 0)

        /// 単位行列か。
        public var isIdentity: Bool { self == .identity }

        /// `rhs` を先に当て、そのあと `lhs` を当てる行列。
        public static func * (lhs: Matrix, rhs: Matrix) -> Matrix {
            Matrix(
                a: lhs.a * rhs.a + lhs.c * rhs.b,
                b: lhs.b * rhs.a + lhs.d * rhs.b,
                c: lhs.a * rhs.c + lhs.c * rhs.d,
                d: lhs.b * rhs.c + lhs.d * rhs.d,
                e: lhs.a * rhs.e + lhs.c * rhs.f + lhs.e,
                f: lhs.b * rhs.e + lhs.d * rhs.f + lhs.f
            )
        }
    }

    /// パスの 1 区切り。読み手は相対の命令・H/V・2 次曲線・円弧をすべて絶対座標の直線と 3 次曲線に直す。
    public enum PathSegment: Sendable, Equatable {
        /// 新しい小道を始める。
        case move(x: Double, y: Double)
        /// 直線。
        case line(x: Double, y: Double)
        /// 3 次ベジェ曲線。
        case cubic(x1: Double, y1: Double, x2: Double, y2: Double, x: Double, y: Double)
        /// 小道を閉じる。
        case close
    }

    /// 描くもの。
    public enum Node: Sendable, Equatable {
        case group(Group)
        case shape(Shape)
    }

    /// まとめて描くもの（`g`・`use`・入れ子の `svg`）。変換・不透明度・切り抜きのどれかがあるときだけ作る。
    public struct Group: Sendable, Equatable {
        /// 親の座標から見た変換。
        public let transform: Matrix
        /// まとめて描いてから掛ける不透明度（0〜1）。
        public let opacity: Double
        /// 切り抜き。座標は `transform` を当てたあとのもの。
        public let clip: Clip?
        /// 中身。
        public let children: [Node]
    }

    /// 1 つの図形。
    public struct Shape: Sendable, Equatable {
        /// 形。
        public let path: [PathSegment]
        /// 親の座標から見た変換。
        public let transform: Matrix
        /// 塗り。無ければ塗らない。
        public let fill: Fill?
        /// 線。無ければ引かない。
        public let stroke: Stroke?
        /// 塗りと線を描いてから掛ける不透明度（0〜1）。
        public let opacity: Double
        /// 切り抜き。座標は `transform` を当てたあとのもの。
        public let clip: Clip?
    }

    /// 塗りの規則。
    public enum FillRule: String, Sendable, CaseIterable {
        case nonZero = "nonzero"
        case evenOdd = "evenodd"
    }

    /// 線の端。
    public enum LineCap: String, Sendable, CaseIterable {
        case butt, round, square
    }

    /// 線の角。
    public enum LineJoin: String, Sendable, CaseIterable {
        case miter, round, bevel
    }

    /// 塗り。
    public struct Fill: Sendable, Equatable {
        public let paint: Paint
        /// 0〜1。0 のときは読み手が塗りを作らない。
        public let opacity: Double
        public let rule: FillRule
    }

    /// 線。
    public struct Stroke: Sendable, Equatable {
        public let paint: Paint
        /// 0〜1。0 のときは読み手が線を作らない。
        public let opacity: Double
        /// 太さ（0 より大きい）。
        public let width: Double
        public let cap: LineCap
        public let join: LineJoin
        public let miterLimit: Double
        /// 点線の長さの並び（偶数個、どれも 0 以上で合計が 0 より大きい）。空なら実線。
        public let dashes: [Double]
        public let dashOffset: Double
    }

    /// 色。各 0〜255（sRGB）。
    public struct Color: Sendable, Equatable, CustomStringConvertible {
        public let red: Int
        public let green: Int
        public let blue: Int
        public let alpha: Int

        public init(red: Int, green: Int, blue: Int, alpha: Int = 255) {
            self.red = min(max(red, 0), 255)
            self.green = min(max(green, 0), 255)
            self.blue = min(max(blue, 0), 255)
            self.alpha = min(max(alpha, 0), 255)
        }

        /// `#RRGGBBAA`（大文字）。表はこの形で比べる。
        public var description: String {
            let digits = Array("0123456789ABCDEF")
            return "#" + [red, green, blue, alpha].map { String(digits[$0 >> 4]) + String(digits[$0 & 0xF]) }.joined()
        }
    }

    /// 塗りに使うもの。
    public enum Paint: Sendable, Equatable {
        /// 1 色。
        case solid(Color)
        /// 線形のグラデーション。
        case linearGradient(LinearGradient)
        /// 放射状のグラデーション。
        case radialGradient(RadialGradient)
    }

    /// 線形のグラデーション。(x1, y1) から (x2, y2) へ色を変える。座標はグラデーションの空間のもので、図形の座標へは
    /// `transform` で写す（`objectBoundingBox` の枠と `gradientTransform` を読み手が畳んだもの）。
    public struct LinearGradient: Sendable, Equatable {
        public let x1: Double
        public let y1: Double
        public let x2: Double
        public let y2: Double
        /// 2 つ以上、位置の小さい順。
        public let stops: [GradientStop]
        public let spread: Spread
        public let transform: Matrix
    }

    /// 放射状のグラデーション。焦点 (fx, fy)・半径 fr の円から、中心 (cx, cy)・半径 r の円へ色を変える。
    public struct RadialGradient: Sendable, Equatable {
        public let cx: Double
        public let cy: Double
        public let r: Double
        public let fx: Double
        public let fy: Double
        public let fr: Double
        public let stops: [GradientStop]
        public let spread: Spread
        public let transform: Matrix
    }

    /// グラデーションの色と位置（0〜1）。
    public struct GradientStop: Sendable, Equatable {
        public let offset: Double
        public let color: Color
    }

    /// グラデーションの外側の塗り方。
    public enum Spread: String, Sendable, CaseIterable {
        case pad, reflect, `repeat`
    }

    /// 切り抜き。`paths` を合わせた形の内側だけを描く。
    public struct Clip: Sendable, Equatable {
        /// 1 つ以上。
        public let paths: [ClipPath]
    }

    /// 切り抜きの 1 つの形。
    public struct ClipPath: Sendable, Equatable {
        public let path: [PathSegment]
        /// 切り抜く要素の座標から見た変換。
        public let transform: Matrix
        public let rule: FillRule
    }

    /// 読めなかった・描かないものの報告。描ける所は描く。
    public struct Issue: Sendable, Equatable {
        public let code: Code
        /// 要素の場所（`svg/g[1]/path[0]`。数は親の中の要素の番号）。
        public let location: String
        /// 何が。要素の名前・属性の名前など。
        public let detail: String

        /// 報告の種類。
        public enum Code: String, Sendable {
            /// XML として読めない。文書は `nil`。
            case invalidXml
            /// 一番外の要素が `svg` でない。文書は `nil`。
            case notSvg
            /// 大きすぎる（バイト数・要素の数・入れ子・描くものの数・パスの区切りの数）。読めた所までで止める。
            case tooLarge
            /// 値が読めない。その値は無いものとして扱う。
            case invalidValue
            /// 描かない要素・指定（文字・画像・マスク・フィルタなど）。
            case unsupported
            /// `url(#…)`・`href` の行き先が無い、または使えない。
            case brokenReference
        }
    }

    /// `parse` の結果。
    public struct ParseResult: Sendable {
        /// 読めた文書。読めなければ `nil`。
        public let document: SVGDocument?
        /// 報告（同じ種類・同じ `Issue.detail` は最初の 1 つだけ）。
        public let issues: [Issue]
    }

    /// 読むバイト数の上限。
    public static let maxBytes = 4 * 1024 * 1024
    /// 要素の数の上限。
    public static let maxElements = 10_000
    /// 要素の入れ子の深さの上限。
    public static let maxDepth = 64
    /// 作る `Node` の数の上限（`use` で増えるものを含む）。
    public static let maxNodes = 20_000
    /// パスの区切りの数の上限（文書全体）。
    public static let maxSegments = 500_000

    /// SVG のバイト列を読みます。UTF-8（BOM があれば UTF-16 も）。外部の entity・DTD は読みません。
    ///
    /// - Parameter currentColor: `currentColor` の色（`color` の指定が無いとき）。既定は黒。
    public static func parse(_ data: Data, currentColor: Color = Color(red: 0, green: 0, blue: 0)) -> ParseResult {
        SVGBuilder.parse(data, currentColor: currentColor)
    }
}

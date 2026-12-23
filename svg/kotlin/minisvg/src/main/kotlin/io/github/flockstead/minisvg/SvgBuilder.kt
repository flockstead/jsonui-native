package io.github.flockstead.minisvg

import io.github.flockstead.minisvg.SvgDocument.Clip
import io.github.flockstead.minisvg.SvgDocument.ClipPath
import io.github.flockstead.minisvg.SvgDocument.Color
import io.github.flockstead.minisvg.SvgDocument.Fill
import io.github.flockstead.minisvg.SvgDocument.FillRule
import io.github.flockstead.minisvg.SvgDocument.GradientStop
import io.github.flockstead.minisvg.SvgDocument.Group
import io.github.flockstead.minisvg.SvgDocument.Issue
import io.github.flockstead.minisvg.SvgDocument.LineCap
import io.github.flockstead.minisvg.SvgDocument.LineJoin
import io.github.flockstead.minisvg.SvgDocument.Matrix
import io.github.flockstead.minisvg.SvgDocument.Node
import io.github.flockstead.minisvg.SvgDocument.Paint
import io.github.flockstead.minisvg.SvgDocument.PathSegment
import io.github.flockstead.minisvg.SvgDocument.Rect
import io.github.flockstead.minisvg.SvgDocument.Shape
import io.github.flockstead.minisvg.SvgDocument.Spread
import io.github.flockstead.minisvg.SvgDocument.Stroke

/**
 * XML の木から [SvgDocument] を組み立てる。スタイルの継承（表示の属性 < `style` 要素 < `style` 属性）・`use`・
 * グラデーションと切り抜きの参照・基本図形をここで解く。Swift の `SVGBuilder` と同じ規則。
 */
internal class SvgBuilder private constructor(
    private val root: SvgXmlElement,
    private val currentColor: Color,
) {
    private val issues = ArrayList<Issue>()
    private val reported = HashSet<String>()
    private val ids = HashMap<String, SvgXmlElement>()
    private val rules = ArrayList<SvgCss.Rule>()
    private var vpW = 0.0
    private var vpH = 0.0
    private var nodeCount = 0
    private var segmentCount = 0
    private var stopped = false
    private val useStack = ArrayList<SvgXmlElement>()
    private var work = 0
    private var depth = 0
    private val declarationCache = java.util.IdentityHashMap<SvgXmlElement, Map<String, String>>()

    /** 継承するスタイル。 */
    private data class Style(
        val fill: PaintValue,
        val fillOpacity: Double,
        val fillRule: FillRule,
        val stroke: PaintValue,
        val strokeWidth: Double,
        val strokeOpacity: Double,
        val cap: LineCap,
        val join: LineJoin,
        val miterLimit: Double,
        val dashes: List<Double>,
        val dashOffset: Double,
        val color: Color,
        val visible: Boolean,
        val clipRule: FillRule,
    )

    /** 塗りの指定（まだ解いていないもの）。 */
    private sealed class PaintValue {
        data object None : PaintValue()

        data object Current : PaintValue()

        data class Solid(
            val color: Color,
        ) : PaintValue()

        data class Url(
            val id: String,
            val fallback: PaintValue?,
        ) : PaintValue()
    }

    private fun report(
        code: Issue.Code,
        location: SvgLocation,
        detail: String,
    ) {
        if (issues.size >= MAX_ISSUES) return
        if (reported.add(code.rawValue + "|" + detail)) issues.add(Issue(code, location.toString(), detail))
    }

    /**
     * 要素を 1 つ見るたびに数える。`use` の扇形（同じものを何度も参照する入れ子）で見る回数が膨らむので、
     * [MAX_WORK] を超えたら、描くものの数（[SvgDocument.MAX_NODES]）に届いていなくても止める。
     */
    private fun visit(e: SvgXmlElement): Boolean {
        if (stopped) return false
        work++
        if (work > MAX_WORK) {
            report(Issue.Code.TOO_LARGE, e.location, "work")
            stopped = true
            return false
        }
        return true
    }

    private fun build(): SvgDocument.ParseResult {
        walk(root) { e ->
            e.attributes["id"]?.let { if (it !in ids) ids[it] = e }
            if (e.name == "style" && (e.attributes["type"] ?: "text/css") == "text/css") {
                val unsupported = ArrayList<String>()
                val sheet = SvgCss.parse(e.text, rules.size, SvgCss.MAX_RULES - rules.size, unsupported)
                rules.addAll(sheet.rules)
                if (sheet.overflow) report(Issue.Code.TOO_LARGE, e.location, "rules")
                for (selector in unsupported) report(Issue.Code.UNSUPPORTED, e.location, "selector $selector")
            }
        }
        rules.sortWith(compareBy({ it.selector.specificity }, { it.order }))

        val viewBox = viewBox(root)
        // 幅か高さが 0 の viewBox は、描かない（SVG の決まり）。
        if (viewBox != null && (viewBox.width == 0.0 || viewBox.height == 0.0)) return SvgDocument.ParseResult(null, issues)
        val w = dimension("width")
        val h = dimension("height")
        if (w == DISABLED || h == DISABLED) return SvgDocument.ParseResult(null, issues)
        val (width, height) = when {
            w != null && h != null -> w to h
            viewBox != null && w != null -> w to w * viewBox.height / viewBox.width
            viewBox != null && h != null -> h * viewBox.width / viewBox.height to h
            viewBox != null -> viewBox.width to viewBox.height
            else -> (w ?: 300.0) to (h ?: 150.0)
        }
        val ratio = root.attributes["preserveAspectRatio"]?.let { text ->
            SvgValues.aspectRatio(text) ?: run {
                report(Issue.Code.INVALID_VALUE, root.location, "preserveAspectRatio")
                null
            }
        } ?: SvgDocument.AspectRatio(SvgDocument.Align.X_MID_Y_MID, false)
        vpW = viewBox?.width ?: width
        vpH = viewBox?.height ?: height

        val decls = declarations(root)
        val children = if (decls["display"]?.svgTrim() == "none") {
            emptyList()
        } else {
            val style = compute(defaultStyle(), decls, root)
            reportEffects(decls, root)
            wrap(Matrix.IDENTITY, opacity(decls, root), decls, root, children(root, style))
        }
        return SvgDocument.ParseResult(SvgDocument(width, height, viewBox, ratio, children), issues)
    }

    /** 一番外の `width`・`height`。無い・`auto`・`%` は `null`、0 以下は [DISABLED]（描かない）。 */
    private fun dimension(name: String): Double? {
        val text = root.attributes[name]?.svgTrim() ?: return null
        if (text == "auto" || text.endsWith("%")) return null
        val value = SvgValues.length(text, 0.0)
        if (value == null) {
            report(Issue.Code.INVALID_VALUE, root.location, name)
            return null
        }
        if (value <= 0) {
            report(Issue.Code.INVALID_VALUE, root.location, name)
            return DISABLED
        }
        return value
    }

    /** `viewBox`。無い・読めない・幅か高さが負のときは `null`（後の 2 つは報告）。幅か高さが 0 なら、そのまま返す（呼び出し側が描かない）。 */
    private fun viewBox(e: SvgXmlElement): Rect? {
        val text = e.attributes["viewBox"] ?: return null
        val box = SvgValues.viewBox(text)
        if (box == null || box.width < 0 || box.height < 0) {
            report(Issue.Code.INVALID_VALUE, e.location, "viewBox")
            return null
        }
        if (box.width == 0.0 || box.height == 0.0) report(Issue.Code.INVALID_VALUE, e.location, "viewBox")
        return box
    }

    private fun defaultStyle() = Style(
        fill = PaintValue.Solid(Color(0, 0, 0, 255)),
        fillOpacity = 1.0,
        fillRule = FillRule.NON_ZERO,
        stroke = PaintValue.None,
        strokeWidth = 1.0,
        strokeOpacity = 1.0,
        cap = LineCap.BUTT,
        join = LineJoin.MITER,
        miterLimit = 4.0,
        dashes = emptyList(),
        dashOffset = 0.0,
        color = currentColor,
        visible = true,
        clipRule = FillRule.NON_ZERO,
    )

    // ---- スタイル ----

    /** 表示の属性 < `style` 要素の規則（詳細度・書いた順）< `style` 属性。 */
    private fun declarations(e: SvgXmlElement): Map<String, String> = declarationCache.getOrPut(e) {
        val out = LinkedHashMap<String, String>()
        for ((key, value) in e.attributes) if (key in PROPERTIES) out[key] = value.svgTrim()
        if (rules.isNotEmpty()) {
            val own = SvgCss.classList(e)
            for (rule in rules) if (rule.selector.matches(e, own)) out.putAll(rule.declarations)
        }
        e.attributes["style"]?.let { out.putAll(SvgCss.declarations(it)) }
        out
    }

    private fun compute(
        parent: Style,
        decls: Map<String, String>,
        e: SvgXmlElement,
    ): Style {
        var s = parent

        fun <T> read(
            name: String,
            parse: (String) -> T?,
        ): T? {
            val value = decls[name] ?: return null
            if (value == "inherit") return null
            return parse(value) ?: run {
                report(Issue.Code.INVALID_VALUE, e.location, name)
                null
            }
        }
        read("color") { if (it.asciiLowercase() == "currentcolor") parent.color else SvgValues.color(it) }?.let { s = s.copy(color = it) }
        read("fill", ::paint)?.let { s = s.copy(fill = it) }
        read("stroke", ::paint)?.let { s = s.copy(stroke = it) }
        read("fill-opacity", ::opacityValue)?.let { s = s.copy(fillOpacity = it) }
        read("stroke-opacity", ::opacityValue)?.let { s = s.copy(strokeOpacity = it) }
        read("fill-rule", ::fillRule)?.let { s = s.copy(fillRule = it) }
        read("clip-rule", ::fillRule)?.let { s = s.copy(clipRule = it) }
        read("stroke-width") { SvgValues.length(it, diagonal())?.takeIf { w -> w >= 0 } }?.let { s = s.copy(strokeWidth = it) }
        read("stroke-linecap") { v -> LineCap.entries.firstOrNull { it.rawValue == v } }?.let { s = s.copy(cap = it) }
        read("stroke-linejoin") { v ->
            if (v == "miter-clip" || v == "arcs") LineJoin.MITER else LineJoin.entries.firstOrNull { it.rawValue == v }
        }?.let { s = s.copy(join = it) }
        read("stroke-miterlimit") { SvgScanner(it).let { sc -> sc.number()?.takeIf { n -> sc.atEnd && n >= 1 } } }?.let { s = s.copy(miterLimit = it) }
        read("stroke-dasharray", ::dashes)?.let { s = s.copy(dashes = it) }
        read("stroke-dashoffset") { SvgValues.length(it, diagonal()) }?.let { s = s.copy(dashOffset = it) }
        read("visibility") {
            when (it) {
                "visible" -> true
                "hidden", "collapse" -> false
                else -> null
            }
        }?.let { s = s.copy(visible = it) }
        return s
    }

    private fun opacityValue(text: String): Double? = SvgValues.numberOrPercent(text)?.coerceIn(0.0, 1.0)

    private fun fillRule(text: String): FillRule? = FillRule.entries.firstOrNull { it.rawValue == text }

    private fun dashes(text: String): List<Double>? {
        if (text == "none") return emptyList()
        val parts = text.replace(',', ' ').svgWords()
        if (parts.isEmpty()) return null
        val values = parts.map { SvgValues.length(it, diagonal())?.takeIf { v -> v >= 0 } ?: return null }
        if (values.all { it == 0.0 }) return emptyList()
        return if (values.size % 2 == 1) values + values else values
    }

    private fun paint(text: String): PaintValue? {
        val t = text.svgTrim()
        if (t == "none") return PaintValue.None
        if (t.asciiLowercase() == "currentcolor") return PaintValue.Current
        if (t.startsWith("url(")) {
            val close = t.indexOf(')')
            if (close < 0) return null
            val inner = t.substring(4, close).svgTrim().trim('"', '\'')
            val rest = t.substring(close + 1).svgTrim()
            val fallback = if (rest.isEmpty()) null else paint(rest)?.takeIf { it !is PaintValue.Url } ?: return null
            return PaintValue.Url(inner.removePrefix("#").takeIf { inner.startsWith("#") } ?: inner, fallback)
        }
        return SvgValues.color(t)?.let { PaintValue.Solid(it) }
    }

    /** 継承しない `opacity`。 */
    private fun opacity(
        decls: Map<String, String>,
        e: SvgXmlElement,
    ): Double {
        val text = decls["opacity"] ?: return 1.0
        return opacityValue(text) ?: run {
            report(Issue.Code.INVALID_VALUE, e.location, "opacity")
            1.0
        }
    }

    /** 描かない効果（マスク・フィルタ・マーカー）を報告する。中身はそのまま描く。 */
    private fun reportEffects(
        decls: Map<String, String>,
        e: SvgXmlElement,
    ) {
        for (name in listOf("mask", "filter", "marker", "marker-start", "marker-mid", "marker-end")) {
            val value = decls[name] ?: continue
            if (value != "none") report(Issue.Code.UNSUPPORTED, e.location, name.substringBefore('-'))
        }
    }

    private fun diagonal() = SvgValues.diagonal(vpW, vpH)

    private fun length(
        e: SvgXmlElement,
        name: String,
        base: Double,
        default: Double = 0.0,
    ): Double {
        val text = e.attributes[name] ?: return default
        return SvgValues.length(text, base) ?: run {
            report(Issue.Code.INVALID_VALUE, e.location, name)
            default
        }
    }

    // ---- 要素 ----

    private fun children(
        e: SvgXmlElement,
        style: Style,
    ): List<Node> = e.children.flatMap { element(it, style) }

    private fun element(
        e: SvgXmlElement,
        parent: Style,
    ): List<Node> {
        if (stopped) return emptyList()
        val name = e.name
        if (name.contains(':') || name in SILENT) return emptyList()
        if (name !in RENDERED) {
            report(Issue.Code.UNSUPPORTED, e.location, name)
            return emptyList()
        }
        if (!visit(e)) return emptyList()
        if (depth >= MAX_RENDER_DEPTH) {
            // 入れ子の深さ（64）と use の深さ（16）を合わせると深くなりうるので、合わせた深さにも上限を置く。
            report(Issue.Code.TOO_LARGE, e.location, "depth")
            stopped = true
            return emptyList()
        }
        depth++
        try {
            return render(e, parent)
        } finally {
            depth--
        }
    }

    private fun render(
        e: SvgXmlElement,
        parent: Style,
    ): List<Node> {
        val name = e.name
        val decls = declarations(e)
        if (decls["display"]?.svgTrim() == "none") return emptyList()
        val style = compute(parent, decls, e)
        reportEffects(decls, e)
        val transform = transform(e)
        val opacity = opacity(decls, e)
        if (opacity <= 0) return emptyList()
        return when (name) {
            "g", "a" -> wrap(transform, opacity, decls, e, children(e, style))
            "switch" -> {
                // 描く対象になりうる最初の子（title・desc などの説明、名前空間付き、foreignObject、requiredExtensions 付きは選ばない）。
                val chosen = e.children.firstOrNull { c ->
                    !c.name.contains(':') && c.name !in SILENT && c.name != "foreignObject" && "requiredExtensions" !in c.attributes
                }
                wrap(transform, opacity, decls, e, chosen?.let { element(it, style) }.orEmpty())
            }
            "svg" -> nested(e, style, transform, opacity, decls)
            "use" -> use(e, style, transform, opacity, decls)
            else -> shape(e, style, transform, opacity, decls)
        }
    }

    private fun transform(e: SvgXmlElement): Matrix {
        val text = e.attributes["transform"] ?: return Matrix.IDENTITY
        return SvgValues.transform(text) ?: run {
            report(Issue.Code.INVALID_VALUE, e.location, "transform")
            Matrix.IDENTITY
        }
    }

    /** 中身を、変換・不透明度・切り抜きがあるときだけ [Group] に包む。 */
    private fun wrap(
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
        e: SvgXmlElement,
        children: List<Node>,
    ): List<Node> {
        if (children.isEmpty()) return emptyList()
        val clip = clip(decls, e) { bounds(children) }
        if (clip != null && clip.paths.isEmpty()) return emptyList()
        if (transform.isIdentity && opacity >= 1 && clip == null) return children
        if (!count(e)) return emptyList()
        return listOf(Group(transform, opacity, clip, children))
    }

    private fun count(e: SvgXmlElement): Boolean {
        nodeCount++
        if (nodeCount > SvgDocument.MAX_NODES) {
            report(Issue.Code.TOO_LARGE, e.location, "nodes")
            stopped = true
            return false
        }
        return true
    }

    private fun nested(
        e: SvgXmlElement,
        style: Style,
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
    ): List<Node> {
        val x = length(e, "x", vpW)
        val y = length(e, "y", vpH)
        val w = length(e, "width", vpW, vpW)
        val h = length(e, "height", vpH, vpH)
        if (w <= 0 || h <= 0) return emptyList()
        var m = transform * SvgValues.translate(x, y)
        val box = viewBox(e)
        if (box != null && (box.width == 0.0 || box.height == 0.0)) return emptyList()
        if (box != null) m *= SvgValues.fit(box, aspectRatio(e), w, h)
        return wrap(m, opacity, decls, e, children(e, style))
    }

    private fun aspectRatio(e: SvgXmlElement): SvgDocument.AspectRatio =
        e.attributes["preserveAspectRatio"]?.let { SvgValues.aspectRatio(it) } ?: SvgDocument.AspectRatio(SvgDocument.Align.X_MID_Y_MID, false)

    private fun reference(e: SvgXmlElement): SvgXmlElement? {
        val href = e.attributes["href"] ?: e.attributes["xlink:href"] ?: return null
        val target = if (href.startsWith("#")) ids[href.substring(1)] else null
        if (target == null) report(Issue.Code.BROKEN_REFERENCE, e.location, href)
        return target
    }

    private fun use(
        e: SvgXmlElement,
        style: Style,
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
    ): List<Node> {
        val target = reference(e) ?: return emptyList()
        if (useStack.any { it === target } || useStack.size >= MAX_USE_DEPTH || isAncestor(target, e)) {
            report(Issue.Code.INVALID_VALUE, e.location, "use")
            return emptyList()
        }
        val x = length(e, "x", vpW)
        val y = length(e, "y", vpH)
        useStack.add(target)
        val inner = if (target.name == "symbol") symbol(target, e, style) else element(target, style)
        useStack.removeAt(useStack.size - 1)
        return wrap(transform * SvgValues.translate(x, y), opacity, decls, e, inner)
    }

    /** [target] が [e] 自身か、その祖先（自分を含むものを `use` すると無限に続く）。 */
    private fun isAncestor(
        target: SvgXmlElement,
        e: SvgXmlElement,
    ): Boolean = e.location.isWithin(target.location)

    private fun symbol(
        target: SvgXmlElement,
        use: SvgXmlElement,
        style: Style,
    ): List<Node> {
        val decls = declarations(target)
        if (decls["display"]?.svgTrim() == "none") return emptyList()
        val own = compute(style, decls, target)
        val kids = children(target, own)
        val box = viewBox(target) ?: return wrap(Matrix.IDENTITY, opacity(decls, target), decls, target, kids)
        if (box.width == 0.0 || box.height == 0.0) return emptyList()
        val w = length(use, "width", vpW, vpW)
        val h = length(use, "height", vpH, vpH)
        if (w <= 0 || h <= 0) return emptyList()
        return wrap(SvgValues.fit(box, aspectRatio(target), w, h), opacity(decls, target), decls, target, kids)
    }

    /** 基本図形とパスの形。描かない大きさなら `null`。 */
    private fun geometry(e: SvgXmlElement): List<PathSegment>? {
        val path = when (e.name) {
            "path" -> {
                val d = e.attributes["d"] ?: return null
                val result = SvgPathData.parse(d)
                if (!result.ok) report(Issue.Code.INVALID_VALUE, e.location, "d")
                result.segments
            }
            "rect" -> {
                val x = length(e, "x", vpW)
                val y = length(e, "y", vpH)
                val w = length(e, "width", vpW)
                val h = length(e, "height", vpH)
                if (w < 0) report(Issue.Code.INVALID_VALUE, e.location, "width")
                if (h < 0) report(Issue.Code.INVALID_VALUE, e.location, "height")
                if (w <= 0 || h <= 0) return null
                var rx = radius(e, "rx", vpW)
                var ry = radius(e, "ry", vpH)
                if (rx == null) rx = ry ?: 0.0
                if (ry == null) ry = rx
                SvgPathData.rect(x, y, w, h, rx, ry)
            }
            "circle" -> {
                val r = length(e, "r", diagonal())
                if (r < 0) report(Issue.Code.INVALID_VALUE, e.location, "r")
                if (r <= 0) return null
                SvgPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), r, r)
            }
            "ellipse" -> {
                var rx = radius(e, "rx", vpW)
                var ry = radius(e, "ry", vpH)
                if (rx == null) rx = ry
                if (ry == null) ry = rx
                if (rx == null || ry == null || rx <= 0 || ry <= 0) return null
                SvgPathData.ellipse(length(e, "cx", vpW), length(e, "cy", vpH), rx, ry)
            }
            "line" -> listOf(
                PathSegment.MoveTo(length(e, "x1", vpW), length(e, "y1", vpH)),
                PathSegment.LineTo(length(e, "x2", vpW), length(e, "y2", vpH)),
            )
            "polyline", "polygon" -> {
                val (numbers, ok) = SvgValues.numbers(e.attributes["points"] ?: "")
                if (!ok || numbers.size % 2 == 1) report(Issue.Code.INVALID_VALUE, e.location, "points")
                SvgPathData.poly(numbers, e.name == "polygon")
            }
            else -> return null
        }
        if (path.isEmpty()) return null
        segmentCount += path.size
        if (segmentCount > SvgDocument.MAX_SEGMENTS) {
            report(Issue.Code.TOO_LARGE, e.location, "segments")
            stopped = true
            return null
        }
        return path
    }

    /** `rx`・`ry`。無い・`auto`・負の値は `null`（もう片方に合わせる）。 */
    private fun radius(
        e: SvgXmlElement,
        name: String,
        base: Double,
    ): Double? {
        val text = e.attributes[name] ?: return null
        if (text.svgTrim() == "auto") return null
        val value = SvgValues.length(text, base)
        if (value == null || value < 0) {
            report(Issue.Code.INVALID_VALUE, e.location, name)
            return null
        }
        return value
    }

    private fun shape(
        e: SvgXmlElement,
        style: Style,
        transform: Matrix,
        opacity: Double,
        decls: Map<String, String>,
    ): List<Node> {
        val path = geometry(e) ?: return emptyList()
        if (!style.visible) return emptyList()
        val box by lazy { SvgPathData.bounds(path) }
        val fill = if (e.name == "line" || style.fillOpacity <= 0) {
            null
        } else {
            resolve(style.fill, style, e) { box }?.let { Fill(it, style.fillOpacity, style.fillRule) }
        }
        val stroke = if (style.strokeWidth <= 0 || style.strokeOpacity <= 0) {
            null
        } else {
            resolve(style.stroke, style, e) { box }?.let {
                Stroke(it, style.strokeOpacity, style.strokeWidth, style.cap, style.join, style.miterLimit, style.dashes, style.dashOffset)
            }
        }
        if (fill == null && stroke == null) return emptyList()
        val clip = clip(decls, e) { box }
        if (clip != null && clip.paths.isEmpty()) return emptyList()
        if (!count(e)) return emptyList()
        return listOf(Shape(path, transform, fill, stroke, opacity, clip))
    }

    // ---- 塗り ----

    private fun resolve(
        value: PaintValue,
        style: Style,
        e: SvgXmlElement,
        bounds: () -> Rect?,
    ): Paint? = when (value) {
        PaintValue.None -> null
        PaintValue.Current -> Paint.Solid(style.color)
        is PaintValue.Solid -> Paint.Solid(value.color)
        is PaintValue.Url -> {
            val target = ids[value.id]
            if (target != null && (target.name == "linearGradient" || target.name == "radialGradient")) {
                gradient(target, bounds)
            } else {
                if (target?.name == "pattern") {
                    report(Issue.Code.UNSUPPORTED, e.location, "pattern")
                } else {
                    report(Issue.Code.BROKEN_REFERENCE, e.location, "url(#${value.id})")
                }
                value.fallback?.let { resolve(it, style, e, bounds) }
            }
        }
    }

    private fun gradient(
        target: SvgXmlElement,
        bounds: () -> Rect?,
    ): Paint? {
        val chain = arrayListOf(target)
        var current = target
        while (chain.size < MAX_USE_DEPTH) {
            val href = current.attributes["href"] ?: current.attributes["xlink:href"] ?: break
            val next = (if (href.startsWith("#")) ids[href.substring(1)] else null) ?: break
            if (chain.any { it === next } || (next.name != "linearGradient" && next.name != "radialGradient")) break
            chain.add(next)
            current = next
        }
        fun attr(name: String): String? = chain.firstNotNullOfOrNull { it.attributes[name] }

        val stopOwner = chain.firstOrNull { g -> g.children.any { it.name == "stop" } }
        val stops = ArrayList<GradientStop>()
        for (stop in stopOwner?.children.orEmpty()) {
            if (stop.name != "stop") continue
            val decls = declarations(stop)
            var offset = stop.attributes["offset"]?.let { text ->
                SvgValues.numberOrPercent(text) ?: run {
                    report(Issue.Code.INVALID_VALUE, stop.location, "offset")
                    0.0
                }
            } ?: 0.0
            offset = offset.coerceIn(0.0, 1.0)
            stops.lastOrNull()?.let { if (offset < it.offset) offset = it.offset }
            val colorText = decls["stop-color"]
            val color = when {
                colorText == null -> Color(0, 0, 0, 255)
                colorText.asciiLowercase() == "currentcolor" -> currentColor
                else -> SvgValues.color(colorText) ?: run {
                    report(Issue.Code.INVALID_VALUE, stop.location, "stop-color")
                    Color(0, 0, 0, 255)
                }
            }
            val stopOpacity = decls["stop-opacity"]?.let { opacityValue(it) } ?: 1.0
            stops.add(GradientStop(offset, Color(color.red, color.green, color.blue, SvgValues.channel(color.alpha * stopOpacity))))
        }
        if (stops.isEmpty()) return null
        if (stops.size == 1) return Paint.Solid(stops[0].color)

        val userSpace = attr("gradientUnits") == "userSpaceOnUse"
        val gradientTransform = attr("gradientTransform")?.let { text ->
            SvgValues.transform(text) ?: run {
                report(Issue.Code.INVALID_VALUE, target.location, "gradientTransform")
                Matrix.IDENTITY
            }
        } ?: Matrix.IDENTITY
        val spread = Spread.entries.firstOrNull { it.rawValue == attr("spreadMethod") } ?: Spread.PAD

        fun coord(
            name: String,
            default: String,
            base: Double,
        ): Double {
            fun read(text: String) = if (userSpace) SvgValues.length(text, base) else SvgValues.numberOrPercent(text)
            val text = attr(name) ?: return read(default) ?: 0.0
            return read(text) ?: run {
                report(Issue.Code.INVALID_VALUE, target.location, name)
                read(default) ?: 0.0
            }
        }

        val matrix = if (userSpace) {
            gradientTransform
        } else {
            val box = bounds()
            if (box == null || box.width <= 0 || box.height <= 0) return null
            Matrix(box.width, 0.0, 0.0, box.height, box.x, box.y) * gradientTransform
        }
        return if (target.name == "linearGradient") {
            Paint.LinearGradient(
                coord("x1", "0%", vpW),
                coord("y1", "0%", vpH),
                coord("x2", "100%", vpW),
                coord("y2", "0%", vpH),
                stops,
                spread,
                matrix,
            )
        } else {
            val cx = coord("cx", "50%", vpW)
            val cy = coord("cy", "50%", vpH)
            val r = coord("r", "50%", diagonal())
            if (r < 0) {
                report(Issue.Code.INVALID_VALUE, target.location, "r")
                return null
            }
            if (r == 0.0) return Paint.Solid(stops.last().color)
            val fx = if (attr("fx") != null) coord("fx", "50%", vpW) else cx
            val fy = if (attr("fy") != null) coord("fy", "50%", vpH) else cy
            Paint.RadialGradient(cx, cy, r, fx, fy, maxOf(0.0, coord("fr", "0%", diagonal())), stops, spread, matrix)
        }
    }

    // ---- 切り抜き ----

    /** `clip-path`。指定が無い・読めない・行き先が無いときは `null`（切り抜かない）。中身が空の [Clip] は何も描かない。 */
    private fun clip(
        decls: Map<String, String>,
        e: SvgXmlElement,
        bounds: () -> Rect?,
    ): Clip? {
        val text = decls["clip-path"]?.svgTrim() ?: return null
        if (text == "none") return null
        if (!text.startsWith("url(") || !text.endsWith(")")) {
            report(Issue.Code.UNSUPPORTED, e.location, "clip-path")
            return null
        }
        val inner = text.substring(4, text.length - 1).svgTrim().trim('"', '\'')
        val target = if (inner.startsWith("#")) ids[inner.substring(1)] else null
        if (target == null || target.name != "clipPath") {
            report(Issue.Code.BROKEN_REFERENCE, e.location, "url($inner)")
            return null
        }
        if (declarations(target)["clip-path"].let { it != null && it != "none" }) {
            report(Issue.Code.UNSUPPORTED, target.location, "clip-path")
        }
        var base = transform(target)
        if (target.attributes["clipPathUnits"] == "objectBoundingBox") {
            val box = bounds() ?: return Clip(emptyList())
            base = Matrix(box.width, 0.0, 0.0, box.height, box.x, box.y) * base
        }
        val style = compute(defaultStyle(), declarations(target), target)
        return Clip(target.children.flatMap { clipChild(it, style, base) })
    }

    private fun clipChild(
        e: SvgXmlElement,
        parent: Style,
        base: Matrix,
    ): List<ClipPath> {
        if (stopped || e.name.contains(':') || e.name in SILENT) return emptyList()
        if (!visit(e)) return emptyList()
        val decls = declarations(e)
        if (decls["display"]?.svgTrim() == "none") return emptyList()
        val style = compute(parent, decls, e)
        val m = base * transform(e)
        return when (e.name) {
            "path", "rect", "circle", "ellipse", "line", "polyline", "polygon" -> {
                if (!style.visible) return emptyList()
                val path = geometry(e) ?: return emptyList()
                listOf(ClipPath(path, m, style.clipRule))
            }
            "use" -> {
                val target = reference(e) ?: return emptyList()
                if (target.name !in SHAPES) {
                    report(Issue.Code.UNSUPPORTED, e.location, "clipPath use")
                    return emptyList()
                }
                val translated = m * SvgValues.translate(length(e, "x", vpW), length(e, "y", vpH))
                clipChild(target, style, translated)
            }
            else -> {
                report(Issue.Code.UNSUPPORTED, e.location, e.name)
                emptyList()
            }
        }
    }

    // ---- 外接の四角 ----

    private fun bounds(nodes: List<Node>): Rect? {
        var out: Rect? = null
        for (node in nodes) {
            val r = when (node) {
                is Shape -> SvgPathData.bounds(node.path)?.let { transformRect(it, node.transform) }
                is Group -> bounds(node.children)?.let { transformRect(it, node.transform) }
            } ?: continue
            out = out?.let { union(it, r) } ?: r
        }
        return out
    }

    private fun transformRect(
        r: Rect,
        m: Matrix,
    ): Rect {
        val xs = DoubleArray(4)
        val ys = DoubleArray(4)
        val corners = listOf(r.x to r.y, r.x + r.width to r.y, r.x to r.y + r.height, r.x + r.width to r.y + r.height)
        for ((k, p) in corners.withIndex()) {
            xs[k] = m.a * p.first + m.c * p.second + m.e
            ys[k] = m.b * p.first + m.d * p.second + m.f
        }
        val minX = xs.min()
        val minY = ys.min()
        return Rect(minX, minY, xs.max() - minX, ys.max() - minY)
    }

    private fun union(
        a: Rect,
        b: Rect,
    ): Rect {
        val minX = minOf(a.x, b.x)
        val minY = minOf(a.y, b.y)
        return Rect(minX, minY, maxOf(a.x + a.width, b.x + b.width) - minX, maxOf(a.y + a.height, b.y + b.height) - minY)
    }

    companion object {
        private const val DISABLED = -1.0
        private const val MAX_USE_DEPTH = 16

        /** 要素を見る回数の上限（[visit]）。 */
        private const val MAX_WORK = 100_000

        /** 描くときの入れ子の深さの上限（要素の入れ子と `use` を合わせたもの）。 */
        private const val MAX_RENDER_DEPTH = 128

        /** 報告の数の上限。 */
        private const val MAX_ISSUES = 100

        /** 描く要素。 */
        private val RENDERED = setOf("g", "a", "svg", "switch", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon")
        private val SHAPES = setOf("path", "rect", "circle", "ellipse", "line", "polyline", "polygon")

        /** 黙って描かない要素（参照されて使うもの・説明）。 */
        private val SILENT = setOf(
            "defs", "title", "desc", "metadata", "style", "linearGradient", "radialGradient", "stop",
            "clipPath", "symbol", "mask", "pattern", "marker", "filter",
        )

        /** 表示の属性として読む名前。 */
        private val PROPERTIES = setOf(
            "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
            "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "color", "opacity",
            "display", "visibility", "clip-path", "clip-rule", "mask", "filter", "stop-color", "stop-opacity",
            "marker", "marker-start", "marker-mid", "marker-end",
        )

        fun parse(
            bytes: ByteArray,
            currentColor: Color,
        ): SvgDocument.ParseResult {
            if (bytes.size > SvgDocument.MAX_BYTES) {
                return SvgDocument.ParseResult(null, listOf(Issue(Issue.Code.TOO_LARGE, "", "bytes")))
            }
            val root = try {
                SvgXml.parse(text(bytes))
            } catch (e: SvgXmlException) {
                return SvgDocument.ParseResult(null, listOf(Issue(e.code, "", e.detail)))
            }
            if (root.name != "svg") return SvgDocument.ParseResult(null, listOf(Issue(Issue.Code.NOT_SVG, root.location.toString(), root.name)))
            return SvgBuilder(root, currentColor).build()
        }

        /** バイト列を文字列にする。UTF-8 の BOM は外し、UTF-16 の BOM があれば UTF-16 で読む。壊れた並びは U+FFFD。 */
        private fun text(bytes: ByteArray): String {
            fun at(i: Int) = if (i < bytes.size) bytes[i].toInt() and 0xFF else -1
            return when {
                at(0) == 0xEF && at(1) == 0xBB && at(2) == 0xBF -> bytes.decodeToString(3, bytes.size)
                // 奇数個のバイトの最後の 1 つは捨てる（Swift と同じ）。
                at(0) == 0xFE && at(1) == 0xFF -> String(bytes, 2, (bytes.size - 2) and 1.inv(), Charsets.UTF_16BE)
                at(0) == 0xFF && at(1) == 0xFE -> String(bytes, 2, (bytes.size - 2) and 1.inv(), Charsets.UTF_16LE)
                else -> bytes.decodeToString()
            }
        }

        private fun walk(
            e: SvgXmlElement,
            visit: (SvgXmlElement) -> Unit,
        ) {
            visit(e)
            for (c in e.children) walk(c, visit)
        }
    }
}

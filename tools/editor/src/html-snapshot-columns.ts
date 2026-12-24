// HTML の取り込みの読み取りのうち、メディアクエリで変わる grid の列の数。描いた幅の計算済みのスタイルには出ないので、スタイルシートの規則を読む。
// html-snapshot.ts と同じく、文字列にしてページに渡すので、外の名前を使わない 1 つの関数に閉じる。

/** 今の幅より広い画面での、grid の列の数（列の数が変わりうる幅ごと。狭い順）。読めなければ空。 */
export type ColumnsReader = (doc: Document) => (el: Element) => Array<{ width: number; count: number }>;

export const readWiderColumns: ColumnsReader = (doc) => {
  const view = doc.defaultView;
  if (view === null) return () => [];
  // grid の列を決める規則と、それが効く画面の幅（min-width・max-width だけのメディアクエリ）。書いた順。
  // 同じ幅の n 列でないものの count は 0。別のサーバのスタイルシートは読めないので飛ばす。
  type Widths = { from: number; to: number };
  const columnRules: Array<Widths & { selector: string; count: number; important: boolean; layer: string }> = [];
  const mediaWidths = (query: string, outer: Widths): Widths | null => {
    const out = { ...outer };
    if (query.trim() === "") return out;
    for (const part of query.trim().split(" and ")) {
      if (/^(?:only )?(?:screen|all)$/.test(part)) continue;
      const found = /^\((?:(min|max)-width:|width (>=|<=))\s*([\d.]+)(px|r?em)\)$/.exec(part);
      if (found === null) return null;
      const at = Number.parseFloat(found[3]!) * (found[4] === "px" ? 1 : 16);
      if (found[1] === "min" || found[2] === ">=") out.from = Math.max(out.from, at);
      else out.to = Math.min(out.to, at);
    }
    return out;
  };
  const supported = (condition: string): boolean => {
    try {
      return (view as Window & typeof globalThis).CSS.supports(condition);
    } catch {
      return false;
    }
  };
  type Rule = CSSRule & { media?: MediaList; conditionText?: string; name?: string; selectorText?: string; style?: CSSStyleDeclaration; cssRules?: CSSRuleList };
  const readRules = (owner: { cssRules: CSSRuleList }, widths: Widths, layer: string, outer: string | null, depth: number): void => {
    let rules: Rule[] = [];
    try {
      rules = Array.from(owner.cssRules) as Rule[];
    } catch {
      return;
    }
    for (const rule of rules) {
      const at = rule.media === undefined ? widths : mediaWidths(rule.media.mediaText, widths);
      // 入れ物の大きさで変わる規則（@container）は、画面の幅では決まらないので読まない。
      if (at === null || "containerName" in rule) continue;
      if (rule.media === undefined && rule.conditionText !== undefined && !supported(rule.conditionText)) continue;
      // 規則の中に入れ子で書いたセレクタ（& を含む）は読まない。入れ子の @media の中の宣言は、外のセレクタのもの。
      if (rule.selectorText !== undefined && outer !== null) continue;
      const selector = rule.selectorText ?? outer;
      const columns = rule.style?.getPropertyValue("grid-template-columns").trim() ?? "";
      if (selector !== null && columns !== "") {
        const repeated = /^repeat\((\d+),\s*(?:minmax\([^,()]+,\s*[\d.]+fr\)|[\d.]+fr)\)$/.exec(columns);
        const count = repeated !== null ? Number.parseInt(repeated[1]!, 10) : /^1fr(?: 1fr)*$/.test(columns) ? columns.split(" ").length : columns === "none" ? 1 : 0;
        columnRules.push({ ...at, selector, count, important: rule.style!.getPropertyPriority("grid-template-columns") !== "", layer });
      }
      // 名前の無い @layer は、1 つずつ別の層。
      const inside = rule.constructor.name === "CSSLayerBlockRule" ? `${layer}/${rule.name || `#${columnRules.length}`}` : layer;
      if (rule.cssRules !== undefined && depth < 8) readRules(rule as { cssRules: CSSRuleList }, at, inside, selector, depth + 1);
    }
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    const widths = sheet.disabled ? null : mediaWidths(sheet.media.mediaText, { from: 0, to: Number.POSITIVE_INFINITY });
    if (widths !== null) readRules(sheet, widths, "", null, 0);
  }
  /** `selector` のうち `el` に当たるものの詳細度（大きいほど勝つ）。当たらなければ null、数えられない書き方（:is など）は NaN。 */
  const weightOf = (el: Element, selector: string): number | null => {
    try {
      if (!el.matches(selector)) return null;
      const plain = selector.replace(/\\./g, "_");
      if (/:(?:is|not|where|has|nth-)/.test(plain)) return Number.NaN;
      const parts = /[("']/.test(plain) || selector.includes("\\,") ? [selector] : selector.split(",");
      return Math.max(
        ...parts.filter((part) => el.matches(part)).map((part) => {
          const bare = part.replace(/\\./g, "_");
          const count = (pattern: RegExp): number => (bare.match(pattern) ?? []).length;
          return count(/#[\w-]+/g) * 1e6 + count(/\.[\w-]+|\[[^\]]*\]|(?<!:):[a-z][\w-]*/g) * 1e3 + count(/(?:^|[\s>+~])[a-z][\w-]*|::[\w-]+/gi);
        }),
      );
    } catch {
      return null;
    }
  };
  return (el) => {
    // style 属性に書いた列は、どの幅でも規則に勝つ。
    if ((el as HTMLElement).style?.getPropertyValue("grid-template-columns")) return [];
    const rules = columnRules.flatMap((rule) => {
      const weight = weightOf(el, rule.selector);
      return weight === null ? [] : [{ ...rule, weight }];
    });
    // 勝ち負けを決められないもの（!important・層の違う規則・数えられない詳細度）が混じれば、読まない。
    if (rules.length > 1 && (rules.some((rule) => rule.important || Number.isNaN(rule.weight)) || new Set(rules.map((rule) => rule.layer)).size > 1)) return [];
    const edges = rules.flatMap((rule) => [rule.from, Math.floor(rule.to) + 1]).filter((width) => width > view.innerWidth && Number.isFinite(width));
    const out: Array<{ width: number; count: number }> = [];
    for (const width of [...new Set(edges)].sort((a, b) => a - b)) {
      const live = rules.filter((rule) => rule.from <= width && width <= rule.to);
      const best = Math.max(...live.map((rule) => rule.weight));
      const count = live.filter((rule) => rule.weight === best).at(-1)?.count ?? 1;
      // 読めない列（200px 1fr など）になる幅から先は、同じ幅の列では書けない。
      if (count === 0) break;
      out.push({ width, count });
    }
    return out;
  };
};

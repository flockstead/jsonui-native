// 折り返す横並び（display: flex と flex-wrap: wrap）を、sdui-json-native の折り返す row（wrap）に写す。
// 純粋な関数（DOM に触らない）。行の分け方は端末が決め直すので、画面の幅が変わっても子が流れ直す。
import type { FigmaCounterAlign, FigmaNode } from "./layout-tree.ts";
import { bounds, crossAlign, fillsInside, gapOf, hugSingleLineTexts, mainAlign, singleLine, sortBy } from "./html-geometry.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { innerWidth } from "./html-style.ts";

/** 行に入るかの許し（SduiFlowLayout の tolerance と同じ）。 */
const LINE_TOLERANCE = 0.5;

type Kid = { box: SnapshotBox; node: FigmaNode };

/**
 * 折り返す row に写せる並びか。flex の横並びで flex-wrap: wrap（wrap-reverse は行の順が逆なので外す）、
 * 描いたら 2 行以上に分かれ、どれかの行に 2 つ以上の子が並び、主軸の揃えが書き始め・真ん中・終わり（両端に配る揃えは、折り返す row では書けない）。
 * 伸びる子（flex-grow）のある並び・幅のそろった子の並びは外す（今までどおり行ごとの枠に積む。伸びる子の最小の幅が書いてあれば、
 * 後で html-columns.ts が同じ幅の列に書き直す）。
 */
export function wrapsAsRow(box: SnapshotBox, rows: ReadonlyArray<ReadonlyArray<Kid>>): boolean {
  const flex = box.style.display === "flex" || box.style.display === "inline-flex";
  const direction = box.style["flex-direction"] ?? "row";
  if (!flex || direction !== "row" || box.style["flex-wrap"] !== "wrap") return false;
  if (rows.length < 2) return false;
  const align = mainAlign(box.style["justify-content"]);
  if (align.startsWith("SPACE_")) return false;
  if (rows.some((row) => row.some((k) => (Number.parseFloat(k.box.style["flex-grow"] ?? "0") || 0) > 0))) return false;
  // 幅のそろった子の並び（calc(50% - 4px) の 2 列のカードなど）は、行ごとに等分に伸ばす今までの形のほうが、画面の幅が変わっても列の数を保つ
  // （描いた幅に決めて流すと、幅の狭い端末で 1 列に崩れる）。
  const all = rows.flat();
  // どの子も px で幅を決めた並び（150px のカード）は、描いた幅で折り返すのがブラウザと同じ。1 行に 1 つずつに見える並びも、広い端末では横に並ぶ。
  // 親いっぱいに縮んだ子（width: 600px; max-width: 100%）は、描いた幅に決めるとはみ出すので外す。
  if (all.length > 1 && all.every((k) => k.box.written?.width === "fixed" && k.box.width < innerWidth(box) - 1.5)) return true;
  if (!rows.some((row) => row.length > 1)) return false;
  if (all.every((k) => Math.abs(k.box.width - all[0]!.box.width) < 1.5)) return false;
  // 真ん中・終わりに寄せた並びは、行ごとに積んだ形でも描いたとおりに写せるので、折り返す所が変わるなら積んだ形のままにする。
  return align === "MIN" || breaksAsDrawn(rows, innerWidth(box));
}

/** 折り返す row に流しても、描いた幅で同じ所で折り返すか。子の margin で間を空けた並びは、行の端の margin を数えない分、多く入ることがある。 */
function breaksAsDrawn(rows: ReadonlyArray<ReadonlyArray<Kid>>, width: number): boolean {
  const gap = itemGap(rows);
  return rows.slice(1).every((row, i) => {
    const before = rows[i]!;
    const used = before.reduce((n, k) => n + k.box.width, 0) + gap * before.length;
    return used + sortBy(row, "x")[0]!.box.width > width + LINE_TOLERANCE;
  });
}

/** 子の間は、いちばん多く並ぶ行のすき間（1 つだけの行にはすき間が無い）。 */
function itemGap(rows: ReadonlyArray<ReadonlyArray<Kid>>): number {
  const widest = rows.reduce((a, b) => (b.length > a.length ? b : a));
  return gapOf(sortBy(widest, "x").map((k) => k.box), "x");
}

/**
 * `frame` を折り返す横並びにする。子は描いた順（上の行から、行の中は左から）に並べる。割合の幅（flex-basis: 50% など）は
 * 描いた幅に決める近似（画面の幅が 390 なら、ブラウザと同じ所で折り返す）。
 * 子の間は行の中の横のすき間、行の間は行どうしの縦のすき間から決める。子の margin で間を空けた並びは、ブラウザが行の最後の子の
 * margin も行の幅に数えるので、端末のほうが 1 つ多く同じ行に入ることがある（近似）。
 */
export function toWrapRow(frame: FigmaNode, box: SnapshotBox, rows: ReadonlyArray<ReadonlyArray<Kid>>): void {
  const ordered = rows.flatMap((row) => sortBy(row, "x"));
  frame.layoutMode = "HORIZONTAL";
  frame.layoutWrap = "WRAP";
  frame.children = ordered.map((k) => k.node);
  frame.itemSpacing = itemGap(rows);
  frame.counterAxisSpacing = gapOf(rows.map((row) => bounds(row.map((k) => k.box))), "y");
  frame.counterAxisAlignItems = lineAlign(rows);
  frame.primaryAxisAlignItems = "MIN";
  // 中身なり（HUG）・決まった幅の子はそのまま（タグの文字は端末の字の幅で測り直すので、字が少し広くても枠の中で折れない）。
  // 幅いっぱい（FILL）の子は、折り返す row では 1 行を占めるので、行の幅いっぱいに描いた子だけ残し、ほかは描いた幅に決める。
  // 中に幅いっぱいの孫を持つ HUG の子も描いた幅に決める（HUG の中の fill は端末で崩れる。行を占めさせると折り返しが変わる）。
  const inner = innerWidth(box);
  for (const k of ordered) {
    // 1 行の短い文字だけのタグは、文字を中身なりにしてタグも中身なりのまま残す（決めた幅だと字が少し広いだけで折れる）。
    if (k.node.layoutSizingHorizontal === "HUG" && k.box.width <= inner / 2) hugSingleLineTexts(k.node);
    // 中身なりの幅の列（幅が中のいちばん長い 1 行の文字の幅：見出しとリンクを縦に積んだフッターの列）は、文字ごと中身なりにする。
    // 描いた幅に決めると、端末・プレビューの字がブラウザより少し広いだけで、いちばん長いリンクが 2 行に折れる。
    if (k.node.layoutSizingHorizontal !== "FIXED" && k.box.width <= inner / 2 && contentSized(k.box) && hugTexts(k.node)) {
      k.node.layoutSizingHorizontal = "HUG";
      continue;
    }
    const sizing = k.node.layoutSizingHorizontal;
    const fixes = sizing === "FILL" ? k.box.width < inner - 1.5 : sizing === "HUG" && fillsInside(k.node).length > 0;
    if (!fixes) continue;
    k.node.layoutSizingHorizontal = "FIXED";
    k.node.width = k.box.width;
  }
}

/**
 * 行の中の上下の揃え。高さの違う子が並ぶ行だけで、その行の上下の幅に対して決める（高さのそろった行はどの揃えでも同じ絵）。
 * 行によって違うなら（描いた位置が揃えで説明できない）、上に寄せる。
 */
function lineAlign(rows: ReadonlyArray<ReadonlyArray<Kid>>): FigmaCounterAlign {
  const found = new Set<FigmaCounterAlign>();
  for (const row of rows) {
    if (row.length < 2) continue;
    const area = bounds(row.map((k) => k.box));
    if (row.every((k) => Math.abs(k.box.height - area.height) < 0.5)) continue;
    const line: SnapshotBox = { tag: "div", name: "行", kind: "element", x: area.x, y: area.y, width: area.width, height: area.height, style: {}, children: [] };
    found.add(crossAlign(row.map((k) => k.box), line, "y"));
  }
  return found.size === 1 ? [...found][0]! : "MIN";
}

/** `box` の幅が、中の文字（読み取りの #text の箱＝描いた行の幅）のいちばん広いものと同じか（CSS で中身なりの幅に縮んだ枠）。 */
function contentSized(box: SnapshotBox): boolean {
  let widest = 0;
  (function walk(b: SnapshotBox): void {
    if (b.tag === "#text") widest = Math.max(widest, b.width);
    for (const c of b.children) walk(c);
  })(box);
  return widest > 0 && Math.abs(box.width - widest) < 1.5;
}

/** `node` の中の幅いっぱいの子がみな 1 行の左揃えの文字か、それだけを持つ地の色の無い枠なら、その鎖を中身なりにする（変えたら true）。 */
function hugTexts(node: FigmaNode): boolean {
  const chain: FigmaNode[] = [];
  const ok = (frame: FigmaNode): boolean =>
    fillsInside(frame).every((f) => {
      chain.push(f);
      if (f.type === "TEXT") return singleLine(f) && f.maxLines === undefined;
      return f.type === "FRAME" && !(f.fills ?? []).some((p) => p.visible !== false) && (f.strokes ?? []).length === 0 && ok(f);
    });
  if (fillsInside(node).length === 0 || !ok(node)) return false;
  for (const f of chain) f.layoutSizingHorizontal = "HUG";
  return true;
}

/**
 * 何行にも折り返す横並び（flex-wrap）を、窓より広い幅に決めたものか。横に送る枠の中で、商品の札を 2 行に並べた帯を幅 1600px の
 * 折り返す並びで書く形がある。取り込みが横の scroll の帯（html-import.ts の overflowing）として扱い、描いた幅のまま送れるようにする。
 */
export function wrapsRows(box: SnapshotBox): boolean {
  const display = box.style.display ?? "";
  if (display !== "flex" && display !== "inline-flex") return false;
  if ((box.style["flex-direction"] ?? "row").startsWith("column")) return false;
  return box.style["flex-wrap"] === "wrap" || box.style["flex-wrap"] === "wrap-reverse";
}

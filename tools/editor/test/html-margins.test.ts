// 左右の margin の写し方（html-margins.ts）。実在のページを一括で取り込んで、段組みの行（margin: 0 -15px）と列（padding: 0 15px）が
// 差し引き 0 にならずに中身が 15px 右へずれ、真ん中に寄せた幅の決まった入れ物（margin: 0 15px）の空きが消えていたもの。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { absorbNegativeMargins, marginInsets, readsMargins } from "../src/html-margins.ts";
import type { JsonObject } from "../src/json.ts";

const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: { display: "block" }, children: [], ...partial });
const text = (t: string, x: number, width: number): SnapshotBox => box({ kind: "text", tag: "p", name: "p", text: t, x, y: 10, width, height: 20, style: { display: "block", "font-size": "16px" } });
const body = (children: SnapshotBox[]): SnapshotBox => box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children });

/** 余白 9px の section の中の、margin: 0 -15px の行と padding: 0 15px の列（列の中身は section の中身の左右にそろう）。 */
function gridRow(rowStyle: Record<string, string> = {}): SnapshotBox {
  const column = box({ name: "div.col", x: 0, width: 390, style: { display: "block", "padding-left": "15px", "padding-right": "15px" }, children: [text("本文", 15, 360)] });
  const row = box({ name: "div.row", x: 0, width: 390, style: { display: "block", ...rowStyle }, children: [column] });
  return box({ tag: "section", name: "section", x: 15, width: 360, style: { display: "block", "padding-left": "0px", "padding-right": "0px" }, children: [row] });
}

test("負の margin の行と余白の列は、行を親の中身に収めて列の余白を減らす", () => {
  const section = gridRow();
  const out = absorbNegativeMargins(section);
  const row = out.children[0]!;
  const column = row.children[0]!;
  assert.deepEqual([row.x, row.width], [15, 360]);
  assert.deepEqual([column.x, column.width, column.style["padding-left"], column.style["padding-right"]], [15, 360, "0px", "0px"]);
  assert.equal(column.children[0], section.children[0]!.children[0]!.children[0], "中身は変えない");
  assert.equal(section.children[0]!.x, 0, "入力は変えない");
});

test("余白で打ち消せないはみ出し（全幅の画像・色の帯）は触らない", () => {
  const image = box({ tag: "img", name: "img", x: 0, width: 390, height: 200 });
  const band = box({ name: "div.band", x: 0, width: 390, style: { display: "block", "background-color": "rgb(0, 0, 0)", "padding-left": "15px", "padding-right": "15px" }, children: [text("帯", 15, 360)] });
  const plain = box({ name: "div.wrap", x: 0, width: 390, style: { display: "block" }, children: [text("はみ出す文字", 0, 390)] });
  for (const child of [image, band, plain]) {
    const section = box({ tag: "section", name: "section", x: 15, width: 360, children: [child] });
    assert.equal(absorbNegativeMargins(section), section, child.name);
  }
});

test("横に並べる枠・送る枠の子のはみ出しは触らない（はみ出す横並びは横の scroll にする側が扱う）", () => {
  const card = (i: number): SnapshotBox => box({ name: "div.card", x: 16 + i * 168, width: 160, style: { display: "block", "padding-right": "40px" }, children: [text(`カード${i}`, 16 + i * 168, 80)] });
  for (const style of [{ display: "flex" }, { display: "grid" }, { display: "block", "overflow-x": "auto" }]) {
    const menu = box({ name: "div.menu", x: 16, width: 300, style, children: [0, 1, 2].map(card) });
    const wrap = box({ name: "div.wrap", children: [menu] });
    assert.equal(absorbNegativeMargins(wrap), wrap, style.display);
  }
});

/** 取り込んだ画面の column をすべて集める。 */
function columns(document: unknown): JsonObject[] {
  const out: JsonObject[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (n !== null && typeof n === "object") {
      const o = n as JsonObject;
      if (o.type === "column") out.push(o);
      Object.values(o).forEach(walk);
    }
  };
  walk(document);
  return out;
}
const paddingOf = (node: JsonObject): string => JSON.stringify((node.props as JsonObject | undefined)?.padding ?? null);
/** 「本文」をじかに包む column の余白。 */
const paddingAround = (document: unknown, label: string): string => {
  const holder = columns(document).find((c) => ((c.children as JsonObject[] | undefined) ?? []).some((k) => (k.props as JsonObject | undefined)?.text === label));
  return holder === undefined ? "none" : paddingOf(holder);
};

test("取り込むと、段組みの列の文字は section の中身の左にそろう（列に余白 15px を残さない）", () => {
  for (const display of ["block", "flex"]) {
    const { document } = htmlToDocument(body([gridRow({ display })]));
    const padding = paddingAround(document, "本文");
    assert.ok(!/start|end|horizontal/.test(padding), `${display}: ${padding}`);
  }
});

test("Bootstrap 4 以降の flex の行（margin: 0 -15px）と余白の列も収める", () => {
  const section = gridRow({ display: "flex", "flex-wrap": "wrap" });
  const row = absorbNegativeMargins(section).children[0]!;
  assert.deepEqual([row.x, row.width, row.children[0]!.style["padding-left"]], [15, 360, "0px"]);
});

test("収めた行の absolute の子が縮めた箱の外へ出るなら、収めない（枠の中へ押し込まない）", () => {
  const section = gridRow({ position: "relative" });
  const row = section.children[0]!;
  row.children.push(box({ name: "span.badge", x: 0, width: 40, height: 20, style: { position: "absolute" } }));
  // 左は収めない（バッジが x=0 から動く）。右はバッジが外へ出ないので収める。
  const out = absorbNegativeMargins(section).children[0]!;
  assert.deepEqual([out.x, out.width, out.children[0]!.style["padding-left"], out.children[0]!.style["padding-right"]], [0, 375, "15px", "0px"]);
});

test("ブロックの子がみな左右に離れていれば、その空き（margin）を枠の余白にする", () => {
  const inner = box({ name: "div.container", x: 15, width: 360, children: [text("本文", 15, 360)] });
  assert.deepEqual(marginInsets(box({ name: "div.page" }), [inner]), { left: 15, right: 15 });
  // 1 つでも端に付いた子があれば足さない。
  assert.deepEqual(marginInsets(box({ name: "div.page" }), [inner, text("全幅", 0, 390)]), { left: 0, right: 0 });
  // 境目：1.5px 以下の空きは丸めのゆらぎ。
  assert.deepEqual(marginInsets(box({ name: "div.page" }), [box({ x: 1.5, width: 387 })]), { left: 0, right: 0 });
  assert.deepEqual(marginInsets(box({ name: "div.page" }), [box({ x: 2, width: 386 })]), { left: 2, right: 2 });
});

test("中央に寄せる flex の縦並び・横並び・文字の子では、空きを margin とみなさない", () => {
  const narrow = box({ x: 100, width: 190 });
  assert.deepEqual(marginInsets(box({ style: { display: "flex", "flex-direction": "column", "align-items": "center" } }), [narrow]), { left: 0, right: 0 });
  assert.deepEqual(marginInsets(box({ style: { display: "flex" } }), [narrow]), { left: 0, right: 0 });
  assert.deepEqual(marginInsets(box({ style: { display: "flex", "flex-direction": "column" } }), [narrow]), { left: 100, right: 100 });
  assert.deepEqual(marginInsets(box({}), [box({ kind: "#text", x: 100, width: 190 })]), { left: 0, right: 0 });
  assert.deepEqual(marginInsets(box({}), [box({ x: 100, width: 190, style: { display: "inline-block" } })]), { left: 0, right: 0 });
});

test("取り込むと、真ん中に寄せた入れ物の空きが枠の余白になる", () => {
  const inner = box({ name: "div.container", x: 15, width: 360, children: [text("本文", 15, 360)] });
  const { document } = htmlToDocument(body([box({ name: "div.page", children: [inner] })]));
  assert.ok(columns(document).some((c) => paddingOf(c) === '{"horizontal":15}'), JSON.stringify(document));
});

test("入れ物の中から全幅の帯・画像がはみ出していれば、空きは無い（帯・画像を縮めない）", () => {
  const band = box({ name: "div.band", x: 0, width: 390, style: { display: "block", "background-color": "rgb(0, 0, 0)", "padding-left": "16px", "padding-right": "16px" }, children: [text("帯", 16, 358)] });
  const image = box({ tag: "img", name: "img", x: 0, width: 390, height: 200, style: { display: "block" } });
  for (const wide of [band, image]) {
    const section = box({ tag: "section", name: "section", x: 16, width: 358, children: [text("見出し", 16, 358), wide] });
    assert.deepEqual(marginInsets(box({ name: "body" }), [section]), { left: 0, right: 0 }, wide.name);
  }
});

test("中身なりの幅の画像・表・ボタンの空きは余白にしない（寄せ方で書く）", () => {
  for (const tag of ["img", "button"]) assert.deepEqual(marginInsets(box({}), [box({ tag, x: 0, width: 120, style: { display: "block" } })]), { left: 0, right: 0 }, tag);
  assert.deepEqual(marginInsets(box({}), [box({ tag: "table", x: 0, width: 150, style: { display: "table" } })]), { left: 0, right: 0 });
});

test("窓の外まで並ぶ横送りの札（block の中の幅の広い grid）は縮めない（札が幅 0 になって間隔が札の幅に化けていた）", () => {
  // 札の中の画像は overflow: hidden のリンクに包まれているので、打ち消しの判定は画像まで届かない。
  const card = (i: number): SnapshotBox => {
    const x = 13 + i * 164;
    const image = box({ tag: "img", name: "img", x, width: 164, height: 200 });
    const link = box({ tag: "a", name: "a", x, width: 164, height: 293, style: { display: "block", "overflow-x": "hidden", "overflow-y": "hidden" }, children: [image] });
    return box({ name: "div.item", x, width: 164, height: 293, children: [link] });
  };
  const shelf = box({ name: "div.shelf", x: 13, width: 164 * 6, height: 293, style: { display: "inline-grid", "margin-left": "13px", "margin-right": "13px" }, children: [0, 1, 2, 3, 4, 5].map(card) });
  const wrap = box({ name: "div.wrap", x: 0, width: 390, height: 293, children: [shelf] });
  assert.equal(absorbNegativeMargins(wrap), wrap);
});

test("縮める量の境目：自分の幅 - 1.5 より少なければ縮め、届けば縮めない（余白で打ち消せるなら幅は問わない）", () => {
  // 幅 20 の箱を、はみ出し amount だけ縮めに行く（子は何も描かない空の箱）。
  const inner = (x: number): SnapshotBox => box({ name: "div.empty", x, width: 20, height: 20 });
  const shrinks = (amount: number, padding = "0px"): boolean => {
    const child = box({ name: "div.item", x: 390 - 20 + amount, width: 20, height: 20, style: { display: "block", "padding-right": padding }, children: [inner(390 - 20 + amount)] });
    const wrap = box({ name: "div.wrap", x: 0, width: 390, height: 20, children: [child] });
    return absorbNegativeMargins(wrap) !== wrap;
  };
  assert.equal(shrinks(18.4), true, "幅 - 1.5 より少ない");
  assert.equal(shrinks(18.5), false, "ちょうど幅 - 1.5");
  assert.equal(shrinks(19), false, "幅 - 1.5 より多い");
  assert.equal(shrinks(19, "20px"), true, "余白で打ち消せる細い箱は縮める");
  // 窓を切る包みの中の画像は、縮めると切れるので縮めない。
  const cropped = (amount: number): boolean => {
    const x = 390 - 20 + amount;
    const clip = box({ name: "div.clip", x, width: 20, height: 20, style: { display: "block", "overflow-x": "hidden" }, children: [box({ tag: "img", name: "img", x, width: 20, height: 20 })] });
    const wrap = box({ name: "div.wrap", x: 0, width: 390, height: 20, children: [box({ name: "div.item", x, width: 20, height: 20, children: [clip] })] });
    return absorbNegativeMargins(wrap) !== wrap;
  };
  assert.equal(cropped(5), false, "窓の中の画像を切らない");
});

test("窓を切る行（overflow: hidden; margin: 0 -15px）を収めると、行を縮めた分だけ出る中の列も余白で打ち消す（列が 15px ずつ狭くなっていた）", () => {
  const section = gridRow({ "overflow-x": "hidden" });
  const row = absorbNegativeMargins(section).children[0]!;
  const column = row.children[0]!;
  assert.deepEqual([row.x, row.width], [15, 360]);
  assert.deepEqual([column.x, column.width, column.style["padding-left"], column.style["padding-right"]], [15, 360, "0px", "0px"]);
  // もとから窓の外に置いた子（横送りの札）は、縮めた分より大きく出るので触らない。
  const strip = box({ name: "div.strip", x: -200, width: 790, style: { display: "block", "padding-left": "15px", "padding-right": "15px" }, children: [text("札", -185, 760)] });
  const clip = box({ name: "div.row", x: 0, width: 390, style: { display: "block", "overflow-x": "hidden" }, children: [strip] });
  const out = absorbNegativeMargins(box({ tag: "section", name: "section", x: 15, width: 360, children: [clip] })).children[0]!;
  assert.deepEqual([out.x, out.width], [15, 360]);
  assert.equal(out.children[0], strip);
});

/** 地の色の帯（余白 20px）の中の、margin: 0 -20px で縁まで出した 3 つ割りの行（列の余白 8px では打ち消せない）。 */
function band(rowMargin: string): SnapshotBox {
  const cell = (x: number): SnapshotBox => box({ name: "div.cell", x, width: 130, style: { display: "block", "padding-left": "8px", "padding-right": "8px" }, children: [text("返品無料", x + 8, 114)] });
  const row = box({ name: "div.row", x: rowMargin === "0px" ? 20 : 0, width: rowMargin === "0px" ? 350 : 390, style: { display: "flex", "margin-left": rowMargin, "margin-right": rowMargin }, children: [cell(0), cell(130), cell(260)] });
  return box({ name: "div.band", x: 0, width: 390, style: { display: "block", "background-color": "rgb(221, 221, 221)", "padding-left": "20px", "padding-right": "20px" }, children: [row] });
}

test("子がみな負の margin で縁まで出て余白を覆うなら、その余白を外す", () => {
  const out = absorbNegativeMargins(band("-20px"));
  assert.deepEqual([out.style["padding-left"], out.style["padding-right"]], ["0px", "0px"]);
  assert.deepEqual([out.children[0]!.x, out.children[0]!.width], [0, 390]);
});

test("余白の内側に置いた子なら、余白はそのまま", () => {
  const out = absorbNegativeMargins(band("0px"));
  assert.deepEqual([out.style["padding-left"], out.style["padding-right"]], ["20px", "20px"]);
});

test("margin を読んだ snapshot では、margin の無い 1 行の文字の右の空き（中身なりの幅）を余白にしない", () => {
  const column = box({ style: { display: "flex", "flex-direction": "column" } });
  const title = (style: Record<string, string> = {}, height = 20): SnapshotBox => box({ kind: "text", tag: "a", name: "a", text: "ふわふわのダウン", x: 0, width: 78, height, style: { display: "block", "font-size": "14px", "line-height": "20px", ...style } });
  // 前の読み取り（margin が無い）は描いた位置のまま。
  assert.deepEqual(marginInsets(column, [title()]), { left: 0, right: 312 });
  assert.deepEqual(marginInsets(column, [title()], true), { left: 0, right: 0 });
  // margin があればその分まで、何行もの文字・切り取る文字は幅を指定して置いたものとみなして描いた位置のまま。
  assert.deepEqual(marginInsets(column, [title({ "margin-right": "12px" })], true), { left: 0, right: 12 });
  assert.deepEqual(marginInsets(column, [title({}, 40)], true), { left: 0, right: 312 });
  assert.deepEqual(marginInsets(column, [title({ "overflow-x": "hidden" })], true), { left: 0, right: 312 });
  assert.equal(readsMargins(body([column])), false);
  assert.equal(readsMargins(body([box({ children: [title({ "margin-top": "-4px" })] })])), true);
});

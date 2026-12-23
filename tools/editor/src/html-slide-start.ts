// 横に送るスライド（カルーセル）を、ブラウザで見えていた札・位置から始める前処理。純粋な関数（DOM に触らない）。
// スライドの部品（Swiper・Flickity など）は、札を並べた帯を transform で左へずらして、途中の札を窓に見せる。輪のように回す形では、
// 最後の札を帯の頭へ移しておくので、読み込んだ直後でも窓の左の外に札が残る。取り込みは札を左から順に並べ、横の scroll・pager は
// 最初の札から見せるので、そのままだとブラウザで見えていた札が右へずれる。窓の左の外の札を帯の後ろへ回して、見えていた札を頭にする。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { uniformScale } from "./html-scale.ts";

/** 描いた位置の比べの許し（px）。 */
const SLACK = 1.5;
/** 帯を探しに降りる段の数（窓の枠 → 包み → 帯）。 */
const MAX_WRAP = 3;
/** 木をたどる深さの上限（深すぎる木で止まらないように）。 */
const MAX_DEPTH = 512;

const shown = (box: SnapshotBox): boolean => box.style.display !== "none" && box.style.visibility !== "hidden" && (box.width > 0 || box.height > 0);
const inFlow = (box: SnapshotBox): boolean => box.style.position !== "absolute" && box.style.position !== "fixed";

/** 枠が横のはみ出しを見せない（切り取るか、横にスクロールする）か。 */
function hidesSideways(box: SnapshotBox): boolean {
  const value = box.style["overflow-x"];
  // 読み取りは既定の値（auto など）を書かない。overflow-y が visible でも clip でもなければ、visible の overflow-x は auto になる。
  if (value === undefined) return ["hidden", "auto", "scroll"].includes(box.style["overflow-y"] ?? "visible");
  return value === "hidden" || value === "clip" || value === "auto" || value === "scroll";
}

/** transform の横の移動（px）。matrix(a, b, c, d, tx, ty)・matrix3d の tx を読む。無い・読めなければ 0。 */
export function translateX(transform: string | undefined): number {
  if (transform === undefined) return 0;
  const m2 = /^matrix\(([^)]*)\)$/.exec(transform.trim());
  if (m2 !== null) {
    const v = m2[1]!.split(",").map((s) => Number(s.trim()));
    return v.length === 6 && Number.isFinite(v[4]) ? v[4]! : 0;
  }
  const m3 = /^matrix3d\(([^)]*)\)$/.exec(transform.trim());
  if (m3 !== null) {
    const v = m3[1]!.split(",").map((s) => Number(s.trim()));
    return v.length === 16 && Number.isFinite(v[12]) ? v[12]! : 0;
  }
  return 0;
}

/**
 * 札を横に並べる帯か。flex の横並びか、札を float で左から並べた block（slick など）。
 * block は、流れの札がみな 1 行（上の端がそろう）に並ぶときだけ（並ぶ順は trackOf が確かめる）。
 */
function across(box: SnapshotBox): boolean {
  const display = box.style.display ?? "block";
  if (display.includes("flex")) return !(box.style["flex-direction"] ?? "row").startsWith("column");
  const items = box.children.filter((c) => inFlow(c) && shown(c));
  if (items.length < 3) return false;
  // grid は、札がみな 1 行（最初の札と上下に重なる）に並ぶときだけ（列を横に足していく、横にスクロールする帯）。
  if (display === "grid" || display === "inline-grid") return items.every((c) => c.y < items[0]!.y + items[0]!.height - SLACK && c.y + c.height > items[0]!.y + SLACK);
  if (display !== "block") return false;
  return items.every((c) => Math.abs(c.y - items[0]!.y) <= SLACK);
}

/**
 * 札の scale を外した元の箱（横の位置と幅）。今の札だけ transform: scale() で大きく描くカルーセルでは、描いた箱が隣の札に重なり、
 * 札の送りの間隔も描いた幅とずれるので、並びの判定と送りの計算は元の箱で行う。拡大の中心は CSS の既定（transform-origin が真ん中）とみなす。
 */
function laidOut(box: SnapshotBox): { x: number; width: number } {
  const scale = uniformScale(box.style.transform);
  if (scale === null) return { x: box.x, width: box.width };
  const width = box.width / scale.scale;
  return { x: box.x + (box.width - width) / 2, width };
}

/** 札が左から順に、重ならずに並ぶか（文書の順と描いた順が同じ）。scale を外した元の箱で比べる。 */
function ordered(items: readonly SnapshotBox[]): boolean {
  for (let i = 1; i < items.length; i++) {
    const prev = laidOut(items[i - 1]!);
    if (laidOut(items[i]!).x < prev.x + prev.width - SLACK) return false;
  }
  return true;
}

/** px の長さ。無い・読めなければ 0。 */
function px(value: string | undefined): number {
  const n = Number.parseFloat(value ?? "0");
  return Number.isFinite(n) ? n : 0;
}

/** 箱と子孫をまとめて横に `dx` ずらした写し。 */
function moved(box: SnapshotBox, dx: number, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH) return { ...box, x: box.x + dx };
  return { ...box, x: box.x + dx, children: box.children.map((c) => moved(c, dx, depth + 1)) };
}

/** 見つけた帯と、帯を入れた枠（帯の親）。 */
type Found = { track: SnapshotBox; parent: SnapshotBox };

/**
 * 窓の枠 `host` の中の、左右にずらした帯（札を横に並べた帯、形は across）を探す。窓の枠から帯を包む枠を `MAX_WRAP` 段まで降りる。
 * 包みの枠には見出し・スクロールバーなどが流れで並んでいてもよく、その中で降りた先に帯があるものがただ 1 つのときだけ降りる。
 * 帯の札が左から順（文書の順と描いた順が同じ）で 3 枚以上あるときだけ。
 */
function trackOf(host: SnapshotBox): Found | null {
  const shifted = (box: SnapshotBox): boolean => Math.abs(translateX(box.style.transform)) > SLACK && across(box);
  const search = (box: SnapshotBox, level: number): Found | null => {
    const flow = box.children.filter((c) => inFlow(c) && shown(c));
    // 帯の隣にページ送りの点・スクロールバーが流れで並ぶこともあるので、ずらした帯が 1 つだけならそれを選ぶ。
    const tracks = flow.filter(shifted);
    if (tracks.length === 1) {
      const items = tracks[0]!.children.filter((c) => inFlow(c) && shown(c));
      return items.length >= 3 && ordered(items) ? { track: tracks[0]!, parent: box } : null;
    }
    // ずらした帯が無く、窓の枠そのものが札を横に並べてスクロールした帯（scrollLeft で途中の札を見せる）なら、枠を帯とみなす。
    if (level === 0 && tracks.length === 0 && across(host) && ordered(flow) && flow.some((c) => c.x + c.width <= host.x + SLACK)) return { track: host, parent: host };
    if (tracks.length > 1 || level >= MAX_WRAP) return null;
    // 見出しと帯の包みが並ぶ形（帯の包みが窓の枠のただ 1 つの子でない）も、帯へ降りられる子がただ 1 つなら降りる。
    let found: Found | null = null;
    for (const child of flow) {
      const hit = search(child, level + 1);
      if (hit === null) continue;
      if (found !== null) return null;
      found = hit;
    }
    return found;
  };
  return search(host, 0);
}

/**
 * `track` の札のうち、窓 `host` の左の外にある頭の札を、後ろの札の続きへ回した帯。回さなければ null。`parent` は帯を入れた枠で、
 * その中身の左の端が帯を置く所（窓の枠が余白を持ち、帯の包みが負の margin で張り出す形でも、帯は包みの端から並ぶ）。
 * 札の左右の判定と送りの幅は scale を外した元の箱（laidOut）で、見えていた札を置く位置は描いた箱で決める。
 */
function rotated(track: SnapshotBox, host: SnapshotBox, parent: SnapshotBox): SnapshotBox | null {
  const flow = track.children.filter((c) => inFlow(c) && shown(c));
  // 窓の左の端より左に半分以上出ている札（真ん中に寄せて見せる形で、前の札が少しだけのぞく）も回す。
  const lead = flow.filter((c) => laidOut(c).x + laidOut(c).width / 2 <= host.x + SLACK);
  // 頭から続く札だけを回す。どれも左の外（何も見えていない）なら回さない。
  if (lead.length === 0 || lead.length >= flow.length || lead.some((c, i) => c !== flow[i])) return null;
  const first = flow[lead.length]!;
  if (laidOut(first).x >= host.x + host.width - SLACK) return null;
  const tail = laidOut(lead[lead.length - 1]!);
  const gap = Math.max(0, laidOut(first).x - (tail.x + tail.width));
  const last = laidOut(flow[flow.length - 1]!);
  const dx = last.x + last.width + gap - laidOut(lead[0]!).x;
  const leadSet = new Set(lead);
  const rest = track.children.filter((c) => !leadSet.has(c));
  const children = [...rest, ...lead.map((c) => moved(c, dx, 0))];
  // 見えていた札が窓の中身の左の端から離れていれば（真ん中に寄せて見せる形）、離れた分を帯の左の余白にして、帯を中身の端に置く
  // （頭の札を回した後の帯は、ずらした分だけ左の外から始まるので、そのままだと札の前の空きが消える）。
  const start = parent.x + px(parent.style["padding-left"]) + px(parent.style["border-left-width"]);
  const inset = first.x - start;
  if (inset <= SLACK || inset >= host.width / 2) return { ...track, children };
  // 札の位置は帯の余白を含んだ絶対位置なので、余白は中身の端から札までの空き（帯の左の枠線を除く）。
  const padding = Math.max(0, inset - px(track.style["border-left-width"]));
  // 帯は窓と同じ幅で札が帯の外まで並ぶ形（Swiper）もあるので、幅は札の右の端まで取る（帯の右の端が中身の端より左でも負にしない）。
  const right = Math.max(track.x + track.width, ...children.map((c) => c.x + c.width));
  return { ...track, x: start, width: right - start, style: { ...track.style, "padding-left": `${Math.round(padding * 100) / 100}px`, transform: "none" }, children };
}

/**
 * 右へずらした帯（真ん中に寄せて見せる形の、最初の札の前の空き）は、帯を窓の左の端に戻し、ずらした分を帯の左の余白にする
 * （横の scroll は中身を左の端から並べるので、余白にしないと最初の札が左に寄る）。戻さなければ null。
 */
function offsetToPadding(track: SnapshotBox, host: SnapshotBox): SnapshotBox | null {
  const shift = translateX(track.style.transform);
  if (shift <= SLACK || shift >= host.width / 2 || Math.abs(track.x - shift - host.x) > SLACK) return null;
  const padding = px(track.style["padding-left"]) + shift;
  return { ...track, x: track.x - shift, width: track.width + shift, style: { ...track.style, "padding-left": `${Math.round(padding * 100) / 100}px`, transform: "none" } };
}

/** 木をたどって、左へずらした帯の頭の札を後ろへ回し、右へずらした帯はずらした分を左の余白にする。入力は変えず、変わった所だけ作り直した木を返す。 */
export function startAtVisibleSlide(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH) return box;
  if (hidesSideways(box)) {
    const found = trackOf(box);
    const track = found?.track;
    const next = found === null ? null : translateX(found.track.style.transform) > 0 ? offsetToPadding(found.track, box) : rotated(found.track, box, found.parent);
    if (track !== undefined && next !== null) return replace(box, track, next, depth);
  }
  let changed = false;
  const children = box.children.map((c) => {
    const v = visit(c, depth + 1);
    if (v !== c) changed = true;
    return v;
  });
  return changed ? { ...box, children } : box;
}

/** `box` の子孫の `from` を `to` に替えた木（ほかの子孫もたどる）。 */
function replace(box: SnapshotBox, from: SnapshotBox, to: SnapshotBox, depth: number): SnapshotBox {
  if (box === from) return { ...to, children: to.children.map((c) => visit(c, depth + 1)) };
  if (depth > MAX_DEPTH) return box;
  return { ...box, children: box.children.map((c) => replace(c, from, to, depth + 1)) };
}

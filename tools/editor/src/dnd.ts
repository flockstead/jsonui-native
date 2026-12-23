// ドラッグ＆ドロップの配管（ブラウザの標準のドラッグ）。運ぶもの・置く場所の判定は workspace.ts・tree.ts に置き、
// ここは DOM のイベントから読み取るだけにする。

import type { DragEvent } from "react";
import { isObject } from "./json.ts";
import { canInsert, isInside, type Drop, type Path } from "./tree.ts";
import { nearestDrop, type PartBox } from "./drop.ts";
import type { Json } from "./json.ts";
import type { DragPayload } from "./workspace.ts";

/** 運ぶものの形式。中身は DragPayload の JSON。 */
export const PART_TYPE = "application/x-jsonui-part";

/**
 * このページの印。部品を動かすドラッグに載せ、落としたときに照らし合わせる（同じオリジンの別のタブから
 * 落とされた「home の 2 番目」を、このページの同じ名前の画面の無関係な部品と取り違えないため）。
 */
const PAGE = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** 今つかんで動かしている部品（ドラッグ中は中身を読めないので、ここで覚えておく。自分の中に入れる印を出さないため）。 */
let moving: { screen: string; path: Path } | null = null;
if (typeof window !== "undefined") {
  // つかんだ部品が消えると dragend が届かないことがあるので、落としたときも忘れる。
  for (const name of ["dragend", "drop"]) window.addEventListener(name, () => (moving = null));
}

/** 運ぶものを載せる。 */
export function startDrag(event: DragEvent, payload: DragPayload): void {
  moving = payload.kind === "move" ? { screen: payload.screen, path: payload.path } : null;
  event.dataTransfer.setData(PART_TYPE, JSON.stringify(payload.kind === "move" ? { ...payload, page: PAGE } : payload));
  event.dataTransfer.effectAllowed = payload.kind === "new" ? "copy" : "move";
}

/** ドラッグ中か（中身は落とすまで読めないので、形式だけで見る）。 */
export function isPartDrag(event: DragEvent): boolean {
  return event.dataTransfer.types.includes(PART_TYPE);
}

export function parsePath(value: unknown): Path | null {
  if (!Array.isArray(value)) return null;
  const path: Array<{ slot: string; index?: number }> = [];
  for (const step of value) {
    if (!isObject(step) || typeof step.slot !== "string") return null;
    if (step.index !== undefined && (typeof step.index !== "number" || !Number.isInteger(step.index))) return null;
    path.push(step.index === undefined ? { slot: step.slot } : { slot: step.slot, index: step.index as number });
  }
  return path;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 落としたものを読む。形が違えば null（ほかのページ・ファイルから落とされたもの）。 */
export function readDrag(event: DragEvent): DragPayload | null {
  const value = parseJson(event.dataTransfer.getData(PART_TYPE));
  if (!isObject(value)) return null;
  if (value.kind === "new" && typeof value.type === "string" && value.type.length > 0) return { kind: "new", type: value.type };
  const path = parsePath(value.path);
  if (value.kind === "move" && value.page === PAGE && typeof value.screen === "string" && path !== null) return { kind: "move", screen: value.screen, path };
  return null;
}

/** 部品をドラッグで置くときの印（指している部品と、置く辺。inside は中の最後）。 */
export interface DropHint {
  path: Path;
  edge: "top" | "bottom" | "left" | "right" | "inside";
}

/**
 * 画面の表示の上で、置く場所と印。currentTarget（画面の枠）の中のどこに落としても、いちばん近い所に入れる（drop.ts）。
 * 表示の要素は data-path（部品）・data-slot と data-parent（空いているノード 1 つの置き場所）を持つ。
 * 空いているノード 1 つの置き場所（点線の枠）の上なら、そこに入れる。
 */
export function previewTarget(root: Json, event: DragEvent, screen: string): { hint: DropHint | null; target: Drop } | null {
  const frame = event.currentTarget;
  if (!(frame instanceof HTMLElement)) return null;
  return targetIn(root, frame, event.clientX, event.clientY, event.target instanceof Element ? event.target : null, screen);
}

/** 画面の枠 frame の中の (x, y)（画面の座標）に落としたときの置き場所と印。over は指している要素（点線の枠を見る）。 */
export function targetIn(root: Json, frame: HTMLElement, x: number, y: number, over: Element | null, screen: string): { hint: DropHint | null; target: Drop } | null {
  const slot = over !== null && frame.contains(over) ? over.closest("[data-slot]") : null;
  if (slot instanceof HTMLElement) {
    const parent = parsePath(parseJson(slot.dataset.parent ?? ""));
    const name = slot.dataset.slot ?? "";
    // 動かしている部品の中の置き場所には入れない。
    const inside = moving !== null && moving.screen === screen && parent !== null && isInside(parent, moving.path);
    return parent === null || inside || !canInsert(root, parent, name) ? null : { hint: null, target: { parent, slot: name, index: 0 } };
  }
  const boxes: PartBox[] = [];
  for (const element of frame.querySelectorAll("[data-path]")) {
    if (!(element instanceof HTMLElement)) continue;
    const path = parsePath(parseJson(element.dataset.path ?? ""));
    if (path === null) continue;
    const rect = element.getBoundingClientRect();
    boxes.push({ path, rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } });
  }
  const self = moving !== null && moving.screen === screen ? moving.path : null;
  const found = nearestDrop(root, boxes, x, y, self);
  return found === null ? null : { hint: found.hint, target: found.target };
}
/** 行（レイヤーの木）の上で、上から何割の所を指しているか。 */
export function rowRatio(event: DragEvent): number {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return (event.clientY - rect.top) / Math.max(1, rect.height);
}

/** 遷移をつなぐ印（部品の「＋」）を運ぶ形式。中身は {screen, path, page} の JSON。 */
export const LINK_TYPE = "application/x-jsonui-link";

/** 遷移をつなぐドラッグで運ぶもの（どの画面のどの部品から）。 */
export interface LinkPayload {
  screen: string;
  path: Path;
}

/** このページで今つかんでいる「＋」と、つかんだ所（画面の座標）。ドラッグ中は中身を読めないので、ここで覚えておく。 */
let active: (LinkPayload & { from: { x: number; y: number } }) | null = null;

/** 「＋」をつかんだ・放したときに window へ送る知らせ（線を引く部品が受ける）。 */
export const LINK_START = "jsonui-link-start";
export const LINK_END = "jsonui-link-end";

/** 部品の「＋」をつかんだとき。 */
export function startLink(event: DragEvent, payload: LinkPayload): void {
  event.dataTransfer.setData(LINK_TYPE, JSON.stringify({ ...payload, page: PAGE }));
  event.dataTransfer.effectAllowed = "link";
  const rect = (event.currentTarget as Element).getBoundingClientRect();
  active = { ...payload, from: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } };
  window.dispatchEvent(new Event(LINK_START));
}

/** 「＋」を放したとき（落とした・やめた）。 */
export function endLink(): void {
  active = null;
  window.dispatchEvent(new Event(LINK_END));
}

/** このページで今つかんでいる「＋」（ほかのタブからのドラッグ・つかんでいないときは null）。 */
export function activeLink(): (LinkPayload & { from: { x: number; y: number } }) | null {
  return active;
}

/** 遷移をつなぐドラッグ中か（中身は落とすまで読めないので、形式だけで見る）。 */
export function isLinkDrag(event: { dataTransfer: DataTransfer | null }): boolean {
  return event.dataTransfer !== null && Array.from(event.dataTransfer.types).includes(LINK_TYPE);
}

/** 落とした「＋」を読む。このページから始めたものでなければ null。 */
export function readLink(event: DragEvent): LinkPayload | null {
  const value = parseJson(event.dataTransfer.getData(LINK_TYPE));
  if (!isObject(value) || value.page !== PAGE || typeof value.screen !== "string") return null;
  const path = parsePath(value.path);
  return path === null ? null : { screen: value.screen, path };
}

/** 枠の外で部品を持っているときに、いちばん近い画面の枠へ出す印（その枠が受けて描く）。detail は {screen, hint}（null で消す）。 */
export const OUTSIDE_HINT = "jsonui-outside-hint";

export interface OutsideHint {
  screen: string;
  hint: DropHint | null;
}

/** (x, y) にいちばん近い画面の枠（data-frame）と、枠の中へ寄せた点。枠が 1 つも無ければ null。 */
export function nearestFrame(document: Document, x: number, y: number, accepts: (screen: string) => boolean = () => true): { frame: HTMLElement; screen: string; x: number; y: number } | null {
  let best: { frame: HTMLElement; screen: string; x: number; y: number; distance: number } | null = null;
  for (const frame of document.querySelectorAll("[data-frame]")) {
    // 置けない画面（下書きが無い・読めない）は飛ばして、次に近い画面にする。
    if (!(frame instanceof HTMLElement) || !accepts(frame.dataset.frame ?? "")) continue;
    const rect = frame.getBoundingClientRect();
    // 枠の中へ寄せる（縁から 1px 内側。いちばん外の並びに入るように）。
    const cx = Math.min(Math.max(x, rect.left + 1), rect.right - 1);
    const cy = Math.min(Math.max(y, rect.top + 1), rect.bottom - 1);
    const distance = Math.hypot(cx - x, cy - y);
    if (best === null || distance < best.distance) best = { frame, screen: frame.dataset.frame ?? "", x: cx, y: cy, distance };
  }
  return best === null ? null : { frame: best.frame, screen: best.screen, x: best.x, y: best.y };
}

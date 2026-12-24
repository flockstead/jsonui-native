// 一覧・グリッド・ページ送りに、画面の JSON へ直に書いた中身（`items` の配列）を、右の「内容」の欄で直す読み書き。
// 商品など、アプリが読み込む中身を並べるものは対象にしない。React に触れない。

import { dataLabel } from "./arg-labels.ts";
import { itemRouteName } from "./board.ts";
import { copyObject, escapeToken, isObject, put, type Json, type JsonObject } from "./json.ts";
import { SAMPLE_IMAGE } from "./sample-media.ts";

/** 欄で足せる数。 */
export const MAX_REPEAT_ITEMS = 50;

/** 1 件の中の欄。image は写真（template の image・video の url）、text は見える文字、alt は写真の説明（読み上げ用）、route はタップすると移る画面、other はほか（色・行き先など）に使っているもの。 */
export interface RepeatField {
  key: string;
  label: string;
  use: "image" | "text" | "alt" | "route" | "other";
}

export interface Repeat {
  fields: RepeatField[];
  rows: JsonObject[];
}

/** `items` の項目ごとに `template` を描く部品。 */
export const REPEATERS: ReadonlySet<string> = new Set(["list", "grid", "pager", "swipeCards", "row", "column"]);

/** template の中で `item.<名前>` と読んでいる名前（読む順）と、その使い道。`item` を丸ごと・奥まで読むものがあれば null。 */
function fieldsOf(template: Json): Map<string, RepeatField["use"]> | null {
  const found = new Map<string, RepeatField["use"]>();
  let plain = true;
  const visit = (value: Json, use: RepeatField["use"]): void => {
    if (typeof value === "string") {
      if (!value.includes("${")) return;
      const whole = /^\$\{\s*item\.\w+\s*\}$/.test(value);
      const here = use === "image" && !whole ? "other" : use;
      for (const match of value.matchAll(/(?<![\w.])item(?!\w)(?:\.(\w+))?(\s*[.[])?/g)) {
        if (match[1] === undefined || match[2] !== undefined) plain = false;
        else if (here !== "other" || !found.has(match[1])) found.set(match[1], here === "text" ? (found.get(match[1]) ?? here) : here);
      }
    } else if (Array.isArray(value)) for (const child of value) visit(child, "other");
    else if (isObject(value)) {
      const isMedia = value.type === "image" || value.type === "video";
      for (const [key, child] of Object.entries(value)) {
        if (key === "route" && value.type === "navigate" && itemRouteName(child) !== null) {
          visit(child as Json, "route");
          continue;
        }
        // 中の一覧の template の item は、その一覧の 1 件。
        if (key === "template" && typeof value.type === "string" && REPEATERS.has(value.type)) continue;
        if (key === "props" && isObject(child)) for (const [prop, inner] of Object.entries(child)) visit(inner as Json, isMedia && prop === "url" ? "image" : prop === "text" || prop === "title" ? "text" : isMedia && prop === "alt" ? "alt" : "other");
        else visit(child as Json, "other");
      }
    }
  };
  visit(template, "other");
  return plain ? found : null;
}

/** 直に書いた中身の並び。読み込む中身を並べるもの・欄で直せない形なら null。 */
export function repeatOf(node: JsonObject): Repeat | null {
  if (typeof node.type !== "string" || !REPEATERS.has(node.type) || !isObject(node.props) || node.template === undefined || node.template === null) return null;
  const rows = node.props.items;
  if (!Array.isArray(rows) || rows.length > MAX_REPEAT_ITEMS || !rows.every(isObject)) return null;
  const fields = fieldsOf(node.template);
  if (fields === null || fields.size === 0) return null;
  // 文字でない値（数・真偽・入れ子）は、欄で直すと型が変わるので出さない。
  if (rows.some((row) => [...fields.keys()].some((key) => row[key] !== undefined && row[key] !== null && typeof row[key] !== "string"))) return null;
  return { fields: [...fields].map(([key, use]) => ({ key, use, label: dataLabel(key) })), rows: rows as JsonObject[] };
}

export function withItemText(repeat: Repeat, index: number, key: string, text: string): JsonObject {
  return {
    items: repeat.rows.map((row, i) => {
      if (i !== index) return row;
      const next = copyObject(row);
      put(next, key, text);
      return next;
    }),
  };
}

/** 1 件を最後に足す（写真はまだ選んでいない形、見える文字は仮の文字、色・行き先などは前の件と同じ）。いっぱいなら null。 */
export function addRepeatItem(repeat: Repeat): JsonObject | null {
  if (repeat.rows.length >= MAX_REPEAT_ITEMS) return null;
  const row: JsonObject = {};
  const last = repeat.rows.at(-1);
  for (const { key, use, label } of repeat.fields) {
    if (use !== "other") put(row, key, use === "route" || use === "alt" ? "" : use === "image" ? SAMPLE_IMAGE : `${label} ${repeat.rows.length + 1}`);
    else if (last?.[key] !== undefined) put(row, key, last[key] as Json);
  }
  // 行を見分ける id がほかの行にあれば、重ならない値で足す。
  if (repeat.rows.some((existing) => typeof existing.id === "string") && repeat.fields.every(({ key, use }) => key !== "id" || use === "other")) {
    const used = new Set(repeat.rows.map((existing) => existing.id));
    let n = repeat.rows.length + 1;
    while (used.has(`item${n}`)) n++;
    put(row, "id", `item${n}`);
  }
  return { items: [...repeat.rows, row] };
}

export function removeRepeatItem(repeat: Repeat, index: number): JsonObject {
  return { items: repeat.rows.filter((_, i) => i !== index) };
}

/** 1 つ前と入れ替える。先頭なら null。 */
export function raiseRepeatItem(repeat: Repeat, index: number): JsonObject | null {
  const row = repeat.rows[index];
  const before = repeat.rows[index - 1];
  if (row === undefined || before === undefined) return null;
  return { items: repeat.rows.map((existing, i) => (i === index - 1 ? row : i === index ? before : existing)) };
}

/**
 * 1 件ごとにタップすると移る画面を選べるようにする（template にタップの動きを足し、どの件もまだ選んでいない形にする）。
 * 写真だけのものは、読み上げで何の写真か分かるように、説明の欄も足す。
 * もうタップの動きがあるもの・template がコンポーネントのもの（コンポーネントの動きと重なる）は null。
 */
export function withItemRoutes(node: JsonObject): JsonObject | null {
  const repeat = repeatOf(node);
  const template = node.template;
  if (repeat === null || !isObject(template) || (template.onTap !== undefined && template.onTap !== null)) return null;
  if (typeof template.type !== "string" || template.type.startsWith("@") || repeat.fields.some((field) => field.use === "route" || field.key === "route")) return null;
  // もう行き先を持つ行は、その値を残す。
  if (repeat.rows.some((row) => row.route !== undefined && row.route !== null && typeof row.route !== "string")) return null;
  const next = copyObject(node);
  const props = isObject(template.props) ? template.props : {};
  const describes = template.type === "image" && (props.alt === undefined || props.alt === null) && (props.accessibilityLabel === undefined || props.accessibilityLabel === null) && repeat.rows.every((row) => row.alt === undefined);
  put(next, "props", { ...(node.props as JsonObject), items: repeat.rows.map((row) => ({ ...row, ...(describes ? { alt: "" } : {}), route: row.route ?? "" })) });
  put(next, "template", { ...template, ...(describes ? { props: { ...props, alt: "${item.alt}" } } : {}), onTap: { type: "navigate", route: "${item.route}", presentation: "push" } });
  return next;
}

/** 直に書いた中身のうち、タップすると画面を移る写真なのに、説明の欄が空のものの場所（一覧の部品の JSON Pointer。写真 1 枚に 1 つ）。 */
export function unnamedPhotos(document: Json | null): string[] {
  const found: string[] = [];
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > 128) return;
    if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
    if (!isObject(value)) return;
    const repeat = repeatOf(value);
    const alt = repeat?.fields.find((field) => field.use === "alt")?.key;
    if (repeat !== null && alt !== undefined && isObject(value.template) && value.template.type === "image" && (Array.isArray(value.template.onTap) ? value.template.onTap.length > 0 : isObject(value.template.onTap))) {
      for (const row of repeat.rows) if (typeof row[alt] !== "string" || row[alt].trim() === "") found.push(at);
    }
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
  };
  if (document !== null) visit(document, "", 0);
  return found;
}

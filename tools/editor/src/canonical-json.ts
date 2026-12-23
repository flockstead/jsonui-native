// 正規化した JSON（両実装の JsonValue.canonicalJson と同じ）。キーを UTF-16 の順に並べ、空白なし。数は最短の表記
// （JS の Number#toString と同じ規則。-0 は 0、有限でない数は null）。文字は `"`・`\`・改行・復帰・タブと、そのほかの
// 制御文字（\u00XX）だけをエスケープする。React に触れない。

import { isObject, type Json } from "./json.ts";

function quote(s: string): string {
  let out = '"';
  for (const c of s) {
    const code = c.codePointAt(0) as number;
    if (c === '"') out += '\\"';
    else if (c === "\\") out += "\\\\";
    else if (c === "\n") out += "\\n";
    else if (c === "\r") out += "\\r";
    else if (c === "\t") out += "\\t";
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += c;
  }
  return `${out}"`;
}

/** 数の最短の表記（両実装の JsonNumberFormat.canonical）。 */
export function canonicalNumber(n: number): string {
  if (!Number.isFinite(n)) return "null";
  return Object.is(n, -0) ? "0" : String(n);
}

export function canonicalJson(value: Json): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return canonicalNumber(value);
  if (typeof value === "string") return quote(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    const keys = Object.keys(value).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${keys.map((k) => `${quote(k)}:${canonicalJson(value[k] as Json)}`).join(",")}}`;
  }
  return "null";
}

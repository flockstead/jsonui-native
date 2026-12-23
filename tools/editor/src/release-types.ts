// 公開の前の検査のうち、知らない部品・アクションの type を見つける純粋な関数（#1068）。
//
// - 部品: ノードの type が、組み込み（能力表 schema/capabilities.json の components）にも、アプリが登録したカスタムコンポーネント
//   （options.components）にも無い。ライブラリは知らない type をアプリの登録で描き、無ければ報告して読み飛ばす（仕様 13.3 節）ので、
//   綴り違い（"buton"）は両 OS で何も描かれない。`@component/` は画面の部品なので見ない（パースが確かめる）。
// - アクション: アクションの type が、組み込み（能力表の actions）にも、アプリが受けるアクション（options.actions）にも無い。
//   ライブラリは知らない type をアプリのハンドラに渡し、受けなければ actionNotHandled を報告して飛ばす（仕様 1.3 節）。
//
// 能力表はスキーマから作る（schema/tools/gen_capabilities.py）。React に触れない。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";

export interface TypeIssue {
  path: string;
  kind: "component" | "action";
  message: string;
}

/** 組み込みの部品の type。 */
export const BUILTIN_COMPONENTS: ReadonlySet<string> = new Set((capabilities.components as Array<{ type: string }>).map((c) => c.type));
/** 組み込みのアクションの type。 */
export const BUILTIN_ACTIONS: ReadonlySet<string> = new Set((capabilities.actions as Array<{ type: string }>).map((a) => a.type));

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;
/** アクション列を値に持つキー（`onTap` などのイベント）。 */
const EVENT_KEY = /^on[A-Z]/;
/** アクションの中で、アクション列を値に持つキー（イベントの名前の形でないもの）。 */
const NESTED_LISTS = new Set(["then", "else", "do", "finally"]);
/** 値をそのまま持つキー（中に `onSale` のような名前があってもアクションではない）。 */
const DATA_KEYS = new Set(["value", "args", "params", "request", "body", "result", "items"]);
/**
 * ノードの中で、ノードを値に持つキー（children のほかの差し込み口。list の template・empty など）。
 * スキーマの nodeRules の \`$ref: node\` と同じ（テストが突き合わせる）。transition・appear なども type を持つが部品ではない。
 */
export const NODE_SLOTS: ReadonlySet<string> = new Set([
  "template",
  "empty",
  "sectionHeader",
  "header",
  "footer",
  "leftOverlay",
  "rightOverlay",
  "content",
  "loading",
  "error",
]);

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** 編集の距離（綴り違いの候補を出すため。短い名前だけなので素直に数える）。 */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j] ?? 0;
      row[j] = Math.min(keep + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length] ?? 0;
}

/** 綴り違いの候補（編集の距離が 2 以下でいちばん近い名前）を「（x の書き間違い？）」で返す。無ければ空。 */
export function suggestion(name: string, known: ReadonlySet<string>): string {
  let best: string | null = null;
  let bestDistance = 3;
  for (const candidate of [...known].sort()) {
    const d = distance(name.toLowerCase(), candidate.toLowerCase());
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best ? `（${best} の書き間違い？）` : "";
}

/** 木をたどるときに呼ぶ関数。node はノード（type を持つ部品）、action はアクション（type を持つもの）。 */
export interface DocumentVisitor {
  node?: (node: Readonly<Record<string, Json>>, path: string) => void;
  action?: (action: Readonly<Record<string, Json>>, path: string) => void;
}

/**
 * 画面ドキュメント（か骨格）のノードとアクションをたどる。ノードは body・children・差し込み口（NODE_SLOTS）・components の body、
 * アクションはイベント（`on` + 大文字）・then/else/do/finally・画面の actions。値・引数・リクエストのデータ・state・data の中は見ない。
 */
export function walkDocument(document: Json, visitor: DocumentVisitor): void {
  const visitActions = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visitActions(item, `${path}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    if (typeof value.type === "string") visitor.action?.(value, path);
    for (const [key, child] of Object.entries(value)) {
      if (EVENT_KEY.test(key) || NESTED_LISTS.has(key)) visitActions(child as Json, `${path}/${pointerKey(key)}`, depth + 1);
      // alert のボタンの onTap など、アクションの中の項目のイベント（値・引数・リクエストのデータは見ない）。
      else if (Array.isArray(child) && !DATA_KEYS.has(key)) child.forEach((item, i) => visitOther(item as Json, `${path}/${pointerKey(key)}/${i}`, depth + 2));
    }
  };

  const visitNode = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH || !isObject(value)) return;
    if (typeof value.type === "string") visitor.node?.(value, path);
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${pointerKey(key)}`;
      if (key === "children" && Array.isArray(child)) child.forEach((item, i) => visitNode(item as Json, `${at}/${i}`, depth + 2));
      else if (EVENT_KEY.test(key)) visitActions(child as Json, at, depth + 1);
      else if (key === "data" || key === "visible" || key === "type" || key === "props") continue;
      else if (NODE_SLOTS.has(key)) visitNode(child as Json, at, depth + 1);
      // menu・swipeActions の項目、transition・appear など。イベントのキーだけを拾う。
      else visitOther(child as Json, at, depth + 1);
    }
  };

  // ノード・アクションの場所でない所（menu・swipeActions の項目、navigation のボタンなど）は、イベントのキーだけを拾う。
  const visitOther = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visitOther(item, `${path}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    for (const [key, child] of Object.entries(value)) {
      const at = `${path}/${pointerKey(key)}`;
      if (EVENT_KEY.test(key)) visitActions(child as Json, at, depth + 1);
      else if (!DATA_KEYS.has(key)) visitOther(child as Json, at, depth + 1);
    }
  };

  if (!isObject(document)) return;
  // body の無い、ノード 1 つの画面（スキーマのルートの 2 つ目の形）。
  if (document.body === undefined && typeof document.type === "string") {
    visitNode(document, "", 0);
    return;
  }
  for (const [key, child] of Object.entries(document)) {
    const at = `/${pointerKey(key)}`;
    if (key === "body") visitNode(child as Json, at, 1);
    else if (key === "components" && isObject(child)) {
      for (const [name, def] of Object.entries(child)) {
        if (isObject(def)) visitNode(def.body as Json, `${at}/${pointerKey(name)}/body`, 3);
      }
    } else if (key === "actions" && isObject(child)) {
      for (const [name, list] of Object.entries(child)) visitActions(list as Json, `${at}/${pointerKey(name)}`, 2);
    } else if (key === "state" || key === "data") continue;
    else visitOther(child as Json, at, 1);
  }
}

/**
 * 画面ドキュメント（か骨格）の中の知らない部品・アクションの type を返す。
 * components・actions はアプリが登録したものの名前。渡さない（null）と、組み込みでないものを全部知らせる。
 */
export function checkTypes(
  document: Json,
  appComponents: ReadonlySet<string> | null = null,
  appActions: ReadonlySet<string> | null = null,
): TypeIssue[] {
  const out: TypeIssue[] = [];
  walkDocument(document, {
    action: (value, path) => {
      const type = value.type as string;
      if (BUILTIN_ACTIONS.has(type) || appActions?.has(type)) return;
      const where = appActions ? "アプリが受けるアクション（--actions）" : "アプリが受けるアクション（--actions で渡す）";
      out.push({
        path: `${path}/type`,
        kind: "action",
        message: `アクションの type「${type}」は組み込みにも${where}にも無い${suggestion(type, BUILTIN_ACTIONS)}。アプリが受けなければ何もしない（アプリの処理は custom と name で書く）`,
      });
    },
    node: (value, path) => {
      const type = value.type as string;
      if (type.startsWith("@component/") || BUILTIN_COMPONENTS.has(type) || appComponents?.has(type)) return;
      const where = appComponents ? "アプリの部品（--components）" : "アプリの部品（--components で渡す）";
      out.push({
        path: `${path}/type`,
        kind: "component",
        message: `部品の type「${type}」は組み込みにも${where}にも無い${suggestion(type, BUILTIN_COMPONENTS)}。アプリが登録していなければ描かれない`,
      });
    },
  });
  return out;
}

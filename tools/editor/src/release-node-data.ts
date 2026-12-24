// ノードに書いた data（仕様 11.1 節）は、そのノードの子孫からだけ見える。名前は画面のどこかにあるが、読む所からは見えない式
// （そのノード自身の props・イベント、隣のノード、navigation など）はいつも null になる。
import { isObject, type Json, type JsonObject } from "./json.ts";
import { NODE_SLOTS } from "./release-types.ts";

/**
 * path（JSON Pointer）の式から、ノードに書いた data の name が見えうるか。部品（components）と名前付きのアクション（actions）の
 * 中は、使う所で見えるものが変わるので、いつも見えうるとみなす（誤検出を避ける）。
 */
export function nodeDataMayBeVisible(document: Json, path: string, name: string): boolean {
  if (!isObject(document)) return false;
  const [, ...keys] = path.split("/");
  const single = isSingleNode(document);
  if (!single && (keys[0] === "components" || keys[0] === "actions")) return true;
  if (!single && keys[0] !== "body") return false;
  const rest = single ? keys : keys.slice(1);
  let node: Json | undefined = single ? document : document.body;
  // navigate の onResult は、開いた画面が閉じてから画面の範囲で走る（1.5 節）。書いた所のノードの data は見えない。
  if (runsOnResult(node, rest)) return false;
  for (let i = 0; i < rest.length; i++) {
    if (!isObject(node)) return false;
    const key = rest[i] as string;
    let child: Json | undefined;
    if (key === "children" && Array.isArray(node.children)) child = node.children[Number(rest[++i])];
    else if (NODE_SLOTS.has(key)) child = node[key];
    // ここから先はノード自身の props・イベント・data など。
    else return false;
    if (isObject(node.data) && Object.hasOwn(node.data, name)) return true;
    node = child;
  }
  return false;
}

/** ノード 1 つだけの画面（`body` を書かず、ルートがノードそのもの）か。このときルートの data は画面でなくノードの data。 */
export function isSingleNode(document: JsonObject): boolean {
  return document.body === undefined && typeof document.type === "string";
}

/** 値（アクションではない）が入るキー。この下にある `navigate`・`onResult` は、ただのデータ。 */
const VALUE_KEYS: ReadonlySet<string> = new Set(["props", "args", "params", "request", "value", "result", "data"]);

/** keys の道が `navigate` アクションの `onResult` の中を通るか。 */
function runsOnResult(root: Json | undefined, keys: readonly string[]): boolean {
  let at = root;
  for (const key of keys) {
    if (Array.isArray(at)) {
      at = at[Number(key)];
      continue;
    }
    if (!isObject(at) || VALUE_KEYS.has(key)) return false;
    if (key === "onResult" && at.type === "navigate") return true;
    at = at[key];
  }
  return false;
}

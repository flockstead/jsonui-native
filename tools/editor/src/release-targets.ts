// 公開の前の検査のうち、アクションと async が名前で指す先（データソース・ノードの id）が画面に無いものを見つける純粋な関数
// （release-check.ts から呼ぶ）。React・D1 に触れない。
//
// 名前で指す先が無いと、両 OS で黙って何もしない（報告は実行のときに流れるだけ）:
// - `reload`・`loadMore` の `source`、`async` の `source` が、画面のどの `data`（画面の `data` とノードに書いた `data`）にも無い。
//   `loadMore` の先のデータソースに `paging` が無い（続きを読まない。11.2 節）。
// - `focus` の `id` に当たる `textField` が無い。`scrollTo` の `target` に当たる `scroll`・`list`・`grid` が無い。
//   `swipeCard` の `target` に当たる `swipeCards` が無い（id はあるが部品が違うときもそう知らせる）。
// 決めきれないもの（式で書いた名前・id、式で書いた id のノード、束を渡さずに束の部品を使う画面の id）は見ない。
// ノードの data は子孫からしか見えない（11.1 節）が、ここでは画面のどこかにその名前があれば通す（誤検出を避ける）。

import { isObject, type Json } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface TargetIssue {
  path: string;
  message: string;
}

const PREFIX = "@component/";

/** 画面（と使う束の部品）にある、データソースの名前と、id → 部品の type。 */
interface Found {
  sources: Map<string, Json>;
  ids: Map<string, Set<string>>;
  /** 式で書いた id のノードがある（どの id か決めきれない）。 */
  dynamicIds: boolean;
  /** 中身の分からない部品（束を渡さずに使う束の部品）がある。 */
  unknownParts: boolean;
}

function addSources(data: Json | undefined, out: Found): void {
  if (!isObject(data)) return;
  for (const [name, source] of Object.entries(data)) if (!out.sources.has(name)) out.sources.set(name, source as Json);
}

function scan(document: Json, own: Json | undefined, library: Json | null, out: Found): void {
  if (isObject(document)) addSources(document.data, out);
  walkDocument(document, {
    node: (node) => {
      addSources(node.data, out);
      if (typeof node.id === "string") {
        if (node.id.includes("${")) out.dynamicIds = true;
        else if (typeof node.type === "string") {
          let types = out.ids.get(node.id);
          if (types === undefined) out.ids.set(node.id, (types = new Set()));
          types.add(node.type);
        }
      }
      if (typeof node.type === "string" && node.type.startsWith(PREFIX)) {
        const name = node.type.slice(PREFIX.length);
        const inOwn = isObject(own) && Object.hasOwn(own, name);
        if (!inOwn && !(isObject(library) && isObject(library.components) && Object.hasOwn(library.components, name))) out.unknownParts = true;
      }
    },
  });
}

const literal = (value: Json | undefined): string | null => (typeof value === "string" && value !== "" && !value.includes("${") ? value : null);

/** 画面ドキュメントの中の、名前で指す先の無い reload・loadMore・async・focus・scrollTo・swipeCard を返す。 */
export function checkTargets(document: Json, library: Json | null = null): TargetIssue[] {
  if (!isObject(document)) return [];
  const found: Found = { sources: new Map(), ids: new Map(), dynamicIds: false, unknownParts: false };
  scan(document, document.components, library, found);
  // 束の部品の中のノード（id・data）も画面に描かれる。
  if (isObject(library)) scan({ components: library.components ?? null }, library.components, library, found);
  const issues: TargetIssue[] = [];
  const knowIds = !found.dynamicIds && !found.unknownParts;

  const source = (name: string, path: string, what: string): Json | undefined => {
    const declared = found.sources.get(name);
    if (declared === undefined && !found.unknownParts) issues.push({ path, message: `${what}の source ${name} という名前のデータソースが画面に無い（何もしない）` });
    return declared;
  };
  const target = (id: string, path: string, what: string, types: readonly string[]): void => {
    if (!knowIds) return;
    const have = found.ids.get(id);
    if (have !== undefined && types.some((t) => have.has(t))) return;
    const wanted = types.join("・");
    const other = have === undefined ? `id が ${id} のノードが無い` : `id が ${id} のノードは ${[...have].sort().join("・")} で ${wanted} でない`;
    issues.push({ path, message: `${what}の先の ${wanted} が無い：${other}（何もしない）` });
  };

  walkDocument(document, {
    node: (node, path) => {
      if (node.type !== "async") return;
      const name = literal(node.source);
      if (name !== null) source(name, `${path}/source`, "async ");
    },
    action: (action, path) => {
      switch (action.type) {
        case "reload":
        case "loadMore": {
          const name = literal(action.source);
          if (name === null) return;
          const declared = source(name, `${path}/source`, `${action.type} `);
          if (action.type === "loadMore" && isObject(declared) && (declared.paging === undefined || declared.paging === null)) {
            issues.push({ path: `${path}/source`, message: `loadMore の先のデータソース ${name} に paging が無い（続きを読まない）` });
          }
          return;
        }
        case "focus": {
          const id = literal(action.id);
          if (id !== null) target(id, `${path}/id`, "focus ", ["textField"]);
          return;
        }
        case "scrollTo": {
          const id = literal(action.target);
          if (id !== null) target(id, `${path}/target`, "scrollTo ", ["scroll", "list", "grid"]);
          return;
        }
        case "swipeCard": {
          const id = literal(action.target);
          if (id !== null) target(id, `${path}/target`, "swipeCard ", ["swipeCards"]);
          return;
        }
      }
    },
  });
  return issues;
}

// 公開の前の検査のうち、組み込みの部品の props・組み込みのアクションに書いた知らないキーを見つける純粋な関数（release-check.ts から呼ぶ）。
//
// ライブラリは知らないキーを報告せずに読み飛ばす（仕様 17 節。新しいサーバの JSON を古いアプリで描くため）。そのため、`button` の
// `title` を `label` と書く・`navigate` の `params` を `parms` と書くような綴り違いは、両 OS で黙って効かない。
// - 部品: 組み込みの部品の props のキーが、その部品だけの props（能力表 schema/capabilities.json の components）にも、どの部品にも
//   書ける props（スキーマの $defs.props）にも無い。アプリのカスタムコンポーネント・`@component/` の部品は見ない。
// - ノード: 組み込みの部品のノード直下のキーが、どのノードにも書けるキー（スキーマの $defs.node）にも、その部品の差し込み口
//   （$defs.nodeRules の list の template・async の source など）にも無い（children を chidren と書くなど）。イベント on* は両実装が読む名前（NODE_EVENTS）と比べる（onTapp など）。
// - アクション: 組み込みのアクションのキーが、type とそのアクションのパラメータ（能力表の actions）に無い。アプリのアクションは見ない。
// 後から足した props・パラメータ（能力表の additions）も知っているキーに数える。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import schema from "../../../schema/sdui.schema.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { suggestion, walkDocument } from "./release-types.ts";

export interface KeyIssue {
  path: string;
  message: string;
}

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** どの部品にも書ける props のキー。 */
const COMMON_PROPS = new Set(Object.keys((schema as { $defs: { props: { properties: Record<string, unknown> } } }).$defs.props.properties));
/** 部品の type → その部品だけの props のキー。 */
const COMPONENT_PROPS = new Map<string, Set<string>>();
for (const c of capabilities.components as Array<{ type: string; props: string[] }>) COMPONENT_PROPS.set(c.type, new Set(c.props));
/** アクションの type → 書けるキー（type を含む）。 */
const ACTION_KEYS = new Map<string, Set<string>>();
for (const a of capabilities.actions as Array<{ type: string; params: string[] }>) ACTION_KEYS.set(a.type, new Set(["type", ...a.params]));
for (const added of capabilities.additions as Array<{ component?: string; prop?: string; action?: string; param?: string }>) {
  if (added.component !== undefined && added.prop !== undefined) {
    if (added.component === "*") COMMON_PROPS.add(added.prop);
    else COMPONENT_PROPS.get(added.component)?.add(added.prop);
  }
  if (added.action !== undefined && added.param !== undefined) ACTION_KEYS.get(added.action)?.add(added.param);
}

type NodeRule = { if?: { properties?: { type?: { const?: string; enum?: string[] } } }; then?: { properties?: Record<string, unknown> } };
/** どのノードにも書けるキー（スキーマの $defs.node。イベント on* は NODE_EVENTS で見る）。 */
const COMMON_NODE_KEYS = new Set(Object.keys((schema as { $defs: { node: { properties: Record<string, unknown> } } }).$defs.node.properties));
/** 部品の type → そのノードだけに書けるキー（スキーマの $defs.nodeRules。list の template・async の source など）。 */
const NODE_KEYS = new Map<string, Set<string>>();
// スキーマの JSON の中の形（$defs.nodeRules.allOf）は、このリポジトリの schema/sdui.schema.json で決まっている。
for (const rule of (schema as unknown as { $defs: { nodeRules: { allOf: NodeRule[] } } }).$defs.nodeRules.allOf) {
  const type = rule.if?.properties?.type;
  const keys = Object.keys(rule.then?.properties ?? {});
  for (const name of type?.const !== undefined ? [type.const] : (type?.enum ?? [])) {
    const set = NODE_KEYS.get(name) ?? new Set<string>();
    for (const key of keys) set.add(key);
    NODE_KEYS.set(name, set);
  }
}
/** `list` の `reorder` のキー（仕様 14.1 節）。 */
const REORDER_KEYS: ReadonlySet<string> = new Set(["bind", "locale"]);
const EVENT_KEY = /^on[A-Z]/;
/**
 * 両実装がノードから読むイベントの名前（仕様 schema-v1 の各節。スキーマは ^on[A-Z] で受けるだけなので綴り違いを止めない）。
 * 結果を受ける onSuccess・onFailure・onResult はアクションのキー、onCancel は検索欄（navigation.search）のキーで、ノードには書かない。
 */
export const NODE_EVENTS: ReadonlySet<string> = new Set([
  "onTap", "onLongPress", "onAppear", "onDisappear", "onChange", "onSubmit", "onBlur", "onRefresh", "onEndReached", "onStartReached", "onReorder",
  "onExpire", "onDismiss", "onLink", "onPinTap", "onRowTap", "onSwipeLeft", "onSwipeRight",
]);

/** 画面ドキュメント（か骨格）の中の、組み込みの部品・アクションに書いた知らないキーを返す。 */
export function checkKeys(document: Json): KeyIssue[] {
  const issues: KeyIssue[] = [];
  walkDocument(document, {
    node: (node, path) => {
      const own = typeof node.type === "string" ? COMPONENT_PROPS.get(node.type) : undefined;
      if (own === undefined) return;
      // ノード直下のキー（children を chidren と書くなど）。部品ごとの差し込み口はスキーマの nodeRules から引く。
      const nodeKeys = new Set([...COMMON_NODE_KEYS, ...(NODE_KEYS.get(node.type as string) ?? [])]);
      for (const key of Object.keys(node)) {
        if (nodeKeys.has(key) || NODE_EVENTS.has(key)) continue;
        if (EVENT_KEY.test(key)) {
          issues.push({ path: `${path}/${pointerKey(key)}`, message: `${node.type as string} のノードに知らないイベント ${key} がある（両 OS で走らない）${suggestion(key, NODE_EVENTS)}` });
          continue;
        }
        issues.push({ path: `${path}/${pointerKey(key)}`, message: `${node.type as string} のノードに知らないキー ${key} がある（両 OS で読み飛ばす）${suggestion(key, nodeKeys)}` });
      }
      if (!isObject(node.props)) return;
      const known = new Set([...own, ...COMMON_PROPS]);
      for (const key of Object.keys(node.props)) {
        if (known.has(key)) continue;
        issues.push({ path: `${path}/props/${pointerKey(key)}`, message: `${node.type as string} の props に知らないキー ${key} がある（両 OS で読み飛ばす）${suggestion(key, known)}` });
      }
      if (node.type === "list" && isObject(node.props.reorder)) {
        for (const key of Object.keys(node.props.reorder)) {
          if (REORDER_KEYS.has(key)) continue;
          issues.push({ path: `${path}/props/reorder/${pointerKey(key)}`, message: `list の reorder に知らないキー ${key} がある（両 OS で報告して読み飛ばす）${suggestion(key, REORDER_KEYS)}` });
        }
      }
    },
    action: (action, path) => {
      const known = typeof action.type === "string" ? ACTION_KEYS.get(action.type) : undefined;
      if (known === undefined) return;
      for (const key of Object.keys(action)) {
        if (known.has(key)) continue;
        issues.push({ path: `${path}/${pointerKey(key)}`, message: `${action.type as string} に知らないキー ${key} がある（両 OS で読み飛ばす）${suggestion(key, known)}` });
      }
    },
  });
  return issues;
}

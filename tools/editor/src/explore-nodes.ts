// 画面の状態をたどる検査（explore.ts）の部品：木のノードの集め方と、ノードの data（仕様 11.1 節）の見え方。React に触れない。

import { existingKey } from "./json-keys.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { ExploreNode } from "./explore-runs.ts";
import type { DataDeclaration, ScreenNode } from "./screen-doc.ts";

const MAX_TREE_DEPTH = 512;
const define = (o: JsonObject, key: string, value: Json) => Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });

/** async が描くスロット（両実装の SduiAsyncPhase.of。仕様 14.2 節）。 */
export function asyncPhase(published: Json | undefined): string {
  if (!isObject(published)) return "loading";
  const hasValue = published.value !== undefined && published.value !== null;
  switch (published.status) {
    case "success":
      return "content";
    case "idle":
    case "loading":
      return hasValue ? "content" : "loading";
    case "error":
      return hasValue ? "content" : "error";
    default:
      return "loading";
  }
}

/** データソースの読み込む前の値（`data.<名前>` で読める形）。 */
export function idleData(declared: DataDeclaration): Json {
  const idle: JsonObject = { status: "idle", value: declared.initial, error: null };
  return declared.paging ? { ...idle, loadingMore: false, hasMore: false, moreError: null } : idle;
}

/** data の name を value にした写し（正規等価なキーがあればそのキーに書く）。 */
export function setData(data: JsonObject, name: string, value: Json): JsonObject {
  const out = { ...data };
  define(out, existingKey(out, name) ?? name, value);
  return out;
}

/**
 * 道の i 番目のノードから見える data。先祖のノードの data はたどらないので、読み込む前の値で画面の data に重ねる（読んでも「無い」に
 * ならず、同じ名前の画面の data は隠れる）。先祖に data が無ければ null（画面の data のまま）。
 */
export function dataVisibleAt(entry: ExploreNode, i: number, screen: Json | undefined): Json | null {
  const layers = entry.nodeData[i] as ReadonlyMap<string, Json>;
  return layers.size === 0 ? null : overlayData(screen, layers);
}

/** 画面の data に、ノードの data（外側から順の名前と値）を重ねる（11.1 節）。 */
export function overlayData(screen: Json | undefined, layers: Iterable<readonly [string, Json]>): JsonObject {
  const out: JsonObject = isObject(screen) ? { ...screen } : {};
  for (const [name, value] of layers) {
    // 正規等価な外側のキーを外してから入れる（綴りは内側のものにする）。
    const hidden = existingKey(out, name);
    if (hidden !== null) delete out[hidden];
    define(out, name, value);
  }
  return out;
}

/**
 * 画面の木のノードを、木の順（自分 → children → スロット）に集める。provided は given.data に値を書いた、画面の data に無い名前
 * （ノードの data をその値で描く。重ねて隠さない）。
 */
export function collect(root: ScreenNode, provided: ReadonlySet<string>): ExploreNode[] {
  const out: ExploreNode[] = [];
  const visit = (node: ScreenNode, location: string, ancestors: ScreenNode[], locations: string[], via: boolean[], slots: Array<string | null>, data: Array<ReadonlyMap<string, Json>>, depth: number) => {
    if (depth > MAX_TREE_DEPTH) return;
    const path = [...ancestors, node];
    const locs = [...locations, location];
    const own = node.nodeData.filter(([name]) => !provided.has(name));
    // 自分の data は子孫からだけ見える（11.1 節）。
    const inner = own.length === 0 ? (data[data.length - 1] as ReadonlyMap<string, Json>) : new Map([...(data[data.length - 1] as ReadonlyMap<string, Json>), ...own.map(([name, d]) => [name, idleData(d)] as const)]);
    const parts = location.split(".");
    const id = node.id;
    const uses = path.slice(0, -1).filter((n) => n.componentArgs !== null && n.id !== null).map((n) => n.id as string);
    out.push({
      node,
      location,
      path,
      locations: locs,
      viaTemplate: via,
      slotKeys: slots,
      nodeData: data,
      inTemplate: via.some(Boolean),
      templateDepth: parts.filter((p) => p === "template").length,
      inSectionHeader: parts.includes("sectionHeader"),
      scopedId: id === null || uses.length === 0 ? null : [...uses, id].join("/"),
    });
    node.children.forEach((child, i) => visit(child, `${location}.children.${i}`, path, locs, [...via, false], [...slots, null], [...data, inner], depth + 1));
    for (const [key, slot] of node.slots) visit(slot, `${location}.${key}`, path, locs, [...via, key === "template" || key === "sectionHeader"], [...slots, key], [...data, inner], depth + 1);
  };
  visit(root, "body", [], [], [false], [null], [new Map()], 0);
  return out;
}

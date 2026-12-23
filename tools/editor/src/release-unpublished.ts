// 公開する画面の遷移のうち、公開した後のアプリに無い画面へ移るもの（まだ一度も公開していない、かつ一緒に公開しない画面）を見つける。
// 入口のバナーだけ公開して、行き先の LP を公開し忘れると、押しても何も開かない（どの画面へ移るかは JSON にしか無いので、
// 公開する前に人が気づきにくい）。React・通信に触れない純粋な関数。

import { scanNavigations } from "./board.ts";
import type { Json, JsonObject } from "./json.ts";
import { navigationOrigins } from "./navigation.ts";

export interface UnpublishedTarget {
  /** 遷移を持つ画面（公開するもの）。 */
  screen: string;
  /** 行き先の画面（公開した後も配信に無い）。 */
  route: string;
  /** 遷移を持つ部品（「◆ promoBanner「冬のセール」」「ボタン「見る」」など）。 */
  origin: string;
  /** unpublished: 配信にあるがまだ公開していない。missing: 配信に無い名前（コンポーネントの引数で渡した行き先だけ。ふつうの navigate は公開の前の検査が知らせる）。 */
  kind: "unpublished" | "missing";
}

/**
 * screens: 公開する画面の名前と下書き。live: 公開した後に配信にある画面（今公開中のものと、一緒に公開するもの）。
 * known（配信にある画面）にあって live に無い行き先を返す。配信に名前ごと無い行き先は、公開の前の検査（release-check.ts）が
 * ふつうの navigate しか見ないので、コンポーネントの引数で渡した行き先（入口のバナーなど）だけを missing として返す。同じ画面・行き先・部品は 1 つ。
 */
export function unpublishedTargets(
  screens: ReadonlyArray<{ name: string; draft: Json | null }>,
  live: ReadonlySet<string>,
  known: ReadonlySet<string>,
  library: JsonObject | null = null,
): UnpublishedTarget[] {
  const found: UnpublishedTarget[] = [];
  const seen = new Set<string>();
  for (const { name, draft } of screens) {
    if (draft === null) continue;
    const missing = scanNavigations(draft, library).navigations.filter((n) => n.route !== name && !live.has(n.route) && (known.has(n.route) || n.via === "args"));
    if (missing.length === 0) continue;
    const origins = navigationOrigins(draft, missing.map((n) => n.path));
    missing.forEach((n, i) => {
      const origin = origins[i]?.label ?? n.path;
      const key = `${name}\u0000${n.route}\u0000${origin}`;
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ screen: name, route: n.route, origin, kind: known.has(n.route) ? "unpublished" : "missing" });
    });
  }
  return found;
}

/** 知らせの文。where は知らせを出す所（まとめて公開の窓か、1 画面の公開の欄か）、labelOf は画面の呼び名。 */
export function unpublishedText(target: UnpublishedTarget, where: "release" | "single" = "release", labelOf: (name: string) => string = (name) => name): string {
  const route = labelOf(target.route);
  if (target.kind === "missing") return `${target.origin} は、無い画面「${route}」へ移る（押しても開かない）。行き先を直す`;
  const fix = where === "release" ? `上の一覧で「${route}」にもチェックを入れる` : `先に「${route}」を公開するか、上の帯の「まとめて公開」で一緒に公開する`;
  return `${target.origin} は、まだ公開していない画面「${route}」へ移る（押しても開かない）。${fix}`;
}

/** 公開した画面を知らせる（ほかの欄が「まだ公開していない」の知らせを取り直す）。 */
export const PUBLISHED_EVENT = "jsonui-published";

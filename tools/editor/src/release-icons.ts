// 公開の前の検査のうち、組み込みにもアプリにも無いアイコンの名前を見つける純粋な関数（release-check.ts から呼ぶ）。
//
// 組み込みにもアプリにも無い名前は、端末では何も描かずに大きさぶん空け、報告するだけ（仕様 13.5 節）。スキーマは名前の形しか見ず、
// 絵（見本の描画）でも黙って空くので、SF Symbols の名前（`chevron.right`）を書いても誰も気づかない。式でない文字の名前を、
// 組み込みの名前（schema/icons.json。塗りつぶし版は末尾に `.fill`）とアプリの能力宣言の `icons` に比べて知らせる。
// 見る所：icon のノードの props.name、button・icon の menu の項目と、一覧の行の swipeActions の項目の icon、画面のバーの
// navigation.actions・leadingActions の icon、骨格のタブの icon・selectedIcon、table のセル（配列の行・オブジェクトの行の、見た目付きのセルの icon）。アプリの部品（カスタムコンポーネント）の props は見ない。

import { BAR_BUTTON_KEYS } from "./screen-bar.ts";
import icons from "../../../schema/icons.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface IconIssue {
  path: string;
  message: string;
}

/** 組み込みのアイコンの名前（塗りつぶし版を含む）。 */
export const BUILTIN_ICONS: ReadonlySet<string> = new Set(Object.keys(icons.icons).flatMap((name) => [name, `${name}.fill`]));

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** 名前を語に分ける（`chevron.right`・`chevronForward` → chevron・right / chevron・forward）。 */
const words = (name: string): string[] =>
  name
    .replace(/\.fill$/, "")
    .split(/[.\-_\s]+|(?=[A-Z])/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length >= 3);

/** 語を分け合う組み込みの名前（多くて 5 つ）。 */
function nearIcons(name: string): string[] {
  const mine = new Set(words(name));
  if (mine.size === 0) return [];
  return Object.keys(icons.icons)
    .filter((candidate) => words(candidate).some((w) => mine.has(w)))
    .slice(0, 5);
}

/**
 * 名前が式のとき、分かれ道が返す文字の定数（`?`・`:`・`??` のすぐ後ろ）。`${on ? 'star.fill' : 'star'}` の 2 つを名前として調べる
 * 。比べる相手の文字（`item.id == 'x'`）は名前ではないので拾わない。
 * 文字のすぐ後ろが分かれ道の終わり（`:`・`)`・`}`・式の終わり）のときだけ名前とみなす。`on ? ' / ' + state.x : ''` の ` / ` は
 * つなぐ式の頭で、名前ではない。
 */
const BRANCH_LITERAL = /(?:\?\??|:)\s*(['"])([^'"]*)\1(?=\s*(?:[:)}]|$))/g;

function check(name: Json | undefined, path: string, appIcons: ReadonlySet<string> | null, issues: IconIssue[]): void {
  if (typeof name !== "string" || name.length === 0) return;
  if (name.includes("${")) {
    for (const m of name.matchAll(BRANCH_LITERAL)) {
      const literal = m[2] ?? "";
      if (literal.length > 0 && !literal.includes("${")) check(literal, path, appIcons, issues);
    }
    return;
  }
  if (BUILTIN_ICONS.has(name) || appIcons?.has(name) === true) return;
  const near = nearIcons(name);
  const hint = near.length > 0 ? `（近い名前: ${near.join("・")}）` : "";
  const app = appIcons === null ? "アプリが登録した名前なら、能力宣言の icons に書く" : "能力宣言の icons にも無い";
  issues.push({ path, message: `アイコンの名前 ${name} は組み込み（schema/icons.json）に無い${hint}。端末では何も描かない。${app}` });
}

/** menu・swipeActions の項目の icon。 */
function checkItems(items: Json | undefined, path: string, appIcons: ReadonlySet<string> | null, issues: IconIssue[]): void {
  if (!Array.isArray(items)) return;
  items.forEach((item, i) => {
    if (isObject(item)) check(item.icon, `${path}/${i}/icon`, appIcons, issues);
  });
}

/** table の行のセルの icon。配列の行は位置で、オブジェクトの行は列の key のパスで引いたセルだけを見る（端末と同じ読み方）。式の行は見ない。 */
function checkTableRows(props: Record<string, Json>, path: string, appIcons: ReadonlySet<string> | null, issues: IconIssue[]): void {
  const rows = props.rows;
  if (!Array.isArray(rows)) return;
  const keys = (Array.isArray(props.columns) ? props.columns : []).map((c) =>
    isObject(c) && typeof c.key === "string" && c.key !== "" ? c.key.split(".") : undefined,
  );
  rows.forEach((row, i) => {
    if (Array.isArray(row)) {
      row.forEach((cell, j) => {
        if (isObject(cell)) check(cell.icon, `${path}/${i}/${j}/icon`, appIcons, issues);
      });
      return;
    }
    if (!isObject(row)) return;
    for (const key of keys) {
      if (key === undefined) continue;
      let cell: Json | undefined = row;
      for (const segment of key) cell = Array.isArray(cell) ? cell[Number(segment)] : isObject(cell) ? cell[segment] : undefined;
      if (isObject(cell)) check(cell.icon, `${path}/${i}/${key.map(pointerKey).join("/")}/icon`, appIcons, issues);
    }
  });
}

/**
 * 画面ドキュメント（か部品の束）の中の、知らないアイコンの名前を返す。
 * appIcons はアプリの能力宣言の icons（宣言が無い・icons を書いていないなら null）。
 */
export function checkIcons(document: Json, appIcons: ReadonlySet<string> | null): IconIssue[] {
  const issues: IconIssue[] = [];
  walkDocument(document, {
    node: (node, path) => {
      if (node.type === "icon" && isObject(node.props)) check(node.props.name, `${path}/props/name`, appIcons, issues);
      if (node.type === "table" && isObject(node.props)) checkTableRows(node.props, `${path}/props/rows`, appIcons, issues);
      checkItems(node.menu, `${path}/menu`, appIcons, issues);
      if (isObject(node.swipeActions)) {
        checkItems(node.swipeActions.leading, `${path}/swipeActions/leading`, appIcons, issues);
        checkItems(node.swipeActions.trailing, `${path}/swipeActions/trailing`, appIcons, issues);
      }
    },
  });
  if (isObject(document) && isObject(document.navigation)) {
    for (const key of BAR_BUTTON_KEYS) checkItems(document.navigation[key], `/navigation/${key}`, appIcons, issues);
  }
  return issues;
}

/** 骨格（app）のタブの icon・selectedIcon。画像（iconImage）だけで icon の無いタブも知らせる。 */
export function checkAppIcons(app: Json, appIcons: ReadonlySet<string> | null): IconIssue[] {
  const issues: IconIssue[] = [];
  if (!isObject(app) || !Array.isArray(app.tabs)) return issues;
  app.tabs.forEach((tab, i) => {
    if (!isObject(tab)) return;
    for (const key of ["icon", "selectedIcon"]) check(tab[key], `/tabs/${i}/${pointerKey(key)}`, appIcons, issues);
    if (isObject(tab.iconImage) && (tab.icon === undefined || tab.icon === null)) {
      issues.push({ path: `/tabs/${i}/iconImage`, message: "icon も書く。画像を読み込むまで・読み込めないときと、iconImage を知らない前の版のアプリは icon の絵で描くので、無いと何も出ない" });
    }
  });
  return issues;
}

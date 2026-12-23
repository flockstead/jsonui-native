import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { scanNavigations } from "../src/board.ts";
import { BUILTIN_TYPES } from "../src/catalog.ts";
import { SCREEN_NAME } from "../src/hosting-client.ts";
import type { Json } from "../src/json.ts";
import { themeColors } from "../src/theme.ts";
import { createValidator } from "../src/validate.ts";

// エディタの見本（samples/<アプリ>/<画面名>.json）。ファイル名が画面名で、遷移の行き先は同じアプリの画面に限る。
const repo = join(import.meta.dirname, "..", "..", "..");
const samples = join(import.meta.dirname, "..", "samples");
const schema = JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json;
const validate = createValidator(schema);

const apps = readdirSync(samples, { withFileTypes: true }).filter((entry) => entry.isDirectory());

test("見本のアプリがある", () => {
  assert.ok(apps.length > 0);
});

for (const app of apps) {
  const dir = join(samples, app.name);
  const names = readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length));
  const documents = new Map(names.map((name) => [name, JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as Json]));

  test(`${app.name}: 画面名が保存できる名前で、どれもスキーマに通る`, () => {
    assert.ok(names.length > 0);
    for (const [name, document] of documents) {
      assert.match(name, SCREEN_NAME);
      assert.deepEqual(validate(document), [], name);
    }
  });

  // アプリの骨格（samples/<アプリ>.app.json。配信の /v1/admin/apps/<アプリ> に置くもの）。下のタブの最初の画面にはタブから来られる。
  const skeleton = readOptionalJson(join(samples, `${app.name}.app.json`));
  const tabRoutes = ((skeleton as { tabs?: { route?: string }[] } | undefined)?.tabs ?? []).map((tab) => tab.route ?? "");

  if (skeleton !== undefined) {
    test(`${app.name}: 骨格がスキーマに通り、タブの最初の画面がどれも同じアプリの画面`, () => {
      const ajv = new Ajv2020({ allErrors: true, strict: false });
      ajv.addSchema(schema as object);
      const check = ajv.getSchema(`${(schema as { $id: string }).$id}#/$defs/app`);
      assert.ok(check !== undefined);
      assert.equal(check(skeleton), true, JSON.stringify(check.errors));
      assert.ok(tabRoutes.length > 0);
      for (const route of tabRoutes) assert.ok(documents.has(route), `タブの ${route} の画面が無い`);
      // URL から開く画面（links。仕様 18.2 節）も同じアプリの画面で、root で開くのはタブの最初の画面。
      for (const link of (skeleton as { links?: { pattern: string; route: string; presentation?: string }[] }).links ?? []) {
        assert.ok(documents.has(link.route), `links の ${link.pattern} → ${link.route} の画面が無い`);
        if (link.presentation === "root") assert.ok(tabRoutes.includes(link.route), `links の ${link.pattern} の root の ${link.route} がタブの最初の画面でない`);
      }
    });
  }

  // 部品の束（samples/<アプリ>.components.json。配信の /v1/components/<アプリ> に置くもの）。束の部品の中の遷移も数える。
  const library = readOptionalJson(join(samples, `${app.name}.components.json`));

  if (library !== undefined) {
    test(`${app.name}: 部品の束がスキーマに通る`, () => {
      const ajv = new Ajv2020({ allErrors: true, strict: false });
      ajv.addSchema(schema as object);
      const check = ajv.getSchema(`${(schema as { $id: string }).$id}#/$defs/componentLibrary`);
      assert.ok(check !== undefined);
      assert.equal(check(library), true, JSON.stringify(check.errors));
    });
  }

  test(`${app.name}: 遷移の行き先がすべて同じアプリの画面で、どの画面にもどこかから来られる`, () => {
    // 骨格の無いアプリは、最初の画面（スクショのテスト・見本のアプリと同じく <アプリ>-home か表のもの）から始まる。
    const reached = new Set<string>(skeleton === undefined ? [STACK_ROOTS[app.name] ?? `${app.name}-home`] : tabRoutes);
    for (const [name, document] of [...documents, ...(library === undefined ? [] : [[`${app.name}.components.json`, library] as const])]) {
      const scan = scanNavigations(document);
      assert.deepEqual(scan.dynamic, [], `${name} に行き先の決まらない遷移がある`);
      for (const navigation of scan.navigations) {
        assert.ok(documents.has(navigation.route), `${name} → ${navigation.route} の画面が無い`);
        reached.add(navigation.route);
      }
    }
    for (const name of names) assert.ok(reached.has(name), `${name} へ来る遷移が無い`);
  });

  test(`${app.name}: visible がノードの直下にあり、root の行き先がタブの最初の画面で、アイコンがどれも組み込みにある`, () => {
    for (const [name, document] of documents) {
      walk(document, (node) => {
        const props = node.props as Record<string, Json> | undefined;
        assert.ok(props === undefined || !("visible" in props), `${name}: props の中に visible がある（ノードの直下に書く）`);
        const icon = node.type === "icon" ? props?.name : undefined;
        if (typeof icon === "string" && !icon.includes("${")) assert.ok(icons.has(icon.replace(/\.fill$/, "")), `${name}: アイコン ${icon} が無い`);
        if (node.type === "navigate" && node.presentation === "root" && tabRoutes.length > 0) {
          assert.ok(tabRoutes.includes(node.route as string), `${name}: root の ${String(node.route)} がタブの最初の画面でない`);
        }
      });
    }
    for (const tab of (skeleton as { tabs?: { icon?: string; selectedIcon?: string }[] } | undefined)?.tabs ?? []) {
      for (const icon of [tab.icon, tab.selectedIcon]) if (icon !== undefined) assert.ok(icons.has(icon.replace(/\.fill$/, "")), `タブのアイコン ${icon} が無い`);
    }
  });
}

/** 骨格の無いアプリの最初の画面（Android の STACK_ROOTS・iOS の stackRoots と同じ）。表に無ければ <アプリ>-home。 */
const STACK_ROOTS: Record<string, string> = {
};

const icons = new Set(Object.keys((JSON.parse(readFileSync(join(repo, "schema", "icons.json"), "utf8")) as { icons: object }).icons));

/** JSON の中のオブジェクトをすべて訪れる。 */
function walk(value: Json, visit: (node: Record<string, Json>) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, visit);
  } else if (value !== null && typeof value === "object") {
    visit(value as Record<string, Json>);
    for (const item of Object.values(value)) walk(item as Json, visit);
  }
}

function readOptionalJson(file: string): Json | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Json;
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return undefined;
    throw error;
  }
}

// 見本のアプリのテーマ（samples/<アプリ>.theme.json。配信の /v1/admin/theme に置くもの）。テーマの無いアプリは、カタログのテーマ
// （配信の既定のテーマ `/v1/theme`）で描く。
for (const app of apps) {
  const own = readOptionalJson(join(samples, `${app.name}.theme.json`));
  const theme = own ?? (JSON.parse(readFileSync(join(samples, "catalog.theme.json"), "utf8")) as Json);
  test(`${app.name}: テーマがスキーマに通り、画面の @color/… がどれもテーマにある`, () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    ajv.addSchema(schema as object);
    const check = ajv.getSchema(`${(schema as { $id: string }).$id}#/$defs/theme`);
    assert.ok(check !== undefined);
    assert.equal(check(theme), true, JSON.stringify(check.errors));
    const colors = new Set(Object.keys((theme as { colors?: object }).colors ?? {}));
    const used = new Set<string>();
    for (const name of readdirSync(join(samples, app.name)).filter((n) => n.endsWith(".json"))) {
      // 書き方の見本の文字（\"@color/brand\"）は色として使っていないので数えない。
      for (const match of readFileSync(join(samples, app.name, name), "utf8").matchAll(/"@color\/([^"\\]+)"/g)) used.add(match[1] as string);
    }
    if (own !== undefined) assert.ok(used.size > 0);
    for (const name of used) assert.ok(colors.has(name), `@color/${name} がテーマに無い`);
    // 配信のテーマは 1 つ（/v1/theme）で、自分のテーマの無い見本のアプリも同じテーマの色を使う。
    // 使っていない色は、どの見本のアプリの画面・骨格でも使っていないものだけを落とす。
    const usedAnywhere = new Set(used);
    for (const other of apps) {
      const files = readdirSync(join(samples, other.name)).filter((n) => n.endsWith(".json")).map((n) => join(samples, other.name, n));
      const skeleton = join(samples, `${other.name}.app.json`);
      for (const path of [...files, ...(readOptionalJson(skeleton) === undefined ? [] : [skeleton])]) {
        for (const match of readFileSync(path, "utf8").matchAll(/"@color\/([^"]+)"/g)) usedAnywhere.add(match[1] as string);
      }
    }
    for (const name of colors) assert.ok(usedAnywhere.has(name), `テーマの ${name} をどの画面も使っていない`);
    // どの色もライト・ダークの両方で読める（読めない色はアプリが既定の色で描く）。
    for (const scheme of ["light", "dark"] as const) assert.equal(themeColors(theme, scheme).size, colors.size, scheme);
  });
}

/** ノード（`type` を持つオブジェクト）と、アクション列の中のアクションの type を集める（アクションの位置の見分けは board.ts と同じ考え）。 */
function collectTypes(document: Json): { nodes: Set<string>; actions: Set<string> } {
  const nodes = new Set<string>();
  const actions = new Set<string>();
  const action = (value: Json | undefined): void => {
    if (Array.isArray(value)) return value.forEach(action);
    if (value === null || typeof value !== "object") return;
    const object = value as Record<string, Json>;
    if (typeof object.type !== "string") {
      action(object.do);
      action(object.finally);
      return;
    }
    actions.add(object.type);
    for (const key of ["then", "else", "onSuccess", "onFailure"]) action(object[key]);
    if (Array.isArray(object.buttons)) for (const b of object.buttons) if (b && typeof b === "object" && !Array.isArray(b)) action((b as Record<string, Json>).onTap);
  };
  const node = (value: Json | undefined): void => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return;
    const object = value as Record<string, Json>;
    if (typeof object.type !== "string") return;
    nodes.add(object.type);
    for (const [key, child] of Object.entries(object)) {
      if (/^on[A-Z]/.test(key)) action(child);
      else if (key === "children" && Array.isArray(child)) child.forEach(node);
      else if (["template", "empty", "content", "loading", "error"].includes(key)) node(child);
    }
  };
  if (document && typeof document === "object" && !Array.isArray(document)) {
    const root = document as Record<string, Json>;
    node(root.body);
    if (root.actions && typeof root.actions === "object" && !Array.isArray(root.actions)) Object.values(root.actions).forEach(action);
    // 上のバーのボタン（navigation.actions）の onTap も数える。
    const navigation = root.navigation;
    if (navigation && typeof navigation === "object" && !Array.isArray(navigation)) {
      const items = (navigation as Record<string, Json>).actions;
      if (Array.isArray(items)) for (const item of items) if (item && typeof item === "object" && !Array.isArray(item)) action((item as Record<string, Json>).onTap);
    }
  }
  return { nodes, actions };
}

test("catalog: 組み込みの部品とアクションを、どれもどこかの画面で使っている", () => {
  const dir = join(samples, "catalog");
  const nodes = new Set<string>();
  const actions = new Set<string>();
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const found = collectTypes(JSON.parse(readFileSync(join(dir, name), "utf8")) as Json);
    found.nodes.forEach((t) => nodes.add(t));
    found.actions.forEach((t) => actions.add(t));
  }
  const missingNodes = BUILTIN_TYPES.filter((t) => !nodes.has(t));
  assert.deepEqual(missingNodes, [], "使っていない部品");
  // アクションの種類はスキーマの action の if/then から読む（スキーマに足したら、見本にも足す）。
  const defs = (schema as { $defs: { action: { allOf: Array<{ if: { properties: { type: { const: string } } } }> } } }).$defs;
  const builtinActions = defs.action.allOf.map((rule) => rule.if.properties.type.const);
  assert.ok(builtinActions.length > 0);
  assert.deepEqual(builtinActions.filter((t) => !actions.has(t)), [], "使っていないアクション");
});


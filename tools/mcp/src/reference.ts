// 画面を組む AI が読む、sdui-json-native の部品・アクション・関数・仕様・見本の参照。MCP に触らない純粋な部分。
// 中身はリポジトリの正本（能力表 schema/capabilities.json・JSON Schema・仕様 docs/spec・エディタの部品の一覧とテンプレ・
// 見本 tools/editor/samples）から毎回組み立て、ここに部品の説明を写して持たない（写すと正本とずれる）。

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_PROPS, NODE_SLOTS, PART_GROUPS, STYLE_PROPS, isBuiltin, partInfo } from "../../editor/src/catalog.ts";
import type { Json, JsonObject } from "../../editor/src/json.ts";
import { TEMPLATES } from "../../editor/src/templates.ts";
import { fail, ok, type Result } from "../../editor/src/result.ts";

/** リポジトリの直下。 */
export const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

/** 読める仕様のファイル（docs/spec の中の名前 → パス）。 */
export const SPEC_FILES = ["schema-v1", "screen-tests", "screen-loading", "screen-explore"] as const;
export type SpecFile = (typeof SPEC_FILES)[number];

/** 1 つの節の本文の上限（文字）。これより長い節は切って、続きを小さい節で読ませる。 */
export const MAX_SECTION_CHARS = 40_000;

/** 見本 1 つを返す上限（詰めた JSON の文字）。超えるものは pointer で一部を読ませる（客が結果を切らない大きさ）。 */
export const MAX_EXAMPLE_CHARS = 50_000;

// ---- 正本の読み込み ----

interface Capabilities {
  functions: Array<{ name: string; minArgs: number; maxArgs: number | null; since: string; example?: Json }>;
  components: Array<{ type: string; props: string[]; since: string }>;
  actions: Array<{ type: string; params: string[]; example: Json; since: string }>;
  enums: Array<{ component?: string; action?: string; prop?: string; param?: string; values: Json[] }>;
  additions: Array<{ navigation?: string; component?: string; action?: string; prop?: string; param?: string; since: string; example?: Json; older?: string }>;
}

export interface ReferenceSources {
  capabilities: Capabilities;
  schema: JsonObject;
  /** 仕様のファイル名 → 本文。 */
  specs: Record<SpecFile, string>;
  /** 見本の置き場（tools/editor/samples）と画面のテストの置き場（tools/editor/screen-tests）。 */
  samplesDir: string;
  testsDir: string;
  /** データの契約の見本（examples/shared/data-contract.json）。 */
  contractPath: string;
}

let cached: ReferenceSources | null = null;

/** リポジトリから正本を読む（サーバの間は一度だけ。正本を変えたらサーバを立ち上げ直す）。 */
export function repoSources(): ReferenceSources {
  if (cached !== null) return cached;
  const read = (...parts: string[]): string => readFileSync(join(REPO_ROOT, ...parts), "utf8");
  cached = {
    capabilities: JSON.parse(read("schema", "capabilities.json")) as Capabilities,
    schema: JSON.parse(read("schema", "sdui.schema.json")) as JsonObject,
    specs: Object.fromEntries(SPEC_FILES.map((file) => [file, read("docs", "spec", `${file}.md`)])) as Record<SpecFile, string>,
    samplesDir: join(REPO_ROOT, "tools", "editor", "samples"),
    testsDir: join(REPO_ROOT, "tools", "editor", "screen-tests"),
    contractPath: join(REPO_ROOT, "examples", "shared", "data-contract.json"),
  };
  return cached;
}

// ---- 仕様の節 ----

export interface SpecSection {
  /** 節の番号（「13.1」）。番号の無い見出しは見出しの文字。 */
  id: string;
  title: string;
  level: number;
  /** 本文の行の範囲（見出しの行から、次の同じか上の段の見出しの前まで）。 */
  start: number;
  end: number;
}

/** 仕様の見出しを並べる。コードの囲みの中の # は見出しにしない。 */
export function specSections(text: string): SpecSection[] {
  const lines = text.split("\n");
  const sections: SpecSection[] = [];
  // 開いた囲みの記号（``` か ~~~）。同じ記号の行で閉じる。
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1];
    if (mark !== undefined && (fence === null || fence === mark)) {
      fence = fence === null ? mark : null;
      return;
    }
    if (fence !== null) return;
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    if (match === null) return;
    const title = (match[2] ?? "").trim();
    const number = /^(\d+(?:\.\d+)*)\.?\s/.exec(title)?.[1];
    sections.push({ id: number ?? title, title, level: (match[1] ?? "#").length, start: index, end: lines.length });
  });
  sections.forEach((section, i) => {
    const next = sections.slice(i + 1).find((s) => s.level <= section.level);
    if (next !== undefined) section.end = next.start;
  });
  return sections;
}

/** 探すときの形にそろえる（NFKC・大文字小文字を区別しない。ロケールに依らない）。 */
function fold(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

export type SpecRead = Result<
  | { file: SpecFile; sections: Array<{ id: string; title: string; level: number }> }
  | { file: SpecFile; id: string; title: string; text: string; truncated: boolean; subsections: Array<{ id: string; title: string }> }
>;

/** 仕様の節を読む。section が無ければ見出しの一覧。番号が合う節、無ければ見出しに言葉を含む最初の節。 */
export function readSpec(sources: ReferenceSources, file: SpecFile, section: string | undefined): SpecRead {
  const text = sources.specs[file];
  const sections = specSections(text);
  if (section === undefined || section.trim() === "") {
    return ok({ file, sections: sections.map(({ id, title, level }) => ({ id, title, level })) });
  }
  const wanted = fold(section.trim().replace(/\.$/, ""));
  const found = sections.find((s) => fold(s.id) === wanted) ?? sections.find((s) => fold(s.title).includes(wanted));
  if (found === undefined) return fail(`${file} に「${section}」の節が無い（section を省くと見出しの一覧）`);
  const body = text.split("\n").slice(found.start, found.end).join("\n");
  const truncated = body.length > MAX_SECTION_CHARS;
  // 切るときは行の切れ目で切る（絵文字・語の途中で切らない）。
  const lineEnd = body.lastIndexOf("\n", MAX_SECTION_CHARS);
  const cut = !truncated ? body.length : lineEnd > 0 ? lineEnd : MAX_SECTION_CHARS;
  const subsections = sections.filter((s) => s.start > found.start && s.start < found.end && s.level === found.level + 1).map(({ id, title }) => ({ id, title }));
  return ok({ file, id: found.id, title: found.title, text: body.slice(0, cut), truncated, subsections });
}

/** 仕様の表の 1 行。 */
// interface でなく type にする（interface は添字のシグネチャを持たないので Json に入らない）。
export type SpecRow = {
  section: string;
  /** 表の見出しの行。 */
  header: string;
  row: string;
};

/**
 * 仕様（schema-v1）の表で、1 つ目の欄が `name`（関数なら `name(…)`）の行を集める。sectionPrefixes の節の中だけを見る
 * （`toggle` は部品と関数の両方にあるので、部品は 13・14 節、関数は 5.4 節に絞る）。
 */
export function specRows(sources: ReferenceSources, name: string, sectionPrefixes: readonly string[]): SpecRow[] {
  const text = sources.specs["schema-v1"];
  const lines = text.split("\n");
  const sections = specSections(text);
  const rows: SpecRow[] = [];
  let header: string | null = null;
  lines.forEach((line, index) => {
    if (!line.startsWith("|")) {
      header = null;
      return;
    }
    if (header === null) {
      header = line;
      return;
    }
    // 区切りの行（|---|・|:--:| など）。
    if (/^\|[\s:|-]+$/.test(line)) return;
    // 1 つ目の欄には名前がいくつか並ぶことがある（`lowercase(s)` / `uppercase(s)`、`copy`・`haptic`・…）。
    const first = line.split("|")[1] ?? "";
    const keys = [...first.matchAll(/`([^`(]+)/g)].map((m) => m[1]?.trim());
    if (!keys.includes(name)) return;
    // 行が入っている節のうち、番号の付いた一番深い節（番号の無い #### の中の行は、その上の番号で絞る）。
    const section = sections.filter((s) => s.start <= index && index < s.end && /^\d/.test(s.id)).at(-1);
    if (section === undefined || !sectionPrefixes.some((p) => section.id === p || section.id.startsWith(`${p}.`))) return;
    rows.push({ section: section.id, header, row: line });
  });
  return rows;
}

/** 見出しに `name` を書いた節（「14.3 `pager`」など）。 */
function specSectionsNaming(sources: ReferenceSources, name: string): Array<{ id: string; title: string }> {
  return specSections(sources.specs["schema-v1"])
    .filter((s) => s.title.includes(`\`${name}\``))
    .map(({ id, title }) => ({ id, title }));
}

// ---- 見本 ----

/** 見本の 1 組（アプリ 1 つ）。 */
export interface ExampleSet {
  name: string;
  /** 骨格・テーマ・部品の束があれば、read_sdui_example で読む名前。 */
  app: string | null;
  theme: string | null;
  components: string | null;
  screens: string[];
  tests: string[];
}

/** 見本の組を並べる。 */
export function exampleSets(sources: ReferenceSources): ExampleSet[] {
  const files = new Set(readdirSync(sources.samplesDir));
  const dirs = [...files].filter((name) => statSync(join(sources.samplesDir, name)).isDirectory()).sort();
  return dirs.map((name) => {
    const screens = jsonNames(join(sources.samplesDir, name));
    const testsDir = join(sources.testsDir, name);
    let tests: string[] = [];
    try {
      tests = jsonNames(testsDir).map((t) => `tests/${name}/${t}`);
    } catch (e) {
      // テストの無い組（フォルダが無い）だけを空にする。ほかの失敗は投げる。
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const has = (suffix: string): string | null => (files.has(`${name}.${suffix}.json`) ? `${name}.${suffix}` : null);
    return { name, app: has("app"), theme: has("theme"), components: has("components"), screens: screens.map((s) => `${name}/${s}`), tests };
  });
}

/** データの契約の見本（名前 contract）の当てる request と説明。 */
export function contractSummary(sources: ReferenceSources): { name: string; responses: Array<{ match: Json; description: string }> } {
  const contract = JSON.parse(readFileSync(sources.contractPath, "utf8")) as { responses?: Array<{ match?: Json; description?: unknown }> };
  return {
    name: "contract",
    responses: (contract.responses ?? []).map((r) => ({ match: r.match ?? null, description: typeof r.description === "string" ? r.description : "" })),
  };
}

function jsonNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

/** 読める見本の名前 → ファイルのパス。名前は exampleSets が出したものと、データの契約の見本 `contract` だけ（パスを組み立てさせない）。 */
export function examplePaths(sources: ReferenceSources): Map<string, string> {
  const paths = new Map<string, string>();
  for (const set of exampleSets(sources)) {
    for (const name of [set.app, set.theme, set.components]) if (name !== null) paths.set(name, join(sources.samplesDir, `${name}.json`));
    for (const screen of set.screens) paths.set(screen, join(sources.samplesDir, `${screen}.json`));
    for (const test of set.tests) paths.set(test, join(sources.testsDir, `${test.slice("tests/".length)}.json`));
  }
  paths.set("contract", sources.contractPath);
  return paths;
}

export type ExampleRead = Result<{ name: string; pointer: string; json: Json; note?: string }>;

/**
 * 見本を 1 つ読む。pointer（JSON Pointer。/body/children/0 など）を渡すとその部分だけ。
 * 大きすぎるときは、上の段のキー（配列なら数）を添えて断り、pointer で分けて読ませる。
 */
export function readExample(sources: ReferenceSources, name: string, pointer = ""): ExampleRead {
  const path = examplePaths(sources).get(name.trim());
  if (path === undefined) return fail(`見本「${name}」は無い（list_sdui_examples の名前を使う）`);
  let whole: Json;
  try {
    whole = JSON.parse(readFileSync(path, "utf8")) as Json;
  } catch (e) {
    return fail(`見本「${name}」を読めない: ${e instanceof Error ? e.message : String(e)}`);
  }
  const json = atPointer(whole, pointer);
  if (json === undefined) return fail(`見本「${name}」に ${pointer} は無い`);
  const size = JSON.stringify(json).length;
  if (size > MAX_EXAMPLE_CHARS) {
    const parts = Array.isArray(json) ? `要素 ${json.length} 個（${pointer}/0 から）` : json !== null && typeof json === "object" ? `キー ${Object.keys(json).join("・")}` : "";
    return fail(`見本「${name}」${pointer === "" ? "" : ` の ${pointer}`}は大きい（${size} 文字）。pointer で一部を読む: ${parts}`);
  }
  const note = testsNote(sources, name.trim());
  return ok({ name: name.trim(), pointer, json, ...(note === null ? {} : { note }) });
}

/**
 * 画面のテストの見本を回すのに要るもの。見本のテストはデータの契約の見本から始まる（無いと data を読む画面のテストが落ちる）。
 * 部品の束のある組は束も渡す。テストでないものは null。
 */
export function testsNote(sources: ReferenceSources, name: string): string | null {
  const match = /^tests\/([^/]+)\//.exec(name);
  if (match === null) return null;
  const set = exampleSets(sources).find((s) => s.name === match[1]);
  const library = set?.components ?? null;
  return `このテストは run_sdui_screen_tests に data としてデータの契約の見本（read_sdui_example の contract）を${library === null ? "" : `、componentLibrary として ${library} を`}渡して回す（渡さないと data を読む画面のテストが落ちる）。`;
}

/** JSON Pointer（RFC 6901）で引く。無ければ undefined。 */
export function atPointer(value: Json, pointer: string): Json | undefined {
  if (pointer === "") return value;
  if (!pointer.startsWith("/")) return undefined;
  let current: Json | undefined = value;
  for (const raw of pointer.slice(1).split("/")) {
    const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(current)) current = /^(0|[1-9]\d*)$/.test(key) ? current[Number(key)] : undefined;
    else if (current !== null && typeof current === "object") current = Object.hasOwn(current, key) ? current[key] : undefined;
    else return undefined;
    if (current === undefined) return undefined;
  }
  return current;
}

/** 部品・アクションの type → それを使う見本の画面の名前。 */
interface Usage {
  components: Map<string, string[]>;
  actions: Map<string, string[]>;
}

const usageCache = new WeakMap<ReferenceSources, Usage>();

function usage(sources: ReferenceSources): Usage {
  const cachedUsage = usageCache.get(sources);
  if (cachedUsage !== undefined) return cachedUsage;
  const componentTypes = new Set(sources.capabilities.components.map((c) => c.type));
  const actionTypes = new Set(sources.capabilities.actions.map((a) => a.type));
  const result: Usage = { components: new Map(), actions: new Map() };
  for (const set of exampleSets(sources)) {
    for (const screen of set.screens) {
      const document = readScreen(sources, screen);
      if (document === null) continue;
      const seen = new Set<string>();
      walk(document, (object) => {
        const type = object.type;
        if (typeof type !== "string" || seen.has(type)) return;
        const map = componentTypes.has(type) ? result.components : actionTypes.has(type) ? result.actions : null;
        if (map === null) return;
        seen.add(type);
        map.set(type, [...(map.get(type) ?? []), screen]);
      });
    }
  }
  usageCache.set(sources, result);
  return result;
}

/** 見本の画面を読む。読めない画面は飛ばす（1 つ壊れていても、ほかの部品の説明は返す）。 */
function readScreen(sources: ReferenceSources, screen: string): Json | null {
  try {
    return JSON.parse(readFileSync(join(sources.samplesDir, `${screen}.json`), "utf8")) as Json;
  } catch (e) {
    console.error(`sdui-mcp: 見本 ${screen} を読めない`, e);
    return null;
  }
}

/** 文書の順（前から・深さ優先）にオブジェクトをたどる。 */
function walk(value: Json, visit: (object: JsonObject) => void): void {
  const stack: Json[] = [value];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    if (Array.isArray(item)) stack.push(...[...item].reverse());
    else if (item !== null && typeof item === "object") {
      visit(item);
      stack.push(...Object.values(item).reverse());
    }
  }
}

/** 見本の中で type の部品を最初に使った所を、深さを抑えて切り出す（子は 2 段まで、それより下は数だけ）。 */
function snippetOf(sources: ReferenceSources, screens: readonly string[], type: string): { screen: string; node: Json } | null {
  for (const screen of catalogFirst(screens, type).slice(0, 5)) {
    const document = readScreen(sources, screen);
    if (document === null) continue;
    let found: JsonObject | null = null;
    walk(document, (object) => {
      if (found === null && object.type === type) found = object;
    });
    if (found !== null) return { screen, node: pruneNode(found, 2) };
  }
  return null;
}

/** 子の部品を持つキー（children と、list の template などのスロット）。 */
const CHILD_KEYS: ReadonlySet<string> = new Set(["children", ...Object.values(NODE_SLOTS).flat()]);

/**
 * 部品カタログ（1 画面 1 部品の見本）を先に並べる。その部品の名前の画面（qrCode なら catalog/catalog-qr-code）を一番先にする。
 */
function catalogFirst(screens: readonly string[], type: string): string[] {
  const own = `catalog/catalog-${type.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
  const rank = (screen: string): number => (screen === own ? 0 : screen.startsWith(`${own}-`) ? 1 : screen.startsWith("catalog/") ? 2 : 3);
  return [...screens].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * 部品の木を depth 段まで残す。props・アクションはそのまま残し（写してもスキーマに合う形のまま）、それより下の子は
 * children を [] に、スロットを消して、省いた数を omittedChildren に書く。子の並びは 6 個まで。
 */
function pruneNode(node: JsonObject, depth: number): JsonObject {
  const result: JsonObject = {};
  let omitted = 0;
  for (const [key, value] of Object.entries(node)) {
    if (!CHILD_KEYS.has(key)) {
      result[key] = value;
      continue;
    }
    const children = Array.isArray(value) ? value : [value];
    const nodes = children.filter((c): c is JsonObject => c !== null && typeof c === "object" && !Array.isArray(c));
    if (depth <= 0) {
      omitted += nodes.length;
      if (key === "children") result[key] = [];
      continue;
    }
    const kept = nodes.slice(0, 6).map((c) => pruneNode(c, depth - 1));
    omitted += nodes.length - kept.length;
    result[key] = Array.isArray(value) ? kept : (kept[0] ?? value);
  }
  if (omitted > 0) result.omittedChildren = omitted;
  return result;
}

// ---- 一覧と詳しい説明 ----

export interface Overview {
  components: Array<{ group: string; type: string; label: string; description: string; since: string }>;
  /** どの部品にも書ける見た目の指定（仕様 12 節）。 */
  styleProps: readonly string[];
  actions: Array<{ type: string; params: string[]; since: string }>;
  functions: Array<{ name: string; args: string; since: string }>;
  /** よく使う形の組み合わせ（describe_sdui の template で中身を読む）。 */
  templates: Array<{ id: string; label: string; description: string }>;
  examples: Array<{ name: string; screens: number; app: boolean; theme: boolean; components: boolean; tests: number }>;
  spec: Array<{ id: string; title: string }>;
}

export function overview(sources: ReferenceSources): Overview {
  const since = new Map(sources.capabilities.components.map((c) => [c.type, c.since]));
  const grouped = PART_GROUPS.flatMap((group) => group.parts.map((part) => ({ group: group.title.replace(/（.*）$/, ""), type: part.type, label: part.label, description: part.description, since: since.get(part.type) ?? "0.1.0" })));
  // 一覧に無い組み込み（能力表にだけある type）も落とさない。
  const listed = new Set<string>(grouped.map((c) => c.type));
  const rest = sources.capabilities.components.filter((c) => !listed.has(c.type)).map((c) => ({ group: "その他", type: c.type, label: c.type, description: "", since: c.since }));
  return {
    components: [...grouped, ...rest],
    styleProps: STYLE_PROPS,
    actions: sources.capabilities.actions.map((a) => ({ type: a.type, params: a.params, since: a.since })),
    functions: sources.capabilities.functions.map((f) => ({ name: f.name, args: f.maxArgs === null ? `${f.minArgs}+` : f.minArgs === f.maxArgs ? `${f.minArgs}` : `${f.minArgs}〜${f.maxArgs}`, since: f.since })),
    templates: TEMPLATES.map((t) => ({ id: t.id, label: t.label, description: t.description })),
    examples: exampleSets(sources).map((s) => ({ name: s.name, screens: s.screens.length, app: s.app !== null, theme: s.theme !== null, components: s.components !== null, tests: s.tests.length })),
    spec: specSections(sources.specs["schema-v1"]).filter((s) => s.level <= 3).map(({ id, title }) => ({ id, title })),
  };
}

export type Description = Result<JsonObject>;

/** JSON Schema の nodeRules の中の、その type の決まり（props の定義・要るキー・スロット）。$ref の先の props も添える。 */
function nodeRule(defs: JsonObject, type: string): Json {
  const rules = ((defs.nodeRules as JsonObject | undefined)?.allOf ?? []) as JsonObject[];
  const rule = rules.find((r) => ((((r.if as JsonObject | undefined)?.properties as JsonObject | undefined)?.type as JsonObject | undefined)?.const) === type);
  if (rule === undefined) return null;
  const then = (rule.then ?? null) as JsonObject | null;
  const ref = ((then?.properties as JsonObject | undefined)?.props as JsonObject | undefined)?.$ref;
  const name = typeof ref === "string" ? ref.replace("#/$defs/", "") : null;
  return { rule: then, ...(name === null ? {} : { [name]: defs[name] ?? null }) };
}

/** 大きく、どの説明にも出る定義（添えない）。 */
const COMMON_DEFS = new Set(["actionList", "action", "node", "path", "statePath"]);

/** JSON Schema の action の中の、その type の決まり。$ref の先の小さな定義（alert のボタンなど）も添える。 */
function actionRule(defs: JsonObject, type: string): Json {
  const rules = ((defs.action as JsonObject | undefined)?.allOf ?? []) as JsonObject[];
  const rule = rules.find((r) => ((((r.if as JsonObject | undefined)?.properties as JsonObject | undefined)?.type as JsonObject | undefined)?.const) === type);
  if (rule === undefined) return null;
  const then = (rule.then ?? null) as Json;
  const refs = new Set<string>();
  const walk = (value: Json): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value !== null && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (key === "$ref" && typeof item === "string" && item.startsWith("#/$defs/")) refs.add(item.slice("#/$defs/".length));
        else walk(item as Json);
      }
    }
  };
  walk(then);
  const added = [...refs].filter((name) => !COMMON_DEFS.has(name) && defs[name] !== undefined).sort();
  return { rule: then, ...Object.fromEntries(added.map((name) => [name, defs[name] as Json])) };
}

/**
 * props の外（ノードの直下）に書くキー（`async` の `source`・`content` など）と、表の行が無い部品の説明の節の書き出し。
 * props を持たない部品（`async`）は、props が空で表の行も無く、何を書けばよいかがスキーマの決まりにしか出なかった。
 */
/** specText の長さの上限（文字）。 */
const SPEC_TEXT_LIMIT = 2000;

const isObjectValue = (value: unknown): value is JsonObject => value !== null && typeof value === "object" && !Array.isArray(value);

function nodeKeysOf(sources: ReferenceSources, defs: JsonObject, type: string, props: readonly string[]): JsonObject {
  const rule = nodeRule(defs, type);
  const properties = isObjectValue(rule) && isObjectValue(rule.rule) && isObjectValue(rule.rule.properties) ? Object.keys(rule.rule.properties) : [];
  const keys = properties.filter((key) => key !== "props" && key !== "type");
  const required = isObjectValue(rule) && isObjectValue(rule.rule) && Array.isArray(rule.rule.required) ? rule.rule.required.filter((k): k is string => typeof k === "string" && k !== "props") : [];
  const out: JsonObject = {};
  if (keys.length > 0) out.nodeKeys = { keys, required, note: "props の中でなく、ノードの直下に書く（type と同じ並び）" };
  if (props.length === 0) {
    const text = sources.specs["schema-v1"];
    const lines = text.split("\n");
    const section = specSections(text).find((sec) => sec.title.endsWith(` \`${type}\``));
    if (section !== undefined) {
      const body = lines.slice(section.start + 1, section.end).join("\n").trim();
      out.specText = body.length > SPEC_TEXT_LIMIT ? `${body.slice(0, SPEC_TEXT_LIMIT)}…（続きは read_sdui_spec の section ${section.id}）` : body;
    }
  }
  return out;
}

/**
 * ノードに書けるイベント。スキーマは `^on[A-Z]` で受けるだけで部品ごとの違いを持たないので、仕様の節から書き写した表にする。
 * 名前はエディタの検査が知っている名前（`NODE_EVENTS`）と同じ（テストが突き合わせる）。
 */
export const COMMON_EVENTS: ReadonlyArray<{ name: string; when: string }> = [
  { name: "onTap", when: "押したとき（button・icon の menu と一緒には書かない。13 節）" },
  { name: "onLongPress", when: "長押ししたとき" },
  { name: "onAppear", when: "描かれたとき（出入りのたびに走る。1.1 節）" },
  { name: "onDisappear", when: "描かれなくなったとき（画面を閉じても取り消さない。1.1 節）" },
  { name: "onExpire", when: "expiresAt の締め切りに env.now が達したとき 1 回（expiresAt と組で書く。1.1 節）" },
];
const ON_CHANGE = { name: "onChange", when: "bind に書いた後（入力・選択のたび。13.1 節）" };
const PULL = { name: "onRefresh", when: "縦のとき、先頭から下へ引っ張ったとき（横では走らない。14.1 節）" };
export const COMPONENT_EVENTS: Readonly<Record<string, ReadonlyArray<{ name: string; when: string }>>> = {
  textField: [ON_CHANGE, { name: "onSubmit", when: "キーボードの確定キーを押したとき（13.1 節）" }, { name: "onBlur", when: "フォーカスが外れたとき（確定キーなら onSubmit の後。触った印に使う。13.1 節）" }],
  picker: [ON_CHANGE],
  toggle: [ON_CHANGE],
  slider: [ON_CHANGE],
  datePicker: [ON_CHANGE],
  calendar: [ON_CHANGE],
  pager: [{ name: "onChange", when: "めくって止まったページが変わり、bind に番号を書いた後（14.3 節）" }],
  list: [PULL, { name: "onEndReached", when: "末尾から endThreshold 個のどれかが描かれたとき（14.1 節）" }, { name: "onStartReached", when: "先頭から startThreshold 個のどれかが描かれたとき（14.1 節）" }, { name: "onReorder", when: "props.reorder で行を並べ替え、bind に新しい配列を書いた後（item は動かした項目、index は新しい番号。14.1 節）" }],
  grid: [PULL, { name: "onEndReached", when: "末尾から endThreshold 個のどれかが描かれたとき（14.1 節）" }, { name: "onStartReached", when: "先頭から startThreshold 個のどれかが描かれたとき（14.1 節）" }],
  scroll: [PULL],
  panel: [{ name: "onDismiss", when: "使う人が閉じたとき（外を押す・払う。13 節）" }],
  text: [{ name: "onLink", when: "format: markdown のリンクを押したとき（link で URL を読む）" }],
  markdown: [{ name: "onLink", when: "リンクを押したとき（link で URL を読む）" }],
  html: [{ name: "onLink", when: "リンクを押したとき（link で URL を読む）" }],
  map: [{ name: "onPinTap", when: "ピンを押したとき（押したピンを読める）" }],
  table: [{ name: "onRowTap", when: "データの行を押したとき（item で JSON に書いた行、index で rows の中の番号を読める）" }],
  swipeCards: [{ name: "onSwipeLeft", when: "左へ払い切ったとき（item・index を読める。14.4 節）" }, { name: "onSwipeRight", when: "右へ払い切ったとき（14.4 節）" }],
};

/** 部品の詳しい説明。 */
export function describeComponent(sources: ReferenceSources, type: string): Description {
  const entry = sources.capabilities.components.find((c) => c.type === type);
  if (entry === undefined) return fail(`組み込みの部品「${type}」は無い（sdui_overview の components を見る。アプリのカスタムコンポーネントはアプリの能力宣言で決まる）`);
  const info = partInfo(type);
  const defs = (sources.schema.$defs ?? {}) as JsonObject;
  const used = usage(sources).components.get(type) ?? [];
  const icons = type === "icon" ? iconNames() : null;
  const builtin = isBuiltin(type) ? type : null;
  return ok({
    type,
    label: info?.label ?? type,
    description: info?.description ?? "",
    since: entry.since,
    props: entry.props,
    editorProps: builtin === null ? [] : [...COMPONENT_PROPS[builtin]],
    slots: builtin === null ? [] : [...(NODE_SLOTS[builtin] ?? [])],
    styleProps: "どの部品にも書ける（sdui_overview の styleProps、仕様 12 節）",
    enums: sources.capabilities.enums.filter((e) => e.component === type).map((e) => ({ prop: e.prop ?? null, values: e.values })),
    additions: sources.capabilities.additions.filter((a) => a.component === type),
    schema: nodeRule(defs, type),
    spec: specRows(sources, type, ["13", "14"]),
    specSections: specSectionsNaming(sources, type),
    ...nodeKeysOf(sources, defs, type, entry.props),
    events: { own: [...(COMPONENT_EVENTS[type] ?? [])], common: [...COMMON_EVENTS], note: "イベントは props の中でなく、ノードの直下に書く（値はアクション列）" },
    examples: catalogFirst(used, type).slice(0, 10),
    snippet: snippetOf(sources, used, type),
    ...(icons === null ? {} : { iconNames: icons, iconNote: "塗りつぶしの絵は名前の末尾に .fill を付けて指す（heart.fill など）。一覧は付けない名前だけ" }),
  });
}

/** アクションの詳しい説明。 */
export function describeAction(sources: ReferenceSources, type: string): Description {
  const entry = sources.capabilities.actions.find((a) => a.type === type);
  if (entry === undefined) return fail(`組み込みのアクション「${type}」は無い（sdui_overview の actions を見る）`);
  const used = usage(sources).actions.get(type) ?? [];
  return ok({
    type,
    since: entry.since,
    params: entry.params,
    example: entry.example,
    schema: actionRule((sources.schema.$defs ?? {}) as JsonObject, type),
    enums: sources.capabilities.enums.filter((e) => e.action === type).map((e) => ({ param: e.param ?? null, values: e.values })),
    additions: sources.capabilities.additions.filter((a) => a.action === type),
    spec: specRows(sources, type, ["1.3", "9", "10", "11"]),
    specSections: specSectionsNaming(sources, type),
    examples: used.slice(0, 10),
  });
}

/** 式の関数の詳しい説明。 */
export function describeFunction(sources: ReferenceSources, name: string): Description {
  const entry = sources.capabilities.functions.find((f) => f.name === name);
  if (entry === undefined) return fail(`組み込みの関数「${name}」は無い（sdui_overview の functions を見る）`);
  return ok({
    name,
    minArgs: entry.minArgs,
    maxArgs: entry.maxArgs,
    since: entry.since,
    example: entry.example ?? null,
    spec: specRows(sources, name, ["5.4"]),
    note: "式の書き方は仕様 3 節（${} の埋め込み）と 5 節（式言語）",
  });
}

/** テンプレ（よく使う形の組み合わせ）の中身。 */
export function describeTemplate(id: string): Description {
  const template = TEMPLATES.find((t) => t.id === id);
  if (template === undefined) return fail(`テンプレ「${id}」は無い（sdui_overview の templates を見る）`);
  return ok({ id: template.id, label: template.label, description: template.description, node: template.node });
}

/** アプリの材料の書式（check_sdui などに渡すもの）。 */
export const FORMATS = ["app-capabilities", "data-contract"] as const;
export type FormatName = (typeof FORMATS)[number];

/** 見本の契約から返す応答の数（長い見本は先頭だけ。全部は read_sdui_example の contract）。 */
const FORMAT_EXAMPLE_RESPONSES = 3;

/**
 * アプリの材料の書式：JSON Schema（schema/<名前>.schema.json）と、見本（examples/shared の宣言・契約）。
 * どちらも正本をそのまま返す（ここに書式を写さない）。
 */
export function describeFormat(name: string): Description {
  if (!(FORMATS as readonly string[]).includes(name)) return fail(`書式「${name}」は無い（${FORMATS.join("・")} のどれか）`);
  const schema = JSON.parse(readFileSync(join(REPO_ROOT, "schema", `${name}.schema.json`), "utf8")) as JsonObject;
  const exampleFile = name === "app-capabilities" ? "capabilities.json" : "data-contract.json";
  const raw = JSON.parse(readFileSync(join(REPO_ROOT, "examples", "shared", exampleFile), "utf8")) as JsonObject;
  const { $schema: _ignored, ...example } = raw;
  const responses = example.responses;
  const trimmed = Array.isArray(responses) && responses.length > FORMAT_EXAMPLE_RESPONSES ? { ...example, responses: responses.slice(0, FORMAT_EXAMPLE_RESPONSES) } : example;
  const usedBy =
    name === "app-capabilities"
      ? "check_sdui の capabilities"
      : "check_sdui・run_sdui_screen_tests・explore_sdui_screen・render_sdui_screen の data";
  return ok({
    format: name,
    usedBy,
    keys: Object.keys((schema.properties ?? {}) as JsonObject).filter((k) => k !== "$schema"),
    schema,
    example: trimmed,
    ...(trimmed !== example ? { exampleNote: `見本の応答は先頭 ${FORMAT_EXAMPLE_RESPONSES} つだけ（全部は read_sdui_example の name contract）` } : {}),
  });
}

let cachedIcons: string[] | null = null;

/** アイコンの名前（仕様 13.5 節の表 schema/icons.json）。 */
function iconNames(): string[] {
  if (cachedIcons === null) {
    const table = JSON.parse(readFileSync(join(REPO_ROOT, "schema", "icons.json"), "utf8")) as { icons?: Record<string, unknown> | Array<{ name?: string }> };
    const icons = table.icons ?? {};
    cachedIcons = Array.isArray(icons) ? icons.map((i) => i.name).filter((n): n is string => typeof n === "string") : Object.keys(icons);
  }
  return cachedIcons;
}

// ブラウザで読んだ箱の木を、画面ドキュメント・警告・検査の結果にまとめる（#1038）。ブラウザに触らない純粋な部分。
// 写し方はエディタの HTML の取り込み（tools/editor/src/html-import.ts）をそのまま使い、ここに写し方を持たない。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { htmlToDocument, type HtmlImportWarning, type SnapshotBox } from "../../editor/src/html-import.ts";
import { parseSnapshotMessage, SNAPSHOT_MESSAGE_TYPE } from "../../editor/src/html-snapshot-message.ts";
import { isObject, type Json } from "../../editor/src/json.ts";
import { parseAppCapabilities } from "../../editor/src/release-app.ts";
import { checkRelease, type CheckIssue } from "../../editor/src/release-check.ts";
import { parseDataContract } from "../../editor/src/release-data.ts";
import { parseLibraryVersion, requiredLibrary } from "../../editor/src/release-library.ts";
import { readsRoute, unopenedRouteReaders } from "../../editor/src/release-routes.ts";
import { checkThemeDefaults } from "../../editor/src/release-theme.ts";
import { createValidator, type DocumentValidator, type SchemaProblem } from "../../editor/src/validate.ts";
import { fail, ok, type Result } from "../../editor/src/result.ts";

/** 取り込みの結果。道具はこれを JSON にして返す。 */
export interface ImportOutcome {
  /** 画面ドキュメント（手で書いた JSON と同じ形）。 */
  document: Json;
  /** 写せなかった・近い形にしたもの。決めきれないものはここを見て判断する。 */
  warnings: HtmlImportWarning[];
  /** sdui-json-native の JSON Schema に合わない所（空なら合っている）。 */
  schemaProblems: SchemaProblem[];
  /**
   * 公開の前の検査（エディタの公開・check-screens と同じ checkRelease）で見つかったもの。スキーマには通るが画面が成り立たない所
   * （書かれていない state を読む式、visible の出し分けの取りこぼしなど）。この 1 画面だけを見るので、画面の間の遷移は見ない。
   */
  checkIssues: CheckIssue[];
  /** 部品の種類ごとの数と、元のページの箱の数。 */
  stats: { boxes: number; nodes: Record<string, number> };
  /** 読み込みの途中で分かったこと（時間切れ・閉じた窓など）。 */
  notes: string[];
}

/** 取り込んだ画面を検査するときの名前（報告の screen に出る）。 */
export const IMPORTED_SCREEN = "imported";

/** 画面の組の検査の結果。 */
export interface ScreensCheck {
  /** 画面ごとの JSON Schema に合わない所（問題の無い画面は入れない）。 */
  schemaProblems: Record<string, SchemaProblem[]>;
  /** 公開の前の検査で見つかったもの（画面の間の遷移・結果の受け渡しも見る）。 */
  checkIssues: CheckIssue[];
  /** 渡した能力宣言・データの契約・ライブラリの版を読めなかった所（読めた所だけで検査する）。 */
  optionErrors: Array<{ option: string; path: string; message: string }>;
  /** 画面ごとに要るライブラリの版と、その版を決めた（その版で入った）能力を 5 つまで（画面が使う能力の一覧ではない。#1389）。 */
  libraries: Record<string, { version: string; decidedBy: string[] }>;
  /** 確かめなかったこと（骨格が無い・開く所が組に無いので、画面に渡す値の渡し忘れを見ていない画面など）。 */
  notes: string[];
}

/** 画面の組の検査で、アプリに合わせて渡せるもの（check-screens の選択肢と同じ）。 */
export interface ScreensCheckOptions {
  checkRoutes: boolean;
  /** 組に入れていないが在る画面の名前（その画面への遷移を報告しない）。 */
  knownRoutes?: readonly string[];
  /** アプリが登録した式の関数の名前。無ければ組み込みでない関数を呼ぶ式を全部知らせる。 */
  functions?: readonly string[];
  /** アプリが登録したカスタムコンポーネントの type。 */
  components?: readonly string[];
  /** アプリが受けるアクションの type。 */
  actions?: readonly string[];
  /** 届けるアプリの一番古いライブラリの版（x.y.z）。 */
  library?: string;
  /** アプリの能力宣言（schema/app-capabilities.schema.json）。 */
  capabilities?: Json;
  /** データの契約（schema/data-contract.schema.json）。 */
  data?: Json;
  /** 部品の束（{ components }）。 */
  componentLibrary?: Json;
  /** 骨格のテーマ（仕様 15 節）。あればテーマに無い名前を指す @color/ などのトークンを知らせる。 */
  theme?: Json;
}

/** 画面の組（名前 → 画面ドキュメント）と骨格を、スキーマと公開の前の検査にかける。 */
export function checkScreens(screens: Record<string, Json>, app: Json | null, options: ScreensCheckOptions, validate: DocumentValidator = schemaValidator()): ScreensCheck {
  const schemaProblems: Record<string, SchemaProblem[]> = {};
  const libraries: ScreensCheck["libraries"] = {};
  for (const [name, document] of Object.entries(screens)) {
    const problems = validate(document);
    if (problems.length > 0) schemaProblems[name] = problems;
    const need = requiredLibrary(document);
    libraries[name] = { version: need.version, decidedBy: [...new Set(need.needs.filter((n) => n.since === need.version).map((n) => n.feature))].slice(0, 5) };
  }
  const optionErrors: ScreensCheck["optionErrors"] = [];
  const declaration = options.capabilities === undefined ? null : parseAppCapabilities(options.capabilities);
  for (const error of declaration?.errors ?? []) optionErrors.push({ option: "capabilities", path: error.path, message: error.message });
  const contract = options.data === undefined ? null : parseDataContract(options.data);
  for (const error of contract?.errors ?? []) optionErrors.push({ option: "data", path: "", message: error });
  // 読めない版は検査に渡さない（全部の画面に同じ報告が出るだけなので、ここで 1 つ知らせる）。
  const library = options.library !== undefined && parseLibraryVersion(options.library) === null ? undefined : options.library;
  if (options.library !== undefined && library === undefined) optionErrors.push({ option: "library", path: "", message: `版 ${options.library} を読めない（x.y.z で書く）` });
  const set = (names: readonly string[] | undefined): Set<string> | null => (names === undefined ? null : new Set(names));
  const list = Object.entries(screens).map(([name, document]) => ({ name, document }));
  const checkIssues = checkRelease(list, app, {
    checkRoutes: options.checkRoutes,
    knownRoutes: options.knownRoutes,
    functions: set(options.functions),
    components: set(options.components),
    actions: set(options.actions),
    library: library ?? null,
    app: declaration?.capabilities ?? null,
    data: contract?.contract ?? null,
    componentLibrary: options.componentLibrary ?? null,
    theme: options.theme ?? null,
  });
  if (options.theme !== undefined) {
    if (!isObject(options.theme)) optionErrors.push({ option: "theme", path: "", message: "テーマはオブジェクト（colors・spaces などを持つ）で渡す" });
    else for (const found of checkThemeDefaults(options.theme)) checkIssues.push({ screen: null, kind: "theme", ...found, path: `(テーマ)${found.path}` });
  }
  // 画面に渡す値の渡し忘れは、骨格があり、開く所が組の中にある画面だけを見る。見なかった画面を知らせる（黙って飛ばさない。#1377）。
  const notes: string[] = [];
  if (options.checkRoutes) {
    const reading = list.filter((s) => readsRoute(s.document)).map((s) => s.name);
    const unopened = app === null ? [] : unopenedRouteReaders(list, app, options.componentLibrary ?? null);
    if (app === null && reading.length > 0) {
      notes.push(`骨格（app）を渡していないので、env.route を読む画面（${reading.join("・")}）に開く所が params を渡すかは確かめていない（タブ・リンクからも開けるので骨格が要る。骨格を app に渡し、開く元の画面も screens か otherScreens に入れると確かめる）`);
    } else if (unopened.length > 0) {
      notes.push(`env.route を読む画面（${unopened.join("・")}）を開く所が組（screens・骨格のタブとリンク・部品の束）に無いので、params の渡し忘れは確かめていない（開く画面も screens に入れると確かめる）`);
    }
  }
  return { schemaProblems, checkIssues, optionErrors, libraries, notes };
}

/** 部品を入れる鍵。 */
const NODE_KEYS = new Set(["body", "children", "child"]);

let cachedValidator: DocumentValidator | null = null;

/** リポジトリの JSON Schema で検査する関数（一度だけ読む）。 */
export function schemaValidator(): DocumentValidator {
  if (cachedValidator === null) {
    const path = join(import.meta.dirname, "..", "..", "..", "schema", "sdui.schema.json");
    cachedValidator = createValidator(JSON.parse(readFileSync(path, "utf8")) as Json);
  }
  return cachedValidator;
}

/**
 * 箱の木の JSON（ページの中で snapshotBody が返した文字列、または保存した snapshot.json）を読む。
 * ページの中で作られたものは信用できない入力なので、エディタが枠から受け取るときと同じ検査（大きさ・深さ・型）を通す。
 */
export function parseSnapshotJson(json: string): Result<SnapshotBox> {
  const nonce = "sdui-mcp";
  const parsed = parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce, json }, nonce);
  if (parsed === null) return fail("箱の木を読めない");
  return parsed.kind === "box" ? ok(parsed.box) : fail(parsed.reason);
}

/** 箱の木を画面ドキュメントにし、検査と数を添える。 */
export function importSnapshot(box: SnapshotBox, options: { baseUrl?: string; fonts?: readonly string[]; notes?: readonly string[] } = {}, validate: DocumentValidator = schemaValidator()): ImportOutcome {
  const { document, warnings } = htmlToDocument(box, { baseUrl: options.baseUrl, fonts: options.fonts });
  return {
    document,
    warnings,
    schemaProblems: validate(document),
    checkIssues: checkRelease([{ name: IMPORTED_SCREEN, document }], null, { checkRoutes: false }),
    stats: { boxes: countBoxes(box), nodes: countNodes(document) },
    notes: [...(options.notes ?? [])],
  };
}

function countBoxes(box: SnapshotBox): number {
  let n = 0;
  const stack: SnapshotBox[] = [box];
  for (let b = stack.pop(); b !== undefined; b = stack.pop()) {
    n += 1;
    stack.push(...b.children);
  }
  return n;
}

/** 画面ドキュメントの中の部品（type を持つ物）を種類ごとに数える。 */
export function countNodes(document: Json): Record<string, number> {
  const counts: Record<string, number> = {};
  // 部品は body・children（pager などの中身も children）の下にある。onTap などのアクションの type は数えない。
  const stack: { value: Json; key: string }[] = [{ value: document, key: "" }];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const { value, key } = item;
    if (Array.isArray(value)) stack.push(...value.map((v) => ({ value: v, key })));
    else if (value !== null && typeof value === "object") {
      const type = (value as { type?: unknown }).type;
      if (typeof type === "string" && NODE_KEYS.has(key)) counts[type] = (counts[type] ?? 0) + 1;
      for (const [k, v] of Object.entries(value)) stack.push({ value: v, key: k });
    }
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

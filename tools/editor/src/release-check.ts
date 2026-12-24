// 公開の前に、画面ドキュメントの組（リリース）の「スキーマには通るが、画面が成り立たない」所を見つける純粋な関数。
// React・D1 に触れない。エディタの公開の前と、CLI（scripts/check-screens.ts）の両方で同じ関数を回す。
//
// 今見るもの:
// - 書くだけで読まない state: setState で書く頭のキーを、画面（と部品の束）のどの式も bind・scrollState も読まない（綴り違い・使い忘れ）。
//   state を丸ごと・式の添字で読む画面は見ない。
// - 書かれていない state を読む式: `state.x` を読むのに、その画面の `state` にも、`setState` の `path`・入力の `bind`・
//   `scrollState` にも `x` が無い（綴り違い・消した値）。`setState` の `path` の頭を式で組み立てる画面は、書く先が分からないので見ない。
// - 無いデータソースを読む式: `data.x` を読むのに、画面の `data` にもノードに書いた `data`（11.1 節）にも `x` が無い。
//   ノードに書いた `data` を、そのノードの子孫でない所（自分の props・イベントなど）から読む式も（release-node-data.ts）。
// - data.<名前> の下の知らないキー（`moreErorr`）と、paging を書いていないデータソースの loadingMore・hasMore・moreError（release-data.ts）。
// - 無い画面への遷移: `navigate` の `route`（式でない文字）・骨格のタブの `route`・`links` の `route` が、組の中の画面の名前に無い。
// - 捨てられる結果: `onResult` 付きで開く画面が `back` の `result` を返さない。逆に `result` を返す画面を、組の中で開く所が
//   あるのに、どれも `onResult` を持たない。
// - 出し分けの取りこぼし・矛盾: `visible` で出し分けている兄弟が、ある値の組み合わせでどれも出ない・2 つ以上出る（release-branches.ts）。
// - 読み込み中・失敗・空の表示の書き忘れ: データソースを読むのに async も status・error を読む表示も無い、画面の主な並びに empty が無い
//   （release-states.ts）。
// - 型の食い違う式: 数と文字を + でつなぐ・文字と数を < で比べる・型の違う値を == で比べる・関数に取れない型を渡す（release-values.ts）。
//   式言語は暗黙の変換をしないので、両 OS で黙って null か false になる。state の型は初めの値と書く所から推し、data・env は見ない。
// - 両 OS で必ず null になる式: 読めない式・知らない関数・組み込みの関数の引数の数の違い（release-expressions.ts。能力表で引く）。
// - 書いても効かない所のキー: button・icon でない部品の menu、項目のある menu と一緒の onTap・onLongPress、縦の list の行でない
//   swipeActions、横の list・scroll の onRefresh、拡大できる image の onTap・onLongPress、progress の絵より小さい width・height、組になっていない expiresAt・onExpire、部品を使うノードに書けないキー（release-placement.ts）。
// - スクロールの入れ子と組み合わせで効かないキー: 縦に自分でスクロールする scroll のすぐ中でない sticky・scrollEffect、
//   同じ向きの scroll の中の scroll・list・grid の scrollState・onRefresh・anchor・stickyInset、sheet でない navigate の detents、
//   panel の appear・transition、wrap でない row の lineSpacing・minColumnWidth・lineAlignment、minColumnWidth と一緒の lineAlignment（release-scroll-places.ts）。
// - 文字を出さない部品（column・image など）に書いた文字の見た目（fontSize・color など。子へ受け継がない。release-text-style.ts）。
// - load が manual なのに、読み始める reload が画面と束のどこにも無いデータソース（いつまでも idle。release-manual-load.ts）。
// - 知らない部品・アクションの type: 組み込みにもアプリの登録にも無い（release-types.ts。能力表で引く）。綴り違いは両 OS で何も起きない。
// - 届くアプリのライブラリより新しい能力（options.library を渡したときだけ）: 能力表の since が library より新しい部品・アクション・
//   関数・props・列挙の値（release-library.ts）。古いアプリでは読み飛ばされて黙って崩れる（仕様 17 節）。
// - 画面に渡す値の渡し忘れ（骨格を渡したときだけ）: 画面が `env.route.<キー>` を読むのに、組の中でその画面を開く navigate・タブ・リンクの
//   どれも params にそのキーを渡さない（release-routes.ts）。
// - 結果の受け取り: navigate の onResult が、開いた画面のどの back の result にも無いキーを result.<キー> で読む（release-results.ts）。
//
// - アプリの能力宣言（options.app を渡したときだけ）に無いもの: custom の name・params、アプリの画面への params、カスタムコンポーネントの
//   props、アプリの関数の引数の数、env のキー（release-app.ts）。宣言の部品・アクション・関数・行き先は、上の検査の名前の組にもなる。
//
// - 画面のテストから指せない id: そのままの id も、部品を使う側の id をつないだ名前も重なるノード（release-ids.ts）。
// - 部品・名前付きのアクションの引数の食い違い: 部品が宣言していない引数を読む・渡す、無い部品を使う（束を渡したときだけ）、無い名前を
//   call で呼ぶ、actions の中で呼ぶ所のどれも渡さない args を読む、部品・actions の外で args を読む（release-args.ts）。
// - 読み上げで名前の無い押せる部品: 中に文字も alt も accessibilityLabel も無い button・onTap の枠（release-a11y.ts）。
// - 見えない所で読む一時スコープ: template の外の item・index、onSuccess などの外の result、部品の中の item など（いつも null。release-scopes.ts）。
//   アプリの骨格で env でないものを読む label・badge と、式として読まない route・params などの ${}。
// - その部品では走らないイベント: 枠を押せない部品の onTap、改行する textField の onSubmit、bind の無い pager・table の onChange など（release-events.ts）。
// - 入力部品の範囲・選択肢・はじめの値の食い違い: max が min 以下の slider、picker の選択肢に無い state の初めの値など（release-inputs.ts）。
// - 組み込みの部品の props・組み込みのアクションの知らないキー: 綴り違いは両 OS で黙って読み飛ばす（release-keys.ts）。
// - 入力を変えるたびに保存する onChange の連打の扱いの書き忘れ: onChange の列に request があり concurrency が無い（既定の drop は
//   保存の途中の 2 回目を捨てる。release-saves.ts）。
// - 名前で指す先の無いもの: reload・loadMore・async の source のデータソース（loadMore は paging も）、focus の textField、scrollTo の
//   scroll・list・grid、swipeCard の swipeCards（release-targets.ts）。
// - テーマを渡したとき: テーマに無い名前を指す @color/・@space/・@radius/・@typography/・@style/ のトークン（release-theme.ts）と、
//   すぐ後ろの地とほとんど同じ色で見えない文字・アイコン（release-contrast.ts）。
//   テーマそのものの誤り（styles に無い defaults）は checkThemeDefaults で、CLI と公開の窓が別に呼ぶ。
//
// 決めきれないもの（式の route・式で組み立てた setState の path）は黙って通す。報告は場所（JSON Pointer）付きで、保存も公開も止めない。

import { scanNavigations, valueAt } from "./board.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { checkAccessibility } from "./release-a11y.ts";
import { type AppCapabilities, checkAppCapabilities, declaredNames } from "./release-app.ts";
import { checkBranches } from "./release-branches.ts";
import { checkDataContract, checkDataFields, type DataContract } from "./release-data.ts";
import { checkExpressions } from "./release-expressions.ts";
import { checkArgs, checkLibraryArgs } from "./release-args.ts";
import { checkIds } from "./release-ids.ts";
import { checkKeys } from "./release-keys.ts";
import { checkLayout } from "./release-layout.ts";
import { checkSaves } from "./release-saves.ts";
import { checkAppIcons, checkIcons } from "./release-icons.ts";
import { checkEvents } from "./release-events.ts";
import { checkInputs } from "./release-inputs.ts";
import { appExpressions, checkAppScopes, checkScopes } from "./release-scopes.ts";
import { checkPlacement } from "./release-placement.ts";
import { checkScrollPlaces } from "./release-scroll-places.ts";
import { checkTextStyle } from "./release-text-style.ts";
import { isSingleNode, nodeDataMayBeVisible } from "./release-node-data.ts";
import { checkManualLoad } from "./release-manual-load.ts";
import { mergeLibraries } from "./component-library.ts";
import { checkStates } from "./release-states.ts";
import { checkResultKeys } from "./release-results.ts";
import { checkTargets } from "./release-targets.ts";
import { checkContrast } from "./release-contrast.ts";
import { checkThemeDefaults, checkThemeTokens, mergeThemes } from "./release-theme.ts";
import { checkValues } from "./release-values.ts";
import { compareLibraryVersions, parseLibraryVersion, requiredLibrary } from "./release-library.ts";
import { checkRouteParams } from "./release-routes.ts";
import { checkTypes } from "./release-types.ts";
import { scopeReads, segments } from "./sample.ts";

export interface CheckScreen {
  /** 画面の名前（`navigate` の `route` と同じ）。 */
  name: string;
  document: Json;
}

export interface CheckIssue {
  /** 画面の名前。骨格（app）の報告は null。 */
  screen: string | null;
  /** 場所（JSON Pointer）。 */
  path: string;
  kind: "state" | "data" | "route" | "result" | "branch" | "loading" | "empty" | "expression" | "function" | "component" | "action" | "library" | "app" | "contract" | "value" | "id" | "args" | "key" | "target" | "theme" | "place" | "layout" | "a11y" | "save" | "icon";
  message: string;
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;

interface Collected {
  /** 式が読む state・data のキーと場所。 */
  reads: Array<{ scope: "state" | "data"; key: string; path: string }>;
  /** setState・bind・scrollState が書く state の頭のキー。 */
  writes: Set<string>;
  /** 書く先の頭を式で組み立てる setState があるか。 */
  dynamicWrite: boolean;
  /** setState が書く state の頭のキーと、最初に書いた場所。 */
  sets: Map<string, string>;
  /** 入力の bind・scrollState が書く頭のキー（部品が値を読む）。 */
  bound: Set<string>;
  /** state を丸ごと・式の添字で読む式があるか（どのキーを読むか分からない）。 */
  wholeRead: boolean;
  /** ノードに書いたデータソースの名前。 */
  sources: Set<string>;
  /** 式でない route の navigate。 */
  navigations: Array<{ route: string; path: string; onResult: boolean }>;
  /** back で result を返すか。 */
  returnsResult: boolean;
}

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** `state.` を省いたパス（`a.b.0`・`fav.${id}`）の頭のキー。頭が式なら null。 */
function rootKey(path: string): string | null {
  const head = path.split(".")[0] ?? "";
  return head === "" || head.includes("${") ? null : head;
}

function collect(document: Json): Collected {
  const out: Collected = { reads: [], writes: new Set(), dynamicWrite: false, sets: new Map(), bound: new Set(), wholeRead: false, sources: new Set(), navigations: [], returnsResult: false };
  const visit = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof value === "string") {
      if (!value.includes("${")) return;
      for (const part of segments(value)) {
        if (part.kind !== "expression") continue;
        for (const read of scopeReads(part.source)) {
          if (read.key !== null) out.reads.push({ scope: read.scope, key: read.key, path });
          else if (read.scope === "state") out.wholeRead = true;
        }
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${path}/${i}`, depth + 1));
      return;
    }
    if (!isObject(value)) return;
    const type = value.type;
    if (type === "setState" && typeof value.path === "string") {
      const key = rootKey(value.path);
      if (key === null) out.dynamicWrite = true;
      else {
        out.writes.add(key);
        if (!out.sets.has(key)) out.sets.set(key, `${path}/path`);
      }
    }
    for (const name of ["bind", "scrollState"] as const) {
      const target = value[name];
      if (typeof target === "string") {
        const key = rootKey(target);
        if (key !== null) {
          out.writes.add(key);
          out.bound.add(key);
        }
      }
    }
    if (type === "navigate" && typeof value.route === "string" && !value.route.includes("${")) {
      out.navigations.push({ route: value.route, path: `${path}/route`, onResult: value.onResult !== undefined && value.onResult !== null });
    }
    if (type === "back" && value.result !== undefined && value.result !== null) out.returnsResult = true;
    // ノードに書いたデータソース（11.1 節）。画面の data は呼ぶ側で足す。
    if (typeof type === "string" && isObject(value.data)) for (const name of Object.keys(value.data)) out.sources.add(name);
    for (const [key, child] of Object.entries(value)) visit(child as Json, `${path}/${pointerKey(key)}`, depth + 1);
  };
  visit(document, "", 0);
  return out;
}

const keysOf = (value: Json | undefined): string[] => (isObject(value) ? Object.keys(value) : []);

/** 行き先が空の navigate の知らせ（エディタの公開の窓は、行き先を選んでいない部品として出すので、同じ物を 2 度出さない）。 */
export const UNSET_ROUTE = "行き先の画面がまだ決まっていない（route が空）";

/**
 * 画面の組と骨格（無ければ null）を検査する。screens に無い画面への遷移を報告するので、組は公開する画面をすべて含める。
 * 1 画面だけを見るとき（組が分からないとき）は checkRoutes を false にする（遷移・結果の受け渡し・渡す値の検査をみな止める）。
 * 一部の画面だけを見るときは、組に無いが在る画面の名前を knownRoutes に渡すと、それらへの遷移を在るものとして、ほかの検査は続ける。
 * functions はアプリが登録した関数の名前。渡さない（null）と、組み込みでない関数を呼ぶ式を全部知らせる。
 * components・actions はアプリが登録したカスタムコンポーネント・受けるアクションの type。渡さない（null）と、組み込みでないものを全部知らせる。
 * library は届けるアプリの一番古いライブラリの版（`0.1.0`）。渡すと、それより新しい能力を使う所を知らせる。
 * app はアプリの能力宣言（release-app.ts）。渡すと宣言に無いものを知らせ、functions・components・actions・library を渡さなければ
 * 宣言から決める。宣言の行き先（routes）は、組の中の画面と同じく在る行き先として数える。
 */
export function checkRelease(
  screens: readonly CheckScreen[],
  app: Json | null = null,
  options: {
    checkRoutes?: boolean;
    /** 組に入れていないが在る画面の名前（その画面への遷移を報告しない）。 */
    knownRoutes?: readonly string[];
    functions?: ReadonlySet<string> | null;
    components?: ReadonlySet<string> | null;
    actions?: ReadonlySet<string> | null;
    library?: string | null;
    app?: AppCapabilities | null;
    /** データの契約。見本の応答に無いパスを読む式を知らせる。 */
    data?: DataContract | null;
    /** 部品の束（`{ components }`）。データの契約で、画面が使う束の部品の中身も見る。 */
    componentLibrary?: Json | null;
    /** アプリのテーマ（仕様 15 節の JSON）。渡すと、テーマに無い名前を指す @color/・@space/ などのトークンを知らせる。 */
    theme?: Json | null;
    /**
     * 地に溶けた文字・アイコンの色を比べるテーマ（release-contrast.ts）。省くと theme で比べる。null なら比べない（どのテーマで
     * 描くか決まらない公開の窓）。
     */
    contrast?: Json | null;
  } = {},
): CheckIssue[] {
  const checkRoutes = options.checkRoutes ?? true;
  const declaration = options.app ?? null;
  const declared = declaration === null ? null : declaredNames(declaration);
  const appIcons = declaration?.icons === undefined ? null : new Set(declaration.icons);
  const functions = options.functions ?? declared?.functions ?? null;
  const components = options.components ?? declared?.components ?? null;
  const actions = options.actions ?? declared?.actions ?? null;
  const library = options.library ?? declaration?.library ?? null;
  const contrastTheme = options.contrast === undefined ? (options.theme ?? null) : options.contrast;
  const libraryReadable = library === null || parseLibraryVersion(library) !== null;
  const tooNew = (document: Json, screen: string | null): void => {
    if (library === null || !libraryReadable) return;
    for (const need of requiredLibrary(document).needs) {
      if (compareLibraryVersions(need.since, library) <= 0) continue;
      const older = need.older ? `。古いライブラリでは${need.older}` : "";
      issues.push({ screen, path: need.path, kind: "library", message: `${need.feature} はライブラリ ${need.since} から（届けるアプリは ${library} から）${older}` });
    }
  };
  const names = new Set([...screens.map((s) => s.name), ...(declared?.routes ?? []), ...(options.knownRoutes ?? [])]);
  const issues: CheckIssue[] = [];
  if (!libraryReadable) issues.push({ screen: null, path: "", kind: "library", message: `届けるアプリのライブラリの版 ${library} を読めない（x.y.z で書く）` });
  // 部品の束の部品は画面の state を読む（1.6 節）。束の中の読みは、どの画面の読みにも数える。
  const fromLibrary = isObject(options.componentLibrary) ? collect(options.componentLibrary) : null;
  const libraryReads = {
    keys: new Set((fromLibrary?.reads ?? []).filter((r) => r.scope === "state").map((r) => r.key)),
    whole: fromLibrary?.wholeRead ?? false,
  };
  const collected = new Map<string, Collected>();
  for (const screen of screens) {
    const found = collect(screen.document);
    collected.set(screen.name, found);
    const doc: JsonObject = isObject(screen.document) ? screen.document : {};
    const stateKeys = new Set([...keysOf(doc.state), ...found.writes]);
    // ノード 1 つだけの画面のルートの data は、そのノードの data（子孫からだけ見える）。
    const screenData = new Set(isSingleNode(doc) ? [] : keysOf(doc.data));
    const dataKeys = new Set([...screenData, ...found.sources]);
    const reported = new Set<string>();
    for (const read of found.reads) {
      const once = `${read.scope}.${read.key}@${read.path}`;
      if (reported.has(once)) continue;
      if (read.scope === "state" && !found.dynamicWrite && !stateKeys.has(read.key)) {
        reported.add(once);
        issues.push({ screen: screen.name, path: read.path, kind: "state", message: `state.${read.key} を読んでいるが、画面の state にも setState・bind・scrollState にも ${read.key} が無い（いつも null）` });
      } else if (read.scope === "data" && !dataKeys.has(read.key)) {
        reported.add(once);
        issues.push({ screen: screen.name, path: read.path, kind: "data", message: `data.${read.key} を読んでいるが、その名前のデータソースが無い（いつも null）` });
      } else if (read.scope === "data" && !screenData.has(read.key) && !nodeDataMayBeVisible(screen.document, read.path, read.key)) {
        reported.add(once);
        issues.push({ screen: screen.name, path: read.path, kind: "data", message: `data.${read.key} を読んでいるが、ここからは見えない（ノードに書いた data は、そのノードの子孫からだけ読める。いつも null）` });
      }
    }
    // 書くだけで読まない state（setState の綴り違い・使い忘れ）。入力の bind・scrollState は部品が読むので数えない。
    if (!found.wholeRead && !libraryReads.whole) {
      const read = new Set(found.reads.filter((r) => r.scope === "state").map((r) => r.key));
      for (const [key, path] of found.sets) {
        if (read.has(key) || libraryReads.keys.has(key) || found.bound.has(key)) continue;
        issues.push({ screen: screen.name, path, kind: "state", message: `setState で state.${key} に書くが、画面の JSON のどこも ${key} を読まない（書いても何も変わらない）` });
      }
    }
    for (const found of checkExpressions(screen.document, functions)) issues.push({ screen: screen.name, ...found });
    for (const found of checkDataFields(screen.document)) issues.push({ screen: screen.name, kind: "data", ...found });
    for (const found of checkTypes(screen.document, components, actions)) issues.push({ screen: screen.name, ...found });
    for (const branch of checkBranches(screen.document)) issues.push({ screen: screen.name, path: branch.path, kind: "branch", message: branch.message });
    for (const missing of checkStates(screen.document)) issues.push({ screen: screen.name, ...missing });
    for (const found of checkValues(screen.document, options.componentLibrary ?? null)) issues.push({ screen: screen.name, ...found });
    for (const found of checkIds(screen.document, options.componentLibrary ?? null)) issues.push({ screen: screen.name, ...found });
    for (const found of checkArgs(screen.document, options.componentLibrary ?? null)) issues.push({ screen: screen.name, kind: "args", ...found });
    for (const found of checkAccessibility(screen.document, options.componentLibrary ?? null)) issues.push({ screen: screen.name, ...found });
    for (const found of checkKeys(screen.document)) issues.push({ screen: screen.name, kind: "key", ...found });
    for (const found of checkPlacement(screen.document)) issues.push({ screen: screen.name, kind: "place", ...found });
    for (const found of checkEvents(screen.document)) issues.push({ screen: screen.name, kind: "place", ...found });
    for (const found of checkInputs(screen.document)) issues.push({ screen: screen.name, kind: "place", ...found });
    for (const found of checkScopes(screen.document)) issues.push({ screen: screen.name, kind: "args", ...found });
    for (const found of checkScrollPlaces(screen.document)) issues.push({ screen: screen.name, kind: "place", ...found });
    for (const found of checkTextStyle(screen.document)) issues.push({ screen: screen.name, kind: "place", ...found });
    for (const found of checkManualLoad(screen.document, options.componentLibrary ?? null)) issues.push({ screen: screen.name, kind: "target", ...found });
    for (const found of checkLayout(screen.document)) issues.push({ screen: screen.name, kind: "layout", ...found });
    for (const found of checkSaves(screen.document)) issues.push({ screen: screen.name, kind: "save", ...found });
    for (const found of checkIcons(screen.document, appIcons)) issues.push({ screen: screen.name, kind: "icon", ...found });
    for (const found of checkTargets(screen.document, options.componentLibrary ?? null)) issues.push({ screen: screen.name, kind: "target", ...found });
    if (isObject(options.theme)) for (const found of checkThemeTokens(screen.document, options.theme)) issues.push({ screen: screen.name, kind: "theme", ...found });
    if (isObject(contrastTheme)) for (const { path, message } of checkContrast(screen.document, contrastTheme)) issues.push({ screen: screen.name, kind: "theme", path, message });
    tooNew(screen.document, screen.name);
    if (declaration !== null) for (const found of checkAppCapabilities(screen.document, declaration)) issues.push({ screen: screen.name, kind: "app", ...found });
    if (options.data) for (const found of checkDataContract(screen.document, options.data, options.componentLibrary ?? null)) issues.push({ screen: screen.name, kind: "contract", ...found });
    if (checkRoutes) {
      const seen = withoutHidden(screen.document);
      for (const nav of found.navigations) {
        // 隠してある作りかけの部品は、行き先を選んでいなくてもよい。
        if (nav.route === "" && valueAt(seen, nav.path) === undefined) continue;
        if (!names.has(nav.route)) issues.push({ screen: screen.name, path: nav.path, kind: "route", message: nav.route === "" ? UNSET_ROUTE : `行き先の画面 ${nav.route} が公開する画面の中に無い` });
      }
      // コンポーネントに引数で渡した行き先（渡していなければもとの値）。空は、まだ選んでいないものとしてエディタが知らせる。
      const shared = isObject(options.componentLibrary) && isObject(options.componentLibrary.components) ? options.componentLibrary.components : null;
      for (const nav of scanNavigations(screen.document, shared).navigations) {
        if (nav.via === "args" && !names.has(nav.route)) issues.push({ screen: screen.name, path: nav.path, kind: "route", message: `行き先の画面 ${nav.route} が公開する画面の中に無い` });
      }
    }
  }
  if (isObject(app)) for (const found of checkExpressions(appExpressions(app), functions)) issues.push({ screen: null, ...found });
  if (isObject(app)) for (const found of checkAppScopes(app)) issues.push({ screen: null, kind: "args", ...found });
  if (isObject(app)) for (const found of checkTypes(app, components, actions)) issues.push({ screen: null, ...found });
  if (isObject(app)) tooNew(appExpressions(app), null);
  if (isObject(app)) for (const found of checkAppIcons(app, appIcons)) issues.push({ screen: null, kind: "icon", ...found });
  if (isObject(app) && declaration !== null) for (const found of checkAppCapabilities(app, declaration)) issues.push({ screen: null, kind: "app", ...found });
  if (checkRoutes && isObject(app)) {
    const routeOf = (list: Json | undefined, key: string): void => {
      if (!Array.isArray(list)) return;
      list.forEach((item, i) => {
        if (isObject(item) && typeof item.route === "string" && !item.route.includes("${") && !names.has(item.route)) {
          issues.push({ screen: null, path: `/${key}/${i}/route`, kind: "route", message: `${key === "tabs" ? "タブ" : "リンク"}の画面 ${item.route} が公開する画面の中に無い` });
        }
      });
    };
    routeOf(app.tabs, "tabs");
    routeOf(app.links, "links");
    // 画面に渡す値の渡し忘れ（release-routes.ts）。骨格が無いとタブ・リンクの params が分からないので、骨格を渡したときだけ。
    for (const found of checkRouteParams(screens, app, options.componentLibrary ?? null)) issues.push({ ...found, kind: "route" });
  }
  if (checkRoutes) {
    // 結果のやりとり（1.5 節）。onResult が開いた画面の返さないキーを読む所（release-results.ts）。
    for (const found of checkResultKeys(screens, options.componentLibrary ?? null)) issues.push({ ...found, kind: "result" });
    const openedWithResult = new Set<string>();
    const opened = new Set<string>();
    for (const [name, found] of collected) {
      for (const nav of found.navigations) {
        opened.add(nav.route);
        if (!nav.onResult) continue;
        openedWithResult.add(nav.route);
        const target = collected.get(nav.route);
        if (target !== undefined && !target.returnsResult) {
          issues.push({ screen: name, path: nav.path.replace(/\/route$/, "/onResult"), kind: "result", message: `${nav.route} は back で result を返さないので、onResult は走らない` });
        }
      }
    }
    for (const [name, found] of collected) {
      if (found.returnsResult && opened.has(name) && !openedWithResult.has(name)) {
        issues.push({ screen: name, path: "", kind: "result", message: `back で result を返すが、この画面を開く navigate にどれも onResult が無い（結果は捨てられる）` });
      }
    }
  }
  if (isObject(options.componentLibrary)) for (const found of checkLibraryArgs(options.componentLibrary)) issues.push({ screen: null, kind: "args", ...found });
  if (isObject(options.componentLibrary)) for (const found of checkPlacement(options.componentLibrary)) issues.push({ screen: null, kind: "place", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkEvents(options.componentLibrary)) issues.push({ screen: null, kind: "place", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkInputs(options.componentLibrary)) issues.push({ screen: null, kind: "place", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkScopes(options.componentLibrary)) issues.push({ screen: null, kind: "args", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkScrollPlaces(options.componentLibrary)) issues.push({ screen: null, kind: "place", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkTextStyle(options.componentLibrary)) issues.push({ screen: null, kind: "place", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkLayout(options.componentLibrary)) issues.push({ screen: null, kind: "layout", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkSaves(options.componentLibrary)) issues.push({ screen: null, kind: "save", ...found, path: `(束)${found.path}` });
  if (isObject(options.componentLibrary)) for (const found of checkIcons(options.componentLibrary, appIcons)) issues.push({ screen: null, kind: "icon", ...found, path: `(束)${found.path}` });
  if (isObject(options.theme)) {
    if (isObject(app)) for (const found of checkThemeTokens(app, options.theme)) issues.push({ screen: null, kind: "theme", ...found });
    if (isObject(options.componentLibrary)) for (const found of checkThemeTokens(options.componentLibrary, options.theme)) issues.push({ screen: null, kind: "theme", ...found, path: `(束)${found.path}` });
  }
  if (isObject(contrastTheme) && isObject(options.componentLibrary)) {
    for (const { path, message } of checkContrast(options.componentLibrary, contrastTheme)) issues.push({ screen: null, kind: "theme", path: `(束)${path}`, message });
  }
  return issues;
}

/**
 * 配信に置いた下書きの組を検査する（エディタの公開の窓）。下書きの無い画面は、組の名前には数えるが中身は見ない。
 * 骨格はいくつあってもよく、骨格の報告には app に骨格の名前を付ける。部品の束（libraries）は名前の順に 1 つの表にまとめて
 * （同じ部品の名前は先の束のもの。エディタの右の欄と同じ）、CLI の --component-library と同じく検査に渡す。束が 1 つも無ければ渡さない。
 */
export function checkDrafts(
  screens: ReadonlyArray<{ name: string; draft: Json | null }>,
  apps: ReadonlyArray<{ name: string; draft: Json | null }>,
  themes: ReadonlyArray<{ name: string; draft: Json | null }> = [],
  libraries: ReadonlyArray<{ name: string; draft: Json | null }> = [],
): Array<CheckIssue & { app?: string }> {
  const withDraft = screens.flatMap((s) => (s.draft === null ? [] : [{ name: s.name, document: s.draft }]));
  // 下書きの無い画面も行き先としては在る（中身は空の画面として数える）。
  const placeholders = screens.filter((s) => s.draft === null).map((s) => ({ name: s.name, document: { body: { type: "column" } } as Json }));
  const all = [...withDraft, ...placeholders];
  // 配信にテーマが 1 つも無いときは、アプリがコードでテーマを渡すことがあるのでトークンを見ない。どの画面がどのテーマで描かれるかは
  // 決まらないので、どのテーマにも無い名前だけを知らせる。
  const withTheme = themes.flatMap((t) => (t.draft === null ? [] : [t]));
  const theme = withTheme.length === 0 ? null : mergeThemes(withTheme.map((t) => t.draft as Json));
  const withLibrary = libraries.flatMap((l) => (l.draft === null ? [] : [{ name: l.name, document: l.draft }]));
  const componentLibrary: Json | null = withLibrary.length === 0 ? null : { components: mergeLibraries(withLibrary).table };
  // 地に溶けた色は、テーマが 1 つだけのとき（どの画面もそのテーマで描く）だけ比べる。
  const contrast = withTheme.length === 1 ? (withTheme[0]?.draft ?? null) : null;
  const issues: Array<CheckIssue & { app?: string }> = checkRelease(all, null, { theme, componentLibrary, contrast });
  // 束の報告（screen が null）は骨格ごとの検査にも出るので、骨格なしの検査で出たものは骨格の報告にしない。
  const seen = new Set(issues.filter((i) => i.screen === null).map((i) => `${i.kind} ${i.path} ${i.message}`));
  for (const app of apps) {
    if (app.draft === null) continue;
    for (const issue of checkRelease(all, app.draft, { theme, componentLibrary, contrast })) {
      if (issue.screen === null && !seen.has(`${issue.kind} ${issue.path} ${issue.message}`)) issues.push({ ...issue, app: app.name });
    }
  }
  for (const entry of withTheme) {
    for (const found of checkThemeDefaults(entry.draft as Json)) issues.push({ screen: null, kind: "theme", ...found, path: `(テーマ ${entry.name})${found.path}` });
  }
  return issues;
}

// 公開の前の検査（#881 の 4）：`visible` で出し分けている兄弟の、取りこぼし（どれも出ない値の組み合わせ）と
// 矛盾（2 つ以上が同時に出る組み合わせ）を見つける純粋な関数。React に触れない。
//
// 組にするのは、同じ親の children のうち、visible が 1 つの `${式}` で、同じ値の並び（`state.stock`・`item.soldOut` など）
// だけを読む兄弟（2 つ以上）。読む値の違う兄弟（新着の札と値下げの札など）は別々に出るものとみなし、組にしない。
// ただし組の読む値の一部だけを読む兄弟は、取りこぼしを数えるときだけ組に入れる（読み込み中・失敗・中身の出し分け）。
// 値の取りうる範囲：
// - 画面の state で、書く所がどれも文字の値の setState だけ（bind・scrollState・式の値の setState が無い）なら、初めの値と
//   書く値の全部（画面が自分で決める値なので閉じている）
// - items を JSON の並びで書いた list・grid・pager の template の中の index は 0 から数 - 1 まで、要素がみな文字・数なら item は
//   その値の全部（取り込んだカルーセルの `${index == 0}` のページ）
// - ほかで真偽として読む・true / false と比べる値は true と false（null は false と同じに読むので足さない）
// - ほかの文字・数・null と比べる値（データ・env・項目など、サーバが決める値）は、比べている値の全部と「比べているどれでもない値」
//   （予約受付中のような、書き手が書き忘れた値の代わり）
// どの組み合わせでも同じに出る兄弟は 1 つのかたまり（一緒に出る見出しと本文など）として数え、いつも出るかたまりを除いて
// かたまりが 2 つ以上の組だけを見る。
// 全部のかたまりが一緒に出る値は「すべて」の選択（絞り込みの「すべて」）とみなし、矛盾にしない。
// 式が関数・計算・大小の比較を含む兄弟（範囲を決めきれない）と、組み合わせが MAX_COMBINATIONS を超える組は見ない。
// 先祖（親を含む）の visible が組と同じ値だけを読むなら、先祖が出ない組み合わせ（兄弟ごと出ない）は数えない。

import { isHidden, shownOf } from "./hidden-visible.ts";
import { isObject, type Json } from "./json.ts";
import { evaluate, segments } from "./sample.ts";
import { conditionTerms, type ConditionTerms } from "./expression-reads.ts";

/** 1 つの組で試す値の組み合わせの数の上限。 */
export const MAX_COMBINATIONS = 64;
/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
const MAX_DEPTH = 256;
/** 1 つの報告に書く組み合わせの例の数。 */
const MAX_EXAMPLES = 3;

export interface BranchIssue {
  /** 出し分けている兄弟の親の children の場所（JSON Pointer）。 */
  path: string;
  kind: "gap" | "overlap";
  message: string;
}

/** 「比べているどれでもない値」の印（式の値にはならない）。 */
const OTHER = Symbol("other");
type Value = Json | typeof OTHER;

interface Branch {
  index: number;
  source: string;
  terms: ConditionTerms;
  /** エディタで隠してある枝。もとの条件で取りこぼしを数え（隠すのはわざとなので知らせない）、一緒に出る枝には数えない。 */
  hidden?: boolean;
}

const pointerKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** visible が 1 つの `${式}` だけなら、その式。 */
function visibleSource(node: Json): string | null {
  if (!isObject(node) || typeof node.visible !== "string") return null;
  const shown = shownOf(node.visible);
  const parts = typeof shown === "string" ? segments(shown) : [];
  const only = parts[0];
  return parts.length === 1 && only !== undefined && only.kind === "expression" ? only.source : null;
}

/** 1 つの値の取りうる範囲。`closed` は画面の state が閉じているときの値の全部。 */
function domainOf(uses: Array<{ literals: Json[]; truthy: boolean }>, closed: Json[] | undefined): Value[] {
  if (closed !== undefined) return closed;
  const literals: Json[] = [];
  let truthy = false;
  for (const use of uses) {
    truthy ||= use.truthy;
    for (const value of use.literals) if (!literals.some((v) => v === value)) literals.push(value);
  }
  const others = literals.filter((v) => typeof v !== "boolean");
  if (others.length === 0) return truthy || literals.length > 0 ? [true, false] : [];
  const out: Value[] = [...others];
  if (truthy || literals.some((v) => typeof v === "boolean")) for (const b of [true, false]) if (!out.includes(b)) out.push(b);
  out.push(OTHER);
  return out;
}

/** `state.a.b` に値を置いた式の範囲。 */
function scopeOf(assignment: ReadonlyArray<[string, Value]>, otherText: string): Record<string, Json> {
  const scope: Record<string, Json> = {};
  for (const [path, value] of assignment) {
    const keys = path.split(".");
    let target: Record<string, Json> = scope;
    keys.forEach((key, i) => {
      if (i === keys.length - 1) {
        target[key] = value === OTHER ? otherText : value;
        return;
      }
      const next = target[key];
      if (!isObject(next)) target[key] = {};
      target = target[key] as Record<string, Json>;
    });
  }
  return scope;
}

const literalText = (value: Json): string => (typeof value === "string" ? `'${value}'` : JSON.stringify(value));

function describe(assignment: ReadonlyArray<[string, Value]>, domains: ReadonlyMap<string, Value[]>): string {
  return assignment
    .map(([path, value]) => {
      if (value !== OTHER) return `${path} が ${literalText(value)}`;
      const named = (domains.get(path) ?? []).filter((v): v is Json => v !== OTHER && typeof v !== "boolean");
      return `${path} が ${named.map(literalText).join("・")} のどれでもない`;
    })
    .join("、");
}

/** 1 つの組（同じ値を読む兄弟）を試す。ancestors は先祖の visible の式（組と同じ値だけを読むものを、出る条件として見る）。 */
function checkGroup(path: string, branches: readonly Branch[], closed: ReadonlyMap<string, Json[]>, ancestors: readonly Branch[] = []): BranchIssue[] {
  const domains = new Map<string, Value[]>();
  const names = [...new Set(branches.flatMap((b) => [...b.terms.keys()]))].sort();
  // 先祖の visible のうち、組の読む値だけを読むもの（ほかの値も読むなら、その値を決められないので見ない）。比べる値は範囲にも足す。
  const guards = ancestors.filter((a) => [...a.terms.keys()].every((name) => names.includes(name)));
  const readers = [...branches, ...guards];
  for (const name of names) domains.set(name, domainOf(readers.map((b) => b.terms.get(name) ?? { literals: [], truthy: false }), closed.get(name)));
  let count = 1;
  for (const name of names) count *= Math.max(1, domains.get(name)?.length ?? 1);
  if (count > MAX_COMBINATIONS || names.length === 0) return [];
  // どの比べる値ともぶつからない文字（「どれでもない値」として式に渡す）。
  const used = new Set(readers.flatMap((b) => [...b.terms.values()].flatMap((t) => t.literals)).filter((v): v is string => typeof v === "string"));
  let otherText = "\u0000other";
  while (used.has(otherText)) otherText += "_";

  const truthy = (source: string, scope: Record<string, Json>): boolean => {
    const value = evaluate(source, scope);
    return value !== null && value !== false;
  };
  // 組み合わせごとに、どの兄弟が出るか（先祖が出ない組み合わせは兄弟ごと出ないので除く）。
  const rows: Array<{ assignment: Array<[string, Value]>; shown: boolean[] }> = [];
  const walk = (i: number, assignment: Array<[string, Value]>): void => {
    if (i === names.length) {
      const scope = scopeOf(assignment, otherText);
      if (!guards.every((g) => truthy(g.source, scope))) return;
      rows.push({
        assignment,
        shown: branches.map((b) => {
          const value = evaluate(b.source, scope);
          return value !== null && value !== false;
        }),
      });
      return;
    }
    const name = names[i] as string;
    for (const value of domains.get(name) ?? []) walk(i + 1, [...assignment, [name, value]]);
  };
  walk(0, []);
  if (rows.length === 0) return [];
  // どの組み合わせでも同じに出る兄弟をかたまりにする（頭の兄弟の番号で代表する）。
  const unitOf = new Map<string, Branch[]>();
  branches.forEach((b, i) => {
    const key = rows.map((r) => (r.shown[i] === true ? "1" : "0")).join("");
    unitOf.set(key, [...(unitOf.get(key) ?? []), b]);
  });
  const units = [...unitOf.entries()].map(([key, members]) => ({ shown: [...key].map((c) => c === "1"), members }));
  // いつも出るかたまりは出し分けていない（検査の外）。いつも出ないかたまりは、どの値でも出ない枝として数える。
  const switching = units.filter((u) => !u.shown.every(Boolean));
  if (switching.length < 2) return [];
  const label = (u: (typeof units)[number]) => u.members.map((b) => `/${b.index}`).join("・");
  const gaps: string[] = [];
  const overlaps: string[] = [];
  rows.forEach((row, r) => {
    const shown = switching.filter((u) => u.shown[r] === true);
    if (shown.length === 0) gaps.push(describe(row.assignment, domains));
    const seen = shown.filter((u) => !u.members.every((b) => b.hidden === true));
    if (seen.length > 1 && shown.length < switching.length) overlaps.push(`${describe(row.assignment, domains)}（${seen.map((u) => `[${label(u)}]`).join(" と ")}）`);
  });
  const which = switching.map(label).join("・");
  const examples = (list: string[]) => list.slice(0, MAX_EXAMPLES).join(" / ") + (list.length > MAX_EXAMPLES ? ` ほか ${list.length - MAX_EXAMPLES} 通り` : "");
  const issues: BranchIssue[] = [];
  // 代わりでない兄弟（「確かめ中」の行と「地域を選ぶ」の欄など）で、どれも出ない値が意図どおりのこともある。直し方を添える。
  if (gaps.length > 0) {
    issues.push({
      path,
      kind: "gap",
      message: `visible で出し分けている ${which} が、どれも出ない値がある：${examples(gaps)}（その値で何も出さないのが意図なら、組を column で包み、column の visible に出す値だけを書く。例：\${state.x == 'a' || state.x == 'b'}）`,
    });
  }
  if (overlaps.length > 0) issues.push({ path, kind: "overlap", message: `visible で出し分けている ${which} が、2 つ以上同時に出る値がある：${examples(overlaps)}` });
  return issues;
}

/** 1 つの画面ドキュメントの出し分けを検査する。 */
export function checkBranches(document: Json): BranchIssue[] {
  const issues: BranchIssue[] = [];
  const states = closedStates(document);
  const visit = (value: Json, path: string, depth: number, closed: ReadonlyMap<string, Json[]>, outer: readonly Branch[]): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      value.forEach((item, i) => visit(item, `${path}/${i}`, depth + 1, closed, outer));
      return;
    }
    if (!isObject(value)) return;
    // 自分の visible も、子の組にとっては先祖の条件。
    const own = visibleSource(value);
    const ownTerms = own === null ? null : conditionTerms(own);
    const ancestors = own !== null && ownTerms !== null && ownTerms.size > 0 ? [...outer, { index: -1, source: own, terms: ownTerms }] : outer;
    if (Array.isArray(value.children)) {
      const groups = new Map<string, Branch[]>();
      value.children.forEach((child, index) => {
        const source = visibleSource(child);
        const terms = source === null ? null : conditionTerms(source);
        if (source === null || terms === null || terms.size === 0) return;
        const key = [...terms.keys()].sort().join("\n");
        groups.set(key, [...(groups.get(key) ?? []), { index, source, terms, hidden: isObject(child) && isHidden(child.visible) }]);
      });
      for (const [key, group] of groups) {
        if (group.length < 2) continue;
        // 組の読む値の一部だけを読む兄弟（読み込み中の `state.loading` と、失敗・中身の `!state.loading && state.loadFailed` など）も、
        // 取りこぼしを埋めるので、取りこぼしはそれも合わせて数える。矛盾は組だけで数える（新着の札と、新着かつ値下げの札は
        // 一緒に出てよい）。
        const names = new Set(key.split("\n"));
        const subsets = [...groups.entries()].filter(([other]) => other !== key && other.split("\n").every((name) => names.has(name))).flatMap(([, g]) => g);
        const own = checkGroup(`${path}/children`, group, closed, ancestors);
        if (subsets.length === 0) {
          issues.push(...own);
          continue;
        }
        const extended = [...group, ...subsets].sort((a, b) => a.index - b.index);
        issues.push(...checkGroup(`${path}/children`, extended, closed, ancestors).filter((i) => i.kind === "gap"), ...own.filter((i) => i.kind === "overlap"));
      }
    }
    for (const [key, child] of Object.entries(value)) {
      // template の中では item・index が項目のものになるので、外の item・index を読む先祖の条件は持ち込まない。
      const inner = key === "template" ? ancestors.filter((a) => ![...a.terms.keys()].some((name) => /^(item|index)\b/.test(name))) : ancestors;
      visit(child as Json, `${path}/${pointerKey(key)}`, depth + 1, key === "template" ? templateLocals(value, closed) : closed, inner);
    }
  };
  visit(document, "", 0, states, []);
  return issues;
}

/**
 * `template` の中の範囲。`items` が JSON に書いた並びなら、ローカルの `index` は 0 から並びの数 - 1 まで（取り込んだカルーセルの
 * `${index == 0}` のページなど）、要素がみな文字・数・真偽・null なら `item` はその値の全部で閉じている。並びが式（データ）なら
 * 外の template の `index`・`item` を隠すので、範囲から外す。
 */
function templateLocals(node: Json, outer: ReadonlyMap<string, Json[]>): ReadonlyMap<string, Json[]> {
  const inner = new Map(outer);
  inner.delete("index");
  inner.delete("item");
  const items = isObject(node) && isObject(node.props) ? node.props.items : undefined;
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_COMBINATIONS) return inner;
  inner.set("index", items.map((_, i) => i));
  if (items.every((v) => v === null || typeof v !== "object")) inner.set("item", items.filter((v, i) => items.indexOf(v) === i));
  return inner;
}

/** `state.a.b` の初めの値（無ければ null）。 */
function initialAt(state: Json | undefined, keys: readonly string[]): Json {
  let value: Json | undefined = state;
  for (const key of keys) value = isObject(value) ? value[key] : Array.isArray(value) ? value[Number(key)] : undefined;
  return value === undefined ? null : value;
}

/**
 * 画面が自分で決める state の値の全部（`state.<パス>` → 値）。書く所がどれも文字の値（式でない）の setState だけのパスに限る。
 * bind・scrollState・式の値の setState があるパスは入れない。式で組み立てたパス（`fav.${id}`）の setState があれば、その頭の
 * キー（`fav`）の下は入れない（頭が式なら、どれも入れない）。
 */
function closedStates(document: Json): Map<string, Json[]> {
  const written = new Map<string, Json[]>();
  const open = new Set<string>();
  let dynamic = false;
  const openHeads = new Set<string>();
  const visit = (value: Json, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (!isObject(value)) return;
    if (value.type === "setState" && typeof value.path === "string") {
      if (value.path.includes("${")) {
        const head = value.path.split(".")[0] ?? "";
        if (head.includes("${")) dynamic = true;
        else openHeads.add(head);
      }
      else if (typeof value.value === "string" && value.value.includes("${")) open.add(value.path);
      else if (value.value === undefined || isObject(value.value) || Array.isArray(value.value)) open.add(value.path);
      else written.set(value.path, [...(written.get(value.path) ?? []), value.value as Json]);
    }
    for (const name of ["bind", "scrollState"] as const) if (typeof value[name] === "string") open.add(value[name] as string);
    for (const child of Object.values(value)) visit(child as Json, depth + 1);
  };
  visit(document, 0);
  const out = new Map<string, Json[]>();
  if (dynamic) return out;
  const state = isObject(document) ? document.state : undefined;
  for (const [path, values] of written) {
    // 上の段（`a`）や下の段（`a.b`）を別に書くパスは、値が組み合わさるので閉じていない。
    if ([...open, ...written.keys()].some((other) => other.startsWith(`${path}.`) || path.startsWith(`${other}.`))) continue;
    if (open.has(path) || openHeads.has(path.split(".")[0] ?? "")) continue;
    const all: Json[] = [initialAt(state, path.split(".")), ...values];
    out.set(`state.${path}`, all.filter((v, i) => all.findIndex((w) => w === v) === i));
  }
  return out;
}

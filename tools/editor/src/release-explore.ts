// まとめて公開（リリース）の前に、出す画面の押せる所を自動で全部たどり（explore.ts）、困る所を運営の人に分かる言葉にする。
// テストを書かなくても、押すと先へ進めなくなる・表示が空になる・ずっと押せないボタンなどを公開の前に知らせる。React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { parseScreenDocument, ScreenDocumentError, type ScreenDocument, type ScreenNode } from "./screen-doc.ts";
import { exploreScreens } from "./explore-screens.ts";
import type { ExploreFinding, ExploreResult, ExploreStep } from "./explore.ts";

/** 運営の人に出す知らせ 1 つ。text は平易な文、detail は開発する人向けの中身（「くわしく」に畳む）。 */
export interface ExploreNotice {
  readonly screen: string;
  readonly text: string;
  readonly detail: string;
}

/** 知らせと、たどり切れなかった画面（時間切れ・大きすぎて途中でやめた。名前の並び）。 */
export interface ExploreReport {
  readonly notices: ExploreNotice[];
  readonly unchecked: string[];
}

/** 1 画面に出す知らせの数の上限（同じ原因が何度も出て窓が埋まらないように）。 */
const MAX_PER_SCREEN = 5;
/** 文に入れる部品の名前・入れた値の長さの上限（コードポイント）。 */
const MAX_LABEL = 24;
/** 1 画面をたどる時間の上限（公開の窓では短めにする）。 */
const TIMEOUT_MS = 20_000;
/** 選んだ画面を全部たどる時間の上限。届かなかった画面は unchecked。 */
const TOTAL_MS = 60_000;
/** 続けてたどってよい時間。過ぎたら画面の描き直しに順を譲る。 */
const YIELD_MS = 12;
/** 部品の束ごとの、画面の JSON → 1 回目のたどりの結果の控え（チェックを付け外しするたびにたどり直さない）。 */
const CACHE = new WeakMap<JsonObject, Map<string, ExploreResult>>();
const MAX_CACHED = 200;

const TYPE_NAMES: Readonly<Record<string, string>> = {
  button: "ボタン",
  icon: "アイコン",
  textField: "入力欄",
  toggle: "切り替え",
  picker: "選ぶ欄",
  slider: "スライダー",
  datePicker: "日付の欄",
  calendar: "カレンダー",
  image: "画像",
  text: "文字",
  swipeCards: "カード",
  list: "一覧",
};

const short = (text: string): string => {
  const points = [...text.replace(/\s+/g, " ").trim()];
  return points.length > MAX_LABEL ? `${points.slice(0, MAX_LABEL).join("")}…` : points.join("");
};

/** 文字の props から `${…}` を抜いた、見える文字（空なら null）。 */
function visibleText(value: Json | undefined): string | null {
  if (typeof value !== "string") return null;
  const text = short(hideExpressions(value).replace(/…(\s*…)+/g, "…"));
  return text === "" || text === "…" ? null : text;
}

/** `${…}` を「…」に置き換える（式の中の `{}` の入れ子・文字の定数の中の `}` を数える）。 */
function hideExpressions(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (!text.startsWith("${", i)) {
      out += text[i];
      i++;
      continue;
    }
    let depth = 0;
    let quote: string | null = null;
    let j = i + 1;
    for (; j < text.length; j++) {
      const c = text[j] as string;
      if (quote !== null) {
        if (c === "\\") j++;
        else if (c === quote) quote = null;
      } else if (c === "'" || c === '"') quote = c;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) break;
    }
    out += "…";
    i = j + 1;
  }
  return out;
}

/** 場所（`body.children.0.template`）のノード。無ければ null。 */
function nodeAt(doc: ScreenDocument, location: string): ScreenNode | null {
  const parts = location.split(".");
  if (parts[0] !== "body") return null;
  let node: ScreenNode | undefined = doc.body;
  for (let i = 1; i < parts.length && node !== undefined; i++) {
    const part = parts[i] as string;
    if (part === "children") {
      node = node.children[Number(parts[++i])];
    } else {
      node = node.slots.find(([key]) => key === part)?.[1];
    }
  }
  return node ?? null;
}

/** 式・報告の場所から、それを持つノードの場所（子・差し込み口をたどれる所まで。`.props.`・`.visible`・`.args`・イベントの前で止まる）。 */
function ownerLocation(doc: ScreenDocument | null, location: string): string {
  const parts = location.split(".");
  if (doc === null || parts[0] !== "body") return parts[0] ?? location;
  let node = doc.body;
  let end = 1;
  for (let i = 1; i < parts.length; ) {
    const part = parts[i] as string;
    const child = part === "children" ? node.children[Number(parts[i + 1])] : undefined;
    if (child !== undefined && /^[0-9]+$/.test(parts[i + 1] ?? "")) {
      node = child;
      i += 2;
    } else {
      const slot = node.slots.find(([key]) => key === part)?.[1];
      if (slot === undefined) break;
      node = slot;
      i += 1;
    }
    end = i;
  }
  return parts.slice(0, end).join(".");
}

/**
 * 式の場所から見える、ノードの `data` のデータソースか（その場所を持つノードの祖先が宣言した名前。11.1 節）。
 * たどる検査はノードの `data` を取得しない（docs/spec/screen-explore.md）ので、読むと「無い」に見えるが、実際には届く。
 */
function readsNodeData(doc: ScreenDocument | null, location: string, code: string): boolean {
  if (doc === null || !code.startsWith("data.")) return false;
  const name = code.slice("data.".length);
  const owner = ownerLocation(doc, location).split(".");
  // 持ち主のノード自身は含めない（自分の data は子孫からだけ見える）。
  for (let end = owner.length - 1; end > 0; end--) {
    if (nodeAt(doc, owner.slice(0, end).join("."))?.nodeData.includes(name) === true) return true;
  }
  return false;
}

/**
 * 見つけたものが、検査に渡していない材料のせいか（知らせない）。hasSamples は画面のデータソースの全部に見本を渡してたどったか。
 * - 見本が無いと、データが届いた後にだけ出る入口をたどれないので、データを読む画面の「ずっと押せない」は決められない。
 * - ノードの `data` は取得しないので、読むと「無い」に見える。
 */
export function isUncertainFinding(doc: ScreenDocument | null, finding: ExploreFinding, hasSamples: boolean): boolean {
  if (finding.kind === "neverOperable") return doc === null || (!hasSamples && doc.data.length > 0);
  return finding.kind === "undefinedRead" && readsNodeData(doc, finding.location, finding.code);
}

/** 部品を人に見せる名前（見える文字 → 種類の名前）。 */
function nodeLabel(doc: ScreenDocument | null, location: string): string {
  const node = doc === null ? null : nodeAt(doc, location);
  if (node !== null) {
    for (const key of ["title", "label", "text", "placeholder"]) {
      const text = visibleText(node.props[key]);
      if (text !== null) return `「${text}」`;
    }
    return TYPE_NAMES[node.type] ?? "部品";
  }
  return "部品";
}

/** 1 手を文にする。 */
function stepText(doc: ScreenDocument | null, step: ExploreStep): string {
  const failed = step.outcomes.some((o) => o.startsWith("failure"));
  const suffix = failed ? "（うまくいかなかった）" : "";
  if (step.event === "data") {
    const name = step.location.replace(/^data\./, "");
    const status = isObject(step.value) ? step.value.status : null;
    if (status === "loading") return `データ「${name}」を読み込んでいる間`;
    if (status === "error") return `データ「${name}」を読み込めなかった`;
    return `データ「${name}」が届いた`;
  }
  if (step.location.startsWith("navigation.search")) return step.event === "input" ? `検索欄に入れた${suffix}` : `検索した${suffix}`;
  if (step.location.startsWith("navigation.actions")) {
    const index = Number(step.location.split(".")[2]);
    const label = visibleText(doc?.navigation?.actions.find((a) => a.index === index)?.label);
    return `上のバーの${label === null ? "ボタン" : `「${label}」`}をタップした${suffix}`;
  }
  const label = nodeLabel(doc, step.location);
  if (step.event === "input") {
    const value = typeof step.value === "string" ? (step.value === "" ? "空" : `「${short(step.value)}」`) : step.value === true ? "オン" : step.value === false ? "オフ" : typeof step.value === "number" ? `「${step.value}」` : "ある値";
    return `${label}を${value}にした${suffix}`;
  }
  if (step.event.startsWith("menu.")) return `${label}のメニューから選んだ${suffix}`;
  if (step.event.startsWith("swipeActions.")) return `${label}を横に払ってボタンをタップした${suffix}`;
  if (step.event === "onSwipeLeft" || step.event === "onSwipeRight") return `${label}を払った${suffix}`;
  if (step.event === "onLongPress") return `${label}を長押しした${suffix}`;
  return `${label}をタップした${suffix}`;
}

/** 手順を「〜を押して、〜を入れたとき、」の形にする（手順が無ければ「画面を開いたとき、」）。 */
function whenText(doc: ScreenDocument | null, steps: readonly ExploreStep[]): string {
  if (steps.length === 0) return "画面を開いたとき、";
  return `${steps.map((s) => stepText(doc, s)).join(" → ")}とき、`;
}

/** 見つけたものを、運営の人に分かる文にする。 */
export function findingText(doc: ScreenDocument | null, finding: ExploreFinding): string {
  const when = whenText(doc, finding.steps);
  const where = finding.location.startsWith("navigation.") ? "上のバー" : nodeLabel(doc, ownerLocation(doc, finding.location));
  switch (finding.kind) {
    case "deadEnd":
      return `${when}押せるものが無くなり、先へ進めなくなります。`;
    case "neverOperable":
      return `${nodeLabel(doc, finding.location)}が、どんなときも押せません（出てこないか、押せないままです）。`;
    case "visibleOverlap": {
      // location は `<親>.children`、code は一緒に出た子の番号の並び。
      const names = [...new Set(finding.code.split(",").map((i) => nodeLabel(doc, `${finding.location}.${i}`)))];
      const which = names.length >= 2 ? `${names.join("と")}が` : "どちらか片方だけ出るはずのものが、";
      return `${when}${which}同時に出ます。`;
    }
    case "undefinedRead":
      return `${when}${where}に出す値が見つからず、空のまま出ます。`;
    case "typeMismatch":
      return `${when}${where}の計算や比べ方が合わず、空のまま出ます。`;
    default: {
      // 押した手そのものの中で出た報告は、押した部品の名前を繰り返さない。
      const last = finding.steps[finding.steps.length - 1];
      if (last !== undefined && finding.location.startsWith(`${last.location}.`)) return `${when}うまく動かないことがあります。`;
      return `${when}${where}でうまく動かない所があります。`;
    }
  }
}

/**
 * names の画面（下書き）の押せる所を全部たどり、困る所を知らせにする。screens は画面名 → 下書き、library は部品の束をまとめた表。
 * 読めない画面は知らせない（スキーマの検査が知らせる）。時間切れ・大きすぎて途中でやめた画面は unchecked に入れる。
 */
export async function exploreRelease(
  names: readonly string[],
  screens: ReadonlyMap<string, Json | null>,
  library: JsonObject,
  signal?: AbortSignal,
): Promise<ExploreReport> {
  const list = names.flatMap((name) => {
    const json = screens.get(name);
    return json === undefined || json === null ? [] : [{ name, json }];
  });
  const components = { components: library };
  let cache = CACHE.get(library);
  if (cache === undefined || cache.size > MAX_CACHED) {
    cache = new Map();
    CACHE.set(library, cache);
  }
  const outcomes = await exploreScreens(list, {
    library: components,
    timeoutMs: TIMEOUT_MS,
    deadline: Date.now() + TOTAL_MS,
    yieldMs: YIELD_MS,
    cache,
    ...(signal === undefined ? {} : { signal }),
  });
  const notices: ExploreNotice[] = [];
  const unchecked: string[] = [];
  for (const outcome of outcomes) {
    if (outcome.timedOut || outcome.result?.truncated === true) unchecked.push(outcome.name);
    if (outcome.result === null || outcome.result.findings.length === 0) continue;
    let doc: ScreenDocument | null = null;
    try {
      doc = parseScreenDocument(screens.get(outcome.name) ?? null, components);
    } catch (error) {
      if (!(error instanceof ScreenDocumentError)) throw error;
    }
    const seen = new Set<string>();
    for (const finding of outcome.result.findings) {
      // エディタにはデータの見本が無い。
      if (isUncertainFinding(doc, finding, false)) continue;
      const text = findingText(doc, finding);
      if (seen.has(text)) continue;
      if (seen.size >= MAX_PER_SCREEN) break;
      seen.add(text);
      notices.push({ screen: outcome.name, text, detail: `${finding.kind} ${finding.code}（${finding.location}）` });
    }
  }
  return { notices, unchecked };
}

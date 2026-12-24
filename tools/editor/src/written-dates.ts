// 式の中に書いてある日時（カウントダウンの終わりなど。`timestamp('2026-12-31T23:59:59+09:00')`）を抜き出し、式を見せずに選び直せるようにする。
// 同じ日時は、残り時間・終わった後の文字・出す条件など何か所にも書いてあるので、まとめて替える。React に触れない。

import { copyObject, escapeToken, isObject, put, type Json, type JsonObject } from "./json.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { differsFrom, endFromText, writtenEnds } from "./end-days.ts";
import { hiddenByPeriod, periodOf, stampIn, type Period } from "./period.ts";
import { parsePointer } from "./navigation.ts";
import type { Leftover } from "./release-leftovers.ts";
import { shownTexts } from "./text-search.ts";
import { nodeAt, type Path } from "./tree.ts";
import { timestamp } from "./time-format.ts";

const LITERAL = /(\btimestamp\(\s*)(["'])([^"'\\]+)\2(?=\s*\))/g;

/** 残り時間を数える形（日時から今を引く）。始まりの日時や、出す条件の日時とは分ける。 */
const COUNTDOWN = /\btimestamp\(\s*(["'])([^"'\\]+)\1\s*\)\s*-\s*env\.now\b/g;

/** 文字の中の、読める日時（書いてある順。同じ日時は 1 つ）。 */
function datesInText(text: string, countdown: boolean): string[] {
  if (!text.includes("${")) return [];
  const found = countdown ? [...text.matchAll(COUNTDOWN)].map((match) => match[2] ?? "") : [...text.matchAll(LITERAL)].map((match) => match[3] ?? "");
  return [...new Set(found)].filter((stamp) => timestamp([stamp]) !== null);
}

/** 値の中の文字を順に [change] に通した写し。 */
function mapTexts(value: Json, change: (text: string) => string): Json {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) return value.map((item) => mapTexts(item, change));
  if (!isObject(value)) return value;
  const copy = copyObject(value);
  for (const [key, child] of Object.entries(value)) put(copy, key, mapTexts(child as Json, change));
  return copy;
}

/** 値（文字・オブジェクト・配列）の中の日時（書いてある順）。[countdown] なら、残り時間を数えている日時だけ。 */
export function writtenDates(value: Json | undefined, countdown = false): string[] {
  const found = new Set<string>();
  if (value !== undefined)
    mapTexts(value, (text) => {
      for (const stamp of datesInText(text, countdown)) found.add(stamp);
      return text;
    });
  return [...found];
}

/** 部品の締め切り（expiresAt。仕様 1.1 節）を [change] に通した写し。式で書いた締め切りはふつうの文字と同じに扱う。 */
function mapDeadlines(value: Json, change: (stamp: string) => string): Json {
  if (Array.isArray(value)) return value.map((item) => mapDeadlines(item, change));
  if (!isObject(value)) return value;
  const copy = copyObject(value);
  for (const [key, child] of Object.entries(value)) put(copy, key, key === "expiresAt" && typeof value.type === "string" && typeof child === "string" ? change(child) : mapDeadlines(child as Json, change));
  return copy;
}

/** 値の中の日時 [from] を、締め切り（expiresAt）も含めて全部 [to] に替える。 */
export function replaceDate(value: Json, from: string, to: string): Json {
  return mapDates(value, (stamp) => (stamp === from ? to : stamp));
}

/** 値の中の日時を、締め切り（expiresAt）も含めて全部 [change] に通した写し。読めない日時はそのまま。 */
export function mapDates(value: Json, change: (stamp: string) => string): Json {
  const next = (stamp: string): string => (timestamp([stamp]) === null ? stamp : change(stamp));
  return mapTexts(mapDeadlines(value, (stamp) => (stamp.includes("${") ? stamp : next(stamp))), (text) => (text.includes("${") ? text.replace(LITERAL, (_, head: string, quote: string, stamp: string) => `${head}${quote}${next(stamp)}${quote}`) : text));
}

/** この数までの文字の小さなまとまりなら、外の枠を選んだときも中の日時の欄を出す（画面全体の枠では出さない）。 */
const SMALL_GROUP = 6;

/** 小さなまとまり [node] の中の、残り時間の終わり（1 つに決まるときだけ）。 */
function groupEnd(node: JsonObject | null): string | null {
  if (node === null) return null;
  const [only, more] = writtenDates(node, true);
  return only !== undefined && more === undefined && shownTexts({ body: node }).length <= SMALL_GROUP ? only : null;
}

/** 選び直せる日時と、替える範囲（scope はまとまりの場所。null なら画面の中で全部）。 */
export interface EditableDates {
  dates: string[];
  scope: Path | null;
}

/**
 * [path] の部品を選んだときに選び直せる日時。
 * - 自分に書いてあるもの：残り時間が別の場所にも分かれていることがあるので、画面の中で全部まとめて替える。
 * - 小さなまとまり（カウントダウンを置いた直後は外の枠が選ばれている）：中の残り時間の終わり。同じ日時のほかの物は変えない。
 * - まとまりの中の「終了まで」「終了しました」：1 つだけ期間を変えると食い違うので、まとまりごと替える。
 */
export function datesAt(root: Json, path: Path): EditableDates {
  const node = nodeAt(root, path);
  if (node === null) return { dates: [], scope: null };
  const own = writtenDates([node.props ?? null, node.args ?? null]);
  if (own.length > 0) return { dates: own, scope: null };
  const inside = groupEnd(node);
  if (inside !== null) return { dates: [inside], scope: path };
  const parent = path.slice(0, -1);
  const around = path.length === 0 ? null : groupEnd(nodeAt(root, parent));
  return around !== null && writtenDates(node.visible).includes(around) ? { dates: [around], scope: parent } : { dates: [], scope: null };
}

/** まとまりの中に、終わる前の物と終わった後の物の両方があるか。 */
export function hasAfter(node: Json, stamp: string): boolean {
  if (Array.isArray(node)) return node.some((child) => hasAfter(child, stamp));
  if (!isObject(node)) return false;
  return (typeof node.visible === "string" && node.visible.includes(`env.now >= timestamp('${stamp}')`)) || hasAfter(node.children ?? null, stamp);
}

/** 日時の欄で選んだ [stamp] に、元の日時 [from] の秒を写す（「23:59:59 まで」の日だけを変えたとき、1 分早く終わらないように）。分まで変えたときは 0 秒のまま。 */
export function keepSeconds(stamp: string, from: string): string {
  const minute = /T\d{2}:(\d{2}):(\d{2})/;
  const [before, after] = [minute.exec(from), minute.exec(stamp)];
  if (before === null || after === null || before[1] !== after[1]) return stamp;
  return stamp.replace(minute, (whole) => `${whole.slice(0, -2)}${before[2]}`);
}

/** 画面の中の、日時 [stamp] を書いてある値の数。 */
export function countDate(document: Json, stamp: string): number {
  let count = 0;
  mapDeadlines(document, (deadline) => {
    if (deadline === stamp) count++;
    return deadline;
  });
  mapTexts(document, (text) => {
    if (datesInText(text, false).includes(stamp)) count++;
    return text;
  });
  return count;
}

/**
 * 「12.31 (木) 23:59 まで」のように終わりの日を書いた文字のうち、画面の残り時間の終わりのどれとも日が違うもの（日時だけを変えて、文字を直し忘れたとき）。
 * 0 時ちょうどに終わるなら、前の日を書いていてもよい。残り時間を出していない画面では何も言わない。
 */
export function staleDayTexts(document: Json, timeZone: string | undefined): Array<{ text: string; at: string }> {
  const ends = countdownEnds(document);
  if (ends.length === 0) return [];
  return shownTexts(document).filter(({ text, at }) => {
    if (!differsFrom(text, ends, timeZone, true)) return false;
    // 自分の期間の終わりと合っている文字は、残り時間とは別のお知らせ。
    const own = periodEndAt(document, at);
    return own === null || differsFrom(text, [own], timeZone);
  });
}

/**
 * 文字 [at] が、包む部品の期間でいつ消えるか（ミリ秒。入れ子ならいちばん早いもの）。終わりが無い・期間の外だけ出す部品（終了のお知らせ）の
 * 中なら null。
 */
function periodEndAt(document: Json, at: string): number | null {
  let current: Json | undefined = document;
  let end: number | null = null;
  for (const token of parsePointer(at) ?? []) {
    if (isObject(current) && typeof current.type === "string" && current.visible !== undefined) {
      const period = periodOf(current.visible);
      if (period?.outside === true) return null;
      const own = period === null || period.end === null ? Number.NaN : Date.parse(period.end);
      if (Number.isFinite(own)) end = end === null ? own : Math.min(end, own);
    }
    current = isObject(current) && Object.hasOwn(current, token) ? (current[token] as Json) : Array.isArray(current) ? current[Number(token)] : undefined;
  }
  return end;
}

const countdownEnds = (document: Json): number[] => writtenDates(document, true).map((stamp) => timestamp([stamp]) as number);

/** 画面の、出す期間の終わりと違う日を書いた文字（期間を延ばして、バナーの「12 月 31 日まで」を直し忘れたとき）。残り時間の終わりと合うものは外す。 */
export function stalePeriodTexts(document: Json, timeZone: string | undefined): Array<{ text: string; at: string }> {
  const counts = countdownEnds(document);
  return shownTexts(document).filter(({ text, at }) => {
    const end = periodEndAt(document, at);
    return end !== null && differsFrom(text, [end], timeZone) && (counts.length === 0 || differsFrom(text, counts, timeZone, true));
  });
}

/** 文字を何個まで持つ部品なら、中の 1 つの日付で部品ごと消すことを勧めるか（多ければ、バナーでなく画面の広い範囲かもしれない）。 */
const OFFER_TEXTS = 5;

/**
 * 期間の終わりを決めていない部品 [node] の文字に終わりの日が書いてあれば、その文字と、終わりにする日時（datetime-local の値と、書く値）。
 * 決まらない・ほかの時刻の条件がある・中の部品が自分の期間を持つなら null。
 */
export function periodOffer(node: JsonObject, period: Period, now: number, timeZone: string | undefined): { text: string; local: string; stamp: string } | null {
  if (period.end !== null || period.outside === true || (period.rest ?? "").includes("env.now")) return null;
  const { visible: _visible, ...inner } = node;
  if (/"visible":"[^"]*env\.now/.test(JSON.stringify(inner))) return null;
  const all = shownTexts({ body: node });
  const texts = all.length > OFFER_TEXTS ? all.filter(({ at }) => /^\/body\/(?:props|args)\//.test(at)) : all;
  const dated = texts.filter(({ text }) => writtenEnds(text).length > 0).map(({ text }) => ({ text, local: endFromText(text, now, timeZone) }));
  const [first] = dated;
  if (first === undefined || first.local === null || dated.some(({ local }) => local !== first.local)) return null;
  const stamp = stampIn(first.local, timeZone);
  if (typeof stamp !== "string" || (period.start !== null && Date.parse(period.start) >= Date.parse(stamp))) return null;
  return { text: first.text, local: first.local, stamp };
}

/** 公開する画面の、残り時間・出す期間の終わりと違う日を書いた文字（画面ごとに 1 行ずつ）。 */
export function staleDays(screens: ReadonlyArray<{ name: string; draft: Json | null }>, timeZone: string | undefined, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name, draft }) => {
    if (draft === null) return [];
    const line = (found: ReadonlyArray<{ text: string; at: string }>, what: string): Leftover[] =>
      found[0] === undefined ? [] : [{ screen: name, at: found[0].at, text: `画面「${labelOf(name)}」の「${found[0].text}」${found.length > 1 ? `など ${found.length} か所` : ""}の日付が、${what}の終わりと違うようです。直し忘れていないか確かめてください` }];
    const periods = stalePeriodTexts(draft, timeZone);
    return [...line(periods, "出す期間"), ...line(staleDayTexts(draft, timeZone).filter(({ at }) => !periods.some((other) => other.at === at)), "残り時間（カウントダウン）")];
  });
}

/** 公開する画面の、もう過ぎた日時までの残り時間を出している部品（前のセールの画面を写して、日時を直し忘れたとき）。画面ごとに初めの 1 つ。 */
export function pastCountdowns(screens: ReadonlyArray<{ name: string; draft: Json | null }>, now: number, labelOf: (name: string) => string, show: (stamp: string) => string): Leftover[] {
  const visit = (value: Json, at: string, siblings: Json = null): { at: string; stamp: string } | null => {
    if (Array.isArray(value)) {
      for (const [i, child] of value.entries()) {
        const found = visit(child, `${at}/${i}`, value);
        if (found !== null) return found;
      }
      return null;
    }
    if (!isObject(value)) return null;
    // 期間が終わって出なくなった部品の中は、お客さんに見えない。
    if (hiddenByPeriod(value.visible, now)) {
      // 残り時間が消えて、隣に「終了しました」が出ているもの（カウントダウンのテンプレ）は、お客さんに終わったものとして見える。
      const own = writtenDates([value.props ?? null, value.args ?? null], true).find((date) => writtenDates(value.visible).includes(date) && hasAfter(siblings, date));
      return own === undefined ? null : { at, stamp: own };
    }
    for (const key of ["props", "args"]) {
      const stamp = writtenDates(value[key], true).find((date) => (timestamp([date]) as number) <= now);
      if (typeof value.type === "string" && stamp !== undefined) return { at, stamp };
    }
    for (const [key, child] of Object.entries(value)) {
      const found = visit(child as Json, `${at}/${escapeToken(key)}`);
      if (found !== null) return found;
    }
    return null;
  };
  return screens.flatMap(({ name, draft }) => {
    const found = draft === null ? null : visit(withoutHidden(draft), "");
    return found === null ? [] : [{ screen: name, at: found.at, text: `画面「${labelOf(name)}」の残り時間（カウントダウン）の終わりが、もう過ぎています（${show(found.stamp)}）。新しいセールなどに使うなら、終わりの日時を選び直してください` }];
  });
}

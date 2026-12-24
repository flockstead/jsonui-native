// 置いた部品の公開期間（出す期間）。部品の visible の式の先頭に、アプリの時計（env.now）と比べる条件として書く。
// 形は `${env.now >= timestamp('始まり') && env.now < timestamp('終わり') && (ほかの条件)}`。始まり・終わりはどちらかだけでもよい。
// 終わりの時刻ちょうどからは出さない。時刻は時差の付いた日時（timestamp の読み方。仕様 5 節）で書く。
// ライブラリ・スキーマは変えない（visible と env.now・timestamp だけで書ける）。React に触れない。

import type { Json } from "./json.ts";
import { canParse, parseExpression, segments } from "./sample.ts";

export interface Period {
  /** 出し始める時刻（時差の付いた日時）。決めていなければ null。 */
  start: string | null;
  /** 出すのをやめる時刻。決めていなければ null。 */
  end: string | null;
  /** 期間のほかの条件（式の中身。無ければ null）。 */
  rest: string | null;
  /** 期間の外だけ出す（開催前・終了のお知らせ）。`!(期間) && (ほか)` と書く。省くと false。 */
  outside?: boolean;
}

/** 時差の付いた日時（2026-12-20T00:00:00+09:00 など）。 */
const STAMP = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:\\d{2})";
const START = new RegExp(`^env\\.now >= timestamp\\('(${STAMP})'\\)(?: && |$)`);
const END = new RegExp(`^env\\.now < timestamp\\('(${STAMP})'\\)(?: && |$)`);

function wholeExpression(value: string): string | null {
  const parts = segments(value);
  const [only] = parts;
  return parts.length === 1 && only?.kind === "expression" && value === `\${${only.source}}` ? only.source : null;
}

/** 外側のかっこ 1 組が全体を包んでいれば外す（期間とつなぐときに付けたもの）。 */
function unwrap(text: string): string {
  if (!text.startsWith("(") || !text.endsWith(")")) return text;
  // 文字の定数の中のかっこは数えない。
  const code = text.replace(/'(?:\\.|[^'\\])*'/g, (literal) => " ".repeat(literal.length));
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    if (depth === 0 && i < text.length - 1) return text;
  }
  return text.slice(1, -1);
}

/** visible から公開期間を読む。期間の形で書かれていなければ start・end は null（条件は全部 rest に入る）。式でない visible は null。 */
export function periodOf(visible: Json | undefined): Period | null {
  if (visible === undefined) return { start: null, end: null, rest: null };
  if (typeof visible !== "string") return null;
  const whole = wholeExpression(visible);
  if (whole === null) return null;
  const outside = negated(whole);
  if (outside !== null) {
    const inner = readPeriod(outside.inner);
    if (inner !== null && (outside.after === "" || joinsWithAnd(outside.after)) && inner.text === "" && (inner.start !== null || inner.end !== null)) {
      return { start: inner.start, end: inner.end, rest: outside.after === "" ? null : unwrap(outside.after), outside: true };
    }
  }
  const read = readPeriod(whole);
  if (read === null) return { start: null, end: null, rest: whole };
  const { start, end, text } = read;
  const rest = text === "" ? null : start !== null || end !== null ? unwrap(text) : text;
  return { start, end, rest };
}

/** 先頭の期間の条件を読み、残りの文字を返す。 */
function readPeriod(source: string): { start: string | null; end: string | null; text: string } | null {
  let text = source;
  const start = START.exec(text);
  if (start !== null) text = text.slice(start[0].length);
  const end = END.exec(text);
  if (end !== null) text = text.slice(end[0].length);
  // 続きに `||`・`??`・`? :` がかっこ無しであれば、期間は式の全体に掛かっていない（`期間 && a || b`）。期間とは読まない。
  if (text !== "" && (start !== null || end !== null) && !joinsWithAnd(text)) return null;
  return { start: start?.[1] ?? null, end: end?.[1] ?? null, text };
}

/** 式の続き [text] が、前の `&&` に全体でつながるか。 */
function joinsWithAnd(text: string): boolean {
  if (unwrap(text) !== text) return true;
  const ast = parseExpression(text);
  return ast !== null && ast.kind !== "cond" && !(ast.kind === "binary" && (ast.op === "||" || ast.op === "??"));
}

/** `!(…)` で始まれば、かっこの中と、後ろの ` && ` の先。 */
function negated(source: string): { inner: string; after: string } | null {
  if (!source.startsWith("!(")) return null;
  let depth = 0;
  for (let i = 1; i < source.length; i++) {
    const c = source[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    if (depth === 0) {
      const after = source.slice(i + 1);
      if (after === "") return { inner: source.slice(2, i), after: "" };
      if (after.startsWith(" && ")) return { inner: source.slice(2, i), after: after.slice(4) };
      return null;
    }
  }
  return null;
}

/** 公開期間とほかの条件から visible を作る。どれも無ければ undefined（いつも出す）。 */
export function visibleOf(period: Period): Json | undefined {
  const window: string[] = [];
  if (period.start !== null) window.push(`env.now >= timestamp('${period.start}')`);
  if (period.end !== null) window.push(`env.now < timestamp('${period.end}')`);
  const parts = period.outside === true && window.length > 0 ? [`!(${window.join(" && ")})`] : window;
  const rest = period.rest?.trim() ?? "";
  if (rest !== "") parts.push(parts.length > 0 ? `(${rest})` : rest);
  if (parts.length === 0) return undefined;
  const source = parts.join(" && ");
  return canParse(source) ? `\${${source}}` : undefined;
}

/** 期間を書ける visible か（式でない visible・true/false は期間とつなげない）。 */
export function canHavePeriod(visible: Json | undefined): boolean {
  return periodOf(visible) !== null;
}

/**
 * datetime-local の値（端末の時刻）を、端末の時差の付いた日時にする（`2026-12-20T00:00` と +540 分 → `2026-12-20T00:00:00+09:00`）。
 * 空は null、読めなければ undefined。offsetMinutes は UTC からの進み（Date の getTimezoneOffset の符号を返したもの）。
 */
export function stampOf(local: string, offsetMinutes: number): string | null | undefined {
  if (local === "") return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(local);
  if (match === null || !Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 14 * 60) return undefined;
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(offsetMinutes);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${match[1]}:${match[2] ?? "00"}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** datetime-local の値を、[timeZone]（無ければ端末）の時計の時刻として読んだ、時差の付いた日時。空は null、読めなければ undefined。 */
export function stampIn(local: string, timeZone: string | undefined): string | null | undefined {
  const offset = local === "" ? 0 : timeZone === undefined ? -new Date(local).getTimezoneOffset() : (zoneOffsetAt(timeZone, local) ?? Number.NaN);
  return stampOf(local, offset);
}

/**
 * 時差の付いた日時を、datetime-local の値（分まで）にする。読めなければ空。
 * [timeZone]（IANA の名前）があればその時間帯の時刻で、無ければ端末の時刻で出す。
 */
export function localOf(stamp: string | null, timeZone?: string): string {
  if (stamp === null) return "";
  const date = new Date(stamp);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  if (timeZone !== undefined) {
    const p = zoneParts(timeZone, date.getTime());
    if (p !== null) return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * datetime-local の値 [local] を、[timeZone] の時計の時刻として読んだときの UTC からの進み（分）。
 * 夏時間の切り替わりの前後もその時刻の進みを返す。時間帯を読めない・値を読めなければ null。
 */
export function zoneOffsetAt(timeZone: string, local: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (match === null) return null;
  const wall = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  const offsetAt = (utc: number): number | null => {
    const p = zoneParts(timeZone, utc);
    return p === null ? null : (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(utc / 60_000) * 60_000) / 60_000;
  };
  const first = offsetAt(wall);
  if (first === null) return null;
  const second = offsetAt(wall - first * 60_000);
  return second ?? first;
}

/** [utc] の時刻の、[timeZone] での年月日・時分（時間帯を読めなければ null）。 */
function zoneParts(timeZone: string, utc: number): { year: number; month: number; day: number; hour: number; minute: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(utc);
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? NaN);
    const out = { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
    return Object.values(out).every(Number.isFinite) ? out : null;
  } catch {
    return null;
  }
}

/** 時間帯の、運営の人が読む名前（「日本標準時」など。読めなければ IANA の名前）。 */
export function zoneName(timeZone: string): string {
  try {
    const part = new Intl.DateTimeFormat("ja-JP", { timeZone, timeZoneName: "longGeneric" }).formatToParts(0).find((p) => p.type === "timeZoneName");
    return part?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

/** 今の時刻から見た段階（キャンバスの印・欄の一言）。 */
export function periodPhase(period: Pick<Period, "start" | "end">, now: number): "none" | "upcoming" | "live" | "ended" {
  if (period.start === null && period.end === null) return "none";
  const start = period.start === null ? null : Date.parse(period.start);
  const end = period.end === null ? null : Date.parse(period.end);
  if (start !== null && Number.isFinite(start) && now < start) return "upcoming";
  if (end !== null && Number.isFinite(end) && now >= end) return "ended";
  return "live";
}

/**
 * visible に書いた公開期間のために、[now] の日時では出ないと決まるか（期間の外。「期間の外だけ出す」なら期間の中）。
 * 期間のほかに、まだ無い取得したデータの条件が付いていても、期間だけで決まる。
 */
export function hiddenByPeriod(visible: Json | undefined, now: number): boolean {
  const period = periodOf(visible);
  if (period === null) return false;
  const phase = periodPhase(period, now);
  return phase !== "none" && (phase === "live") === (period.outside === true);
}

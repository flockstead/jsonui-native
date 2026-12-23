// 時刻の差（仕様 5.4 節の timestamp・durationParts・formatDuration・relativeTime）。コアの JsonUITimeFunctions と同じ規則で、
// 見本の評価器が使う。今の時刻は読まない（引数で渡す）。
import { daysFrom, language, parseMoment } from "./date-format.ts";
import type { Json } from "./json.ts";

const MAX_MILLIS = 1e15;

/** 数値（絶対値が 1e15 以下）か、時差の付いた日時の文字列をミリ秒に。読めなければ null。 */
function millis(v: Json | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) <= MAX_MILLIS ? v : null;
  if (typeof v !== "string") return null;
  const m = parseMoment(v);
  if (m === null || m.offset === undefined) return null;
  return (daysFrom(m.date) * 1440 + m.minutes - m.offset) * 60000 + m.second * 1000 + m.millisecond;
}

/** 差（ミリ秒）を秒に。負は 0、小数の秒は切り捨てる。 */
function seconds(v: Json | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > MAX_MILLIS * 2) return null;
  return v <= 0 ? 0 : Math.floor(v / 1000);
}

export function timestamp(args: readonly Json[]): Json {
  return args.length === 1 ? millis(args[0]) : null;
}

export function durationParts(args: readonly Json[]): Json {
  const t = args.length === 1 ? seconds(args[0]) : null;
  if (t === null) return null;
  return { days: Math.floor(t / 86400), hours: Math.floor(t / 3600) % 24, minutes: Math.floor(t / 60) % 60, seconds: t % 60 };
}

/** 書式の字・その単位の秒の数・続けて書ける数の上限。大きい順。 */
const UNITS: ReadonlyArray<readonly [string, number, number]> = [
  ["d", 86400, 1],
  ["H", 3600, 2],
  ["m", 60, 2],
  ["s", 1, 2],
];

export function formatDuration(args: readonly Json[]): Json {
  const [ms, pattern] = args;
  const t = args.length === 2 ? seconds(ms) : null;
  if (t === null || typeof pattern !== "string" || pattern === "") return null;
  const cps = [...pattern];
  const pieces: (string | readonly [number, number])[] = [];
  let i = 0;
  while (i < cps.length) {
    const c = cps[i] ?? "";
    if (c === "'") {
      if (cps[i + 1] === "'") {
        pieces.push("'");
        i += 2;
        continue;
      }
      i++;
      let text = "";
      let closed = false;
      while (i < cps.length) {
        if (cps[i] === "'") {
          if (cps[i + 1] === "'") {
            text += "'";
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        text += cps[i];
        i++;
      }
      if (!closed) return null;
      pieces.push(text);
      continue;
    }
    if (!/^[A-Za-z]$/.test(c)) {
      pieces.push(c);
      i++;
      continue;
    }
    let count = 1;
    while (cps[i + count] === c) count++;
    const index = UNITS.findIndex((u) => u[0] === c);
    if (index < 0 || count > (UNITS[index]?.[2] ?? 0)) return null;
    pieces.push([index, count]);
    i += count;
  }
  const present = new Set(pieces.flatMap((p) => (typeof p === "string" ? [] : [p[0]])));
  return pieces
    .map((p) => {
      if (typeof p === "string") return p;
      const [index, count] = p;
      const size = UNITS[index]?.[1] ?? 1;
      let value = Math.floor(t / size);
      // 書式にある、すぐ上の単位で割った余りにする。
      for (let k = index - 1; k >= 0; k--) {
        if (present.has(k)) {
          value %= (UNITS[k]?.[1] ?? 1) / size;
          break;
        }
      }
      return String(value).padStart(count, "0");
    })
    .join("");
}

export function relativeTime(args: readonly Json[]): Json {
  const [time, now, tag] = args;
  if (args.length !== 2 && args.length !== 3) return null;
  const a = millis(time);
  const b = millis(now);
  if (a === null || b === null) return null;
  if (args.length === 3 && tag !== null && typeof tag !== "string") return null;
  const lang = typeof tag === "string" ? language(tag) : "en";
  const diff = a - b;
  const future = diff > 0;
  const t = Math.floor(Math.abs(diff) / 1000);
  if (t < 60) return lang === "ja" ? (future ? "まもなく" : "たった今") : future ? "in a moment" : "just now";
  const days = Math.floor(t / 86400);
  const [n, ja, en] =
    t < 3600 ? [Math.floor(t / 60), "分", "minute"] : t < 86400 ? [Math.floor(t / 3600), "時間", "hour"] : days < 30 ? [days, "日", "day"] : days < 365 ? [Math.floor(days / 30), "か月", "month"] : [Math.floor(days / 365), "年", "year"];
  if (lang === "ja") return `${n}${ja}${future ? "後" : "前"}`;
  const unit = n === 1 ? en : `${en}s`;
  return future ? `in ${n} ${unit}` : `${n} ${unit} ago`;
}

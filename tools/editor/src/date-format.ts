// 日付と時刻の整形（仕様 5.4 節の formatDate）。コアの JsonUIDateFunctions・JsonUIDateFormat と同じ規則で、見本の評価器が使う。
// 端末のロケール・タイムゾーンは使わない（Date も使わない。暦の計算は下の整数の式だけ）。
import type { Json } from "./json.ts";

const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const JA_DAYS = ["日", "月", "火", "水", "木", "金", "土"];
/** 書式の字ごとの、続けて書ける数の上限。 */
const LIMITS: Readonly<Record<string, number>> = { y: 4, M: 4, d: 2, E: 4, H: 2, h: 2, m: 2, s: 2, a: 1 };
const MOMENT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

type Lang = "en" | "ja";
type Token = { kind: "lit"; text: string } | { kind: string; count: number };
export interface Civil {
  year: number;
  month: number;
  day: number;
}

/** `formatDate(値, 書式)`・`formatDate(値, 書式, 言語)`・`formatDate(値, 書式, 言語, 時差)`。読めなければ null。 */
export function formatDate(args: readonly Json[]): Json {
  const [value, pattern, tag, zone] = args;
  if (args.length < 2 || args.length > 4 || typeof value !== "string" || typeof pattern !== "string") return null;
  const moment = parseMoment(value);
  if (moment === null) return null;
  let date: Civil | null = moment.date;
  let minutes = moment.minutes;
  const { second, offset: own } = moment;
  let lang: Lang = "en";
  if (args.length >= 3 && tag !== null) {
    if (typeof tag !== "string") return null;
    lang = language(tag);
  }
  if (args.length === 4 && zone !== null) {
    if (typeof zone !== "string") return null;
    const target = offset(zone);
    if (target === null) return null;
    if (own !== undefined) {
      const total = daysFrom(date) * 1440 + minutes - own + target;
      const day = Math.floor(total / 1440);
      date = fromDays(day);
      if (date === null) return null;
      minutes = total - day * 1440;
    }
  }
  const tokens = parse(pattern);
  if (tokens === null) return null;
  return render(tokens, date, Math.floor(minutes / 60), minutes % 60, second, lang);
}

/** 読んだ日時。offset は値に書いてあった時差（分。無ければ undefined）。millisecond は小数の秒の上 3 桁。 */
export interface Moment {
  date: Civil;
  minutes: number;
  second: number;
  millisecond: number;
  offset: number | undefined;
}

/** `YYYY-MM-DD`、または `YYYY-MM-DDTHH:mm`（`:ss`・小数の秒・`Z` か `±HH:MM` を続けてよい）。読めなければ null。 */
export function parseMoment(value: string): Moment | null {
  const m = MOMENT.exec(value);
  if (m === null) return null;
  const date = civil(Number(m[1]), Number(m[2]), Number(m[3]));
  const hour = Number(m[4] ?? 0);
  const minute = Number(m[5] ?? 0);
  const second = Number(m[6] ?? 0);
  if (date === null || hour > 23 || minute > 59 || second > 59) return null;
  const own = m[8] === undefined ? undefined : offset(m[8]);
  if (own === null || m[8] === "UTC") return null;
  return { date, minutes: hour * 60 + minute, second, millisecond: Number((m[7] ?? "").padEnd(3, "0").slice(0, 3)), offset: own };
}

function offset(zone: string): number | null {
  if (zone === "Z" || zone === "UTC") return 0;
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(zone);
  if (m === null || Number(m[2]) > 23 || Number(m[3]) > 59) return null;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** 言語のタグの最初の部分（ASCII の大文字だけを小文字にして比べる）。ja・en 以外は en。 */
export function language(tag: string): "en" | "ja" {
  const primary = (tag.split(/[-_]/, 1)[0] ?? "").replace(/[A-Z]/g, (c) => c.toLowerCase());
  return primary === "ja" ? "ja" : "en";
}

function civil(year: number, month: number, day: number): Civil | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  return day <= days ? { year, month, day } : null;
}

/** 1970-01-01 からの日数（H. Hinnant の days_from_civil）。 */
export function daysFrom({ year, month, day }: Civil): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function fromDays(days: number): Civil | null {
  const z = days + 719468;
  if (z < 0) return null;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return civil(yoe + era * 400 + (month <= 2 ? 1 : 0), month, day);
}

/** 書式の文字列を字と文字の並びにする。使えない字・数・閉じていない `'`・空は null。 */
function parse(pattern: string): Token[] | null {
  if (pattern === "") return null;
  const cps = [...pattern];
  const out: Token[] = [];
  let i = 0;
  while (i < cps.length) {
    const c = cps[i] ?? "";
    if (c === "'") {
      if (cps[i + 1] === "'") {
        out.push({ kind: "lit", text: "'" });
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
      out.push({ kind: "lit", text });
      continue;
    }
    if (!/^[A-Za-z]$/.test(c)) {
      out.push({ kind: "lit", text: c });
      i++;
      continue;
    }
    let count = 1;
    while (cps[i + count] === c) count++;
    const limit = LIMITS[c];
    if (limit === undefined || count > limit) return null;
    out.push({ kind: c, count });
    i += count;
  }
  return out;
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");

function render(tokens: readonly Token[], date: Civil, hour: number, minute: number, second: number, lang: Lang): string {
  // 曜日（0 が日曜）。1970-01-01 は木曜。
  const weekday = (((daysFrom(date) + 4) % 7) + 7) % 7;
  const month = EN_MONTHS[date.month - 1] ?? "";
  const dayName = EN_DAYS[weekday] ?? "";
  return tokens
    .map((t) => {
      if ("text" in t) return t.text;
      const n = t.count;
      switch (t.kind) {
        case "y":
          return n === 2 ? pad(date.year % 100, 2) : pad(date.year, n);
        case "M":
          return n <= 2 ? pad(date.month, n) : lang === "ja" ? `${date.month}月` : n === 4 ? month : month.slice(0, 3);
        case "d":
          return pad(date.day, n);
        case "E":
          return lang === "ja" ? (JA_DAYS[weekday] ?? "") + (n === 4 ? "曜日" : "") : n === 4 ? dayName : dayName.slice(0, 3);
        case "H":
          return pad(hour, n);
        case "h":
          return pad(hour % 12 === 0 ? 12 : hour % 12, n);
        case "m":
          return pad(minute, n);
        case "s":
          return pad(second, n);
        default:
          return lang === "ja" ? (hour < 12 ? "午前" : "午後") : hour < 12 ? "AM" : "PM";
      }
    })
    .join("");
}

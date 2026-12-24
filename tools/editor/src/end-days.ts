// お客さんに見える文字に書いた終わりの日（「12 月 31 日まで」「3/10 (水) 23:59 まで」）を読み、期間・残り時間の終わりと比べる。React に触れない。

import { localOf } from "./period.ts";

/**
 * 文字に書いた日付（「12.31 (木)」「12/31」「2026年12月31日」「2026-12-31」）。`.` は小数と、`-` は番号と見分けられないので、
 * 年・曜日・時刻のどれかが付くときだけ日付とみなす。
 */
const DAY = /(?<![\d./-])(?:(\d{4})\s*[年./-]\s*)?(\d{1,2})\s*([月./-])\s*(\d{1,2})(?![\d./-]*\d)(\s*日)?(?=(\s*[(（]?[月火水木金土日祝][)）曜]|\s*\d{1,2}[:時])?)/g;
const END_WORD = /まで|迄|終了|〆|締め?切/;

/** 月を省いた範囲の終わり（「12 月 28 日〜31 日まで」「12/28〜31 まで」）に月を補った、数字と記号を半角にそろえた文字。 */
const plainText = (text: string): string =>
  text.normalize("NFKC").replace(/(?<![\d./-])(\d{1,2})(\s*[月/]\s*)(\d{1,2}\s*日?\s*(?:[(][^)]{1,6}[)])?\s*(?:[〜~～–-]|から)\s*)(\d{1,2})(?!\s*[\d/月.:時年])/g, "$1$2$3$1/$4");

/** 文字に書いた終わりの日。year は書いてあるときだけ。 */
export interface EndDay {
  year: number | null;
  month: number;
  day: number;
}

/** 終わりの日として書いた日付（「3/1〜3/10 まで」なら 3/10）。 */
export function writtenEnds(text: string): EndDay[] {
  const plain = plainText(text);
  if (!END_WORD.test(plain)) return [];
  const all = [...plain.matchAll(DAY)].filter(([, year, month, mark, day, , context]) => Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31 && (mark === "月" || mark === "/" || year !== undefined || context !== undefined));
  // 「まで」がすぐ後ろに続く日付。前に書いてある（「締切：12/31」）なら、最後の日付。
  const ends = all.filter((match, i) => END_WORD.test(plain.slice(match.index + match[0].length, all[i + 1]?.index)));
  return (ends.length > 0 ? ends : all.slice(-1)).map(([, year, month, , day]) => ({ year: year === undefined ? null : Number(year), month: Number(month), day: Number(day) }));
}

const dayOf = (millis: number, timeZone: string | undefined): string => localOf(new Date(millis).toISOString(), timeZone).slice(0, 10);

/**
 * 文字に終わりの日が書いてあり、[ends]（ミリ秒）のどれの日とも違うか。ends の時刻ちょうどには終わっているので、その直前の日と比べる
 * （「12/31 まで」に合うのは 1/1 0:00 で、12/31 0:00 では 12/31 に一度も出ない）。[loose] なら、終わりの時刻の日でもよい（カウントダウン）。
 */
export function differsFrom(text: string, ends: readonly number[], timeZone: string | undefined, loose = false): boolean {
  const written = writtenEnds(text);
  if (written.length === 0) return false;
  const days = ends.flatMap((millis) => (loose ? [millis, millis - 1] : [millis - 1]).map((time) => dayOf(time, timeZone).split("-").map(Number)));
  return !written.some((end) => days.some(([year, month, day]) => month === end.month && day === end.day && (end.year === null || end.year === year)));
}

const DATE = "(?<![\\d./-])(?:(?<year>\\d{4})\\s*[年./-]\\s*)?(?<month>\\d{1,2})\\s*[月./-]\\s*(?<day>\\d{1,2})(?:\\s*日)?(?!\\d)";
const WEEKDAY = "(?:\\s*(?:\\([^)]{1,6}\\)|[月火水木金土日]曜日?))?";
const CLOCK = "(?:午前|午後|AM|PM)?\\s*\\d{1,2}(?::\\d{2}|\\s*時(?:\\s*\\d{1,2}\\s*分|半)?)\\s*(?:AM|PM)?";
const TIME = `(?:\\s*の?\\s*(?:${CLOCK}\\s*(?:[〜~～–-]|から)\\s*)?(?<time>${CLOCK}))?`;
/** 日付（と曜日・時刻）のすぐ後ろに「まで」が続く形と、「締切：12/31」で文が終わる形。間にほかの言葉があれば、別の話かもしれないので使わない。 */
const CERTAIN = [new RegExp(`${DATE}${WEEKDAY}${TIME}\\s*(?:に|で)?\\s*(?:まで|迄|終了|〆切?|締め?切り?)(?!しました|割|値)`, "gi"), new RegExp(`(?:締め?切り?|〆切?|終了)(?:日時?)?\\s*[:は]?\\s*${DATE}${WEEKDAY}${TIME}\\s*$`, "gi")];

/** 「23:59」「午後 6 時」「6:00 PM」を、0 時からの分にする。読めなければ null。24:00 は 1440。 */
function minutesOf(time: string): number | null {
  const match = /(\d{1,2})(?::(\d{2})|\s*時(?:\s*(\d{1,2})\s*分|(半))?)/.exec(time);
  if (match === null) return null;
  const minute = match[4] === undefined ? Number(match[2] ?? match[3] ?? 0) : 30;
  let hour = Number(match[1]);
  if (/午前|午後|AM|PM/i.test(time)) {
    if (hour > 12) return null;
    hour = (hour % 12) + (/午後|PM/i.test(time) ? 12 : 0);
  }
  const total = hour * 60 + minute;
  return minute < 60 && total <= 1440 ? total : null;
}

/** 年の書いていない日付をこれから来る日とみなす、今日からの日数の上限。これより先なら、もう過ぎた日を書いたままなのだと考える。 */
const MAX_DAYS_AHEAD = 183;

/**
 * 文字に書いた終わりの日から、期間の終わりの日時（datetime-local の値）を決める。時刻が無ければその日いっぱい（次の日の 0:00）。
 * 値として書くので、知らせ（differsFrom）より厳しく読む。日付が 1 つに決まらない・読めない書き方・無い日・もう過ぎた日なら null。
 */
export function endFromText(text: string, now: number, timeZone: string | undefined): string | null {
  const plain = plainText(text);
  const found = CERTAIN.flatMap((pattern) => [...plain.matchAll(pattern)]);
  const groups = found[0]?.groups;
  if (groups === undefined || found.length > 1 || writtenEnds(text).length !== 1) return null;
  const [month, day] = [Number(groups.month), Number(groups.day)];
  const minutes = groups.time === undefined ? 1440 : minutesOf(groups.time);
  if (minutes === null) return null;
  const today = dayOf(now, timeZone);
  const thisYear = Number(today.slice(0, 4));
  const dateIn = (year: number): number | null => {
    const time = Date.UTC(year, month - 1, day);
    return new Date(time).getUTCMonth() === month - 1 && new Date(time).getUTCDate() === day ? time : null;
  };
  const start = Date.parse(`${today}T00:00:00Z`);
  let date = dateIn(groups.year === undefined ? thisYear : Number(groups.year));
  if (groups.year === undefined && (date === null || date < start)) date = dateIn(thisYear + 1);
  if (date === null || (groups.year === undefined && date - start > MAX_DAYS_AHEAD * 86_400_000)) return null;
  const local = new Date(date + minutes * 60_000).toISOString().slice(0, 16);
  return local > localOf(new Date(now).toISOString(), timeZone) ? local : null;
}

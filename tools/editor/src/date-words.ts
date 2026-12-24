// 日付・カレンダー・「3 日前」に使う、言語ごとの言葉（仕様 5.4 節の表）。コアの SduiDateWords と同じ中身で、見本の描画が使う。

export type DateLanguage = "en" | "ja" | "zh-Hant" | "zh-Hans" | "ko";

export interface DateWords {
  /** `MMM`・`MMMM` の月の名前（1 月から）。 */
  readonly months: readonly string[];
  readonly longMonths: readonly string[];
  /** `E`・`EEEE` の曜日の名前（日曜から）。 */
  readonly weekdays: readonly string[];
  readonly longWeekdays: readonly string[];
  /** calendar の升目の上の曜日（日曜から）。 */
  readonly calendarWeekdays: readonly string[];
  readonly half: readonly [am: string, pm: string];
  /** calendar の月の見出し。 */
  readonly title: (year: number, month: string) => string;
  /** relativeTime の 1 分未満（前・後）。 */
  readonly now: readonly [past: string, future: string];
  /** relativeTime の単位（分・時間・日・月・年。1 のときと、ほか）。 */
  readonly units: readonly (readonly [one: string, other: string])[];
  readonly past: readonly [before: string, after: string];
  readonly future: readonly [before: string, after: string];
}

const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const short = (names: readonly string[]) => names.map((name) => name.slice(0, 3));
const numbered = (suffix: string) => Array.from({ length: 12 }, (_, i) => `${i + 1}${suffix}`);
const same = (...units: string[]) => units.map((unit) => [unit, unit] as const);

export const DATE_WORDS: Readonly<Record<DateLanguage, DateWords>> = {
  en: {
    months: short(EN_MONTHS),
    longMonths: EN_MONTHS,
    weekdays: short(EN_DAYS),
    longWeekdays: EN_DAYS,
    calendarWeekdays: short(EN_DAYS),
    half: ["AM", "PM"],
    title: (year, month) => `${month} ${year}`,
    now: ["just now", "in a moment"],
    units: ["minute", "hour", "day", "month", "year"].map((unit) => [` ${unit}`, ` ${unit}s`] as const),
    past: ["", " ago"],
    future: ["in ", ""],
  },
  ja: {
    months: numbered("月"),
    longMonths: numbered("月"),
    weekdays: ["日", "月", "火", "水", "木", "金", "土"],
    longWeekdays: ["日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日"],
    calendarWeekdays: ["日", "月", "火", "水", "木", "金", "土"],
    half: ["午前", "午後"],
    title: (year, month) => `${year}年${month}`,
    now: ["たった今", "まもなく"],
    units: same("分", "時間", "日", "か月", "年"),
    past: ["", "前"],
    future: ["", "後"],
  },
  "zh-Hant": {
    months: numbered("月"),
    longMonths: numbered("月"),
    weekdays: ["週日", "週一", "週二", "週三", "週四", "週五", "週六"],
    longWeekdays: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"],
    calendarWeekdays: ["日", "一", "二", "三", "四", "五", "六"],
    half: ["上午", "下午"],
    title: (year, month) => `${year}年${month}`,
    now: ["剛剛", "馬上"],
    units: same(" 分鐘", " 小時", " 天", " 個月", " 年"),
    past: ["", "前"],
    future: ["", "後"],
  },
  "zh-Hans": {
    months: numbered("月"),
    longMonths: numbered("月"),
    weekdays: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
    longWeekdays: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"],
    calendarWeekdays: ["日", "一", "二", "三", "四", "五", "六"],
    half: ["上午", "下午"],
    title: (year, month) => `${year}年${month}`,
    now: ["刚刚", "马上"],
    units: same("分钟", "小时", "天", "个月", "年"),
    past: ["", "前"],
    future: ["", "后"],
  },
  ko: {
    months: numbered("월"),
    longMonths: numbered("월"),
    weekdays: ["일", "월", "화", "수", "목", "금", "토"],
    longWeekdays: ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"],
    calendarWeekdays: ["일", "월", "화", "수", "목", "금", "토"],
    half: ["오전", "오후"],
    title: (year, month) => `${year}년 ${month}`,
    now: ["방금", "곧"],
    units: same("분", "시간", "일", "개월", "년"),
    past: ["", " 전"],
    future: ["", " 후"],
  },
};

/**
 * 言語のタグを、ASCII の大文字小文字を区別せずに読む。見るのは最初の部分で、中国語だけは 2 つ目の部分も見る（Hant・TW・HK・MO なら
 * 繁体字、ほか・無ければ簡体字）。対応していない言語は en。
 */
export function dateLanguage(tag: string): DateLanguage {
  const [primary, second] = tag.split(/[-_]/, 2).map((part) => part.replace(/[A-Z]/g, (c) => c.toLowerCase()));
  if (primary === "zh") return second !== undefined && ["hant", "tw", "hk", "mo"].includes(second) ? "zh-Hant" : "zh-Hans";
  return primary === "ja" || primary === "ko" ? primary : "en";
}

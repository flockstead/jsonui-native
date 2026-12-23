// 「日時で見る」（PreviewTime.tsx）の日時の読み書き。React に触れない。

/** datetime-local の値（端末の時刻）と、エポックからのミリ秒を行き来する。 */
export function localInputOf(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 読めなければ null。 */
export function msOfLocalInput(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return null;
  const ms = new Date(text).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** 選び始めの日時：明日の 0:00（セールの初日などを見るのに近い）。 */
export function nextMidnight(now: number): number {
  const date = new Date(now);
  date.setHours(24, 0, 0, 0);
  return date.getTime();
}

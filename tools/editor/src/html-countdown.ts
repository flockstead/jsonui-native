// カウントダウン（セールの残り時間など）を、env.now からの残りを出す式に写す（#787）。
// 締め切りは要素の data 属性・time の datetime から読み（html-snapshot.ts が `deadline` に入れる）、描いた数字が
// 「締め切り − 読んだ時刻（`capturedAt`）」と合うときだけ式にする（数字の並びの意味を、描いた値で確かめてから決める）。
// 時刻の扱いは式言語の既存の関数（formatDuration・%）だけで書き、今の時刻はライブラリが入れて進める env.now を使う。
import type { SnapshotBox } from "./html-snapshot-types.ts";

const SECOND = 1000;
const UNIT_MS = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 } as const;
type Unit = keyof typeof UNIT_MS;
/** 数字のかたまりの数ごとに試す単位の並び（大きい単位から）。 */
const LAYOUTS: Record<number, Unit[][]> = { 2: [["m", "s"], ["h", "m"]], 3: [["h", "m", "s"], ["d", "h", "m"]], 4: [["d", "h", "m", "s"]] };
/** 描いた数字と、締め切りまでの残りの食い違いとして許す秒（ページの JS が数字を書いてから読むまでの間）。最小の単位の分を足す。 */
export const COUNTDOWN_SLACK_SECONDS = 10;
/** 締め切りの箱から数字を探す深さ。 */
const MAX_DEPTH = 6;
const DIGITS = /^\d{1,3}$/;
/** 1 つの文字の中の「時:分:秒」「分:秒」（前に「3日」などの日が付いてもよい）。 */
const CLOCK = /(?:(\d{1,3})\s*日\s*)?(\d{1,3})[:：](\d{2})(?:[:：](\d{2}))?/d;
/** 1 つの文字の中の「3日4時間5分6秒」（日・時間は無くてもよい）。 */
const WORDS = /(?:(\d{1,3})\s*日\s*)?(?:(\d{1,3})\s*時間?\s*)?(\d{1,2})\s*分\s*(\d{1,2})\s*秒/d;

interface Clock {
  start: number;
  parts: Array<{ raw: string; unit: Unit; index: number }>;
}

/** 文字の中の時刻の並びを、数字ごとの単位と位置にする（無ければ undefined）。 */
function clockIn(text: string): Clock | undefined {
  // 数字のかたまりの番号ごとの単位（「分:秒」は 2・3 番目が分・秒）。
  for (const [pattern, unitsOf] of [
    [CLOCK, (m: RegExpExecArray): Unit[] => (m[4] !== undefined ? ["d", "h", "m", "s"] : ["d", "m", "s"])],
    [WORDS, (): Unit[] => ["d", "h", "m", "s"]],
  ] as const) {
    const m = pattern.exec(text);
    if (m === null || m.indices === undefined) continue;
    const units = unitsOf(m);
    const parts: Clock["parts"] = [];
    for (let i = 1; i <= 4; i++) {
      const raw = m[i];
      const span = m.indices[i];
      const unit = units[i - 1];
      if (raw === undefined || span === undefined || unit === undefined) continue;
      parts.push({ raw, unit, index: span[0] });
    }
    return { start: m.index, parts };
  }
  return undefined;
}

export type Countdown = { texts: Map<SnapshotBox, string> } | { reason: string };

/** 単位 `unit` を、並びの中ですぐ上の単位で割った余りとして出す式（いちばん大きい単位は全部）。 */
function part(deadline: number, units: Unit[], unit: Unit, digits: number): string {
  const index = units.indexOf(unit);
  const above = index > 0 ? units[index - 1] : undefined;
  const left = `${deadline} - env.now`;
  const value = above === undefined ? left : `(${left}) % ${UNIT_MS[above]}`;
  if (unit === "d") {
    // 日の書式は d だけなので、2 桁で描いていたら 10 日未満の前に 0 を足す。
    const pad = digits >= 2 ? `\${${left} < ${10 * UNIT_MS.d} ? '0' : ''}` : "";
    return `${pad}\${formatDuration(${value}, 'd')}`;
  }
  const letter = unit === "h" ? "H" : unit;
  return `\${formatDuration(${value}, '${digits >= 2 ? letter + letter : letter}')}`;
}

/** 描いた数字の並びが、残り `left`（ms）を単位 `units` で書いたものと合うか。 */
function matches(values: number[], units: Unit[], left: number): boolean {
  const shown = values.reduce((sum, v, i) => sum + v * UNIT_MS[units[i] ?? "s"], 0);
  const smallest = UNIT_MS[units[units.length - 1] ?? "s"];
  return Math.abs(shown - Math.max(0, left)) <= COUNTDOWN_SLACK_SECONDS * SECOND + smallest;
}

function texts(box: SnapshotBox, depth: number, out: SnapshotBox[]): void {
  if (depth > MAX_DEPTH) return;
  if (box.kind !== "element") out.push(box);
  else for (const child of box.children) texts(child, depth + 1, out);
}

/**
 * 締め切りの付いた箱 `box` の中の数字を、残りを出す式にする。`capturedAt` はページを読んだ時刻（ms）。
 * 数字は、数字だけの文字（2〜4 個。日・時・分・秒）か、1 つの文字の中の「時:分:秒」。合わなければ理由を返す。
 */
export function countdown(box: SnapshotBox, capturedAt: number | undefined): Countdown {
  const deadline = box.deadline;
  if (deadline === undefined) return { reason: "締め切りが無い" };
  if (capturedAt === undefined) return { reason: "読んだ時刻が分からない" };
  const left = deadline - capturedAt;
  const all: SnapshotBox[] = [];
  texts(box, 0, all);
  const shown = all.filter((t) => (t.runs ?? []).length === 0 && typeof t.text === "string");
  const groups = shown.filter((t) => DIGITS.test((t.text ?? "").trim()));
  if (groups.length >= 2) {
    const values = groups.map((t) => Number((t.text ?? "").trim()));
    for (const units of LAYOUTS[groups.length] ?? []) {
      if (!matches(values, units, left)) continue;
      const map = new Map<SnapshotBox, string>();
      groups.forEach((t, i) => {
        const raw = (t.text ?? "").trim();
        map.set(t, (t.text ?? "").replace(raw, () => part(deadline, units, units[i] ?? "s", raw.length)));
      });
      return { texts: map };
    }
    return { reason: "描いた数字が締め切りまでの残りと合わない" };
  }
  for (const t of shown) {
    const text = t.text ?? "";
    const found = clockIn(text);
    if (found === undefined) continue;
    if (!matches(found.parts.map((p) => Number(p.raw)), found.parts.map((p) => p.unit), left)) return { reason: "描いた数字が締め切りまでの残りと合わない" };
    // 数字だけを式にし、「日」などの字と区切りは元の文字のまま残す。
    const units = found.parts.map((p) => p.unit);
    let out = text.slice(0, found.start);
    let at = found.start;
    for (const p of found.parts) {
      out += text.slice(at, p.index) + part(deadline, units, p.unit, p.raw.length);
      at = p.index + p.raw.length;
    }
    return { texts: new Map([[t, out + text.slice(at)]]) };
  }
  return { reason: "数字の並びが見つからない" };
}

/** 変換したノード `out`（文字を余白・地の枠で包んだものも）の中で、文字が `text` の text を `expression` に置き換える。 */
export function replaceText(out: Record<string, unknown>, text: string, expression: string): void {
  const props = out.props as Record<string, unknown> | undefined;
  if (out.type === "text" && props !== undefined && props.text === text) {
    props.text = expression;
    return;
  }
  for (const child of Array.isArray(out.children) ? out.children : []) {
    if (child !== null && typeof child === "object") replaceText(child as Record<string, unknown>, text, expression);
  }
}

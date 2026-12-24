// HTML の取り込みで、ページの JS を動かして読むときの受け渡し。
// JS を動かす枠は sandbox="allow-scripts" だけ（不透明なオリジン）なので、親から中の DOM は読めない。
// ページの末尾に足した読み取りのスクリプトが箱の木を JSON にして postMessage で送り、親はそれを信用できない入力として検査する。
// ページの JS は読み取りのスクリプトの結果も作り替えられるので、ここで形・大きさ・深さを確かめ、知っている項目だけを写す。
// React にもブラウザにも触れない（テストは node で回す）。

import type { ColumnsReader } from "./html-snapshot-columns.ts";
import { SNAPSHOT_STYLES, type SnapshotBox, type SnapshotRun, type SnapshotStyle } from "./html-import.ts";
import { isRecord } from "./json.ts";

/** postMessage の印。 */
export const SNAPSHOT_MESSAGE_TYPE = "jsonui-html-snapshot";

/** 受け取る JSON の文字数の上限（約 20MB）。超えたら捨てる。 */
export const MAX_SNAPSHOT_CHARS = 20_000_000;
/** 箱の木の深さの上限。 */
export const MAX_SNAPSHOT_DEPTH = 256;
/** 箱（要素・文字）の数の上限。 */
export const MAX_SNAPSHOT_BOXES = 50_000;
/** 1 つの文字の部分（runs）の数の上限。 */
export const MAX_RUNS = 1_000;
/** 選択欄 1 つの選択肢の数の上限（読み取りの上限と同じ）。 */
export const MAX_CHOICES = 1_000;

/** ページに `<script>` があるか（JS を動かして取り込み直す選択肢を出すかの判定）。on* の属性・javascript: の URL だけのページは数えない（後から中身を入れるのはふつう script 要素）。 */
export function hasScripts(html: string): boolean {
  return /<script\b/i.test(html);
}

/**
 * HTML の取り込みで、ページの JS を動かすかを決める（#717 の既定を変えた形）。精密に取り込むため既定は JS あり。
 * - スクリプトの無いページは、動かす物が無いので JS 無し（`static`）。
 * - 人が選んだ（確かめの窓・取り込み直し）なら、その選び（`choice`）のとおり。
 * - 選んでいなければ、JS を動かす説明に一度同意していれば JS あり（`scripts`）、まだなら確かめの窓を開く（`ask`）。
 */
export function scriptPlan(html: string, choice: boolean | undefined, acknowledged: boolean): "static" | "scripts" | "ask" {
  if (!hasScripts(html) || choice === false) return "static";
  if (choice === true || acknowledged) return "scripts";
  return "ask";
}

export type SnapshotMessage =
  | { kind: "box"; box: SnapshotBox }
  | { kind: "rejected"; reason: string };

/**
 * 枠から届いた message を読む。印か合言葉が違えば `null`（ほかの message なので無視する）。
 * 印と合言葉は合うが中身が使えなければ `rejected`（理由つき）。使えれば検査して写した箱の木。
 */
export function parseSnapshotMessage(data: unknown, nonce: string): SnapshotMessage | null {
  if (!isRecord(data) || data.type !== SNAPSHOT_MESSAGE_TYPE || data.nonce !== nonce) return null;
  if (typeof data.error === "string") return { kind: "rejected", reason: `ページの中で読めなかった: ${data.error.slice(0, 200)}` };
  if (typeof data.json !== "string") return { kind: "rejected", reason: "箱の木が届かなかった" };
  if (data.json.length > MAX_SNAPSHOT_CHARS) return { kind: "rejected", reason: `ページが大きすぎる（${MAX_SNAPSHOT_CHARS} 文字まで）` };
  let value: unknown;
  try {
    value = JSON.parse(data.json);
  } catch {
    return { kind: "rejected", reason: "箱の木を JSON として読めない" };
  }
  if (value === null) return { kind: "rejected", reason: "ページに body が無い" };
  const counter = { boxes: 0 };
  const box = checkBox(value, 1, counter);
  if (typeof box === "string") return { kind: "rejected", reason: box };
  return { kind: "box", box };
}

const STYLE_NAMES: ReadonlySet<string> = new Set(SNAPSHOT_STYLES);

/** 箱 1 つを確かめて、知っている項目だけを写す。だめなら理由の文字列。 */
function checkBox(value: unknown, depth: number, counter: { boxes: number }): SnapshotBox | string {
  if (depth > MAX_SNAPSHOT_DEPTH) return `入れ子が深すぎる（${MAX_SNAPSHOT_DEPTH} 段まで）`;
  if (++counter.boxes > MAX_SNAPSHOT_BOXES) return `要素が多すぎる（${MAX_SNAPSHOT_BOXES} 個まで）`;
  if (!isRecord(value)) return "箱がオブジェクトでない";
  const { tag, name, kind, x, y, width, height, style, children } = value;
  if (typeof tag !== "string" || typeof name !== "string") return "箱の tag・name が文字でない";
  if (kind !== "element" && kind !== "text" && kind !== "#text") return "箱の kind が知らない値";
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height)) return "箱の位置・大きさが数でない";
  if (!isRecord(style)) return "箱の style がオブジェクトでない";
  if (!Array.isArray(children)) return "箱の children が配列でない";
  const copied: SnapshotStyle = {};
  for (const [key, v] of Object.entries(style)) {
    // 知らない名前は捨てる（読み取りのスクリプトは SNAPSHOT_STYLES だけを読む）。
    if (STYLE_NAMES.has(key) && typeof v === "string") (copied as Record<string, string>)[key] = v;
  }
  const box: SnapshotBox = { tag, name, kind, x, y, width, height, style: copied, children: [] };
  for (const key of ["text", "src", "alt", "href", "label", "svg"] as const) {
    const v = value[key];
    if (typeof v === "string") box[key] = v;
  }
  // 文字を描いた幅（中身なりの札か幅を決めた札かの見分け）。JS ありの取り込みで落としていた。
  if (finite(value.textWidth) && value.textWidth >= 0) box.textWidth = value.textWidth;
  if (isRecord(value.written)) {
    const written: NonNullable<SnapshotBox["written"]> = {};
    if (value.written.width === "fixed" || value.written.width === "ratio") written.width = value.written.width;
    if (finite(value.written.centerLimit) && value.written.centerLimit > 0) written.centerLimit = value.written.centerLimit;
    if (finite(value.written.minColumn) && value.written.minColumn >= 1) written.minColumn = value.written.minColumn;
    if (Array.isArray(value.written.columnsAt)) {
      const steps = value.written.columnsAt.slice(0, 20).flatMap((step) => (isRecord(step) && finite(step.width) && finite(step.count) && step.count >= 1 ? [{ width: step.width, count: Math.floor(step.count) }] : []));
      if (steps.length > 0) written.columnsAt = steps;
    }
    box.written = written;
  }
  // 疑似要素・mask で見せるアイコン（src は URL か data:、tint は色、大きさは px）。
  if (isRecord(value.icon) && typeof value.icon.src === "string") {
    const icon: NonNullable<SnapshotBox["icon"]> = { src: value.icon.src };
    if (typeof value.icon.tint === "string") icon.tint = value.icon.tint;
    if (finite(value.icon.width) && value.icon.width >= 0) icon.width = value.icon.width;
    if (finite(value.icon.height) && value.icon.height >= 0) icon.height = value.icon.height;
    box.icon = icon;
  }
  if (typeof value.mixed === "boolean") box.mixed = value.mixed;
  if (finite(value.inlineLinks)) box.inlineLinks = value.inlineLinks;
  if (value.details === "open" || value.details === "closed") box.details = value.details;
  // タブの組・番号は小さな整数だけ受ける（取り込みが state のキーと値に使う）。
  const small = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 1000;
  const tab = value.tab;
  if (isRecord(tab) && small(tab.group) && small(tab.index) && typeof tab.selected === "boolean") box.tab = { group: tab.group, index: tab.index, selected: tab.selected };
  const panel = value.panel;
  if (isRecord(panel) && small(panel.group) && small(panel.index)) box.panel = { group: panel.group, index: panel.index };
  // 締め切り・読んだ時刻はエポックからの ms（式言語の時刻と同じ 1e15 まで）。
  if (finite(value.deadline) && Math.abs(value.deadline) <= 1e15) box.deadline = value.deadline;
  if (finite(value.capturedAt) && Math.abs(value.capturedAt) <= 1e15) box.capturedAt = value.capturedAt;
  // 基準の URL は http・https で、長すぎないものだけ受ける（取り込みはさらに URL として読めるか確かめる）。
  if (typeof value.baseUrl === "string" && value.baseUrl.length <= 2048 && /^https?:\/\//i.test(value.baseUrl)) box.baseUrl = value.baseUrl;
  if (finite(value.viewportWidth)) box.viewportWidth = value.viewportWidth;
  if (finite(value.viewportHeight)) box.viewportHeight = value.viewportHeight;
  if (isRecord(value.media)) {
    const media: Record<string, string> = {};
    // 知っている名前だけを受ける（ページの JS が送る信用できない入力）。
    for (const key of ["poster", "autoplay", "loop", "muted", "controls", "playsinline"]) if (typeof value.media[key] === "string") media[key] = value.media[key];
    box.media = media;
  }
  if (isRecord(value.field)) {
    const field: Record<string, string> = {};
    for (const [key, v] of Object.entries(value.field)) if (typeof v === "string") field[key] = v;
    box.field = field;
  }
  // 選択欄の選択肢（読み取りは 1,000 個まで）。
  if (Array.isArray(value.choices)) {
    if (value.choices.length > MAX_CHOICES) return `選択肢が多すぎる（${MAX_CHOICES} 個まで）`;
    const choices: Array<{ value: string; label: string }> = [];
    for (const choice of value.choices) {
      if (!isRecord(choice) || typeof choice.value !== "string" || typeof choice.label !== "string") return "選択肢の value・label が文字でない";
      choices.push({ value: choice.value, label: choice.label });
    }
    box.choices = choices;
  }
  if (Array.isArray(value.runs)) {
    if (value.runs.length > MAX_RUNS) return `文字の部分が多すぎる（${MAX_RUNS} 個まで）`;
    const runs: SnapshotRun[] = [];
    for (const run of value.runs) {
      if (!isRecord(run) || typeof run.text !== "string") return "文字の部分の text が文字でない";
      const copiedRun: SnapshotRun = { text: run.text };
      for (const key of ["fontWeight", "color", "fontStyle", "fontSize", "decoration", "background", "href"] as const) {
        const v = run[key];
        if (typeof v === "string") copiedRun[key] = v;
      }
      runs.push(copiedRun);
    }
    box.runs = runs;
  }
  for (const child of children) {
    const checked = checkBox(child, depth + 1, counter);
    if (typeof checked === "string") return checked;
    box.children.push(checked);
  }
  return box;
}

/**
 * ページの末尾に足す読み取りのスクリプト（`<script>` の中身）。
 * 読み込みのあと `settleMs` 待って（ページの JS が中身を入れ終わるのを待つ）、画像を `imageMs` まで待ち、箱の木を JSON にして親へ送る。
 * `snapshot` は外の名前を使わない 1 つの関数（`snapshotBody`）、`columns` は grid の列の数の読み手（`readWiderColumns`）。どちらも文字列にして埋め込む。
 */
export function snapshotScript(snapshot: (doc: Document, styles: readonly string[], columns: ColumnsReader) => unknown, columns: ColumnsReader, nonce: string, settleMs: number, imageMs: number): string {
  const source = `(() => {
  const snapshotBody = ${snapshot.toString()};
  const readWiderColumns = ${columns.toString()};
  const styles = ${JSON.stringify(SNAPSHOT_STYLES)};
  const send = (payload) => parent.postMessage(Object.assign({ type: ${JSON.stringify(SNAPSHOT_MESSAGE_TYPE)}, nonce: ${JSON.stringify(nonce)} }, payload), "*");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const run = async () => {
    try {
      await wait(${Math.max(0, Math.round(settleMs))});
      const images = Array.from(document.images);
      for (const img of images) img.loading = "eager";
      await Promise.race([Promise.all(images.map((img) => (img.complete ? null : img.decode().catch(() => null)))), wait(${Math.max(0, Math.round(imageMs))})]);
      send({ json: JSON.stringify(snapshotBody(document, styles, readWiderColumns)) });
    } catch (e) {
      send({ error: String(e) });
    }
  };
  if (document.readyState === "complete") void run();
  else addEventListener("load", () => void run(), { once: true });
})();`;
  // HTML の中に置くので、関数の文字列に "</script" があっても枠の外へ出ないようにする（JS としては同じ意味）。
  return source.replace(/<\/(script)/gi, "<\\/$1");
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// 画面の外の下書き（店の共通のコンポーネント・テーマ・アプリ全体の設定）の変更を、画面と同じ取り消しの段に積む。React に触れない。
//
// 取り消しの段は画面の表（Docs）の並び（history.ts）。画面の外の変更は、同じ中身の新しい表を 1 段積み、その段に「何がどう変わったか」を
// 結び付ける。その段を取り消す・やり直すとき、sideStep が返す値を呼ぶ側がそれぞれの下書きに当てる。

import { record, type History } from "./history.ts";
import type { Json } from "./json.ts";
import type { Docs } from "./workspace.ts";

/** 画面の外の下書きの 1 つの変更。 */
export interface SideChange {
  kind: "components" | "theme" | "app";
  /** 束・アプリの名前（テーマは null）。 */
  name: string | null;
  before: Json;
  after: Json;
}

const changes = new WeakMap<Docs, SideChange>();

/**
 * 画面の外の変更を 1 段積む。`docs` は一緒に変わった画面の表（変わらなければ今の表）。
 * group が直前と同じで同じ下書きの変更なら、1 段にまとめる（1 文字ずつ取り消さない）。
 */
export function recordSide(history: History<Docs>, change: SideChange, group: string | null = null, docs: Docs = history.present): History<Docs> {
  const next: Docs = new Map(docs);
  const last = changes.get(history.present);
  const joined = group !== null && history.group === group && history.past.length > 0 && last !== undefined && last.kind === change.kind && last.name === change.name;
  changes.set(next, joined ? { ...change, before: last.before } : change);
  // まとめられないのに group が同じなら、段を分けるために前の group を外してから積む。
  return record(joined ? history : { ...history, group: null }, next, group);
}

/** 全部の段の表を変える（画面を足す・消すときなど）。画面の外の変更の結び付けは残す。 */
export function mapHistory(history: History<Docs>, map: (docs: Docs) => Docs): History<Docs> {
  const keep = (docs: Docs): Docs => {
    const next = map(docs);
    const side = changes.get(docs);
    if (next === docs || side === undefined) return next;
    changes.set(next, side);
    return next;
  };
  return { ...history, past: history.past.map(keep), present: keep(history.present), future: history.future.map(keep) };
}

/** 取り消し・やり直しの 1 歩。side があれば、その下書きを value にする。動けなければ null。 */
export interface HistoryStep {
  history: History<Docs>;
  side: { change: SideChange; value: Json } | null;
}

/**
 * 1 つ戻す・進める。中身の変わらない段（入力欄で打って、同じ欄の取り消しで元に戻した跡など）は飛ばす
 * （⌘Z を押したのに何も起きないことが無いように）。
 */
export function historyStep(history: History<Docs>, move: (history: History<Docs>) => History<Docs>, direction: "undo" | "redo"): HistoryStep | null {
  let from = history;
  for (;;) {
    const next = move(from);
    if (next === from) return from === history ? null : { history: from, side: null };
    // 取り消すのは今の段の変更、やり直すのは進んだ先の段の変更。
    const change = changes.get(direction === "undo" ? from.present : next.present);
    if (change !== undefined) return { history: next, side: { change, value: direction === "undo" ? change.before : change.after } };
    if (!sameContent(from.present, next.present)) return { history: next, side: null };
    from = next;
  }
}

function sameContent(a: Docs, b: Docs): boolean {
  if (a.size !== b.size) return false;
  for (const [name, document] of a) {
    if (!b.has(name)) return false;
    const other = b.get(name);
    if (!Object.is(document, other) && JSON.stringify(document) !== JSON.stringify(other)) return false;
  }
  return true;
}

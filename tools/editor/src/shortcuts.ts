/**
 * キャンバスのキー操作（Figma にならう）を、押されたキーと今の選びから決める。React にも DOM にも触らない。
 *
 * - ⌘Z・⇧⌘Z（Ctrl+Y）で取り消し・やり直し（入力欄の中では undo-keys.ts が決める）
 * - Delete・Backspace で部品を消す、⌘D で複製、画面を選んでいれば画面を消す（確かめの窓を出す）
 * - Enter・Shift+Enter・Tab・Shift+Tab で選ぶ部品を動かす
 * - Shift+A で並べる枠に包み、⌥⇧A で外す
 * - Esc で選ぶのをやめる
 */
import { removeNodes } from "./group.ts";
import type { JsonObject } from "./json.ts";
import { firstChild, sibling } from "./select.ts";
import { duplicateUnit, removeUnit, unitPath } from "./margin-box.ts";
import { selectedPaths, type Selection } from "./workspace.ts";

/** キーの押し方（KeyboardEvent の要るところだけ）。 */
export interface KeyPress {
  readonly key: string;
  readonly code: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly repeat: boolean;
}

/** 選んでいる部品を動かす向き。 */
export type Move = "parent" | "child" | "next" | "previous";

/** キーが表す操作。null はこのエディタの操作ではない（ブラウザに任せる）。 */
export type Shortcut =
  /** 包む（"auto"）か外す（null）。押しっぱなしの繰り返し（repeat）は、キーは受け取るが何もしない（枠が何重にもならないように）。 */
  | { kind: "group"; type: "auto" | null; repeat: boolean }
  | { kind: "move"; move: Move }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "remove" }
  | { kind: "duplicate" }
  | { kind: "deleteScreen" }
  | { kind: "deselect" }
  | null;

/**
 * キーの操作を決める。onCanvas はキーがキャンバス（か、どこにもフォーカスが無い所）に来たか（パネルのボタンの Enter・Tab は横取りしない）。
 * hosted はサーバに届くか（画面を消せるのはそのときだけ）。上から順に先に当たったものにする。
 */
export function shortcutOf(press: KeyPress, selection: Selection, context: { onCanvas: boolean; hosted: boolean }): Shortcut {
  const key = press.key.toLowerCase();
  const command = press.metaKey || press.ctrlKey;
  const part = selection?.kind === "part";
  // ⌥ で key が変わるので、⌥⇧A は code で見る。
  if (press.shiftKey && !command && (press.altKey ? press.code === "KeyA" : key === "a") && part) {
    return { kind: "group", type: press.altKey ? null : "auto", repeat: press.repeat };
  }
  if (part && !command && (key === "enter" || key === "tab") && context.onCanvas) {
    if (key === "enter") return { kind: "move", move: press.shiftKey ? "parent" : "child" };
    return { kind: "move", move: press.shiftKey ? "previous" : "next" };
  }
  if (command && key === "z" && !press.shiftKey) return { kind: "undo" };
  if (command && ((key === "z" && press.shiftKey) || key === "y")) return { kind: "redo" };
  // ⌘Backspace・⌘Delete も消す（macOS で消すときの組み合わせ）。複製は ⌘D だけ。
  if (part && (key === "delete" || key === "backspace")) return { kind: "remove" };
  if (part && command && key === "d") return { kind: "duplicate" };
  if (selection?.kind === "screen" && context.hosted && !command && (key === "delete" || key === "backspace")) return { kind: "deleteScreen" };
  if (key === "escape") return { kind: "deselect" };
  return null;
}

type PartSelection = Extract<Selection, { kind: "part" }>;

/**
 * 選んでいる部品から move の向きに動かした次の選び。親へは、いちばん外の部品なら画面を選ぶ。
 * 行き先が無ければ null（選びはそのまま）。
 */
export function movedSelection(root: JsonObject, selection: PartSelection, move: Move): Selection | null {
  if (move === "parent") {
    return selection.path.length > 0 ? { kind: "part", screen: selection.screen, path: selection.path.slice(0, -1) } : { kind: "screen", screen: selection.screen };
  }
  const next = move === "child" ? firstChild(root, selection.path) : sibling(root, selection.path, move === "previous" ? -1 : 1);
  return next === null ? null : { kind: "part", screen: selection.screen, path: next };
}

/** 選んでいる部品を消す・複製した結果。 */
export type PartEdit =
  | { kind: "changed"; root: JsonObject; selection: Selection }
  /** できないので、理由を知らせる。 */
  | { kind: "notice"; message: string }
  /** 木が変わらない（消す・複製する所が無い）。 */
  | null;

/**
 * 選んでいる部品を消す（remove）か複製する（duplicate）。いくつも選んでいれば消すのはまとめて、複製は 1 つずつに限る。
 * 消したら親（いちばん外なら画面）を、まとめて消したら画面を、複製したら複製を選ぶ。
 */
export function editSelection(root: JsonObject, selection: PartSelection, edit: "remove" | "duplicate"): PartEdit {
  if (selection.others !== undefined && selection.others.length > 0) {
    if (edit === "duplicate") return { kind: "notice", message: "複製は 1 つずつ（部品を 1 つだけ選ぶ）" };
    const removed = removeNodes(root, selectedPaths(selection).map((path) => unitPath(root, path)));
    return removed === null ? null : { kind: "changed", root: removed, selection: { kind: "screen", screen: selection.screen } };
  }
  if (edit === "duplicate") {
    const copied = duplicateUnit(root, selection.path);
    return copied === null ? null : { kind: "changed", root: copied.root, selection: { kind: "part", screen: selection.screen, path: copied.path } };
  }
  const removed = removeUnit(root, selection.path);
  if (removed === null) return null;
  const parent: Selection = removed.path.length > 0 ? { kind: "part", screen: selection.screen, path: removed.path } : { kind: "screen", screen: selection.screen };
  return { kind: "changed", root: removed.root, selection: parent };
}

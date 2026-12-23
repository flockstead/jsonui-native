// 画面を選んだときの右パネルの「ナビゲーションバー」（ドキュメントの navigation。仕様 1.4 節）。
// タイトル・バーを出すか・戻るボタン・右のボタンを並べ、めったに使わない見た目（barStyle・appearance）は畳んでおく。
// 読み書きの決まりは screen-bar.ts に置き、ここは並べるだけにする。

import { useId, type CSSProperties, type ReactElement } from "react";
import { ICON_PATHS } from "./icons.generated.ts";
import { isObject, put, copyObject, type Json, type JsonObject } from "./json.ts";
import { barOf, duplicateActionIds, newBarAction, withActionField, withBarActions, withBarChoice, withBarTitle, type BarChoiceKey } from "./screen-bar.ts";
import { moveStep } from "./steps.ts";
import { TapSteps } from "./TapSteps.tsx";

const section: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 10, gridTemplateColumns: "minmax(0, 1fr)" };
const muted: CSSProperties = { color: "#888", fontSize: 12 };
const card: CSSProperties = { border: "1px solid #e6e6e6", borderRadius: 6, padding: 8, display: "grid", gap: 6, minWidth: 0 };
const small: CSSProperties = { border: 0, background: "none", padding: "0 4px", cursor: "pointer", color: "#555", font: "13px var(--ui-font)" };
const row: CSSProperties = { display: "grid", gridTemplateColumns: "6em minmax(0, 1fr)", alignItems: "center", gap: 6 };
const field: CSSProperties = { width: "100%", boxSizing: "border-box", minWidth: 0 };

const CHOICE_LABELS: Record<BarChoiceKey, { name: string; options: Record<string, string> }> = {
  bar: { name: "バー", options: { visible: "出す", hidden: "隠す" } },
  back: { name: "戻るボタン", options: { auto: "戻れるときに出す", hidden: "出さない" } },
  barStyle: { name: "背景", options: { automatic: "スマホのふつう", standard: "いつも色を付ける", transparent: "いつも透明", scrollEdge: "いちばん上では透明" } },
  appearance: { name: "見た目", options: { system: "端末・テーマに従う", light: "ライトに固定", dark: "ダークに固定" } },
};

const ICON_NAMES: readonly string[] = Object.keys(ICON_PATHS).sort();

export function ScreenBarPanel({
  screen,
  document,
  screens,
  docs,
  actions: customs,
  onChange,
}: {
  screen: string;
  document: JsonObject;
  /** 画面の名前（右のボタンの遷移先の候補）。 */
  screens: readonly string[];
  /** 画面の JSON（行き先の呼び名・開く画面に渡す値の欄）。 */
  docs?: ReadonlyMap<string, Json | null>;
  /** アプリの処理の名前の候補。 */
  actions: readonly string[];
  onChange(screen: string, document: Json, group?: string): void;
}): ReactElement {
  const id = useId();
  const bar = barOf(document);
  if (bar === null) {
    return (
      <div style={section}>
        <b>画面の上の帯</b>
        <span style={muted}>この帯は開発する人が設定したので、ここでは変えられない。</span>
      </div>
    );
  }
  const write = (next: JsonObject, group?: string) => {
    if (JSON.stringify(next) !== JSON.stringify(document)) onChange(screen, next, group === undefined ? undefined : `${screen} ${group}`);
  };
  const choice = (key: BarChoiceKey) => (
    <label style={row}>
      <span>{CHOICE_LABELS[key].name}</span>
      <select value={bar[key]} onChange={(event) => write(withBarChoice(document, key, event.target.value))} style={field}>
        {Object.entries(CHOICE_LABELS[key].options).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  const list = bar.actions;
  const editAction = (i: number, next: JsonObject | null, group?: string) => {
    if (next === null) return;
    const updated = [...list];
    updated[i] = next;
    write(withBarActions(document, updated), group);
  };
  const duplicated = new Set(duplicateActionIds(list));
  const hidden = bar.bar === "hidden";
  return (
    <div style={section}>
      <b>画面の上の帯</b>
      {choice("bar")}
      {!hidden && (
        <>
          <label style={row}>
            <span>タイトル</span>
            <input value={bar.title} placeholder="無し" onChange={(event) => write(withBarTitle(document, event.target.value), "bar title")} style={field} />
          </label>
          {choice("back")}
          <div style={{ fontWeight: 600 }}>右のボタン</div>
          {list.length === 0 && <span style={muted}>まだ無い。</span>}
          <datalist id={`${id}-icons`}>
            {ICON_NAMES.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {list.map((action, i) => {
            if (!isObject(action)) {
              return (
                <div key={i} style={card}>
                  <span style={muted}>{i + 1}. 形が読めないボタン（開発する人に直してもらう）</span>
                </div>
              );
            }
            const text = (key: "id" | "label" | "icon") => {
              const value = action[key];
              return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
            };
            // タップしたときの手順は、部品の「タップしたとき」と同じ編集を使う（onTap だけを持つボタンとして渡す）。
            const asNode: JsonObject & { type: string } = { type: "button" };
            if (action.onTap !== undefined) put(asNode, "onTap", action.onTap);
            const actionId = text("id");
            return (
              <div key={i} style={card}>
                <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <span style={{ fontSize: 12, color: "#555" }}>
                    {i + 1}. {text("label") || actionId}
                  </span>
                  <span style={{ flex: 1 }} />
                  <button type="button" style={small} aria-label="前へ" title="前へ" disabled={i === 0} onClick={() => write(withBarActions(document, moveStep(list, i, -1) ?? list))}>
                    ↑
                  </button>
                  <button type="button" style={small} aria-label="後ろへ" title="後ろへ" disabled={i === list.length - 1} onClick={() => write(withBarActions(document, moveStep(list, i, 1) ?? list))}>
                    ↓
                  </button>
                  <button type="button" style={small} aria-label="外す" title="外す" onClick={() => write(withBarActions(document, list.filter((_, j) => j !== i)))}>
                    ✕
                  </button>
                </div>
                <label style={row}>
                  <span>文字</span>
                  <input value={text("label")} onChange={(event) => editAction(i, withActionField(action, "label", event.target.value), `bar label ${i}`)} style={field} />
                </label>
                <label style={row}>
                  <span>アイコン</span>
                  <input list={`${id}-icons`} value={text("icon")} placeholder="無し（文字で描く）" onChange={(event) => editAction(i, withActionField(action, "icon", event.target.value), `bar icon ${i}`)} style={field} />
                </label>
                <label style={row}>
                  <span>見分ける名前</span>
                  <input value={actionId} onChange={(event) => editAction(i, withActionField(action, "id", event.target.value), `bar id ${i}`)} style={field} />
                </label>
                {actionId === "" && <span style={{ ...muted, color: "#b3261e" }}>見分ける名前が要る（ほかのボタンと違う名前）。</span>}
                {duplicated.has(actionId) && <span style={{ ...muted, color: "#b3261e" }}>同じ名前のボタンがある。後のほうは使われない。</span>}
                <TapSteps
                  node={asNode}
                  screens={screens}
                  docs={docs}
                  actions={customs}
                  onChange={(next, group) => {
                    const copy = copyObject(action);
                    if (next.onTap === undefined) delete copy.onTap;
                    else put(copy, "onTap", next.onTap as Json);
                    editAction(i, copy, group === undefined ? undefined : `bar tap ${i} ${group}`);
                  }}
                />
              </div>
            );
          })}
          <button type="button" style={{ justifySelf: "start" }} onClick={() => write(withBarActions(document, [...list, newBarAction(list)]))}>
            ＋ ボタンを足す
          </button>
          <details>
            <summary style={{ cursor: "pointer", color: "#555" }}>バーの背景・見た目</summary>
            <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
              {choice("barStyle")}
              {choice("appearance")}
            </div>
          </details>
        </>
      )}
      {hidden && choice("appearance")}
    </div>
  );
}

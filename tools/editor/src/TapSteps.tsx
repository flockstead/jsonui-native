// 右の「タップしたとき」（と「締め切りが来たとき」。event で選ぶ）。onTap のアクションを上から順に実行する手順として並べ、
// 「＋ 手順を足す」で画面を開く・Web ページを開く・文字をコピー・お知らせ・シェア・戻る・アプリの処理を足し、並べ替え、外す。
// 行き先は画面の日本語の呼び名で選び、開く画面が受け取る値（商品など）は欄と選び手で埋める。
// 読み書きの決まりは steps.ts・tap-choices.ts・navigation.ts に置き、ここは並べるだけにする。

import { useId, useState, type CSSProperties, type ReactElement } from "react";
import { presentationOf, PRESENTATIONS } from "./board.ts";
import { expressionNote } from "./expression-words.ts";
import { formatFieldValue, parseFieldInput } from "./field-value.ts";
import { isObject, put, copyObject, type Json, type JsonObject } from "./json.ts";
import { waitsForResult } from "./navigation.ts";
import { PickButton } from "./PickButton.tsx";
import { eventSteps, moveStep, withEventSteps } from "./steps.ts";
import { plainKind, routeFields, screenChoices, stepLabel, STEP_CHOICES, type ScreenChoice } from "./tap-choices.ts";

const muted: CSSProperties = { color: "#888", fontSize: 12 };
const card: CSSProperties = { border: "1px solid #e6e6e6", borderRadius: 6, padding: 8, display: "grid", gap: 6, minWidth: 0 };
const small: CSSProperties = { border: 0, background: "none", padding: "0 4px", cursor: "pointer", color: "#555", font: "13px var(--ui-font)" };
const field: CSSProperties = { width: "100%", boxSizing: "border-box" };
const labelled: CSSProperties = { display: "grid", gap: 2, fontSize: 12, color: "#555", minWidth: 0 };

export function TapSteps({
  node,
  screens,
  docs,
  actions,
  onChange,
  event: eventKey = "onTap",
  title = "タップしたとき（上から順に）",
  empty = "まだ何もしない。下の「＋ 手順を足す」で選ぶか、キャンバスでこの部品の右の ＋ を行き先の画面の枠へドラッグする。",
}: {
  node: JsonObject & { type: string };
  /** 手順を並べるイベント（ノードの直下のキー）。既定は onTap。 */
  event?: string;
  /** 見出し。 */
  title?: string;
  /** 手順が無いときの説明。 */
  empty?: string;
  /** 画面の名前（遷移先の候補）。 */
  screens: readonly string[];
  /** 画面の JSON（行き先を日本語の呼び名で出し、開く画面が受け取る値の欄を出すのに使う）。無ければ名前だけで出す。 */
  docs?: ReadonlyMap<string, Json | null>;
  /** アプリの処理の名前の候補（ほかの画面に書かれた custom の名前）。 */
  actions: readonly string[];
  onChange(node: JsonObject, group?: string): void;
}): ReactElement {
  const id = useId();
  const [adding, setAdding] = useState("");
  const steps = eventSteps(node, eventKey);
  if (steps === null) return <span style={muted}>この部品のタップしたときの動きは開発する人が特別な形で書いたので、ここでは変えない。</span>;
  const list = steps.map((step) => step.action);
  const choices: ScreenChoice[] = docs === undefined ? [...screens].sort().map((name) => ({ name, label: name })) : screenChoices(docs);
  const write = (next: readonly Json[] | null, group?: string) => {
    const updated = next === null ? null : withEventSteps(node, eventKey, next);
    if (updated !== null) onChange(updated, group);
  };
  const edit = (i: number, fn: (action: JsonObject) => JsonObject, group?: string) => {
    const action = list[i];
    if (!isObject(action)) return;
    const next = [...list];
    next[i] = fn(copyObject(action));
    write(next, group);
  };
  /** 文字の欄 1 つ。式・文字でない値は変えさせず、何で決まるかを添える。 */
  const textField = (i: number, action: JsonObject, key: string, label: string, placeholder: string, required: boolean, group: string, onValue?: (a: JsonObject, value: string) => JsonObject) => {
    const value = action[key] as Json | undefined;
    const note = expressionNote(value);
    const editable = value === undefined || (typeof value === "string" && note === null);
    return (
      <label key={key} style={labelled}>
        {label}
        <input
          value={typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value)}
          readOnly={!editable}
          placeholder={placeholder}
          aria-invalid={required && editable && (typeof value !== "string" || value.trim() === "")}
          onChange={(event) => edit(i, (a) => (onValue === undefined ? set(a, key, event.target.value) : onValue(a, event.target.value)), group)}
          style={field}
        />
        {note !== null && <span style={muted}>{note}</span>}
        {!editable && note === null && <span style={muted}>開発する人が設定した値なので、ここでは変えない。</span>}
      </label>
    );
  };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
      <div style={{ fontWeight: 600 }}>{title}</div>
      {steps.length === 0 && <span style={muted}>{empty}</span>}
      <datalist id={`${id}-actions`}>
        {actions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {steps.map((step, i) => {
        const action = isObject(step.action) ? step.action : {};
        const kind = plainKind(step.action);
        const group = (key: string) => `${eventKey} step ${i} ${key}`;
        return (
          <div key={i} style={card}>
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <span style={{ fontSize: 12, color: "#555" }}>
                {i + 1}. {stepLabel(step.action)}
              </span>
              <span style={{ flex: 1 }} />
              <button type="button" style={small} aria-label="前へ" title="前へ" disabled={i === 0} onClick={() => write(moveStep(list, i, -1))}>
                ↑
              </button>
              <button type="button" style={small} aria-label="後ろへ" title="後ろへ" disabled={i === steps.length - 1} onClick={() => write(moveStep(list, i, 1))}>
                ↓
              </button>
              <button type="button" style={small} aria-label="この手順を外す" title="外す" onClick={() => write(list.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
            {kind === "navigate" && <NavigateStep action={action} choices={choices} docs={docs} onEdit={(fn, key) => edit(i, fn, key === undefined ? undefined : group(key))} />}
            {kind === "custom" && (
              <input
                aria-label="アプリの処理の名前"
                list={`${id}-actions`}
                placeholder="アプリの開発する人に聞いた名前（例: logout）"
                value={typeof action.name === "string" ? action.name : ""}
                aria-invalid={typeof action.name !== "string" || action.name.length === 0}
                onChange={(event) => edit(i, (a) => set(a, "name", event.target.value), group("name"))}
                style={field}
              />
            )}
            {kind !== null &&
              kind !== "navigate" &&
              kind !== "custom" &&
              (STEP_CHOICES.find((c) => c.kind === kind)?.fields ?? []).map((f) =>
                textField(i, action, f.key, f.label, f.placeholder, f.required, group(f.key), f.required ? undefined : (a, value) => set(a, f.key, value === "" ? undefined : value)),
              )}
            {kind === null && <span style={muted}>開発する人が設定した手順なので、ここでは変えない（外す・並べ替えはできる）。</span>}
          </div>
        );
      })}
      <select
        aria-label="手順を足す"
        value={adding}
        style={field}
        onChange={(event) => {
          const choice = STEP_CHOICES.find((c) => c.kind === event.target.value);
          setAdding("");
          if (choice !== undefined) write([...list, choice.make(choices.map((c) => c.name), actions)]);
        }}
      >
        <option value="">＋ 手順を足す…</option>
        {STEP_CHOICES.map((choice) => (
          <option key={choice.kind} value={choice.kind}>
            {choice.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** 「画面を開く」の中身: 行き先の画面・開く画面が受け取る値・開き方。 */
function NavigateStep({
  action,
  choices,
  docs,
  onEdit,
}: {
  action: JsonObject;
  choices: readonly ScreenChoice[];
  docs: ReadonlyMap<string, Json | null> | undefined;
  onEdit(fn: (action: JsonObject) => JsonObject, group?: string): void;
}): ReactElement {
  const route = action.route;
  const fixed = typeof route === "string" && !route.includes("${") ? route : null;
  const params = action.params;
  const fields = fixed === null ? [] : routeFields(fixed, docs?.get(fixed));
  const setParam = (key: string, value: Json | undefined) =>
    onEdit((a) => {
      const next = isObject(a.params) ? copyObject(a.params) : {};
      if (value === undefined || value === "") delete next[key];
      else put(next, key, value);
      if (Object.keys(next).length === 0) delete a.params;
      else put(a, "params", next);
      return a;
    }, `param ${key}`);
  return (
    <>
      {fixed === null ? (
        <span style={muted}>{expressionNote(route as Json) ?? "行き先は開発する人が決めた値で決まる"}。ここでは変えない。</span>
      ) : (
        <label style={labelled}>
          開く画面
          <select
            value={fixed}
            onChange={(event) =>
              // 行き先を変えたら、前の画面に渡していた値は外す（別の画面には意味が無い）。
              onEdit((a) => {
                put(a, "route", event.target.value);
                delete a.params;
                return a;
              })
            }
            style={field}
          >
            {!choices.some((c) => c.name === fixed) && <option value={fixed}>{fixed}（この画面は無い）</option>}
            {choices.map((c) => (
              <option key={c.name} value={c.name}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {fields.length > 0 && params !== undefined && params !== null && !isObject(params) ? (
        <span style={muted}>開く画面に渡す値は開発する人が決めた値で決まる。ここでは変えない。</span>
      ) : (
        fields.map((f) => {
          const value = isObject(params) ? (params[f.key] as Json | undefined) : undefined;
          const note = expressionNote(value);
          // 商品・コレクションを指す値はいつも文字。ほかは打った形で数・真偽も渡せる（true・12）。
          const editable = note === null && (f.pick === undefined ? true : value === undefined || typeof value === "string");
          const shown = f.pick === undefined ? formatFieldValue(value) : typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);
          return (
            <label key={f.key} style={labelled}>
              {f.label}
              <input
                value={shown}
                readOnly={!editable}
                placeholder="空なら渡さない"
                onChange={(event) => setParam(f.key, f.pick === undefined ? parseFieldInput(event.target.value) : event.target.value)}
                style={field}
              />
              {note !== null && <span style={muted}>{note}</span>}
              {editable && <PickButton kind={f.pick} onPick={(picked) => setParam(f.key, picked)} />}
            </label>
          );
        })
      )}
      <label style={labelled}>
        開き方
        <select value={presentationOf(action.presentation)} onChange={(event) => onEdit((a) => set(a, "presentation", presentationOf(event.target.value)))} style={field}>
          {PRESENTATIONS.map(([value, label]) => {
            // 結果を受け取る遷移（onResult）は入れ替えにできない（戻る先の画面が残らない。スキーマも断る）。
            const blocked = value === "root" && waitsForResult(action);
            return (
              <option key={value} value={value} disabled={blocked} title={blocked ? "選んだ結果を受け取る行き先なので、入れ替えにはできない" : undefined}>
                {label}
              </option>
            );
          })}
        </select>
      </label>
    </>
  );
}

function set(action: JsonObject, key: string, value: Json | undefined): JsonObject {
  if (value === undefined) delete action[key];
  else put(action, key, value);
  return action;
}

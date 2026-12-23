// 画面の編集面の右側の編集欄。props は 1 キー 1 行の入力欄（値の読み方は field-value.ts）と、
// 一覧に無いキーをまとめた JSON の欄で編集する。

import { useState, type ReactElement } from "react";
import { isObject, put, type Json, type JsonObject } from "./json.ts";
import { formatFieldValue, parseFieldInput, sameField } from "./field-value.ts";
import { useDraftText } from "./draft-text.ts";

const box = { display: "grid", gap: 6 } as const;
const label = { fontSize: 12, color: "#555" } as const;
// 1 行の欄は文字（日本語の値が多い）なのでエディタの書体、JSON の欄は字の幅をそろえる等幅。
const input = { width: "100%", boxSizing: "border-box", font: "13px var(--ui-font)", padding: "4px 6px" } as const;
const code = { ...input, font: "12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" } as const;

/** 1 つの値の入力欄。打っている途中の文字列は手元に持ち、読めた値だけを返す。 */
function ValueInput(props: { name: string; value: Json | undefined; onChange: (value: Json | undefined) => void }): ReactElement {
  // 外から値が変わったとき（取り消し・やり直し）だけ表示を合わせる。別の部品を選ぶと、欄を作り直す（key を変える）。
  const [text, setText] = useDraftText(props.value, formatFieldValue, sameField);
  return (
    <label style={box}>
      <span style={label}>{props.name}</span>
      <input
        style={input}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          props.onChange(parseFieldInput(event.target.value));
        }}
      />
    </label>
  );
}

/** JSON のオブジェクトを編集する欄。読めない間は赤く示し、値は変えない。 */
export function JsonObjectInput(props: {
  name: string;
  value: JsonObject;
  onChange: (value: JsonObject) => void;
}): ReactElement {
  const [text, setText] = useState(() => JSON.stringify(props.value, null, 2));
  const [error, setError] = useState<string | null>(null);
  // 最後にこの欄が返した値（か最後に受けた外の値）。外から来た値がこれと違えば、取り消し・やり直しなので、打っている途中でも外の値を出す。
  // 描くときに比べて合わせる（effect を使わない）。
  const [emitted, setEmitted] = useState(() => JSON.stringify(props.value));
  const [seen, setSeen] = useState(props.value);
  if (!Object.is(seen, props.value)) {
    setSeen(props.value);
    const incoming = JSON.stringify(props.value);
    if (incoming !== emitted) {
      setEmitted(incoming);
      setText(JSON.stringify(props.value, null, 2));
      setError(null);
    }
  }
  return (
    <label style={box}>
      <span style={label}>{props.name}</span>
      <textarea
        style={{ ...code, minHeight: 96, borderColor: error ? "#c00" : undefined }}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          try {
            const parsed: unknown = JSON.parse(event.target.value);
            if (!isObject(parsed)) throw new Error("{ } で囲んだ形で書く");
            setError(null);
            setEmitted(JSON.stringify(parsed));
            props.onChange(parsed);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
      />
      {error && <span style={{ ...label, color: "#c00" }}>{error}</span>}
    </label>
  );
}

/** props の欄。keys のキーは 1 行ずつ、それ以外は JSON の欄にまとめる。 */
export function PropsInput(props: {
  keys: readonly string[];
  value: JsonObject;
  onChange: (value: JsonObject) => void;
}): ReactElement {
  const value = props.value ?? {};
  const listed = new Set(props.keys);
  const others: JsonObject = {};
  for (const [key, v] of Object.entries(value)) {
    if (!listed.has(key)) put(others, key, v);
  }
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {props.keys.map((key) => (
        <ValueInput
          key={key}
          name={key}
          value={value[key]}
          onChange={(v) => {
            const next: JsonObject = { ...value };
            if (v === undefined) delete next[key];
            else next[key] = v;
            props.onChange(next);
          }}
        />
      ))}
      <JsonObjectInput
        name="部品の設定（開発者向け）"
        value={others}
        onChange={(next) => {
          const merged: JsonObject = {};
          for (const [key, v] of Object.entries(value)) {
            if (listed.has(key)) put(merged, key, v);
          }
          for (const [key, v] of Object.entries(next)) put(merged, key, v);
          props.onChange(merged);
        }}
      />
    </div>
  );
}

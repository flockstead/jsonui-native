// 右の欄の小さな入力の部品（1 行の欄・選ぶ欄・スイッチ・色の欄）。デザインの欄（DesignPanel）と、コンポーネントの引数の欄（ComponentPanel）が使う。

import { useContext, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { colorLabel, colorWord } from "./color-words.ts";
import { useDraftText } from "./draft-text.ts";
import { formatFieldValue, parseFieldInput } from "./field-value.ts";
import type { Json } from "./json.ts";
import { isColor, keepAlpha, swatchOf, unset } from "./panel.ts";
import { ThemeColorsContext } from "./ThemePanel.tsx";

export const row: CSSProperties = { display: "flex", gap: 6, alignItems: "center", minWidth: 0 };
export const boxStyle: CSSProperties = { flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6, height: 28, padding: "0 8px", borderRadius: 5, background: "#f5f5f5", boxSizing: "border-box" };
export const bare: CSSProperties = { flex: 1, minWidth: 0, border: 0, outline: 0, background: "transparent", font: "12px var(--ui-font)", color: "#1e1e1e", padding: 0 };
export const tag: CSSProperties = { color: "#999", fontSize: 11, whiteSpace: "nowrap" };
export const BLUE = "#0d99ff";

/**
 * 1 行の欄。打っている途中の文字は手元に持つ。
 * numeric は数として読める入力を数にする（`8` → 8。`@space/m`・`${式}` はそのまま文字列）。そうでなければ打った文字列のまま。空は書かない。
 */
export function Box({
  value,
  onChange,
  prefix,
  placeholder,
  numeric = false,
  label,
  style,
  valid,
  required = false,
  onText,
}: {
  value: Json | undefined;
  onChange(value: Json | undefined): void;
  prefix?: ReactNode;
  placeholder?: string;
  numeric?: boolean;
  label: string;
  style?: CSSProperties;
  /** 書ける値か。書けない間（打っている途中の `33.`・範囲の外など）は手元に持ったまま書かず、欄を赤くする。 */
  valid?: (value: Json) => boolean;
  /** 必須のキー。空にしても消さない（手元で空のまま持つ）。 */
  required?: boolean;
  /** 打った文字（書けない値も含む）を知らせる。 */
  onText?(text: string): void;
}): ReactElement {
  const show = (v: Json | undefined) => (v === undefined || v === null ? "" : numeric ? formatFieldValue(v) : typeof v === "string" ? v : JSON.stringify(v));
  const read = (text: string): Json | undefined => (text === "" ? undefined : numeric ? parseFieldInput(text) : text);
  const accepts = (v: Json | undefined) => (v === undefined ? !required : valid === undefined || valid(v));
  // 外から値が変わったとき（取り消し・やり直し）だけ表示を合わせる。書けない値を打っている途中なら、そのまま残す。
  const [text, setText] = useDraftText(value, show, (typedText, v) => {
    const typed = read(typedText);
    return !accepts(typed) || JSON.stringify(typed) === JSON.stringify(v === null ? undefined : v);
  });
  const bad = !accepts(read(text));
  return (
    <label className="field-box" style={{ ...boxStyle, ...style, boxShadow: bad ? "inset 0 0 0 1px #e5484d" : style?.boxShadow }} title={bad ? (read(text) === undefined ? `${label}は空にできない` : `${label}に書けない値`) : label}>
      {prefix !== undefined && <span style={tag}>{prefix}</span>}
      <input
        aria-label={label}
        style={bare}
        value={text}
        placeholder={placeholder}
        inputMode={numeric ? "decimal" : undefined}
        aria-invalid={bad}
        onChange={(event) => {
          setText(event.target.value);
          onText?.(event.target.value);
          const next = read(event.target.value);
          if (accepts(next)) onChange(next);
        }}
      />
    </label>
  );
}

export function Select({ value, options, onChange, label, prefix, unsetLabel = "標準", style }: { value: Json | undefined; options: ReadonlyArray<readonly [string, string]>; onChange(value: string | undefined): void; label: string; prefix?: string; unsetLabel?: string; style?: CSSProperties }): ReactElement {
  const known = typeof value === "string" && options.some(([v]) => v === value);
  const other = !unset(value) && !known;
  return (
    <label className="field-box" style={{ ...boxStyle, ...style }} title={label}>
      {prefix !== undefined && <span style={tag}>{prefix}</span>}
      <select aria-label={label} style={{ ...bare, cursor: "pointer" }} value={unset(value) ? "" : known ? (value as string) : "__other"} onChange={(event) => event.target.value !== "__other" && onChange(event.target.value === "" ? undefined : event.target.value)}>
        <option value="">{unsetLabel}</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
        {other && <option value="__other">{formatFieldValue(value)}</option>}
      </select>
    </label>
  );
}

export function Switch({ checked, onChange, label, disabled = false, title }: { checked: boolean; onChange(checked: boolean): void; label: string; disabled?: boolean; title?: string }): ReactElement {
  const [focus, setFocus] = useState(false);
  return (
    <label style={{ ...row, position: "relative", cursor: disabled ? "default" : "pointer", fontSize: 12, opacity: disabled ? 0.5 : 1 }} title={title}>
      <span style={{ flex: 1 }}>{label}</span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        onFocus={(event) => setFocus(event.currentTarget.matches(":focus-visible"))}
        onBlur={() => setFocus(false)}
        style={{ position: "absolute", right: 0, top: 0, opacity: 0, width: 1, height: 1, margin: 0 }}
      />
      <span aria-hidden style={{ width: 28, height: 16, borderRadius: 8, background: checked ? BLUE : "#ccc", position: "relative", transition: "background .1s", outline: focus ? `2px solid ${BLUE}` : "none", outlineOffset: 2 }}>
        <span style={{ position: "absolute", top: 2, left: checked ? 14 : 2, width: 12, height: 12, borderRadius: 6, background: "#fff", transition: "left .1s" }} />
      </span>
    </label>
  );
}

/** 色の欄。見本を押すと色を選べる（#RRGGBB のとき）。16 進・トークン（@color/…）は欄に打つ。 */
export function ColorBox({ value, onChange, label, group, style, placeholder = "標準", required = false }: { value: Json | undefined; onChange(value: Json | undefined, group?: string): void; label: string; group?: string; style?: CSSProperties; placeholder?: string; required?: boolean }): ReactElement {
  const themeColors = useContext(ThemeColorsContext);
  const token = typeof value === "string" && value.startsWith("@color/") ? value.slice("@color/".length) : null;
  const themed = token === null ? null : swatchOf(themeColors.get(token));
  // 欄に打った書けない文字（「赤」など）の知らせ。見本・テーマの色から選んだら、打ちかけの文字は捨てる（欄を作り直す）。
  const [typed, setTyped] = useState("");
  // 「#D3」「@col」のような、書いている途中の形では知らせない。
  const typing = /^#[0-9A-Fa-f]{0,7}$/.test(typed) || "@color/".startsWith(typed);
  const [round, setRound] = useState(0);
  const pick = (color: string) => {
    setTyped("");
    setRound(round + 1);
    onChange(color, group);
  };
  const swatch = swatchOf(value) ?? themed ?? (unset(value) ? swatchOf(placeholder) : null);
  return (
    // 知らせが出ても欄を作り直さないように（打っている途中の文字とフォーカスを保つ）、いつも同じ形で包む。
    <div style={{ display: "grid", gap: 2, minWidth: 0, flex: 1, ...(style?.flex === undefined ? {} : { flex: style.flex }) }}>
      <div className="field-box" style={{ ...boxStyle, ...style, padding: "0 8px 0 6px" }}>
        <label title="色を選ぶ" style={{ position: "relative", width: 16, height: 16, borderRadius: 3, border: "1px solid rgba(0,0,0,.15)", background: swatch ?? "repeating-linear-gradient(45deg,#fff 0 3px,#ddd 3px 6px)", flex: "none", cursor: "pointer", overflow: "hidden" }}>
          <input type="color" aria-label={`${label}を選ぶ`} value={swatch ?? "#000000"} onChange={(event) => pick(keepAlpha(event.target.value, value))} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
        </label>
        <Box key={round} value={value} onChange={(v) => onChange(v, group)} onText={setTyped} label={label} placeholder={placeholder} required={required} valid={isColor} style={{ padding: 0, background: "transparent", height: "auto" }} />
        {token !== null && colorWord(token) !== null && <span style={{ flex: "none", fontSize: 11, color: "#888" }}>{colorWord(token)}</span>}
        {themeColors.size > 0 && (
          <select
            aria-label={`${label}をテーマの色から選ぶ`}
            title="テーマの色から選ぶ"
            value={token !== null && themeColors.has(token) ? token : ""}
            onChange={(event) => event.target.value !== "" && pick(`@color/${event.target.value}`)}
            style={{ width: 18, flexShrink: 0, border: 0, background: "transparent", color: "#888", cursor: "pointer", padding: 0 }}
          >
            <option value="">テーマの色</option>
            {[...themeColors.keys()].map((name) => (
              <option key={name} value={name}>
                {colorLabel(name)}
              </option>
            ))}
          </select>
        )}
      </div>
      {typed !== "" && !isColor(typed) && !typing && (
        <span role="status" style={{ fontSize: 11, color: "#b3261e" }}>
          この書き方の色は使えません（まだ変わっていません）。左の四角を押して選ぶか、#D32F2F のように書いてください。
        </span>
      )}
    </div>
  );
}

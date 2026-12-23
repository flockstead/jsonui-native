// テーマ（仕様 15 節の JSON）の読み込み・自動保存・公開と、右の欄の「テーマ」（何も選んでいないときに出す。Figma の
// 何も選んでいないときの右の欄にある「ローカル変数」にならう）。色の判定・書き換えは theme.ts に置き、ここは並べるだけにする。

import { colorWord } from "./color-words.ts";
import { EMBED, hostingFetch } from "./embed-bridge.ts";
import { createContext, useCallback, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { useTextOf } from "./draft-text.ts";
import { useLoad } from "./load.ts";
import { createHostingClient } from "./hosting-client.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { keepAlpha, swatchOf } from "./panel.ts";
import { color } from "./preview-style.ts";
import {
  APPEARANCES,
  appearanceOf,
  colorNames,
  colorPair,
  isColorName,
  nextColorName,
  removeColor,
  renameColor,
  setAppearance,
  setColor,
  setColorSide,
  splitColor,
  type Appearance,
  type Scheme,
} from "./theme.ts";

const client = createHostingClient(hostingFetch);

/** キャンバスで使っているテーマの色（`@color/<名前>` の名前 → 色）。色の欄が見本とテーマの色の選択に使う。 */
export const ThemeColorsContext = createContext<ReadonlyMap<string, string>>(new Map());

/** 打つのが止まってから保存するまでの時間。 */
const SAVE_DELAY_MS = 600;
/** 保存できなかったとき（412 以外）に送り直すまでの時間。 */
const RETRY_DELAY_MS = 5000;

export type ThemeStatus =
  | { kind: "loading" }
  | { kind: "local" }
  | { kind: "saved"; hash: string | null; published: string | null }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  | { kind: "loadFailed"; message: string }
  | { kind: "conflict" };

export interface ThemeDraft {
  theme: JsonObject | null;
  status: ThemeStatus;
  change(theme: JsonObject): void;
  publish(): Promise<string | null>;
  /** 送っていない・送っている最中・送れなかった変更があるか（読み込み直す・閉じる前に確かめる）。 */
  hasUnsaved(): boolean;
  /** 埋め込みで親から受けたテーマにする（保存はしない。保存は親がする）。 */
  load(theme: JsonObject | null): void;
}

/**
 * テーマを読み込み、変えたら少し待って下書きに保存する（画面の下書きと同じく、編集の元にした版を If-Match に付ける。
 * ほかで保存されていたら上書きせず、読み込み直すまで止める）。サーバに届かないときは手元だけで持つ。
 */
export function useThemeDraft(hosted: boolean, reload: number): ThemeDraft {
  const [theme, setTheme] = useState<JsonObject | null>(null);
  const [status, setStatus] = useState<ThemeStatus>({ kind: "loading" });
  const base = useRef<string | null>(null);
  const published = useRef<string | null>(null);
  const latest = useRef<JsonObject | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const blocked = useRef(false);
  /** 読み込み直すたびに増やす。読み込み直す前に送った保存の結果は、読み込み直した状態に書かない。 */
  const generation = useRef(0);
  /** 埋め込みで親から最後に受けたテーマ（読み込み直しても親の版に戻す）。 */
  const fromParent = useRef<JsonObject | null>(null);

  useLoad((signal) => {
    generation.current += 1;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    saving.current = false;
    base.current = null;
    published.current = null;
    blocked.current = false;
    latest.current = null;
    setTheme(hosted ? null : fromParent.current);
    if (!hosted) {
      setStatus({ kind: "local" });
      return;
    }
    setStatus({ kind: "loading" });
    void client.getTheme().then((got) => {
      if (signal.aborted) return;
      if (got.ok) {
        base.current = got.value.draftHash;
        published.current = got.value.publishedHash;
        const draft = isObject(got.value.draft) ? got.value.draft : {};
        setTheme(draft);
        setStatus({ kind: "saved", hash: got.value.draftHash, published: got.value.publishedHash });
      } else if (got.status === 404) {
        setStatus({ kind: "saved", hash: null, published: null });
      } else {
        blocked.current = true;
        setStatus({ kind: "loadFailed", message: got.message });
      }
    });
  }, [hosted, reload]);

  const flush = useCallback(async () => {
    if (saving.current || blocked.current || latest.current === null) return;
    const sending = latest.current;
    const sentIn = generation.current;
    saving.current = true;
    setStatus({ kind: "saving" });
    const result = await client.saveTheme(sending, base.current ?? undefined);
    if (sentIn !== generation.current) return;
    saving.current = false;
    if (result.ok) {
      base.current = result.value.draftHash;
      if (latest.current === sending) {
        latest.current = null;
        setStatus({ kind: "saved", hash: result.value.draftHash, published: published.current });
      } else {
        void flush();
      }
    } else if (result.status === 412) {
      blocked.current = true;
      setStatus({ kind: "conflict" });
    } else {
      // 少し待って送り直す（その間に変えたら、変えた分から送る）。
      setStatus({ kind: "failed", message: result.message });
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), RETRY_DELAY_MS);
    }
  }, []);

  const change = useCallback(
    (next: JsonObject) => {
      setTheme(next);
      if (!hosted) return;
      latest.current = next;
      if (blocked.current) return;
      setStatus({ kind: "pending" });
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [hosted, flush],
  );

  const publish = useCallback(async (): Promise<string | null> => {
    const hash = base.current;
    if (hash === null || latest.current !== null) return "保存が終わるまで待つ";
    const result = await client.publishTheme(hash);
    if (!result.ok) return `公開できない: ${result.message}`;
    published.current = hash;
    setStatus({ kind: "saved", hash, published: hash });
    return null;
  }, []);

  const hasUnsaved = useCallback(() => latest.current !== null || saving.current, []);

  const load = useCallback((next: JsonObject | null) => {
    fromParent.current = next;
    setTheme(next);
  }, []);

  return { theme, status, change, publish, hasUnsaved, load };
}

const section: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 8, gridTemplateColumns: "minmax(0, 1fr)" };
const field: CSSProperties = { minWidth: 0, border: "1px solid #e6e6e6", borderRadius: 4, padding: "3px 6px", font: "12px var(--ui-font)" };
const LABELS: Readonly<Record<Appearance, string>> = { system: "端末に合わせる", light: "いつもライト", dark: "いつもダーク" };

function statusText(status: ThemeStatus): { text: string; color: string } {
  switch (status.kind) {
    case "loading":
      return { text: "読み込み中…", color: "#888" };
    case "local":
      return EMBED !== null ? { text: "埋め込み中（保存は親のページでする）", color: "#888" } : { text: "サーバに届かないので、手元だけ（保存されない）", color: "#8a5a00" };
    case "pending":
    case "saving":
      return { text: "保存中…", color: "#888" };
    case "failed":
      return { text: `保存できない（少しして送り直す）: ${status.message}`, color: "#b00" };
    case "loadFailed":
      return { text: `テーマを読めない（読み込み直す）: ${status.message}`, color: "#b00" };
    case "conflict":
      return { text: "ほかで保存された（読み込み直してから直す）", color: "#b00" };
    case "saved":
      if (status.hash === null) return { text: "まだテーマが無い（色を足すと保存される）", color: "#888" };
      return status.hash === status.published ? { text: "下書きは保存済み・公開済み", color: "#070" } : { text: "下書きは保存済み（アプリに出すには公開する）", color: "#888" };
  }
}

/** 右の欄の「テーマ」。見た目（固定するか）と色の表を編集し、公開する。 */
export function ThemePanel({ draft }: { draft: ThemeDraft }): ReactElement {
  const { theme, status } = draft;
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const appearance = appearanceOf(theme);
  const colors = isObject(theme) && isObject(theme.colors) ? theme.colors : {};
  const names = colorNames(theme);
  const shownStatus = statusText(status);
  const editable = status.kind !== "loading" && status.kind !== "conflict" && status.kind !== "loadFailed";
  const canPublish = !busy && status.kind === "saved" && status.hash !== null && status.hash !== status.published;
  return (
    <div style={section}>
      <div style={{ fontWeight: 600 }}>テーマ</div>
      <span style={{ color: "#555", lineHeight: 1.5 }}>アプリ全体の色。ここで名前を付けた色は、部品の色の欄の「テーマの色」から選べます（ここで色を変えると、その色を使う所が全部変わります）。</span>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4 }}>
        <span style={{ color: "#888", fontSize: 11 }}>見た目</span>
        <div role="radiogroup" aria-label="見た目" style={{ display: "flex", background: "#f0f0f0", borderRadius: 6, padding: 2 }}>
          {APPEARANCES.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={appearance === value}
              disabled={!editable}
              onClick={() => draft.change(setAppearance(theme, value))}
              style={{ flex: 1, height: 24, border: 0, borderRadius: 4, font: "12px var(--ui-font)", cursor: "pointer", whiteSpace: "nowrap", background: appearance === value ? "#fff" : "transparent", color: appearance === value ? "#1e1e1e" : "#777", boxShadow: appearance === value ? "0 1px 2px rgba(0,0,0,.15)" : "none" }}
            >
              {LABELS[value]}
            </button>
          ))}
        </div>
        <span style={{ color: "#888", fontSize: 11 }}>
          {appearance === "system" ? "端末のライト・ダークに合わせる（キャンバスは上の「ライト・ダーク」で切り替えて確かめる）。色ごとに「ライト・ダーク別」で分けられる。" : `端末の設定によらず、いつも${appearance === "light" ? "ライト" : "ダーク"}で描く（色を分けていれば${appearance === "light" ? "ライト" : "ダーク"}の色）。`}
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4 }}>
        <span style={{ color: "#888", fontSize: 11 }}>色</span>
        {names.map((name) => (
          <ColorRow
            key={name}
            name={name}
            value={colors[name] as Json}
            disabled={!editable}
            onRename={(to) => {
              if (!isColorName(to)) return setMessage("名前は空にせず、前後に空白を入れず、64 文字まで");
              const next = renameColor(theme, name, to);
              if (next === null) return setMessage(`${to} はもうある`);
              setMessage(null);
              draft.change(next);
            }}
            onChange={(value) => draft.change(setColor(theme, name, value))}
            onSide={(scheme, value) => draft.change(setColorSide(theme, name, scheme, value))}
            onSplit={(split) => {
              // まとめるとダークの色は消える（テーマの編集は取り消せない）。ライトと違う色なら確かめる。
              const pair = colorPair(colors[name] as Json);
              if (!split && pair !== null && pair.light !== pair.dark && !window.confirm(`${name} のダークの色（${String(pair.dark)}）を消して、ライトの色 1 つにまとめますか？`)) return;
              draft.change(splitColor(theme, name, split));
            }}
            onRemove={() => draft.change(removeColor(theme, name))}
          />
        ))}
        <button type="button" disabled={!editable} onClick={() => draft.change(setColor(theme, nextColorName(theme), "#000000"))} style={{ justifySelf: "start" }}>
          ＋ 色を足す
        </button>
      </div>
      <span style={{ color: shownStatus.color }}>{shownStatus.text}</span>
      {status.kind !== "local" && (
        <button
          type="button"
          disabled={!canPublish}
          onClick={async () => {
            setBusy(true);
            setMessage("公開中…");
            const problem = await draft.publish();
            setMessage(problem ?? "テーマを公開しました");
            setBusy(false);
          }}
          data-variant="primary"
          style={{ justifySelf: "start", ...(canPublish ? { background: "#0d99ff", color: "#fff", border: "1px solid #0d99ff", borderRadius: 6, padding: "4px 12px", fontWeight: 600 } : {}) }}
        >
          テーマを公開
        </button>
      )}
      {message !== null && <span style={{ color: message.includes("できない") || message.includes("もうある") || message.includes("名前は") ? "#b00" : "#555" }}>{message}</span>}
    </div>
  );
}

/** 色の 1 行。名前・消すボタンと、色の欄（1 つ、またはライト・ダークの 2 つ）。「ライト・ダーク別」で分ける・まとめる。 */
function ColorRow({
  name,
  value,
  disabled,
  onRename,
  onChange,
  onSide,
  onSplit,
  onRemove,
}: {
  name: string;
  value: Json;
  disabled: boolean;
  onRename(to: string): void;
  onChange(value: string): void;
  onSide(scheme: Scheme, value: string): void;
  onSplit(split: boolean): void;
  onRemove(): void;
}): ReactElement {
  const [nameText, setNameText] = useTextOf(name);
  const pair = colorPair(value);
  // 分けた片方が色の文字列でない（手で書いた JSON など）ときは、読むだけにする。
  const editablePair = pair !== null && typeof pair.light === "string" && typeof pair.dark === "string";
  const canSplit = typeof value === "string" || editablePair;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4, paddingBottom: 6, borderBottom: "1px solid #f3f3f3" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input aria-label="色の名前" disabled={disabled} value={nameText} onChange={(event) => setNameText(event.target.value)} onBlur={() => nameText !== name && onRename(nameText)} // 日本語の変換を確定する Enter では離れない（isComposing のあいだは何もしない）。
        onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.currentTarget.blur()} style={{ ...field, flex: 1, minWidth: 0 }} />
        {colorWord(nameText) !== null && <span style={{ fontSize: 11, color: "#888", flex: "none" }}>{colorWord(nameText)}</span>}
        <label title="端末のライト・ダークで色を分ける（テーマが「端末に合わせる」のときに効く）" style={{ display: "flex", alignItems: "center", gap: 2, color: "#555", fontSize: 11, whiteSpace: "nowrap" }}>
          <input type="checkbox" disabled={disabled || !canSplit} checked={pair !== null} onChange={(event) => onSplit(event.target.checked)} />
          ライト・ダーク別
        </label>
        <button type="button" aria-label={`${name}を消す`} disabled={disabled} onClick={onRemove} style={{ border: 0, background: "none", cursor: "pointer", color: "#888" }}>
          ×
        </button>
      </div>
      {typeof value === "string" ? (
        <HexField label={name} value={value} disabled={disabled} onChange={onChange} />
      ) : editablePair ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4 }}>
          <HexField label={`${name}（ライト）`} caption="ライト" value={pair.light as string} disabled={disabled} onChange={(next) => onSide("light", next)} />
          <HexField label={`${name}（ダーク）`} caption="ダーク" value={pair.dark as string} disabled={disabled} onChange={(next) => onSide("dark", next)} />
        </div>
      ) : (
        <span title={JSON.stringify(value)} style={{ color: "#888", fontSize: 11 }}>
          {value === null ? "なし" : "読めない色（開発する人に直してもらう）"}
        </span>
      )}
    </div>
  );
}

/** 色の欄。見本（押すと色を選べる。透明度は残す）と 16 進の欄。読めない 16 進は元に戻す。 */
export function HexField({ label, caption, value, disabled, onChange }: { label: string; caption?: string; value: string; disabled: boolean; onChange(value: string): void }): ReactElement {
  const [hexText, setHexText] = useTextOf(value);
  const swatch = color(value);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
      <span style={{ position: "relative", width: 20, height: 20, flexShrink: 0, borderRadius: 4, border: "1px solid #ddd", background: swatch ?? "repeating-linear-gradient(45deg, #eee 0 4px, #fff 4px 8px)" }}>
        <input type="color" aria-label={`${label}の色を選ぶ`} disabled={disabled} value={swatchOf(value) ?? "#000000"} onChange={(event) => onChange(keepAlpha(event.target.value, value))} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
      </span>
      {caption !== undefined && <span style={{ color: "#888", fontSize: 11, width: 36, flexShrink: 0 }}>{caption}</span>}
      <input
        aria-label={`${label}の 16 進`}
        disabled={disabled}
        value={hexText}
        onChange={(event) => setHexText(event.target.value)}
        onBlur={() => {
          if (hexText === value) return;
          if (color(hexText) !== undefined) onChange(hexText);
          else setHexText(value);
        }}
        // 日本語の変換を確定する Enter では離れない（isComposing のあいだは何もしない）。
        onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.currentTarget.blur()}
        style={{ ...field, minWidth: 0, flex: 1, fontFamily: "ui-monospace, monospace" }}
      />
    </div>
  );
}

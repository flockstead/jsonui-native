// アプリの骨格（仕様 18 節の JSON）の読み込み・自動保存・公開と、右の欄の「アプリの骨格」（何も選んでいないときに、
// テーマの下に出す）。下のタブの並び・名前・アイコン・最初の画面・バッジとバーの色を直す。読み書きの決まりは
// app-skeleton.ts に置き、ここは並べるだけにする。保存の流れはテーマ（ThemePanel.tsx）と同じ。

import { EMBED, hostingFetch } from "./embed-bridge.ts";
import { useCallback, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { useTextOf } from "./draft-text.ts";
import { useLoad } from "./load.ts";
import schema from "../../../schema/jsonui.schema.json";
import {
  addTab,
  APP_NAME,
  BAR_COLORS,
  barColor,
  MAX_TABS,
  moveTab,
  newApp,
  removeTab,
  renameTab,
  setAppAppearance,
  setBarColor,
  setInitialTab,
  setTabField,
  tabId,
  tabsOf,
  type Bar,
  type TabField,
} from "./app-skeleton.ts";
import { createHostingClient, type HostingScreen } from "./hosting-client.ts";
import { ICON_PATHS } from "./icons.generated.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { color } from "./preview-style.ts";
import { HexField } from "./ThemePanel.tsx";
import { createAppValidator } from "./validate.ts";

const client = createHostingClient(hostingFetch);
// JSON のファイルの import の型は欄ごとの細かい型になり、添字のシグネチャの Json に入らない（中身は JSON そのもの）。
const validate = createAppValidator(schema as unknown as Json);

/** 打つのが止まってから保存するまでの時間（テーマと同じ）。 */
const SAVE_DELAY_MS = 600;
/** 保存できなかったとき（412 以外）に送り直すまでの時間。 */
const RETRY_DELAY_MS = 5000;

export type AppStatus =
  | { kind: "loading" }
  | { kind: "local" }
  | { kind: "none" }
  | { kind: "saved"; hash: string | null; published: string | null }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  | { kind: "loadFailed"; message: string }
  | { kind: "conflict" };

export interface AppDraft {
  /** サーバにあるアプリの名前（サーバに届かなければ空）。 */
  names: readonly string[];
  /** 開いているアプリの名前（まだ選んでいなければ null）。 */
  name: string | null;
  app: JsonObject | null;
  status: AppStatus;
  /** アプリを開く（送っていない変更があるうちは開かない）。 */
  open(name: string): void;
  /** 新しいアプリを作って開く（最初のタブの画面は `route`）。名前が使えなければ理由を返す。 */
  create(name: string, route: string): string | null;
  change(app: JsonObject): void;
  publish(): Promise<string | null>;
  hasUnsaved(): boolean;
  /** 手元に骨格を置く（埋め込みで親から受けたもの。embed.ts）。null なら何も開かない。保存はしない。 */
  load(name: string | null, app: JsonObject | null): void;
}

/**
 * アプリの骨格を読み込み、変えたら少し待って下書きに保存する（編集の元にした版を If-Match に付け、ほかで保存されていたら
 * 上書きせずに止める）。サーバに届かないときは手元だけで持つ。
 */
export function useAppDraft(hosted: boolean, reload: number): AppDraft {
  const [names, setNames] = useState<readonly string[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [app, setApp] = useState<JsonObject | null>(null);
  const [status, setStatus] = useState<AppStatus>({ kind: "loading" });
  const current = useRef<string | null>(null);
  const base = useRef<string | null>(null);
  const published = useRef<string | null>(null);
  const latest = useRef<JsonObject | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const blocked = useRef(false);
  /** 開き直すたびに増やす。前に開いたアプリへの保存・読み込みの結果は、今の状態に書かない。 */
  const generation = useRef(0);

  const reset = () => {
    generation.current += 1;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    saving.current = false;
    base.current = null;
    published.current = null;
    blocked.current = false;
    latest.current = null;
  };

  useLoad((signal) => {
    reset();
    current.current = null;
    setName(null);
    setApp(null);
    setNames([]);
    if (!hosted) {
      setStatus({ kind: "local" });
      return;
    }
    setStatus({ kind: "loading" });
    void client.listApps().then((got) => {
      if (signal.aborted) return;
      if (!got.ok) {
        setStatus({ kind: "loadFailed", message: got.message });
        return;
      }
      setNames(got.value.apps.map((entry: HostingScreen) => entry.name));
      setStatus({ kind: "none" });
    });
  }, [hosted, reload]);

  const open = useCallback(
    (next: string) => {
      if (latest.current !== null || saving.current) return;
      reset();
      const openedIn = generation.current;
      current.current = next;
      setName(next);
      setApp(null);
      if (!hosted) return;
      setStatus({ kind: "loading" });
      void client.getApp(next).then((got) => {
        if (openedIn !== generation.current) return;
        if (got.ok) {
          base.current = got.value.draftHash;
          published.current = got.value.publishedHash;
          setApp(isObject(got.value.draft) ? got.value.draft : null);
          setStatus({ kind: "saved", hash: got.value.draftHash, published: got.value.publishedHash });
        } else {
          blocked.current = true;
          setStatus({ kind: "loadFailed", message: got.message });
        }
      });
    },
    [hosted],
  );

  const flush = useCallback(async () => {
    const target = current.current;
    if (saving.current || blocked.current || latest.current === null || target === null) return;
    const sending = latest.current;
    const sentIn = generation.current;
    saving.current = true;
    setStatus({ kind: "saving" });
    const result = await client.saveApp(target, sending, base.current ?? undefined);
    if (sentIn !== generation.current) return;
    saving.current = false;
    if (result.ok) {
      base.current = result.value.draftHash;
      setNames((list) => (list.includes(target) ? list : [...list, target].sort()));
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
      setStatus({ kind: "failed", message: result.message });
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), RETRY_DELAY_MS);
    }
  }, []);

  const change = useCallback(
    (next: JsonObject) => {
      setApp(next);
      if (!hosted || current.current === null) return;
      // スキーマに通らない形（必須の欄を空にした途中など）は送らない（サーバも断る）。直したら送る。
      if (validate(next).length > 0) {
        latest.current = null;
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = null;
        return;
      }
      latest.current = next;
      if (blocked.current) return;
      setStatus({ kind: "pending" });
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [hosted, flush],
  );

  const create = useCallback(
    (next: string, route: string): string | null => {
      if (!APP_NAME.test(next)) return "名前は英数字で始め、英数字・- ・_ の 64 文字まで";
      if (names.includes(next)) return `${next} はもうある`;
      if (latest.current !== null || saving.current) return "保存が終わるまで待つ";
      reset();
      current.current = next;
      setName(next);
      setStatus(hosted ? { kind: "saved", hash: null, published: null } : { kind: "local" });
      change(newApp(route));
      return null;
    },
    [names, hosted, change],
  );

  const publish = useCallback(async (): Promise<string | null> => {
    const hash = base.current;
    const target = current.current;
    if (hash === null || target === null || latest.current !== null) return "保存が終わるまで待つ";
    const result = await client.publishApp(target, hash);
    if (!result.ok) return `公開できない: ${result.message}`;
    published.current = hash;
    setStatus({ kind: "saved", hash, published: hash });
    return null;
  }, []);

  const hasUnsaved = useCallback(() => latest.current !== null || saving.current, []);

  const load = useCallback((next: string | null, document: JsonObject | null) => {
    reset();
    current.current = next;
    setName(next);
    setApp(next === null ? null : document);
    setNames(next === null ? [] : [next]);
    setStatus({ kind: "local" });
  }, []);

  return { names, name, app, status, open, create, change, publish, hasUnsaved, load };
}

const section: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 8, gridTemplateColumns: "minmax(0, 1fr)" };
const field: CSSProperties = { minWidth: 0, border: "1px solid #e6e6e6", borderRadius: 4, padding: "3px 6px", font: "12px var(--ui-font)" };
const caption: CSSProperties = { color: "#888", fontSize: 11 };
const ICON_NAMES = Object.keys(ICON_PATHS).sort();
const BAR_LABELS: Readonly<Record<Bar, string>> = { tabBar: "下のタブのバー", navigationBar: "上のバー" };
const COLOR_LABELS: Readonly<Record<Bar, Readonly<Record<string, string>>>> = {
  tabBar: { tint: "選んでいるタブの色", background: "背景" },
  navigationBar: { background: "背景", tint: "ボタンの色", title: "題の色" },
};

function statusText(status: AppStatus, invalid: boolean): { text: string; color: string } {
  if (invalid) return { text: "直すまで保存しない（下の問題を直す）", color: "#b00" };
  switch (status.kind) {
    case "loading":
      return { text: "読み込み中…", color: "#888" };
    case "local":
      return EMBED !== null ? { text: "保存は埋め込んだ親のページでする", color: "#888" } : { text: "サーバに届かないので、手元だけ（保存されない）", color: "#8a5a00" };
    case "none":
      return { text: "アプリを選ぶか、新しく作る", color: "#888" };
    case "pending":
    case "saving":
      return { text: "保存中…", color: "#888" };
    case "failed":
      return { text: `保存できない（少しして送り直す）: ${status.message}`, color: "#b00" };
    case "loadFailed":
      return { text: `読めない（読み込み直す）: ${status.message}`, color: "#b00" };
    case "conflict":
      return { text: "ほかで保存された（読み込み直してから直す）", color: "#b00" };
    case "saved":
      if (status.hash === null) return { text: "まだ保存していない", color: "#888" };
      return status.hash === status.published ? { text: "下書きは保存済み・公開済み", color: "#070" } : { text: "下書きは保存済み（アプリに出すには公開する）", color: "#888" };
  }
}

/** 右の欄の「アプリの骨格」。`screens` はエディタにある画面の名前（タブの最初の画面の候補）。 */
export function AppPanel({ draft, screens }: { draft: AppDraft; screens: readonly string[] }): ReactElement {
  const { app, status, name } = draft;
  const [message, setMessage] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const problems = app === null ? [] : validate(app);
  const shown = statusText(status, problems.length > 0);
  const editable = app !== null && (status.kind === "saved" || status.kind === "pending" || status.kind === "saving" || status.kind === "failed" || status.kind === "local");
  const switchable = !draft.hasUnsaved() && status.kind !== "loading";
  const canPublish = !busy && problems.length === 0 && status.kind === "saved" && status.hash !== null && status.hash !== status.published;
  const tabs = tabsOf(app);
  const firstScreen = screens[0] ?? "home";
  const update = (next: JsonObject | null, refused?: string) => {
    if (next === null) return setMessage(refused ?? "できない");
    setMessage(null);
    draft.change(next);
  };
  return (
    <div style={section}>
      <div style={{ fontWeight: 600 }}>アプリ全体の設定</div>
      <span style={{ color: "#555", lineHeight: 1.5 }}>下のタブの並び・名前・アイコン・最初の画面と、バーの色。画面とは別に保存・公開する。</span>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <select aria-label="アプリ" value={name ?? ""} disabled={!switchable} onChange={(event) => event.target.value !== "" && draft.open(event.target.value)} style={{ ...field, flex: 1 }}>
          <option value="">（アプリを選ぶ）</option>
          {[...new Set([...draft.names, ...(name === null ? [] : [name])])].map((entry) => (
            <option key={entry} value={entry}>
              {entry}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input aria-label="新しいアプリの名前" placeholder="新しいアプリの名前（英数字）" value={newName} disabled={!switchable} onChange={(event) => setNewName(event.target.value)} style={{ ...field, flex: 1 }} />
        <button
          type="button"
          disabled={!switchable || newName === ""}
          onClick={() => {
            const problem = draft.create(newName, firstScreen);
            setMessage(problem);
            if (problem === null) setNewName("");
          }}
        >
          作る
        </button>
      </div>
      {app !== null && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4 }}>
            <span style={caption}>タブ（{tabs.length} / {MAX_TABS}。上から順に左から並ぶ）</span>
            {tabs.map((tab, index) => (
              <TabRow
                key={index}
                tab={tab}
                index={index}
                count={tabs.length}
                screens={screens}
                disabled={!editable}
                onField={(key, value) => update(setTabField(app, index, key, value))}
                onRename={(to) => update(renameTab(app, index, to), `${to === "" ? "id は空にできない" : `${to} はほかのタブにある`}`)}
                onMove={(to) => update(moveTab(app, index, to))}
                onRemove={() => update(removeTab(app, index), "タブは 1 つ以上要る")}
              />
            ))}
            <button type="button" disabled={!editable || tabs.length >= MAX_TABS} onClick={() => update(addTab(app, firstScreen), `タブは ${MAX_TABS} つまで`)} style={{ justifySelf: "start" }}>
              ＋ タブを足す
            </button>
          </div>
          <label style={{ display: "grid", gap: 2 }}>
            <span style={caption}>最初に選ぶタブ</span>
            <select value={typeof app.initialTab === "string" ? app.initialTab : ""} disabled={!editable} onChange={(event) => update(setInitialTab(app, event.target.value === "" ? null : event.target.value))} style={field}>
              <option value="">最初のタブ</option>
              {tabs.map(tabId).filter((id) => id !== "").map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 2 }}>
            <span style={caption}>見た目</span>
            <select
              value={typeof app.appearance === "string" ? app.appearance : ""}
              disabled={!editable}
              onChange={(event) => {
                const value = event.target.value;
                update(setAppAppearance(app, value === "system" || value === "light" || value === "dark" ? value : null));
              }}
              style={field}
            >
              <option value="">テーマに従う</option>
              <option value="system">端末に合わせる</option>
              <option value="light">いつもライト</option>
              <option value="dark">いつもダーク</option>
            </select>
          </label>
          {(Object.keys(BAR_COLORS) as Bar[]).map((bar) => (
            <div key={bar} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4 }}>
              <span style={caption}>{BAR_LABELS[bar]}の色（空なら OS の既定）</span>
              {BAR_COLORS[bar].map((key) => (
                <BarColorRow key={key} label={COLOR_LABELS[bar][key] ?? key} value={barColor(app, bar, key)} disabled={!editable} onChange={(value) => update(setBarColor(app, bar, key, value))} />
              ))}
            </div>
          ))}
          {problems.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 16, color: "#b00", fontSize: 11 }}>
              {problems.slice(0, 5).map((problem, i) => (
                <li key={i}>
                  {problem.path === "" ? "（全体）" : problem.path}: {problem.message}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <span style={{ color: shown.color }}>{shown.text}</span>
      {app !== null && status.kind !== "local" && (
        <button
          type="button"
          disabled={!canPublish}
          onClick={async () => {
            setBusy(true);
            setMessage("公開中…");
            const problem = await draft.publish();
            setMessage(problem ?? `${name ?? ""} を公開しました`);
            setBusy(false);
          }}
          data-variant="primary"
          style={{ justifySelf: "start", ...(canPublish ? { background: "#0d99ff", color: "#fff", border: "1px solid #0d99ff", borderRadius: 6, padding: "4px 12px", fontWeight: 600 } : {}) }}
        >
          アプリ全体の設定を公開
        </button>
      )}
      {message !== null && <span style={{ color: /できない|もうある|要る|まで|空に|ほかの/.test(message) ? "#b00" : "#555" }}>{message}</span>}
    </div>
  );
}

/** タブ 1 つの欄。id・名前・アイコン・最初の画面・バッジと、上下へ動かす・消すボタン。 */
function TabRow({
  tab,
  index,
  count,
  screens,
  disabled,
  onField,
  onRename,
  onMove,
  onRemove,
}: {
  tab: Json;
  index: number;
  count: number;
  screens: readonly string[];
  disabled: boolean;
  onField(key: TabField, value: Json | undefined): void;
  onRename(to: string): void;
  onMove(to: number): void;
  onRemove(): void;
}): ReactElement {
  const value = isObject(tab) ? tab : {};
  const text = (key: string) => (typeof value[key] === "string" || typeof value[key] === "number" || typeof value[key] === "boolean" ? String(value[key]) : "");
  const route = text("route");
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 4, paddingBottom: 6, borderBottom: "1px solid #f3f3f3" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <BlurField label="タブの id" value={tabId(tab)} disabled={disabled} onCommit={onRename} style={{ flex: 1, fontFamily: "ui-monospace, monospace" }} />
        <button type="button" aria-label="左へ" disabled={disabled || index === 0} onClick={() => onMove(index - 1)}>
          ↑
        </button>
        <button type="button" aria-label="右へ" disabled={disabled || index === count - 1} onClick={() => onMove(index + 1)}>
          ↓
        </button>
        <button type="button" aria-label="タブを消す" disabled={disabled || count <= 1} onClick={onRemove} style={{ border: 0, background: "none", cursor: "pointer", color: "#888" }}>
          ×
        </button>
      </div>
      <BlurField label="タブの名前" placeholder="名前（例: ホーム）" value={text("label")} disabled={disabled} onCommit={(next) => onField("label", next)} />
      <div style={{ display: "flex", gap: 4 }}>
        <BlurField label="アイコン" placeholder="アイコン（home など）" list="jsonui-app-icons" value={text("icon")} disabled={disabled} onCommit={(next) => onField("icon", next)} style={{ flex: 1 }} />
        <BlurField label="バッジ" placeholder="バッジ（${env.unread} など）" value={text("badge")} disabled={disabled} onCommit={(next) => onField("badge", next)} style={{ flex: 1 }} />
      </div>
      <select aria-label="最初の画面" value={route} disabled={disabled} onChange={(event) => onField("route", event.target.value)} style={field}>
        {/* エディタに無い画面（手で書いた route）も、そのまま選べるように残す。 */}
        {[...new Set([...(route === "" ? [] : [route]), ...screens])].map((screen) => (
          <option key={screen} value={screen}>
            {screen}
          </option>
        ))}
      </select>
      {index === 0 && (
        <datalist id="jsonui-app-icons">
          {ICON_NAMES.map((icon) => (
            <option key={icon} value={icon} />
          ))}
        </datalist>
      )}
    </div>
  );
}

/** 打ち終えて離れたとき（か Enter）に書く欄。日本語の変換を確定する Enter では離れない。 */
function BlurField({ label, value, disabled, onCommit, placeholder, list, style }: { label: string; value: string; disabled: boolean; onCommit(value: string): void; placeholder?: string; list?: string; style?: CSSProperties }): ReactElement {
  const [text, setText] = useTextOf(value);
  return (
    <input
      aria-label={label}
      placeholder={placeholder}
      list={list}
      disabled={disabled}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => text !== value && onCommit(text)}
      onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.currentTarget.blur()}
      style={{ ...field, ...style }}
    />
  );
}

/** バーの色 1 つ。書いていなければ「足す」、書いていれば色の欄と消すボタン。`@color/名前` はそのまま文字で直す。 */
function BarColorRow({ label, value, disabled, onChange }: { label: string; value: string | null; disabled: boolean; onChange(value: string | null): void }): ReactElement {
  if (value === null) {
    return (
      <button type="button" disabled={disabled} onClick={() => onChange("#000000")} style={{ justifySelf: "start" }}>
        ＋ {label}
      </button>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
      <span style={{ ...caption, width: 96, flexShrink: 0 }}>{label}</span>
      {value.startsWith("@color/") || color(value) === undefined ? (
        <BlurField label={label} value={value} disabled={disabled} onCommit={(next) => onChange(next === "" ? null : next)} style={{ flex: 1 }} />
      ) : (
        <div style={{ flex: 1, minWidth: 0 }}>
          <HexField label={label} value={value} disabled={disabled} onChange={onChange} />
        </div>
      )}
      <button type="button" aria-label={`${label}を消す`} disabled={disabled} onClick={() => onChange(null)} style={{ border: 0, background: "none", cursor: "pointer", color: "#888" }}>
        ×
      </button>
    </div>
  );
}

// 画面の外の下書き（店の共通のコンポーネント・テーマ・アプリ全体の設定）を、画面と同じ取り消しの段に積む配管と、
// 下書きの変更を破棄して公開中の版に戻す操作。段の判定は side-history.ts、通信は hosting-client.ts。

import { useMemo, useRef } from "react";
import type { AppDraft } from "./AppPanel.tsx";
import type { ComponentLibraries } from "./component-library-load.ts";
import type { HostingClient, HostingResult } from "./hosting-client.ts";
import { record, type History } from "./history.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { recordSide, type SideChange } from "./side-history.ts";
import type { ThemeDraft } from "./ThemePanel.tsx";
import { withDoc, type Docs, type DraftSaver } from "./workspace.ts";

/** 公開中の版に戻せる札（言語の版は元の画面から作り直され、テスト・名前付きのテーマはここで直さないので含めない）。 */
export type Discardable = { kind: "screen" | "components" | "theme" | "app"; name: string | null };

export function isDiscardable(entry: { kind: string; name: string | null }): entry is Discardable {
  return entry.kind === "screen" || entry.kind === "components" || entry.kind === "theme" || entry.kind === "app";
}

/** 続けて変えた分（色のつまみを引く・打ち続ける）を 1 段にまとめる間隔。 */
const GROUP_MS = 1000;
/** 戻した下書きが保存されるのを待つ時間と、見に行く間隔。 */
const SAVE_WAIT_MS = 15_000;
const SAVE_POLL_MS = 100;

export interface SideDrafts {
  /** 変更が取り消しの段に積まれるテーマ・アプリ全体の設定（右の欄に渡す）。 */
  theme: ThemeDraft;
  app: AppDraft;
  /** 束の変更を当てて段に積む。`docs` は一緒に変わった画面の表（`from` から作ったもの。積むときに `from` が今の表でなければ使わない）。 */
  changeLibrary(name: string, document: Json, group: string | null, docs?: { from: Docs; next: Docs }): void;
  /** 取り消し・やり直しで決まった値を下書きに当てる。当てられなければ理由。 */
  apply(change: SideChange, value: Json): string | null;
  /** 下書きの変更を破棄して公開中の版に戻し、保存が済むまで待つ。戻せなければ理由。 */
  discard(entry: Discardable): Promise<string | null>;
}

export function useSideDrafts(
  client: HostingClient,
  drafts: { theme: ThemeDraft; app: AppDraft; libraries: ComponentLibraries },
  saver: DraftSaver,
  setHistory: (update: (history: History<Docs>) => History<Docs>) => void,
): SideDrafts {
  // 呼ばれたときの最新の下書きに当てる（待っている間に描き直しても古い値を使わない）。
  const latest = useRef(drafts);
  latest.current = drafts;
  const burst = useRef({ key: "", at: 0, count: 0 });
  const { theme, app } = drafts;

  const actions = useMemo(() => {
    const groupFor = (key: string): string => {
      const now = Date.now();
      if (burst.current.key !== key || now - burst.current.at > GROUP_MS) burst.current.count += 1;
      burst.current = { key, at: now, count: burst.current.count };
      return `side ${key} ${burst.current.count}`;
    };
    const apply = (change: Pick<SideChange, "kind" | "name">, value: Json): string | null => {
      const { theme, app, libraries } = latest.current;
      if (change.kind === "components") {
        if (change.name === null || !libraries.documents.has(change.name)) return "店の共通のコンポーネントを読み込めていないので戻せません";
        libraries.change(change.name, value);
      } else if (change.kind === "theme") {
        theme.change(isObject(value) ? value : {});
      } else {
        // 開いている途中（中身がまだ届いていない）に当てると、後から届いた応答で表示だけ戻ってしまうので断る。
        if (app.name !== change.name || app.app === null || !isObject(value)) return `アプリ「${change.name ?? ""}」を開いてから戻してください`;
        app.change(value);
      }
      return null;
    };
    const changeLibrary = (name: string, document: Json, group: string | null, docs?: { from: Docs; next: Docs }): void => {
      const before = latest.current.libraries.documents.get(name) ?? null;
      setHistory((h) => recordSide(h, { kind: "components", name, before, after: document }, group === null ? null : `side ${name} ${group}`, docs !== undefined && h.present === docs.from ? docs.next : h.present));
      latest.current.libraries.change(name, document);
    };
    const changeTheme = (next: JsonObject): void => {
      const before = latest.current.theme.theme;
      const group = groupFor("theme");
      setHistory((h) => recordSide(h, { kind: "theme", name: null, before, after: next }, group));
      latest.current.theme.change(next);
    };
    const changeApp = (next: JsonObject): void => {
      const { name, app: before } = latest.current.app;
      const group = groupFor(`app ${name ?? ""}`);
      setHistory((h) => recordSide(h, { kind: "app", name, before, after: next }, group));
      latest.current.app.change(next);
    };

    /** 今の下書きに公開中の版を当てる（取り消しの段に積む）。済んだかを見る関数か、戻せない理由を返す。 */
    const revert = (entry: Discardable, published: Json): (() => boolean) | string => {
      const { theme, app, libraries } = latest.current;
      if (entry.kind === "screen") {
        const name = entry.name ?? "";
        setHistory((h) => (h.present.has(name) ? record(h, withDoc(h.present, name, published)) : h));
        return () => saver.savedHash(name, published) !== null;
      }
      const before = entry.kind === "theme" ? theme.theme : entry.kind === "app" ? app.app : (libraries.documents.get(entry.name ?? "") ?? null);
      const failed = apply({ kind: entry.kind, name: entry.name }, published);
      if (failed !== null) return failed;
      const kind = entry.kind;
      setHistory((h) => recordSide(h, { kind, name: entry.name, before, after: published }));
      if (kind === "theme") return () => !latest.current.theme.hasUnsaved();
      if (kind === "app") return () => !latest.current.app.hasUnsaved();
      return () => latest.current.libraries.isSaved(entry.name ?? "", published);
    };

    const discard = async (entry: Discardable): Promise<string | null> => {
      const got: HostingResult<{ published?: Json | null }> = await client.getPublished(entry.kind, entry.name);
      if (!got.ok) return `公開中のものを読めませんでした: ${got.message}`;
      const published = got.value.published ?? null;
      if (published === null) return "まだ一度も公開していないので、戻す先がありません";
      const saved = revert(entry, published);
      if (typeof saved === "string") return saved;
      for (const until = Date.now() + SAVE_WAIT_MS; Date.now() < until; ) {
        await new Promise((resolve) => setTimeout(resolve, SAVE_POLL_MS));
        if (saved()) return null;
      }
      return "戻しましたが、まだ保存できていません（少し待つか、読み込み直してください）";
    };
    return { apply, changeLibrary, changeTheme, changeApp, discard };
  }, [client, saver, setHistory]);

  return useMemo(
    () => ({
      theme: { ...theme, change: actions.changeTheme },
      app: { ...app, change: actions.changeApp },
      changeLibrary: actions.changeLibrary,
      apply: actions.apply,
      discard: actions.discard,
    }),
    [theme, app, actions],
  );
}

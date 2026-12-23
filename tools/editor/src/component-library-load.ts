// 配信の部品の束を読み込み、エディタで直した束を下書きに自動保存する React の hook（#757）。まとめ方は component-library.ts、
// 保存の流れは画面と同じ DraftSaver（workspace.ts）。

import { createContext, useCallback, useMemo, useRef, useState } from "react";
import { useLoad } from "./load.ts";
import schema from "../../../schema/jsonui.schema.json";
import { mergeLibraries, type LoadedLibrary } from "./component-library.ts";
import { createHostingClient } from "./hosting-client.ts";
import { hostingFetch } from "./embed-bridge.ts";
import type { Json, JsonObject } from "./json.ts";
import { createLibraryValidator } from "./validate.ts";
import { DraftSaver, type Docs, type SaveStatus } from "./workspace.ts";

const client = createHostingClient(hostingFetch);
// JSON のファイルの import の型は欄ごとの細かい型になり、添字のシグネチャの Json に入らない（中身は JSON そのもの）。
const validate = createLibraryValidator(schema as unknown as Json);

export interface ComponentLibraries {
  /** 見本の描画に渡す部品の表（名前 → 定義）。直している束は直した中身。 */
  table: JsonObject;
  /** 表の部品ごとの束の名前。 */
  owners: ReadonlyMap<string, string>;
  /** 束の名前 → 今の中身（下書き、無ければ公開中。読めなかった束は入れない）。 */
  documents: Docs;
  /** 読めなかった束・2 つの束で重なった部品の名前・保存できない束（知らせるだけ）。 */
  problems: string[];
  /** 束の中身を変える（少し待って下書きに保存する）。読んでいない束は無視する。 */
  change(name: string, document: Json): void;
  /** 束の今の中身が `document` で、下書きに保存済みか。 */
  isSaved(name: string, document: Json): boolean;
  /** 送っていない・送っている最中・送れなかった変更があるか。 */
  hasUnsaved(): boolean;
}

/** 右の欄が、画面に無い部品を束から引くための表と束の名前。 */
export const ComponentLibraryInfoContext = createContext<Pick<ComponentLibraries, "table" | "owners">>({ table: {}, owners: new Map() });

/** 打つのが止まってから保存するまでの時間（テーマ・骨格と同じ）。 */
const SAVE_DELAY_MS = 600;

/**
 * 配信にある部品の束を、下書き（無ければ公開中）で読む。配信につないでいないとき（`hosted` が false）は空。
 * `reload` が変わるたびに読み直す。`change` で直した束は、画面と同じく If-Match を付けて下書きに保存する。
 */
export function useComponentLibraries(hosted: boolean, reload: number): ComponentLibraries {
  const [documents, setDocuments] = useState<Docs>(new Map());
  const latest = useRef<Docs>(documents);
  const [loadProblems, setLoadProblems] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<ReadonlyMap<string, SaveStatus>>(new Map());
  const [saver] = useState(
    () =>
      new DraftSaver({
        send: async (name, document, baseHash) => {
          const result = await client.saveComponentLibrary(name, document, baseHash ?? undefined);
          return result.ok ? { ok: true, draftHash: result.value.draftHash } : { ok: false, status: result.status, message: result.message };
        },
        problems: (document) => validate(document).length,
        onStatus: (name, status) => setStatuses((prev) => new Map(prev).set(name, status)),
      }),
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLoad((signal) => {
    // 鍵が変わる・消えるときは、送る前の時計も止める。
    signal.addEventListener("abort", () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    });
    const show = (next: Docs) => {
      latest.current = next;
      setDocuments(next);
    };
    show(new Map());
    setLoadProblems([]);
    setStatuses(new Map());
    saver.reset([]);
    if (!hosted) return;
    void (async () => {
      const list = await client.listComponentLibraries();
      if (signal.aborted) return;
      if (!list.ok) {
        setLoadProblems([`部品の束の一覧を取れない: ${list.message}`]);
        return;
      }
      const problems: string[] = [];
      const loaded: Array<{ name: string; document: Json | null; hash: string | null }> = [];
      for (const entry of list.value.components) {
        const got = await client.getComponentLibrary(entry.name);
        if (signal.aborted) return;
        if (got.ok) loaded.push({ name: entry.name, document: got.value.draft ?? null, hash: got.value.draftHash });
        else problems.push(`部品の束「${entry.name}」を取れない: ${got.message}`);
      }
      const readable = loaded.filter((l) => l.document !== null);
      saver.reset(readable);
      show(new Map(readable.map((l) => [l.name, l.document])));
      setLoadProblems(problems);
    })();
  }, [hosted, reload, saver]);

  const change = useCallback(
    (name: string, document: Json) => {
      if (!latest.current.has(name)) return;
      const next = new Map(latest.current).set(name, document);
      latest.current = next;
      setDocuments(next);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        void saver.update(latest.current);
      }, SAVE_DELAY_MS);
    },
    [saver],
  );

  const isSaved = useCallback((name: string, document: Json) => timer.current === null && saver.savedHash(name, document) !== null, [saver]);
  const hasUnsaved = useCallback(() => timer.current !== null || saver.hasUnsaved, [saver]);

  return useMemo(() => {
    const merged = mergeLibraries([...documents].map(([name, document]): LoadedLibrary => ({ name, document })));
    const problems = [...loadProblems];
    for (const name of merged.duplicates) problems.push(`2 つの束に同じ名前の部品がある: ${name}`);
    for (const [name, status] of statuses) {
      if (status.kind === "conflict") problems.push(`部品の束「${name}」はほかで保存されたので保存を止めた（読み込み直す）`);
      else if (status.kind === "failed") problems.push(`部品の束「${name}」を保存できない: ${status.message}`);
      else if (status.kind === "invalid") problems.push(`部品の束「${name}」はスキーマに合わない所が ${status.count} か所あるので保存しない`);
    }
    return { table: merged.table, owners: merged.owners, documents, problems, change, isSaved, hasUnsaved };
  }, [documents, loadProblems, statuses, change, isSaved, hasUnsaved]);
}

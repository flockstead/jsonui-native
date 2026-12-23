// 画面・店の共通のコンポーネントのタグとアーカイブ（#999）の読み書き。左の欄のレイヤー（絞り込み）と右の欄（画面・コンポーネントを
// 選んだときのタグ・アーカイブ）が同じ情報を見るので、作業画面で 1 つ持ち、Context で渡す（#1726）。判定は organize.ts。

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useLoad } from "./load.ts";
import type { Json } from "./json.ts";
import type { OrganizeSource } from "./organize-source.ts";
import { archiveWarnings, copyMeta, EMPTY_META, entryKey, LIBRARY_ENTRY_PREFIX, type EntryMeta, type MetaPatch, type OrganizeItem } from "./organize.ts";

/** 複製した画面の情報を書くまでに待つ回数と間（画面の下書きが自動で保存されるのを待つ）。 */
const COPY_META_TRIES = 15;
const COPY_META_INTERVAL_MS = 2000;

export interface Organize {
  /** 画面と店の共通のコンポーネントの札（読めるまでは空）。 */
  items: readonly OrganizeItem[];
  /** 読めたか（読めない間はタグ・アーカイブの欄を出さない）。 */
  ready: boolean;
  /** 読めない・書けないときの理由。 */
  problem: string | null;
  /** 札を引く（無ければ空の情報で作る）。 */
  item(kind: OrganizeItem["kind"], name: string): OrganizeItem;
  /** 書いて読み直す。書けたら true。 */
  save(patches: Record<string, MetaPatch>): Promise<boolean>;
  /** アーカイブの前に知らせること。 */
  warnings(item: OrganizeItem): string[];
  /** アーカイブした画面を別の名前で写す（中身とタグ）。作れないときはその理由。 */
  duplicate(item: OrganizeItem, name: string): Promise<string | null>;
  reload(): void;
}

export const OrganizeContext = createContext<Organize | null>(null);

/** タグ・アーカイブの情報。情報の先が無い（サーバに保存していない）ときは null。 */
export function useOrganizeContext(): Organize | null {
  return useContext(OrganizeContext);
}

export function useOrganize(
  source: OrganizeSource | null,
  screens: ReadonlyMap<string, Json | null>,
  libraries: readonly string[],
  owners: ReadonlyMap<string, string>,
  onCreate: (name: string, document: Json) => Promise<string | null>,
  onMeta: (meta: ReadonlyMap<string, EntryMeta>) => void,
  reloadSeq: number,
): Organize | null {
  const [meta, setMeta] = useState<ReadonlyMap<string, EntryMeta> | null>(null);
  const [published, setPublished] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [nudge, setNudge] = useState(0);
  const onMetaRef = useRef(onMeta);
  onMetaRef.current = onMeta;
  // 読み込みが重なったら、最後に始めたものの結果だけを使う（古い応答で新しい値を戻さない）。
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    if (source === null) return;
    const seq = ++loadSeq.current;
    const [read, list, libs] = await Promise.all([source.meta(), source.list(), source.listComponentLibraries()]);
    if (seq !== loadSeq.current) return;
    if (!read.ok) {
      setProblem(`タグ・アーカイブを読めない: ${read.message}`);
      return;
    }
    // 配信中の印は読めたときだけ（埋め込みでは一覧が空なので出ない）。
    const live = new Set<string>();
    if (list.ok) for (const screen of list.value.screens) if (screen.publishedHash !== null) live.add(screen.name);
    if (libs.ok) for (const library of libs.value.components) if (library.publishedHash !== null) live.add(LIBRARY_ENTRY_PREFIX + library.name);
    const entries = new Map(Object.entries(read.value.meta));
    setProblem(null);
    setMeta(entries);
    setPublished(live);
    onMetaRef.current(entries);
  }, [source]);
  useLoad(() => void load(), [load, reloadSeq, nudge]);

  const save = useCallback(
    async (patches: Record<string, MetaPatch>) => {
      if (source === null) return false;
      const result = await source.saveMeta(patches);
      setProblem(result.ok ? null : `保存できない: ${result.message}`);
      await load();
      return result.ok;
    },
    [source, load],
  );

  const items = useMemo(() => {
    if (meta === null) return [];
    const of = (kind: OrganizeItem["kind"], name: string): OrganizeItem => {
      const key = entryKey({ kind, name });
      return { kind, name, published: published.has(key), meta: meta.get(key) ?? EMPTY_META };
    };
    return [...[...screens.keys()].map((name) => of("screen", name)), ...libraries.map((name) => of("library", name))];
  }, [meta, published, screens, libraries]);

  const screensRef = useRef(screens);
  screensRef.current = screens;
  const duplicate = useCallback(
    async (item: OrganizeItem, name: string): Promise<string | null> => {
      if (source === null) return "保存先が無い";
      const original = screensRef.current.get(item.name) ?? null;
      if (original === null) return "元の画面の中身が無い";
      const failed = await onCreate(name, structuredClone(original));
      if (failed !== null) return failed;
      // 情報は、写した画面の下書きがサーバに保存されてから書ける（無い札は書かれない）ので、書けるまで少し待って書き直す。
      const patch = copyMeta(item.meta);
      for (let i = 0; i < COPY_META_TRIES; i++) {
        await new Promise((resolve) => setTimeout(resolve, COPY_META_INTERVAL_MS));
        const result = await source.saveMeta({ [name]: patch });
        if (result.ok && result.value.saved > 0) break;
        if (!result.ok) {
          setProblem(`複製のタグを書けない: ${result.message}`);
          break;
        }
      }
      await load();
      return null;
    },
    [source, onCreate, load],
  );

  return useMemo(() => {
    if (source === null) return null;
    const archived = new Set(items.filter((i) => i.kind === "screen" && i.meta.archivedAt !== null).map((i) => i.name));
    return {
      items,
      ready: meta !== null,
      problem,
      item: (kind, name) => items.find((i) => i.kind === kind && i.name === name) ?? { kind, name, published: false, meta: EMPTY_META },
      save,
      warnings: (item) => archiveWarnings(item, owners, screens, archived),
      duplicate,
      reload: () => setNudge((n) => n + 1),
    };
  }, [source, items, meta, problem, save, owners, screens, duplicate]);
}

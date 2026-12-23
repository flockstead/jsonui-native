// アーカイブした画面をキャンバス・レイヤー・ページの一覧で隠す（#1170）。整理の情報（/v1/admin/meta）を読み、
// 整理のタブで書き直したら知らせを受けて合わせる。隠すのはエディタの見方だけで、配信・保存・矢印の検査には触らない。

import { useCallback, useMemo, useRef, useState } from "react";
import { useLoad } from "./load.ts";
import type { OrganizeSource } from "./organize-source.ts";
import { recall, remember } from "./window-prefs.ts";
import { archivedCount, archivedScreenNames, hiddenScreens, type EntryMeta } from "./organize.ts";

/** アーカイブした画面を出すかを覚えておく場所。この窓の中だけの好み。 */
const SHOW_KEY = "jsonui-editor.show-archived";

export interface ArchivedScreens {
  /** アーカイブした画面の名前（出すかどうかに依らない）。 */
  archived: ReadonlySet<string>;
  /** 今隠す画面（出すときは空）。キャンバス・レイヤー・ページの一覧で使う。 */
  hidden: ReadonlySet<string>;
  /** 今ある画面のうちアーカイブした数。 */
  count: number;
  /** アーカイブした画面を出すか。 */
  show: boolean;
  setShow(show: boolean): void;
  /** 整理のタブが読み直した情報で合わせる。 */
  update(meta: ReadonlyMap<string, Pick<EntryMeta, "archivedAt">>): void;
}

const NONE: ReadonlySet<string> = new Set();

/** 整理の情報の先（source）が無いエディタでは、アーカイブの情報が無いので何も隠さない。読めないときも隠さない（画面が見えなくなるよりよい）。 */
export function useArchivedScreens(source: OrganizeSource | null, reload: number, screens: ReadonlyMap<string, unknown>): ArchivedScreens {
  const [archived, setArchived] = useState<ReadonlySet<string>>(NONE);
  const [show, setShowState] = useState(() => recall(SHOW_KEY) === "true");
  // 読み込みと整理のタブの知らせが重なったら、後に来たものを使う（古い応答で新しい値を戻さない）。
  const seq = useRef(0);
  useLoad(() => {
    if (source === null) {
      setArchived(NONE);
      return;
    }
    const mine = ++seq.current;
    void source.meta().then((result) => {
      if (mine !== seq.current || !result.ok) return;
      setArchived(archivedScreenNames(result.value.meta));
    });
  }, [source, reload]);
  const update = useCallback((meta: ReadonlyMap<string, Pick<EntryMeta, "archivedAt">>) => {
    seq.current += 1;
    setArchived(archivedScreenNames(meta));
  }, []);
  const setShow = useCallback((next: boolean) => {
    setShowState(next);
    remember(SHOW_KEY, String(next));
  }, []);
  const hidden = useMemo(() => hiddenScreens(archived, screens.keys(), show), [archived, screens, show]);
  const count = useMemo(() => archivedCount(archived, screens.keys()), [archived, screens]);
  return { archived, hidden, count, show, setShow, update };
}

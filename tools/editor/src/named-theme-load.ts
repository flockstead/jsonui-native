// 配信の名前付きのテーマ（骨格の theme が指す。#758）を読み込む React の hook。キャンバスの色に足す（theme.ts の withNamedThemeColors）。

import { useState } from "react";
import { createHostingClient } from "./hosting-client.ts";
import { hostingFetch } from "./embed-bridge.ts";
import type { Json } from "./json.ts";
import { useLoad } from "./load.ts";

const client = createHostingClient(hostingFetch);

export interface NamedThemes {
  /** 名前と、下書き（無ければ null）。 */
  themes: Array<{ name: string; theme: Json | null }>;
  /** 読めなかったテーマ（知らせるだけ）。 */
  problems: string[];
}

const EMPTY: NamedThemes = { themes: [], problems: [] };

/** 配信にある名前付きのテーマを下書きで読む。配信につないでいないとき（`hosted` が false）は空。`reload` が変わるたびに読み直す。 */
export function useNamedThemes(hosted: boolean, reload: number): NamedThemes {
  const [themes, setThemes] = useState<NamedThemes>(EMPTY);
  useLoad((signal) => {
    setThemes(EMPTY);
    if (!hosted) return;
    void (async () => {
      const list = await client.listNamedThemes();
      if (signal.aborted) return;
      if (!list.ok) {
        setThemes({ themes: [], problems: [`テーマの一覧を取れない: ${list.message}`] });
        return;
      }
      const problems: string[] = [];
      const loaded: NamedThemes["themes"] = [];
      for (const entry of list.value.themes) {
        const got = await client.getNamedTheme(entry.name);
        if (signal.aborted) return;
        if (got.ok) loaded.push({ name: entry.name, theme: got.value.draft ?? null });
        else problems.push(`テーマ「${entry.name}」を取れない: ${got.message}`);
      }
      setThemes({ themes: loaded, problems });
    })();
  }, [hosted, reload]);
  return themes;
}

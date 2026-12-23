// 画面を選んだときの右パネルの「ほかの言語」（#1626。仕様 16 節）。訳すのは翻訳の画面（TranslateDialog）で、ここはその入口。
// この画面の言語ごとに、訳がない・元の文が変わった文言の数を出し、翻訳の画面をこの画面を選んで開く。

import { useCallback, useMemo, useState, type CSSProperties, type ReactElement } from "react";
import { useLoad } from "./load.ts";
import { createHostingClient } from "./hosting-client.ts";
import { hostingFetch } from "./embed-bridge.ts";
import type { Json } from "./json.ts";
import { localeLabel } from "./locale-texts.ts";
import { PUBLISHED_EVENT } from "./release-unpublished.ts";
import { countRows, EMPTY_TABLE, readTable, rowsOf, seedTable, type TranslateResource, type TranslationTable } from "./translate.ts";
import { useWindowEvent } from "./window-events.ts";

const client = createHostingClient(hostingFetch);

const section: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 8, gridTemplateColumns: "minmax(0, 1fr)" };
const muted: CSSProperties = { color: "#888", fontSize: 12 };

type Loaded = { locale: string; published: boolean; table: TranslationTable; version: Json | null };

export function LocalePanel({ screen, document, onTranslate }: { screen: string; document: Json; onTranslate(): void }): ReactElement {
  const [loaded, setLoaded] = useState<Loaded[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 訳の表と言語の版は画面を選んだとき・公開したときに読む（数えるのは今の画面で、書くたびには読まない）。
  const refresh = useCallback(async () => {
    const [locales, tables] = await Promise.all([client.listLocales(), client.listTranslations()]);
    if (!locales.ok) return setError(locales.message);
    if (!tables.ok) return setError(tables.message);
    setError(null);
    const mine = locales.value.locales.filter((entry) => entry.screen === screen);
    const tags = [...new Set([...mine.map((entry) => entry.locale), ...tables.value.translations.map((entry) => entry.name)])].sort();
    setLoaded(
      await Promise.all(
        tags.map(async (locale): Promise<Loaded> => {
          const entry = mine.find((e) => e.locale === locale);
          const [table, version] = await Promise.all([client.getTranslations(locale), entry === undefined ? Promise.resolve(null) : client.getLocale(screen, locale)]);
          return { locale, published: entry?.publishedHash != null, table: table.ok ? readTable(table.value.draft) : EMPTY_TABLE, version: version?.ok ? version.value.draft : null };
        }),
      ),
    );
  }, [screen]);
  useLoad(() => void refresh(), [refresh]);
  // 公開したら取り直す。
  useWindowEvent(PUBLISHED_EVENT, () => void refresh());

  const summaries = useMemo(() => {
    const resource: TranslateResource = { base: screen, kind: "screen", document };
    return loaded?.map((item) => ({ locale: item.locale, published: item.published, ...countRows(rowsOf(resource, seedTable(item.table, resource, item.version))) })) ?? null;
  }, [loaded, screen, document]);

  return (
    <div style={section}>
      <b>ほかの言語</b>
      <span style={muted}>文言の訳は「翻訳」で、ほかの画面とまとめて書きます。アプリは端末の言語に合う訳を受け取り、合う言語が無ければこの画面のまま出ます。</span>
      {error !== null && <span style={{ color: "#b00" }}>言語の一覧を取れない: {error}</span>}
      {summaries !== null && summaries.length === 0 && <span style={muted}>まだ訳した言語はありません。</span>}
      {summaries?.map((summary) => (
        <span key={summary.locale}>
          {localeLabel(summary.locale)}：
          {summary.total === 0
            ? "訳す文言がありません"
            : summary.untranslated === 0 && summary.stale === 0
              ? "全部訳しました"
              : [summary.untranslated > 0 ? `訳がない ${summary.untranslated} 個` : null, summary.stale > 0 ? `元の文が変わった ${summary.stale} 個` : null].filter(Boolean).join("・")}
          {summary.published ? "" : "（まだ公開していない）"}
        </span>
      ))}
      <button type="button" style={{ justifySelf: "start" }} onClick={onTranslate}>
        この画面を翻訳する
      </button>
    </div>
  );
}

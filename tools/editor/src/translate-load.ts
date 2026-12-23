// 翻訳の画面（#1626）の読み書き。配信から訳せるもの（画面・アプリ全体の設定・店の共通のコンポーネント）の下書きと、
// 言語の版・訳の表を読み、訳から言語の版を作り直して保存する。判定は translate.ts、ここは通信の手順だけ（React に触らない）。
//
// 言語の版は元の文書の写しなので、元の画面を組み替えたら訳を当て直さないと、その言語のお客さんには前の形が出る。
// 翻訳の画面を開いたときと公開の窓を開いたときに、全部の言語で当て直す（syncLanguage）。

import { documentHash, type HostingClient, type HostingLocale } from "./hosting-client.ts";
import type { Json } from "./json.ts";
import { EMPTY_TABLE, localePlan, readTable, seedTable, shouldSaveTable, type TranslateResource, type TranslationTable } from "./translate.ts";

/** 1 つの言語の、保存してある言語の版（元の札 → 下書き）と訳の表。`tableHash` は表の下書き（まだ無ければ null）。 */
export interface LanguageState {
  locale: string;
  versions: Map<string, { hash: string; draft: Json | null }>;
  table: TranslationTable;
  tableHash: string | null;
}

export interface TranslateData {
  resources: TranslateResource[];
  /** 言語の版か訳の表のある言語（ASCII の順）。 */
  locales: string[];
  /** 言語の版の札の一覧。 */
  entries: HostingLocale[];
}

type Fail = { ok: false; message: string };

/** 訳せるものの下書きと、言語の一覧を読む。 */
export async function loadResources(client: HostingClient): Promise<{ ok: true; value: TranslateData } | Fail> {
  const [screens, apps, libraries, locales, tables] = await Promise.all([client.list(), client.listApps(), client.listComponentLibraries(), client.listLocales(), client.listTranslations()]);
  if (!screens.ok) return { ok: false, message: `画面の一覧を取れない: ${screens.message}` };
  if (!apps.ok) return { ok: false, message: `アプリ全体の設定の一覧を取れない: ${apps.message}` };
  if (!libraries.ok) return { ok: false, message: `店の共通のコンポーネントの一覧を取れない: ${libraries.message}` };
  if (!locales.ok) return { ok: false, message: `言語の版の一覧を取れない: ${locales.message}` };
  if (!tables.ok) return { ok: false, message: `訳の表の一覧を取れない: ${tables.message}` };
  type Want = { base: string; kind: TranslateResource["kind"]; get: () => ReturnType<HostingClient["get"]> };
  const wants: Want[] = [
    ...screens.value.screens.filter((s) => s.draftHash !== null).map((s): Want => ({ base: s.name, kind: "screen", get: () => client.get(s.name) })),
    ...libraries.value.components.filter((s) => s.draftHash !== null).map((s): Want => ({ base: `_components.${s.name}`, kind: "components", get: () => client.getComponentLibrary(s.name) })),
    ...apps.value.apps.filter((s) => s.draftHash !== null).map((s): Want => ({ base: `_app.${s.name}`, kind: "app", get: () => client.getApp(s.name) })),
  ];
  const got = await Promise.all(wants.map(async (want) => ({ want, result: await want.get() })));
  const resources: TranslateResource[] = [];
  for (const { want, result } of got) {
    if (!result.ok) return { ok: false, message: `${want.base} を取れない: ${result.message}` };
    if (result.value.draft !== null) resources.push({ base: want.base, kind: want.kind, document: result.value.draft });
  }
  const tags = new Set([...locales.value.locales.map((entry) => entry.locale), ...tables.value.translations.map((entry) => entry.name)]);
  return { ok: true, value: { resources, locales: [...tags].sort(), entries: locales.value.locales } };
}

/**
 * 1 つの言語の言語の版と訳の表を読む。表がまだ無ければ、今ある言語の版から作る（右の欄で訳した版を引き継ぐ。保存は syncLanguage）。
 */
export async function loadLanguage(client: HostingClient, data: TranslateData, locale: string): Promise<{ ok: true; value: LanguageState } | Fail> {
  const mine = data.entries.filter((entry) => entry.locale === locale && entry.draftHash !== null);
  const [table, ...drafts] = await Promise.all([client.getTranslations(locale), ...mine.map((entry) => client.getLocale(entry.screen, locale))]);
  if (!table.ok && table.status !== 404) return { ok: false, message: `訳の表を取れない: ${table.message}` };
  const versions = new Map<string, { hash: string; draft: Json | null }>();
  for (const [index, entry] of mine.entries()) {
    const got = drafts[index];
    if (got === undefined || !got.ok) return { ok: false, message: `${entry.screen} の言語の版を取れない: ${got?.message ?? ""}` };
    versions.set(entry.screen, { hash: got.value.draftHash ?? "", draft: got.value.draft });
  }
  let read = table.ok ? readTable(table.value.draft) : EMPTY_TABLE;
  for (const resource of data.resources) read = seedTable(read, resource, versions.get(resource.base)?.draft ?? null);
  return { ok: true, value: { locale, versions, table: read, tableHash: table.ok ? table.value.draftHash : null } };
}

/**
 * 訳の表を保存し、訳から作り直した言語の版のうち、保存してあるものと違うものを保存する（`only` があればそのものだけ）。
 * 訳が 1 つも無いものの言語の版は作らない（あるものは消さない）。返すのは保存後の様子と、保存できなかったもの。
 * 412（ほかで保存された）は conflict にして、読み込み直すよう促す。
 */
export async function syncLanguage(
  client: HostingClient,
  resources: ReadonlyArray<TranslateResource>,
  state: LanguageState,
  only?: string,
): Promise<{ state: LanguageState; errors: string[]; conflict: boolean; saved: number }> {
  const errors: string[] = [];
  let conflict = false;
  let saved = 0;
  const versions = new Map(state.versions);
  for (const { base, document } of localePlan(resources, state.table, only)) {
    const before = versions.get(base);
    if (before !== undefined && before.hash === (await documentHash(document))) continue;
    const result = await client.saveLocale(base, state.locale, document, before?.hash);
    if (result.ok) {
      versions.set(base, { hash: result.value.draftHash, draft: document });
      saved += 1;
    } else if (result.status === 412) conflict = true;
    else errors.push(`${base}: ${result.message}`);
  }
  let tableHash = state.tableHash;
  // TranslationTable は省ける欄（owner?）を持つ interface なので Json に入らない。中身は JSON そのもの。
  const table = state.table as unknown as Json;
  if (shouldSaveTable(state.table, tableHash, await documentHash(table))) {
    const result = await client.saveTranslations(state.locale, table, tableHash ?? undefined);
    if (result.ok) tableHash = result.value.draftHash;
    else if (result.status === 412) conflict = true;
    else errors.push(`訳の表: ${result.message}`);
  }
  return { state: { ...state, versions, tableHash }, errors, conflict, saved };
}

/** 全部の言語で、言語の版を今の元の文書に当て直す（公開の窓を開いたとき）。返すのは当て直した版の数と、保存できなかったもの。 */
export async function syncAllLanguages(client: HostingClient): Promise<{ saved: number; errors: string[] }> {
  const data = await loadResources(client);
  if (!data.ok) return { saved: 0, errors: [data.message] };
  let saved = 0;
  const errors: string[] = [];
  for (const locale of data.value.locales) {
    const state = await loadLanguage(client, data.value, locale);
    if (!state.ok) {
      errors.push(state.message);
      continue;
    }
    const result = await syncLanguage(client, data.value.resources, state.value);
    saved += result.saved;
    errors.push(...result.errors.map((error) => `${locale}: ${error}`));
    if (result.conflict) errors.push(`${locale}: ほかで保存されたので当て直せなかった`);
  }
  return { saved, errors };
}

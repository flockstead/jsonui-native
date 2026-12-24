// 翻訳の画面の判定。画面・アプリ全体の設定（骨格）・店の共通のコンポーネント（部品の束）の文言を言語ごとに並べ、
// 訳がない・元の文が変わって古くなった所を見分け、訳から言語の版を作る。React と通信には触らない。
//
// 訳は「訳の表」（配信の札 `_translations.<言語タグ>`）に、文言の場所（JSON Pointer）ごとに、訳したときの原文と訳で持つ。
// 今の原文と覚えた原文が違えば「古い」。古い訳も、直すまでは言語の版に出す（何も出ないより前の訳のほうが読める）。
// 配る訳は言語の版（札 `_locale.<元の札>@<言語タグ>`）で、元の文書の文言を訳に置き換えて作る（locale-texts.ts）。

import { isObject, type Json } from "./json.ts";
import { expressionMismatch, isPlainSource, ownerOf, readSpot, textSpots, writeSpot, type TextSpot } from "./locale-texts.ts";

/** 訳せるもの 1 つ。`base` は配信の元の札の名前（画面名・`_app.<アプリ名>`・`_components.<束の名前>`）。 */
export interface TranslateResource {
  base: string;
  kind: "screen" | "app" | "components";
  document: Json;
}

/** 訳の表の 1 か所。`owner` は文言のすぐ上の部品（`type#id`。組み替えて別の部品になった所の訳を使わない）。 */
export interface TranslationRecord {
  source: string;
  text: string;
  owner?: string;
  /** 場合によって変わる文の一部なら、その式の骨組み（条件を直した式に、番号だけで別の文の訳を当てない）。 */
  shape?: string;
}

export interface TranslationTable {
  version: 1;
  entries: Record<string, Record<string, TranslationRecord>>;
}

export type RowStatus = "untranslated" | "stale" | "done";

/** 翻訳の画面の 1 行（1 つのものの中の同じ原文をまとめる）。 */
export interface TranslateRow {
  source: string;
  /** 今の訳（古い訳を含む。無ければ空）。 */
  text: string;
  status: RowStatus;
  /** 古いとき、訳したときの原文。 */
  previous?: string;
  /** この原文のある場所（JSON Pointer）。 */
  pointers: string[];
}

export const EMPTY_TABLE: TranslationTable = { version: 1, entries: {} };

/** JSON の中の場所を JSON Pointer にする。 */
export function pointerOf(path: ReadonlyArray<string | number>): string {
  return path.map((step) => `/${String(step).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
}

/** 訳の表で文言を指すキー（JSON Pointer。式の中の文字なら、後ろに `#番号`）。 */
export function spotKey(spot: TextSpot): string {
  return pointerOf(spot.path) + (spot.part === undefined ? "" : `#${spot.part}`);
}

/** 配信から読んだ訳の表を確かめる（形の違うものは空の表として読む。表はエディタだけが書く）。 */
export function readTable(value: Json | null | undefined): TranslationTable {
  if (!isObject(value) || value.version !== 1 || !isObject(value.entries)) return { version: 1, entries: {} };
  const entries: TranslationTable["entries"] = {};
  for (const [base, spots] of Object.entries(value.entries)) {
    if (!isObject(spots)) continue;
    const records: Record<string, TranslationRecord> = {};
    for (const [pointer, record] of Object.entries(spots)) {
      if (!isObject(record) || typeof record.source !== "string" || typeof record.text !== "string") continue;
      records[pointer] = { source: record.source, text: record.text, ...(typeof record.owner === "string" ? { owner: record.owner } : {}), ...(typeof record.shape === "string" ? { shape: record.shape } : {}) };
    }
    entries[base] = records;
  }
  return { version: 1, entries };
}

/**
 * 場合によって変わる文の一部の訳。式の枝を足す・入れ替えると番号がずれるので、同じ値の訳から今の文と同じ原文のものを先に探す。
 * 無ければ、条件が同じ式で、その番号の文だけを直したときに限り、番号の訳を古い訳として使う。
 */
function partRecord(records: Readonly<Record<string, TranslationRecord>>, spots: readonly TextSpot[], spot: TextSpot): TranslationRecord | undefined {
  const prefix = `${pointerOf(spot.path)}#`;
  const same = Object.entries(records).find(([key, record]) => key.startsWith(prefix) && record.source === spot.text);
  if (same !== undefined) return same[1];
  const key = spotKey(spot);
  const record = Object.hasOwn(records, key) ? records[key] : undefined;
  if (record === undefined || record.shape !== spot.shape) return undefined;
  return spots.some((other) => spotKey(other).startsWith(prefix) && other.text === record.source) ? undefined : record;
}

/** 同じ場所のコンポーネントの、名前だけが変わったか（ほかの部品との入れ替わりは、別の文とみなして訳を使わない）。 */
const renamed = (before: string | undefined, now: string | undefined): boolean => before !== undefined && now !== undefined && before !== now && before.startsWith("@component/") && now.startsWith("@component/");

/** 文言の場所ごとの、使える訳（部品が同じで、訳が空でないもの）。 */
function usable(resource: TranslateResource, table: TranslationTable) {
  const records = table.entries[resource.base] ?? {};
  const spots = textSpots(resource.document);
  // 場所か部品が変わった文の訳（コンポーネントにした・名前を変えた）。今の場所では使えない訳を、原文がまったく同じ文に使う。
  const current = new Map(spots.map((spot) => [spotKey(spot), ownerOf(resource.document, spot.path)]));
  const moved = new Map<string, TranslationRecord>();
  for (const [pointer, record] of Object.entries(records)) if (record.text.trim() !== "" && (!current.has(pointer) || renamed(record.owner, current.get(pointer)))) moved.set(record.source, record);
  return spots.map((spot) => {
    const pointer = spotKey(spot);
    const owner = ownerOf(resource.document, spot.path);
    const record = spot.part === undefined ? (Object.hasOwn(records, pointer) ? records[pointer] : undefined) : partRecord(records, spots, spot);
    const ok = record !== undefined && record.text.trim() !== "" && (record.owner === undefined || record.owner === owner);
    const from = ok ? undefined : moved.get(spot.text);
    return { spot, pointer, owner, record: ok ? record : from === undefined ? undefined : { source: from.source, text: from.text, owner } };
  });
}

/** 1 つのものの行（原文の出た順）。 */
export function rowsOf(resource: TranslateResource, table: TranslationTable): TranslateRow[] {
  const rows = new Map<string, TranslateRow>();
  for (const { spot, pointer, record } of usable(resource, table)) {
    let row = rows.get(spot.text);
    if (row === undefined) {
      row = { source: spot.text, text: "", status: "untranslated", pointers: [] };
      rows.set(spot.text, row);
    }
    row.pointers.push(pointer);
    if (record === undefined || row.status === "done") continue;
    if (record.source === spot.text) {
      row.status = "done";
      row.text = record.text;
      delete row.previous;
    } else if (row.status === "untranslated") {
      row.status = "stale";
      row.text = record.text;
      row.previous = record.source;
    }
  }
  return [...rows.values()];
}

/** 行の数え（全部・訳がない・古い）。 */
export function countRows(rows: ReadonlyArray<TranslateRow>): { total: number; untranslated: number; stale: number } {
  return {
    total: rows.length,
    untranslated: rows.filter((row) => row.status === "untranslated").length,
    stale: rows.filter((row) => row.status === "stale").length,
  };
}

/**
 * 1 つの原文の訳を書いた表を返す（元の表は変えない）。この原文のある場所全部に、今の原文と訳を覚える。訳が空なら消す。
 * あわせて、そのものの今は無い場所の訳を捨てる（消した文言の訳を残さない）。
 */
export function withTranslation(table: TranslationTable, resource: TranslateResource, source: string, text: string): TranslationTable {
  const spots = textSpots(resource.document);
  const current = new Set(spots.map((spot) => spotKey(spot)));
  const records: Record<string, TranslationRecord> = {};
  for (const [pointer, record] of Object.entries(table.entries[resource.base] ?? {})) {
    if (current.has(pointer) && !pointer.includes("#")) records[pointer] = record;
  }
  // 場所が変わった文の訳は、今の場所へ移して持つ。場合によって変わる文の一部は、今の番号へ移して持つ（枝を入れ替えた後に、ほかの文の訳を失わないように）。
  for (const { spot, pointer, record } of usable(resource, table)) {
    if (record !== undefined) records[pointer] = { ...record, ...(spot.shape === undefined ? {} : { shape: spot.shape }) };
  }
  for (const spot of spots) {
    if (spot.text !== source) continue;
    const pointer = spotKey(spot);
    if (text.trim() === "") delete records[pointer];
    else records[pointer] = { source, text, owner: ownerOf(resource.document, spot.path), ...(spot.shape === undefined ? {} : { shape: spot.shape }) };
  }
  const entries = { ...table.entries };
  if (Object.keys(records).length === 0) delete entries[resource.base];
  else entries[resource.base] = records;
  return { version: 1, entries };
}

/**
 * [base] のほかの画面などで、もう訳した文（原文 → 訳。訳し方が分かれていれば、多い順に全部）。
 * 見るのは今ある [bases] だけ。場合によって変わる文の一部の訳（前後につなぐ形になっている）・差し込みが元の文と違う訳・元の文を写しただけでまだ訳していないものは使わない。
 */
export function translatedElsewhere(table: TranslationTable, base: string, bases: readonly string[]): Map<string, string[]> {
  const counts = new Map<string, Map<string, number>>();
  for (const other of bases) {
    if (other === base) continue;
    for (const [pointer, { source, text }] of Object.entries(table.entries[other] ?? {})) {
      if (text.trim() === "" || pointer.includes("#") || expressionMismatch(source, text) !== null || (text === source && !isPlainSource(source))) continue;
      const texts = counts.get(source) ?? new Map<string, number>();
      counts.set(source, texts.set(text, (texts.get(text) ?? 0) + 1));
    }
  }
  return new Map([...counts].map(([source, texts]) => [source, [...texts].sort((a, b) => b[1] - a[1]).map(([text]) => text)]));
}

/**
 * まだ訳していない行のうち、ほかの所の訳をまとめて入れてよいもの（原文 → 訳）。
 * 訳し方が分かれている文と、場合によって変わる文の一部（つなぎ方で訳が変わる）は、1 つずつ人が選ぶ。
 */
export function reusableTranslations(rows: ReadonlyArray<TranslateRow>, elsewhere: ReadonlyMap<string, readonly string[]>): Map<string, string> {
  const found = new Map<string, string>();
  for (const row of rows) {
    const [text, another] = elsewhere.get(row.source) ?? [];
    if (row.status === "untranslated" && text !== undefined && another === undefined && !row.pointers.some((pointer) => pointer.includes("#"))) found.set(row.source, text);
  }
  return found;
}

/** 画面 [from] のコンポーネント [names] の中の訳を、束 [to] の同じ場所へ写した表。写すものが無ければ元の表のまま。元の訳は変えない。
 *  束の同じ場所にもうある訳は、原文が同じなら残し、違えば（前にあった別の文の古い訳）画面のものにする。 */
export function withSharedTranslations(table: TranslationTable, from: string, to: string, names: readonly string[]): TranslationTable {
  const prefixes = names.map((name) => `${pointerOf(["components", name])}/`);
  const moved = Object.entries(table.entries[from] ?? {}).filter(([pointer]) => prefixes.some((prefix) => pointer.startsWith(prefix)));
  if (moved.length === 0) return table;
  const there = table.entries[to] ?? {};
  const added = moved.filter(([pointer, record]) => there[pointer]?.source !== record.source);
  return added.length === 0 ? table : { version: 1, entries: { ...table.entries, [to]: { ...there, ...Object.fromEntries(added) } } };
}

/**
 * 言語の版を作る。場所ごとに使える訳（古い訳を含む）を当て、無い場所は同じ原文の済んだ訳を当てる（同じ文言を後から足した所）。
 * 当てる訳が 1 つも無ければ null（言語の版を作らない）。
 */
export function localizedOf(resource: TranslateResource, table: TranslationTable): Json | null {
  const done = new Map(rowsOf(resource, table).filter((row) => row.status === "done").map((row) => [row.source, row.text]));
  const copy = structuredClone(resource.document);
  let applied = 0;
  for (const { spot, record } of usable(resource, table)) {
    const text = record?.text ?? done.get(spot.text);
    if (text === undefined) continue;
    if (!writeSpot(copy, spot, text)) continue;
    applied += 1;
  }
  return applied === 0 ? null : copy;
}

/**
 * 訳の表がまだ無いものに、今ある言語の版から訳を読み取って表を作る（翻訳の画面より前に右の欄で訳した版を引き継ぐ）。
 * 場所ごとに、言語の版の同じ場所が文字列で、原文と違い、すぐ上の部品が同じなら、今の原文の訳とみなす。
 */
export function seedTable(table: TranslationTable, resource: TranslateResource, localized: Json | null): TranslationTable {
  if (localized === null || table.entries[resource.base] !== undefined) return table;
  const records: Record<string, TranslationRecord> = {};
  for (const spot of textSpots(resource.document)) {
    const value = readSpot(localized, spot);
    const owner = ownerOf(resource.document, spot.path);
    if (value === undefined || value === spot.text || value.trim() === "" || owner !== ownerOf(localized, spot.path)) continue;
    records[spotKey(spot)] = { source: spot.text, text: value, owner, ...(spot.shape === undefined ? {} : { shape: spot.shape }) };
  }
  if (Object.keys(records).length === 0) return table;
  return { version: 1, entries: { ...table.entries, [resource.base]: records } };
}

/** 翻訳の画面に出す名前（画面「home」・アプリ全体の設定「shop」・店の共通のコンポーネント「shop」）。 */
export function resourceLabel(resource: TranslateResource): string {
  const name = resource.base.slice(resource.base.indexOf(".") + 1);
  if (resource.kind === "app") return `アプリ全体の設定「${name}」`;
  if (resource.kind === "components") return `店の共通のコンポーネント「${name}」`;
  return `画面「${resource.base}」`;
}

/**
 * 言語の版を作り直す候補（訳が 1 つも無いものは作らない。あるものは消さない）。`saved` は保存してある版の下書きのハッシュ。
 * 保存するかは、候補の中身のハッシュが `saved` と違うかで決める（ハッシュは通信の側で計る）。
 */
export function localePlan(resources: ReadonlyArray<TranslateResource>, table: TranslationTable, only?: string): Array<{ base: string; document: Json }> {
  return resources.flatMap((resource) => {
    if (only !== undefined && resource.base !== only) return [];
    const document = localizedOf(resource, table);
    return document === null ? [] : [{ base: resource.base, document }];
  });
}

/** 訳の表を保存するか（まだ無い表は、訳が 1 つでもあるときだけ作る。ある表は中身が変わったら）。 */
export function shouldSaveTable(table: TranslationTable, savedHash: string | null, currentHash: string): boolean {
  if (savedHash === null) return Object.keys(table.entries).length > 0;
  return savedHash !== currentHash;
}

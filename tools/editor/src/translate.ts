// 翻訳の画面（#1626）の判定。画面・アプリ全体の設定（骨格）・店の共通のコンポーネント（部品の束）の文言を言語ごとに並べ、
// 訳がない・元の文が変わって古くなった所を見分け、訳から言語の版を作る。React と通信には触らない。
//
// 訳は「訳の表」（配信の札 `_translations.<言語タグ>`）に、文言の場所（JSON Pointer）ごとに、訳したときの原文と訳で持つ。
// 今の原文と覚えた原文が違えば「古い」。古い訳も、直すまでは言語の版に出す（何も出ないより前の訳のほうが読める）。
// 配る訳は言語の版（札 `_locale.<元の札>@<言語タグ>`）で、元の文書の文言を訳に置き換えて作る（locale-texts.ts）。

import { isObject, type Json } from "./json.ts";
import { at, ownerOf, textSpots } from "./locale-texts.ts";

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

/** 配信から読んだ訳の表を確かめる（形の違うものは空の表として読む。表はエディタだけが書く）。 */
export function readTable(value: Json | null | undefined): TranslationTable {
  if (!isObject(value) || value.version !== 1 || !isObject(value.entries)) return { version: 1, entries: {} };
  const entries: TranslationTable["entries"] = {};
  for (const [base, spots] of Object.entries(value.entries)) {
    if (!isObject(spots)) continue;
    const records: Record<string, TranslationRecord> = {};
    for (const [pointer, record] of Object.entries(spots)) {
      if (!isObject(record) || typeof record.source !== "string" || typeof record.text !== "string") continue;
      records[pointer] = { source: record.source, text: record.text, ...(typeof record.owner === "string" ? { owner: record.owner } : {}) };
    }
    entries[base] = records;
  }
  return { version: 1, entries };
}

/** 文言の場所ごとの、使える訳（部品が同じで、訳が空でないもの）。 */
function usable(resource: TranslateResource, table: TranslationTable) {
  const records = table.entries[resource.base] ?? {};
  return textSpots(resource.document).map((spot) => {
    const pointer = pointerOf(spot.path);
    const owner = ownerOf(resource.document, spot.path);
    const record = Object.hasOwn(records, pointer) ? records[pointer] : undefined;
    const ok = record !== undefined && record.text.trim() !== "" && (record.owner === undefined || record.owner === owner);
    return { spot, pointer, owner, record: ok ? record : undefined };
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
  const current = new Set(spots.map((spot) => pointerOf(spot.path)));
  const records: Record<string, TranslationRecord> = {};
  for (const [pointer, record] of Object.entries(table.entries[resource.base] ?? {})) {
    if (current.has(pointer)) records[pointer] = record;
  }
  for (const spot of spots) {
    if (spot.text !== source) continue;
    const pointer = pointerOf(spot.path);
    if (text.trim() === "") delete records[pointer];
    else records[pointer] = { source, text, owner: ownerOf(resource.document, spot.path) };
  }
  const entries = { ...table.entries };
  if (Object.keys(records).length === 0) delete entries[resource.base];
  else entries[resource.base] = records;
  return { version: 1, entries };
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
    const parent = at(copy, spot.path.slice(0, -1));
    const last = spot.path[spot.path.length - 1];
    if (Array.isArray(parent) && typeof last === "number") parent[last] = text;
    else if (isObject(parent) && typeof last === "string") parent[last] = text;
    else continue;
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
    const value = at(localized, spot.path);
    const owner = ownerOf(resource.document, spot.path);
    if (typeof value !== "string" || value === spot.text || value.trim() === "" || owner !== ownerOf(localized, spot.path)) continue;
    records[pointerOf(spot.path)] = { source: spot.text, text: value, owner };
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

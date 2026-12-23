// 翻訳の画面（#1626・#1689）。EC の管理画面の翻訳のアプリにならい、上で「言語」と「訳すもの」（画面・店の共通の部品・アプリ全体）を選び、
// 表の 1 行ごとに「場所・元の文・訳」を並べる。訳がない所・元の文が変わって古くなった所に印を付け、絞り込める。
// 訳は「保存」で下書きに入れ（訳の表と言語の版。別の言語・別のものへ移るときも先に保存する）、お客さんに出すのは「公開」から。
// 判定は translate.ts・translate-view.ts、読み書きは translate-load.ts。
// ふつうはブラウザの <dialog> を showModal で開く（後ろを触れなくする・Esc で閉じる・フォーカスを返すのはブラウザに任せる）。
// 親のナビの「翻訳」のページ（埋め込みの ?translate=open）では、エディタを出さずにこの画面だけを 1 枚のページで出す（TranslatePage.tsx）。

import { useCallback, useId, useMemo, useState, type CSSProperties, type ReactElement } from "react";
import { useLoad } from "./load.ts";
import type { HostingClient } from "./hosting-client.ts";
import { normalizeLocale } from "./locale-tag.ts";
import { COMMON_LOCALES, expressionMismatch, localeLabel } from "./locale-texts.ts";
import { countRows, rowsOf, withTranslation, type RowStatus, type TranslateResource } from "./translate.ts";
import { loadLanguage, loadResources, syncLanguage, type LanguageState, type TranslateData } from "./translate-load.ts";
import { RESOURCE_KINDS, resourceName, rowPlace, sourceParts, stepResource } from "./translate-view.ts";
import { fail, ok, type Result } from "./result.ts";
import { useBeforeUnload } from "./window-events.ts";
import { useModalDialog } from "./dom-refs.ts";

export interface TranslateDialogProps {
  client: HostingClient;
  /** 開いたときに選ぶもの（画面名など。右の欄の入口から）。 */
  initialBase?: string;
  /** 保存していない変更があるか（あれば、訳す前に知らせる。訳は保存した下書きから作る）。 */
  hasUnsaved: boolean;
  /** 「公開へ」をタップしたとき（窓を閉じて公開の窓を開く）。 */
  onRelease(): void;
  onClose(): void;
  /**
   * 窓でなく 1 枚のページとして出すか（親のナビの「翻訳」のページ。エディタの上に重ねない）。
   * ページでは「閉じる」を出さず、保存していない訳があればページを離れる前にブラウザが確かめる。
   */
  page?: boolean;
}

const BLUE = "#0d99ff";
const ADD = "__add__";
const muted: CSSProperties = { color: "#666", fontSize: 12 };
const field: CSSProperties = { width: "100%", boxSizing: "border-box", fieldSizing: "content", minBlockSize: "2lh", font: "inherit", padding: "4px 6px" } as CSSProperties;
const cell: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", verticalAlign: "top", textAlign: "start" };
const STATUS: Record<RowStatus, { label: string; color: string; background: string }> = {
  untranslated: { label: "未翻訳", color: "#8a5a00", background: "#fff4d6" },
  stale: { label: "元の文が変わった", color: "#b00", background: "#fde8e8" },
  done: { label: "翻訳済み", color: "#0a7a32", background: "#e3f6e9" },
};
type Filter = "all" | "untranslated" | "stale";

export function TranslateDialog({ client, initialBase, hasUnsaved, onRelease, onClose, page = false }: TranslateDialogProps): ReactElement {
  const id = useId();
  // ページのときは開いたままの画面なので、ダイアログとして開かない。
  const [ref, openOnMount] = useModalDialog(!page);
  const [data, setData] = useState<Result<TranslateData> | null>(null);
  const [locale, setLocale] = useState<string | null>(null);
  const [language, setLanguage] = useState<Result<LanguageState> | null>(null);
  /** 最後に保存した（か読んだ）訳の表。「破棄」で戻す先。 */
  const [pristine, setPristine] = useState<LanguageState["table"] | null>(null);
  const [base, setBase] = useState<string | null>(initialBase ?? null);
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);

  const ready = data?.ok === true ? data.value : null;
  const state = language?.ok === true ? language.value : null;
  const dirty = state !== null && pristine !== null && state.table !== pristine;

  const open = useCallback(
    async (tag: string, loaded: TranslateData) => {
      setLocale(tag);
      setLanguage(null);
      setPristine(null);
      setConflict(false);
      const got = await loadLanguage(client, loaded, tag);
      setLanguage(got.ok ? ok(got.value) : fail(got.message));
      if (got.ok) setPristine(got.value.table);
    },
    [client],
  );

  // 開いたときに 1 回だけ読む（言語を変えたときは open だけ）。
  useLoad(() => {
    void (async () => {
      const got = await loadResources(client);
      if (!got.ok) return setData(fail(got.message));
      setData(ok(got.value));
      setBase((now) => (now !== null && got.value.resources.some((r) => r.base === now) ? now : (got.value.resources[0]?.base ?? null)));
      const first = got.value.locales.find((tag) => tag !== "ja") ?? got.value.locales[0];
      if (first !== undefined) await open(first, got.value);
      else setAdding("");
    })();
  }, []);

  /** 訳を保存する（訳の表と、訳のあるものの言語の版）。保存できたら true。 */
  const save = useCallback(async (): Promise<boolean> => {
    if (state === null || ready === null || conflict) return false;
    setSaving(true);
    const result = await syncLanguage(client, ready.resources, state);
    setSaving(false);
    setLanguage((current) => (current?.ok === true && current.value.locale === state.locale ? ok({ ...current.value, versions: result.state.versions, tableHash: result.state.tableHash }) : current));
    if (result.conflict) {
      setConflict(true);
      return false;
    }
    if (result.errors.length > 0) {
      setMessage({ text: `保存できなかった所があります: ${result.errors.join("、")}`, error: true });
      return false;
    }
    setPristine(state.table);
    setMessage({ text: "保存しました。お客さんに出すには「公開」してください。", error: false });
    return true;
  }, [client, ready, state, conflict]);

  /** 別の言語・別のものへ移る前に、保存していない訳を保存する（保存できなければ移らない）。 */
  const leave = async (): Promise<boolean> => !dirty || (await save());

  const write = (resource: TranslateResource, source: string, text: string) => {
    if (state === null) return;
    setMessage(null);
    setLanguage(ok({ ...state, table: withTranslation(state.table, resource, source, text) }));
  };

  const chooseLanguage = async (value: string) => {
    if (value === ADD) return setAdding("");
    if (ready === null || !(await leave())) return;
    setAdding(null);
    await open(value, ready);
  };

  const add = async (raw: string) => {
    const tag = normalizeLocale(raw);
    if (tag === null) return setMessage({ text: "言語が読めません（en・zh-Hant・pt-BR のように書きます）", error: true });
    if (ready === null || !(await leave())) return;
    setAdding(null);
    setMessage(null);
    if (!ready.locales.includes(tag)) setData(ok({ ...ready, locales: [...ready.locales, tag].sort() }));
    await open(tag, ready);
  };

  const chooseResource = async (next: string | null) => {
    if (next === null || next === base) return;
    if (!(await leave())) return;
    setBase(next);
  };

  const close = async () => {
    if (!(await leave())) return;
    ref.current?.close();
  };

  const summaries = useMemo(() => {
    if (ready === null || state === null) return new Map<string, ReturnType<typeof countRows>>();
    return new Map(ready.resources.map((resource) => [resource.base, countRows(rowsOf(resource, state.table))]));
  }, [ready, state]);
  const resource = ready?.resources.find((r) => r.base === base) ?? null;
  const kind = resource?.kind ?? "screen";
  const sameKind = ready?.resources.filter((r) => r.kind === kind) ?? [];
  const order = ready?.resources.map((r) => r.base) ?? [];
  const allRows = resource !== null && state !== null ? rowsOf(resource, state.table) : [];
  const rows = allRows.filter((row) => filter === "all" || row.status === filter);
  const count = countRows(allRows);
  const offered = COMMON_LOCALES.filter((entry) => entry.tag !== "ja" && !ready?.locales.includes(entry.tag));
  const progress = (base: string) => {
    const c = summaries.get(base);
    return c === undefined || c.total === 0 ? "" : c.untranslated + c.stale === 0 ? "（済）" : `（残り ${c.untranslated + c.stale}）`;
  };

  // ページのとき、保存していない訳があればページを離れる前にブラウザが確かめる。
  useBeforeUnload(() => true, page && dirty);

  const body = (
      <div style={{ display: "grid", gridTemplateRows: "auto auto minmax(0, 1fr)", height: "100%" }}>
        <header style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 20px", borderBottom: "1px solid #eee", flexWrap: "wrap", background: dirty ? "#fff8e5" : undefined }}>
          <h2 id={`${id}-title`} style={{ fontSize: 15, margin: 0 }}>
            翻訳
          </h2>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={muted}>訳す言語</span>
            <select value={adding !== null ? ADD : (locale ?? "")} disabled={ready === null || saving} onChange={(event) => void chooseLanguage(event.target.value)}>
              {locale === null && adding === null && <option value="">（まだありません）</option>}
              {ready?.locales.map((tag) => (
                <option key={tag} value={tag}>
                  {localeLabel(tag)}
                </option>
              ))}
              <option value={ADD}>＋ 言語を足す…</option>
            </select>
          </label>
          <span style={{ marginInlineStart: "auto", display: "flex", gap: 8, alignItems: "center" }}>
            {dirty ? (
              <>
                <span style={{ color: "#8a5a00" }}>保存していない訳があります</span>
                <button type="button" disabled={saving} onClick={() => pristine !== null && state !== null && setLanguage(ok({ ...state, table: pristine }))}>
                  破棄
                </button>
                <button type="button" disabled={saving || conflict} onClick={() => void save()} style={{ background: "#1e1e1e", color: "#fff", border: 0, borderRadius: 6, padding: "6px 14px" }}>
                  {saving ? "保存中…" : "保存"}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => { if (!page) ref.current?.close(); onRelease(); }} style={{ background: BLUE, color: "#fff", border: 0, borderRadius: 6, padding: "6px 12px" }}>
                公開へ
              </button>
            )}
            {!page && (
              <button type="button" disabled={saving} onClick={() => void close()}>
                閉じる
              </button>
            )}
          </span>
        </header>
        <div style={{ padding: "8px 20px", borderBottom: "1px solid #eee", display: adding !== null && !hasUnsaved && !conflict && message === null ? "none" : "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {ready !== null && state !== null && adding === null && (
            <>
              <select aria-label="訳すものの種類" value={kind} onChange={(event) => void chooseResource(ready.resources.find((r) => r.kind === event.target.value)?.base ?? null)}>
                {RESOURCE_KINDS.filter((entry) => ready.resources.some((r) => r.kind === entry.kind)).map((entry) => (
                  <option key={entry.kind} value={entry.kind}>
                    {entry.label}
                  </option>
                ))}
              </select>
              {sameKind.length > 1 && (
                <select aria-label="訳すもの" value={base ?? ""} onChange={(event) => void chooseResource(event.target.value)}>
                  {sameKind.map((item) => (
                    <option key={item.base} value={item.base}>
                      {resourceName(item)}
                      {progress(item.base)}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" aria-label="前へ" disabled={stepResource(order, base, -1) === null} onClick={() => void chooseResource(stepResource(order, base, -1))}>
                ‹
              </button>
              <button type="button" aria-label="次へ" disabled={stepResource(order, base, 1) === null} onClick={() => void chooseResource(stepResource(order, base, 1))}>
                ›
              </button>
              <span style={muted}>
                {count.total - count.untranslated - count.stale} / {count.total} 個を翻訳済み
              </span>
              <label style={{ marginInlineStart: "auto", display: "flex", gap: 6, alignItems: "center" }}>
                <span style={muted}>表示</span>
                <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
                  <option value="all">すべて</option>
                  <option value="untranslated">未翻訳だけ（{count.untranslated}）</option>
                  <option value="stale">元の文が変わったものだけ（{count.stale}）</option>
                </select>
              </label>
            </>
          )}
          {hasUnsaved && <span style={{ color: "#8a5a00", flexBasis: "100%" }}>画面に保存していない変更があります。訳は保存した画面から作ります。</span>}
          {conflict && (
            <span style={{ color: "#b00", flexBasis: "100%" }}>
              ほかの所で保存されたので、保存を止めました。
              <button type="button" onClick={() => ready !== null && locale !== null && void open(locale, ready)}>
                読み込み直す
              </button>
            </span>
          )}
          {message !== null && <span style={{ color: message.error ? "#b00" : "#0a7a32", flexBasis: "100%" }}>{message.text}</span>}
        </div>
        <main style={{ overflow: "auto", padding: "12px 20px" }}>
          {data === null && <p>読み込み中…</p>}
          {data?.ok === false && <p style={{ color: "#b00" }}>{data.error}</p>}
          {ready !== null && adding !== null && (
            <section aria-label="言語を足す" style={{ maxWidth: 640 }}>
              <h3 style={{ fontSize: 14, margin: "4px 0 8px" }}>{ready.locales.length === 0 ? "まず、訳す言語を選んでください" : "足す言語を選んでください"}</h3>
              <p style={{ ...muted, margin: "0 0 12px" }}>選んだ言語で、画面の文言を 1 つずつ訳せます。訳していない所は日本語のまま出ます。</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {offered.map((entry) => (
                  <button key={entry.tag} type="button" onClick={() => void add(entry.tag)} style={{ padding: "8px 14px" }}>
                    {entry.name}
                  </button>
                ))}
              </div>
              <form
                style={{ display: "flex", gap: 6, alignItems: "center", marginBlockStart: 16 }}
                onSubmit={(event) => {
                  event.preventDefault();
                  void add(adding);
                }}
              >
                <span style={muted}>ほかの言語</span>
                <input aria-label="ほかの言語の記号" value={adding} placeholder="例：it" size={10} onChange={(event) => setAdding(event.target.value)} />
                <button type="submit" disabled={adding.trim() === ""}>
                  足す
                </button>
                {ready.locales.length > 0 && (
                  <button type="button" onClick={() => setAdding(null)}>
                    やめる
                  </button>
                )}
              </form>
            </section>
          )}
          {adding === null && language?.ok === false && <p style={{ color: "#b00" }}>{language.error}</p>}
          {adding === null && locale !== null && language === null && <p>読み込み中…</p>}
          {adding === null && state !== null && resource !== null && (
            <>
              {rows.length === 0 ? (
                <p style={muted}>{count.total === 0 ? "訳す文言がありません。" : "当てはまる文言はありません。"}</p>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
                  <thead>
                    <tr style={{ position: "sticky", top: -12, background: "#fff", zIndex: 1 }}>
                      <th style={{ ...cell, width: "22%", ...muted }}>場所</th>
                      <th style={{ ...cell, width: "36%", ...muted }}>元の文（日本語）</th>
                      <th style={{ ...cell, ...muted }}>{localeLabel(state.locale)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const mismatch = row.text.trim() === "" ? null : expressionMismatch(row.source, row.text);
                      const inputId = `${id}-${row.pointers[0] ?? row.source}`;
                      return (
                        <tr key={row.source}>
                          <td style={cell}>
                            <label htmlFor={inputId} style={{ display: "grid", gap: 4, justifyItems: "start" }}>
                              <span style={{ overflowWrap: "anywhere" }}>{rowPlace(resource, row)}</span>
                              {row.status !== "done" && <Badge status={row.status} />}
                            </label>
                          </td>
                          <td style={{ ...cell, overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
                            {sourceParts(row.source).map((part, index) =>
                              part.expression ? (
                                <span key={index} title={`お客さんごとに変わる値：${part.text}`} style={{ background: "#eef1f5", color: "#445", borderRadius: 4, padding: "0 6px", fontSize: 12 }}>
                                  値
                                </span>
                              ) : (
                                <span key={index}>{part.text}</span>
                              ),
                            )}
                            {row.previous !== undefined && <div style={{ ...muted, marginBlockStart: 6 }}>訳したときの元の文：{row.previous}</div>}
                          </td>
                          <td style={cell}>
                            <textarea id={inputId} style={field} value={row.text} placeholder="空のままなら日本語で出ます" onChange={(event) => write(resource, row.source, event.target.value)} />
                            {row.text === "" && row.source.includes("${") && (
                              <button type="button" style={{ marginBlockStart: 4, marginInlineEnd: 6 }} title="「値」の所はそのまま残し、まわりの文だけを訳します" onClick={() => write(resource, row.source, row.source)}>
                                元の文を写して直す
                              </button>
                            )}
                            {row.status === "stale" && (
                              <button type="button" style={{ marginBlockStart: 4 }} onClick={() => write(resource, row.source, row.text)}>
                                この訳のまま使う
                              </button>
                            )}
                            {mismatch !== null && (
                              <div style={{ color: "#8a5a00", fontSize: 12, marginBlockStart: 4 }}>
                                差し込み（{"${…}"}）が元の文と違います。{mismatch.missing.length > 0 ? `足りない: ${mismatch.missing.join("・")}。` : ""}
                                {mismatch.extra.length > 0 ? `元に無い: ${mismatch.extra.join("・")}。` : ""}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </>
          )}
        </main>
      </div>
  );
  if (page) {
    return (
      <section aria-labelledby={`${id}-title`} style={{ height: "100vh", fontSize: 13, color: "#1e1e1e", background: "#fff" }}>
        {body}
      </section>
    );
  }
  return (
    <dialog
      ref={openOnMount}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      onCancel={(event) => {
        // Esc でも、保存していない訳を先に保存してから閉じる。
        if (!dirty) return;
        event.preventDefault();
        void close();
      }}
      style={{ border: 0, borderRadius: 10, padding: 0, width: 1100, maxWidth: "calc(100vw - 32px)", height: "calc(100vh - 64px)", boxShadow: "0 12px 40px rgb(0 0 0 / 0.25)", fontSize: 13, color: "#1e1e1e" }}
    >
      {body}
    </dialog>
  );
}

function Badge({ status, count }: { status: RowStatus; count?: number }): ReactElement {
  const look = STATUS[status];
  return (
    <span style={{ color: look.color, background: look.background, borderRadius: 999, padding: "1px 8px", fontSize: 11, whiteSpace: "nowrap" }}>
      {count === undefined ? look.label : `${look.label} ${count}`}
    </span>
  );
}

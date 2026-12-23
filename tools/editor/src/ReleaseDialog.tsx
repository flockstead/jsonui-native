// まとめて公開する窓（リリース。#719）。公開中と違う下書きのある札（画面・画面の言語の版・テーマ・アプリの骨格）を選んで 1 回で公開し、
// 前のリリースをまとめて戻す。どの札を出すか・名前は release.ts、通信は hosting-client.ts。
// ブラウザの <dialog> を showModal で開く（後ろを触れなくする・Esc で閉じる・フォーカスを返すのはブラウザに任せる）。

import { Fragment, useCallback, useMemo, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { useLoad } from "./load.ts";
import type { HostingClient, HostingRelease, HostingScreen } from "./hosting-client.ts";
import { mergeLibraries } from "./component-library.ts";
import type { Json } from "./json.ts";
import { checkDrafts, type CheckIssue } from "./release-check.ts";
import { plainIssue } from "./release-plain.ts";
import { placeLabel } from "./place-label.ts";
import { PUBLISHED_EVENT, unpublishedTargets, unpublishedText, type UnpublishedTarget } from "./release-unpublished.ts";
import { hasFailures, outcomeText, runReleaseTests, testedScreens, type ReleaseTestOutcome } from "./release-tests.ts";
import { exploreRelease, type ExploreReport } from "./release-explore.ts";
import { ReleaseChanges } from "./ReleaseChanges.tsx";
import { syncAllLanguages } from "./translate-load.ts";
import { canRollback, conflictText, entryChange, entryKey, entryLabel, initialChoice, issuesForChosen, keptChoice, leftOutBases, leftOutLibraries, releaseCandidates, usedComponents, withLocales, type ReleaseCandidate, type ReleaseFocus } from "./release.ts";
import { screenLabel, screenTitle } from "./component-labels.ts";
import { fail, ok, type Result } from "./result.ts";
import { useModalDialog } from "./dom-refs.ts";
import { DiscardButton } from "./DiscardButton.tsx";
import { isDiscardable, type Discardable } from "./side-drafts.ts";

export interface ReleaseDialogProps {
  client: HostingClient;
  /** 保存していない変更があるか（あれば、公開する前に知らせる）。 */
  hasUnsaved: boolean;
  /** 窓を開いた所。初めに選んでおく札を決める（ほかの変更は一覧に出すが、選んでおかない）。 */
  focus: ReleaseFocus;
  /** 下書きの変更を破棄して公開中の版に戻す。戻せなければ理由を返す。無ければボタンを出さない（エディタの無い翻訳のページ）。 */
  onDiscard?(entry: Discardable): Promise<string | null>;
  onClose(): void;
}

/** published: 今公開中の画面。known: 配信にある画面（下書きだけのものを含む）。 */
type Loaded = { candidates: ReleaseCandidate[]; releases: HostingRelease[]; published: ReadonlySet<string>; known: ReadonlySet<string> };
/** テストを回すための下書き（画面・テスト・部品の束をまとめた表）。取れなければ failed。 */
type Drafts = Result<{ screens: Map<string, Json | null>; tests: Map<string, Json | null>; library: Record<string, Json>; owners: ReadonlyMap<string, string> }> | null;
/** 公開の前の検査の結果（#881）。読み込み中は null、下書きを取れなければ failed。 */
type Checked = Result<Array<CheckIssue & { app?: string; place?: string | null }>> | null;

/** 窓に出す検査の知らせの数の上限（残りは件数だけ）。 */
const MAX_SHOWN_ISSUES = 20;

const BLUE = "#0d99ff";

export function ReleaseDialog({ client, hasUnsaved, focus, onDiscard, onClose }: ReleaseDialogProps): ReactElement {
  const [, openOnMount] = useModalDialog();
  // 開いた時の所だけを使う（窓の中で選び直した後に、外の選択が変わっても選びを変えない）。
  const [opened] = useState(focus);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  /** 戻す前の確かめを出しているリリース。 */
  const [confirming, setConfirming] = useState<string | null>(null);
  const [checked, setChecked] = useState<Checked>(null);
  const [drafts, setDrafts] = useState<Drafts>(null);
  /** 選んだ画面のテストの結果（#1159）。回している間は null。 */
  const [tested, setTested] = useState<Result<ReleaseTestOutcome[]> | null>(null);
  /** テストが通らなくても公開すると選んだか。 */
  const [acceptFailures, setAcceptFailures] = useState(false);
  /** 選んだ画面の押せる所を自動でたどった結果（#1085 の探索器）。たどっている間は null。公開は止めない。 */
  const [explored, setExplored] = useState<Result<ExploreReport> | null>(null);

  const load = useCallback(async (kept: ReadonlySet<string> | null = null): Promise<string | null> => {
    // 言語の版を今の元の文書に当て直してから札を数える（元の画面を組み替えた後も、訳した言語に新しい形を出す。#1626）。
    // 当て直した版は公開の候補に出る（何が増えたか分かるように数を知らせる）。
    const synced = await syncAllLanguages(client);
    if (synced.errors.length > 0) setMessage({ text: `言語の版を当て直せなかった所があります: ${synced.errors.join("、")}`, error: true });
    else if (synced.saved > 0) setMessage({ text: `画面などが変わったので、訳した言語の版 ${synced.saved} 件を今の形に合わせました（「公開するもの」の一覧に出ます）`, error: false });
    const [screens, theme, apps, libraries, namedThemes, releases, tests, locales] = await Promise.all([client.list(), client.getTheme(), client.listApps(), client.listComponentLibraries(), client.listNamedThemes(), client.releases(), client.listScreenTests(), client.listLocales()]);
    if (!screens.ok) return `画面の一覧を取れない: ${screens.message}`;
    if (!apps.ok) return `アプリ全体の設定の一覧を取れない: ${apps.message}`;
    if (!libraries.ok) return `店の共通のコンポーネントの一覧を取れない: ${libraries.message}`;
    if (!namedThemes.ok) return `テーマの一覧を取れない: ${namedThemes.message}`;
    if (!releases.ok) return `これまでの公開の一覧を取れない: ${releases.message}`;
    if (!tests.ok) return `画面のテストの一覧を取れない: ${tests.message}`;
    if (!locales.ok) return `画面の言語の版の一覧を取れない: ${locales.message}`;
    if (!theme.ok && theme.status !== 404) return `テーマを取れない: ${theme.message}`;
    const themeEntry: HostingScreen | null = theme.ok ? theme.value : null;
    const candidates = releaseCandidates(screens.value.screens, themeEntry, apps.value.apps, libraries.value.components, namedThemes.value.themes, tests.value.tests, locales.value.locales);
    setLoaded({
      candidates,
      releases: releases.value.releases,
      published: new Set(screens.value.screens.filter((s) => s.publishedHash !== null).map((s) => s.name)),
      known: new Set(screens.value.screens.map((s) => s.name)),
    });
    // 初めは開いている画面だけを選ぶ。公開・破棄の後の取り直しでは、選んでいたもののうち残ったものだけを選んだままにする。
    setChosen(kept === null ? initialChoice(candidates, opened) : keptChoice(candidates, kept));
    // 公開の前の検査は、全部の画面と骨格の下書きを取ってから回す（公開は止めない）。
    setChecked(null);
    setDrafts(null);
    setAcceptFailures(false);
    type Got = { ok: true; value: { draft: Json | null } } | { ok: false; message: string };
    const draftsOf = (list: ReadonlyArray<{ name: string; draftHash: string | null }>, get: (name: string) => Promise<Got>) =>
      Promise.all(list.map((s) => (s.draftHash === null ? Promise.resolve({ name: s.name, draft: null }) : get(s.name).then((r) => (r.ok ? { name: s.name, draft: r.value.draft } : Promise.reject(new Error(r.message)))))));
    const failure = (error: unknown) => (error instanceof Error ? error.message : String(error));
    const screenDrafts = draftsOf(screens.value.screens, client.get);
    // テーマは既定のテーマ（あれば）と名前付きのテーマの下書き。テーマに無い名前を指すトークンを見る。
    const defaultTheme = theme.ok ? [{ name: "既定", draft: theme.value.draft }] : [];
    // 部品の束の下書きも渡す（束の部品の args・中身の読み・トークンなどを見る）。
    const libraryDrafts = draftsOf(libraries.value.components, client.getComponentLibrary);
    void Promise.all([screenDrafts, draftsOf(apps.value.apps, client.getApp), draftsOf(namedThemes.value.themes, client.getNamedTheme), libraryDrafts]).then(
      ([screenList, appList, themeList, libraryList]) => {
        // 知らせの場所は、JSON の場所でなく部品の呼び名で出す（運営の人が画面の中で見つけられるように）。
        const drafts = new Map(screenList.map((d) => [d.name, d.draft]));
        const issues = checkDrafts(screenList, appList, [...defaultTheme, ...themeList], libraryList).map((issue) => {
          const draft = issue.screen === null ? null : (drafts.get(issue.screen) ?? null);
          return { ...issue, place: draft === null ? null : placeLabel(draft, issue.path) };
        });
        setChecked(ok(issues));
      },
      (error: unknown) => setChecked(fail(failure(error))),
    );
    // テストを回すための下書きは、検査とは別に組む（骨格・テーマを取れなくても、テストは回す）。
    void Promise.all([screenDrafts, draftsOf(tests.value.tests, client.getScreenTests), libraryDrafts]).then(
      ([screenList, testDrafts, libraryDrafts]) => {
        const merged = mergeLibraries(libraryDrafts.flatMap((d) => (d.draft === null ? [] : [{ name: d.name, document: d.draft }])));
        setDrafts(
          ok({
            screens: new Map(screenList.map((d) => [d.name, d.draft])),
            tests: new Map(testDrafts.map((d) => [d.name, d.draft])),
            library: merged.table,
            owners: merged.owners,
          }),
        );
      },
      (error: unknown) => setDrafts(fail(failure(error))),
    );
    return null;
  }, [client, opened]);

  useLoad(() => void load().then((failed) => failed !== null && setMessage({ text: failed, error: true })), [load]);

  const run = async (label: string, action: () => ReturnType<HostingClient["createRelease"]>) => {
    setBusy(true);
    setMessage({ text: `${label}中…`, error: false });
    const result = await action();
    if (result.ok) {
      setNote("");
      setConfirming(null);
      // 1 画面の公開の欄が「まだ公開していない」の知らせを取り直す。
      window.dispatchEvent(new Event(PUBLISHED_EVENT));
    }
    const failed = await load(chosen);
    setBusy(false);
    if (result.ok) setMessage(failed === null ? { text: `${label}しました`, error: false } : { text: failed, error: true });
    else setMessage({ text: [`${label}できない: ${result.message}`, conflictText(result.conflicts)].filter((t) => t !== null).join(" "), error: true });
  };

  const discard = async (entry: Discardable) => {
    setBusy(true);
    const problem = (await onDiscard?.(entry)) ?? null;
    const failed = await load(chosen);
    setBusy(false);
    if (problem !== null) setMessage({ text: problem, error: true });
    else setMessage(failed === null ? { text: `${entryLabel(entry)}を公開中のものに戻しました（この窓を閉じて ⌘Z で取り消せます）`, error: false } : { text: failed, error: true });
  };

  const selected = loaded?.candidates.filter((c) => chosen.has(entryKey(c))) ?? [];
  const testedNames = testedScreens(selected).join("\n");
  // 選んだ画面（と選んだテストの画面）のテストを、下書きどうしで回す。選び直すたびに回し直す。
  useLoad((signal) => {
    if (drafts === null) return setTested(null);
    if (!drafts.ok) return setTested(fail(drafts.error));
    const { screens, tests, library } = drafts.value;
    setTested(null);
    // 選び直したら、承知したかどうかも選び直してもらう（足した画面の失敗を見ずに公開しない）。
    setAcceptFailures(false);
    void runReleaseTests(testedNames === "" ? [] : testedNames.split("\n"), screens, tests, library).then(
      (outcomes) => !signal.aborted && setTested(ok(outcomes)),
      (error: unknown) => !signal.aborted && setTested(fail(error instanceof Error ? error.message : String(error))),
    );
  }, [drafts, testedNames]);
  const exploredNames = selected.filter((c) => c.kind === "screen" && c.name !== null).map((c) => c.name as string).sort().join("\n");
  // 選んだ画面の押せる所を裏で全部たどる（テストを書かなくても、先へ進めなくなる・空で出る所を知らせる）。選び直すたびにたどり直す。
  useLoad((signal) => {
    if (drafts === null) {
      setExplored(null);
      return;
    }
    // 下書きを読めなかったことは検査の欄が知らせる。
    if (!drafts.ok) {
      setExplored(ok({ notices: [], unchecked: [] }));
      return;
    }
    setExplored(null);
    void exploreRelease(exploredNames === "" ? [] : exploredNames.split("\n"), drafts.value.screens, drafts.value.library, signal).then(
      (report) => !signal.aborted && setExplored(ok(report)),
      (error: unknown) => !signal.aborted && setExplored(fail(error instanceof Error ? error.message : String(error))),
    );
  }, [drafts, exploredNames]);
  // 選んだ画面の入口のうち、公開した後も配信に無い画面（まだ公開していない・一緒に選んでいない）へ移るもの。
  const unpublished = useMemo(() => {
    if (loaded === null || drafts === null || !drafts.ok) return [];
    const { screens, library } = drafts.value;
    const chosenScreens = loaded.candidates.filter((c) => c.kind === "screen" && c.name !== null && chosen.has(entryKey(c))).map((c) => c.name as string);
    return unpublishedTargets(
      chosenScreens.map((name) => ({ name, draft: screens.get(name) ?? null })),
      new Set([...loaded.published, ...chosenScreens]),
      loaded.known,
      library,
    );
  }, [loaded, drafts, chosen]);
  // 選んだ画面が使う店の共通のコンポーネントに、まだ出していない変更があるのに選んでいないもの（画面だけ出しても直しが出ない）。
  const leftOut = useMemo(() => {
    if (loaded === null || drafts === null || !drafts.ok) return [];
    const { screens, library, owners } = drafts.value;
    const documents = loaded.candidates.filter((c) => c.kind === "screen" && c.name !== null && chosen.has(entryKey(c))).map((c) => screens.get(c.name as string) ?? null);
    return leftOutLibraries(loaded.candidates, chosen, usedComponents(documents, library), owners);
  }, [loaded, drafts, chosen]);
  const leftOutOriginals = loaded === null ? [] : leftOutBases(loaded.candidates, chosen);
  /** テストが通らない・回せないとき、「承知で公開する」を選ぶまで公開させない。 */
  const blocked = tested === null || (tested.ok ? hasFailures(tested.value) && !acceptFailures : !acceptFailures);
  const toggle = (key: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else for (const added of withLocales(loaded?.candidates ?? [], key)) next.add(added);
      return next;
    });

  return (
    <dialog
      ref={openOnMount}
      aria-labelledby="release-title"
      onClose={onClose}
      // 公開・戻している最中は Esc で閉じない（結果が分からないまま窓が消えないように）。
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      style={{ border: 0, borderRadius: 10, padding: 20, width: 520, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 64px)", boxShadow: "0 12px 40px rgb(0 0 0 / 0.25)", fontSize: 13, color: "#1e1e1e" }}
    >
      <h2 id="release-title" style={{ fontSize: 15, margin: "0 0 6px" }}>
        まとめて公開
      </h2>
      <p style={{ margin: "0 0 10px", color: "#555", lineHeight: 1.6 }}>
        チェックしたものを、1 回でアプリに出します。公開する前に、うまく動かない所が無いか自動で確かめます。あとで下の「これまでの公開」からまとめて元に戻せます。
      </p>
      {hasUnsaved && <p style={{ margin: "0 0 10px", color: "#b3261e" }}>保存していない変更があります。保存が終わってから開き直すと、その変更も選べます。</p>}
      {loaded === null ? (
        <p style={{ color: "#555" }}>読み込み中…</p>
      ) : loaded.candidates.length === 0 ? (
        <p style={{ color: "#555" }}>まだ出していない変更はありません。</p>
      ) : (
        <fieldset style={{ border: "1px solid #e5e5e5", borderRadius: 8, padding: "6px 10px", margin: 0, display: "grid", gap: 4 }}>
          <legend style={{ padding: "0 4px", color: "#555" }}>公開するもの</legend>
          {loaded.candidates.length > selected.length && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", color: "#555" }}>
              <span>
                {selected.length === 0 ? "アプリに出すものにチェックを入れてください。" : `ほかに、まだ出していない変更が ${loaded.candidates.length - selected.length} 件あります。一緒に出すものだけチェックを入れてください。`}
              </span>
              <button type="button" disabled={busy} onClick={() => setChosen(new Set(loaded.candidates.map(entryKey)))}>
                全部選ぶ
              </button>
            </div>
          )}
          {loaded.candidates.map((candidate) => {
            const key = entryKey(candidate);
            return (
              <Fragment key={key}>
                <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input type="checkbox" checked={chosen.has(key)} disabled={busy} onChange={() => toggle(key)} />
                  <span>{candidate.kind === "screen" && titleOf(drafts, candidate.name) !== null ? `画面${titleOf(drafts, candidate.name)}` : entryLabel(candidate)}</span>
                  {candidate.kind === "screen" && titleOf(drafts, candidate.name) !== null && <span style={{ color: "#888", fontSize: 12 }}>{candidate.name}</span>}
                  <span style={{ color: "#888" }}>{candidate.publishedHash === null ? "（はじめて出す）" : "（変更を出す）"}</span>
                </label>
                {candidate.kind === "screen" && candidate.name !== null && candidate.publishedHash !== null && <ReleaseChanges client={client} name={candidate.name} />}
                {onDiscard !== undefined && isDiscardable(candidate) && candidate.publishedHash !== null && (
                  <div style={{ paddingLeft: 22 }}>
                    <DiscardButton label={entryLabel(candidate)} disabled={busy} onDiscard={() => discard(candidate)} />
                  </div>
                )}
              </Fragment>
            );
          })}
        </fieldset>
      )}
      {leftOut.map((entry) => (
        <LeftOut key={entryKey(entry)} busy={busy} onAdd={() => toggle(entryKey(entry))}>
          選んだ画面が使う「店の共通のコンポーネント」に、まだ出していない変更があります。その変更も出すなら、一緒に選んでください。
        </LeftOut>
      ))}
      {leftOutOriginals.map((entry) => (
        <LeftOut key={`original ${entryKey(entry)}`} busy={busy} onAdd={() => toggle(entryKey(entry))}>
          {entryLabel(entry)}の元の言語にも、まだ出していない変更があります。このままだと、訳した言語だけ新しい形になります。
        </LeftOut>
      ))}
      {loaded !== null && loaded.candidates.length > 0 && (
        <label style={{ display: "grid", gap: 4, marginTop: 10 }}>
          <span style={{ color: "#555" }}>メモ（なくてもよい。例：冬のセールのバナーを追加）</span>
          <input type="text" value={note} maxLength={500} disabled={busy} onChange={(event) => setNote(event.target.value)} style={{ padding: "4px 6px" }} />
        </label>
      )}
      {/* 何も選んでいなければ公開するものが無いので、確かめた結果も出さない。 */}
      {loaded !== null && selected.length > 0 && (
        <ReleaseFindings
          unpublished={unpublished}
          checked={checked?.ok === true ? ok(issuesForChosen(checked.value, selected)) : checked}
          tested={tested}
          explored={explored}
          acceptFailures={acceptFailures}
          busy={busy}
          labelOf={(name) => screenLabel(name, drafts?.ok === true ? drafts.value.screens.get(name) : null)}
          canAdd={(route) => loaded.candidates.some((c) => entryKey(c) === entryKey({ kind: "screen", name: route }))}
          onAdd={(route) => toggle(entryKey({ kind: "screen", name: route }))}
          onAcceptFailures={setAcceptFailures}
        />
      )}
      <p role="status" style={{ margin: "10px 0 0", minHeight: "1.6em", color: message?.error === true ? "#b3261e" : "#555" }}>
        {message?.text ?? " "}
      </p>
      <form method="dialog" style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
        <button value="cancel" disabled={busy} style={{ padding: "6px 14px" }}>
          閉じる
        </button>
        <button
          type="button"
          disabled={busy || selected.length === 0 || blocked}
          onClick={() => void run("公開", () => client.createRelease(note, selected))}
          data-variant="primary"
          style={{ padding: "6px 14px", border: 0, borderRadius: 6, background: selected.length === 0 || blocked ? "#bbb" : BLUE, color: "#fff", fontWeight: 600 }}
        >
          {selected.length === 0 ? "公開" : `${selected.length} 件を公開`}
        </button>
      </form>
      {loaded !== null && loaded.releases.length > 0 && (
        <section aria-labelledby="release-history" style={{ marginTop: 16 }}>
          <h3 id="release-history" style={{ fontSize: 13, margin: "0 0 6px" }}>
            これまでの公開
          </h3>
          <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 8, maxHeight: 240, overflow: "auto" }}>
            {loaded.releases.map((release) => (
              <li key={release.id} style={{ borderTop: "1px solid #eee", paddingTop: 6 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
                  <strong>{release.kind === "rollback" ? "戻した" : "公開"}</strong>
                  <span style={{ color: "#555" }}>{new Date(release.at).toLocaleString()}</span>
                  <span style={{ color: "#888" }}>{release.actor}</span>
                  {release.revertedBy !== null && <span style={{ color: "#888" }}>（戻し済み）</span>}
                </div>
                {release.note !== "" && <div>{release.note}</div>}
                <div style={{ color: "#555" }}>
                  {release.entries.map((entry) => `${entryLabel(entry)} ${entryChange(entry)}`).join("、")}
                </div>
                {canRollback(release) &&
                  (confirming === release.id ? (
                    <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4 }}>
                      <span style={{ color: "#b3261e" }}>この公開の前の見た目に戻します（このとき初めて出したものは、アプリから消えます）。</span>
                      <button type="button" disabled={busy} onClick={() => setConfirming(null)}>
                        やめる
                      </button>
                      <button type="button" disabled={busy} onClick={() => void run("戻す操作", () => client.rollbackRelease(release.id))} style={{ background: "#d93025", color: "#fff", border: 0, borderRadius: 6, padding: "3px 10px" }}>
                        戻す
                      </button>
                    </div>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => setConfirming(release.id)} style={{ marginTop: 4 }}>
                      この公開を取り消して元に戻す…
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </dialog>
  );
}

/** 一緒に選んだほうがよい札の知らせと、選ぶボタン。 */
function LeftOut({ busy, onAdd, children }: { busy: boolean; onAdd(): void; children: ReactNode }): ReactElement {
  return (
    <p style={{ margin: "8px 0 0", color: "#7a4100" }}>
      {children}{" "}
      <button type="button" disabled={busy} onClick={onAdd}>
        一緒に選ぶ
      </button>
    </p>
  );
}

/** 画面の呼び名（左の一覧と同じ。上の帯の題か、初めの文字）。無ければ null。 */
function titleOf(drafts: Drafts, name: string | null): string | null {
  if (drafts === null || !drafts.ok || name === null) return null;
  const title = screenTitle(drafts.value.screens.get(name) ?? null);
  return title === null ? null : `「${title}」`;
}

/**
 * 公開の前に自動で確かめた結果。何も無ければ 1 行だけ（テスト・検査の見出しは出さない）。困った所があれば、
 * 直し方の分かる知らせを先に、検査とテストの細かい中身は「くわしく」に畳んで出す（EC の管理画面の知らせのバナーにならう）。
 */
function ReleaseFindings({
  unpublished,
  checked,
  tested,
  explored,
  acceptFailures,
  busy,
  labelOf,
  canAdd,
  onAdd,
  onAcceptFailures,
}: {
  unpublished: UnpublishedTarget[];
  checked: Checked;
  tested: Result<ReleaseTestOutcome[]> | null;
  explored: Result<ExploreReport> | null;
  acceptFailures: boolean;
  busy: boolean;
  /** 画面の呼び名（題が無ければ名前）。 */
  labelOf(name: string): string;
  canAdd(route: string): boolean;
  onAdd(route: string): void;
  onAcceptFailures(value: boolean): void;
}): ReactElement {
  const issues = checked?.ok === true ? checked.value : [];
  // 運営の人が自分で直せる知らせは平易な文で並べ、それ以外は「開発する人に見てもらう所」に畳む。
  const plain = issues.flatMap((issue) => {
    const text = plainIssue(issue);
    return text === null ? [] : [{ issue, text }];
  });
  const developer = issues.filter((issue) => plainIssue(issue) === null);
  const failing = tested?.ok === true ? tested.value.filter((o) => o.error !== undefined || o.failed.length > 0) : [];
  const testBroken = tested?.ok === false;
  const notices = explored?.ok === true ? explored.value.notices : [];
  const unchecked = explored?.ok === true ? explored.value.unchecked : [];
  // たどる検査そのものが動かなかったとき・たどり切れなかった画面があるときは「確かめました」と言わない。
  const exploreBroken = explored?.ok === false;
  const waiting = checked === null || tested === null || explored === null;
  const clean = !waiting && unpublished.length === 0 && notices.length === 0 && issues.length === 0 && failing.length === 0 && !testBroken && checked?.ok === true;
  const partly = (exploreBroken || unchecked.length > 0) && (
    <p style={{ margin: "10px 0 0", color: "#555" }}>
      {exploreBroken
        ? "押して確かめる検査が、途中でうまく動きませんでした。"
        : `画面${unchecked.slice(0, 3).map((n) => `「${labelOf(n)}」`).join("")}${unchecked.length > 3 ? ` ほか ${unchecked.length - 3} 画面` : ""}は大きいため、押して確かめるのを途中までにしました。`}
      {explored?.ok === false && (
        <details>
          <summary style={{ cursor: "pointer" }}>くわしく</summary>
          {explored.error}
        </details>
      )}
    </p>
  );
  if (clean && !exploreBroken && unchecked.length === 0) return <p style={{ margin: "10px 0 0", color: "#1b7f3a" }}>✓ 確かめました。うまく動かない所は見つかりませんでした。</p>;
  if (clean) return <>{partly}</>;
  const banner: CSSProperties = { marginTop: 10, border: "1px solid #f1b9b4", background: "#fff4f4", borderRadius: 8, padding: "8px 10px", display: "grid", gap: 6 };
  if (clean) return <p style={{ margin: "10px 0 0", color: "#1b7f3a" }}>✓ 確かめました。うまく動かない所は見つかりませんでした。</p>;
  return (
    <>
      {waiting && <p style={{ margin: "10px 0 0", color: "#555" }}>公開する前に、うまく動かない所が無いか確かめています…</p>}
      {partly}
      {(unpublished.length > 0 || notices.length > 0 || issues.length > 0 || failing.length > 0 || testBroken) && (
        <section aria-label="公開する前に確かめた結果" style={banner}>
          <strong style={{ color: "#8e1f0b" }}>このまま公開すると、うまく動かないかもしれない所があります</strong>
          {unpublished.length > 0 && (
            <ul aria-label="まだ公開していない画面へ移る入口" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
              {unpublished.map((target) => (
                <li key={`${target.screen} ${target.route} ${target.origin}`}>
                  画面「{labelOf(target.screen)}」の {unpublishedText(target, "release", labelOf)}
                  {target.kind === "unpublished" && canAdd(target.route) && (
                    <button type="button" disabled={busy} onClick={() => onAdd(target.route)} style={{ marginLeft: 6 }}>
                      「{labelOf(target.route)}」も選ぶ
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {notices.length > 0 && (
            <ul aria-label="押して確かめて見つかった所" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 2 }}>
              {notices.slice(0, MAX_SHOWN_ISSUES).map((n) => (
                <li key={`${n.screen}\n${n.detail}`}>
                  画面「{labelOf(n.screen)}」で、{n.text}
                  <details>
                    <summary style={{ cursor: "pointer", color: "#555" }}>くわしく</summary>
                    <span style={{ color: "#555" }}>{n.detail}</span>
                  </details>
                </li>
              ))}
              {notices.length > MAX_SHOWN_ISSUES && <li>ほか {notices.length - MAX_SHOWN_ISSUES} 件</li>}
            </ul>
          )}
          {failing.length > 0 && (
            <ul aria-label="通らなかった画面のテスト" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 2 }}>
              {failing.map((o) => (
                <li key={o.screen}>
                  画面「{labelOf(o.screen)}」で、決めておいた動き（テスト）のとおりに動かない所があります
                  <details>
                    <summary style={{ cursor: "pointer", color: "#555" }}>くわしく</summary>
                    <span style={{ color: "#555" }}>{outcomeText(o)}</span>
                  </details>
                </li>
              ))}
            </ul>
          )}
          {testBroken && <span>決めておいた動き（テスト）を確かめられませんでした。</span>}
          {plain.length > 0 && (
            <ul aria-label="直してほしい所" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 2 }}>
              {plain.slice(0, MAX_SHOWN_ISSUES).map(({ issue, text }, i) => (
                <li key={i}>
                  {issue.app !== undefined ? `アプリ全体の設定「${issue.app}」` : `画面「${labelOf(issue.screen ?? "")}」`}
                  {issue.place != null && issue.place !== "画面" ? `の${issue.place}` : ""}：{text}
                </li>
              ))}
              {plain.length > MAX_SHOWN_ISSUES && <li>ほか {plain.length - MAX_SHOWN_ISSUES} 件</li>}
            </ul>
          )}
          {developer.length > 0 && (
            <details>
              <summary style={{ cursor: "pointer" }}>開発する人に見てもらう所が {developer.length} 件（くわしく）</summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18, display: "grid", gap: 2, maxHeight: 160, overflow: "auto", color: "#333" }}>
                {developer.slice(0, MAX_SHOWN_ISSUES).map((issue, i) => (
                  <li key={i}>
                    <strong>{issue.app !== undefined ? `アプリ「${issue.app}」` : `画面「${issue.screen ?? ""}」`}</strong> {issue.path} {issue.message}
                  </li>
                ))}
                {developer.length > MAX_SHOWN_ISSUES && <li>ほか {developer.length - MAX_SHOWN_ISSUES} 件</li>}
              </ul>
            </details>
          )}
          {(failing.length > 0 || testBroken) && (
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={acceptFailures} disabled={busy} onChange={(event) => onAcceptFailures(event.target.checked)} />
              テストが通らないまま公開する（チェックすると公開できます）
            </label>
          )}
        </section>
      )}
      {checked?.ok === false && <p style={{ margin: "10px 0 0", color: "#555" }}>下書きを読めなかったので、確かめられませんでした（{checked.error}）。</p>}
    </>
  );
}

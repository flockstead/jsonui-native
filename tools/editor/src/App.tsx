// エディタの作業画面（Figma のファイルの画面にならう）。上に帯、左に「レイヤー / 部品」、真ん中にキャンバス、右に「デザイン / プロトタイプ」。
// 画面の切り替え（キャンバスと編集面）は無く、キャンバスの上の画面をその場で編集する。
// 配信の Worker（tools/hosting）から開いたときは、全部の画面を読み込み、変更を自動で下書きに保存する。
// Worker に届かない（vite だけで開いた）ときは、手元の 1 画面だけを編集し、JSON の読み込み・書き出しで持ち運ぶ。

import { ReactFlowProvider } from "@xyflow/react";
import { flushSync } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import schema from "../../../schema/jsonui.schema.json";
import { Board, type BoardScreenView } from "./Board.tsx";
import { buildGraph, loadBoard, PositionQueue, positionsToSave, screensLinkingTo, type Point } from "./board.ts";
import { DeleteScreenDialog } from "./DeleteScreenDialog.tsx";
import { ReleaseDialog } from "./ReleaseDialog.tsx";
import { entryLabel, type ReleaseFocus } from "./release.ts";
import { TranslateDialog } from "./TranslateDialog.tsx";
import { useArchivedScreens, type ArchivedScreens } from "./archived-screens.ts";
import { SideTabs, type SidePanel } from "./SideTabs.tsx";
import { recall, remember } from "./window-prefs.ts";
import { createHostingClient, SCREEN_NAME } from "./hosting-client.ts";
import { EMBED, EMBED_LOCAL, EMBED_ORGANIZE, SCREEN_ROLES, useEmbedWorkspace, hostingFetch } from "./embed-bridge.ts";
import { screenRole } from "./screen-roles.ts";
import { historyStep, mapHistory } from "./side-history.ts";
import { useSideDrafts, type Discardable } from "./side-drafts.ts";
import { TypedField } from "./undo-keys.ts";
import { record, redo as redoHistory, startHistory, undo as undoHistory, type History } from "./history.ts";
import { Inspector } from "./Inspector.tsx";
import { type Json } from "./json.ts";
import { LeftPanel } from "./LeftPanel.tsx";
import { TagSuggestions } from "./OrganizeSection.tsx";
import { OrganizeContext, useOrganize } from "./organize-state.ts";
import { currentPage, isSinglePage, pageOf, pagesOf, pageToShow, setSinglePage } from "./pages.ts";
import { carriesMoreThanLook, unwrapNode, wrapDirection, wrapNodes, type GroupType } from "./group.ts";
import { Toolbar } from "./Toolbar.tsx";
import { ComponentLibraryContext, type CanvasLook } from "./ScreenPreview.tsx";
import { PreviewTimeSwitch } from "./PreviewTime.tsx";
import { appearanceOf, schemeOf, themeColors, withNamedThemeColors, type Scheme } from "./theme.ts";
import { ThemeColorsContext, useThemeDraft } from "./ThemePanel.tsx";
import { useAppDraft } from "./AppPanel.tsx";
import { ComponentLibraryInfoContext, useComponentLibraries } from "./component-library-load.ts";
import { useNamedThemes } from "./named-theme-load.ts";
import { isAppComponent } from "./catalog.ts";
import type { LinkPayload } from "./dnd.ts";
import { addNavigation, navigationsOfNode, retargetScreens } from "./navigation.ts";
import { isPlatform, PLATFORMS, type Platform } from "./preview-style.ts";
import { screenLabel } from "./component-labels.ts";
import { addTarget, placeNew } from "./placing.ts";
import { newNode, nodeAt, rootOf, withRoot, type Drop, type Path } from "./tree.ts";
import { editSelection, movedSelection, shortcutOf, type Shortcut } from "./shortcuts.ts";
import { lintDocument } from "./lint.ts";
import { createValidator } from "./validate.ts";
import { htmlToDocument, isHtmlFile, type HtmlImportWarning, type SnapshotBox } from "./html-import.ts";
import { snapshotHtml, snapshotHtmlWithScripts } from "./html-snapshot.ts";
import { hasScripts, scriptPlan } from "./html-snapshot-message.ts";
import { ScriptImportDialog } from "./ScriptImportDialog.tsx";
import { canBeComponentRoot, canViewComponent, libraryEdit, realDocs, viewDocs, type EditingComponent } from "./component-edit.ts";
import { EditingComponentBar } from "./ComponentPanel.tsx";
import { hintFor } from "./hint.ts";
import { placeLabel, placePath } from "./place-label.ts";
import { blankScreen, DraftSaver, dropPart, newScreenNames, nextScreenName, nextSelection, pruneSelection, screenRoot, selectedPaths, withDoc, withoutDoc, type Docs, type DragPayload, type SaveStatus, type Selection } from "./workspace.ts";
import { useBeforeUnload, useWindowEvent } from "./window-events.ts";
import { useLoad } from "./load.ts";
import { useChanged } from "./draft-text.ts";

// JSON のファイルの import の型は欄ごとの細かい型になり、添字のシグネチャの Json に入らない（中身は JSON そのもの）。
const validate = createValidator(schema as unknown as Json);

/** キャンバスの見た目（iOS / Android）を覚えておく場所。この窓の中だけの好み。 */
const PLATFORM_KEY = "jsonui-editor.platform";

function storedPlatform(): Platform {
  try {
    const value = window.localStorage.getItem(PLATFORM_KEY);
    return isPlatform(value) ? value : "ios";
  } catch {
    return "ios";
  }
}

/** キャンバスを iOS・Android のどちらの見た目で描くかを切り替える。 */
function PlatformSwitch({ value, onChange }: { value: Platform; onChange(platform: Platform): void }): ReactElement {
  return (
    <div role="radiogroup" aria-label="キャンバスの見た目" title="キャンバスの画面を、どちらの端末の見た目で描くか" style={{ display: "flex", border: "1px solid #d0d0d0", borderRadius: 6, overflow: "hidden" }}>
      {PLATFORMS.map((platform) => (
        <button
          key={platform}
          type="button"
          role="radio"
          aria-checked={value === platform}
          onClick={() => onChange(platform)}
          style={{ border: 0, borderRadius: 0, padding: "3px 10px", font: "inherit", cursor: "pointer", background: value === platform ? "#1e1e1e" : "#fff", color: value === platform ? "#fff" : "#1e1e1e" }}
        >
          {platform === "ios" ? "iOS" : "Android"}
        </button>
      ))}
    </div>
  );
}

/** 開いていたページ（pages.ts）を覚えておく場所。この窓の中だけの好み。 */
const PAGE_KEY = "jsonui-editor.page";

// 埋め込み（アプリの管理画面）の画面は home・cart のように名前の頭を持たないので、全部を 1 枚のボードに並べる。
if (EMBED !== null) setSinglePage("画面");

/** キャンバスで端末のライト・ダークのどちらを試すか（テーマが「端末に合わせる」のとき）を覚えておく場所。 */
const SCHEME_KEY = "jsonui-editor.scheme";

function storedScheme(): Scheme {
  try {
    return window.localStorage.getItem(SCHEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/**
 * キャンバスを端末のライト・ダークのどちらとして描くかを切り替える。テーマが見た目を固定していれば、その見た目を示して押せない
 * （端末の設定によらないため）。
 */
function SchemeSwitch({ value, fixed, onChange }: { value: Scheme; fixed: Scheme | null; onChange(scheme: Scheme): void }): ReactElement {
  const shown = fixed ?? value;
  return (
    <div
      role="radiogroup"
      aria-label="キャンバスのライト・ダーク"
      title={fixed === null ? "端末がライト・ダークのときの見た目を切り替えて確かめる" : `テーマが「いつも${fixed === "dark" ? "ダーク" : "ライト"}」なので、端末の設定によらずこの見た目`}
      style={{ display: "flex", border: "1px solid #d0d0d0", borderRadius: 6, overflow: "hidden", opacity: fixed === null ? 1 : 0.6 }}
    >
      {(["light", "dark"] as const).map((scheme) => (
        <button
          key={scheme}
          type="button"
          role="radio"
          aria-checked={shown === scheme}
          disabled={fixed !== null}
          onClick={() => onChange(scheme)}
          style={{ border: 0, borderRadius: 0, padding: "3px 10px", font: "inherit", cursor: fixed === null ? "pointer" : "default", background: shown === scheme ? "#1e1e1e" : "#fff", color: shown === scheme ? "#fff" : "#1e1e1e" }}
        >
          {scheme === "light" ? "ライト" : "ダーク"}
        </button>
      ))}
    </div>
  );
}

const client = createHostingClient(hostingFetch);

/** Worker に届かないときに編集する、手元の画面の名前。 */
const LOCAL = "screen";
const initial: Json = {
  version: 1,
  state: {},
  body: { type: "column", props: { spacing: 8, padding: 16 }, children: [{ type: "text", props: { text: "Hello, JsonUI!" } }] },
};

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // すぐに消すと、ブラウザによってはダウンロードが切れる。
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** 文字を打っている所では、キー操作を入力欄に任せる。 */
/** キーがキャンバス（か、どこにもフォーカスが無い所）に来たか。パネルのボタンの Enter・Tab は横取りしない。 */
function onCanvas(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return true;
  return target === target.ownerDocument.body || target.closest(".react-flow") !== null;
}

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

type Load =
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; hosted: boolean; positions: Map<string, Point>; failures: string[]; email: string | null; seq: number };

/** 選んでいる画面（部品を選んでいるならその画面）を、公開の窓に渡す形にする。 */
function screenOf(selection: Selection): ReleaseFocus {
  return selection === null || selection.kind === "edge" ? null : { kind: "screen", name: selection.screen };
}

export function App(): ReactElement {
  return (
    <ReactFlowProvider>
      <Workspace />
    </ReactFlowProvider>
  );
}

/**
 * HTML の取り込みで JS を動かす説明（確かめの窓）に一度同意したかを覚えておく場所。この窓の中だけ。
 * 同意していれば、次からはスクリプトのあるページも聞かずに JS ありで取り込む（既定は JS あり。取り込んだ後の知らせから JS 無しで取り込み直せる）。
 */
const SCRIPTS_KEY = "jsonui-editor.html-scripts";

function scriptsAcknowledged(): boolean {
  try {
    return window.localStorage.getItem(SCRIPTS_KEY) === "ok";
  } catch {
    // 覚えられない窓では毎回確かめの窓を開くだけ。
    return false;
  }
}

function Workspace(): ReactElement {
  const [load, setLoad] = useState<Load>({ kind: "loading", message: "画面を読み込み中…" });
  const [history, setHistory] = useState<History<Docs>>(() => startHistory(new Map()));
  const [selection, setSelection] = useState<Selection>(null);
  const [focus, setFocus] = useState<{ name: string; path?: Path; seq: number } | null>(null);
  const [statuses, setStatuses] = useState<ReadonlyMap<string, SaveStatus>>(new Map());
  const [notice, setNotice] = useState<string | null>(null);
  /** 狭い幅で見せる欄（広い幅では両方出ている）。 */
  const [sidePanel, setSidePanel] = useState<SidePanel>("parts");
  // スクリプトのある HTML を取り込んだら、もう一方の形で取り込み直せる（#717）。JS ありで取り込んだなら JS 無しで、
  // JS 無しで取り込んだなら JS も動かして（説明にまだ同意していなければ確かめの窓を開く）。
  // 出しているのは、そのとき出した知らせ（notice）が変わらない間だけ。別の知らせに変われば消える（古いファイルを別の画面へ取り込まない）。
  const [scriptRetry, setScriptRetry] = useState<{ file: File; target: string; notice: string; scripts: boolean } | null>(null);
  // 取り込みの最中は、取り込み直しを受けない（30 秒かかる取り込みが 2 つ同じ画面へ書き合わないように）。
  const importingRef = useRef(false);
  const [scriptDialog, setScriptDialog] = useState<{ file: File; target: string } | null>(null);
  /** 最後に HTML から取り込んだときの、取り込めなかった所（黙って落とさず知らせに出す）。 */
  const [importWarnings, setImportWarnings] = useState<Note[]>([]);
  const [positionStatus, setPositionStatus] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // 見る OS・明暗は選んだときに覚える（次に開いたときも同じ見え方にする）。
  const [platform, setPlatform] = useState<Platform>(storedPlatform);
  const choosePlatform = (next: Platform) => {
    setPlatform(next);
    remember(PLATFORM_KEY, next);
  };
  const [deviceScheme, setDeviceScheme] = useState<Scheme>(storedScheme);
  const chooseScheme = (next: Scheme) => {
    setDeviceScheme(next);
    remember(SCHEME_KEY, next);
  };
  const real = history.present;
  // 部品の中身を直している間は、その画面の代わりに部品の中身の写しを見せる（component-edit.ts）。保存・取り消しは本物のまま。
  const [editing, setEditing] = useState<EditingComponent | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const hosted = load.kind === "ready" && load.hosted;
  const libraries = useComponentLibraries(hosted, reload);
  const librariesRef = useRef(libraries);
  librariesRef.current = libraries;
  const docs = useMemo(() => viewDocs(real, editing, libraries.documents), [real, editing, libraries.documents]);
  const themeDraft = useThemeDraft(hosted, reload);
  const appDraft = useAppDraft(hosted, reload);
  useEmbedWorkspace(real, selection, setHistory, setSelection, appDraft, themeDraft, hosted, (screens) => saver.adopt(screens));
  const namedThemes = useNamedThemes(hosted, reload);
  // キャンバスはテーマの見た目（system なら上の切り替えで選んだ端末の見た目）で、テーマの色を置き換えて描く。
  // 値が同じ間は同じオブジェクト（枠を描き直さない）。
  // キャンバスを描く日時（「日時で見る」。null なら指定しない）。
  const [previewNow, setPreviewNow] = useState<number | null>(null);
  const canvas = useMemo<CanvasLook>(() => {
    const scheme = schemeOf(themeDraft.theme, deviceScheme);
    return { scheme, colors: withNamedThemeColors(themeColors(themeDraft.theme, scheme), namedThemes.themes, scheme), now: previewNow };
  }, [themeDraft.theme, namedThemes.themes, deviceScheme, previewNow]);
  const appearance = appearanceOf(themeDraft.theme);

  const [saver] = useState(
    () =>
      new DraftSaver({
        send: async (name, document, baseHash) => {
          const result = await client.saveDraft(name, document, baseHash ?? undefined);
          return result.ok ? { ok: true, draftHash: result.value.draftHash } : { ok: false, status: result.status, message: result.message };
        },
        problems: (document) => validate(document).length,
        onStatus: (name, status) =>
          setStatuses((prev) => {
            const next = new Map(prev);
            next.set(name, status);
            return next;
          }),
      }),
  );

  /** 位置が保存済みの画面（読み込んだときの分と、このページで保存した分）。 */
  const savedNames = useRef<Set<string>>(new Set());
  const [queue] = useState(
    () =>
      new PositionQueue(
        async (body) => {
          const result = await client.saveBoardPositions(body);
          return result.ok ? { ok: true } : { ok: false, message: result.message };
        },
        (status) => {
          if (status.kind === "saving") setPositionStatus(null);
          else if (status.kind === "failed") setPositionStatus(`画面の並びを保存できませんでした（次に動かすと送り直します）: ${status.message}`);
          else {
            for (const name of status.names) savedNames.current.add(name);
            setPositionStatus(null);
          }
        },
      ),
  );

  // 読み込み（「読み込み直す」でもう一度）。
  useLoad((signal) => {
    setLoad({ kind: "loading", message: "画面を読み込み中…" });
    // 親が画面の組を持つ埋め込みでは配信を読まず、手元の 1 画面を親と受け渡す。
    const loading = EMBED_LOCAL ? Promise.resolve({ kind: "offline" } as const) : loadBoard(client, (done, total) => !signal.aborted && setLoad({ kind: "loading", message: `画面を読み込み中…（${done} / ${total}）` }));
    void loading.then(async (result) => {
      if (signal.aborted) return;
      if (result.kind === "error") return setLoad(result);
      if (result.kind === "offline") {
        setHistory(startHistory(new Map([[LOCAL, initial]])));
        setLoad({ kind: "ready", hosted: false, positions: new Map(), failures: [], email: null, seq: reload });
        setSelection({ kind: "screen", screen: LOCAL });
        return;
      }
      const me = await client.me();
      if (signal.aborted) return;
      saver.reset(result.screens.map((screen) => ({ name: screen.name, document: screen.document, hash: screen.draftHash ?? null, blocked: screen.failed === true })));
      savedNames.current = new Set(result.positions.keys());
      setStatuses(new Map(result.screens.filter((screen) => screen.failed).map((screen) => [screen.name, { kind: "conflict" } as const])));
      setHistory(startHistory(new Map(result.screens.map((screen) => [screen.name, screen.document]))));
      setLoad({ kind: "ready", hosted: true, positions: result.positions, failures: result.failures, email: me.ok ? me.value.email : null, seq: reload });
      setSelection((prev) => (prev !== null && prev.kind !== "edge" && result.screens.some((s) => s.name === prev.screen) ? prev : null));
    });
  }, [reload]);

  // 変わったら自動で保存する（サーバに届くときだけ）。
  // effect のままにする（#1730）：木を変える所（編集・取り消し・やり直し・取り込み・埋め込みの親）が多く、どれも履歴の関数の中で
  // 新しい木が決まるので、変える所ごとに送ると送り忘れが出る。送るのは外の仕組み（配信）で、saver が同じ木を 2 度送らない。
  useEffect(() => {
    if (hosted) void saver.update(real);
  }, [real, hosted]);

  const side = useSideDrafts(client, { theme: themeDraft, app: appDraft, libraries }, saver, setHistory);
  const sideRef = useRef(side);
  sideRef.current = side;
  const historyRef = useRef(history);
  historyRef.current = history;

  // 送る前の変更があるうちにページを閉じようとしたら止める。
  useBeforeUnload(() => saver.hasUnsaved || themeDraft.hasUnsaved() || appDraft.hasUnsaved() || libraries.hasUnsaved(), hosted);

  // 置き場所の外にファイルなどを落としても、ブラウザがそれを開いて編集中の内容を捨てないようにする。
  useWindowEvent("dragover", (event) => event.preventDefault());
  useWindowEvent("drop", (event) => event.preventDefault());

  /** 束の部品を直しているとき、見せる表 [view] の写しの変更を束へ送り、取り消しの段に積む（送ったら true。[docs] は一緒に変わった画面の表）。 */
  const sendToLibrary = useCallback((view: Docs, current: EditingComponent | null, group?: string, docs?: { from: Docs; next: Docs }): boolean => {
    if (current?.library === undefined) return false;
    const edit = libraryEdit(view, current, librariesRef.current.documents);
    if (edit !== null) sideRef.current.changeLibrary(edit.library, edit.document, group ?? null, docs);
    return edit !== null;
  }, []);
  const change = useCallback((name: string, next: Json, group?: string) => {
    // どの写しから作った変更かは、呼んだときの editing で決める（更新関数が後で評価されても変わらないように）。
    const current = editingRef.current;
    if (current?.library !== undefined && current.screen === name) {
      sendToLibrary(withDoc(viewDocs(realRef.current, current, librariesRef.current.documents), name, next), current, group);
      return;
    }
    setHistory((h) => {
      const written = current !== null && current.screen === name ? realDocs(h.present, withDoc(viewDocs(h.present, current), name, next), current) : withDoc(h.present, name, next);
      return record(h, written, group ?? null);
    });
  }, [sendToLibrary]);
  const onSelect = useCallback((next: Selection, additive = false) => setSelection((current) => nextSelection(current, next, additive)), []);

  // 落としたときは今の表から作る（関数を変えずに済むよう ref で読む。変えると全部の枠が描き直しになる）。
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const realRef = useRef(real);
  realRef.current = real;
  // 直している部品が無くなったら（取り消し・JSON で消した）、画面に戻る（描くときに合わせる。null にすれば止まる）。
  if (editing !== null && !canViewComponent(real, editing, libraries.documents)) setEditing(null);
  const editComponent = useCallback((next: EditingComponent | null) => {
    const screen = next?.screen ?? editingRef.current?.screen;
    setEditing(next);
    // 選んでいた部品のパスは、画面と部品の中身で指す木が違うので、画面の選びに戻す。
    if (screen !== undefined) setSelection({ kind: "screen", screen });
  }, []);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // 取り消し・やり直しなどで木が変わったら、もう無い部品を選びから外す（木が変わったときだけ、描くときに合わせる）。
  if (useChanged([docs]) && selection !== null && selection.kind === "part") {
    const found = screenRoot(docs, selection.screen);
    const pruned = pruneSelection(selection, found === null ? null : found.node);
    if (pruned !== selection) setSelection(pruned);
  }

  /** 選んでいる部品を枠で包む（type）か、選んでいる枠を外す（null）。Figma の Auto layout の追加・削除にならう。 */
  const group = useCallback((type: GroupType | "auto" | null) => {
    const current = selectionRef.current;
    if (current === null || current.kind !== "part") return;
    const found = screenRoot(docsRef.current, current.screen);
    if (found === null) return;
    const { document } = found;
    if (type === null) {
      const result = unwrapNode(found.node, current.path);
      if (result === null) {
        const frame = nodeAt(found.node, current.path);
        return setNotice(
          frame !== null && carriesMoreThanLook(frame)
            ? "この枠には大事な設定（データ・出す条件・タップしたときの動きなど）があるので外せません"
            : "外せるのは、縦に並べる・横に並べる・重ねるの枠だけです（画面のいちばん外の枠は、中が 1 つのときだけ）",
        );
      }
      if (editingRef.current?.screen === current.screen && current.path.length === 0 && !canBeComponentRoot(result.root)) {
        return setNotice("コンポーネントのいちばん外には、この部品を置けないので外せません");
      }
      change(current.screen, withRoot(document, found.form, result.root));
      // 出した部品をまとめて選んだままにする（続けて包み直せるように）。
      const last = result.paths[result.paths.length - 1];
      setSelection(last === undefined ? { kind: "screen", screen: current.screen } : { kind: "part", screen: current.screen, path: last, others: result.paths.slice(0, -1) });
    } else {
      const paths = selectedPaths(current);
      const result = wrapNodes(found.node, paths, type === "auto" ? wrapDirection(found.node, paths) : type);
      if (result === null) return setNotice("まとめられるのは、同じ枠の中に並んだ部品だけ（親と子を一緒に選ばない）");
      change(current.screen, withRoot(document, found.form, result.root));
      setSelection({ kind: "part", screen: current.screen, path: result.path });
    }
    setNotice(null);
  }, [change]);
  const onDrop = useCallback((payload: DragPayload, screen: string, drop: Drop) => {
    const base = docsRef.current;
    const baseReal = realRef.current;
    const result = dropPart(base, payload, screen, drop);
    if (result === null) return;
    // 描き直しの前に別の変更が入っていたら、古い表から作った結果では上書きしない。
    const next = realDocs(baseReal, result.docs, editingRef.current);
    const sent = result.docs.get(screen) !== base.get(screen) && sendToLibrary(result.docs, editingRef.current, undefined, { from: baseReal, next });
    if (!sent) setHistory((h) => (h.present === baseReal ? record(h, next) : h));
    setSelection({ kind: "part", screen, path: result.path });
  }, []);

  /** 部品の「＋」をほかの画面の枠に落としたとき: その部品の onTap の最後に、その画面へ移る遷移（push）を足す。 */
  const onLink = useCallback((link: LinkPayload, target: string) => {
    const base = docsRef.current;
    if (link.screen === target) return setNotice("同じ画面にはつなげません。ほかの画面の上に落としてください");
    if (!base.has(target)) return;
    const found = screenRoot(base, link.screen);
    if (found === null) return setNotice(`${link.screen} は壊れているので、行き先をつなげません`);
    const node = nodeAt(found.node, link.path);
    if (node !== null && navigationsOfNode(node).some((navigation) => navigation.event === "onTap" && navigation.route === target && !navigation.dynamic)) {
      return setNotice(`この部品は、タップしたときにもう ${target} へ移る（出し方は右の「タップしたとき」で変える）`);
    }
    const next = addNavigation(found.document, link.path, target, "push");
    if (next === null) return setNotice(`この部品のタップしたときの動きは開発する人が設定したので、ここではつなげません`);
    const baseReal = realRef.current;
    const view = withDoc(base, link.screen, next);
    const written = realDocs(baseReal, view, editingRef.current);
    if (!sendToLibrary(view, editingRef.current, undefined, { from: baseReal, next: written })) setHistory((h) => (h.present === baseReal ? record(h, written) : h));
    setNotice(null);
  }, []);

  /** 部品の一覧をタップしたとき: 選んでいる部品の中（置けなければ後ろ）に足す。部品を選んでいなければ画面の最後に足す。 */
  const onAdd = useCallback(
    (type: string) => {
      if (selection === null || selection.kind === "edge") return setNotice("先にキャンバスで画面か部品を押して選んでください（ドラッグで置くこともできます）");
      const found = screenRoot(docs, selection.screen);
      if (found === null) return setNotice(`「${selection.screen}」は壊れているので、部品を足せません`);
      const path = selection.kind === "part" && nodeAt(found.node, selection.path) !== null ? selection.path : [];
      const target = addTarget(found.node, path);
      const placed = target === null ? null : placeNew(found.node, target, type, docs.values());
      if (placed === null) return setNotice("ここには置けません");
      change(selection.screen, withRoot(found.document, found.form, placed.root));
      setSelection({ kind: "part", screen: selection.screen, path: placed.path });
      // 長い画面の下に足したときも、足したものが見えるようにする。
      setFocus((prev) => ({ name: selection.screen, path: placed.path, seq: (prev?.seq ?? 0) + 1 }));
    },
    [selection, docs, change],
  );

  const createScreen = async (input: string, from?: Json): Promise<string | null> => {
    // 日本語の名前は見出しにして、画面の名前（英数字）は自動で付ける。
    const { name, title } = newScreenNames(input, docs.keys(), page === null || isSinglePage() ? "screen" : `${page}-screen`);
    if (!SCREEN_NAME.test(name)) return "名前は英数字で始め、英数字・_・- で 64 文字まで";
    if (docs.has(name)) return "その名前の画面はもうある";
    // 読み込んだあとにほかで作られた画面を、If-Match なしの保存で上書きしないよう確かめる。
    const existing = hosted ? await client.get(name) : null; // 埋め込みは親が画面の組を持つので確かめない。
    if (existing?.ok === true) return "その名前の画面は、ほかでもう作られている（読み込み直すと出る）";
    if (existing?.ok === false && existing.status !== 404) return `確かめられない: ${existing.message}`;
    const document = from ?? blankScreen(title);
    saver.rememberNew(name);
    // 画面を作るのは取り消しの段にしない（取り消しても、サーバには残るため）。どの段にも足す。
    setHistory((h) => mapHistory(h, (d) => withDoc(d, name, document)));
    setSelection({ kind: "screen", screen: name });
    setFocus((prev) => ({ name, seq: (prev?.seq ?? 0) + 1 }));
    return null;
  };

  // 画面を消す（確かめの窓から）。消すのは取り消しの段にしない（サーバから消えるため）。どの段からも除く。
  const [deleting, setDeleting] = useState<string | null>(null);
  /** まとめて公開の窓（リリース。#719）を開いているか。 */
  const [releasing, setReleasing] = useState<{ focus: ReleaseFocus } | null>(null);
  /** 翻訳の画面（#1626）を開いているか（base は開いたときに選ぶもの）。 */
  const [translating, setTranslating] = useState<{ base?: string } | null>(null);
  const deleteScreen = async (name: string, to: string | null = null): Promise<string | null> => {
    // 埋め込みでは保存は親のページがする（消した画面は、親が保存するときに消す）ので、手元から除くだけ。
    const plan = EMBED_LOCAL ? ({ kind: "local" } as const) : saver.deletion(name, realRef.current.get(name));
    if (plan.kind === "wait") return "保存中なので、終わってから消す（少し待ってからもう一度）";
    if (plan.kind === "server") {
      const result = await client.deleteScreen(name, plan.hash);
      // 404 はもうサーバに無い（ほかで消された）ので、手元からも消す。消せなかった理由は、窓が閉じていても見えるよう知らせにも出す。
      const failed = result.ok || result.status === 404 ? null : result.status === 409 ? `${name} はほかで保存されたので消さなかった（読み込み直してから消す）` : `${name} を消せなかった: ${result.message}`;
      if (failed !== null) {
        setNotice(failed);
        return failed;
      }
    }
    const linking = screensLinkingTo(graphRef.current, name);
    // 付け替え先を選んだら、消す画面へ移る遷移の行き先を変える（ふつうの変更として自動保存・取り消しに乗る）。
    if (to !== null) for (const [screen, next] of retargetScreens(realRef.current, name, to, librariesRef.current.table)) change(screen, next, `retarget ${name}`);
    saver.forget(name);
    // サーバは枠の位置も消す。同じ名前で作り直したら、位置を送り直す。
    savedNames.current.delete(name);
    setHistory((h) => mapHistory(h, (d) => withoutDoc(d, name)));
    setStatuses((prev) => {
      if (!prev.has(name)) return prev;
      const next = new Map(prev);
      next.delete(name);
      return next;
    });
    setSelection(null);
    setNotice(linking.length === 0 ? `${name} を削除した` : to !== null ? `${name} を削除し、${linking.join("、")} からの遷移を ${to} へ付け替えた` : `${name} を削除した。${linking.join("、")} からの遷移は行き先が無いまま残っている`);
    return null;
  };

  // 取り消し・やり直しで変わった画面がほかのページにあれば、そのページへ移る（見えない所を黙って書き換えない）。
  // 隠したアーカイブの画面（#1170）が変わるときも、出してから見せる。
  const pageRef = useRef<string | null>(null);
  const archiveRef = useRef<Pick<ArchivedScreens, "hidden" | "setShow"> | null>(null);
  const step = useCallback((move: (h: History<Docs>) => History<Docs>, direction: "undo" | "redo") => {
    const h = historyRef.current;
    const stepped = historyStep(h, move, direction);
    if (stepped === null) return;
    // 画面の外の下書き（店の共通のコンポーネント・テーマ・アプリ全体の設定）の段なら、その下書きを戻す。
    if (stepped.side !== null) {
      const failed = sideRef.current.apply(stepped.side.change, stepped.side.value);
      if (failed !== null) return setNotice(failed);
      // 今見えていない所が変わることがあるので、何が変わったかを知らせる。
      setNotice(`${entryLabel(stepped.side.change)}の変更を${direction === "undo" ? "取り消しました" : "やり直しました"}`);
    }
    const next = stepped.history;
    const archived = archiveRef.current;
    if (archived !== null && [...next.present].some(([name, value]) => h.present.get(name) !== value && archived.hidden.has(name))) archived.setShow(true);
    const target = pageToShow(h.present, next.present, pageRef.current);
    if (target !== null) {
      setSelection(null);
      keepPage(target);
    }
    historyRef.current = next;
    // 描き直しの前に別の変更が入っていたら、その変更を含む今の段から戻す（古い表で上書きしない）。
    setHistory((now) => (now === h ? next : (historyStep(now, move, direction)?.history ?? now)));
  }, []);
  // 欄で打っている途中でも、戻したら次の ⌘Z もエディタの取り消しにする（欄の文字は戻した値に変わる）。
  const [typed] = useState(() => new TypedField());
  const undo = useCallback(() => (typed.settle(), step(undoHistory, "undo")), [step, typed]);
  const redo = useCallback(() => (typed.settle(), step(redoHistory, "redo")), [step, typed]);
  useWindowEvent("beforeinput", (event) => event.target instanceof HTMLElement && typed.beforeInput(event.target));
  useWindowEvent("focusout", () => typed.settle());

  /** 下書きの変更を破棄して公開中の版に戻す（ふつうの変更として自動保存・取り消しに乗る）。戻せなければ理由を返す。 */
  const discard = async (entry: Discardable): Promise<string | null> => {
    if (entry.kind === "screen" && entry.name !== null) {
      if (statuses.get(entry.name)?.kind === "conflict") return "ほかで保存されたので、読み込み直してから破棄してください";
      if (editingRef.current?.screen === entry.name) editComponent(null);
    }
    return side.discard(entry);
  };

  // キー操作（Figma にならう。どのキーが何かは shortcuts.ts）。
  useWindowEvent("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && event.target instanceof HTMLInputElement) typed.settle();
    /** 操作をする。キーをブラウザに渡さない（preventDefault する）なら true。 */
    const perform = (shortcut: NonNullable<Shortcut>): boolean => {
      switch (shortcut.kind) {
        case "group":
          if (!shortcut.repeat) group(shortcut.type);
          return true;
        case "undo":
          undo();
          return true;
        case "redo":
          redo();
          return true;
        case "deleteScreen":
          if (selection?.kind === "screen") setDeleting(selection.screen);
          return true;
        case "deselect":
          setSelection(null);
          return true;
        case "move": {
          if (selection?.kind !== "part") return false;
          const found = screenRoot(docs, selection.screen);
          if (found === null) return false;
          // 行き先が無くても、キャンバスの上では Tab でフォーカスを外へ動かさない。
          const next = movedSelection(found.node, selection, shortcut.move);
          if (next !== null) setSelection(next);
          return true;
        }
        case "remove":
        case "duplicate": {
          if (selection?.kind !== "part") return false;
          const found = screenRoot(docs, selection.screen);
          const edit = found === null ? null : editSelection(found.node, selection, shortcut.kind);
          if (found === null || edit === null) return false;
          if (edit.kind === "notice") {
            setNotice(edit.message);
            return false;
          }
          change(selection.screen, withRoot(found.document, found.form, edit.root));
          setSelection(edit.selection);
          return true;
        }
      }
    };
    // 文字を打っている所と、確かめの窓の中では、キー操作を横取りしない。
    // 窓が開いている間は、フォーカスが窓の外（body）に出ていても何もしない（消している最中に取り消しで中身を変えない）。
    if (deleting !== null || releasing || translating !== null || (event.target instanceof Element && event.target.closest("dialog") !== null)) return;
    const shortcut = shortcutOf(event, selection, { onCanvas: onCanvas(event.target), hosted });
    // 入力欄の中では、取り消し・やり直しだけを受ける（欄で打った文字があるうちは、欄の取り消しに任せる）。
    if (typing(event.target) && ((shortcut?.kind !== "undo" && shortcut?.kind !== "redo") || event.isComposing || typed.keepsUndo(event.target as HTMLElement))) return;
    // 欄を出たときに書く欄（日時など）の、まだ書いていない値を先に書かせる（1 つ前の別の変更を取り消してしまわないように）。
    const field = event.target;
    if (shortcut !== null && typing(field) && field instanceof HTMLElement) flushSync(() => field.blur());
    if (shortcut !== null && perform(shortcut)) event.preventDefault();
  });

  const screens: BoardScreenView[] = useMemo(
    () => [...docs].map(([name, document]) => ({ name, document, editable: document !== null && rootOf(document) !== null, role: screenRole(name, SCREEN_ROLES) })),
    [docs],
  );
  // 矢印と知らせは全部の画面から作る（ほかのページへの遷移を「行き先が無い」にしない）。隠すのはキャンバスの側。
  // キャンバスの矢印・右の欄は見せている表（部品の中身を直している間はその写し）から、知らせと画面を消すときの判定は本物から作る。
  const graph = useMemo(() => buildGraph(screens, libraries.table), [screens, libraries.table]);
  const realGraph = useMemo(
    () => (real === docs ? graph : buildGraph([...real].map(([name, document]) => ({ name, document, editable: document !== null && rootOf(document) !== null })), libraries.table)),
    [real, docs, graph, libraries.table],
  );
  const graphRef = useRef(realGraph);
  graphRef.current = realGraph;
  // アーカイブして隠した画面（#1170）は、ページの一覧・レイヤー・キャンバスに出さない（矢印の検査は上の全部の画面から）。
  const organizeSource = hosted ? client : EMBED_ORGANIZE;
  const archive = useArchivedScreens(organizeSource, reload, docs);
  // タグ・アーカイブ（#999）はレイヤーの絞り込みと右の欄の両方が見るので、ここで 1 つ持つ（#1726）。
  const libraryNames = useMemo(() => [...libraries.documents.keys()], [libraries.documents]);
  const organize = useOrganize(organizeSource, real, libraryNames, libraries.owners, createScreen, archive.update, reload);
  archiveRef.current = archive;
  const pages = useMemo(() => pagesOf([...docs.keys()].filter((name) => !archive.hidden.has(name))), [docs, archive.hidden]);
  const [chosenPage, setChosenPage] = useState<string | null>(() => recall(PAGE_KEY));
  /** ページを選び、覚える（次に開いたときもこのページから）。描くときに合わせる所からも呼ぶ（同じ値を書くだけなので、2 回走っても同じ）。 */
  function keepPage(name: string): void {
    setChosenPage(name);
    remember(PAGE_KEY, name);
  }
  const page = currentPage(pages, chosenPage, selection !== null && selection.kind !== "edge" ? selection.screen : null);
  pageRef.current = page;
  // 新しい画面の名前の候補は、今のページの頭を付ける（そのまま作れば今のページに入る）。
  const suggestedName = nextScreenName(docs.keys(), page === null || isSinglePage() ? "screen" : `${page}-screen`);
  // 選んだ画面のページに移ったときも、そのページを覚える（選びを外しても戻らない。描くときに合わせる）。
  if (page !== null && page !== chosenPage) keepPage(page);
  const choosePage = useCallback((name: string) => {
    // 選んでいる画面がほかのページにあると、そちらのページに戻ってしまうので、選びを外す。
    setSelection(null);
    keepPage(name);
  }, []);
  // 選んでいた画面を隠したら、選びを外す（見えない画面を右の欄・キー操作で直さない。隠す画面が変わったときだけ）。
  if (useChanged([archive.hidden]) && selection !== null && selection.kind !== "edge" && archive.hidden.has(selection.screen)) setSelection(null);
  // 画面へ寄せる。整理のタブからは、隠したアーカイブの画面・ほかのページの画面も押せるので、出してからそのページに移る。
  const focusScreen = (name: string, path?: Path) => {
    if (archive.hidden.has(name)) archive.setShow(true);
    if (pageOf(name) !== page) choosePage(pageOf(name));
    setFocus((prev) => ({ name, path, seq: (prev?.seq ?? 0) + 1 }));
  };
  const onMoved = useCallback(
    (all: Array<{ name: string; point: Point }>, moved: Array<{ name: string; point: Point }>) => {
      if (hosted) void queue.push(positionsToSave(all, moved, savedNames.current));
    },
    [hosted, queue],
  );

  const current = selection !== null && selection.kind !== "edge" ? selection.screen : null;
  // 書き出す・コピーする・スキーマの検査は本物（部品の中身を直している間も、画面のドキュメント全体）。
  const currentDocument = current === null ? undefined : real.get(current);
  const problems = useMemo(() => (currentDocument === undefined || currentDocument === null ? [] : validate(currentDocument)), [currentDocument]);
  // スキーマには合うが崩れやすい書き方（#231）。保存は止めず、知らせに出す。
  const lints = useMemo(() => (currentDocument === undefined || currentDocument === null ? [] : lintDocument(currentDocument)), [currentDocument]);

  const importFile = async (picked: File, options: { scripts?: boolean } = {}): Promise<void> => {
    if (importingRef.current) return setNotice("前の取り込みが終わるまで待つ");
    importingRef.current = true;
    setScriptRetry(null);
    try {
      await importFileNow(picked, options);
    } finally {
      importingRef.current = false;
    }
  };

  const importFileNow = async (picked: File, options: { scripts?: boolean }): Promise<void> => {
    const target = current ?? (hosted ? null : LOCAL);
    if (target === null) return setNotice("読み込む先の画面を先に選ぶ");
    if (statuses.get(target)?.kind === "conflict") return setNotice(`${target} は取れなかったか、ほかで保存されたので、読み込み直してから読み込む`);
    let parsed: Json;
    let skipped: HtmlImportWarning[] | null = null;
    let late = false;
    let retryable: { file: File; target: string; scripts: boolean } | null = null;
    let scripts = false;
    let fallback: string | null = null;
    if (isHtmlFile(picked)) {
      // HTML のページは見えない枠に描いて、画面ドキュメントのたたき台に変える（#343）。
      // 精密に取り込むため、スクリプトのあるページは既定で JS も動かす（説明に同意するまでは確かめの窓で選ぶ）。
      try {
        const html = await picked.text();
        const plan = scriptPlan(html, options.scripts, scriptsAcknowledged());
        if (plan === "ask") {
          setScriptDialog({ file: picked, target });
          return setNotice(`${picked.name} にはスクリプトがある。JS も動かして取り込むかを選ぶ`);
        }
        scripts = plan === "scripts";
        setNotice(scripts ? `${picked.name} の JS を動かして描いている…（30 秒まで）` : `${picked.name} を描いて読んでいる…`);
        const describe = (s: { timedOut: boolean; reason?: string }): string => (s.reason !== undefined ? `（${s.reason}）` : s.timedOut ? "（読み込みが時間切れ）" : "");
        let snapshot: { box: SnapshotBox | null; timedOut: boolean; reason?: string } = scripts ? await snapshotHtmlWithScripts(html) : await snapshotHtml(html);
        if (scripts && snapshot.box === null) {
          // JS を動かすと描けないページ（止まらない・箱の木が大きすぎるなど）は、JS 無しの形に落として取り込む。理由は知らせに出す。
          fallback = describe(snapshot);
          scripts = false;
          setNotice(`${picked.name} は JS を動かすと描けなかったので、JS 無しで描いている…`);
          snapshot = await snapshotHtml(html);
        }
        if (snapshot.box === null) return setNotice(`${picked.name} を HTML として描けなかった${describe(snapshot)}`);
        if (hasScripts(html) && fallback === null) retryable = { file: picked, target, scripts: !scripts };
        const imported = htmlToDocument(snapshot.box);
        parsed = imported.document;
        skipped = imported.warnings;
        late = snapshot.timedOut;
      } catch (e) {
        return setNotice(`${picked.name} を取り込めなかった: ${e instanceof Error ? e.message : String(e)}`);
      }
      // 描いている間にほかで保存されていたら、上書きしない。
      if (statuses.get(target)?.kind === "conflict") return setNotice(`${target} はほかで保存されたので、読み込み直してから取り込む`);
    } else {
      try {
        parsed = JSON.parse(await picked.text()) as Json;
      } catch (e) {
        return setNotice(`${picked.name} は画面のファイルとして読めません（中身が壊れているか、別の種類のファイルです）`);
      }
    }
    // 読み込んだ JSON は画面のドキュメント全体なので、部品の中身を直していれば抜けてから本物に入れる。
    if (editingRef.current?.screen === target) editComponent(null);
    setHistory((h) => record(h, withDoc(h.present, target, parsed)));
    setImportWarnings(skipped === null ? [] : skipped.map((w) => noteAt(target, parsed, w.path, `取り込めなかった所: ${w.message}`)));
    const message =
      skipped === null
        ? `${picked.name} を ${target} に読み込んだ（⌘Z で戻せる）`
        : `${picked.name} を HTML から ${target} に取り込んだ（⌘Z で戻せる${scripts ? "。ページの JS を動かした形。中身を信頼できないページは JS 無しで取り込み直す" : ""}）。${fallback !== null ? `JS を動かすと描けなかった${fallback}ので、JS 無しで取り込んだ。` : ""}${late ? "画像・CSS の読み込みが時間切れになったので、一部が効いていない形かもしれない。" : ""}${skipped.length > 0 ? `取り込めなかった所 ${skipped.length} 件を下の「知らせ」に出した` : "取り込めなかった所は無い"}`;
    setNotice(message);
    if (retryable !== null) setScriptRetry({ ...retryable, notice: message });
  };

  const dirtyCount = [...statuses.values()].filter((s) => s.kind === "pending" || s.kind === "saving").length;
  const troubled = [...statuses].filter(([, s]) => s.kind === "failed" || s.kind === "conflict" || s.kind === "invalid").map(([name]) => name);
  const saveSummary = !hosted
    ? EMBED !== null ? { text: "埋め込み中（保存は親のページでする）", color: "#888" } : { text: "サーバに届かないので、手元だけで編集中（書き出しで持ち出す）", color: "#8a5a00" }
    : troubled.length > 0
      ? { text: `保存できない画面がある: ${troubled.join(", ")}`, color: "#b00" }
      : dirtyCount > 0
        ? { text: "保存中…", color: "#888" }
        : { text: "下書きはすべて自動で保存済み", color: "#888" };

  return (
    <ComponentLibraryContext.Provider value={libraries.table}>
    <ComponentLibraryInfoContext.Provider value={libraries}>
    <div className="workspace" data-panel={sidePanel} style={{ height: "100vh", font: "12px var(--ui-font)", color: "#1e1e1e" }}>
      <div className="topbar" style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 8, padding: "0 12px", background: "#fff", borderBottom: "1px solid #e6e6e6", minWidth: 0 }}>
        <b className="tb-brand" style={{ fontSize: 14, flexShrink: 0 }}>JsonUI</b>
        <span className="tb-summary tb-text" title={saveSummary.text} style={{ color: saveSummary.color }}>
          {saveSummary.text}
        </span>
        <span style={{ flex: 1, minWidth: 0 }} />
        <PlatformSwitch value={platform} onChange={choosePlatform} />
        <SchemeSwitch value={deviceScheme} fixed={appearance === "system" ? null : appearance} onChange={chooseScheme} />
        <PreviewTimeSwitch value={previewNow} onChange={setPreviewNow} />
        <button type="button" disabled={history.past.length === 0} onClick={undo} title="取り消す（⌘Z / Ctrl+Z）" aria-label="取り消す" className="tb-history">
          ↶
        </button>
        <button type="button" disabled={history.future.length === 0} onClick={redo} title="やり直す（⇧⌘Z / Ctrl+Y）" aria-label="やり直す" className="tb-history">
          ↷
        </button>
        <label className="tb-button tb-minor" title="選んでいる画面に取り込む。Web のページ（.html）を選ぶと、画面のたたき台にする" aria-label="ファイルから取り込む" style={{ cursor: current === null && hosted ? "not-allowed" : "pointer", color: current === null && hosted ? "#aaa" : undefined }}>
          <span className="tb-icon" aria-hidden="true">⤓</span>
          <span className="tb-label">ファイルから取り込む</span>
          <input
            type="file"
            accept="application/json,.json,text/html,.html,.htm"
            disabled={current === null && hosted}
            style={{ display: "none" }}
            onChange={(event) => {
              const picked = event.target.files?.[0];
              if (picked) void importFile(picked);
              event.target.value = "";
            }}
          />
        </label>
        <DevMenu>
        <button type="button" disabled={currentDocument === undefined || currentDocument === null} onClick={() => current && currentDocument != null && download(`${current}.json`, `${JSON.stringify(currentDocument, null, 2)}\n`)} title="選んでいる画面をファイルに保存する（開発する人に渡すとき）" aria-label="書き出す">
          ⇩ ファイルに書き出す
        </button>
        <button
          type="button"
          disabled={currentDocument === undefined || currentDocument === null}
          onClick={() =>
            navigator.clipboard.writeText(`${JSON.stringify(currentDocument, null, 2)}\n`).then(
              () => setNotice("コピーしました"),
              (e: unknown) => setNotice(`コピーできない: ${e instanceof Error ? e.message : String(e)}`),
            )
          }
          title="選んでいる画面の中身をコピーする（開発する人に渡すとき）"
          aria-label="中身をコピー"
        >
          ⧉ 中身をコピー
        </button>
        </DevMenu>
        {current !== null && (
          <span className="tb-text tb-check" style={{ color: problems.length > 0 ? "#b00" : "#070", flexShrink: 0 }} title={[`「${screenLabel(current, currentDocument ?? null)}」を確かめた結果`, ...problems.map((p) => `${placeLabel(currentDocument ?? null, p.path) ?? "画面"}: ${p.message}`)].join("\n")}>
            {problems.length > 0 ? `直した方がいい所が ${problems.length} 件` : "✓ 問題なし"}
          </span>
        )}
        {hosted && EMBED?.translate === undefined && (
          <button type="button" onClick={() => setTranslating({})} title="画面・店の共通のコンポーネント・アプリ全体の設定の文言を、言語ごとにまとめて訳す" aria-label="翻訳">
            <span className="tb-icon" aria-hidden="true">文</span>
            <span className="tb-label">翻訳</span>
          </button>
        )}
        {hosted && (
          <button type="button" onClick={() => setReleasing({ focus: editing?.library !== undefined ? { kind: "components", name: editing.library } : screenOf(selection) })} className="tb-release" title="画面・テーマ・アプリ全体の設定をまとめて公開する・前の公開に戻す" aria-label="まとめて公開">
            <span className="tb-icon" aria-hidden="true">⇪</span>
            <span className="tb-label tb-keep">まとめて公開</span>
          </button>
        )}
        {hosted && (
          <button type="button" onClick={() => ((!saver.hasUnsaved && !themeDraft.hasUnsaved() && !appDraft.hasUnsaved() && !libraries.hasUnsaved()) || window.confirm("保存していない変更があります（保存中・保存できない画面・共通のコンポーネント・テーマ・アプリ全体の設定）。読み込み直すと消えます。読み込み直しますか？")) && setReload((n) => n + 1)} className="tb-minor" title="サーバから読み込み直す" aria-label="読み込み直す">
            <span className="tb-icon" aria-hidden="true">↻</span>
            <span className="tb-label">読み込み直す</span>
          </button>
        )}
        {load.kind === "ready" && load.email && (
          <>
            <span className="tb-email" style={{ color: "#888", whiteSpace: "nowrap", flexShrink: 0 }}>
              {load.email}
            </span>
            {/* 狭いときはアカウントを頭文字の丸に畳む（全部は title と読み上げで）。 */}
            <span className="tb-avatar" role="img" aria-label={`ログイン中: ${load.email}`} title={load.email} style={{ flexShrink: 0, width: 24, height: 24, borderRadius: "50%", background: "#e8e8e8", color: "#555", alignItems: "center", justifyContent: "center", fontWeight: 600 }}>
              {load.email.slice(0, 1).toUpperCase()}
            </span>
          </>
        )}
      </div>
      {/* 高さを決めておき、知らせは下の欄の上に重ねて出す（知らせが出入りするたびに全体がずれて、続けて押した所が別の部品にならないように）。 */}
      <div className="notice-slot" style={{ gridColumn: "1 / -1", position: "relative", height: "var(--notice-height, 28px)", borderBottom: "1px solid #eee", boxSizing: "border-box" }}>
        <span aria-hidden style={{ position: "absolute", left: 12, top: 5, color: "#999", fontSize: 12 }}>知らせはありません</span>
        {(notice !== null || positionStatus !== null || problems.length > 0 || (load.kind === "ready" && load.failures.length > 0) || libraries.problems.length > 0 || namedThemes.problems.length > 0 || realGraph.issues.length > 0 || lints.length > 0 || importWarnings.length > 0) && (
          <Notices
            notice={notice}
            positionStatus={positionStatus}
            problems={current === null ? [] : problems.map((p) => noteAt(current, currentDocument ?? null, p.path, p.message))}
            failures={[...(load.kind === "ready" ? load.failures : []), ...libraries.problems, ...namedThemes.problems]}
            issues={[...importWarnings, ...(current === null ? [] : lints.map((w) => noteAt(current, currentDocument ?? null, w.path, `気をつけたい所: ${w.message}`))), ...realGraph.issues.map((i) => noteAt(i.screen, real.get(i.screen) ?? null, i.path, i.message))]}
            onGo={(screen, path) => {
              setSelection({ kind: "part", screen, path });
              focusScreen(screen, path);
              setSidePanel("settings");
            }}
            action={
              scriptRetry === null || scriptRetry.notice !== notice
                ? null
                : scriptRetry.scripts
                  ? { label: "JS も動かして取り込み直す", onClick: () => (scriptsAcknowledged() ? void importFile(scriptRetry.file, { scripts: true }) : setScriptDialog(scriptRetry)) }
                  : { label: "JS 無しで取り込み直す", onClick: () => void importFile(scriptRetry.file, { scripts: false }) }
            }
            onClose={() => {
              setNotice(null);
              setImportWarnings([]);
              setScriptRetry(null);
            }}
          />
        )}
      </div>
      {load.kind !== "ready" ? (
        <div style={{ gridColumn: "1 / -1", padding: 24, color: load.kind === "error" ? "#b00" : "#555" }}>
          {load.message}{" "}
          {load.kind === "error" && (
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              もう一度
            </button>
          )}
        </div>
      ) : (
        <OrganizeContext.Provider value={organize}>
          <TagSuggestions />
          <SideTabs value={sidePanel} onChange={setSidePanel} />
          <LeftPanel
            pages={pages}
            page={page}
            onPage={choosePage}
            screens={screens.map((s) => ({ name: s.name, document: s.document, status: statuses.get(s.name) ?? null }))}
            selection={selection}
            onSelect={onSelect}
            onFocus={focusScreen}
            onDrop={onDrop}
            onAdd={onAdd}
            onCreateScreen={hosted ? createScreen : undefined}
            onDeleteScreen={hosted || EMBED !== null ? setDeleting : undefined}
            suggestName={suggestedName}
            libraryComponents={organizeSource !== null ? libraries.owners.keys() : undefined}
            archived={organizeSource !== null ? archive : undefined}
          />
          <div className="board-area" style={{ position: "relative", minWidth: 0, minHeight: 0 }}>
            <Toolbar onAdd={onAdd} onCreateScreen={hosted ? createScreen : undefined} suggestName={suggestedName} hint={hintFor(selection, docs)} />
            {editing !== null && <EditingComponentBar editing={editing} onExit={() => editComponent(null)} />}
            <Board
              key={load.seq}
              screens={screens}
              graph={graph}
              positions={load.positions}
              connectable={hosted || screens.length > 1}
              selection={selection}
              onSelect={(next) => {
                onSelect(next);
                // 狭い幅では、キャンバスで選んだらその設定を出す（左の一覧で選んだときは、一覧を見せたまま）。
                if (next !== null) setSidePanel("settings");
              }}
              onDrop={onDrop}
              onLink={onLink}
              onChange={change}
              onMoved={onMoved}
              focus={focus}
              page={page}
              hidden={archive.hidden}
              platform={platform}
              canvas={canvas}
            />
          </div>
          <ThemeColorsContext.Provider value={canvas.colors}>
            <Inspector
              selection={selection}
              docs={docs}
              graph={graph}
              hosted={hosted}
              onTranslate={(base) => setTranslating({ base })}
              onChange={change}
              onSelect={onSelect}
              statusOf={(name) => statuses.get(name) ?? null}
              savedHash={(name) => saver.savedHash(name, real.get(name))}
              editingLibrary={editing?.library}
              onEditComponent={(screen, name, library) => editComponent(library === undefined ? { screen, name } : { screen, name, library })}
              onReload={() => setReload((n) => n + 1)}
              onGroup={group}
              onDeleteScreen={hosted || EMBED !== null ? setDeleting : undefined}
              onCreateRole={
                hosted
                  ? (name, template) =>
                      void createScreen(name, template).then((failed) => {
                        if (failed !== null) setNotice(failed);
                      })
                  : undefined
              }
              platform={platform}
              theme={side.theme}
              app={side.app}
              onDiscard={(name) => discard({ kind: "screen", name })}
              onRelease={(name) => setReleasing({ focus: { kind: "screen", name } })}
            />
          </ThemeColorsContext.Provider>
          {translating !== null && (
            <TranslateDialog
              client={client}
              initialBase={translating.base}
              hasUnsaved={saver.hasUnsaved || appDraft.hasUnsaved()}
              onRelease={() => setReleasing({ focus: { kind: "translation" } })}
              onClose={() => setTranslating(null)}
            />
          )}
          {releasing !== null && <ReleaseDialog client={client} focus={releasing.focus} hasUnsaved={saver.hasUnsaved || themeDraft.hasUnsaved() || appDraft.hasUnsaved() || libraries.hasUnsaved()} onDiscard={discard} onClose={() => setReleasing(null)} />}
          {deleting !== null && (
            <DeleteScreenDialog
              key={deleting}
              screen={deleting}
              linking={screensLinkingTo(graph, deleting)}
              embedded={EMBED !== null}
              warning={screenRole(deleting, SCREEN_ROLES)?.warning}
              screens={[...real.keys()].sort()} onDelete={(to) => deleteScreen(deleting, to)}
              onClose={() => setDeleting(null)}
            />
          )}
        </OrganizeContext.Provider>
      )}
      {scriptDialog !== null && (
        <ScriptImportDialog
          fileName={scriptDialog.file.name}
          onChoose={(scripts) => {
            // 同意したら覚えて、次からは聞かずに JS ありで取り込む（JS 無しを選んだときは次もまた聞く）。
            if (scripts) remember(SCRIPTS_KEY, "ok");
            // 窓を開いたあとに選ぶ画面を変えていたら、元の画面へは書かない（取り込みは選んでいる画面に入る）。
            if (current !== scriptDialog.target) return setNotice(`${scriptDialog.target} を選んでから取り込み直す`);
            void importFile(scriptDialog.file, { scripts });
          }}
          onClose={() => setScriptDialog(null)}
        />
      )}
    </div>
    </ComponentLibraryInfoContext.Provider>
    </ComponentLibraryContext.Provider>
  );
}

function Notices({
  notice,
  positionStatus,
  problems,
  failures,
  issues,
  action,
  onGo,
  onClose,
}: {
  notice: string | null;
  positionStatus: string | null;
  problems: Note[];
  failures: string[];
  issues: Note[];
  /** 知らせの部品を選ぶ。 */
  onGo(screen: string, path: Path): void;
  /** 知らせの横に出す操作（JS も動かして取り込み直す など）。 */
  action: { label: string; onClick(): void } | null;
  onClose(): void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const warnings: Note[] = [...failures.map((f) => ({ text: `取れない: ${f}`, screen: null, path: null })), ...issues];
  return (
    <div className="notices" style={{ position: "absolute", insetInline: 0, top: 0, zIndex: 20, minHeight: "100%", maxHeight: open ? undefined : "100%", overflow: open ? undefined : "hidden", boxSizing: "border-box", background: "#fffbea", borderBottom: "1px solid #f0e2b6", padding: "4px 12px", display: "flex", alignItems: "center", flexWrap: open ? "wrap" : "nowrap", columnGap: 16, rowGap: 2 }}>
      {notice !== null && (
        <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: open ? "0 1 auto" : "0 2 auto" }}>
          {/* 閉じているときは 1 行。長い文は押すと全部読める。 */}
          <button type="button" title={notice} onClick={() => setOpen((v) => !v)} style={{ border: 0, background: "none", padding: 0, font: "inherit", color: "inherit", textAlign: "start", cursor: "pointer", minWidth: 0, ...(open ? {} : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }) }}>
            {notice}
          </button>
          {action !== null && (
            <button type="button" onClick={action.onClick}>
              {action.label}
            </button>
          )}
          <button type="button" aria-label="閉じる" onClick={onClose}>
            ×
          </button>
        </span>
      )}
      {positionStatus !== null && <span title={positionStatus} style={{ color: "#b00", minWidth: 0, ...(open ? {} : { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }) }}>{positionStatus}</span>}
      {/* 閉じているときは 1 行に収め、下の欄（右の欄の見出しなど）を覆い続けない。全部は開いて見る。 */}
      {problems.length + warnings.length > 0 && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} style={{ border: 0, background: "none", padding: 0, color: problems.length > 0 ? "#b00" : "#8a5a00", cursor: "pointer", minWidth: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {open ? "▾" : "▸"} {problems[0] !== undefined && `壊れた所 ${problems.length} 件（${problems[0].text}）${warnings.length > 0 ? "・" : ""}`}
          {warnings.length > 0 && `知らせ ${warnings.length} 件（気をつけたい所・矢印にできない行き先・読み込めなかった画面・取り込めなかった所）`}
        </button>
      )}
      {open && problems.length + warnings.length > 0 && (
        <ul style={{ margin: "2px 0", paddingLeft: 18, maxHeight: 160, overflow: "auto", color: "#8a5a00", flexBasis: "100%" }}>
          {problems.map((p, i) => (
            <li key={`problem ${i}`} style={{ color: "#b00" }}>
              壊れた所: {p.text} <GoButton note={p} onGo={onGo} />
            </li>
          ))}
          {warnings.map((w, i) => (
            <li key={i}>
              {w.text} <GoButton note={w} onGo={onGo} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 上の帯の「開発者向け」のメニュー（画面の中身を書き出す・コピーする。開発する人に渡すとき）。ブラウザのポップオーバーで、外を押す・Esc で閉じる。 */
function DevMenu({ children }: { children: ReactNode }): ReactElement {
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        title="開発する人に渡すときの操作"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAt({ left: Math.min(rect.left, window.innerWidth - 200), top: rect.bottom + 4 });
          menu.current?.togglePopover();
        }}
      >
        <span className="tb-label tb-keep">開発者向け ▾</span>
      </button>
      <div
        ref={menu}
        popover="auto"
        role="menu"
        aria-label="開発者向け"
        onClick={() => menu.current?.hidePopover()}
        style={{ position: "fixed", inset: "auto", left: at.left, top: at.top, margin: 0, padding: 4, minWidth: 180, border: "1px solid #ddd", borderRadius: 6, background: "#fff", boxShadow: "0 6px 20px rgb(0 0 0 / 0.15)" }}
      >
        {/* ポップオーバーの外の箱に display を書くと、閉じても消えないので中で並べる。 */}
        <div style={{ display: "grid", gap: 4 }}>{children}</div>
      </div>
    </>
  );
}

/** 知らせの 1 行。部品を指せるものは screen と path を持つ（「この部品を選ぶ」で選べる）。 */
interface Note {
  text: string;
  screen: string | null;
  path: Path | null;
}

/** 画面の中の場所の知らせ。場所は JSON の場所でなく部品の呼び名で出し、部品に届くなら選べるようにする。 */
function noteAt(screen: string, document: Json | null, pointer: string, message: string): Note {
  const place = document === null ? null : placeLabel(document, pointer);
  return { text: `「${screenLabel(screen, document)}」の${place ?? "画面"}: ${message}`, screen, path: document === null ? null : placePath(document, pointer) };
}

function GoButton({ note, onGo }: { note: Note; onGo(screen: string, path: Path): void }): ReactElement | null {
  const { screen, path } = note;
  if (screen === null || path === null) return null;
  return (
    <button type="button" onClick={() => onGo(screen, path)} style={{ border: 0, background: "none", padding: 0, color: "#2c6ecb", cursor: "pointer", textDecoration: "underline" }}>
      この部品を選ぶ
    </button>
  );
}

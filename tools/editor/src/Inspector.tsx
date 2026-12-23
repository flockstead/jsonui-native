// 右の欄（Figma の右のパネル）。選んでいるものによって中身が変わる。
// - 部品: 「デザイン」（中身と見た目の props・その他のキー）と「プロトタイプ」（タップしたときの遷移）
// - 画面: 保存・公開の様子、公開・巻き戻し、配信の URL・プレビュー用トークン、ドキュメントのキー（state など）
// - 矢印: 出し方を変える・消す
// どれも画面の JSON を書き換えるだけ（保存は作業画面が自動で行う）。

import { EMBED, SCREEN_ROLES, hostingFetch } from "./embed-bridge.ts";
import { firstScreenOf, missingRoles, screenRole } from "./screen-roles.ts";
import { ScreenRolePanel } from "./ScreenRolePanel.tsx";
import { OrganizeSection } from "./OrganizeSection.tsx";
import { useCallback, useContext, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { useLoad } from "./load.ts";
import { PresentationPicker } from "./Board.tsx";
import { presentationLabel, presentationOf, PRESENTATIONS, scanNavigations, type BoardGraph } from "./board.ts";
import { COMPONENT_PROPS, isBuiltin, partInfo, STYLE_PROPS } from "./catalog.ts";
import { ComponentUseInspector, MakeComponentSection } from "./ComponentPanel.tsx";
import { componentName } from "./components.ts";
import { JsonObjectInput, PropsInput } from "./fields.tsx";
import { createHostingClient, type HostingScreenDetail } from "./hosting-client.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { navigationOrigins, navigationsOfNode, removeNavigations, setPresentation, setRoute, setRoutes, valueAtPointer, waitsForResult } from "./navigation.ts";
import { duplicateUnit, nudgeUnit, removeUnit } from "./margin-box.ts";
import { extraOf, newNode, nodeAt, parentOf, rootOf, setExtra, setProps, updateAt, withDocumentFields, withRoot, type Path } from "./tree.ts";
import { selectedPaths, type Docs, type SaveStatus, type Selection } from "./workspace.ts";
import { canWrap, unwrapNode, type GroupType } from "./group.ts";
import { DesignPanel } from "./DesignPanel.tsx";
import { ScreenBarPanel } from "./ScreenBarPanel.tsx";
import { TapSteps } from "./TapSteps.tsx";
import { DiscardButton } from "./DiscardButton.tsx";
import { RolloutPanel } from "./RolloutPanel.tsx";
import { ScreenTestPanel } from "./ScreenTestPanel.tsx";
import { LocalePanel } from "./LocalePanel.tsx";
import { ExpiryFields } from "./ExpiryFields.tsx";
import { infoOf } from "./box.ts";
import { customNames } from "./steps.ts";
import { standardButtonDefaults, type Platform } from "./preview-style.ts";

/** 結果を受け取る遷移を入れ替えにできない理由。 */
const ROOT_BLOCKED = "選んだ結果を受け取る行き先なので、入れ替えにはできない（戻る先の画面が残らない）";
import { ThemePanel, type ThemeDraft } from "./ThemePanel.tsx";
import { screenLabel } from "./component-labels.ts";
import { PUBLISHED_EVENT, unpublishedTargets, unpublishedText } from "./release-unpublished.ts";
import { ComponentLibraryContext } from "./ScreenPreview.tsx";
import { AppPanel, type AppDraft } from "./AppPanel.tsx";
import { chooseDataState, DATA_STATE_LABELS, useChosenStates } from "./chosen-states.ts";
import { useWindowEvent } from "./window-events.ts";
import { useDraftText } from "./draft-text.ts";

const client = createHostingClient(hostingFetch);

const BLUE = "#0d99ff";
const muted: CSSProperties = { color: "#888" };
const section: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 10, gridTemplateColumns: "minmax(0, 1fr)" };
const title: CSSProperties = { fontWeight: 600, display: "flex", alignItems: "center", gap: 6 };
/** 絵だけのボタン（className="icon-button" と一緒に使う。管理画面の見た目でも、左右の余白を付けない）。 */
const icon: CSSProperties = { width: 26, height: 26, border: 0, borderRadius: 5, background: "transparent", cursor: "pointer", fontSize: 14, color: "#555", padding: 0 };

export interface InspectorProps {
  selection: Selection;
  docs: Docs;
  graph: BoardGraph;
  /** サーバに保存している（自動保存・公開ができる）か。 */
  hosted: boolean;
  /** 翻訳の画面を開く（#1626。base は開いたときに選ぶもの）。 */
  onTranslate?(base: string): void;
  onChange(screen: string, document: Json, group?: string): void;
  onSelect(selection: Selection): void;
  statusOf(screen: string): SaveStatus | null;
  /** 保存済みの下書きのハッシュ（送る前の変更があれば null）。 */
  savedHash(screen: string): string | null;
  /** 画面の下書きの変更を破棄して公開中の版に戻す。戻せなければ理由を返す。 */
  onDiscard(screen: string): Promise<string | null>;
  /** 画面を選んで公開の窓を開く（確かめてから公開する）。 */
  onRelease(screen: string): void;
  /** サーバから全部を読み込み直す。 */
  onReload(): void;
  /** 選んでいる部品を並べる枠で包む（"auto" は見た目が変わる向き）か、選んでいる枠を外す（null）。 */
  onGroup(type: GroupType | "auto" | null): void;
  /** 画面を消す（確かめの窓を開く）。サーバに保存していないときは無い。 */
  onDeleteScreen?(screen: string): void;
  /** キャンバスで見ているプラットフォーム（書いていない値の見本に、その組み込みの既定を出す）。 */
  platform: Platform;
  /** テーマ（何も選んでいないときに出す）。 */
  theme: ThemeDraft;
  /** アプリの骨格（何も選んでいないときに、テーマの下に出す）。 */
  app: AppDraft;
  /** 部品の使い方を選んだときの「中身を直す」（部品の中身をキャンバスで開く）。 */
  onEditComponent?(screen: string, name: string, library?: string): void;
  /** 中身を直している店の共通のコンポーネントの集まりの名前（直していなければ無い。右の欄でその集まりのタグ・アーカイブを出す）。 */
  editingLibrary?: string;
  /** 起動画面・読み込めないときの画面がまだ無いときに、たたき台から作る（埋め込み先が名前を伝えたときだけ。#1709）。 */
  onCreateRole?(name: string, template: JsonObject): void;
}

/** 埋め込み先のアプリが名前で使う画面（起動画面・読み込めないときの画面）への入口（何も選んでいないとき）。伝えられていなければ出さない。 */
function RoleEntries({ docs, onSelect, onCreateRole }: InspectorProps): ReactElement | null {
  const entries = [
    { name: SCREEN_ROLES.launch, label: "起動画面", note: "アプリを開いてから最初の画面が出るまでの間に出る画面です。" },
    { name: SCREEN_ROLES.failure, label: "読み込めないときの画面", note: "通信できずに画面を読み込めなかったときに出る画面です。" },
  ].filter((entry): entry is { name: string; label: string; note: string } => entry.name !== undefined);
  if (entries.length === 0) return null;
  const missing = new Map(missingRoles(SCREEN_ROLES, (name) => docs.has(name)).map((m) => [m.name, m]));
  return (
    <div style={section}>
      <b>アプリが決まった所で出す画面</b>
      {entries.map((entry) => {
        const absent = missing.get(entry.name);
        return (
          <div key={entry.name} style={{ display: "grid", gap: 4 }}>
            <span>
              <b style={{ fontWeight: 600 }}>{entry.label}</b>：{entry.note}
            </span>
            {absent === undefined ? (
              <button type="button" style={{ justifySelf: "start" }} onClick={() => onSelect({ kind: "screen", screen: entry.name })}>
                {entry.label}を見る・直す
              </button>
            ) : onCreateRole !== undefined ? (
              <>
                <span style={{ color: "#7a4100" }}>まだありません。作るまでは、アプリに入っているものが出ます。</span>
                <button type="button" style={{ justifySelf: "start" }} onClick={() => onCreateRole(absent.name, absent.template)}>
                  {entry.label}を作る
                </button>
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function Inspector(props: InspectorProps): ReactElement {
  const { selection } = props;
  return (
    <div className="side-panel inspector" style={{ height: "100%", minHeight: 0, overflow: "auto", background: "#fff", borderLeft: "1px solid #e6e6e6" }}>
      {/* 何も選んでいないときは、まず使い方。アプリ全体の色・設定はたまにしか触らないので畳む。 */}
      {selection === null && <Empty />}
      {selection === null && <RoleEntries {...props} />}
      {selection === null && (
        <details style={{ borderBottom: "1px solid #eee" }}>
          <summary style={{ cursor: "pointer", padding: "10px 12px", fontWeight: 600 }}>アプリ全体の色（テーマ）</summary>
          <ThemePanel draft={props.theme} />
        </details>
      )}
      {selection === null && (
        <details style={{ borderBottom: "1px solid #eee" }}>
          <summary style={{ cursor: "pointer", padding: "10px 12px", fontWeight: 600 }}>アプリ全体の設定（下のタブ・最初の画面）</summary>
          <AppPanel draft={props.app} screens={[...props.docs.keys()].sort()} />
        </details>
      )}
      {selection !== null && selection.kind === "edge" && <EdgeInspector {...props} id={selection.id} />}
      {selection !== null && selection.kind === "part" && (selection.others ?? []).length > 0 && <MultiInspector {...props} screen={selection.screen} paths={selectedPaths(selection)} />}
      {selection !== null && selection.kind !== "edge" && (selection.kind !== "part" || (selection.others ?? []).length === 0) && (
        <ScreenOrPart {...props} screen={selection.screen} path={selection.kind === "part" ? selection.path : null} />
      )}
    </div>
  );
}

/** いくつも選んだとき: まとめて並べる枠に包む（Figma の Shift+A）。 */
function MultiInspector({ screen, paths, docs, onGroup }: InspectorProps & { screen: string; paths: Path[] }): ReactElement {
  const document = docs.get(screen);
  const found = document === undefined || document === null ? null : rootOf(document);
  const root = found?.node ?? null;
  const wrappable = root !== null && canWrap(root, paths);
  const labels = root === null ? [] : paths.map((path) => nodeAt(root, path)).map((node) => (node === null ? "?" : (partInfo(node.type)?.label ?? node.type)));
  return (
    <div style={section}>
      <div style={title}>
        <span>{paths.length} 個を選んでいる</span>
        <span style={{ flex: 1 }} />
        <span style={muted}>{screenLabel(screen, document)}</span>
      </div>
      <span style={muted}>{labels.join("・")}</span>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        <button type="button" disabled={!wrappable} title="横に並べてまとめる" onClick={() => onGroup("row")}>
          ⫼ 横に並べてまとめる
        </button>
        <button type="button" disabled={!wrappable} title="縦に並べてまとめる" onClick={() => onGroup("column")}>
          ☰ 縦に並べてまとめる
        </button>
      </div>
      <span style={muted}>
        {wrappable ? "Shift+A でもまとめられる（縦に並んだ中なら横に）。Shift を押しながら押すと、足す・外す。" : "まとめられるのは、同じ枠の中に並んだ部品だけ（親と子を一緒に選ばない）。"}
      </span>
    </div>
  );
}

function Empty(): ReactElement {
  return (
    <div style={{ ...section, color: "#555", lineHeight: 1.6 }}>
      <b>はじめに</b>
      <span>1. 左の「レイヤー」の ＋ で画面を足すか、キャンバスの画面を押して選ぶ。</span>
      <span>2. 左の「部品」から、商品の棚・バナー・文字・写真などを画面へドラッグする（押すと選んでいる所に足す）。</span>
      <span>3. 置いた部品を押すと、ここで文字・色・大きさを変えられる。文字やボタンの言葉は、キャンバスでダブルクリックするとその場で直せる。</span>
      <span>4. ボタンやバナーを選ぶと右に出る ＋ を、移りたい画面へドラッグすると、タップしたときにその画面へ移る。</span>
      <span>5. 直したものは自動で下書きに保存される。お客さんに出すときは上の「まとめて公開」。</span>
    </div>
  );
}

function ScreenOrPart(props: InspectorProps & { screen: string; path: Path | null }): ReactElement {
  const { screen, path, docs, onChange, onSelect } = props;
  const document = docs.get(screen);
  if (document === undefined) return <div style={section}>画面 {screen} が無い</div>;
  if (document === null) return <ScreenInspector {...props} document={null} />;
  const found = rootOf(document);
  if (found === null) {
    return (
      <div style={section}>
        <b>{screen}</b>
        <p style={{ color: "#b00", margin: 0 }}>この画面は壊れていて描けません。開発する人に直してもらってください（下の欄で中身を直せます）。</p>
        {isObject(document) && (
          <>
            <button type="button" onClick={() => onChange(screen, withRoot(document, "document", newNode("column")))}>
              body に column を置いて始める
            </button>
            <JsonObjectInput name="画面の中身（開発者向け）" value={document} onChange={(next) => onChange(screen, next, `${screen} whole`)} />
          </>
        )}
      </div>
    );
  }
  const root = found.node;
  const node = path === null ? null : nodeAt(root, path);
  if (path === null || node === null) return <ScreenInspector {...props} document={document} />;
  const commit = (next: JsonObject | null, select?: Path, group?: string) => {
    if (next === null) return;
    if (select !== undefined) onSelect({ kind: "part", screen, path: select });
    // 何も変わらない操作は取り消しの段にしない。
    if (JSON.stringify(next) === JSON.stringify(root)) return;
    onChange(screen, withRoot(document, found.form, next), group === undefined ? undefined : `${screen} ${group}`);
  };
  // 部品の使い方（仕様 1.6 節）は props を持たないので、名前と引数の欄だけを出す。
  if (componentName(node.type) !== null && isObject(document)) {
    return <ComponentUseInspector key={`${screen} ${JSON.stringify(path)}`} screen={screen} document={document} path={path} node={node} docs={props.docs} onChange={onChange} onEditComponent={props.onEditComponent} />;
  }
  return (
    <>
      {node.type === "async" && <AsyncStateSection screen={screen} node={node} />}
      <PartInspector key={`${screen} ${JSON.stringify(path)}`} screen={screen} root={root} path={path} node={node} names={[...docs.keys()]} docs={docs} actions={customNames(docs.values())} commit={commit} onGroup={props.onGroup} platform={props.platform} />
      {isObject(document) && <MakeComponentSection key={`make ${screen} ${JSON.stringify(path)}`} screen={screen} document={document} path={path} node={node} onChange={onChange} />}
    </>
  );
}

/**
 * async を選んだとき、キャンバスでどの見た目を描くか（取得後・読み込み中・読み直し中・失敗）を選ぶ。選び方は画面ごとに覚え、
 * 保存する JSON には入れない（#1528。前はキャンバスの async の上の帯で選んでいた。#1625）。
 */
function AsyncStateSection({ screen, node }: { screen: string; node: JsonObject }): ReactElement | null {
  const chosen = useChosenStates(screen);
  if (typeof node.source !== "string") return null;
  const source = node.source;
  const current = chosen[source] ?? "content";
  return (
    <div style={section}>
      <div style={title}>
        <span>描く見た目</span>
        <span style={{ flex: 1 }} />
        <span style={muted}>{source} の取得</span>
      </div>
      <div role="radiogroup" aria-label="描く見た目" style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        {DATA_STATE_LABELS.map(([state, label]) => (
          <button
            key={state}
            type="button"
            role="radio"
            aria-checked={current === state}
            title={`${label}のときの見た目をキャンバスで見る`}
            onClick={() => chooseDataState(screen, source, state)}
            style={{ border: "1px solid #d0d7e2", borderRadius: 4, padding: "2px 8px", cursor: "pointer", color: current === state ? "#fff" : "#1f5ad6", background: current === state ? "#2b6cff" : "#fff" }}
          >
            {label}
          </button>
        ))}
      </div>
      <span style={muted}>キャンバスで見るだけの切り替えです。アプリには影響しません。</span>
    </div>
  );
}

function PartInspector({
  screen,
  root,
  path,
  node,
  names,
  docs,
  actions,
  commit,
  onGroup,
  platform,
}: {
  platform: Platform;
  screen: string;
  root: JsonObject & { type: string };
  path: Path;
  node: JsonObject & { type: string };
  names: string[];
  docs: Docs;
  actions: string[];
  commit(next: JsonObject | null, select?: Path, group?: string): void;
  onGroup(type: GroupType | "auto" | null): void;
}): ReactElement {
  const [tab, setTab] = useState<"design" | "prototype">(() => (navigationsOfNode(node).length > 0 ? "prototype" : "design"));
  const info = infoOf(node, node.type);
  const keys = isBuiltin(node.type) ? [...COMPONENT_PROPS[node.type], ...STYLE_PROPS] : [...STYLE_PROPS];
  const at = JSON.stringify(path);
  const action = (result: { root: JsonObject; path: Path } | null) => result && commit(result.root, result.path);
  return (
    <>
      <div role="tablist" style={{ display: "flex", gap: 14, padding: "10px 12px", borderBottom: "1px solid #eee", fontWeight: 600 }}>
        {(
          [
            ["design", "デザイン"],
            ["prototype", "タップしたとき"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            style={{ border: 0, background: "none", padding: 0, font: "inherit", color: tab === value ? "#1e1e1e" : "#999", cursor: "pointer" }}
          >
            {label}
          </button>
        ))}
      </div>
      <div style={section}>
        <div style={title}>
          <span style={muted}>{info?.icon ?? "◇"}</span>
          <span>{info?.label ?? node.type}</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="icon-button" style={icon} title="前へ" aria-label="前へ" disabled={nudgeUnit(root, path, -1) === null} onClick={() => action(nudgeUnit(root, path, -1))}>
            ↑
          </button>
          <button type="button" className="icon-button" style={icon} title="後ろへ" aria-label="後ろへ" disabled={nudgeUnit(root, path, 1) === null} onClick={() => action(nudgeUnit(root, path, 1))}>
            ↓
          </button>
          <button type="button" className="icon-button" style={icon} title="並べる枠で包む（Shift+A）" aria-label="並べる枠で包む" onClick={() => onGroup("auto")}>
            ⊞
          </button>
          <button type="button" className="icon-button" style={icon} title="複製（⌘D）" aria-label="複製" disabled={duplicateUnit(root, path) === null} onClick={() => action(duplicateUnit(root, path))}>
            ⧉
          </button>
          <button
            type="button"
            className="icon-button" style={icon}
            title="削除（Delete）"
            aria-label="削除"
            disabled={path.length === 0}
            onClick={() => {
              const removed = removeUnit(root, path);
              if (removed) commit(removed.root, removed.path);
            }}
          >
            🗑
          </button>
        </div>
      </div>
      {tab === "design" ? (
        <DesignPanel
          node={node}
          defaults={node.type === "button" ? standardButtonDefaults(isObject(node.props) ? node.props : {}, platform) : {}}
          onProps={(props, group) => commit(setProps(root, path, props), undefined, group === undefined ? undefined : `${group} ${at}`)}
          onNode={(next, group) => commit(updateAt(root, path, () => next), path, group === undefined ? undefined : `${group} ${at}`)}
          parent={parentOf(root, path)}
          onUnwrap={unwrapNode(root, path) === null ? undefined : () => onGroup(null)}
          detail={
            <>
              {!isBuiltin(node.type) && (
                <TypeInput
                  key={`type ${at}`}
                  value={node.type}
                  onChange={(type) =>
                    // type だけを書き換える（キーの順はそのまま）。
                    commit(
                      updateAt(root, path, (n) => {
                        const copy = copyObject(n);
                        put(copy, "type", type);
                        return copy;
                      }),
                      undefined,
                      `type ${at}`,
                    )
                  }
                />
              )}
              <PropsInput key={`props ${at}`} keys={keys} value={isObject(node.props) ? node.props : {}} onChange={(props) => commit(setProps(root, path, props), undefined, `props ${at}`)} />
              <JsonObjectInput
                key={`extra ${at}`}
                name="部品の中身（開発者向け）"
                value={extraOf(node)}
                onChange={(extra) => commit(setExtra(root, path, extra), undefined, `extra ${at}`)}
              />
            </>
          }
        />
      ) : (
        <div style={section}>
          <TapSteps key={`steps ${at}`} node={node} screens={names} docs={docs} actions={actions} onChange={(next, group) => commit(updateAt(root, path, () => next), undefined, group === undefined ? undefined : `${group} ${at}`)} />
          {node.type === "panel" && (
            <TapSteps
              key={`dismiss ${at}`}
              node={node}
              event="onDismiss"
              title="利用者が閉じたとき（上から順に）"
              empty="まだ何もしない。閉じると bind の置き場所に false を書いてから、ここの手順を実行する。"
              screens={names}
              docs={docs}
              actions={actions}
              onChange={(next, group) => commit(updateAt(root, path, () => next), undefined, group === undefined ? undefined : `${group} ${at}`)}
            />
          )}
          <NavigationFields key={`nav ${at}`} node={node} screens={names} onChange={(next, group) => commit(updateAt(root, path, () => next), undefined, group === undefined ? undefined : `${group} ${at}`)} />
          {/* 部品を使うノードには書けない（締め切りは部品の body の根に書く。仕様 1.1 節）。 */}
          {componentName(node.type) === null && (
            <ExpiryFields key={`expiry ${at}`} node={node} screens={names} docs={docs} actions={actions} onChange={(next, group) => commit(updateAt(root, path, () => next), undefined, group === undefined ? undefined : `${group} ${at}`)} />
          )}
        </div>
      )}
    </>
  );
}

/** カスタムコンポーネントの type の欄。打っている途中は手元に持ち、空・組み込みの名前は返さない。 */
function TypeInput({ value, onChange }: { value: string; onChange(type: string): void }): ReactElement {
  // 取り消し・やり直しで外から変わったときだけ表示を合わせる（打っている途中の空・組み込みの名前は残す）。
  const [text, setText] = useDraftText(value, (v) => v, (typed, v) => typed.trim() === v);
  const valid = text.trim().length > 0 && !isBuiltin(text.trim());
  return (
    <label style={{ display: "grid", gap: 4 }}>
      <span style={{ fontSize: 12, color: "#555" }}>アプリの部品の名前（開発者向け）</span>
      <input
        value={text}
        aria-invalid={!valid}
        onChange={(event) => {
          setText(event.target.value);
          const type = event.target.value.trim();
          if (type.length > 0 && !isBuiltin(type)) onChange(type);
        }}
      />
      {!valid && <span style={{ fontSize: 12, color: "#b00" }}>空・組み込みの名前にはできない</span>}
    </label>
  );
}

/** タップしたときの手順に並ばない遷移（onAppear など）。行き先・出し方を変え、外す。 */
function NavigationFields({
  node,
  screens,
  onChange,
}: {
  node: JsonObject & { type: string };
  screens: readonly string[];
  onChange(node: JsonObject, group?: string): void;
}): ReactElement {
  // タップしたとき（onTap）の手順に並ぶ遷移は TapSteps で扱う。ここはそれ以外（onAppear など・finally や if の中）の遷移だけ。
  const navigations = navigationsOfNode(node).filter((n) => !/^\/onTap(\/do)?(\/\d+)?$/.test(n.path));
  const apply = (next: Json | null, group?: string) => {
    if (isObject(next)) onChange(next, group);
  };
  if (navigations.length === 0) return <></>;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={title}>ほかの行き先</div>
      <datalist id="jsonui-screen-names">
        {screens.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {navigations.map((n) => (
        <div key={n.path} style={{ border: "1px solid #e6e6e6", borderRadius: 6, padding: 8, display: "grid", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 12, color: "#555" }}>{n.event === "onTap" ? "タップしたとき" : n.event}</span>
            <span style={{ flex: 1 }} />
            <button type="button" aria-label="この行き先を外す" onClick={() => apply(removeNavigations(node, [n.path]))}>
              ×
            </button>
          </div>
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <span style={{ fontSize: 12, color: "#555", whiteSpace: "nowrap" }}>画面へ移る</span>
            <input
              aria-label="移る先の画面"
              list="jsonui-screen-names"
              value={n.route}
              readOnly={!n.editable}
              title={n.editable ? undefined : "この行き先は開発する人が設定したので、ここでは変えられない"}
              placeholder="画面名"
              onChange={(event) => apply(setRoute(node, n.path, event.target.value), `route ${n.path}`)}
              style={{ flex: "1 1 0", width: 0, minWidth: 0, color: n.dynamic ? "#8a5a00" : undefined }}
            />
          </label>
          <select aria-label="出し方" value={n.presentation} onChange={(event) => apply(setPresentation(node, [n.path], presentationOf(event.target.value)))}>
            {PRESENTATIONS.map(([value, label]) => {
              // 結果を受け取る遷移は入れ替えにできない（戻る先の画面が残らない）。
              const blocked = value === "root" && waitsForResult(valueAtPointer(node, n.path));
              return (
                <option key={value} value={value} disabled={blocked} title={blocked ? ROOT_BLOCKED : undefined}>
                  {label}
                </option>
              );
            })}
          </select>
        </div>
      ))}
      {screens.length > 0 && navigations.some((n) => !n.dynamic && !screens.includes(n.route)) && (
        <span style={{ fontSize: 12, color: "#8a5a00" }}>キャンバスに無い画面の名前がある（矢印にならない）</span>
      )}
    </div>
  );
}

function EdgeInspector({ id, graph, docs, onChange, onSelect }: InspectorProps & { id: string }): ReactElement {
  const library = useContext(ComponentLibraryContext);
  const edge = graph.edges.find((e) => e.id === id);
  if (edge === undefined) return <div style={{ ...section, ...muted }}>この矢印はもう無い</div>;
  const document = docs.get(edge.source) ?? null;
  const matching = scanNavigations(document, library).navigations.filter((n) => n.route === edge.target && n.presentation === edge.presentation);
  const pointers = matching.map((n) => n.path);
  // コンポーネントの引数で渡した行き先（入口のバナーなど）は、付け替えられるが、出し方と消すはコンポーネントの側で決まる。
  // 出し方と消すは、矢印にまとめたうちの直接の遷移だけにする（全部が引数なら選べない）。
  const direct = matching.filter((n) => n.via !== "args").map((n) => n.path);
  const viaArgs = direct.length === 0;
  const mixed = !viaArgs && direct.length < matching.length;
  const origins = document === null ? [] : navigationOrigins(document, pointers);
  const others = [...docs.keys()].filter((name) => name !== edge.target).sort();
  return (
    <div style={section}>
      <div style={title}>
        <span style={{ color: BLUE }}>⤳</span> {edge.source} → {edge.target}
      </div>
      <span style={{ color: "#555" }}>
        {presentationLabel(edge.presentation) || "プッシュ"}・{edge.source} の {origins.length} か所から
      </span>
      {/* どの部品から移るか。押すとその部品を選ぶ（キャンバスでも選んだ枠が出る）。 */}
      <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 4, maxHeight: 160, overflow: "auto" }}>
        {origins.map((origin) => (
          <li key={origin.pointer}>
            {origin.path === null ? (
              <span style={muted} title={origin.pointer}>
                {origin.label}
              </span>
            ) : (
              <button
                type="button"
                title={`${origin.label}を選ぶ（${origin.pointer}）`}
                style={{ width: "100%", textAlign: "left", padding: "4px 6px" }}
                onClick={() => origin.path !== null && onSelect({ kind: "part", screen: edge.source, path: origin.path })}
              >
                {origin.label}
                {origin.event !== "" && <span style={{ color: "#777" }}>・{origin.event}</span>}
              </button>
            )}
          </li>
        ))}
      </ul>
      <label style={{ display: "grid", gap: 4 }}>
        <span style={{ color: "#555" }}>行き先を変える（{origins.length} か所まとめて）</span>
        <select
          aria-label="行き先を変える"
          value=""
          disabled={document === null || others.length === 0}
          onChange={(event) => {
            const to = event.target.value;
            const next = to === "" || document === null ? null : setRoutes(document, pointers, to);
            if (next === null) return;
            onChange(edge.source, next);
            onSelect({ kind: "edge", id: `${edge.source} ${to} ${edge.presentation}` });
          }}
          style={{ width: "100%" }}
        >
          <option value="">画面を選ぶ…</option>
          {others.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <PresentationPicker
        value={edge.presentation}
        disabled={viaArgs}
        onChange={(value) => {
          if (value === edge.presentation || document === null) return;
          const next = setPresentation(document, direct, value);
          if (next === null) return;
          onChange(edge.source, next);
          onSelect({ kind: "edge", id: `${edge.source} ${edge.target} ${value}` });
        }}
      />
      {viaArgs && <span style={muted}>◆ のコンポーネントの入口は、行き先だけを使う所ごとに変えられる。出し方はコンポーネントの中身で決まる。</span>}
      {mixed && <span style={muted}>出し方の変更と消すは、◆ のコンポーネントの入口を除いた {direct.length} か所にだけ効く。</span>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          style={{ color: "#b00" }}
          disabled={viaArgs}
          title={viaArgs ? "コンポーネントで作った入口の行き先は消せない（行き先を変えるか、入口のコンポーネントを消す）" : undefined}
          onClick={() => {
            const next = document === null ? null : removeNavigations(document, direct);
            if (next === null) return;
            onChange(edge.source, next);
            onSelect(null);
          }}
        >
          遷移を消す
        </button>
      </div>
    </div>
  );
}

function statusText(status: SaveStatus | null, hosted: boolean): { text: string; color: string } {
  if (!hosted) return EMBED !== null ? { text: "保存は埋め込んだ親のページでする", color: "#888" } : { text: "サーバに届かないので保存しない（書き出しで持ち出す）", color: "#8a5a00" };
  if (status === null) return { text: "保存済み", color: "#070" };
  switch (status.kind) {
    case "saved":
      return { text: "下書きに保存済み", color: "#070" };
    case "pending":
    case "saving":
      return { text: "保存中…", color: "#555" };
    case "failed":
      return { text: `保存できない: ${status.message}（次に変えたときにもう一度送る）`, color: "#b00" };
    case "conflict":
      return { text: "ほかで保存されたので、自動保存を止めた（読み込み直すと、ここでの変更は消える）", color: "#b00" };
    case "invalid":
      return { text: `壊れた所が ${status.count} 件あるので、保存を止めています（直すと保存します）`, color: "#8a5a00" };
  }
}

/** 画面を選んだときの欄。保存・公開の様子と、ドキュメントの body 以外のキー。 */
function ScreenInspector({ screen, document, docs, hosted, onTranslate, statusOf, savedHash, onDiscard, onRelease, onChange, onReload, onDeleteScreen, app, platform, editingLibrary }: InspectorProps & { screen: string; document: Json | null }): ReactElement {
  const status = statusText(statusOf(screen), hosted);
  const role = screenRole(screen, SCREEN_ROLES);
  const firstName = role?.kind === "launch" ? firstScreenOf(app.app) : null;
  const fields: JsonObject = {};
  if (isObject(document)) for (const key of Object.keys(document)) if (key !== "body") put(fields, key, document[key] as Json);
  return (
    <>
      <div style={section}>
        <div style={title}>
          <span style={muted}>▢</span> {screenLabel(screen, document)}
          {screenLabel(screen, document) !== screen && <span style={{ ...muted, fontWeight: 400, fontSize: 11 }}> {screen}</span>}
        </div>
        <span style={{ color: status.color }}>{status.text}</span>
        {statusOf(screen)?.kind === "conflict" && (
          <button type="button" onClick={onReload} style={{ justifySelf: "start" }}>
            読み込み直す
          </button>
        )}
      </div>
      {/* 一番外の枠（画面か、直している店の共通のコンポーネント）を選んだら、タグ・アーカイブ（#1726）。 */}
      <OrganizeSection kind={editingLibrary === undefined ? "screen" : "library"} name={editingLibrary ?? screen} takenNames={new Set(docs.keys())} />
      {role !== null && <ScreenRolePanel role={role} document={document} first={firstName === null ? null : { name: firstName, document: docs.get(firstName) ?? null }} platform={platform} />}
      {hosted && <Publishing key={screen} screen={screen} labelOf={(name) => screenLabel(name, docs.get(name))} savedHash={savedHash(screen)} document={document} onDiscard={() => onDiscard(screen)} onRelease={() => onRelease(screen)} />}
      {hosted && isObject(document) && onTranslate !== undefined && <LocalePanel key={`locale ${screen}`} screen={screen} document={document} onTranslate={() => onTranslate(screen)} />}
      {/* 起動画面は帯なしで全体に重ねるので、上の帯の欄は出さない。 */}
      {isObject(document) && role?.kind !== "launch" && <ScreenBarPanel key={`bar ${screen}`} screen={screen} document={document} screens={[...docs.keys()]} docs={docs} actions={customNames(docs.values())} onChange={onChange} />}
      {/* 画面の JSON の欄と手書きのテストは開発者・AI が使う物。運営の人は書かなくても公開できる（公開の窓が裏で確かめる）ので畳む。 */}
      {isObject(document) && (
        <details style={{ padding: "10px 12px", borderBottom: "1px solid #eee" }}>
          <summary style={{ cursor: "pointer", color: "#555", fontSize: 12 }}>開発者向け（画面の JSON・テスト）</summary>
          <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
            <JsonObjectInput
              key={`fields ${screen}`}
              name="画面のキー（version・state・data・actions。JSON）"
              value={fields}
              onChange={(next) => {
                const updated = withDocumentFields(document, next);
                if (updated !== null) onChange(screen, updated, `${screen} document`);
              }}
            />
            <ScreenTestPanel key={`tests ${screen}`} screen={screen} document={document} hosted={hosted} />
          </div>
        </details>
      )}
      {onDeleteScreen !== undefined && (
        <div style={section}>
          <button type="button" onClick={() => onDeleteScreen(screen)} style={{ justifySelf: "start", color: "#b3261e" }}>
            画面を削除…
          </button>
        </div>
      )}
    </>
  );
}

/** 下書きと公開中の様子を、印（ハッシュ）を出さずに言う。 */
function publishState(draft: string | null, published: string | null): string {
  if (published === null) return "まだ一度も公開していません。";
  if (draft === null || draft === published) return "公開中のものと同じです。";
  return "公開中のものから変えた所があります（まだアプリには出ていません）。";
}

/** 公開・巻き戻し・配信の URL・プレビュー用トークン。公開するのは保存済みの下書き（送る前の変更があれば、保存を待つ）。 */
function Publishing({ screen, labelOf, savedHash, document, onDiscard, onRelease }: { screen: string; labelOf(name: string): string; savedHash: string | null; document: Json | null; onDiscard(): Promise<string | null>; onRelease(): void }): ReactElement {
  const library = useContext(ComponentLibraryContext);
  const [detail, setDetail] = useState<HostingScreenDetail | null>(null);
  /** 今公開中の画面（まだ公開していない画面へ移る入口を知らせるのに使う）。取れなければ null（知らせない）。 */
  const [publishedSet, setPublishedSet] = useState<ReadonlySet<string> | null>(null);
  /** 配信にある画面（下書きだけのものを含む）。 */
  const [knownSet, setKnownSet] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [preview, setPreview] = useState<{ token: string; expiresAt: string } | null>(null);
  // 取りに行った順番。古い応答が後から届いても、新しい状態を上書きしない。
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++sequence.current;
    const [got, list] = await Promise.all([client.get(screen), client.list()]);
    if (mine !== sequence.current) return;
    setPublishedSet(list.ok ? new Set(list.value.screens.filter((s) => s.publishedHash !== null).map((s) => s.name)) : null);
    if (list.ok) setKnownSet(new Set(list.value.screens.map((s) => s.name)));
    if (got.ok) setDetail(got.value);
    else if (got.status === 404) setDetail(null);
    else setMessage(`画面の状態を取れない: ${got.message}`);
  }, [screen]);
  useLoad(() => {
    setDetail(null);
    setMessage(null);
    setPreview(null);
    void refresh();
  }, [refresh]);
  // まとめて公開の窓で公開したら取り直す（公開した行き先の知らせを消す）。
  useWindowEvent(PUBLISHED_EVENT, () => void refresh());
  // 保存が進んだら、下書きのハッシュを取り直す。
  useLoad(() => {
    if (savedHash !== null && detail !== null && savedHash !== detail.draftHash) void refresh();
  }, [savedHash]);

  const run = async (label: string, action: () => Promise<{ ok: true } | { ok: false; message: string }>) => {
    setBusy(true);
    setMessage(`${label}中…`);
    const result = await action();
    await refresh();
    setMessage(result.ok ? `${label}しました` : `${label}できない: ${result.message}`);
    setBusy(false);
  };
  const discard = async () => {
    setBusy(true);
    setMessage(null);
    const problem = await onDiscard();
    await refresh();
    setMessage(problem ?? "公開中のものに戻しました（⌘Z で取り消せます）");
    setBusy(false);
  };
  const published = detail?.publishedHash ?? null;
  const publicUrl = `${location.origin}/v1/screens/${screen}`;
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => setMessage("コピーしました"),
      (e: unknown) => setMessage(`コピーできない: ${e instanceof Error ? e.message : String(e)}`),
    );
  const canPublish = !busy && savedHash !== null && savedHash !== published;
  const unpublished = useMemo(
    () => (publishedSet === null ? [] : unpublishedTargets([{ name: screen, draft: document }], new Set([...publishedSet, screen]), knownSet, library)),
    [publishedSet, knownSet, screen, document, library],
  );
  return (
    <div style={section}>
      <div style={title}>公開</div>
      <span style={{ color: "#555" }}>
        {publishState(savedHash ?? detail?.draftHash ?? null, published)}
      </span>
      {canPublish && unpublished.length > 0 && (
        <ul aria-label="まだ公開していない画面へ移る入口" style={{ margin: 0, paddingLeft: 18, color: "#b3261e", display: "grid", gap: 2 }}>
          {unpublished.map((target) => (
            <li key={`${target.route} ${target.origin}`}>{unpublishedText(target, "single", labelOf)}</li>
          ))}
        </ul>
      )}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          disabled={!canPublish}
          title={savedHash === null ? "保存が終わるまで待つ" : "この画面だけを選んで公開の窓を開く。確かめてから公開する"}
          onClick={onRelease}
          data-variant="primary"
          style={canPublish ? { background: BLUE, color: "#fff", border: `1px solid ${BLUE}`, borderRadius: 6, padding: "4px 12px", fontWeight: 600 } : undefined}
        >
          この画面を公開…
        </button>
        {/* 保存できない形の下書き（savedHash が null）も、破棄して公開中のものに戻せる。 */}
        {published !== null && savedHash !== published && <DiscardButton label="この画面" disabled={busy} onDiscard={discard} />}
        <button type="button" disabled={detail === null} onClick={() => setShowHistory((shown) => !shown)}>
          履歴
        </button>
      </div>
      <RolloutPanel client={client} screen={screen} rollout={detail?.rollout ?? null} published={published} savedHash={savedHash} busy={busy} run={run} />
      {message && <span style={{ color: message.includes("できない") || message.includes("取れない") ? "#b00" : "#555" }}>{message}</span>}
      <details>
        <summary style={{ cursor: "pointer", color: "#555", fontSize: 12 }}>開発者向け（配信の URL など）</summary>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
        <button type="button" disabled={busy || published === null} onClick={() => void copy(publicUrl)} title={publicUrl}>
          配信 URL をコピー
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void client.issuePreviewToken().then((r) => {
              setBusy(false);
              if (r.ok) setPreview(r.value);
              else setMessage(`プレビュー用トークンを出せない: ${r.message}`);
            });
          }}
        >
          プレビュー用トークン
        </button>
        </div>
      {preview && (
        <span style={{ color: "#555", wordBreak: "break-all" }}>
          下書きは <code>{`${publicUrl}?channel=draft`}</code> を <code>Authorization: Bearer …</code> で読む（{new Date(preview.expiresAt).toLocaleString()} まで）{" "}
          <button type="button" onClick={() => void copy(preview.token)}>
            トークンをコピー
          </button>
        </span>
      )}
      </details>
      {showHistory && detail !== null && (
        <ul style={{ margin: 0, paddingLeft: 16, maxHeight: 200, overflow: "auto", color: "#555" }}>
          {detail.history.map((event, i) => (
            <li key={i}>
              {new Date(event.at).toLocaleString()} {event.kind === "draft" ? "下書きを保存" : event.kind === "publish" ? "公開" : "前の版に戻した"} {event.actor}{" "}
              {event.kind !== "draft" && event.hash !== published && (
                <button type="button" disabled={busy} onClick={() => void run("巻き戻し", () => client.rollback(screen, event.hash))}>
                  この版に戻す
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// 埋め込み（embed.ts）の受け渡しの配管。親の窓と postMessage で話す。
import { useEffect, useRef } from "react";
import type { AppDraft } from "./AppPanel.tsx";
import { appToOpen, CHANGED, META, PICK, PICKED, READY, SELECTED, TOKEN, TOKEN_GET, readPickReply, readTokenReply, type PickKind, docsFrom, outboundStep, embedConfig, embedSelection, readInbound, screensOf, type EmbedApp, type EmbedConfig, type EmbedInbound, type EmbedOutbound, type EmbedSelection } from "./embed.ts";
import { record, startHistory, type History } from "./history.ts";
import { askParent, windowChannel } from "./embed-channel.ts";
import { bearerFetch, cachedToken } from "./hosting-fetch.ts";
import type { Fetch } from "./hosting-client.ts";
import { embedOrganizeSource, type OrganizeSource } from "./organize-source.ts";
import type { Docs, Selection } from "./workspace.ts";
import type { JsonObject } from "./json.ts";
import type { ThemeDraft } from "./ThemePanel.tsx";
import { NO_ROLES, type ScreenRoles } from "./screen-roles.ts";
import { useWindowEvent } from "./window-events.ts";
import { useLoad } from "./load.ts";

/** 開いたページの埋め込みの設定（埋め込みでない・ブラウザの外なら null）。 */
export const EMBED: EmbedConfig | null = typeof window === "undefined" ? null : embedConfig(window.location.href);

/** 埋め込み先のアプリが名前で特別に使う画面（起動画面など。#1709）。埋め込みでなければ無し。 */
export const SCREEN_ROLES: ScreenRoles = EMBED?.roles ?? NO_ROLES;

/** 埋め込みで、親が画面の組を持つ（配信の管理 API を持たない）とき。保存は親がする。 */
export const EMBED_LOCAL = EMBED !== null && !EMBED.hosting;

/** 埋め込みで親が画面の組を持つとき、整理の情報（#999）を預ける親の窓（#1638）。それ以外は null（配信のエディタは配信に置く）。 */
export const EMBED_ORGANIZE: OrganizeSource | null = EMBED === null || EMBED.hosting ? null : embedOrganizeSource(EMBED, windowChannel(EMBED, [META]));

/** 親のトークンを覚える時間（親のトークンは短い間で切れるので、切れる前に頼み直す）。 */
const TOKEN_TTL_MS = 30_000;

/** 選び手を待つ時間（人が選ぶので長め）。 */
const PICK_TIMEOUT_MS = 15 * 60_000;

/**
 * 親の窓の選び手（店の写真・商品・コレクション）で選ぶ。親が持たない種類・埋め込みでないなら null（欄に「選ぶ」を出さない）。
 * 選ばなかった・時間切れなら null を返す。
 */
export function pickerFor(kind: PickKind): (() => Promise<string | null>) | null {
  const config = EMBED;
  if (config === null || !config.pick.has(kind)) return null;
  return async () => {
    const channel = windowChannel(config, [PICKED]);
    const id = ++pickSequence;
    const { value } = await askParent(channel, { type: PICK, kind }, id, (origin, data) => readPickReply(config, origin, data), PICK_TIMEOUT_MS, (late) => ({ id: late, value: null }));
    // 選び手は親の窓に出るので、閉じてもキー操作は親に残る。エディタに戻して、続けて ⌘Z などが効くようにする。
    window.focus();
    return value;
  };
}
let pickSequence = 0;

/**
 * 管理 API を呼ぶ fetch。親が管理 API を持つ埋め込み（#1640）では、親から受けたトークンを付ける。それ以外はブラウザの fetch そのまま。
 */
export const hostingFetch: Fetch =
  EMBED !== null && EMBED.hosting
    ? (() => {
        const config = EMBED;
        const channel = windowChannel(config, [TOKEN]);
        let next = 0;
        const ask = async () => (await askParent(channel, { type: TOKEN_GET }, ++next, (origin, data) => readTokenReply(config, origin, data), 10_000, (id) => ({ id, token: null }))).token;
        return bearerFetch((input, init) => fetch(input, init), cachedToken(ask, TOKEN_TTL_MS));
      })()
    : (input, init) => fetch(input, init);

/**
 * 埋め込みのとき、親から来た画面の組・骨格・テーマを onSet に渡し（first は最初の 1 回か）、どれかが人の手で変わったら親へ送る。
 * 選んでいる画面と部品（selection）が変わったら親へ知らせる。
 * 親から最初の組が来るまでは送らない（見本の画面で親の画面を上書きしない）。親から受けた組と同じ値は送り返さない。config が null なら何もしない。
 * 親が管理 API を持つ埋め込み（config.hosting）では、配信から読み込みが済んだら（connected）親を待たずに送る。
 */
export function useEmbedBridge(
  config: EmbedConfig | null,
  docs: Docs,
  app: EmbedApp | null,
  theme: JsonObject | null,
  selection: EmbedSelection,
  onSet: (message: EmbedInbound, first: boolean) => void,
  connected = false,
): void {
  // 親と今そろっている組（親から最後に受けたか、最後に送った値。JSON の文字列。同じ値なら送らない）。
  const fromParent = useRef<string | null>(null);
  // 受けたがまだ描かれていない組の文字列（その間に前の組のまま描かれた分を親へ送らない）。
  const applying = useRef<string | null>(null);
  const embedded = config !== null && window.parent !== window;

  useWindowEvent(
    "message",
    (event) => {
      if (config === null || event.source !== window.parent) return;
      const message = readInbound(config, event.origin, event.data);
      if (message === null) return;
      // 親が管理 API を持つ埋め込みでは、組はエディタが読み込んだものが始まり（親から来た組は直しとして積む）。
      const first = fromParent.current === null && !config.hosting;
      // 骨格・テーマを送ってこなかった（undefined）ときは今のまま描かれるので、比べる値には今の値を入れる。
      fromParent.current = JSON.stringify({
        screens: message.screens,
        app: message.app === undefined ? app : message.app,
        theme: message.theme === undefined ? theme : message.theme,
      });
      applying.current = fromParent.current;
      onSet(message, first);
    },
    { enabled: embedded },
  );
  // 受け手を付けた後に、受けられると親へ知らせる（上の受け手の effect が先に走る）。
  useTellParent(config, READY_TEXT);

  const docsText = JSON.stringify({ screens: screensOf(docs), app, theme });
  // 組が変わったら送る。effect のままにする（#1730）：組を変える所（編集・取り消し・やり直し・取り込み・親から受けた組）が多く、
  // どれも履歴の関数の中で新しい組が決まるので、変える所ごとに送ると送り忘れが出る（自動保存の saver.update と同じ）。
  // 親と今そろっている値（fromParent）と比べて、受けた組をそのまま送り返さない。
  useEffect(() => {
    if (config === null || window.parent === window) return;
    if (fromParent.current === null) {
      // 親が管理 API を持つ埋め込みでは、読み込みが済んだら（connected）エディタの組を最初に送る。
      if (!config.hosting || !connected) return;
      fromParent.current = "";
    }
    const step = outboundStep(docsText, fromParent.current, applying.current);
    applying.current = step.applying;
    if (!step.send) return;
    // 送った値は親も持つ。覚えておかないと、受けた値に戻す変更（A→B→A）が親へ届かない。
    fromParent.current = step.shared;
    tellParent(config, { type: CHANGED, ...(JSON.parse(docsText) as { screens: Record<string, never>; app: EmbedApp | null; theme: JsonObject | null }) });
  }, [config, docsText, connected]);

  // 選びが変わったら知らせる（選びを変える所も多いので、知らせの中身が変わったときに 1 回送る）。
  useTellParent(config, JSON.stringify({ type: SELECTED, ...selection } satisfies EmbedOutbound));
}

/** 受けられると親へ知らせる ready の知らせ。 */
export const READY_TEXT = JSON.stringify({ type: READY } satisfies EmbedOutbound);

/** 埋め込みなら、親の窓へ message を送る（親の origin に限る）。 */
function tellParent(config: EmbedConfig | null, message: EmbedOutbound): void {
  if (config === null || window.parent === window) return;
  window.parent.postMessage(message, config.parentOrigin);
}

/**
 * 親の窓へ送る知らせ（EmbedOutbound の JSON の文字列）を、中身が変わるたびに 1 回送る。埋め込みでなければ何もしない。
 * 親の窓は外の仕組みなので effect に置くが、知らせを送る effect はここ（と組の CHANGED）だけにする（#1730）。
 */
export function useTellParent(config: EmbedConfig | null, messageText: string): void {
  useEffect(() => {
    tellParent(config, JSON.parse(messageText) as EmbedOutbound);
  }, [config, messageText]);
}

/**
 * エディタの作業場（画面の組の履歴・選び・アプリの骨格・テーマ）を親と受け渡す。埋め込みでなければ何もしない。
 * 親から来た最初の組を履歴の始まりにし（取り消しで見本の画面に戻らない）、その後の差し替えは取り消しの段に積む。
 */
export function useEmbedWorkspace(
  docs: Docs,
  selection: Selection,
  setHistory: (update: (prev: History<Docs>) => History<Docs>) => void,
  setSelection: (selection: Selection) => void,
  appDraft: AppDraft,
  themeDraft: ThemeDraft,
  connected = false,
  /** 親から来た組の画面（配信につないだ埋め込みで、親が足した画面を保存の対象にする。#1715）。 */
  onScreens?: (screens: Docs) => void,
): void {
  const app = appDraft.name !== null && appDraft.app !== null ? { name: appDraft.name, document: appDraft.app } : null;
  useEmbedBridge(EMBED, docs, app, themeDraft.theme, embedSelection(selection), (message, first) => {
    const screens = docsFrom(message.screens);
    if (connected) onScreens?.(screens);
    setHistory((prev) => (first ? startHistory(screens) : record(prev, screens)));
    if (message.focus !== null) setSelection({ kind: "screen", screen: message.focus });
    if (message.app !== undefined) appDraft.load(message.app?.name ?? null, message.app?.document ?? null);
    if (message.theme !== undefined) themeDraft.load(message.theme);
  }, connected);
  // 配信につないだ埋め込みは親がアプリを送らないので、アプリが 1 つならこちらで開く（起動画面の見え方が最初の画面を描けるように）。
  const toOpen = appToOpen(EMBED, appDraft.status.kind, appDraft.name, appDraft.names);
  const open = appDraft.open;
  useLoad(() => {
    if (toOpen !== null) open(toOpen);
  }, [toOpen, open]);
}

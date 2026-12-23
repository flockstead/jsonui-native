// 画面の簡易表示（ScreenPreview.tsx）の枠まわり（端末の上下の帯・スクロールの箱・はみ出しの知らせ・下に寄せる一覧・遷移の取っ手）。1 ファイル 1,000 行の決まりのために分けた。

import { useEffect, useLayoutEffect, useRef, useState, type RefObject, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { LOOKS, type PartAttributes, type Platform } from "./preview-style.ts";
import { endLink, startLink } from "./dnd.ts";
import type { Path } from "./tree.ts";

/**
 * 下から並べる縦の list（`anchor: "bottom"`。14.1 節）。端末と同じく、項目が枠に収まれば上から並べ、はみ出すときは
 * 末尾の項目が枠の下端に付くように描く（はみ出した上の分を切る）。項目の並びの高さを測って決める（枠の寄せ方で並びの高さは変わらない）。
 */
export function BottomAnchoredList({ gap, frame, mark, children, ...rest }: { gap: number; frame: CSSProperties; mark: ReactNode; children: ReactNode } & PartAttributes): ReactElement {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  // 描いた後の高さを測って描き直すので layout effect のまま（#1730。測るのは 2 つの要素の組で、ref 1 つのコールバックに収まらない）。
  useLayoutEffect(() => {
    const box = outer.current;
    const content = inner.current;
    if (box === null || content === null) return;
    const measure = () => setOverflows(content.offsetHeight > box.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={outer} {...rest} style={{ display: "flex", flexDirection: "column", justifyContent: overflows ? "flex-end" : "flex-start", ...frame }}>
      <div ref={inner} style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap, flexShrink: 0 }}>
        {children}
      </div>
      {mark}
    </div>
  );
}

/** 端末の上の帯（時刻・電波・電池）。中身は飾りで、アプリが描くものではない。 */
export function StatusBar({ platform }: { platform: Platform }): ReactElement {
  const ios = platform === "ios";
  return (
    <div
      aria-hidden
      style={{
        height: LOOKS[platform].statusBarHeight,
        flexShrink: 0,
        display: "flex",
        alignItems: ios ? "flex-end" : "center",
        justifyContent: "space-between",
        padding: ios ? "0 30px 8px 36px" : "0 16px",
        fontSize: ios ? 16 : 13,
        fontWeight: ios ? 600 : 500,
        boxSizing: "border-box",
      }}
    >
      <span>9:41</span>
      <span style={{ display: "flex", gap: 5, alignItems: "center" }}>
        <span style={{ width: 17, height: 10, background: "linear-gradient(to right, currentColor 0 22%, transparent 22% 26%, currentColor 26% 48%, transparent 48% 52%, currentColor 52% 74%, transparent 74% 78%, currentColor 78%)", clipPath: "polygon(0 70%, 100% 0, 100% 100%, 0 100%)" }} />
        <span style={{ width: ios ? 25 : 10, height: ios ? 12 : 15, border: ios ? "1px solid currentColor" : 0, borderRadius: ios ? 3 : 2, padding: ios ? 1 : 0, boxSizing: "border-box", background: ios ? undefined : "currentColor", opacity: ios ? 0.9 : 1 }}>
          {ios && <span style={{ display: "block", width: "80%", height: "100%", background: "currentColor", borderRadius: 1.5 }} />}
        </span>
      </span>
    </div>
  );
}

/** 端末の下の帯（iOS のホームインジケータ・Android のジェスチャーのナビゲーションバー）。 */
export function BottomBar({ platform }: { platform: Platform }): ReactElement {
  const ios = platform === "ios";
  return (
    <div aria-hidden style={{ height: LOOKS[platform].bottomBarHeight, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ width: ios ? 134 : 108, height: ios ? 5 : 4, borderRadius: 3, background: "currentColor", opacity: ios ? 1 : 0.55, marginTop: ios ? 8 : 0 }} />
    </div>
  );
}

/**
 * `scroll` の切る箱。端末と同じく、スクロールの向きにはホイール・トラックパッドで動かせる（画面の下に足した部品を見られる）。
 * 交わる向きは切るだけ（13 節）。スクロールバーは端末と同じく出さない（中身が枠の端で切れて見えるのが手がかり）。
 * キャンバスはホイールで拡大・縮小するので、動かせる分があり、スクロールの向きに回したときだけキャンバスへ渡さない。
 * Ctrl・⌘ を押したホイール（トラックパッドのピンチを含む）は、いつもキャンバスの拡大・縮小にする。
 */
export function ScrollPort({ horizontal, items, children }: { horizontal: boolean; items: CSSProperties["alignItems"]; children: ReactNode }): ReactElement {
  const port = useRef<HTMLDivElement>(null);
  // ホイールの受け手は horizontal が変わったら付け直す。ref のコールバックでは付け直す時を選べないので effect のまま（#1730）。
  useEffect(() => {
    const element = port.current;
    if (element === null) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      // Shift を押した縦のホイールは、ブラウザが横のスクロールにする。
      const along = horizontal ? Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey : !event.shiftKey && Math.abs(event.deltaY) >= Math.abs(event.deltaX);
      const room = horizontal ? element.scrollWidth - element.clientWidth : element.scrollHeight - element.clientHeight;
      // キャンバス（React Flow）は外の要素でホイールを受けるので、ここで止めると、ブラウザがこの箱をスクロールする。
      if (along && room > 0) event.stopPropagation();
    };
    element.addEventListener("wheel", onWheel, { passive: true });
    return () => element.removeEventListener("wheel", onWheel);
  }, [horizontal]);
  return (
    <div
      ref={port}
      data-scroll-port=""
      style={{
        flex: "1 1 auto",
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: horizontal ? "row" : "column",
        alignItems: items,
        overflowX: horizontal ? "auto" : "hidden",
        overflowY: horizontal ? "hidden" : "auto",
        // 端まで動かしても、外へ回さない（外の scroll・キャンバスが続けて動かない）。交わる向きは外へ回す。
        ...(horizontal ? { overscrollBehaviorX: "contain" } : { overscrollBehaviorY: "contain" }),
        scrollbarWidth: "none",
      }}
    >
      {children}
    </div>
  );
}

/**
 * 根が画面の下にはみ出しているか（スクロールしない根に、画面の高さを超えて部品を置いたとき）。
 * 中身が変わるたびと、大きさが変わったとき（画像の読み込みなど）に測る。
 */
export function useOverflowsBottom(area: RefObject<HTMLDivElement | null>, version: unknown): boolean {
  const [over, setOver] = useState(false);
  // 中身（version）が変わるたびに測り直すので layout effect のまま（#1730）。
  useLayoutEffect(() => {
    const element = area.current;
    if (element === null) return;
    const measure = () => setOver(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of Array.from(element.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [area, version]);
  return over;
}

/**
 * 根が画面の下にはみ出しているときに、安全な領域の下の端に出す注意。端末でも下は切れて見えないことと、
 * スクロールにすれば見られることを伝える。`onWrap` を渡すと、根をスクロールで包むボタンを付ける。
 * 部品を置く判定の邪魔をしないよう、ボタンのほかは押しても下に通す。
 */
export function OverflowNotice({ onWrap }: { onWrap?: () => void }): ReactElement {
  // 高さ 0 の箱を安全な領域のすぐ下に置き、その上へ重ねる（並びの高さを変えない）。
  return (
    <div style={{ position: "relative", height: 0, flexShrink: 0 }}>
      <OverflowNoticeBody onWrap={onWrap} />
    </div>
  );
}

function OverflowNoticeBody({ onWrap }: { onWrap?: () => void }): ReactElement {
  return (
    <div
      data-overflow-notice=""
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", justifyContent: "center", padding: "24px 8px 8px", background: "linear-gradient(to bottom, transparent, rgba(0,0,0,.18))", pointerEvents: "none", font: "12px/1.4 var(--ui-font, system-ui, sans-serif)", zIndex: 3 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 8, background: "#1f1f1f", color: "#fff", boxShadow: "0 2px 6px rgba(0,0,0,.25)" }}>
        <span>画面の下にはみ出しています（端末でも見えません）</span>
        {onWrap !== undefined && (
          <button
            type="button"
            className="nodrag nopan"
            title="画面の下の方もスクロールで見られるようにする"
            onClick={(event) => {
              event.stopPropagation();
              onWrap();
            }}
            style={{ pointerEvents: "auto", border: 0, borderRadius: 6, padding: "3px 8px", background: "#0d99ff", color: "#fff", font: "inherit", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
          >
            スクロールにする
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * 選んでいる部品の右に出す「＋」。つかんでほかの画面の枠に落とすと、その画面へ移る遷移を足す（Figma のプロトタイプの線と同じ）。
 * 部品の中に置くと角丸の切り抜き（overflow: hidden）で隠れるので、画面の上に重ねて、部品の位置を測って置く。
 */
export function LinkHandle({
  container,
  path,
  screen,
  version,
  platform,
}: {
  container: RefObject<HTMLDivElement | null>;
  path: Path;
  screen: string;
  /** 変わったら測り直す（画面の中身）。 */
  version: unknown;
  platform: Platform;
}): ReactElement | null {
  const key = JSON.stringify(path);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  // 中の scroll を動かしたら測り直す（scroll イベントは泡立たないので、捕まえる側で受ける）。
  const [scrolled, setScrolled] = useState(0);
  // 受ける要素は呼ぶ側の ref（container）で、この部品の ref ではないので effect のまま（#1730）。
  useEffect(() => {
    const root = container.current;
    if (root === null) return;
    const on = () => setScrolled((n) => n + 1);
    root.addEventListener("scroll", on, { capture: true, passive: true });
    return () => root.removeEventListener("scroll", on, { capture: true });
  }, [container]);
  // 選んだ部品の位置を、描いた後に測って印を置くので layout effect のまま（#1730）。
  useLayoutEffect(() => {
    const root = container.current;
    const target = root === null ? undefined : Array.from(root.querySelectorAll<HTMLElement>("[data-path]")).find((element) => element.dataset.path === key);
    if (root === null || target === undefined) {
      setPoint(null);
      return;
    }
    // キャンバスの拡大・縮小（transform）に左右されないよう、offset で測る。
    let x = 0;
    let y = 0;
    let element: Element | null = target;
    while (element instanceof HTMLElement && element !== root) {
      x += element.offsetLeft;
      y += element.offsetTop;
      element = element.offsetParent;
    }
    // offset はスクロールした分を含まないので、間の scroll の動いた分を引く。
    for (let scroller = target.parentElement; scroller !== null && scroller !== root; scroller = scroller.parentElement) {
      x -= scroller.scrollLeft;
      y -= scroller.scrollTop;
    }
    setPoint(element === root ? { x: x + target.offsetWidth, y: y + target.offsetHeight / 2 } : null);
  }, [container, key, version, platform, scrolled]);
  if (point === null) return null;
  return (
    <div
      className="link-handle"
      draggable
      title="ドラッグしてほかの画面の枠に落とすと、タップしたときにその画面へ移る"
      aria-label="タップしたときの行き先をつなぐ"
      onClick={(event) => event.stopPropagation()}
      onDragStart={(event) => {
        event.stopPropagation();
        startLink(event, { screen, path });
      }}
      onDragEnd={endLink}
      style={{
        position: "absolute",
        left: Math.min(point.x, (container.current?.offsetWidth ?? point.x) - 10) - 9,
        top: Math.max(12, Math.min(point.y, (container.current?.offsetHeight ?? point.y) - 12)) - 9,
        width: 18,
        height: 18,
        borderRadius: "50%",
        background: "#2b6cff",
        color: "#fff",
        border: "2px solid #fff",
        boxShadow: "0 1px 3px rgba(0,0,0,.3)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        font: "bold 14px/1 system-ui, sans-serif",
        cursor: "grab",
        zIndex: 2,
      }}
    >
      +
    </div>
  );
}

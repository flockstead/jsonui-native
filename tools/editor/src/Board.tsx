// キャンバス: 白い無限の面に画面の枠を並べ、画面どうしの遷移（navigate）を矢印で見せる。編集もこの上で行う。
// 枠の中の部品は押して選び、つかんで動かし、部品の一覧から落として足す（Figma のフレームと同じ）。枠は名前の帯をつかんで動かす。
// 画面と矢印の判定は board.ts・workspace.ts（React に触れない）に置き、ここは React Flow に渡すだけにする。
// 選んだボタンの「＋」を別の枠へ落とすか、枠の右の点から別の枠へ線を引くと、遷移を足す（線では、元の画面のどの部品に付けるかを選ぶ）。矢印を押すと、右の欄で出し方を変える・消す。
// 遷移は JSON の navigate だけに持ち、矢印は毎回そこから作る。

import { screenTitle } from "./component-labels.ts";
import "@xyflow/react/dist/style.css";
import {
  Background,
  ControlButton,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node as FlowNode,
  type NodeProps,
} from "@xyflow/react";
import { memo, useContext, useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactElement } from "react";
import { revealShift, FRAME_HEIGHT, FRAME_WIDTH, GAP_X, layoutScreens, PRESENTATIONS, presentationLabel, scanNavigations, type BoardGraph, type Point, type Presentation } from "./board.ts";
import { activeLink, isLinkDrag, isPartDrag, LINK_END, LINK_START, nearestFrame, OUTSIDE_HINT, previewTarget, readDrag, readLink, targetIn, type DropHint, type LinkPayload, type OutsideHint } from "./dnd.ts";
import type { Json } from "./json.ts";
import { addNavigation, setRoutes, tapTargets } from "./navigation.ts";
import { pageOf, pagesOf } from "./pages.ts";
import { partInfo } from "./catalog.ts";
import { CANVAS_COLORS, type Platform } from "./preview-style.ts";
import { ComponentLibraryContext, ScreenPreview, type CanvasLook } from "./ScreenPreview.tsx";
import { canWrapRootInScroll, wrapRootInScroll } from "./group.ts";
import { inlineText, withInlineText } from "./inline-text.ts";
import { InlineTextEditor, inlineBox, type InlineBox } from "./InlineTextEditor.tsx";
import { rootOf, samePath, withRoot, type Drop, type Path } from "./tree.ts";
import type { DragPayload, Selection } from "./workspace.ts";
import type { ScreenRole } from "./screen-roles.ts";
import { useWindowEvent } from "./window-events.ts";
import { useChanged } from "./draft-text.ts";

/** 枠の上の名前の帯の高さ。矢印を枠の真ん中に付けるのに使う。 */
const HEADER_HEIGHT = 30;
const BLUE = "#0d99ff";

export interface BoardScreenView {
  name: string;
  document: Json | null;
  /** その場で編集できるか（下書きがあり、画面として読める）。 */
  editable: boolean;
  /** アプリが名前で特別に使う画面なら、その役目（起動画面など。#1709）。 */
  role?: ScreenRole | null;
}

interface FrameData extends Record<string, unknown> {
  screen: BoardScreenView;
  /** この枠が選ばれているか。 */
  selected: boolean;
  /** この枠の中で選んでいる部品。 */
  part: Path | null;
  connectable: boolean;
  platform: Platform;
  /** 描く見た目とテーマの色。 */
  canvas: CanvasLook;
  /** この枠の中で一緒に選んでいる部品。 */
  others: readonly Path[];
  onSelect(selection: Selection, additive?: boolean): void;
  onDrop(payload: DragPayload, screen: string, drop: Drop): void;
  onLink(link: LinkPayload, target: string): void;
  /** 画面のドキュメントを書き換える（はみ出した根をスクロールで包む）。 */
  onChange(name: string, document: Json): void;
}

type ScreenNode = FlowNode<FrameData, "screen">;

const NONE: readonly Path[] = [];

/** 枠の外で部品を持っているときの印を、どこかの枠に出しているか（枠の中へ入ったら消すため）。 */
let outsideShown = false;

/** 枠の外の印を出す・消す（hint が null なら全部の枠で消す）。 */
let lastOutside = "";

function showOutside(detail: OutsideHint | null): void {
  if (detail === null && !outsideShown) return;
  // 同じ印なら送らない（dragover は 1 秒に何十回も来る。枠を描き直さない）。
  const key = JSON.stringify(detail);
  if (key === lastOutside) return;
  lastOutside = key;
  outsideShown = detail !== null && detail.hint !== null;
  window.dispatchEvent(new CustomEvent<OutsideHint | null>(OUTSIDE_HINT, { detail }));
}

const ScreenFrame = memo(function ScreenFrame({ data }: NodeProps<ScreenNode>): ReactElement {
  const { screen, selected, part, others, connectable, platform, canvas, onSelect, onDrop, onLink, onChange } = data;
  const [hint, setHint] = useState<DropHint | null>(null);
  // その場で直している文字（ダブルクリックした文字・ボタン）。
  const [editingText, setEditingText] = useState<{ path: Path; value: string; box: InlineBox } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const editText = (path: Path, element: HTMLElement): boolean => {
    const document = screen.document;
    const frame = frameRef.current;
    const text = document === null ? null : inlineText(document, path);
    if (text === null || frame === null) return false;
    onSelect({ kind: "part", screen: screen.name, path });
    setEditingText({ path, value: text.value, box: inlineBox(element, frame, FRAME_WIDTH) });
    return true;
  };
  // 部品の「＋」を持って、この枠の上にいるか（落とせる枠を光らせる）。
  const [linkOver, setLinkOver] = useState(false);
  // 枠の外で部品を持っているとき、いちばん近い枠がこの枠なら印を出す（ほかの枠なら消す）。
  useWindowEvent(OUTSIDE_HINT, (event) => {
    const detail = (event as CustomEvent<OutsideHint | null>).detail;
    setHint(detail !== null && detail.screen === screen.name ? detail.hint : null);
  });
  // 枠の外で放したとき（dragleave が来ないことがある）も光を消す。
  useWindowEvent(LINK_END, () => setLinkOver(false));
  // 「＋」は枠のどこに落としてもよい（名前の帯・中身）。中身の部品の置き場所の判定より先に受ける。
  const linkTarget = {
    onDragOverCapture: (event: DragEvent) => {
      if (!isLinkDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      // つかんだ部品の画面・ほかのタブから来た「＋」は落とせない（光らせない）。
      const link = activeLink();
      const accepts = link !== null && link.screen !== screen.name;
      event.dataTransfer.dropEffect = accepts ? "link" : "none";
      if (accepts !== linkOver) setLinkOver(accepts);
    },
    onDragLeave: (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setLinkOver(false);
    },
    onDropCapture: (event: DragEvent) => {
      if (!isLinkDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      setLinkOver(false);
      const link = readLink(event);
      if (link !== null && link.screen !== screen.name) onLink(link, screen.name);
    },
  };
  const found = screen.document === null ? null : rootOf(screen.document);
  const root = found?.node ?? null;
  // 根が画面の下にはみ出したとき、根を縦の scroll で包む（包めない根ならボタンを出さない）。包んだ形はタップしたときに作る。
  // 部品のパスは 1 段ずれるので、選びは画面に戻す。
  const document = screen.document;
  const wrapInScroll =
    found === null || document === null || !canWrapRootInScroll(found.node)
      ? undefined
      : () => {
          const wrapped = wrapRootInScroll(found.node);
          if (wrapped === null) return;
          onChange(screen.name, withRoot(document, found.form, wrapped));
          onSelect({ kind: "screen", screen: screen.name });
        };

  const onDragOver = (event: DragEvent) => {
    if (!screen.editable || root === null || !isPartDrag(event)) return;
    // 枠の外の印を消す（この枠に出ていたら、下で今の印を出し直す）。
    const hadOutside = outsideShown;
    showOutside(null);
    const target = previewTarget(root, event, screen.name);
    if (target === null) {
      if (hint !== null) setHint(null);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const next = target.hint;
    if (next === null) {
      if (hint !== null) setHint(null);
    } else if (hadOutside || hint === null || !samePath(hint.path, next.path) || hint.edge !== next.edge) setHint(next);
  };

  return (
    <div style={{ width: FRAME_WIDTH }} {...linkTarget}>
      <div
        className="frame-header"
        onClick={() => onSelect({ kind: "screen", screen: screen.name })}
        title="つかんで枠を動かす。押すと画面を選ぶ"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          height: HEADER_HEIGHT,
          padding: "0 2px",
          boxSizing: "border-box",
          font: "500 14px var(--ui-font)",
          color: selected ? BLUE : "#666",
          cursor: "grab",
        }}
      >
        <span title={screen.name}>{screenTitle(screen.document) ?? screen.name}</span>
        {screen.role != null && (
          <span title={screen.role.note} style={{ fontSize: 11, padding: "1px 6px", borderRadius: 8, background: "#e8f0fe", color: "#1a4fb4", whiteSpace: "nowrap" }}>
            {screen.role.label}
          </span>
        )}
        {!screen.editable && <span style={{ color: "#b00", fontSize: 12 }}>{screen.document === null ? "下書きが無い" : "画面として読めない"}</span>}
      </div>
      <div
        ref={frameRef}
        className="nodrag nopan"
        data-frame={screen.name}
        onClick={() => onSelect({ kind: "screen", screen: screen.name })}
        onDragOver={onDragOver}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setHint(null);
        }}
        onDrop={(event) => {
          setHint(null);
          if (!screen.editable || root === null) return;
          const payload = readDrag(event);
          const target = previewTarget(root, event, screen.name);
          event.preventDefault();
          event.stopPropagation();
          if (payload !== null && target !== null) onDrop(payload, screen.name, target.target);
        }}
        style={{
          position: "relative",
          width: FRAME_WIDTH,
          height: FRAME_HEIGHT,
          overflow: "hidden",
          background: CANVAS_COLORS[canvas.scheme][platform].background,
          borderRadius: 2,
          boxShadow: "0 1px 3px rgba(0,0,0,.15)",
          outline: linkOver ? `3px solid ${BLUE}` : selected ? `2px solid ${BLUE}` : undefined,
        }}
      >
        {screen.editable ? (
          <ScreenPreview
            document={screen.document}
            bare={screen.role?.kind === "launch"}
            selected={part}
            others={others}
            onSelect={(path, additive) => onSelect({ kind: "part", screen: screen.name, path }, additive)}
            hint={hint}
            dragScreen={screen.name}
            platform={platform}
            canvas={canvas}
            onWrapInScroll={wrapInScroll}
            onEditText={editText}
          />
        ) : (
          <div style={{ pointerEvents: "none" }}>
            <ScreenPreview document={screen.document} bare={screen.role?.kind === "launch"} platform={platform} canvas={canvas} />
          </div>
        )}
        {editingText !== null && (
          <InlineTextEditor
            key={JSON.stringify(editingText.path)}
            box={editingText.box}
            initial={editingText.value}
            onDone={(value) => {
              const path = editingText.path;
              setEditingText(null);
              const document = screen.document;
              const next = value === null || document === null ? null : withInlineText(document, path, value);
              if (next !== null) onChange(screen.name, next);
            }}
          />
        )}
      </div>
      <Handle type="target" position={Position.Left} isConnectable={connectable} style={{ top: HEADER_HEIGHT + FRAME_HEIGHT / 2, ...handle }} />
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={connectable && screen.editable}
        title="ドラッグして行き先の画面へつなぐと、タップしたときに移るようにする"
        style={{ top: HEADER_HEIGHT + FRAME_HEIGHT / 2, ...handle, ...(connectable && screen.editable ? { background: BLUE } : {}) }}
      />
    </div>
  );
});

const nodeTypes = { screen: ScreenFrame };

/** 線を引きやすいよう、つなぐ点を大きくする。 */
const handle = { width: 14, height: 14 } as const;

const panel = {
  position: "absolute",
  top: 12,
  right: 12,
  zIndex: 10,
  width: 340,
  maxHeight: "70%",
  overflow: "auto",
  background: "#fff",
  border: "1px solid #ddd",
  borderRadius: 8,
  boxShadow: "0 4px 16px rgba(0,0,0,.15)",
  padding: 12,
  font: "13px var(--ui-font)",
} as const;

export interface BoardProps {
  screens: readonly BoardScreenView[];
  graph: BoardGraph;
  /** 保存済みの枠の位置（無い画面は並べる）。 */
  positions: ReadonlyMap<string, Point>;
  /** 線を引けるか（画面の一覧がサーバにあるとき）。 */
  connectable: boolean;
  selection: Selection;
  /** additive は Shift を押しながら部品を押したか。 */
  onSelect(selection: Selection, additive?: boolean): void;
  /** 部品を落としたとき。 */
  onDrop(payload: DragPayload, screen: string, drop: Drop): void;
  /** 部品の「＋」を、行き先の画面（target）の枠に落としたとき。 */
  onLink(link: LinkPayload, target: string): void;
  /** 画面のドキュメントを書き換えたとき（遷移を足す）。 */
  onChange(name: string, document: Json): void;
  /** 枠を動かし終えたとき。`all` は全部の枠の今の位置、`moved` は動かした枠。 */
  onMoved(all: Array<{ name: string; point: Point }>, moved: Array<{ name: string; point: Point }>): void;
  /** この画面へ寄せる（左の一覧でタップしたとき）。seq が変わるたびに 1 回。 */
  focus: { name: string; path?: Path; seq: number } | null;
  /** 出すページ（pages.ts）。ほかのページの画面と、ほかのページへの矢印は隠す。null なら全部出す。 */
  page: string | null;
  /** 隠す画面（アーカイブした画面。#1170）。その画面への矢印・その画面からの矢印も隠す。 */
  hidden: ReadonlySet<string>;
  /** どちらのプラットフォームの見た目で描くか。 */
  platform: Platform;
  /** 描く見た目（ライト・ダーク）とテーマの色。同じ値なら同じオブジェクトを渡す（変わると全部の枠を描き直す）。 */
  canvas: CanvasLook;
}

/** 部品がキャンバスに見えていなければ、倍率はそのままで見える所へ動かす（見えていれば動かさない）。 */
function revealPart(flow: ReturnType<typeof useReactFlow>, screen: string, path: Path, retry = true): void {
  const pane = document.querySelector(".react-flow");
  const part = document.querySelector(`.react-flow__node[data-id="${CSS.escape(screen)}"] [data-path='${JSON.stringify(path)}']`);
  if (pane === null) return;
  if (part === null) {
    // 見えていない画面は React Flow が DOM に出さないので、先に画面へ寄せ、描かれてから部品を探す。
    if (retry) void flow.fitView({ nodes: [{ id: screen }], duration: 300, padding: 0.2, maxZoom: 1 }).then(() => requestAnimationFrame(() => revealPart(flow, screen, path, false)));
    return;
  }
  const frame = part.closest(".react-flow__node") as Element;
  const { x, y, zoom } = flow.getViewport();
  // 画面の中のスクロールで隠れていれば、先に中を送る（ページごと動く scrollIntoView は使わない）。
  for (let el = part.parentElement; el !== null && el !== frame; el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el);
    const outer = el.getBoundingClientRect();
    const inner = part.getBoundingClientRect();
    if (/auto|scroll/.test(overflowY) && (inner.top < outer.top || inner.bottom > outer.bottom)) el.scrollTop += (inner.top - outer.top) / zoom - 16;
    if (/auto|scroll/.test(overflowX) && (inner.left < outer.left || inner.right > outer.right)) el.scrollLeft += (inner.left - outer.left) / zoom - 16;
  }
  const { dx, dy } = revealShift(pane.getBoundingClientRect(), frame.getBoundingClientRect(), part.getBoundingClientRect());
  if (dx === 0 && dy === 0) return;
  void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 300 });
}

export function Board(props: BoardProps): ReactElement {
  const { screens, graph, connectable, onChange } = props;
  const [connecting, setConnecting] = useState<{ source: string; target: string } | null>(null);
  useWindowEvent("keydown", (event) => {
    if (event.key === "Escape") setConnecting(null);
  });
  const documentOf = (name: string) => screens.find((screen) => screen.name === name)?.document ?? null;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", background: "#f0f0f0" }}>
      <LinkLine />
      {connecting !== null && (
        <ConnectPanel
          key={`${connecting.source} ${connecting.target}`}
          source={connecting.source}
          target={connecting.target}
          document={documentOf(connecting.source)}
          onCancel={() => setConnecting(null)}
          onConnect={(path, presentation) => {
            const document = documentOf(connecting.source);
            const next = document === null ? null : addNavigation(document, path, connecting.target, presentation);
            if (next !== null) onChange(connecting.source, next);
            setConnecting(null);
          }}
        />
      )}
      <Canvas {...props} graph={graph} connectable={connectable} onConnect={(source, target) => setConnecting({ source, target })} />
    </div>
  );
}

/** 部品の「＋」をつかんでいる間、つかんだ所から指している所まで線を引く（状態をここに閉じ、キャンバスを描き直さない）。 */
function LinkLine(): ReactElement | null {
  const [line, setLine] = useState<{ from: Point; to: Point } | null>(null);
  // 「＋」の dragstart は React が受けて伝わりを止めるので、dnd.ts が送る知らせで始める。つかんだ所は線の from に持つ。
  useWindowEvent(LINK_START, () => {
    const link = activeLink();
    setLine(link === null ? null : { from: link.from, to: link.from });
  });
  useWindowEvent("dragover", (event) => setLine((now) => (now === null ? null : { from: now.from, to: { x: event.clientX, y: event.clientY } })), { capture: true });
  useWindowEvent(LINK_END, () => setLine(null));
  useWindowEvent("drop", () => setLine(null), { capture: true });
  if (line === null) return null;
  return (
    <svg aria-hidden style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", pointerEvents: "none", zIndex: 20 }}>
      <line x1={line.from.x} y1={line.from.y} x2={line.to.x} y2={line.to.y} stroke={BLUE} strokeWidth={2} />
      <circle cx={line.to.x} cy={line.to.y} r={4} fill={BLUE} />
    </svg>
  );
}

function Canvas({
  screens,
  graph,
  positions,
  connectable,
  selection,
  onSelect,
  onDrop,
  onLink,
  onChange,
  onMoved,
  onConnect,
  focus,
  page,
  hidden: hiddenScreens,
  platform,
  canvas,
}: BoardProps & { onConnect(source: string, target: string): void }): ReactElement {
  const flow = useReactFlow();
  // ほかのページの画面と、アーカイブして隠した画面は出さない。
  const hide = (name: string) => (page !== null && pageOf(name) !== page) || hiddenScreens.has(name);
  // 中身・選択・関数が変わらない枠は、前と同じ data を渡す（memo した枠を描き直さない。1 画面を打っている間、ほかの画面は描き直さない）。
  const cache = useRef(new Map<string, FrameData>());
  const frameData = (screen: BoardScreenView): FrameData => {
    const next: FrameData = {
      screen,
      selected: selection !== null && selection.kind === "screen" && selection.screen === screen.name,
      part: selection !== null && selection.kind === "part" && selection.screen === screen.name ? selection.path : null,
      others: selection !== null && selection.kind === "part" && selection.screen === screen.name ? (selection.others ?? NONE) : NONE,
      connectable,
      platform,
      canvas,
      onSelect,
      onDrop,
      onLink,
      onChange,
    };
    const previous = cache.current.get(screen.name);
    const same =
      previous !== undefined &&
      previous.screen.document === next.screen.document &&
      previous.screen.editable === next.screen.editable &&
      previous.selected === next.selected &&
      previous.part === next.part &&
      previous.others === next.others &&
      previous.connectable === next.connectable &&
      previous.platform === next.platform &&
      previous.canvas === next.canvas &&
      previous.onSelect === next.onSelect &&
      previous.onDrop === next.onDrop &&
      previous.onLink === next.onLink &&
      previous.onChange === next.onChange;
    if (same) return previous;
    cache.current.set(screen.name, next);
    return next;
  };
  // 枠の位置は最初に一度だけ決め、あとは React Flow が持つ（動かすたびに並べ直さない）。
  // 位置の決まっていない画面は、ページごとに遷移の流れに沿って並べる（ほかのページの画面は隠れているので、重なってもよい）。
  const [initialNodes] = useState<ScreenNode[]>(() => {
    const layout = new Map<string, Point>();
    for (const p of pagesOf(screens.map((screen) => screen.name))) for (const [name, point] of layoutScreens(p.screens, positions, graph.edges)) layout.set(name, point);
    return screens.map((screen) => ({
      id: screen.name,
      type: "screen" as const,
      position: layout.get(screen.name) ?? { x: 0, y: 0 },
      dragHandle: ".frame-header",
      hidden: hide(screen.name),
      data: frameData(screen),
    }));
  });
  const [nodes, setNodes, onNodesChange] = useNodesState<ScreenNode>(initialNodes);

  // 中身・選択が変わったら枠の data を差し替える。新しい画面は、今の枠の右か、まとめて届いたら流れに沿って置く。
  // 枠の位置は React Flow の state（ドラッグで動く）なので、導かずに、変わったときだけ描くときに合わせる。
  if (useChanged([screens, selection, connectable, platform, canvas, onSelect, onDrop, onLink, onChange, page, hiddenScreens, positions, graph.edges])) {
    setNodes((current) => {
      const known = new Set(current.map((node) => node.id));
      // 新しい画面は、同じページの枠の右に置く（ページは画面名で決まる）。
      const placeOf = (name: string) => {
        const same = current.filter((node) => pageOf(node.id) === pageOf(name));
        return {
          right: same.reduce((max, node) => Math.max(max, node.position.x + FRAME_WIDTH + GAP_X), 0),
          top: same.reduce((min, node) => Math.min(min, node.position.y), Infinity),
        };
      };
      const added = new Map<string, number>();
      const byName = new Map(screens.map((screen) => [screen.name, screen]));
      const next = current
        .filter((node) => byName.has(node.id))
        .map((node) => {
          const data = frameData(byName.get(node.id) as BoardScreenView);
          const hidden = hide(node.id);
          return data === node.data && hidden === (node.hidden ?? false) ? node : { ...node, data, hidden };
        });
      const fresh = screens.filter((screen) => !known.has(screen.name));
      // 1 枚だけ足したら同じページの枠の右に。まとめて届いたら（埋め込みで親から画面が届いたときなど）、
      // 保存した位置か、遷移の流れに沿ってページごとに並べる（今ある枠の下から）。
      const layout = new Map<string, Point>();
      if (fresh.length > 1 || fresh.some((screen) => positions.has(screen.name))) {
        const placed = new Map<string, Point>([...positions, ...current.map((node) => [node.id, node.position] as const)]);
        const names = [...current.map((node) => node.id), ...fresh.map((screen) => screen.name)];
        for (const p of pagesOf(names)) for (const [name, point] of layoutScreens(p.screens, placed, graph.edges)) layout.set(name, point);
      }
      for (const screen of fresh) {
        const { right, top } = placeOf(screen.name);
        const shift = added.get(pageOf(screen.name)) ?? 0;
        added.set(pageOf(screen.name), shift + 1);
        next.push({
          id: screen.name,
          type: "screen",
          position: layout.get(screen.name) ?? { x: right + shift * (FRAME_WIDTH + GAP_X), y: Number.isFinite(top) ? top : 0 },
          dragHandle: ".frame-header",
          hidden: hide(screen.name),
          data: frameData(screen),
        });
      }
      return next;
    });
  }

  // ページを変えたら、そのページの画面が全部見えるように寄せる（隠した枠は寄せる先に入らない）。
  // effect のままにする（#1730）：寄せるのは新しいページの枠を描いて React Flow が測った後で、ページを変える操作（App）の中では枠がまだ無い。
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    // fitView は、出したばかりの枠が測られるのを待ってから寄せる。
    void flow.fitView({ padding: 0.1, maxZoom: 1 });
  }, [page]);

  // 足した・選んだ画面へ寄せる。上と同じく枠を描いた後でないと寄せられないので effect のまま（#1730）。
  useEffect(() => {
    if (focus === null) return;
    // 足したばかりの画面は、枠が測られてから寄せる。
    const { path } = focus;
    if (path !== undefined) {
      const timer = setTimeout(() => revealPart(flow, focus.name, path), 50);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => void flow.fitView({ nodes: [{ id: focus.name }], duration: 300, padding: 0.2, maxZoom: 1 }), 50);
    return () => clearTimeout(timer);
  }, [focus]);

  // 矢印の先を別の画面へ引っ張ったら、その矢印にまとめた遷移（同じ画面の組・同じ出し方）の行き先を全部付け替える。
  const library = useContext(ComponentLibraryContext);
  const retarget = (id: string, to: string | undefined) => {
    const edge = graph.edges.find((e) => e.id === id);
    if (edge === undefined || to === undefined || to === edge.target || to === edge.source) return;
    const document = screens.find((screen) => screen.name === edge.source)?.document ?? null;
    const pointers = scanNavigations(document, library).navigations.filter((n) => n.route === edge.target && n.presentation === edge.presentation).map((n) => n.path);
    const next = document === null ? null : setRoutes(document, pointers, to);
    if (next === null) return;
    onChange(edge.source, next);
    onSelect({ kind: "edge", id: `${edge.source} ${to} ${edge.presentation}` });
  };
  const selectedEdge = selection !== null && selection.kind === "edge" ? selection.id : null;
  const edges: Edge[] = useMemo(
    () =>
      graph.edges.map((edge) => ({
        id: edge.id,
        // 選んだ矢印の先（行き先の側）だけを引っ張って、別の画面へ付け替えられる。元の側は遷移を持つ画面なので動かさない。
        // 同じ画面へ入る矢印の先は重なるので、選んだ矢印だけを取っ手にし、上に描く。
        reconnectable: connectable && edge.id === selectedEdge ? ("target" as const) : false,
        className: connectable && edge.id === selectedEdge ? "retarget" : undefined,
        zIndex: edge.id === selectedEdge ? 1 : 0,
        hidden: hide(edge.source) || hide(edge.target),
        source: edge.source,
        target: edge.target,
        label: [presentationLabel(edge.presentation), edge.count > 1 ? `×${edge.count}` : ""].filter(Boolean).join(" ") || undefined,
        style: {
          stroke: edge.id === selectedEdge ? "#e8590c" : BLUE,
          strokeWidth: edge.id === selectedEdge ? 4 : 2,
          strokeDasharray: edge.presentation === "modal" || edge.presentation === "sheet" ? "6 4" : edge.presentation === "root" ? "2 4" : undefined,
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: edge.id === selectedEdge ? "#e8590c" : BLUE },
        // 押しやすいよう、当たりの幅を太くする。
        interactionWidth: 24,
      })),
    [graph, selectedEdge, page, hiddenScreens, connectable],
  );

  // 落とした・やめたら、枠の外の印を消す。
  useWindowEvent("dragend", () => showOutside(null));
  useWindowEvent("drop", () => showOutside(null));

  // 画面の枠の外（空いたキャンバス）に部品を落としたときは、いちばん近い画面の、いちばん近い所に入れる（落とせない所を無くす）。
  const outside = (event: DragEvent): { screen: string; target: Drop; hint: DropHint | null } | null => {
    if (!isPartDrag(event) || isLinkDrag(event)) return null;
    if (event.target instanceof Element && event.target.closest("[data-frame], .react-flow__controls, .react-flow__minimap") !== null) return null;
    // 枠の名前の帯に落としたときも、その画面の外として扱う（いちばん近い所＝画面の先頭あたりに入る）。
    const editable = (name: string) => screens.some((s) => s.name === name && s.editable);
    const near = nearestFrame(window.document, event.clientX, event.clientY, editable);
    if (near === null) return null;
    const screen = screens.find((s) => s.name === near.screen);
    const found = screen === undefined || !screen.editable || screen.document === null ? null : rootOf(screen.document);
    if (found === null) return null;
    const result = targetIn(found.node, near.frame, near.x, near.y, null, near.screen);
    return result === null ? null : { screen: near.screen, target: result.target, hint: result.hint };
  };

  return (
    <div
      style={{ width: "100%", height: "100%" }}
      onDragOver={(event) => {
        const found = outside(event);
        if (found === null) return showOutside(null);
        event.preventDefault();
        event.dataTransfer.dropEffect = event.dataTransfer.effectAllowed === "copy" ? "copy" : "move";
        showOutside({ screen: found.screen, hint: found.hint });
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) showOutside(null);
      }}
      onDrop={(event) => {
        const found = outside(event);
        showOutside(null);
        if (found === null) return;
        event.preventDefault();
        const payload = readDrag(event);
        if (payload !== null) onDrop(payload, found.screen, found.target);
      }}
    >
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onNodeDragStop={(_event, _node, moved) => {
        const point = (node: { id: string; position: Point }) => ({ name: node.id, point: node.position });
        const movedIds = new Set(moved.map((node) => node.id));
        // 隠れた（ほかのページの）枠は送らない。位置の決まっていない枠は、読み込むたびにページごとに並べ直す。
        onMoved([...nodes.filter((node) => !movedIds.has(node.id) && node.hidden !== true).map(point), ...moved.map(point)], moved.map(point));
      }}
      nodesConnectable={connectable}
      onConnect={(connection: Connection) => {
        if (connection.source !== connection.target) onConnect(connection.source, connection.target);
      }}
      onReconnect={(edge, connection) => retarget(edge.id, connection.target ?? undefined)}
      onReconnectEnd={(event, edge, _handle, state) => {
        // 行き先の点でなく枠の上で放したときも、その枠へ付け替える。
        if (state.isValid === true) return;
        const point = "changedTouches" in event ? event.changedTouches[0] : event;
        if (point === undefined) return;
        const element = window.document.elementFromPoint(point.clientX, point.clientY)?.closest(".react-flow__node");
        retarget(edge.id, element instanceof HTMLElement ? element.dataset.id : undefined);
      }}
      onConnectEnd={(event, state) => {
        // 行き先の点でなく枠の上で放したときも、その枠につなぐ（点は小さいので）。
        if (state.isValid === true || !("fromNode" in state) || state.fromNode === null) return;
        const point = "changedTouches" in event ? event.changedTouches[0] : event;
        if (point === undefined) return;
        const element = window.document.elementFromPoint(point.clientX, point.clientY)?.closest(".react-flow__node");
        const target = element instanceof HTMLElement ? element.dataset.id : undefined;
        if (target !== undefined && target !== state.fromNode.id) onConnect(state.fromNode.id, target);
      }}
      // Backspace・Delete は選んだ部品を消すのに使う（枠や矢印は消さない）。
      deleteKeyCode={null}
      // 枠を押して React Flow の選択にしない（選択は作業画面が持つ）。
      elementsSelectable={false}
      onEdgeClick={(_event, edge) => onSelect({ kind: "edge", id: edge.id })}
      onPaneClick={() => onSelect(null)}
      minZoom={0.05}
      maxZoom={2}
      fitView
      fitViewOptions={{ padding: 0.1, maxZoom: 1 }}
      onlyRenderVisibleElements
    >
      <Panel position="top-right">
        <button
          type="button"
          style={{ whiteSpace: "nowrap" }}
          title="画面を、矢印の流れに沿って上から下へ並べ直す（枝分かれは右へ）。並べた位置は覚える"
          onClick={() => {
            const shown = nodes.filter((node) => node.hidden !== true).map((node) => node.id);
            const layout = new Map<string, Point>();
            for (const p of pagesOf(shown)) for (const [name, point] of layoutScreens(p.screens, new Map(), graph.edges)) layout.set(name, point);
            setNodes((current) => current.map((node) => (layout.has(node.id) ? { ...node, position: layout.get(node.id) as Point } : node)));
            const all = [...layout].map(([name, point]) => ({ name, point }));
            onMoved(all, all);
            window.requestAnimationFrame(() => void flow.fitView({ padding: 0.1, maxZoom: 1 }));
          }}
        >
          流れで並べ直す
        </button>
      </Panel>
      <Background color="#d6d6d6" gap={16} />
      {/* 既定のボタンの説明は英語なので、同じ働きのボタンを日本語の説明で置く。 */}
      <Controls showInteractive={false} showZoom={false} showFitView={false} position="bottom-right">
        <ControlButton title="大きくする" aria-label="大きくする" onClick={() => void flow.zoomIn()}>
          ＋
        </ControlButton>
        <ControlButton title="小さくする" aria-label="小さくする" onClick={() => void flow.zoomOut()}>
          －
        </ControlButton>
        <ControlButton title="全部の画面が見えるようにする" aria-label="全部の画面が見えるようにする" onClick={() => void flow.fitView({ padding: 0.1 })}>
          ⤢
        </ControlButton>
      </Controls>
    </ReactFlow>
    </div>
  );
}

/** 線を引いたあと、元の画面のどの部品を押したら移るかと、出し方を選ぶ。 */
function ConnectPanel({
  source,
  target,
  document,
  onCancel,
  onConnect,
}: {
  source: string;
  target: string;
  document: Json | null;
  onCancel(): void;
  onConnect(path: Path, presentation: Presentation): void;
}): ReactElement {
  const targets = document === null ? [] : tapTargets(document);
  // 選んだ部品はパスで覚える（読み直して行が増えても、別の部品にならない）。
  const [chosenPath, setChosenPath] = useState<string | null>(null);
  const chosen = Math.max(0, targets.findIndex((t) => JSON.stringify(t.path) === chosenPath));
  const [presentation, setPresentationValue] = useState<Presentation>("push");
  const choice = targets[chosen];
  return (
    <div style={panel} role="dialog" aria-label="タップしたときの行き先を足す">
      <b>
        {source} → {target} へ移るようにする
      </b>
      {targets.length === 0 ? (
        <p style={{ color: "#b00" }}>{source} に押せる部品（ボタンなど）が無いので、つなげません。</p>
      ) : (
        <>
          <p style={{ margin: "8px 0 4px", color: "#555" }}>タップしたら移る部品</p>
          <div role="radiogroup" style={{ display: "grid", gap: 2, maxHeight: 260, overflow: "auto" }}>
            {targets.map((t, i) => (
              <label key={JSON.stringify(t.path)} style={{ display: "flex", gap: 6, alignItems: "center", padding: "2px 4px", borderRadius: 4, background: i === chosen ? "#e5f4ff" : undefined }}>
                <input type="radio" name="tap-target" checked={i === chosen} onChange={() => setChosenPath(JSON.stringify(t.path))} />
                <b style={{ fontWeight: 600 }}>{partInfo(t.type)?.label ?? t.type}</b>
                <span style={{ color: "#666", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.label}</span>
                {t.navigations > 0 && <span style={{ marginLeft: "auto", color: "#888", fontSize: 11 }}>行き先 {t.navigations}</span>}
              </label>
            ))}
          </div>
          <PresentationPicker value={presentation} onChange={setPresentationValue} />
        </>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
        <button type="button" onClick={onCancel}>
          やめる
        </button>
        <button type="button" disabled={choice === undefined} onClick={() => choice && onConnect(choice.path, presentation)}>
          つなぐ
        </button>
      </div>
    </div>
  );
}

export function PresentationPicker({ value, disabled = false, onChange }: { value: Presentation; disabled?: boolean; onChange(value: Presentation): void }): ReactElement {
  const name = useId();
  return (
    <div role="radiogroup" aria-label="出し方" style={{ display: "flex", gap: 12, marginTop: 8, flexWrap: "wrap" }}>
      {PRESENTATIONS.map(([v, label]) => (
        <label key={v}>
          <input type="radio" name={name} checked={value === v} disabled={disabled} onChange={() => onChange(v)} /> {label}
        </label>
      ))}
    </div>
  );
}

// 左の欄（Figma の左のパネル）。「レイヤー」は上にページの一覧、下に今のページの画面と選んだ画面の部品の木、「部品」は足せる部品の一覧。
// 木の中の並べ替えと、部品の一覧から木・キャンバスの画面へのドラッグは、ブラウザの標準のドラッグで行う。

import { useContext, useState, type CSSProperties, type DragEvent, type ReactElement } from "react";
import { BOX_PART, infoOf } from "./box.ts";
import { COMPONENT_PURPLE, COMPONENT_PREFIX, componentName } from "./components.ts";
import { componentIcon, componentLabel, screenLabel, screenTitle, shopComponents, slotLabel } from "./component-labels.ts";
import { ComponentLibraryInfoContext } from "./component-library-load.ts";
import { searchTemplates, TEMPLATE_PREFIX } from "./templates.ts";
import { isBuiltin, partInfo, PART_GROUPS, searchParts, type PartInfo } from "./catalog.ts";
import { isPartDrag, readDrag, rowRatio, startDrag } from "./dnd.ts";
import type { Json } from "./json.ts";
import { navigationsOfNode } from "./navigation.ts";
import { ComponentUsage } from "./ComponentUsage.tsx";
import { LayerFilter, TagChips } from "./OrganizeSection.tsx";
import { useOrganizeContext } from "./organize-state.ts";
import type { ArchivedScreens } from "./archived-screens.ts";
import { componentUsage, DEFAULT_FILTER, matches } from "./organize.ts";
import type { Page } from "./pages.ts";
import { dropTarget, nodeAt, nodeSlotsOf, rootOf, samePath, treeRows, zoneOf, type Drop, type Path, type Zone } from "./tree.ts";
import { selectedPaths, type DragPayload, type SaveStatus, type Selection } from "./workspace.ts";
import { showPopoverOnMount } from "./dom-refs.ts";

const BLUE = "#0d99ff";
const muted: CSSProperties = { color: "#888" };
const sectionTitle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 600, margin: "4px 0 6px" };

export interface LeftPanelProps {
  /** ページの一覧（pages.ts）。 */
  pages: readonly Page[];
  /** 今のページ。 */
  page: string | null;
  /** ページをタップしたとき。 */
  onPage(name: string): void;
  screens: ReadonlyArray<{ name: string; document: Json | null; status: SaveStatus | null }>;
  selection: Selection;
  onSelect(selection: Selection, additive?: boolean): void;
  /** 画面をキャンバスの真ん中に寄せる。path があれば、その部品が見えていないときだけ見える所へ動かす。 */
  onFocus(name: string, path?: Path): void;
  onDrop(payload: DragPayload, screen: string, drop: Drop): void;
  /** 部品の一覧をタップしたとき（選んでいる所に足す）。 */
  onAdd(type: string): void;
  /** 新しい画面を作る。作れないときはその理由を返す。 */
  onCreateScreen?(name: string): Promise<string | null>;
  /** 新しい画面の名前の候補。 */
  suggestName?: string;
  /** 画面を消す（確かめの窓を開く）。サーバに保存していないときは無い。 */
  onDeleteScreen?(name: string): void;
  /** 店の共通のコンポーネントの名前（使われ方を出すのに使う）。 */
  libraryComponents?: Iterable<string>;
  /** アーカイブした画面（#1170。出しているときは薄く描き、隠すときはレイヤーに出さない）。サーバに保存していないときは無い。 */
  archived?: Pick<ArchivedScreens, "archived" | "hidden" | "count" | "show" | "setShow">;
}

export function LeftPanel(props: LeftPanelProps): ReactElement {
  const [tab, setTab] = useState<"layers" | "assets">("layers");
  return (
    <div className="side-panel" style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, background: "#fff", borderRight: "1px solid #e6e6e6" }}>
      <div role="tablist" style={{ display: "flex", gap: 14, padding: "10px 12px", borderBottom: "1px solid #eee", fontWeight: 600 }}>
        {(
          [
            ["layers", "レイヤー"],
            ["assets", "部品"],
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
      {tab === "layers" ? (
        <Layers {...props} />
      ) : (
        <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
          <Assets onAdd={props.onAdd} />
        </div>
      )}
    </div>
  );
}

/** 画面の行の右クリックのメニュー。ブラウザのポップオーバー（外を押す・Esc で閉じる）で、押した所に出す。 */
function ScreenMenu({ x, y, onDelete, onClose }: { x: number; y: number; onDelete(): void; onClose(): void }): ReactElement {
  return (
    <div
      ref={showPopoverOnMount}
      popover="auto"
      role="menu"
      aria-label="画面"
      onToggle={(event) => {
        if (event.newState === "closed") onClose();
      }}
      style={{
        position: "fixed",
        inset: "auto",
        left: Math.min(x, window.innerWidth - 180),
        top: Math.min(y, window.innerHeight - 50),
        margin: 0,
        padding: 4,
        minWidth: 160,
        border: "1px solid #ddd",
        borderRadius: 6,
        background: "#fff",
        boxShadow: "0 6px 20px rgb(0 0 0 / 0.15)",
      }}
    >
      <button
        type="button"
        role="menuitem"
        onClick={onDelete}
        style={{ display: "block", width: "100%", padding: "6px 10px", border: 0, borderRadius: 4, background: "none", font: "inherit", color: "#b3261e", textAlign: "start", cursor: "pointer" }}
      >
        画面を削除…
      </button>
    </div>
  );
}

function statusMark(status: SaveStatus | null): { text: string; color: string; title: string } | null {
  if (status === null) return null;
  switch (status.kind) {
    case "saved":
      return null;
    case "pending":
    case "saving":
      return { text: "●", color: "#bbb", title: "保存中" };
    case "failed":
      return { text: "!", color: "#b00", title: `保存できない: ${status.message}` };
    case "conflict":
      return { text: "!", color: "#b00", title: "ほかで保存されたので、自動保存を止めた（読み込み直す）" };
    case "invalid":
      return { text: "!", color: "#8a5a00", title: `壊れた所が ${status.count} 件あるので、保存を止めています` };
  }
}

function Layers({ pages, page, onPage, screens, selection, onSelect, onFocus, onDrop, onCreateScreen, suggestName, onDeleteScreen, archived, libraryComponents }: LeftPanelProps): ReactElement {
  const organize = useOrganizeContext();
  // タグ・名前で絞っている間は、ページに関係なく全部の画面から探す（#1726）。
  const [query, setQuery] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const filtering = organize !== null && (query.trim() !== "" || tags.length > 0);
  const current = selection !== null && selection.kind !== "edge" ? selection.screen : null;
  const [creating, setCreating] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(true);
  // 画面の行を右クリックしたときのメニュー（押した所に出す）。
  const [menu, setMenu] = useState<{ screen: string; x: number; y: number } | null>(null);
  const create = async () => {
    if (creating === null || onCreateScreen === undefined || checking) return;
    setChecking(true);
    const issue = await onCreateScreen(creating.trim());
    setChecking(false);
    setProblem(issue);
    if (issue === null) setCreating(null);
  };
  const titles = new Map(screens.map((s) => [s.name, screenLabel(s.name, s.document)]));
  const onPageScreens = new Set(pages.find((p) => p.name === page)?.screens ?? []);
  const shown = filtering
    ? screens.filter((s) => !(archived?.hidden.has(s.name) ?? false) && matches(organize.item("screen", s.name), { ...DEFAULT_FILTER, showArchived: true, query, tags }, 0))
    : screens.filter((s) => onPageScreens.has(s.name) && !(archived?.hidden.has(s.name) ?? false));
  return (
    <>
      {/* Figma と同じく、ページの一覧は上に短く置き、畳める。残りの高さはレイヤーに使う。ページが 1 つなら選ぶものが無いので出さない。 */}
      {pages.length > 1 && (
      <div style={{ padding: "8px 12px", borderBottom: "1px solid #eee", flex: "none" }}>
        <button
          type="button"
          aria-expanded={pagesOpen}
          onClick={() => setPagesOpen(!pagesOpen)}
          style={{ ...sectionTitle, width: "100%", border: 0, background: "none", padding: 0, font: "inherit", fontWeight: 600, cursor: "pointer" }}
        >
          <span>ページ{!pagesOpen && page !== null && <span style={{ ...muted, fontWeight: 400 }}>（{page}）</span>}</span>
          <span style={muted}>{pagesOpen ? "⌄" : "›"}</span>
        </button>
        {pagesOpen && (
          <div role="group" aria-label="ページ" style={{ maxHeight: "28vh", overflow: "auto" }}>
            {pages.map((p) => (
              <button
                key={p.name}
                type="button"
                aria-pressed={p.name === page}
                onClick={() => onPage(p.name)}
                style={{ display: "flex", width: "100%", gap: 6, alignItems: "center", padding: "3px 6px", border: 0, borderRadius: 4, font: "inherit", color: "inherit", textAlign: "start", cursor: "pointer", background: p.name === page ? "#e5f4ff" : "none" }}
              >
                <span style={{ ...muted, width: 14, textAlign: "center" }}>{p.name === page ? "✓" : ""}</span>
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", fontWeight: p.name === page ? 600 : 400 }}>{p.name}</span>
                <span style={{ ...muted, fontSize: 11 }}>{p.screens.length}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      )}
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "8px 12px" }}>
        <div style={sectionTitle}>
          レイヤー
          {onCreateScreen && (
            <button type="button" title="画面を足す" aria-label="画面を足す" onClick={() => setCreating("")} style={{ border: 0, background: "none", fontSize: 16, cursor: "pointer" }}>
              ＋
            </button>
          )}
        </div>
        <LayerFilter query={query} tags={tags} onQuery={setQuery} onTags={setTags} />
        {filtering && <p style={{ ...muted, fontSize: 11, margin: "0 0 6px" }}>全部のページから {shown.length} 件</p>}
        {archived !== undefined && archived.count > 0 && (
          <button
            type="button"
            aria-pressed={archived.show}
            title="アーカイブした画面を、キャンバス・レイヤー・ページの一覧に出すか（画面を選んで右の欄でアーカイブ・戻す）"
            onClick={() => archived.setShow(!archived.show)}
            style={{ display: "block", width: "100%", margin: "0 0 6px", padding: "3px 6px", border: "1px solid #eee", borderRadius: 4, background: "#fafafa", font: "inherit", fontSize: 12, color: "#666", textAlign: "start", cursor: "pointer" }}
          >
            {archived.show ? `アーカイブ ${archived.count} 件を出しています（隠す）` : `アーカイブ ${archived.count} 件を隠しています（出す）`}
          </button>
        )}
        {creating !== null && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
            style={{ display: "grid", gap: 4, marginBottom: 6 }}
          >
            <input autoFocus aria-label="新しい画面の名前" value={creating} onChange={(event) => setCreating(event.target.value)} placeholder="画面の名前（例: 冬のセール）" />
            <div style={{ display: "flex", gap: 4 }}>
              <button type="submit" disabled={checking}>
                作る
              </button>
              <button type="button" onClick={() => (setCreating(null), setProblem(null))}>
                やめる
              </button>
            </div>
            {problem && <span style={{ color: "#b00", fontSize: 12 }}>{problem}</span>}
          </form>
        )}
        {/* 画面は木の一番上の段（Figma のフレーム）。選んだ画面だけ、中の部品の木を開く。 */}
        <div role="tree" aria-label="画面">
          {shown.map((s) => {
            const mark = statusMark(s.status);
            const open = s.name === current;
            return (
              <div key={s.name}>
                <div
                  role="treeitem"
                  aria-selected={open}
                  aria-expanded={open}
                  onClick={() => {
                    onSelect({ kind: "screen", screen: s.name });
                    onFocus(s.name);
                  }}
                  onContextMenu={(event) => {
                    if (onDeleteScreen === undefined) return;
                    event.preventDefault();
                    onSelect({ kind: "screen", screen: s.name });
                    setMenu({ screen: s.name, x: event.clientX, y: event.clientY });
                  }}
                  style={{ display: "flex", gap: 6, alignItems: "center", padding: "4px 6px", borderRadius: 4, cursor: "pointer", background: open && selection?.kind === "screen" ? "#e5f4ff" : undefined }}
                >
                  <span style={{ ...muted, width: 14, textAlign: "center" }}>{open ? "⌄" : "›"}</span>
                  <span style={{ ...muted, width: 14, textAlign: "center" }}>▢</span>
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", fontWeight: open ? 600 : 400, opacity: archived?.archived.has(s.name) === true ? 0.5 : 1 }} title={s.name}>
                    {screenTitle(s.document) ?? s.name}
                    {screenTitle(s.document) !== null && <span style={{ ...muted, fontWeight: 400, fontSize: 11 }}> {s.name}</span>}
                  </span>
                  {organize !== null && <TagChips tags={organize.item("screen", s.name).meta.tags} />}
                  {archived?.archived.has(s.name) === true && <span style={{ ...muted, fontSize: 11 }}>アーカイブ</span>}
                  {mark && (
                    <span title={mark.title} style={{ color: mark.color, fontWeight: 700 }}>
                      {mark.text}
                    </span>
                  )}
                </div>
                {open && (
                  <div role="group" style={{ marginLeft: 20 }}>
                    <LayerTree screen={s.name} document={s.document} selected={selection !== null && selection.kind === "part" && selection.screen === s.name ? selectedPaths(selection) : []} titles={titles} onFocus={onFocus} onSelect={onSelect} onDrop={onDrop} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {current === null && shown.length > 0 && <p style={{ ...muted, marginTop: 14 }}>画面を押すと、その画面の部品の木がここに開く。</p>}
        {filtering && shown.length === 0 && <p style={{ ...muted, marginTop: 14 }}>当てはまる画面が無い</p>}
        {libraryComponents !== undefined && (
          <div style={{ marginTop: 14 }}>
            <ComponentUsage uses={componentUsage(screens.map((s) => [s.name, s.document] as const), libraryComponents)} onFocus={onFocus} />
          </div>
        )}
      </div>
      {menu !== null && onDeleteScreen !== undefined && (
        <ScreenMenu
          key={`${menu.screen} ${menu.x} ${menu.y}`}
          x={menu.x}
          y={menu.y}
          onDelete={() => {
            setMenu(null);
            onDeleteScreen(menu.screen);
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

function LayerTree({
  screen,
  document,
  selected,
  titles,
  onFocus,
  onSelect,
  onDrop,
}: {
  screen: string;
  document: Json | null;
  /** 選んでいる部品（いくつも選んでいればすべて）。 */
  selected: readonly Path[];
  /** 画面の名前 → 呼び名（行き先に出す）。 */
  titles: ReadonlyMap<string, string>;
  onFocus(name: string, path?: Path): void;
  onSelect(selection: Selection, additive?: boolean): void;
  onDrop(payload: DragPayload, screen: string, drop: Drop): void;
}): ReactElement {
  const [hover, setHover] = useState<{ path: Path; zone: Zone } | null>(null);
  const found = document === null ? null : rootOf(document);
  if (found === null) return <p style={{ color: "#b00" }}>{document === null ? "下書きが無い" : "この画面は壊れています（開発する人に直してもらってください）"}</p>;
  const root = found.node;
  const place = (event: DragEvent, target: Drop) => {
    event.preventDefault();
    setHover(null);
    const payload = readDrag(event);
    if (payload !== null) onDrop(payload, screen, target);
  };
  return (
    <div role="tree">
      {treeRows(root).map((row) => {
        const isSelected = selected.some((path) => samePath(row.path, path));
        const zone = hover !== null && samePath(hover.path, row.path) ? hover.zone : null;
        const node = nodeAt(root, row.path);
        const emptySlots = node === null ? [] : nodeSlotsOf(node.type).filter((name) => node[name] === undefined || node[name] === null);
        const info = infoOf(node, row.type);
        const use = componentName(row.type);
        const routes = node === null ? [] : navigationsOfNode(node).map((n) => n.route);
        return (
          <div key={JSON.stringify(row.path)}>
            <div
              role="treeitem"
              aria-selected={isSelected}
              draggable={row.path.length > 0}
              onDragStart={(event) => startDrag(event, { kind: "move", screen, path: row.path })}
              onDragOver={(event) => {
                if (!isPartDrag(event)) return;
                event.preventDefault();
                const ratio = rowRatio(event);
                const z = zoneOf(dropTarget(root, row.path, ratio), row.path, ratio);
                if (z === null) setHover(null);
                else if (zone !== z) setHover({ path: row.path, zone: z });
              }}
              onDragLeave={(event) => {
                // 行の中の文字に入っただけでは消さない（印がちらつく）。
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setHover(null);
              }}
              onDrop={(event) => place(event, dropTarget(root, row.path, rowRatio(event)))}
              // Figma のレイヤーと同じく、Shift・⌘ を押しながら押すと、選んでいる部品に足す・外す。
              onClick={(event) => {
                onSelect({ kind: "part", screen, path: row.path }, event.shiftKey || event.metaKey || event.ctrlKey);
                onFocus(screen, row.path);
              }}
              title={row.type}
              style={{
                display: "flex",
                gap: 6,
                alignItems: "center",
                padding: "3px 6px",
                paddingLeft: 6 + row.depth * 14,
                borderRadius: 4,
                cursor: "pointer",
                background: isSelected ? "#e5f4ff" : zone === "inside" ? "#f0f8ff" : undefined,
                borderTop: zone === "before" ? `2px solid ${BLUE}` : "2px solid transparent",
                borderBottom: zone === "after" ? `2px solid ${BLUE}` : "2px solid transparent",
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
            >
              {/* 部品の使い方（仕様 1.6 節）は、Figma のインスタンスと同じく紫の印と部品の名前で出す。 */}
              {use !== null ? (
                <span style={{ color: COMPONENT_PURPLE, width: 14, textAlign: "center", flexShrink: 0 }}>◆</span>
              ) : (
                <span style={{ ...muted, width: 14, textAlign: "center", flexShrink: 0 }}>{info?.icon ?? "◇"}</span>
              )}
              {row.slot !== null && <span style={muted}>{slotLabel(row.slot)}:</span>}
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", color: use !== null ? COMPONENT_PURPLE : undefined }}>{use !== null ? componentLabel(use) : row.label || info?.label || row.type}</span>
              {routes.length > 0 && <span style={{ color: BLUE, fontSize: 11, flexShrink: 0 }}>→ {routes.map((route) => titles.get(route) ?? route).join("、")}</span>}
            </div>
            {emptySlots.map((name) => (
              <div
                key={name}
                onDragOver={(event) => isPartDrag(event) && event.preventDefault()}
                onDrop={(event) => place(event, { parent: row.path, slot: name, index: 0 })}
                style={{ padding: "2px 6px", marginLeft: 20 + row.depth * 14, ...muted, fontSize: 12, border: "1px dashed #ccc", borderRadius: 4, margin: "2px 0" }}
              >
                {name}（空。ここに部品をドラッグ）
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const tile: CSSProperties = {
  border: "1px solid #e6e6e6",
  borderRadius: 6,
  padding: "8px 4px",
  textAlign: "center",
  background: "#fafafa",
  cursor: "grab",
  userSelect: "none",
};

function Assets({ onAdd }: { onAdd(type: string): void }): ReactElement {
  const [query, setQuery] = useState("");
  const found = searchParts(query);
  const groups = query.trim() === "" ? PART_GROUPS : found.length === 0 ? [] : [{ title: `「${query.trim()}」の部品`, parts: found }];
  const templates = searchTemplates(query);
  // 店の共通のコンポーネント（部品の束）は、いちばん上に呼び名で並べる（新しい画面にも置けるように）。
  const libraries = useContext(ComponentLibraryInfoContext);
  const shop = shopComponents(Object.keys(libraries.table), query);
  return (
    <div style={{ padding: "8px 12px" }}>
      <input type="search" aria-label="部品を探す" placeholder="部品を探す" value={query} onChange={(event) => setQuery(event.target.value)} style={{ width: "100%", boxSizing: "border-box", marginBottom: 8 }} />
      <p style={{ ...muted, margin: "0 0 8px", fontSize: 12 }}>キャンバスの画面か、レイヤーの木へドラッグして足す。押すと、選んでいる部品の中（入らなければ後ろ）に足す。</p>
      {shop.length > 0 && (
        <div>
          <div style={{ ...muted, fontSize: 11, margin: "10px 0 6px" }}>店のコンポーネント</div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 6 }}>
            {shop.map((name) => (
              <PartTile key={name} part={{ type: `${COMPONENT_PREFIX}${name}`, label: componentLabel(name), icon: componentIcon(name), description: "店の共通のコンポーネント" }} color={COMPONENT_PURPLE} onAdd={onAdd} />
            ))}
          </div>
        </div>
      )}
      {(query.trim() === "" || matchesBox(query)) && (
        <div style={{ marginBottom: 4 }}>
          <div style={{ ...muted, fontSize: 11, margin: "10px 0 6px" }}>箱から組む</div>
          <PartTile part={BOX_PART} onAdd={onAdd} />
        </div>
      )}
      {groups.map((group) => (
        <div key={group.title}>
          <div style={{ ...muted, fontSize: 11, margin: "10px 0 6px" }}>{group.title}</div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 6 }}>
            {group.parts.map((part) => (
              <PartTile key={part.type} part={part} onAdd={onAdd} />
            ))}
          </div>
        </div>
      ))}
      {templates.length > 0 && (
        <div>
          <div style={{ ...muted, fontSize: 11, margin: "10px 0 6px" }}>テンプレ（置くと中身ごと写す）</div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 6 }}>
            {templates.map((template) => (
              <PartTile key={template.id} part={{ type: `${TEMPLATE_PREFIX}${template.id}`, label: template.label, icon: template.icon, description: template.description }} onAdd={onAdd} />
            ))}
          </div>
        </div>
      )}
      {found.length === 0 && templates.length === 0 && shop.length === 0 && <p style={muted}>見つかりません。</p>}
      <CustomAdder onAdd={onAdd} />
    </div>
  );
}

function matchesBox(query: string): boolean {
  const text = query.normalize("NFKC").toLowerCase().trim();
  return text.length > 0 && ["箱", "はこ", "box"].some((word) => word.startsWith(text) || text.includes(word));
}

function PartTile({ part, color = "#555", onAdd }: { part: Omit<PartInfo, "type"> & { type: string }; color?: string; onAdd(type: string): void }): ReactElement {
  return (
    // button 要素からはドラッグを始められないブラウザ（Firefox）があるので、div にする。
    <div
      role="button"
      tabIndex={0}
      draggable
      title={part.type.startsWith(TEMPLATE_PREFIX) ? part.description : `${part.description}（${part.type}）`}
      style={tile}
      onDragStart={(event) => startDrag(event, { kind: "new", type: part.type })}
      onClick={() => onAdd(part.type)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onAdd(part.type);
      }}
    >
      <div style={{ fontSize: 18, color, lineHeight: "22px" }}>{part.icon}</div>
      <div style={{ overflowWrap: "anywhere" }}>{part.label}</div>
    </div>
  );
}

/** アプリのカスタムコンポーネントを足す欄。 */
function CustomAdder({ onAdd }: { onAdd(type: string): void }): ReactElement {
  const [type, setType] = useState("");
  const valid = type.trim().length > 0 && !isBuiltin(type.trim());
  return (
    <div>
      <div style={{ ...muted, fontSize: 11, margin: "14px 0 6px" }}>アプリの部品（開発者向け）</div>
      <div style={{ display: "flex", gap: 4 }}>
        <input value={type} aria-label="アプリの部品の名前" placeholder="部品の名前（例: productCard）" onChange={(event) => setType(event.target.value)} style={{ flex: 1, minWidth: 0 }} />
        <button type="button" disabled={!valid} onClick={() => onAdd(type.trim())}>
          足す
        </button>
      </div>
      {valid && (
        <div
          role="button"
          tabIndex={-1}
          draggable
          onDragStart={(event) => startDrag(event, { kind: "new", type: type.trim() })}
          style={{ ...tile, marginTop: 6 }}
          title="ドラッグで画面へ"
        >
          ◇ {type.trim()}
        </div>
      )}
    </div>
  );
}

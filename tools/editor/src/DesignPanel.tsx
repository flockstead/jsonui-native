// 右のパネルの「デザイン」（Figma の右パネルにならう）。部品の種類ごとに使う見出しだけを出し、
// 数は小さな欄、向き・揃えは押す図、色は見本と 16 進で編集する。使っていない見出しは灰色にして ＋ で足す。
// どの見出しに出すか・値の読み書きの決まりは panel.ts に置き、ここは並べるだけにする。

import { withOuterMargin } from "./placing.ts";
import { useBecameTrue, useDraftText } from "./draft-text.ts";
import { expressionNote } from "./expression-words.ts";
import { PickButton } from "./PickButton.tsx";
import { useId, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { BLUE, bare, Box, ColorBox, row, Select, Switch } from "./PanelFields.tsx";
import { boxOf, droppedWords, withContent, withLook, withTap, type BoxChange, type TapLook } from "./box.ts";
import { wrapSelection, type WrapKind } from "./inline-markdown.ts";
import { conditionText, conditionValue, isCondition, TRANSITION_CURVES, transitionParts, transitionValue, transitionWorksIn, withShow, type TransitionEdge, type TransitionParts, type TransitionType } from "./show.ts";
import { periodOf, visibleOf } from "./period.ts";
import { PeriodFields } from "./PeriodFields.tsx";
import { isObject, type Json, type JsonObject } from "./json.ts";
import {
  canMergeSides,
  contentFields,
  isExpression,
  isLength,
  numberGate,
  FONT_WEIGHTS,
  isFrame,
  LINEAR_ALIGNMENTS,
  paddingFrom,
  paddingParts,
  sectionsFor,
  sizeModeOf,
  sizeValue,
  STACK_ALIGNMENTS,
  switchFrame,
  unset,
  withProp,
  type ContentField,
  type Frame,
  type PaddingParts,
  type SizeMode,
} from "./panel.ts";

const sectionStyle: CSSProperties = { padding: "10px 12px", borderBottom: "1px solid #eee", display: "grid", gap: 8, gridTemplateColumns: "minmax(0, 1fr)" };
const small: CSSProperties = { color: "#888", fontSize: 11, marginBottom: -4 };
const plain: CSSProperties = { border: 0, background: "none", padding: 0, font: "inherit", color: "#555", cursor: "pointer" };

export interface DesignPanelProps {
  node: JsonObject & { type: string };
  /** props を差し替える。group が同じ変更は 1 つの取り消しにまとめる。 */
  onProps(props: JsonObject, group?: string): void;
  /** ノードを差し替える（枠の種類を変えるとき・表示の条件）。group が同じ変更は 1 つの取り消しにまとめる。 */
  onNode(node: JsonObject, group?: string): void;
  /** 枠を外す（外せなければ undefined）。 */
  onUnwrap?: () => void;
  /** 書いていないときに効く組み込みの既定（ボタンの塗りなど）。欄の見本に薄く出す。 */
  defaults: JsonObject;
  /** 置かれている親の種類と置き場所（出入りの動きが効くかを知らせる）。根なら null。 */
  parent: { type: string; slot: string } | null;
  /** 詳細（id・データ・JSON）に畳む中身。 */
  detail: ReactNode;
}

export function DesignPanel({ node, defaults, onProps, onNode, onUnwrap, parent, detail }: DesignPanelProps): ReactElement {
  const props: JsonObject = isObject(node.props) ? node.props : {};
  const set: Setter = (key, value, group, more = {}) =>
    onProps(Object.entries(more).reduce((next, [k, v]) => withProp(next, k, v), withProp(props, key, value)), group);
  const sections = sectionsFor(node.type);
  return (
    <>
      <BoxSection node={node} onNode={onNode} />
      {sections.includes("content") && <Content type={node.type} props={props} set={set} />}
      {sections.includes("layout") && isFrame(node.type) && <Layout type={node.type} node={node} props={props} set={set} onNode={onNode} onUnwrap={onUnwrap} />}
      {sections.includes("size") && <Size props={props} set={set} />}
      {sections.includes("text") && <TextSection props={props} defaults={defaults} set={set} align={node.type === "text" || node.type === "button"} lines={node.type === "text"} />}
      {sections.includes("fill") && <Fill props={props} defaults={defaults} set={set} clear={() => onProps(withProp(withProp(props, "background", undefined), "opacity", undefined))} />}
      {sections.includes("corner") && <Corner props={props} defaults={defaults} set={set} padding={!isFrame(node.type)} />}
      {sections.includes("border") && <Border props={props} set={set} />}
      {parent !== null && !isFrame(node.type) && node.type !== "spacer" && (
        <div style={sectionStyle}>
          <button type="button" title="まわりを空ける箱で包む。空ける広さは、包んだあとの「余白」で変えられる" onClick={() => onNode(withOuterMargin(node))}>
            外側に余白を付ける
          </button>
        </div>
      )}
      {parent !== null && <ShowSection node={node} parent={parent} onNode={onNode} />}
      <Detail>{detail}</Detail>
    </>
  );
}

/** 1 つのキーを書き換える。more のキーも同じ変更として一緒に書く（1 回の取り消しで戻る）。 */
type Setter = (key: string, value: Json | undefined, group?: string, more?: Readonly<Record<string, Json | undefined>>) => void;

/** 書いていない欄に薄く出す見本（組み込みの既定があればその値、無ければ fallback）。 */
function hint(defaults: JsonObject, key: string, fallback: string): string {
  const value = defaults[key];
  return unset(value) ? fallback : typeof value === "string" ? value : JSON.stringify(value);
}

/** 見出し。on でないときは灰色にして ＋ で足す。on で onRemove があれば − で外す。 */
function Section({ title, on = true, onAdd, onRemove, extra, children }: { title: string; on?: boolean; onAdd?: () => void; onRemove?: () => void; extra?: ReactNode; children?: ReactNode }): ReactElement {
  return (
    <section style={sectionStyle} aria-label={title}>
      <div style={{ ...row, fontWeight: 600, fontSize: 12, color: on ? "#1e1e1e" : "#999" }}>
        <span style={{ flex: 1 }}>{title}</span>
        {extra}
        {!on && onAdd !== undefined && (
          <button type="button" aria-label={`${title}を足す`} title={`${title}を足す`} onClick={onAdd} style={{ ...plain, fontSize: 16, lineHeight: 1 }}>
            ＋
          </button>
        )}
        {on && onRemove !== undefined && (
          <button type="button" aria-label={`${title}を外す`} title={`${title}を外す`} onClick={onRemove} style={{ ...plain, fontSize: 16, lineHeight: 1 }}>
            −
          </button>
        )}
      </div>
      {on && children}
    </section>
  );
}

/** 押す図の切り替え。clearable なら、選んでいるものをもう一度押すと外す（書かない）。 */
function Segmented<T extends string>({ value, options, onChange, label, clearable = false }: { value: T | null; options: ReadonlyArray<readonly [T, string, string]>; onChange(value: T | undefined): void; label: string; clearable?: boolean }): ReactElement {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: "flex", background: "#f5f5f5", borderRadius: 5, padding: 2, gap: 2, flex: 1 }}>
      {options.map(([v, text, hint]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          title={hint}
          onClick={() => (value !== v ? onChange(v) : clearable && onChange(undefined))}
          style={{ flex: 1, height: 24, border: 0, borderRadius: 4, font: "12px var(--ui-font)", cursor: "pointer", whiteSpace: "nowrap", background: value === v ? "#fff" : "transparent", color: value === v ? "#1e1e1e" : "#777", boxShadow: value === v ? "0 1px 2px rgba(0,0,0,.15)" : "none" }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const BOX_CONTENTS: ReadonlyArray<readonly ["empty" | "text" | "image", string, string]> = [
  ["empty", "空", "中身を外す（箱だけ残す）"],
  ["text", "文字", "文字を入れる"],
  ["image", "画像", "画像かアイコンを入れる"],
];
const IMAGE_KINDS: ReadonlyArray<readonly ["image" | "icon", string, string]> = [
  ["image", "写真・画像", "写真や画像を出す（URL で指す）"],
  ["icon", "アイコン", "名前で選ぶ標準のアイコン"],
];
const TAP_LOOKS: ReadonlyArray<readonly [TapLook, string, string]> = [
  ["button", "ボタン", "テーマの標準のボタンの見た目（button）"],
  ["text", "文字のまま", "見た目は文字のまま、押せるようにする（text + onTap）"],
];

/**
 * 箱として見る欄（中身・タップ）。箱で扱う部品（文字・ボタン・画像・アイコン・枠）だけに出す。
 * 読み替えの決まりは box.ts。消える値があるときは、押す前に欄の下に名前を出す（取り消しで戻る）。
 */
function BoxSection({ node, onNode }: { node: JsonObject & { type: string }; onNode(node: JsonObject): void }): ReactElement | null {
  const box = boxOf(node);
  if (box === null) return null;
  const apply = (change: BoxChange | null) => {
    if (change !== null && change.node !== node) onNode(change.node);
  };
  const picked = box.content === "icon" ? "image" : box.content === "group" ? null : box.content;
  const lost = (change: BoxChange | null, what: string) => (change !== null && change.dropped.length > 0 ? `${what}と ${droppedWords(change.dropped)} が消える（⌘Z で戻る）` : null);
  const tapChange = withTap(node, !box.tap);
  const notes = [
    lost(tapChange, box.tap ? "タップを外す" : "タップを付ける"),
    box.look === null ? null : lost(withLook(node, box.look === "button" ? "text" : "button"), box.look === "button" ? "文字のままにする" : "ボタンにする"),
  ].filter((note): note is string => note !== null);
  return (
    <Section title="中身">
      {box.content === "group" ? (
        <span style={{ color: "#888", fontSize: 12 }}>包んだまとまり。中身は、中の部品を選んで変える。</span>
      ) : (
        <>
          <Segmented label="中身" value={picked} options={warned(BOX_CONTENTS, (v) => withContent(node, v))} onChange={(next) => next !== undefined && apply(withContent(node, next))} />
          {(box.content === "image" || box.content === "icon") && (
            <Segmented label="画像の種類" value={box.content} options={warned(IMAGE_KINDS, (v) => withContent(node, v))} onChange={(next) => next !== undefined && apply(withContent(node, next))} />
          )}
        </>
      )}
      <Switch label="タップ（押せるようにする）" checked={box.tap} onChange={(on) => apply(withTap(node, on))} />
      {box.look !== null && <Segmented label="押せる文字の見た目" value={box.look} options={TAP_LOOKS} onChange={(next) => next !== undefined && apply(withLook(node, next))} />}
      {box.tap && <span style={{ color: "#888", fontSize: 11 }}>タップしたときの動きは上の「タップしたとき」で足す。</span>}
      {notes.map((note) => (
        <span key={note} style={{ color: "#b26a00", fontSize: 11 }}>
          {note}
        </span>
      ))}
    </Section>
  );
}

/** 選ぶと消える値を、その選択肢の説明（title）に足す。 */
function warned<T extends string>(options: ReadonlyArray<readonly [T, string, string]>, change: (value: T) => BoxChange | null): Array<readonly [T, string, string]> {
  return options.map(([value, text, hint]) => {
    const dropped = change(value)?.dropped ?? [];
    return [value, text, dropped.length > 0 ? `${hint}。${droppedWords(dropped)} が消える（⌘Z で戻る）` : hint] as const;
  });
}

/**
 * 畳める欄。open が真になったら開く（中身を書いて open が偽に戻っても、書いている途中で閉じない）。
 * 閉じる・開くは人が決める。部品を選び直すと（key で作り直されて）初めの様子に戻る。
 */
function Fold({ summary, open, children }: { summary: string; open: boolean; children: ReactNode }): ReactElement {
  const [opened, setOpened] = useState(open);
  if (useBecameTrue(open) && !opened) setOpened(true);
  return (
    <details open={opened} onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary style={{ cursor: "pointer", color: "#555", fontSize: 12 }}>{summary}</summary>
      {children}
    </details>
  );
}

function Content({ type, props, set }: { type: string; props: JsonObject; set: Setter }): ReactElement {
  return (
    <Section title="内容">
      {contentFields(type)
        .filter((field) => field.advanced !== true)
        .map((field) => (
          <ContentInput key={field.key} field={field} value={props[field.key]} set={set} />
        ))}
      {contentFields(type).some((field) => field.advanced === true) && (
        // 置き場所・見分けるキー・スクロールの様子などの仕組みの欄は、ふだんは畳んでおく。
        // 書かないと動かない欄が空なら、開いて見せる。
        <Fold summary="くわしい設定" open={contentFields(type).some((field) => field.advanced === true && field.required === true && (props[field.key] ?? "") === "")}>
          <div style={{ display: "grid", gap: 8, marginTop: 6 }}>
            {contentFields(type)
              .filter((field) => field.advanced === true)
              .map((field) => (
                <ContentInput key={field.key} field={field} value={props[field.key]} set={set} />
              ))}
          </div>
        </Fold>
      )}
    </Section>
  );
}

function ContentInput(props: { field: ContentField; value: Json | undefined; set: Setter }): ReactElement {
  // 値が式（`${…}`）なら、何で決まるかを添える（「一覧の各行の名前で決まる」）。
  const note = expressionNote(props.value);
  return (
    <>
      <ContentInputField {...props} />
      {note !== null && <span style={{ fontSize: 11, color: "#888" }}>{note}</span>}
    </>
  );
}

function ContentInputField({ field, value, set }: { field: ContentField; value: Json | undefined; set: Setter }): ReactElement {
  const { key, label, kind } = field;
  if (kind === "bool") {
    // 式（`${…}`）が書いてあるときは、切り替えで式を消さない（詳細で直す）。
    const fixed = !unset(value) && typeof value !== "boolean";
    return <Switch label={label} checked={value === true} disabled={fixed} title={fixed ? (expressionNote(value) ?? "ほかの値で決まる（開発する人が設定）") : undefined} onChange={(checked) => set(key, checked ? true : undefined)} />;
  }
  if (kind === "color") return <ColorBox label={label} value={value} onChange={(v, group) => set(key, v, group)} group={`content ${key}`} />;
  if (typeof kind === "object") return <Select label={label} prefix={label} value={value} options={kind.options} onChange={(v) => set(key, v)} />;
  if (kind === "multiline") return <MultiBox label={label} value={value} onChange={(v) => set(key, v, `content ${key}`)} />;
  if (kind === "rich") {
    return (
      <MultiBox
        label={label}
        value={value}
        onChange={(v) => set(key, v, `content ${key}`)}
        onMark={(v) => {
          // 記法を書いたら、読み方を markdown にする。打つ途中の段とは分け、1 回の取り消しで押す前に戻る。
          set(key, v, undefined, { format: "markdown" });
        }}
      />
    );
  }
  return (
    <>
      <span style={small}>{label}</span>
      <Box label={label} value={value} numeric={kind === "number" || kind === "rows" || kind === "value"} required={field.required} valid={kind === "number" ? numberGate(field) : kind === "rows" ? isRows : undefined} onChange={(v) => set(key, v, `content ${key}`)} />
      <PickButton kind={field.pick} onPick={(v) => set(key, v)} />
    </>
  );
}

/** 入力欄の行数（`minRows`・`maxRows`。1〜100 の整数か式。仕様 13.1 節）。 */
function isRows(v: Json): boolean {
  return typeof v === "number" ? Number.isInteger(v) && v >= 1 && v <= 100 : isExpression(v);
}

/** 記法のボタン（`text` の `format: markdown`。13.6 節）。 */
const MARK_BUTTONS: ReadonlyArray<readonly [WrapKind, string, string, CSSProperties]> = [
  ["bold", "B", "太字", { fontWeight: 700 }],
  ["italic", "I", "斜体", { fontStyle: "italic" }],
  ["strike", "S", "取り消し線", { textDecoration: "line-through" }],
  ["code", "</>", "コード", { fontFamily: "ui-monospace, monospace" }],
  ["link", "🔗", "リンク（URL）", {}],
];

/** 選んだ範囲を記法で囲むボタンの並び。矢印キーで移る（focusgroup が無いブラウザだけ、手で tabindex を回す）。 */
function MarkToolbar({ controls, onMark }: { controls: string; onMark(kind: WrapKind): void }): ReactElement {
  const native = typeof HTMLElement !== "undefined" && "focusGroup" in HTMLElement.prototype;
  const [active, setActive] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (to: number) => {
    const next = (to + MARK_BUTTONS.length) % MARK_BUTTONS.length;
    setActive(next);
    buttons.current[next]?.focus();
  };
  return (
    <div
      role="toolbar"
      aria-label="記法"
      aria-controls={controls}
      {...{ focusgroup: "toolbar wrap" }}
      onKeyDown={
        native
          ? undefined
          : (event) => {
              const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
              const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (step !== 0) move(active + (rtl ? -step : step));
              else if (event.key === "Home") move(0);
              else if (event.key === "End") move(MARK_BUTTONS.length - 1);
              else return;
              event.preventDefault();
            }
      }
      style={{ display: "flex", gap: 2 }}
    >
      {MARK_BUTTONS.map(([kind, text, hint, look], i) => (
        <button
          key={kind}
          ref={(el) => {
            buttons.current[i] = el;
          }}
          type="button"
          aria-label={hint}
          title={hint}
          tabIndex={native ? undefined : i === active ? 0 : -1}
          onFocus={() => setActive(i)}
          // 押しても欄の選択範囲を失わないよう、押し下げでフォーカスを移さない。
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onMark(kind)}
          style={{ ...look, minWidth: 26, height: 24, border: 0, borderRadius: 4, background: "#f5f5f5", color: "#1e1e1e", font: "12px var(--ui-font)", cursor: "pointer", ...pick(look) }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** ボタンの見た目のうち、文字の形だけを font の後ろで効かせる（font の一括指定で消えないように）。 */
function pick(look: CSSProperties): CSSProperties {
  return { fontWeight: look.fontWeight, fontStyle: look.fontStyle, fontFamily: look.fontFamily };
}

/** 何行も書ける文字の欄（テキストの中身）。onMark があれば、上に記法のボタンを出す。 */
function MultiBox({ value, onChange, onMark, label }: { value: Json | undefined; onChange(value: Json | undefined): void; onMark?(value: string): void; label: string }): ReactElement {
  const show = (v: Json | undefined) => (v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v));
  const [text, setText] = useDraftText(value, show, (typed, v) => (typed === "" ? undefined : typed) === (v === null ? undefined : v));
  const id = useId();
  const area = useRef<HTMLTextAreaElement | null>(null);
  const mark = (kind: WrapKind) => {
    const el = area.current;
    if (el === null || onMark === undefined) return;
    const next = wrapSelection(text, el.selectionStart, el.selectionEnd, kind);
    setText(next.text);
    onMark(next.text);
    // 囲んだ中（リンクは URL）を選んだままにして、続けて打てるようにする。
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  };
  const box = (
    <textarea
      id={id}
      ref={area}
      aria-label={label}
      value={text}
      rows={2}
      onChange={(event) => {
        setText(event.target.value);
        onChange(event.target.value === "" ? undefined : event.target.value);
      }}
      style={{ ...bare, background: "#f5f5f5", borderRadius: 5, padding: "6px 8px", resize: "vertical", lineHeight: 1.5, minHeight: 44 }}
    />
  );
  if (onMark === undefined) return box;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <MarkToolbar controls={id} onMark={mark} />
      {box}
    </div>
  );
}

const FRAME_OPTIONS: ReadonlyArray<readonly [Frame, string, string]> = [
  ["column", "☰ 縦", "縦に並べる"],
  ["row", "⫼ 横", "横に並べる"],
  ["stack", "◫ 重ねる", "重ねる"],
];

function Layout({ type, node, props, set, onNode, onUnwrap }: { type: Frame; node: JsonObject & { type: string }; props: JsonObject; set: Setter; onNode(node: JsonObject): void; onUnwrap?: () => void }): ReactElement {
  return (
    <Section
      title="並べ方"
      extra={
        <button type="button" title="枠を外して、中の部品を外へ出す（⌥⇧A）" aria-label="枠を外す" disabled={onUnwrap === undefined} onClick={onUnwrap} style={{ ...plain, fontSize: 13, opacity: onUnwrap === undefined ? 0.3 : 1 }}>
          ⊟
        </button>
      }
    >
      <Segmented label="並べる向き" value={type} options={FRAME_OPTIONS} onChange={(next) => next !== undefined && onNode(switchFrame(node, next))} />
      <div style={{ ...row, alignItems: "stretch" }}>
        <AlignGrid type={type} value={props.alignment} onChange={(v) => set("alignment", v)} />
        <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 6 }}>
          {type !== "stack" && <Box label="間隔" prefix={type === "row" ? "⇔" : "⇕"} numeric valid={isLength} value={props.spacing} placeholder="0" onChange={(v) => set("spacing", v, "spacing")} />}
          <PaddingInput value={props.padding} set={set} compact />
        </div>
      </div>
      {type === "row" && (
        <>
          <Switch label="入らなければ折り返す" title="幅に入らない部品を次の行へ送る（タグ・チップの並び）" checked={props.wrap === true} onChange={(on) => set("wrap", on ? true : undefined)} />
          {props.wrap === true && (
            <Box label="行の間" prefix="⇕" numeric valid={isLength} value={props.lineSpacing} placeholder="0" onChange={(v) => set("lineSpacing", v, "lineSpacing")} />
          )}
        </>
      )}
    </Section>
  );
}

/**
 * 揃えの図。重ねるは 3×3 のどこに寄せるか。縦・横に並べるは並びと直角の向きだけ（縦なら左・中・右、横なら上・中・下）。
 * 押したのが今の値なら外す（標準に戻す）。
 */
function AlignGrid({ type, value, onChange }: { type: Frame; value: Json | undefined; onChange(value: string | undefined): void }): ReactElement {
  const cell = (i: number): string | null => {
    if (type === "stack") return STACK_ALIGNMENTS[i] ?? null;
    const across = type === "column" ? i % 3 : Math.floor(i / 3);
    return LINEAR_ALIGNMENTS[across] ?? null;
  };
  // 何も書いていないときの見た目（縦は先頭、横は中央、重ねるは左上。プレビューの既定と同じ）。
  const current = unset(value) ? (type === "row" ? "center" : type === "column" ? "start" : "topStart") : value;
  return (
    <div role="radiogroup" aria-label="揃え" style={{ display: "grid", gridTemplateColumns: "repeat(3, 18px)", gap: 2, padding: 6, background: "#f5f5f5", borderRadius: 5, alignContent: "center" }}>
      {Array.from({ length: 9 }, (_, i) => {
        const v = cell(i);
        const on = v !== null && v === current;
        const label = v === null ? "" : alignLabel(type, v);
        // 縦・横に並べる枠は 3 つの値を 3×3 に広げて描く。読み上げ・Tab では、同じ値の 1 つだけを選べるものにする。
        const primary = type === "stack" || (type === "column" ? Math.floor(i / 3) === 1 : i % 3 === 1);
        return (
          <button
            key={i}
            type="button"
            role={primary ? "radio" : undefined}
            aria-checked={primary ? on : undefined}
            aria-hidden={primary ? undefined : true}
            tabIndex={primary ? undefined : -1}
            title={label}
            aria-label={primary ? label : undefined}
            onClick={() => v !== null && onChange(v === value ? undefined : v)}
            style={{ width: 18, height: 18, border: 0, padding: 0, background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            <span style={{ width: on ? 10 : 4, height: on ? 4 : 4, borderRadius: 2, background: on ? BLUE : "#c4c4c4" }} />
          </button>
        );
      })}
    </div>
  );
}

const STACK_LABELS: Readonly<Record<string, string>> = {
  topStart: "左上",
  top: "上",
  topEnd: "右上",
  start: "左",
  center: "中央",
  end: "右",
  bottomStart: "左下",
  bottom: "下",
  bottomEnd: "右下",
};

/** 揃えの呼び名（縦に並べる枠は左右、横に並べる枠は上下の位置）。 */
function alignLabel(type: Frame, value: string): string {
  if (type === "stack") return STACK_LABELS[value] ?? value;
  const names = type === "column" ? ["左", "中央", "右"] : ["上", "中央", "下"];
  return names[(LINEAR_ALIGNMENTS as readonly string[]).indexOf(value)] ?? value;
}

/** 余白。左右・上下の 2 つの欄と、辺ごとに分ける切り替え。式などで分けられないときは JSON の 1 行。 */
function PaddingInput({ value, set, compact = false, defaults }: { value: Json | undefined; set: Setter; compact?: boolean; defaults?: PaddingParts }): ReactElement {
  const shown = (v: Json | undefined) => (v === undefined ? "0" : typeof v === "string" ? v : JSON.stringify(v));
  const base = defaults === undefined || defaults.mode === "other" ? null : defaults.mode === "axes" ? defaults : { horizontal: defaults.start, vertical: defaults.top };
  const parts = paddingParts(value);
  const [sides, setSides] = useState(parts.mode === "sides");
  const write = (next: PaddingParts) => set("padding", paddingFrom(next, value), "padding");
  // 4 辺がばらばらのときに左右・上下へまとめると、片方の辺の値を黙って捨てるので、まとめられない。
  const mergeable = canMergeSides(parts);
  const toggle = (
    <button
      type="button"
      title={sides ? (mergeable ? "左右・上下でまとめる" : "上と下・左と右が違うので、まとめられない") : "辺ごとに分ける"}
      aria-label="余白を辺ごとに分ける"
      aria-pressed={sides}
      disabled={sides && !mergeable}
      onClick={() => setSides(!sides)}
      style={{ ...plain, fontSize: 13, color: sides ? BLUE : "#999", opacity: sides && !mergeable ? 0.4 : 1 }}
    >
      ⊡
    </button>
  );
  if (parts.mode === "other") return <Box label="余白（この形はここでは直せない）" prefix="⬚" numeric value={value} onChange={(v) => set("padding", v, "padding")} />;
  if (!sides && mergeable) {
    const axes = parts.mode === "axes" ? parts : { horizontal: parts.start, vertical: parts.top };
    return (
      <div style={row}>
        <Box label="左右の余白" prefix={compact ? "↔" : "左右"} numeric valid={isLength} value={axes.horizontal} placeholder={shown(base?.horizontal)} onChange={(v) => write({ mode: "axes", horizontal: v, vertical: axes.vertical })} />
        <Box label="上下の余白" prefix={compact ? "↕" : "上下"} numeric valid={isLength} value={axes.vertical} placeholder={shown(base?.vertical)} onChange={(v) => write({ mode: "axes", horizontal: axes.horizontal, vertical: v })} />
        {toggle}
      </div>
    );
  }
  const s = parts.mode === "sides" ? parts : { top: parts.vertical, bottom: parts.vertical, start: parts.horizontal, end: parts.horizontal };
  const side = (key: "top" | "bottom" | "start" | "end", text: string) => (
    <Box label={`${text}の余白`} prefix={text} numeric valid={isLength} value={s[key]} placeholder={shown(base === null ? undefined : key === "top" || key === "bottom" ? base.vertical : base.horizontal)} onChange={(v) => write({ mode: "sides", ...s, [key]: v })} />
  );
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={row}>
        {side("start", "左")}
        {side("top", "上")}
        {toggle}
      </div>
      <div style={{ ...row, paddingRight: 19 }}>
        {side("end", "右")}
        {side("bottom", "下")}
      </div>
    </div>
  );
}

const SIZE_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ["fill", "いっぱい"],
  ["fixed", "固定"],
];

function Size({ props, set }: { props: JsonObject; set: Setter }): ReactElement {
  const one = (key: "width" | "height", text: string) => {
    const mode = sizeModeOf(props[key]);
    return (
      <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 6 }}>
        <Select
          label={`${text}（中身に合わせる・いっぱい・固定）`}
          prefix={text}
          unsetLabel="中身"
          value={mode === "hug" ? undefined : mode === "other" ? props[key] : mode}
          options={SIZE_OPTIONS}
          onChange={(v) => set(key, sizeValue((v ?? "hug") as SizeMode, props[key], key === "width" ? 120 : 44))}
        />
        {(mode === "fixed" || mode === "other") && <Box label={`${text}（数）`} numeric valid={isLength} value={props[key]} onChange={(v) => set(key, v, key)} />}
      </div>
    );
  };
  return (
    <Section title="サイズ">
      <div style={{ ...row, alignItems: "start" }}>
        {one("width", "幅")}
        {one("height", "高さ")}
      </div>
    </Section>
  );
}

function TextSection({ props, defaults, set, align, lines }: { props: JsonObject; defaults: JsonObject; set: Setter; align: boolean; lines: boolean }): ReactElement {
  const weight = FONT_WEIGHTS.find(([name]) => name === defaults.fontWeight)?.[1];
  return (
    <Section title="文字">
      <Box label="文字のスタイル（テーマで決めた名前）" prefix="Aa" value={props.typography} placeholder="標準" onChange={(v) => set("typography", v, "typography")} />
      <div style={row}>
        <Select label="太さ" value={props.fontWeight} options={FONT_WEIGHTS} unsetLabel={weight === undefined ? "標準" : `標準（${weight}）`} onChange={(v) => set("fontWeight", v)} />
        <Box label="文字の大きさ" prefix="大きさ" numeric valid={(v) => (typeof v === "number" ? v > 0 && v <= 1000 : isExpression(v))} value={props.fontSize} placeholder={hint(defaults, "fontSize", "標準")} onChange={(v) => set("fontSize", v, "fontSize")} style={{ flex: 0.8 }} />
      </div>
      <div style={row}>
        <ColorBox label="文字の色" value={props.color} placeholder={hint(defaults, "color", "標準")} onChange={(v, group) => set("color", v, group)} group="color" />
      </div>
      {align && (
        <Segmented
          label="文字の揃え"
          clearable
          value={typeof props.textAlign === "string" ? props.textAlign : typeof defaults.textAlign === "string" ? defaults.textAlign : null}
          options={[
            ["start", "⇤", "先頭に揃える"],
            ["center", "↔", "中央に揃える"],
            ["end", "⇥", "末尾に揃える"],
          ]}
          onChange={(v) => set("textAlign", v)}
        />
      )}
      {lines && <Box label="いちばん多い行の数" prefix="行" numeric valid={(v) => (typeof v === "number" ? Number.isInteger(v) && v >= 1 && v <= 1000 : isExpression(v))} value={props.maxLines} placeholder="制限なし" onChange={(v) => set("maxLines", v, "maxLines")} />}
      {lines && !unset(props.maxLines) && <Box label="入りきらないとき縮める下限" prefix="倍" numeric valid={(v) => (typeof v === "number" ? v > 0 && v <= 1 : isExpression(v))} value={props.minimumScaleFactor} placeholder="縮めない" onChange={(v) => set("minimumScaleFactor", v, "minimumScaleFactor")} />}
    </Section>
  );
}

/** 塗りと、部品全体の不透明度（Figma のレイヤーの不透明度）。− で両方を外す。 */
function Fill({ props, defaults, set, clear }: { props: JsonObject; defaults: JsonObject; set: Setter; clear(): void }): ReactElement {
  // 組み込みの塗り（ボタン）があるときは、書いていなくても塗られているので出しておく（null では消せないので − は出さない）。
  const builtin = !unset(defaults.background);
  const written = !unset(props.background) || !unset(props.opacity);
  const on = written || builtin;
  // 打った % がそのまま戻るよう、丸めは小数 2 桁まで（33.3 → 0.333 → 33.3）。
  const percent = typeof props.opacity === "number" ? Math.round(props.opacity * 10000) / 100 : undefined;
  return (
    <Section title="塗り" on={on} onAdd={() => set("background", "#FFFFFF")} onRemove={written ? clear : undefined}>
      <div style={row}>
        <ColorBox label="背景の色" value={props.background} placeholder={hint(defaults, "background", "なし")} onChange={(v, group) => set("background", v, group)} group="background" />
        <Box
          label="不透明度（部品全体、%）"
          numeric
          value={percent ?? props.opacity}
          placeholder="100"
          style={{ flex: 0.55 }}
          prefix="%"
          valid={(v) => (typeof v === "number" ? v >= 0 && v <= 100 : isExpression(v))}
          onChange={(v) => set("opacity", typeof v === "number" ? Math.round(v * 100) / 10000 : v, "opacity")}
        />
      </div>
    </Section>
  );
}

/** 角ごとの角丸のキーと、欄の名前（左右は書字方向。日本語・英語の画面での見え方で書く）。 */
const CORNER_KEYS: ReadonlyArray<readonly [string, string]> = [
  ["topStart", "左上"],
  ["topEnd", "右上"],
  ["bottomStart", "左下"],
  ["bottomEnd", "右下"],
];

/**
 * 角の丸み（12 節の `cornerRadius`）。ふだんは 1 つの欄で、⊡ で角ごとの 4 つの欄（オブジェクト）に分ける。4 つが同じ値の
 * ときだけ 1 つにまとめられる（違う角を黙って捨てないため）。
 */
function CornerInput({ value, set, placeholder }: { value: Json | undefined; set: Setter; placeholder: string }): ReactElement {
  const object = isObject(value) ? value : null;
  const [wantsSplit, setWantsSplit] = useState(object !== null);
  // オブジェクトなら角ごと。まだ何も書いていないときだけ、⊡ を押したかで決める（取り消しで数に戻ったら 1 つの欄）。
  const split = object !== null || (wantsSplit && (value === undefined || value === null));
  const corners = object ?? {};
  const values = CORNER_KEYS.map(([key]) => corners[key]);
  const mergeable = object === null || values.every((v) => JSON.stringify(v ?? 0) === JSON.stringify(values[0] ?? 0));
  const toggle = (
    <button
      type="button"
      title={split ? (mergeable ? "4 つの角をまとめる" : "角ごとに違うので、まとめられない") : "角ごとに分ける"}
      aria-label="角の丸みを角ごとに分ける"
      aria-pressed={split}
      disabled={split && !mergeable}
      onClick={() => {
        if (split) {
          // 4 つが同じ値なので、どれか 1 つを使う（どれも書いていなければ 0）。
          if (object !== null) set("cornerRadius", values[0] ?? 0, "cornerRadius");
        } else if (value !== undefined && value !== null) {
          set("cornerRadius", Object.fromEntries(CORNER_KEYS.map(([key]) => [key, value])), "cornerRadius");
        }
        setWantsSplit(!split);
      }}
      style={{ ...plain, fontSize: 13, color: split ? BLUE : "#999", opacity: split && !mergeable ? 0.4 : 1 }}
    >
      ⊡
    </button>
  );
  if (!split) {
    return (
      <>
        <Box label="角の丸み" prefix="角" numeric valid={isLength} value={value} placeholder={placeholder} onChange={(v) => set("cornerRadius", v, "cornerRadius")} />
        {toggle}
      </>
    );
  }
  const corner = ([key, text]: readonly [string, string]) => (
    <Box
      key={key}
      label={`${text}の角の丸み`}
      prefix={text}
      numeric
      valid={isLength}
      value={corners[key]}
      placeholder="0"
      onChange={(v) => {
        const next: JsonObject = { ...corners };
        if (v === undefined) delete next[key];
        else next[key] = v;
        // 4 つとも消したら、{}（角丸なしで切り抜く）を残さずにキーごと消す。
        set("cornerRadius", Object.keys(next).length === 0 ? undefined : next, "cornerRadius");
      }}
    />
  );
  return (
    <div style={{ display: "grid", gap: 6, flex: 1 }}>
      <div style={row}>
        {corner(CORNER_KEYS[0]!)}
        {corner(CORNER_KEYS[1]!)}
        {toggle}
      </div>
      <div style={{ ...row, paddingRight: 19 }}>
        {corner(CORNER_KEYS[2]!)}
        {corner(CORNER_KEYS[3]!)}
      </div>
    </div>
  );
}

function Corner({ props, defaults, set, padding }: { props: JsonObject; defaults: JsonObject; set: Setter; padding: boolean }): ReactElement {
  return (
    <Section title={padding ? "角・余白" : "角"}>
      <div style={row}>
        <CornerInput value={props.cornerRadius} set={set} placeholder={hint(defaults, "cornerRadius", "0")} />
        {!padding && <span style={{ flex: 1 }} />}
      </div>
      {padding && <PaddingInput value={props.padding} set={set} defaults={paddingParts(defaults.padding)} />}
    </Section>
  );
}

function Border({ props, set }: { props: JsonObject; set: Setter }): ReactElement {
  const border = isObject(props.border) ? props.border : null;
  const on = !unset(props.border);
  const write = (key: "width" | "color", value: Json | undefined, group?: string) => {
    const base: JsonObject = border ?? { color: "#000000" };
    set("border", withProp(base, key, value), group);
  };
  return (
    <Section title="枠線" on={on} onAdd={() => set("border", { width: 1, color: "#C6C6C8" })} onRemove={() => set("border", undefined)}>
      {border === null ? (
        <Box label="枠線（この形はここでは直せない）" numeric value={props.border} onChange={(v) => set("border", v, "border")} />
      ) : (
        <div style={row}>
          <ColorBox label="枠線の色" required value={border.color} onChange={(v, group) => v !== undefined && write("color", v, group)} group="border color" />
          <Box label="枠線の太さ" prefix="太さ" numeric valid={isLength} value={border.width} placeholder="1" style={{ flex: 0.6 }} onChange={(v) => write("width", v, "border width")} />
        </div>
      )}
    </Section>
  );
}

const TRANSITION_OPTIONS: ReadonlyArray<readonly [TransitionType | "none", string, string]> = [
  ["none", "なし", "動かさずに出し入れする"],
  ["fade", "フェード", "すっと現れ、すっと消える"],
  ["slide", "スライド", "端から滑って現れ、そちらへ滑って消える"],
  ["scale", "拡大", "少し小さい所から大きくなって現れ、縮んで消える"],
];
const EDGE_OPTIONS: ReadonlyArray<readonly [TransitionEdge, string, string]> = [
  ["top", "上", "上から（top）"],
  ["bottom", "下", "下から（bottom。標準）"],
  ["start", "始め", "書き始めの側から（start。左から右の文字なら左）"],
  ["end", "終わり", "書き終わりの側から（end）"],
];
const APPEAR_OPTIONS: ReadonlyArray<readonly [TransitionType | "none", string, string]> = [
  ["none", "なし", "画面に入っても動かさない"],
  ["fade", "フェード", "すっと現れる"],
  ["slide", "せり上がり", "端から少し滑って現れる（ふつうは下から）"],
  ["scale", "拡大", "少し小さい所から大きくなって現れる"],
];
const CURVE_LABELS: Readonly<Record<(typeof TRANSITION_CURVES)[number], string>> = { easeInOut: "なめらか（easeInOut）", easeIn: "だんだん速く（easeIn）", easeOut: "だんだん遅く（easeOut）", linear: "一定（linear）", spring: "ばね（spring）" };

/**
 * 表示（仕様 1.1 節の visible・transition・appear）。条件を書くと、出入りの動きを選べる。長さ・速さの変わり方はふだん畳む。
 * 出現の動き（初めて画面に入ったときに一度だけ動く）は条件と関わらずに選べる（長さ・速さは詳細の JSON で書く）。
 * 読み書きの決まりは show.ts。
 */
function ShowSection({ node, parent, onNode }: { node: JsonObject & { type: string }; parent: { type: string; slot: string }; onNode(node: JsonObject, group?: string): void }): ReactElement {
  const [more, setMore] = useState(false);
  const conditional = node.visible !== undefined;
  // 公開期間は visible の先頭に書く（期間とつなげない visible なら期間の欄を出さない）。
  const period = periodOf(node.visible);
  const parts = transitionParts(node.transition);
  const write = (change: Parameters<typeof withShow>[1], group?: string) => onNode(withShow(node, change), group);
  const writeParts = (next: TransitionParts | null, group?: string) => write({ transition: transitionValue(next) }, group);
  const current = typeof parts === "object" ? parts : null;
  const edge = current?.edge;
  const appearParts = transitionParts(node.appear);
  const appear = typeof appearParts === "object" ? appearParts : null;
  const writeAppear = (next: TransitionParts | null) => write({ appear: transitionValue(next) }, "appear");
  return (
    <Section title="表示">
      {period !== null && <PeriodFields period={period} onChange={(visible) => write({ visible }, "visible")} />}
      {/* 式で出し分ける条件は仕組みの欄なので、書いていなければ畳む（期間は上の欄で選ぶ）。 */}
      <Fold summary="条件で出し分ける（くわしい設定）" open={(period === null ? conditionText(node.visible) : (period.rest ?? "")) !== ""}>
        <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
          <Box
            label="出す条件（開発する人向け）"
            prefix="もし"
            value={period === null ? conditionText(node.visible) : (period.rest ?? "")}
            placeholder="いつも出す"
            valid={(v) => typeof v === "string" && isCondition(v)}
            onChange={(v) => write({ visible: period === null ? (typeof v === "string" ? conditionValue(v) : undefined) : visibleOf({ ...period, rest: typeof v === "string" ? v : null }) }, "visible")}
          />
          <span style={{ color: "#888", fontSize: 11 }}>開発する人が書く式。条件に合わないときは描かず、場所も取らない。</span>
        </div>
      </Fold>
      {conditional && (
        <>
          <span style={small}>出入りの動き</span>
          {parts === "other" ? (
            <span style={{ color: "#888", fontSize: 12 }}>この動きは開発する人が設定したので、ここでは変えられない。</span>
          ) : (
            <div style={row}>
              <Segmented label="出入りの動き" value={current?.type ?? "none"} options={TRANSITION_OPTIONS} onChange={(v) => writeParts(v === undefined || v === "none" ? null : { ...current, type: v })} />
            </div>
          )}
          {current?.type === "slide" && (
            <div style={row}>
              <Segmented label="滑ってくる辺" value={typeof edge === "string" && EDGE_OPTIONS.some(([e]) => e === edge) ? (edge as TransitionEdge) : "bottom"} options={EDGE_OPTIONS} onChange={(v) => writeParts({ ...current, edge: v === "bottom" ? undefined : v })} />
            </div>
          )}
          {current !== null && (
            <>
              <button type="button" aria-expanded={more} onClick={() => setMore(!more)} style={{ ...plain, ...row, fontSize: 11, color: "#888", textAlign: "start" }}>
                <span style={{ flex: 1 }}>長さ・速さの変わり方</span>
                <span>{more ? "⌄" : "›"}</span>
              </button>
              {more && (
                <div style={row}>
                  <Box label="動きの長さ（ミリ秒）" prefix="ms" numeric valid={(v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 10000} value={current.duration} placeholder="標準" style={{ flex: 0.6 }} onChange={(v) => writeParts({ ...current, duration: v }, "transition duration")} />
                  <Select label="速さの変わり方" value={current.curve} options={TRANSITION_CURVES.map((c) => [c, CURVE_LABELS[c]] as const)} onChange={(v) => writeParts({ ...current, curve: v })} />
                </div>
              )}
            </>
          )}
          {current !== null && !transitionWorksIn(parent.type, parent.slot) && (
            <span style={{ color: "#b3261e", fontSize: 11 }}>動きが効くのは、縦・横・重ねる枠とスクロールのすぐ中の部品だけ。ここでは動かさずに出し入れする。</span>
          )}
        </>
      )}
      <span style={small}>出現の動き</span>
      {appearParts === "other" ? (
        <span style={{ color: "#888", fontSize: 12 }}>この動きは開発する人が設定したので、ここでは変えられない。</span>
      ) : (
        <div style={row}>
          <Segmented label="出現の動き" value={appear?.type ?? "none"} options={APPEAR_OPTIONS} onChange={(v) => writeAppear(v === undefined || v === "none" ? null : { ...appear, type: v })} />
        </div>
      )}
      {appear?.type === "slide" && (
        <div style={row}>
          <Segmented label="出てくる辺" value={typeof appear.edge === "string" && EDGE_OPTIONS.some(([e]) => e === appear.edge) ? (appear.edge as TransitionEdge) : "bottom"} options={EDGE_OPTIONS} onChange={(v) => writeAppear({ ...appear, edge: v === "bottom" ? undefined : v })} />
        </div>
      )}
      <span style={{ color: "#888", fontSize: 11 }}>初めて画面の見える範囲に入ったときに一度だけ動く（スクロールで現れる節など）。</span>
    </Section>
  );
}

/** 開発者向け（id・データ・JSON）。ふだんは畳む。 */
function Detail({ children }: { children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <section style={sectionStyle} aria-label="詳細">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ ...plain, ...row, fontWeight: 600, fontSize: 12, color: open ? "#1e1e1e" : "#999", textAlign: "start" }}>
        <span style={{ flex: 1 }}>開発者向け（名前・データ・中身）</span>
        <span>{open ? "⌄" : "›"}</span>
      </button>
      {open && children}
    </section>
  );
}

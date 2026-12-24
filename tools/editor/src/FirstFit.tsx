// firstFit（仕様 13 節「入るほうを描く」）の簡易表示。候補を全部組み立て、入る最初の 1 つだけを見せる。
import { createContext, useContext, useLayoutEffect, useRef, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";

/**
 * 測る・隠すために書き換えたスタイルを、後で元に戻す。React が描き直しで書いた値は残す（自分の書いた値のままのものだけを戻す）。
 */
class Styles {
  private readonly saved: Array<{ el: HTMLElement; key: string; before: string; after: string }> = [];

  /** キーは CSS の名前（`min-width`）。 */
  set(el: HTMLElement, values: Record<string, string>): void {
    for (const [key, value] of Object.entries(values)) {
      const before = el.style.getPropertyValue(key);
      el.style.setProperty(key, value);
      this.saved.push({ el, key, before, after: el.style.getPropertyValue(key) });
    }
  }

  restore(): void {
    for (const { el, key, before, after } of this.saved.reverse()) if (el.style.getPropertyValue(key) === after) el.style.setProperty(key, before);
    this.saved.length = 0;
  }
}

/** React の形のスタイル（`alignSelf`・`flex: "1 1 0"`・数の 0）を、CSS の名前と値にする（`flex` は 3 つに分ける）。 */
export function cssOf(style: CSSProperties): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined || value === null) continue;
    if (key === "flex") [out["flex-grow"], out["flex-shrink"], out["flex-basis"]] = String(value).split(" ") as [string, string, string]; // expands・fitFrame は "1 1 0" の形だけを返す
    else out[key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)] = typeof value === "number" && value !== 0 ? `${value}px` : String(value);
  }
  return out;
}

/** 主軸の残りを分け合う子（`flex: 1 1 0`）か。 */
function shares(el: HTMLElement): boolean {
  return el.style.flexGrow === "1" && el.style.flexBasis.startsWith("0");
}

/**
 * 候補 `cell` を、`horizontal` の向きに上限なしで測った長さ（transform 前の値）。残りを分け合う子は、いちばん長い子の長さにそろえて数える
 * （描くときに等分になっても、どの子も入る長さ。端末と同じ）。
 */
function lengthOf(cell: HTMLElement, horizontal: boolean): number {
  const styles = new Styles();
  const size = horizontal ? "width" : "height";
  const direction = horizontal ? "row" : "column";
  try {
    // 固定の大きさはそのまま、fill（100%）・指定の無いものは中身の長さで測る。
    const fixed = cell.style.getPropertyValue(size).endsWith("px");
    styles.set(cell, { position: "absolute", visibility: "hidden", ...(fixed ? {} : { [size]: "max-content" }) });
    // 入りきらず縮めて描いた文字（FitText）は、縮める前の大きさで測る（端末も、上限なしで測るときは縮めない）。
    for (const text of [cell, ...Array.from(cell.querySelectorAll<HTMLElement>("[data-fit-base]"))]) {
      if (text.dataset.fitBase !== undefined && text.style.fontSize === text.dataset.fitApplied) styles.set(text, { "font-size": text.dataset.fitBase });
    }
    // 上限（maxWidth・maxHeight）のある、残りを分け合う子を持つ並びと fill は、上限の長さになる。
    const cap = (el: HTMLElement) => {
      const max = el.style.getPropertyValue(`max-${size}`);
      if (max.endsWith("px")) styles.set(el, { [size]: max });
    };
    // 内側の並びから順にそろえる（外側は、そろえた後の長さで測る）。
    for (const line of Array.from(cell.querySelectorAll<HTMLElement>("*")).reverse().concat(cell)) {
      if (line.style.getPropertyValue(size) === "100%") cap(line);
      if (line.style.display !== "flex" || (line.style.flexDirection || "row") !== direction) continue;
      const sharing = Array.from(line.children).filter((c): c is HTMLElement => c instanceof HTMLElement && shares(c));
      if (sharing.length === 0) continue;
      for (const child of sharing) styles.set(child, { "flex-grow": "0", "flex-shrink": "0", "flex-basis": "auto", [size]: "max-content" });
      const longest = Math.max(...sharing.map((c) => (horizontal ? c.offsetWidth : c.offsetHeight)));
      for (const child of sharing) styles.set(child, { [`min-${size}`]: `${longest}px` });
      if (!line.style.getPropertyValue(size).endsWith("px")) cap(line);
    }
    return horizontal ? cell.offsetWidth : cell.offsetHeight;
  } finally {
    styles.restore();
  }
}

/** 箱の中の候補ごとの要素。候補の後ろには印（`data-fit-end`）があり、出ていない子（`visible` が偽）は要素が無い（null）。 */
function candidatesOf(el: HTMLElement): Array<HTMLElement | null> {
  const out: Array<HTMLElement | null> = [];
  let current: HTMLElement | null = null;
  for (const child of Array.from(el.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.dataset.fitEnd === undefined) current ??= child;
    else {
      out.push(current);
      current = null;
    }
  }
  return out;
}

/** 重ねられる firstFit の段数（自分を含む）。端末の `maxDepth` と同じ。これより深いものは測らず、最後の候補を出す。 */
const MAX_DEPTH = 4;
/** 外側に重なった firstFit の数。 */
const FitDepth = createContext(0);

/**
 * 候補（子）を全部組み立て、入る最初の 1 つだけを出す。描くたびと大きさが変わるたびに測り直す。
 * `forced` は、選んでいる部品のある候補の番号（隠れたままでは直せないので、入らなくても出す）。`unbounded` なら上限が無いので最初の候補を出す。
 * `frames` は、候補ごとの、それを出したときに箱に足すスタイル（親いっぱいに広がる候補なら箱も広げる）。
 */
export function FirstFit({
  horizontal,
  unbounded,
  forced,
  frames,
  ...rest
}: { horizontal: boolean; unbounded: boolean; forced: number | null; frames: Array<Record<string, string>>; children?: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const depth = useContext(FitDepth) + 1;
  // 描くたびに測る（FitText と同じ）。隠した・広げたスタイルは、次に測る前に元へ戻す。
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const shown = new Styles();
    const items = candidatesOf(el);
    const last = items.findLastIndex((item) => item !== null);
    const show = (chosen: number) => {
      items.forEach((item, i) => item !== null && i !== chosen && shown.set(item, { display: "none" }));
      if (chosen >= 0) shown.set(el, frames[chosen] ?? {});
    };
    const choose = () => {
      shown.restore();
      if (forced !== null && items[forced]) return show(forced);
      if (depth > MAX_DEPTH) return show(last);
      if (unbounded) return show(items.findIndex((item) => item !== null));
      // 使ってよい長さは、箱を親いっぱいに広げ、候補を全部隠して測る（候補が箱を広げないように）。
      const limits = new Styles();
      for (const item of items) if (item !== null) limits.set(item, { display: "none" });
      // 中身に合わせて縮む親（大きさの無い column・外側の firstFit など）も、大きさの決まった所まで一緒に広げる。
      const size = horizontal ? "width" : "height";
      for (let at: HTMLElement | null = el; at !== null && at.style.display !== "" && at.style.getPropertyValue(size) === "" && !shares(at); at = at.parentElement)
        limits.set(at, { "align-self": "stretch", [size]: "100%" });
      const css = getComputedStyle(el);
      const edges = horizontal ? [css.paddingLeft, css.paddingRight] : [css.paddingTop, css.paddingBottom];
      const limit = (horizontal ? el.clientWidth : el.clientHeight) - edges.reduce((sum, edge) => sum + (Number.parseFloat(edge) || 0), 0);
      limits.restore();
      show(items.findIndex((item, i) => item !== null && (i === last || lengthOf(item, horizontal) <= limit + 0.5)));
    };
    choose();
    const parent = el.parentElement;
    const sizeOf = () => (parent === null ? 0 : horizontal ? parent.clientWidth : parent.clientHeight);
    let before = sizeOf();
    const observer =
      parent === null || typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (sizeOf() === before) return;
            before = sizeOf();
            choose();
          });
    if (parent !== null) observer?.observe(parent);
    return () => {
      observer?.disconnect();
      shown.restore();
    };
  });
  return (
    <FitDepth.Provider value={depth}>
      <div ref={ref} {...rest} />
    </FitDepth.Provider>
  );
}

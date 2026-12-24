// 表（table）のセルをブラウザで測り、端末と同じ決め方（table-widths.ts）の列の幅にする配管。

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { columnWidths, keepsOneLine } from "./table-widths.ts";

/**
 * [box]（表を包む枠）と [table] に付けて使う。測れるまで（と、[on] が false の間）は null。
 * [content] は幅に効く中身を表す文字で、変わったら測り直す。
 */
export function useColumnWidths(on: boolean, fixed: ReadonlyArray<number | undefined>, content: string): { box: RefObject<HTMLDivElement | null>; table: RefObject<HTMLTableElement | null>; widths: number[] | null } {
  const box = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const [widths, setWidths] = useState<number[] | null>(null);
  const fixedKey = JSON.stringify(fixed.map((width) => width ?? null));
  useLayoutEffect(() => {
    const [outer, element] = [box.current, table.current];
    if (!on || outer === null || element === null) return setWidths(null);
    const fixedWidths = JSON.parse(fixedKey) as Array<number | null>;
    const measure = () => {
      const { natural, words } = oneLineWidths(element, fixedWidths.length);
      const measured = columnWidths(natural, words, fixedWidths, availableWidth(outer, element));
      setWidths((old) => (old !== null && old.length === measured.length && old.every((width, i) => Math.abs(width - (measured[i] ?? 0)) < 0.1) ? old : measured));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // 枠の幅が変わったときだけ測り直す（高さは、測った結果で変わる）。
    let last = outer.clientWidth;
    const observer = new ResizeObserver(() => {
      if (outer.clientWidth === last) return;
      last = outer.clientWidth;
      measure();
    });
    observer.observe(outer);
    // 書体が後から届くと字の幅が変わる。
    let live = true;
    void document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [on, fixedKey, content]);
  return { box, table, widths };
}

/** 表が親いっぱいのときの枠の幅（表の中身の幅に引きずられない幅）。 */
function availableWidth(outer: HTMLElement, element: HTMLElement): number {
  const { width, tableLayout } = element.style;
  element.style.width = "100%";
  element.style.tableLayout = "fixed";
  // clientWidth は余白（padding）を含むので引く。
  const { paddingLeft, paddingRight } = getComputedStyle(outer);
  const available = outer.clientWidth - (Number.parseFloat(paddingLeft) || 0) - (Number.parseFloat(paddingRight) || 0);
  element.style.width = width;
  element.style.tableLayout = tableLayout;
  return available;
}

/** 列ごとの、1 行で描いた幅（全部のセルと、折り返すと読めない語のセルだけ。キャンバスの拡大・縮小に依らない CSS の画素）。描いた表は動かさず、見えない写しで測る。 */
function oneLineWidths(element: HTMLTableElement, count: number): { natural: number[]; words: number[] } {
  const copy = element.cloneNode(true) as HTMLTableElement;
  copy.querySelector("colgroup")?.remove();
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", insetBlockStart: "0", insetInlineStart: "0", width: "max-content", minWidth: "0", tableLayout: "auto" });
  const cells = [...copy.querySelectorAll<HTMLElement>("td")];
  for (const cell of cells) Object.assign(cell.style, { width: "auto", whiteSpace: "pre", position: "static" });
  // 端数の切り捨てで 1 文字だけ折り返さないように、少し足す。
  const read = () =>
    [...(copy.rows[0]?.cells ?? [])].slice(0, count).map((cell) => {
      const width = Number.parseFloat(getComputedStyle(cell).width);
      return Number.isFinite(width) ? width + 0.5 : 0;
    });
  element.after(copy);
  const natural = read();
  for (const cell of cells) if (!keepsOneLine(cell.textContent ?? "")) cell.replaceChildren();
  const words = read();
  copy.remove();
  return { natural, words };
}

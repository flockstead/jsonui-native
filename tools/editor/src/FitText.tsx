// maxLines の行に入りきらない文字を、字の大きさを縮めて入れて描く枠（仕様 12 節の minimumScaleFactor。決め方は preview-fit.ts）。
import { useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { fitScale } from "./preview-fit.ts";

/**
 * 字の大きさを書いた要素（枠と spans の部分）の、縮める前の大きさ。React が描くたびに書く値（style.fontSize）を元にし、
 * 最後に縮めて書いた値（data-fit-applied）と違えば React が書き直したとみなして取り直す（大きさを変えた・戻した）。
 */
function baseOf(el: HTMLElement): string | undefined {
  const now = el.style.fontSize;
  if (now === "") return undefined;
  if (el.dataset.fitBase === undefined || now !== el.dataset.fitApplied) el.dataset.fitBase = now;
  return el.dataset.fitBase;
}

/** 縮める前の大きさに `scale` を掛けた大きさにする。 */
function applyScale(root: HTMLElement, scale: number): void {
  for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))]) {
    const base = baseOf(el);
    if (base === undefined) continue;
    const size = Number.parseFloat(base);
    if (!Number.isFinite(size)) continue;
    el.style.fontSize = `${size * scale}px`;
    el.dataset.fitApplied = el.style.fontSize;
  }
}

/** 縮めた大きさを元に戻し、覚えた値を消す（縮める指定を外したとき）。 */
function restore(root: HTMLElement): void {
  for (const el of [root, ...Array.from(root.querySelectorAll<HTMLElement>("[data-fit-base]"))]) {
    const base = el.dataset.fitBase;
    if (base === undefined) continue;
    if (el.style.fontSize === el.dataset.fitApplied) el.style.fontSize = base;
    delete el.dataset.fitBase;
    delete el.dataset.fitApplied;
  }
}

/**
 * 入りきらないか。1 行の文字（折り返さない書き方）は、「…」で切っても中身の幅（Range の幅）が枠の中の幅を超えるかで見る
 * （scrollWidth は整数に丸めるので、0.5 px 足りないだけで「…」になるのを見落とす）。行の数で切る文字は、隠れた行があるか（scrollHeight）で見る。
 * キャンバスの拡大・縮小（transform）に左右されないよう、幅は transform 前の値（offsetWidth・計算済みの padding と border）で比べる。
 * 幅に上限が無い所（横の scroll・marquee の中）では入りきらないことが無いので縮めない（端末も同じ）。
 */
function overflowing(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  if (style.whiteSpace !== "pre" && style.whiteSpace !== "nowrap") return el.scrollHeight > el.clientHeight + 0.5;
  const range = document.createRange();
  range.selectNodeContents(el);
  const zoom = el.offsetWidth > 0 ? el.getBoundingClientRect().width / el.offsetWidth : 1;
  const edges = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;
  const inner = el.offsetWidth - edges.reduce((sum, key) => sum + (Number.parseFloat(style[key]) || 0), 0);
  return range.getBoundingClientRect().width / (zoom || 1) > inner + 0.01;
}

/**
 * `factor` が無ければふつうの div（前に縮めていれば元に戻す）。あれば描くたびと親の幅が変わるたびに測り直して縮める。
 * `clip` があれば、その高さより下の行を … なしで切る（仕様 12 節の textOverflow）。
 * 選ぶ印・押す・つかむ（Node が付ける data-path・onClick など）は div に渡す。
 */
export function FitText({ factor, clip, children, ...rest }: { factor: number | undefined; clip?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  // 描くたびに測るので、ref のコールバック（付けたときだけ呼ばれる）でなく layout effect のまま。
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    if (factor === undefined) {
      restore(el);
      return;
    }
    const fit = () => {
      const scale = fitScale(factor, (s) => {
        applyScale(el, s);
        return overflowing(el);
      });
      applyScale(el, scale);
    };
    fit();
    const parent = el.parentElement;
    if (parent === null || typeof ResizeObserver === "undefined") return;
    let width = parent.clientWidth;
    const observer = new ResizeObserver(() => {
      if (parent.clientWidth === width) return;
      width = parent.clientWidth;
      fit();
    });
    observer.observe(parent);
    return () => observer.disconnect();
  });
  return (
    <div ref={ref} {...rest}>
      {clip === undefined ? children : <div style={{ maxHeight: clip, overflow: "hidden" }}>{children}</div>}
    </div>
  );
}

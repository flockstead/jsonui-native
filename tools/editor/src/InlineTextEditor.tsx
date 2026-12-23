// キャンバスの文字をその場で直す欄。ダブルクリックした部品の上に、同じ大きさ・同じ書体で重ねる。
// Enter（変換の確定は除く）か外を押すと決める、Esc でやめる。Shift+Enter は改行。

import { useRef, useState, type CSSProperties, type ReactElement } from "react";
import { focusAndSelectOnMount } from "./dom-refs.ts";

/** 重ねる位置と見た目（枠の中の座標。枠の拡大・縮小は外して測る）。 */
export interface InlineBox {
  left: number;
  top: number;
  width: number;
  height: number;
  /** 左の端から、画面の枠の右の端まで。 */
  maxWidth: number;
  font: CSSProperties;
}

/** 部品 [element] の位置と書体を、枠 [frame]（幅 frameWidth で描いている）の中の値に直す。 */
export function inlineBox(element: HTMLElement, frame: HTMLElement, frameWidth: number): InlineBox {
  const outer = frame.getBoundingClientRect();
  const inner = element.getBoundingClientRect();
  const zoom = outer.width > 0 ? outer.width / frameWidth : 1;
  const style = getComputedStyle(element);
  return {
    left: (inner.left - outer.left) / zoom,
    top: (inner.top - outer.top) / zoom,
    width: inner.width / zoom,
    height: inner.height / zoom,
    maxWidth: (outer.right - inner.left) / zoom,
    font: { fontSize: style.fontSize, fontWeight: style.fontWeight, fontFamily: style.fontFamily, lineHeight: style.lineHeight, textAlign: style.textAlign as CSSProperties["textAlign"], color: style.color, letterSpacing: style.letterSpacing },
  };
}

export function InlineTextEditor({ box, initial, onDone }: { box: InlineBox; initial: string; onDone(value: string | null): void }): ReactElement {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (result: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(result);
  };
  return (
    <textarea
      ref={focusAndSelectOnMount}
      aria-label="文字を直す"
      className="nodrag nopan nowheel"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        // 日本語の変換の確定の Enter では決めない。
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          finish(null);
        } else if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          finish(value);
        }
      }}
      style={{
        position: "absolute",
        left: box.left - 2,
        top: box.top - 2,
        // 打つにつれて、画面の右の端まで広がる（元の文字が短くても、長い文を見ながら打てる）。
        minWidth: Math.max(box.width, 40) + 4,
        maxWidth: Math.max(box.maxWidth, box.width, 40) + 4,
        minHeight: box.height + 4,
        boxSizing: "border-box",
        padding: 1,
        margin: 0,
        border: "2px solid #2b6cff",
        borderRadius: 2,
        background: "#fff",
        resize: "none",
        overflow: "hidden",
        zIndex: 10,
        fieldSizing: "content",
        ...box.font,
        color: "#1e1e1e",
      } as CSSProperties}
    />
  );
}

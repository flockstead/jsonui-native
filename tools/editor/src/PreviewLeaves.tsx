// 画面の簡易表示（ScreenPreview.tsx）の葉の部品（progress・slider・skeleton・confetti・image）。1 ファイル 1,000 行の決まりのために分けた。

import { useState, type CSSProperties, type ReactElement } from "react";
import type { Json, JsonObject } from "./json.ts";
import { color, placeholder, show, type PartAttributes, type Platform } from "./preview-style.ts";
import { confettiPieces, DEFAULT_CONFETTI_COLORS, STILL_MILLISECONDS } from "./confetti.ts";
import { resolve, type Scope } from "./sample.ts";
import { useSizeObserver } from "./dom-refs.ts";

/** 取得したデータの目印の見た目（文字の中に置く）。 */
export const chip: CSSProperties = {
  // 文字の色は部品のまま（濃い色のボタンの上でも読める）。淡い青の地と枠で、取得したデータの所と分かるようにする。
  background: "rgba(43,108,255,.16)",
  boxShadow: "inset 0 0 0 1px rgba(43,108,255,.45)",
  borderRadius: 4,
  padding: "0 4px",
  fontSize: "0.8em",
  fontWeight: 500,
  fontStyle: "normal",
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
  whiteSpace: "nowrap",
};

/** 取得したデータの所であることを示す小さな札（画像・list・async の枠の上に重ねる）。 */
export const badge: CSSProperties = {
  ...chip,
  position: "absolute",
  top: 6,
  left: 6,
  fontSize: 11,
  color: "#1f5ad6",
  background: "rgba(232,240,255,.94)",
  pointerEvents: "none",
  zIndex: 1,
};

/** 進み具合の既定の色（iOS はアクセントの青と薄い灰の溝、Android は Material 3 の primary と secondaryContainer）。 */
const PROGRESS_COLORS: Record<Platform, { tint: string; track: string }> = {
  ios: { tint: "#007AFF", track: "rgba(120, 120, 128, 0.2)" },
  android: { tint: "#6750A4", track: "#E8DEF8" },
};

/**
 * 進み具合（`progress`）。バーは高さ 4 の溝に進んだ分を塗り、円は 40×40・太さ 4 の輪を 12 時から塗る。
 * 値が 0〜1 の数でなければ（式の見本が無い・終わりの見えない形）、動きの一コマとして 3 割を塗る。
 */
export function ProgressView({ value, circle, color: tint, track, platform, grow: growStyle, style, ...rest }: { value: Json | undefined; circle: boolean; color: string | undefined; track: string | undefined; platform: Platform; grow: CSSProperties; style: CSSProperties } & PartAttributes): ReactElement {
  const defaults = PROGRESS_COLORS[platform];
  const fillColor = tint ?? defaults.tint;
  const trackColor = track ?? defaults.track;
  const known = typeof value === "number" && Number.isFinite(value);
  const amount = known ? Math.min(Math.max(value, 0), 1) : 0.3;
  if (circle) {
    const r = 18;
    const length = 2 * Math.PI * r;
    return (
      // 輪は 40×40 のまま。width・height は外枠だけを決め、輪は左上に置く（端末と同じ）。
      <div {...rest} style={{ flexShrink: 0, ...style }}>
        <svg width={40} height={40} viewBox="0 0 40 40" style={{ display: "block" }} role="progressbar" aria-valuemin={0} aria-valuemax={1} aria-valuenow={known ? amount : undefined}>
          {known && <circle cx={20} cy={20} r={r} fill="none" stroke={trackColor} strokeWidth={4} />}
          <circle cx={20} cy={20} r={r} fill="none" stroke={fillColor} strokeWidth={4} strokeLinecap="round" strokeDasharray={`${length * (known ? amount : 0.75)} ${length}`} transform="rotate(-90 20 20)" />
        </svg>
      </div>
    );
  }
  return (
    <div {...rest} style={{ ...growStyle, ...style, flexShrink: 0 }}>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={1} aria-valuenow={known ? amount : undefined} style={{ height: 4, borderRadius: 2, background: trackColor, overflow: "hidden" }}>
        <div style={{ width: `${amount * 100}%`, height: "100%", borderRadius: 2, background: fillColor, marginInlineStart: known ? 0 : "20%" }} />
      </div>
    </div>
  );
}

/**
 * スライダー（slider）。iOS は標準の Slider の形（細い溝と白い丸いつまみ）、Android は Material 3 の形（高さ 16 の溝と縦長のつまみ）。
 * 位置は bind の state の値（範囲なら [下限, 上限]）。読めなければ min（範囲なら min〜max）に置く。刻みは合わせない（見た目の目安）。
 */
export function SliderView({ props, bound, scope, platform, grow: growStyle, style, ...rest }: { props: JsonObject; bound: Json | null; scope: Scope; platform: Platform; grow: CSSProperties; style: CSSProperties } & PartAttributes): ReactElement {
  const num = (v: Json | undefined, d: number): number => {
    const r = resolve(v, scope);
    return typeof r === "number" && Number.isFinite(r) ? r : d;
  };
  const min = num(props.min, 0);
  const max = Math.max(num(props.max, 1), min);
  const range = resolve(props.range, scope) === true;
  const tint = color(props.tint) ?? PROGRESS_COLORS[platform].tint;
  const track = PROGRESS_COLORS[platform].track;
  const at = (v: number): number => (max > min ? Math.min(Math.max((v - min) / (max - min), 0), 1) : 0);
  const a = Array.isArray(bound) && bound.length === 2 ? bound[0] : null;
  const b = Array.isArray(bound) && bound.length === 2 ? bound[1] : null;
  const pair = typeof a === "number" && typeof b === "number";
  const from = range && pair ? at(Math.min(a, b)) : 0;
  const to = range ? (pair ? at(Math.max(a, b)) : 1) : at(typeof bound === "number" ? bound : min);
  const thumbs = range ? [from, to] : [to];
  if (platform === "ios") {
    // つまみ 28 の中心は、両端から 14 内側を動く。
    const left = (f: number): string => `calc(14px + (100% - 28px) * ${f})`;
    return (
      <div {...rest} style={{ position: "relative", height: 28, ...growStyle, ...style, flexShrink: 0 }} role="slider" aria-valuemin={min} aria-valuemax={max}>
        <div style={{ position: "absolute", top: 12, left: 0, right: 0, height: 4, borderRadius: 2, background: track }} />
        <div style={{ position: "absolute", top: 12, left: range ? left(from) : 0, width: range ? `calc((100% - 28px) * ${to - from})` : left(to), height: 4, borderRadius: 2, background: tint }} />
        {thumbs.map((f, i) => (
          <div key={i} style={{ position: "absolute", top: 0, left: `calc(${left(f)} - 14px)`, width: 28, height: 28, borderRadius: "50%", background: "#fff", boxShadow: "0 2px 4px rgba(0,0,0,.15), 0 0 0 0.5px rgba(0,0,0,.04)" }} />
        ))}
      </div>
    );
  }
  // つまみ 4 の中心は、両端から 2 内側を動く。つまみと溝の間は 6 空ける。
  const center = (f: number): string => `calc(2px + (100% - 4px) * ${f})`;
  const segment = (a: string, b: string, fill: string, key: string): ReactElement => (
    <div key={key} style={{ position: "absolute", top: 14, height: 16, left: a, width: `max(0px, calc(${b} - ${a}))`, borderRadius: 8, background: fill }} />
  );
  const edges = range
    ? [segment("0px", `calc(${center(from)} - 8px)`, track, "a"), segment(`calc(${center(from)} + 8px)`, `calc(${center(to)} - 8px)`, tint, "b"), segment(`calc(${center(to)} + 8px)`, "100%", track, "c")]
    : [segment("0px", `calc(${center(to)} - 8px)`, tint, "a"), segment(`calc(${center(to)} + 8px)`, "100%", track, "b")];
  return (
    <div {...rest} style={{ position: "relative", height: 44, ...growStyle, ...style, flexShrink: 0 }} role="slider" aria-valuemin={min} aria-valuemax={max}>
      {edges}
      {thumbs.map((f, i) => (
        <div key={i} style={{ position: "absolute", top: 0, left: `calc(${center(f)} - 2px)`, width: 4, height: 44, borderRadius: 2, background: tint }} />
      ))}
    </div>
  );
}

/**
 * スケルトン（`skeleton`）。端末と同じ大きさで描く（文字の行は高さ 12・間 8、2 行以上の最後の行は 6 割の幅。箱は高さ 16、丸は 40×40）。
 * キャンバスでは明滅させない（動きの一コマとして、いちばん明るい形を出す）。
 */
export function SkeletonView({ shape, lines, color: fill, sizedHeight, sized, grow: growStyle, style, ...rest }: { shape: Json | undefined; lines: Json | undefined; color: string | undefined; sizedHeight: boolean; sized: boolean; grow: CSSProperties; style: CSSProperties } & PartAttributes): ReactElement {
  const background = fill ?? "rgba(120, 120, 128, 0.2)";
  if (shape === "rect") {
    return <div aria-hidden {...rest} style={{ ...growStyle, ...style, flexShrink: 0, alignSelf: "stretch", ...(sizedHeight ? {} : { height: 16 }) }}><div style={{ width: "100%", height: "100%", borderRadius: 8, background }} /></div>;
  }
  if (shape === "circle") {
    return <div aria-hidden {...rest} style={{ flexShrink: 0, ...style, ...(sized ? { aspectRatio: "1" } : { width: 40, height: 40 }) }}><div style={{ width: "100%", height: "100%", borderRadius: "50%", background }} /></div>;
  }
  const count = typeof lines === "number" && Number.isInteger(lines) && lines >= 1 && lines <= 20 ? lines : 1;
  return (
    <div aria-hidden {...rest} style={{ ...growStyle, ...style, flexShrink: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} style={{ height: 12, borderRadius: 4, background, width: count > 1 && i === count - 1 ? "60%" : "100%" }} />
      ))}
    </div>
  );
}

/** `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA` を `#RRGGBBAA` に。読めなければ null（式・トークンはキャンバスでは読まない）。 */
function rgbaHex(value: Json | undefined): string | null {
  if (typeof value !== "string" || !/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value)) return null;
  const digits = value.slice(1);
  const full = digits.length <= 4 ? [...digits].map((d) => d + d).join("") : digits;
  return ("#" + full + (full.length === 6 ? "FF" : "")).toUpperCase();
}

/**
 * 紙吹雪（`confetti`）。端末と同じ式（`confetti.ts`）で、舞い始めて `STILL_MILLISECONDS` の一コマを描く。枠の外へ出た片は切る。
 * 色は書いた色が全部読めたときだけ使い、式・トークンを含むときは既定の色で描く。
 */
export function ConfettiView({ props, scope, style, ...rest }: { props: JsonObject; scope: Scope; style: CSSProperties } & PartAttributes): ReactElement {
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const box = useSizeObserver(setSize);
  const int = (v: Json | undefined, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback);
  const raw = resolve(props.colors, scope);
  const listed = Array.isArray(raw) && raw.length >= 1 && raw.length <= 16 ? raw.map(rgbaHex) : [];
  const colors = listed.length > 0 && listed.every((c) => c !== null) ? (listed as string[]) : DEFAULT_CONFETTI_COLORS;
  const duration = resolve(props.duration, scope);
  const pieces = confettiPieces(
    {
      count: int(resolve(props.count, scope), 1, 300, 100),
      colors,
      origin: resolve(props.origin, scope) === "top" ? "top" : "bottom",
      duration: typeof duration === "number" && duration >= 1000 && duration <= 10000 ? duration : 4000,
      seed: int(resolve(props.seed, scope), 0, 4294967295, 0),
    },
    size.width,
    size.height,
    STILL_MILLISECONDS,
  );
  return (
    <div ref={box} aria-hidden {...rest} style={{ ...style, position: "relative", overflow: "hidden" }}>
      <svg width={size.width} height={size.height} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        {pieces.map((piece) => {
          const transform = `translate(${piece.x} ${piece.y}) rotate(${(piece.rotation * 180) / Math.PI}) scale(1 ${piece.squash})`;
          return piece.shape === "circle" ? (
            <ellipse key={piece.index} rx={piece.width / 2} ry={piece.height / 2} fill={piece.color} transform={transform} />
          ) : (
            <rect key={piece.index} x={-piece.width / 2} y={-piece.height / 2} width={piece.width} height={piece.height} fill={piece.color} transform={transform} />
          );
        })}
      </svg>
    </div>
  );
}

/** 画像の URL として読み込むもの（http・https と、埋めた画像の data:image。式・トークンは読み込まず、見本の枠を出す）。 */
function imageSource(url: Json | undefined): string | null {
  if (typeof url !== "string" || url.includes("${")) return null;
  if (/^data:image\/(?:svg\+xml|png|jpeg|webp|gif)[;,]/i.test(url)) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** 画像。URL の画像を読み込んで描く（fit は全体を収める、fill は枠を埋めて切り抜く）。読めなければ見本の枠と URL。unchosen はまだ写真を選んでいないか（書いてある値で決める。式の結果が空なのとは分ける）。 */
export function ImageView({ url, unchosen = false, pending = null, contentMode, alt, style, ...rest }: { url: Json | undefined; unchosen?: boolean; pending?: string | null; contentMode: Json | undefined; alt: Json | undefined; style: CSSProperties } & PartAttributes): ReactElement {
  const source = unchosen ? null : imageSource(url);
  const [failed, setFailed] = useState<string | null>(null);
  if (pending !== null) {
    // 取得した URL の画像。何の画像が入るかを出す（大きさは実機と同じく props で決まる）。
    return (
      <div {...rest} style={{ position: "relative", minHeight: 48, minWidth: 48, background: "repeating-linear-gradient(135deg,#eef2fb 0 10px,#e4eaf7 10px 20px)", ...style }}>
        <span style={badge}>{pending}</span>
      </div>
    );
  }
  if (source === null || failed === source) {
    return (
      <div {...rest} style={{ ...placeholder, overflow: "hidden", overflowWrap: "anywhere", ...style }}>
        {unchosen ? "写真をまだ選んでいません" : `${source === null ? "画像" : "画像を読み込めない"} ${show(url)}`}
      </div>
    );
  }
  return (
    <img
      src={source}
      alt={typeof alt === "string" ? alt : ""}
      loading="lazy"
      referrerPolicy="no-referrer"
      draggable={false} {...rest}
      onError={() => setFailed(source)}
      style={{ display: "block", maxWidth: "100%", objectFit: contentMode === "fill" ? "cover" : "contain", ...style }}
    />
  );
}

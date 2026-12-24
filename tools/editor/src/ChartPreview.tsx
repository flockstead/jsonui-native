// グラフ（chart）のエディタの見た目。端末の描き方（仕様 13 節「グラフ」）に近い SVG で描く（近似：目盛りの決め方は端末と同じ
// 1・2・5 の刻みだが、文字の大きさ・名前の間引き・凡例の折り返しはブラウザの並べ方に任せる）。
import { useTextScale } from "./preview-context.ts";
import { useId, type CSSProperties, type ReactElement } from "react";
import { isObject, type Json } from "./json.ts";
import { chartAxis, chartSmooth } from "./chart-layout.ts";
import { color, type PartAttributes } from "./preview-style.ts";

const PALETTE = ["#4E79A7", "#F28E2B", "#E15759", "#76B7B2", "#59A14F", "#EDC948", "#B07AA1", "#FF9DA7"];
const MAX_ITEMS = 200;
const MAX_SERIES = 8;
const DEFAULT_HEIGHT = 200;
const AXIS_TEXT = "#6b6b70";

const paletteColor = (i: number): string => PALETTE[i % PALETTE.length] ?? "#4E79A7";

type Variant = "bar" | "line" | "area" | "pie" | "donut";
type Kind = "bar" | "line" | "area";

/** 点を通る線の SVG のパス（`move` なら M から、でなければ L でつないでから）。`smooth` なら値 [values] から 3 次曲線にする。 */
function linePath(points: { x: number; y: number }[], values: number[], y: (v: number) => number, smooth: boolean, move: boolean): string {
  const [first] = points;
  if (first === undefined) return "";
  let d = `${move ? "M" : "L"} ${first.x} ${first.y}`;
  if (!smooth || points.length <= 2) return d + points.slice(1).map((p) => ` L ${p.x} ${p.y}`).join("");
  chartSmooth(values).forEach(([c1, c2], i) => {
    const a = points[i] ?? first;
    const b = points[i + 1] ?? first;
    d += ` C ${a.x + (b.x - a.x) / 3} ${y(c1)} ${a.x + ((b.x - a.x) * 2) / 3} ${y(c2)} ${b.x} ${b.y}`;
  });
  return d;
}

function lookUp(item: Json, path: string): Json | undefined {
  let current: Json | undefined = item;
  for (const segment of path.split(".")) {
    if (Array.isArray(current)) current = current[Number(segment)];
    else if (isObject(current)) current = current[segment];
    else return undefined;
  }
  return current;
}

function tickText(value: number, digits: number, prefix: string, suffix: string): string {
  const body = Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const negative = value < 0 && Number(body.replace(/,/g, "")) !== 0;
  return `${negative ? "-" : ""}${prefix}${body}${suffix}`;
}

/**
 * グラフ（`chart`）。幅は親いっぱい（`grow` と `style`）、高さは書かなければ 200。項目の名前と値は `label`・`series` の `value` の
 * パスで引く。`items` が見本の配列でなければ（取得したデータなど）、枠だけを描く。
 */
export function ChartView({ props: p, style, grow, ...rest }: { props: Record<string, Json | undefined>; style: CSSProperties; grow: CSSProperties } & PartAttributes): ReactElement {
  const variant: Variant = p.variant === "line" || p.variant === "area" || p.variant === "pie" || p.variant === "donut" ? p.variant : "bar";
  const items = (Array.isArray(p.items) ? p.items : []).slice(0, MAX_ITEMS).filter(isObject);
  const labelPath = typeof p.label === "string" && p.label !== "" ? p.label : undefined;
  const labels = items.map((item) => {
    const v = labelPath === undefined ? undefined : lookUp(item, labelPath);
    return v === undefined || v === null || typeof v === "object" ? "" : String(v);
  });
  const series = (Array.isArray(p.series) ? p.series : []).slice(0, MAX_SERIES).map((s, j) => {
    const path = isObject(s) && typeof s.value === "string" ? s.value : undefined;
    const kind: Kind | undefined = isObject(s) && (s.variant === "bar" || s.variant === "line" || s.variant === "area") ? s.variant : undefined;
    return {
      kind,
      name: isObject(s) && s.name !== undefined && s.name !== null && typeof s.name !== "object" ? String(s.name) : "",
      color: (isObject(s) ? color(s.color) : undefined) ?? paletteColor(j),
      values: items.map((item) => {
        const v = path === undefined ? undefined : lookUp(item, path);
        return typeof v === "number" ? v : null;
      }),
    };
  });
  const scale = useTextScale();
  const circular = variant === "pie" || variant === "donut";
  const showLegend = typeof p.showLegend === "boolean" ? p.showLegend : circular || series.length > 1;
  const legend = circular ? labels.map((name, i) => ({ name, color: paletteColor(i) })) : series.map((s) => ({ name: s.name, color: s.color }));
  const height = p.height === undefined && p.aspectRatio === undefined ? DEFAULT_HEIGHT : undefined;
  const frame: CSSProperties = { ...grow, height, ...style, display: "flex", flexDirection: "column", gap: 8, flexShrink: 0, fontSize: 11 * scale, color: AXIS_TEXT, minHeight: 0 };
  return (
    <div {...rest} style={frame}>
      <div style={{ flex: 1, minHeight: 0, display: "flex" }}>{circular ? <Pie values={series[0]?.values ?? []} donut={variant === "donut"} /> : <Cartesian variant={variant} labels={labels} series={series} props={p} />}</div>
      {showLegend && legend.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", columnGap: 12, rowGap: 4, fontSize: 12 * scale }}>
          {legend.map((entry, i) => (
            <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: entry.color }} />
              {entry.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Pie({ values, donut }: { values: (number | null)[]; donut: boolean }): ReactElement {
  const sizes = values.map((v) => (v !== null && v > 0 ? v : 0));
  const total = sizes.reduce((a, b) => a + b, 0);
  let sum = 0;
  const paths = sizes.map((size, i) => {
    const start = sum / total;
    sum += size;
    const end = sum / total;
    if (!(total > 0) || end <= start) return null;
    const point = (f: number, r: number): string => `${50 + r * Math.sin(f * 2 * Math.PI)} ${50 - r * Math.cos(f * 2 * Math.PI)}`;
    const large = end - start > 0.5 ? 1 : 0;
    const d =
      end - start >= 1
        ? `M 50 0 A 50 50 0 1 1 49.999 0 Z`
        : `M ${point(start, 50)} A 50 50 0 ${large} 1 ${point(end, 50)} ${donut ? `L ${point(end, 30)} A 30 30 0 ${large} 0 ${point(start, 30)}` : "L 50 50"} Z`;
    return <path key={i} d={d} fill={paletteColor(i)} />;
  });
  return (
    <svg viewBox="0 0 100 100" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      {paths}
      {donut && sizes.length > 0 && total > 0 && sizes.filter((s) => s > 0).length === 1 && <circle cx={50} cy={50} r={30} fill="var(--canvas-surface, #fff)" />}
    </svg>
  );
}

function Cartesian({ variant, labels, series, props: p }: { variant: Variant; labels: string[]; series: { kind?: Kind | undefined; color: string; values: (number | null)[] }[]; props: Record<string, Json | undefined> }): ReactElement {
  const gradientId = useId();
  const stacked = p.stacked === true;
  const gradient = p.gradient === true;
  const smooth = p.curve === "smooth";
  const count = labels.length;
  // 系列ごとの描き方（無ければグラフの variant）。積み上げは同じ描き方の系列どうしで積む。棒は棒の系列だけで並べる。
  const kinds: Kind[] = series.map((s) => s.kind ?? (variant === "line" || variant === "area" ? variant : "bar"));
  const barSeries = kinds.flatMap((k, j) => (k === "bar" ? [j] : []));
  const sums = new Map<string, number[]>();
  const sum = (key: string): number[] => sums.get(key) ?? (sums.set(key, new Array<number>(count).fill(0)), sums.get(key) ?? []);
  const segments = series.map((s, j) =>
    s.values.map((v, i) => {
      if (v === null) return null;
      if (!stacked) return [0, v] as const;
      const below = sum(`${kinds[j]}${v < 0 ? "-" : "+"}`);
      const base = below[i] ?? 0;
      below[i] = base + v;
      return [base, base + v] as const;
    }),
  );
  const min = typeof p.min === "number" ? p.min : undefined;
  const max = typeof p.max === "number" ? p.max : undefined;
  const bounded = min !== undefined && max !== undefined && min >= max;
  const axis = chartAxis(
    segments.flatMap((row) => row.flatMap((s) => (s === null ? [] : [s[1]]))),
    kinds.length === 0 ? variant !== "line" : kinds.some((k) => k !== "line"),
    bounded ? undefined : min,
    bounded ? undefined : max,
  );
  const prefix = typeof p.valuePrefix === "string" ? p.valuePrefix : "";
  const suffix = typeof p.valueSuffix === "string" ? p.valueSuffix : "";
  const y = (v: number): number => 100 - ((v - axis.lower) / (axis.upper - axis.lower)) * 100;
  const band = count > 0 ? 100 / count : 0;
  // 面の塗り → 棒 → 線の順に重ねる（端末と同じ）。
  const areas: ReactElement[] = [];
  const bars: ReactElement[] = [];
  const lines: ReactElement[] = [];
  const defs: ReactElement[] = [];
  segments.forEach((row, j) => {
    const fill = series[j]?.color ?? paletteColor(j);
    if (kinds[j] === "bar") {
      const position = barSeries.indexOf(j);
      row.forEach((seg, i) => {
        if (seg === null) return;
        const group = band * 0.6;
        const width = stacked || barSeries.length <= 1 ? group : group / barSeries.length;
        const x = i * band + (band - group) / 2 + (stacked || barSeries.length <= 1 ? 0 : position * width);
        const top = y(Math.max(seg[0], seg[1]));
        const id = `${gradientId}b${j}-${i}`;
        if (gradient) {
          // 値の端で色そのまま、下端で 40%。
          defs.push(
            <linearGradient key={id} id={id} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={y(seg[1])} y2={y(seg[0])}>
              <stop offset={0} stopColor={fill} />
              <stop offset={1} stopColor={fill} stopOpacity={0.4} />
            </linearGradient>,
          );
        }
        bars.push(<rect key={`${j}-${i}`} x={x} y={top} width={width} height={y(Math.min(seg[0], seg[1])) - top} fill={gradient ? `url(#${id})` : fill} />);
      });
      return;
    }
    const points = row.map((seg, i) => (seg === null ? null : { x: (i + 0.5) * band, top: seg[1], base: seg[0] }));
    const runs: { x: number; top: number; base: number }[][] = [[]];
    for (const point of points) {
      if (point === null) runs.push([]);
      else runs[runs.length - 1]?.push(point);
    }
    runs.forEach((run, k) => {
      if (run.length === 0) return;
      const upper = linePath(run.map((pt) => ({ x: pt.x, y: y(pt.top) })), run.map((pt) => pt.top), y, smooth, true);
      if (kinds[j] === "area") {
        const back = [...run].reverse();
        const lower = linePath(back.map((pt) => ({ x: pt.x, y: y(pt.base) })), back.map((pt) => pt.base), y, smooth, false);
        const id = `${gradientId}a${j}`;
        if (gradient && !defs.some((def) => def.key === id)) {
          // 描く所の上端で 45%、下端で 0%。
          defs.push(
            <linearGradient key={id} id={id} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={0} y2={100}>
              <stop offset={0} stopColor={fill} stopOpacity={0.45} />
              <stop offset={1} stopColor={fill} stopOpacity={0} />
            </linearGradient>,
          );
        }
        areas.push(<path key={`a${j}-${k}`} d={`${upper} ${lower} Z`} fill={gradient ? `url(#${id})` : fill} fillOpacity={gradient ? 1 : 0.3} />);
      }
      lines.push(<path key={`l${j}-${k}`} d={upper} fill="none" stroke={fill} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />);
    });
  });
  const shapes = [...areas, ...bars, ...lines];
  const showGrid = p.showGrid !== false;
  const zero = y(Math.min(Math.max(0, axis.lower), axis.upper));
  return (
    <div style={{ flex: 1, minWidth: 0, display: "grid", gridTemplateColumns: "auto 1fr", gridTemplateRows: "1fr auto", columnGap: 6, rowGap: 4, paddingTop: 6 }}>
      <div style={{ position: "relative" }}>
        {axis.ticks.map((t) => (
          <span key={t} style={{ position: "absolute", insetInlineEnd: 0, top: `${y(t)}%`, transform: "translateY(-50%)", whiteSpace: "nowrap" }}>
            {tickText(t, axis.digits, prefix, suffix)}
          </span>
        ))}
        <span style={{ visibility: "hidden", whiteSpace: "nowrap" }}>{axis.ticks.map((t) => tickText(t, axis.digits, prefix, suffix)).reduce((a, b) => (b.length > a.length ? b : a), "")}</span>
      </div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: "100%", height: "100%", overflow: "hidden" }}>
        {showGrid && axis.ticks.map((t) => <line key={t} x1={0} x2={100} y1={y(t)} y2={y(t)} stroke="#CAC4D0" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        <line x1={0} x2={100} y1={zero} y2={zero} stroke="#79747E" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        <defs>{defs}</defs>
        {shapes}
      </svg>
      <span />
      {labels.some((l) => l !== "") ? (
        <div style={{ display: "flex" }}>
          {labels.map((l, i) => (
            <span key={i} style={{ flex: 1, minWidth: 0, textAlign: "center", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "clip" }}>
              {l}
            </span>
          ))}
        </div>
      ) : (
        <span />
      )}
    </div>
  );
}

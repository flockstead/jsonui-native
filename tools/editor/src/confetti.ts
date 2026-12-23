/**
 * 紙吹雪（`confetti`。仕様 13 節）の片の位置・向き・色。両 OS のコアの `JsonUIComponent.Confetti.pieces` と同じ式で、
 * キャンバスでは動きを止めた一コマ（`STILL_MILLISECONDS`。見本のスクショのテストと同じ時刻）を描くのに使う。
 * 期待値は共有の表 `schema/samples/confetti/frames.json`。React に触らない。
 */

export type ConfettiShape = "strip" | "square" | "circle";

export interface ConfettiPiece {
  index: number;
  shape: ConfettiShape;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  squash: number;
  /** `#RRGGBBAA`。 */
  color: string;
}

export interface ConfettiOptions {
  count: number;
  /** `#RRGGBBAA`（読めた色だけ。1 つ以上）。 */
  colors: readonly string[];
  origin: "bottom" | "top";
  duration: number;
  seed: number;
}

export const STILL_MILLISECONDS = 1000;
export const DEFAULT_CONFETTI_COLORS = ["#FFC107FF", "#FF5252FF", "#40C4FFFF", "#69F0AEFF", "#E040FBFF", "#FFFFFFFF"];

const PIECE_DELAY = 220;
const DRAG = 3;
const FALL = 150;
const WOBBLE = 10;
const WOBBLE_SPEED = 4;
const FADE = 900;
const MIN_SQUASH = 0.08;
const SHADE = 0.45;

/** 32 ビットの小さな乱数（mulberry32）。 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

function channels(hex: string): number[] {
  return [1, 3, 5, 7].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function hex(values: readonly number[]): string {
  return "#" + values.map((v) => v.toString(16).toUpperCase().padStart(2, "0")).join("");
}

/** 舞い始めてから `ms` ミリ秒の、見えている片（枠は `width` × `height`）。 */
export function confettiPieces(options: ConfettiOptions, width: number, height: number, ms: number): ConfettiPiece[] {
  const { count, colors, origin, duration, seed } = options;
  if (![width, height, ms].every(Number.isFinite) || width <= 0 || height <= 0 || ms < 0 || ms >= duration || colors.length === 0) return [];
  const fade = Math.min(FADE, duration / 2);
  const opacity = ms <= duration - fade ? 1 : (duration - ms) / fade;
  const random = mulberry32(seed);
  const out: ConfettiPiece[] = [];
  for (let i = 0; i < count; i++) {
    const delay = random() * PIECE_DELAY;
    const shapeRoll = random();
    const a = random();
    const b = random();
    const shape: ConfettiShape = shapeRoll < 0.6 ? "strip" : shapeRoll < 0.85 ? "square" : "circle";
    const w = shape === "strip" ? 4.5 + a * 3.75 : 4.5 + a * 2.25;
    const h = shape === "strip" ? 9 + b * 7.5 : w;
    const color = channels(colors[Math.min(Math.floor(random() * colors.length), colors.length - 1)] ?? "#000000FF");
    const direction = random();
    const speed = random();
    const spin = (random() * 2 - 1) * 8;
    const rotation0 = random() * 2 * Math.PI;
    const flip0 = random() * 2 * Math.PI;
    const flipSpeed = 4.8 + random() * 8.4;
    const wobble0 = random() * 2 * Math.PI;
    let x0: number, y0: number, vx: number, vy: number;
    if (origin === "bottom") {
      const spread = direction * 2 - 1;
      const lanes: ReadonlyArray<readonly [number, number]> = [[0.5, -90 + spread * 35], [0.08, -62 + spread * 14], [0.92, -118 + spread * 14]];
      const [lane, angle] = lanes[i % 3] ?? [0.5, -90];
      const launch = height * DRAG * (0.55 + 0.45 * speed);
      const radians = (angle * Math.PI) / 180;
      [x0, y0, vx, vy] = [lane * width, height + 10, launch * Math.cos(radians), launch * Math.sin(radians)];
    } else {
      [x0, y0, vx, vy] = [direction * width, -10 - speed * height * 0.25, 0, FALL];
    }
    const tau = (ms - delay) / 1000;
    if (tau < 0) continue;
    const eased = (1 - Math.exp(-DRAG * tau)) / DRAG;
    const x = x0 + vx * eased + WOBBLE * (Math.sin(wobble0 + WOBBLE_SPEED * tau) - Math.sin(wobble0));
    const y = y0 + FALL * tau + (vy - FALL) * eased;
    if (y > height + 40) continue;
    const rotation = rotation0 + spin * tau;
    const flip = flip0 + flipSpeed * tau;
    const shade = Math.max(-1, Math.min(1, Math.cos(flip) * 0.9 + Math.sin(rotation) * 0.25)) * SHADE;
    const rgb = color.slice(0, 3).map((c) => Math.min(255, Math.max(0, Math.floor((shade < 0 ? c * (1 + shade) : c + (255 - c) * shade) + 0.5))));
    const alpha = Math.min(255, Math.max(0, Math.floor((color[3] ?? 255) * opacity + 0.5)));
    if (alpha === 0) continue;
    out.push({ index: i, shape, x, y, width: w, height: h, rotation, squash: Math.max(Math.abs(Math.cos(flip)), MIN_SQUASH), color: hex([...rgb, alpha]) });
  }
  return out;
}

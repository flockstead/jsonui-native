// 公開の前の検査のうち、並べ方の決まりで必ず見えなくなる置き方を見つける純粋な関数（release-check.ts から呼ぶ）。
//
// 仕様 13 節の「交わる向きをほかの子に合わせる子」は、`height` の無い `row` の高さを決めない。そういう子（`scroll`（どちらの向きでも）・
// `list`・`grid`・`pager`・`swipeCards`、`height` が `fill` の子。どれも `height` と `aspectRatio` の無いもの）だけの row は、
// 高さが 0 になって何も見えない。スキーマには合うので、両 OS で黙って消える（並べ替えの札の横の scroll を row で包んだ、など）。
// 名前付きのスタイル（`style`）で大きさが決まりうるものは見ない（見落とす側に倒す）。
//
// `stack` の角・端に寄せて `offset` でずらした子（写真に重ねた番号の札・バッジなど）も見る。
// - 角（`topStart` など）に寄せた子の `offset` が、片方の向きは親の外へ、もう片方は内へずれている（`bottomStart` で `{x: -6, y: -6}`）。
//   角からのずれが揃わず、片側だけ親の枠からはみ出して浮いて見える（写真に地があると目立つ）。両方内側か両方外側にそろえる。
// - 角丸（`cornerRadius`）・ぼかし（`blur`）のある `stack` の子を、寄せた端から外へずらしている。`stack` が中身を自分の枠で切り抜くので
//   （仕様 12 節の描く順番）、はみ出した分は切れて見えない。
// `offset`・`alignment` を式・名前付きのスタイルで決めるものは見ない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface LayoutIssue {
  path: string;
  message: string;
}

/** 項目・ページがあれば、高さをほかの子に合わせる部品。 */
const FOLLOWER_TYPES = new Set(["scroll", "list", "grid", "pager", "swipeCards"]);

function propsOf(node: JsonObject): JsonObject {
  return isObject(node.props) ? node.props : {};
}

/** row の子が、高さをほかの子に合わせる子か（決まっていなければ false）。 */
function follows(child: Json): boolean {
  if (!isObject(child) || typeof child.type !== "string") return false;
  const props = propsOf(child);
  if (props.style != null || props.aspectRatio != null || props.maxHeight != null) return false;
  if (props.height === "fill") return true;
  if (props.height != null) return false;
  return FOLLOWER_TYPES.has(child.type);
}

/** 数の offset の 1 つの向き（書いていなければ 0、式・数でなければ null）。 */
function offsetAxis(offset: JsonObject, key: "x" | "y"): number | null {
  const value = offset[key];
  if (value == null) return 0;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * stack の alignment から、横と縦がどちらの端に寄るか（1: 終わり側・下、-1: 始め側・上、0: 中央）。式・知らない値なら null。
 * 書いていなければ topStart（仕様 13 節の stack の既定）。
 */
function edges(alignment: Json | undefined): [number, number] | null {
  const value = alignment == null ? "topStart" : alignment;
  if (typeof value !== "string") return null;
  const table: Record<string, [number, number]> = {
    topStart: [-1, -1], top: [0, -1], topEnd: [1, -1],
    start: [-1, 0], center: [0, 0], end: [1, 0],
    bottomStart: [-1, 1], bottom: [0, 1], bottomEnd: [1, 1],
  };
  return table[value] ?? null;
}

/** stack の子の offset のうち、寄せた端と同じ向き（外）に何 pt ずれるか・逆向き（内）か。中央に寄せた向きは 0。 */
function outward(edge: number, shift: number): number {
  return edge === 0 ? 0 : edge * shift;
}

function checkOverlays(node: JsonObject, path: string, issues: LayoutIssue[]): void {
  if (node.type !== "stack" || !Array.isArray(node.children)) return;
  const props = propsOf(node);
  if (props.style != null) return;
  const sides = edges(props.alignment);
  if (sides === null) return;
  const clips = props.cornerRadius != null || props.blur != null;
  node.children.forEach((child, index) => {
    if (!isObject(child) || typeof child.type !== "string" || child.type.startsWith("@component/")) return;
    const childProps = propsOf(child);
    if (childProps.style != null || !isObject(childProps.offset)) return;
    const x = offsetAxis(childProps.offset, "x");
    const y = offsetAxis(childProps.offset, "y");
    if (x === null || y === null) return;
    const outX = outward(sides[0], x);
    const outY = outward(sides[1], y);
    const where = `${path}/children/${index}/props/offset`;
    const shown = `{x: ${x}, y: ${y}}`;
    const alignment = typeof props.alignment === "string" ? props.alignment : "topStart";
    if (sides[0] !== 0 && sides[1] !== 0 && ((outX > 0 && outY < 0) || (outX < 0 && outY > 0))) {
      const [outside, inside] = outX > 0 ? ["横", "縦"] : ["縦", "横"];
      issues.push({
        path: where,
        message: `stack の ${alignment} に寄せた子の offset ${shown} が、${outside}は親の外へ、${inside}は内へずれている。角からのずれが揃わず、片側だけ親の枠からはみ出して浮いて見える（両方内側か両方外側にそろえる）`,
      });
    } else if (clips && (outX > 0 || outY > 0)) {
      issues.push({
        path: where,
        message: `角丸・ぼかしのある stack は中身を自分の枠で切り抜くので、${alignment} に寄せた子を offset ${shown} で外へずらすと、はみ出した分が切れて見えない（stack の外に重ねるか、内側へずらす）`,
      });
    }
  });
}

/** 画面ドキュメント（か骨格・部品の束）の中の、高さが 0 になる row と、stack に重ねた子のずれを返す。 */
export function checkLayout(document: Json): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  walkDocument(document, {
    node: (node, path) => {
      checkOverlays(node, path, issues);
      if (node.type !== "row") return;
      // template を繰り返す row は、子の代わりに template を見る。
      const arranged = isObject(node.template) ? [node.template] : node.children;
      if (!Array.isArray(arranged)) return;
      const props = propsOf(node);
      // props の null は書かないのと同じ（== null で見る）。
      if (props.height != null || props.aspectRatio != null || props.style != null) return;
      // panel は場所を取らないので、高さを決める子に数えない。
      const placed = arranged.filter((child) => !(isObject(child) && child.type === "panel"));
      if (placed.length === 0 || !placed.every(follows)) return;
      const kinds = [...new Set(placed.map((child) => (child as JsonObject).type as string))].join("・");
      issues.push({
        path,
        message: `height の無い row の子が、どれも高さをほかの子に合わせる部品（${kinds}）なので、row の高さが 0 になり何も見えない（仕様 13 節）。row か子に height を書くか、row で包まずに置く`,
      });
    },
  });
  return issues;
}

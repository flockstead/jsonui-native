// absolute の要素を、CSS の包含ブロック（いちばん近い position 付きの祖先）の子に移す前処理（#790）。
// 純粋な関数（DOM に触らない）。取り込みは absolute の子をすぐ外の枠に重ねるが、CSS では absolute の要素は、すぐ外の枠が
// position の無い（static の）枠なら、その外の position 付きの祖先に対して置かれ、static の枠の overflow でも切られない。
// 大きさ 0 の包み（動画の背景を包む 0×0 の枠など）の中の absolute を、すぐ外の枠に重ねると、端末では 0×0 の枠の角から
// はみ出して描かれ、ヒーローの文字の後ろの動画・画像が別の所に出て、白い文字が白い地に乗る。
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 描いた位置の比べの許し（px）。 */
const SLACK = 1.5;

/** absolute の要素の包含ブロックになる枠か（position が static 以外か、transform がある）。 */
function containing(box: SnapshotBox): boolean {
  const position = box.style.position;
  if (position !== undefined && position !== "static") return true;
  const transform = box.style.transform;
  return transform !== undefined && transform !== "none";
}

/**
 * 流れの中で幅か高さが 0 の、はみ出しを切らない枠か。CSS ではこの枠も包含ブロックだが、取り込みは absolute の子を枠の大きさの層に
 * 重ねるので、子が幅 0 の層の中で 1 字ずつ縦に折れる（入力欄の横の幅 0 の relative の枠から left を負にして出した送信のボタン）。
 * 描く場所は描いたときの座標で決まっているので、子を外の包含ブロックに重ねても同じ所に描ける。
 */
function degenerate(box: SnapshotBox): boolean {
  if (box.style.position === "absolute" || box.style.position === "fixed") return false;
  const cuts = (value: string | undefined): boolean => value !== undefined && value !== "visible";
  if (cuts(box.style["overflow-x"]) || cuts(box.style["overflow-y"])) return false;
  return box.width <= 0.5 || box.height <= 0.5;
}

/** 枝の頭を決めるときに数える子か（流れの子か、大きさのある absolute・fixed）。 */
function paints(box: SnapshotBox): boolean {
  return (box.style.position !== "absolute" && box.style.position !== "fixed") || (box.width > 0 && box.height > 0);
}

/** `child` の箱が `parent` の箱の中に収まるか。 */
function inside(child: SnapshotBox, parent: SnapshotBox): boolean {
  return (
    child.x >= parent.x - SLACK &&
    child.y >= parent.y - SLACK &&
    child.x + child.width <= parent.x + parent.width + SLACK &&
    child.y + child.height <= parent.y + parent.height + SLACK
  );
}

/**
 * static の枠の中にあって、その枠からはみ出す absolute の要素（大きさのあるもの）を、いちばん近い包含ブロック（無ければいちばん外）の
 * 子に移す。移した子は、もとの枝（包含ブロックの子のうち、それを含んでいたもの）のすぐ後ろに置く（重なりの順を保つ）。
 * ただし枝の中で流れの子より前に書いた absolute（ヒーローの背景の写真の層）は、枝のすぐ前に置く。CSS では position 付きの
 * 流れの子（文字を置く relative の枠）が後から描かれて写真の上に乗るので、後ろに置くと写真が文字を隠す。
 * 流れの中の幅か高さが 0 の枠（`degenerate`）は、position 付きでも static の枠と同じに扱い、はみ出す子を外へ移す。
 * static の枠に収まる absolute は、今までどおりその枠に重ねる（どちらに重ねても同じ所に描くので、変えない）。
 * 入力は変えず、変わった所だけ作り直した木を返す。
 */
export function hoistAbsolutes(root: SnapshotBox): SnapshotBox {
  return visit(root, true, 0).box;
}

const MAX_DEPTH = 512;

/** 上げる absolute の子。lead は、もとの枝の中で流れの子（上げずに残した子）より前にあったか。 */
interface Lifted {
  box: SnapshotBox;
  lead: boolean;
}

function visit(box: SnapshotBox, isRoot: boolean, depth: number): { box: SnapshotBox; lifted: Lifted[] } {
  if (depth > MAX_DEPTH || box.children.length === 0) return { box, lifted: [] };
  const holds = isRoot || (containing(box) && !degenerate(box));
  const children: SnapshotBox[] = [];
  const lifted: Lifted[] = [];
  let changed = false;
  for (const child of box.children) {
    const result = visit(child, false, depth + 1);
    if (result.box !== child) changed = true;
    // まだ描く子を残していなければ、ここで上げる子は枝の頭にある。残した大きさ 0 の absolute・fixed の子（広い画面向けの写真の
    // 0×0 の包みなど）は何も描かないので数えない（数えると、その後ろの背景の写真が枝の後ろに回り、文字の上に乗る）。
    // 大きさのある absolute の子（バッジ）は数える（CSS は位置指定の箱を書いた順に描くので、後の写真はバッジの上に乗る）。
    const leading = !children.some(paints);
    // static の枠からはみ出す absolute の子は、包含ブロックまで上げる。
    const escapes = !holds && child.style.position === "absolute" && child.width > 0 && child.height > 0 && !inside(child, box);
    if (escapes) {
      changed = true;
      lifted.push({ box: result.box, lead: leading }, ...result.lifted.map((l) => ({ box: l.box, lead: leading && l.lead })));
      continue;
    }
    if (result.lifted.length === 0) {
      children.push(result.box);
      continue;
    }
    changed = true;
    if (holds) {
      children.push(...result.lifted.filter((l) => l.lead).map((l) => l.box), result.box, ...result.lifted.filter((l) => !l.lead).map((l) => l.box));
    } else {
      children.push(result.box);
      lifted.push(...result.lifted.map((l) => ({ box: l.box, lead: leading && l.lead })));
    }
  }
  return { box: changed ? { ...box, children } : box, lifted };
}

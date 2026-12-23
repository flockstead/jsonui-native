// `matches(text, pattern)` の正規表現（仕様 5.6 節。両実装の JsonUIPattern と同じ作り）。
// プラットフォームの正規表現は細部が違い、書き方によって時間が指数的に伸びるので、小さな文法をコードポイントの並びに対して
// 自前で解釈する。照合は状態の集合を進める方式（Thompson / Pike VM）で、時間は「文字列の長さ × 命令の数」に比例する。
// 表は schema/samples/expressions/patterns.json。

export class PatternSyntaxError extends Error {}

type Range = readonly [number, number];

/** コードポイントの範囲の和。negated なら補集合。範囲は並べてまとめ、二分探索で引く。 */
class CharSet {
  readonly ranges: Range[];
  readonly negated: boolean;

  constructor(ranges: readonly Range[], negated = false) {
    this.ranges = merge(ranges);
    this.negated = negated;
  }

  contains(c: number): boolean {
    let lo = 0;
    let hi = this.ranges.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.ranges[mid] as Range)[1] < c) lo = mid + 1;
      else hi = mid;
    }
    const found = lo < this.ranges.length && (this.ranges[lo] as Range)[0] <= c;
    return found !== this.negated;
  }
}

function merge(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last !== undefined && r[0] <= last[1] + 1) out[out.length - 1] = [last[0], Math.max(last[1], r[1])];
    else out.push(r);
  }
  return out;
}

type Instruction = { op: "char"; set: CharSet } | { op: "split"; a: number; b: number } | { op: "jump"; to: number } | { op: "match" };

type Node =
  | { kind: "set"; set: CharSet }
  | { kind: "concat"; items: Node[] }
  | { kind: "alt"; items: Node[] }
  /** max が null なら上限なし。 */
  | { kind: "repeat"; body: Node; min: number; max: number | null };

/** パターンの長さ（コードポイント）・組み立てた命令の数・`{n,m}` の数・括弧の入れ子の上限。 */
export const MAX_PATTERN_LENGTH = 1000;
export const MAX_PROGRAM_SIZE = 2000;
export const MAX_REPEAT = 1000;
const MAX_DEPTH = 100;
/** 1 回の式の評価の中の照合の仕事量（`(文字列のコードポイント数 + 1) × 命令の数` の合計）の上限。 */
export const MAX_MATCH_WORK = 2_000_000;

/** 対になっていないサロゲートを U+FFFD にしたコードポイントの並び（両実装と同じ数え方）。 */
function codePoints(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0) as number;
    out.push(c >= 0xd800 && c <= 0xdfff ? 0xfffd : c);
  }
  return out;
}

export class Pattern {
  private readonly program: Instruction[];

  private constructor(program: Instruction[]) {
    this.program = program;
  }

  /** パターンを解釈する。文法の誤り・上限を超えたら PatternSyntaxError。 */
  static compile(pattern: string): Pattern {
    const scalars = codePoints(pattern);
    if (scalars.length > MAX_PATTERN_LENGTH) throw new PatternSyntaxError(`pattern is longer than ${MAX_PATTERN_LENGTH} code points`);
    const node = new PatternParser(scalars).parseWhole();
    if (size(node) > MAX_PROGRAM_SIZE - 1) throw new PatternSyntaxError(`pattern is too complex (more than ${MAX_PROGRAM_SIZE} instructions)`);
    const out: Instruction[] = [];
    emit(node, out);
    out.push({ op: "match" });
    return new Pattern(out);
  }

  /** 文字列全体がパターンに当たるか。仕事量が budget の残りを超えるなら null。超えなければ budget から引く。 */
  matches(text: string, budget: { work: number }): boolean | null {
    const input = codePoints(text);
    const work = (input.length + 1) * this.program.length;
    if (work > budget.work) return null;
    budget.work -= work;
    const marks = new Int32Array(this.program.length);
    let generation = 1;
    let current: number[] = [];
    this.add(0, current, marks, generation);
    for (const c of input) {
      generation++;
      const next: number[] = [];
      for (const pc of current) {
        const inst = this.program[pc] as Instruction;
        if (inst.op === "char" && inst.set.contains(c)) this.add(pc + 1, next, marks, generation);
      }
      current = next;
      if (current.length === 0) return false;
    }
    return current.some((pc) => (this.program[pc] as Instruction).op === "match");
  }

  /** start から空の遷移でたどれる命令を、文字を読む命令と match だけ list に足す。 */
  private add(start: number, list: number[], marks: Int32Array, generation: number): void {
    const stack = [start];
    while (stack.length > 0) {
      const pc = stack.pop() as number;
      if (marks[pc] === generation) continue;
      marks[pc] = generation;
      const inst = this.program[pc] as Instruction;
      if (inst.op === "jump") stack.push(inst.to);
      else if (inst.op === "split") stack.push(inst.b, inst.a);
      else list.push(pc);
    }
  }
}

/** 組み立てたときの命令の数（大きな値は Infinity になるが、上限との比較には足りる）。 */
function size(node: Node): number {
  switch (node.kind) {
    case "set":
      return 1;
    case "concat":
      return node.items.reduce((acc, n) => acc + size(n), 0);
    case "alt":
      return node.items.reduce((acc, n) => acc + size(n), 0) + (node.items.length - 1) * 2;
    case "repeat": {
      const s = size(node.body);
      // 必ず繰り返す回数は、本体が 0 命令（`()` など）でも 1 回を 1 と数える（仕様 5.6 節）。
      const required = node.min * Math.max(s, 1);
      return node.max !== null ? required + (node.max - node.min) * (s + 1) : required + s + 2;
    }
  }
}

function emit(node: Node, out: Instruction[]): void {
  switch (node.kind) {
    case "set":
      out.push({ op: "char", set: node.set });
      return;
    case "concat":
      for (const item of node.items) emit(item, out);
      return;
    case "alt": {
      // split(a, 次) a jump(終わり) split(b, 次) b jump(終わり) … 最後
      const jumps: number[] = [];
      node.items.forEach((item, i) => {
        if (i === node.items.length - 1) {
          emit(item, out);
        } else {
          const split = out.length;
          out.push({ op: "split", a: 0, b: 0 });
          emit(item, out);
          jumps.push(out.length);
          out.push({ op: "jump", to: 0 });
          out[split] = { op: "split", a: split + 1, b: out.length };
        }
      });
      for (const j of jumps) out[j] = { op: "jump", to: out.length };
      return;
    }
    case "repeat": {
      for (let k = 0; k < node.min; k++) emit(node.body, out);
      if (node.max !== null) {
        // split(本体, 終わり) 本体 split(本体, 終わり) 本体 …
        const splits: number[] = [];
        for (let k = 0; k < node.max - node.min; k++) {
          splits.push(out.length);
          out.push({ op: "split", a: 0, b: 0 });
          emit(node.body, out);
        }
        for (const s of splits) out[s] = { op: "split", a: s + 1, b: out.length };
      } else {
        // L: split(本体, 終わり) 本体 jump(L)
        const loop = out.length;
        out.push({ op: "split", a: 0, b: 0 });
        emit(node.body, out);
        out.push({ op: "jump", to: loop });
        out[loop] = { op: "split", a: loop + 1, b: out.length };
      }
    }
  }
}

const code = (ch: string) => ch.codePointAt(0) as number;
const DIGITS: Range[] = [[0x30, 0x39]];
const WORD: Range[] = [[0x30, 0x39], [0x41, 0x5a], [0x5f, 0x5f], [0x61, 0x7a]];
const SPACE: Range[] = [[0x09, 0x0d], [0x20, 0x20], [0x85, 0x85], [0xa0, 0xa0], [0x1680, 0x1680], [0x2000, 0x200a], [0x2028, 0x2029], [0x202f, 0x202f], [0x205f, 0x205f], [0x3000, 0x3000]];
/** `\` の後に書ける、そのままの文字。 */
const ESCAPABLE = new Set([..."\\.[](){}*+?|^$-/"].map(code));

function hex(c: number): number | null {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  return null;
}

/** 範囲の補集合（0〜U+10FFFF の中で）。 */
function complement(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  let next = 0;
  for (const r of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (r[0] > next) out.push([next, r[0] - 1]);
    if (r[1] >= next) next = r[1] + 1;
  }
  if (next <= 0x10ffff) out.push([next, 0x10ffff]);
  return out;
}

type Escaped = { set: CharSet; single: number | null };

/** パターンの構文解析。文法は 5.6 節。 */
class PatternParser {
  private readonly s: number[];
  private i = 0;
  private end: number;
  private depth = 0;

  constructor(s: number[]) {
    this.s = s;
    this.end = s.length;
  }

  private error(message: string): PatternSyntaxError {
    return new PatternSyntaxError(`${message} at ${this.i}`);
  }

  private peek(): number | null {
    return this.i < this.end ? (this.s[this.i] as number) : null;
  }

  parseWhole(): Node {
    // 先頭の `^` と末尾の `$` は書いてもよい（いつも全体に当てるので意味はない）。
    if (this.i < this.end && this.s[this.i] === code("^")) this.i++;
    if (this.end > this.i && this.s[this.end - 1] === code("$")) {
      let backslashes = 0;
      let k = this.end - 2;
      while (k >= this.i && this.s[k] === code("\\")) {
        backslashes++;
        k--;
      }
      if (backslashes % 2 === 0) this.end--;
    }
    const node = this.parseAlternation();
    if (this.i < this.end) throw this.error("unexpected ')'");
    return node;
  }

  private parseAlternation(): Node {
    const items = [this.parseConcat()];
    while (this.peek() === code("|")) {
      this.i++;
      items.push(this.parseConcat());
    }
    return items.length === 1 ? (items[0] as Node) : { kind: "alt", items };
  }

  private parseConcat(): Node {
    const items: Node[] = [];
    for (;;) {
      const c = this.peek();
      if (c === null || c === code("|") || c === code(")")) break;
      let atom = this.parseAtom();
      for (;;) {
        const q = this.parseQuantifier();
        if (q === null) break;
        atom = { kind: "repeat", body: atom, min: q[0], max: q[1] };
      }
      items.push(atom);
    }
    return items.length === 1 ? (items[0] as Node) : { kind: "concat", items };
  }

  private parseQuantifier(): [number, number | null] | null {
    const c = this.peek();
    if (c === code("*")) {
      this.i++;
      return [0, null];
    }
    if (c === code("+")) {
      this.i++;
      return [1, null];
    }
    if (c === code("?")) {
      this.i++;
      return [0, 1];
    }
    if (c !== code("{")) return null;
    this.i++;
    const lo = this.parseNumber();
    if (lo === null) throw this.error("expected a number after '{'");
    let hi: number | null = lo;
    if (this.peek() === code(",")) {
      this.i++;
      hi = this.peek() === code("}") ? null : this.parseNumber();
      if (hi === null && this.peek() !== code("}")) throw this.error("expected a number or '}'");
    }
    if (this.peek() !== code("}")) throw this.error("expected '}'");
    this.i++;
    if (lo > MAX_REPEAT || (hi ?? 0) > MAX_REPEAT) throw this.error(`{n,m} must be at most ${MAX_REPEAT}`);
    if (hi !== null && hi < lo) throw this.error("{n,m} with m < n");
    return [lo, hi];
  }

  /** 10 進の数（MAX_REPEAT まで）。数字が無ければ null。上限を超えたら MAX_REPEAT + 1 にして後で断る。 */
  private parseNumber(): number | null {
    let value = 0;
    let any = false;
    for (;;) {
      const c = this.peek();
      if (c === null || c < 0x30 || c > 0x39) break;
      any = true;
      value = Math.min(value * 10 + (c - 0x30), MAX_REPEAT + 1);
      this.i++;
    }
    return any ? value : null;
  }

  private parseAtom(): Node {
    const c = this.peek();
    if (c === null) throw this.error("unexpected end");
    switch (c) {
      case code("("): {
        this.i++;
        if (this.i + 1 < this.end && this.s[this.i] === code("?") && this.s[this.i + 1] === code(":")) this.i += 2;
        this.depth++;
        if (this.depth > MAX_DEPTH) throw this.error("groups are nested too deeply");
        const inner = this.parseAlternation();
        this.depth--;
        if (this.peek() !== code(")")) throw this.error("expected ')'");
        this.i++;
        return inner;
      }
      case code("["):
        this.i++;
        return { kind: "set", set: this.parseClass() };
      case code("."):
        this.i++;
        return { kind: "set", set: new CharSet([], true) };
      case code("\\"):
        this.i++;
        return { kind: "set", set: this.parseEscape().set };
      case code("*"):
      case code("+"):
      case code("?"):
      case code("{"):
        throw this.error("nothing to repeat");
      case code("]"):
      case code("}"):
      case code("^"):
      case code("$"):
        throw this.error(`'${String.fromCodePoint(c)}' must be escaped`);
      default:
        this.i++;
        return { kind: "set", set: new CharSet([[c, c]]) };
    }
  }

  /** `\` の後を読む。single は 1 文字のとき（クラスの範囲の端に使える）。 */
  private parseEscape(): Escaped {
    const c = this.peek();
    if (c === null) throw this.error("'\\' at end");
    this.i++;
    switch (String.fromCodePoint(c)) {
      case "d":
        return { set: new CharSet(DIGITS), single: null };
      case "D":
        return { set: new CharSet(DIGITS, true), single: null };
      case "w":
        return { set: new CharSet(WORD), single: null };
      case "W":
        return { set: new CharSet(WORD, true), single: null };
      case "s":
        return { set: new CharSet(SPACE), single: null };
      case "S":
        return { set: new CharSet(SPACE, true), single: null };
      case "n":
        return single(0x0a);
      case "r":
        return single(0x0d);
      case "t":
        return single(0x09);
      case "u": {
        if (this.peek() !== code("{")) throw this.error("expected '{' after \\u");
        this.i++;
        let value = 0;
        let count = 0;
        for (;;) {
          const p = this.peek();
          const d = p === null ? null : hex(p);
          if (d === null) break;
          count++;
          if (count > 6) throw this.error("too many hex digits");
          value = value * 16 + d;
          this.i++;
        }
        if (count === 0 || this.peek() !== code("}")) throw this.error("expected hex digits and '}'");
        this.i++;
        if (value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) throw this.error("not a Unicode scalar value");
        return single(value);
      }
      default:
        if (!ESCAPABLE.has(c)) throw this.error("unknown escape");
        return single(c);
    }
  }

  /** `[` の後から `]` までを読む。 */
  private parseClass(): CharSet {
    let negated = false;
    if (this.peek() === code("^")) {
      negated = true;
      this.i++;
    }
    const ranges: Range[] = [];
    let first = true;
    for (;;) {
      const c = this.peek();
      if (c === null) throw this.error("expected ']'");
      if (c === code("]")) {
        if (first) throw this.error("empty class");
        this.i++;
        break;
      }
      const start = this.parseClassItem(first);
      first = false;
      // `a-z`。`-` が最後（`]` の直前）ならそのままの文字。
      if (this.peek() === code("-") && this.i + 1 < this.end && this.s[this.i + 1] !== code("]")) {
        this.i++;
        const lo = start.single;
        if (lo === null) throw this.error("a range must start with one character");
        const hi = this.parseClassItem(false).single;
        if (hi === null) throw this.error("a range must end with one character");
        if (lo > hi) throw this.error("range out of order");
        ranges.push([lo, hi]);
      } else {
        ranges.push(...(start.set.negated ? complement(start.set.ranges) : start.set.ranges));
      }
    }
    return new CharSet(ranges, negated);
  }

  private parseClassItem(first: boolean): Escaped {
    const c = this.peek();
    if (c === null) throw this.error("expected ']'");
    if (c === code("\\")) {
      this.i++;
      return this.parseEscape();
    }
    if (c === code("[")) throw this.error("'[' in a class must be escaped");
    if (c === code("-") && !first) {
      // 先頭・末尾以外の、範囲にならない `-`（`a--`、`\d-z` など）は書き間違いとして断る。
      if (this.i + 1 < this.end && this.s[this.i + 1] === code("]")) {
        this.i++;
        return single(c);
      }
      throw this.error("'-' must be escaped here");
    }
    this.i++;
    return single(c);
  }
}

const single = (c: number): Escaped => ({ set: new CharSet([[c, c]]), single: c });

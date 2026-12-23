// `text` の `format: markdown`（仕様 13.6 節）の見本: 文の中の記法（太字・斜体・取り消し線・コード・リンク）を部分の並びにする。
// コアの `JsonUIMarkdown.inline` を写したもので、共有の表（schema/samples/components/text-format.json）で同じ結果になることを確かめる。
// React に触れない（Node のテストで確かめる）。

/** 埋め込んだ値の ASCII の記号の前に置く印（U+FFFF）。印の直後の記号は、どこにあってもただの文字。 */
export const VALUE_MARK = 0xffff;

/** 読む長さの上限（コードポイント。印は数えない）。 */
export const MAX_INLINE_LENGTH = 20_000;
/** 部分の数の上限。超えたら上限の 1 つ前までを残し、残りを飾らない 1 つの部分にまとめる。 */
export const MAX_INLINE_SPANS = 1000;
const MAX_LINK_TEXT = 500;
const MAX_LOOKBACK = 32;

/** 読んだ部分 1 つ。見た目の指定の無いものは undefined。 */
export interface InlineSpan {
  text: string;
  bold?: true;
  italic?: true;
  strike?: true;
  code?: true;
  /** リンクの URL（押すとノードの onLink に link として渡る）。 */
  link?: string;
}

/** 埋め込んだ値を、記法として読ませない形にする（ASCII の記号の前に印を置く）。 */
export function markValue(value: string): string {
  let out = "";
  for (const ch of value) {
    const c = ch.codePointAt(0) ?? 0;
    if (isPunct(c)) out += String.fromCodePoint(VALUE_MARK);
    out += ch;
  }
  return out;
}

/**
 * 文の中の記法を読む。印（VALUE_MARK + ASCII の記号）は 1 文字と数え、ただの文字にする。長さ・部分の数を超えたら
 * `capped` に足す（"length"・"spans"）。
 */
export function inlineMarkdown(text: string, capped?: Set<"length" | "spans">): InlineSpan[] {
  const all = Array.from(text, (ch) => ch.codePointAt(0) ?? 0);
  // 長さは改行をそろえる前の文字で、印を数えずに数え（コアと同じ）、印と記号の間では切らない。
  let k = 0;
  let count = 0;
  while (k < all.length && count < MAX_INLINE_LENGTH) {
    if (all[k] === VALUE_MARK && k + 1 < all.length && isPunct(all[k + 1] ?? 0)) k++;
    k++;
    count++;
  }
  if (k < all.length) capped?.add("length");
  const cps = Array.from(str(all.slice(0, k)).replace(/\r\n?/g, "\n"), (ch) => ch.codePointAt(0) ?? 0);
  const parser = new Inline(cps);
  const tokens = parser.tokenize(0, cps.length, false);
  parser.match(tokens);
  const out: InlineSpan[] = [];
  emit(tokens, { bold: 0, italic: 0, strike: 0 }, undefined, out);
  const merged = merge(out);
  if (merged.length <= MAX_INLINE_SPANS) return merged;
  capped?.add("spans");
  const rest = merged.slice(MAX_INLINE_SPANS - 1).map((s) => s.text).join("");
  return [...merged.slice(0, MAX_INLINE_SPANS - 1), { text: rest }];
}

interface Delim {
  kind: "delim";
  char: number;
  length: number;
  canOpen: boolean;
  canClose: boolean;
  left: number;
  opens: number[];
  closes: number[];
}
type Token = { kind: "text"; cps: number[] } | Delim | { kind: "code"; text: string } | { kind: "link"; url: string; children: Token[] };
interface Look {
  bold: number;
  italic: number;
  strike: number;
}

const NL = 0x0a;
const TAB = 0x09;
const SPACE = 0x20;
const IDEOGRAPHIC_SPACE = 0x3000;
const STAR = 0x2a;
const UNDERSCORE = 0x5f;
const TILDE = 0x7e;
const BACKTICK = 0x60;
const BACKSLASH = 0x5c;
const LESS = 0x3c;
const GREATER = 0x3e;
const BRACKET_OPEN = 0x5b;
const BRACKET_CLOSE = 0x5d;
const PAREN_OPEN = 0x28;
const PAREN_CLOSE = 0x29;
const PLUS = 0x2b;
const DOT = 0x2e;
const DASH = 0x2d;
const COLON = 0x3a;

function isPunct(c: number): boolean {
  return (c >= 0x21 && c <= 0x2f) || (c >= 0x3a && c <= 0x40) || (c >= 0x5b && c <= 0x60) || (c >= 0x7b && c <= 0x7e);
}
function isSpace(c: number): boolean {
  return c === SPACE || c === TAB || c === NL || c === IDEOGRAPHIC_SPACE;
}
function isAsciiLetter(c: number): boolean {
  return (c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a);
}
function isAlnum(c: number): boolean {
  return isAsciiLetter(c) || (c >= 0x30 && c <= 0x39);
}
function str(cps: readonly number[]): string {
  return String.fromCodePoint(...cps);
}

class Inline {
  /** 逆引用符の並び（印の付いたものは除く）の始まりを、長さごとに前から並べたもの。 */
  private readonly runs = new Map<number, number[]>();

  private readonly cps: readonly number[];

  constructor(cps: readonly number[]) {
    this.cps = cps;
    let k = 0;
    while (k < cps.length) {
      if (this.isMark(k, cps.length)) {
        k += 2;
      } else if (cps[k] === BACKTICK) {
        const m = this.run(k, cps.length);
        const list = this.runs.get(m) ?? [];
        list.push(k);
        this.runs.set(m, list);
        k += m;
      } else {
        k++;
      }
    }
  }

  private at(k: number): number {
    return this.cps[k] ?? 0;
  }

  private isMark(k: number, to: number): boolean {
    return this.at(k) === VALUE_MARK && k + 1 < to && isPunct(this.at(k + 1));
  }

  private unmarked(from: number, to: number): number[] {
    const out: number[] = [];
    for (let k = from; k < to; k++) {
      if (this.isMark(k, to)) k++;
      out.push(this.at(k));
    }
    return out;
  }

  private run(p: number, to: number): number {
    let n = 0;
    while (p + n < to && this.at(p + n) === this.at(p)) n++;
    return n;
  }

  tokenize(from: number, to: number, inLink: boolean): Token[] {
    const tokens: Token[] = [];
    let buf: number[] = [];
    const flush = () => {
      if (buf.length > 0) tokens.push({ kind: "text", cps: buf });
      buf = [];
    };
    let p = from;
    while (p < to) {
      const c = this.at(p);
      if (this.isMark(p, to)) {
        buf.push(this.at(p + 1));
        p += 2;
      } else if (c === BACKSLASH) {
        if (p + 1 < to && isPunct(this.at(p + 1))) {
          buf.push(this.at(p + 1));
          p += 2;
        } else {
          buf.push(c);
          p++;
        }
      } else if (c === BACKTICK) {
        const n = this.run(p, to);
        const close = this.codeClose(p + n, to, n);
        if (close !== null) {
          flush();
          tokens.push({ kind: "code", text: this.codeText(p + n, close) });
          p = close + n;
        } else {
          for (let i = 0; i < n; i++) buf.push(BACKTICK);
          p += n;
        }
      } else if (c === LESS && !inLink && this.autolinkEnd(p + 1, to) !== null) {
        const q = this.autolinkEnd(p + 1, to) ?? p;
        flush();
        const url = this.cps.slice(p + 1, q);
        tokens.push({ kind: "link", url: str(url), children: [{ kind: "text", cps: [...url] }] });
        p = q + 1;
      } else if (c === BRACKET_OPEN && !inLink && this.link(p, to) !== null) {
        const link = this.link(p, to) ?? [p, p, p];
        flush();
        const children = this.tokenize(p + 1, link[0], true);
        this.match(children);
        tokens.push({ kind: "link", url: str(this.unmarked(link[1], link[2])), children });
        p = link[2] + 1;
      } else if (c === STAR || c === UNDERSCORE || c === TILDE) {
        const n = this.run(p, to);
        if (c === TILDE && n < 2) {
          buf.push(c);
          p++;
        } else {
          flush();
          const before = p > from ? this.at(p - 1) : null;
          const after = p + n < to ? this.at(p + n) : null;
          let canOpen = after !== null && !isSpace(after);
          let canClose = before !== null && !isSpace(before);
          if (c === UNDERSCORE) {
            canOpen = canOpen && !(before !== null && isAlnum(before));
            canClose = canClose && !(after !== null && isAlnum(after));
          }
          tokens.push({ kind: "delim", char: c, length: n, canOpen, canClose, left: n, opens: [], closes: [] });
          p += n;
        }
      } else {
        buf.push(c);
        p++;
      }
    }
    flush();
    return tokens;
  }

  /** 強調の開きと閉じを組にする（コアの `match` と同じ。3 の規則と、探す深さ 32 を含む）。 */
  match(tokens: Token[]): void {
    const stacks = new Map<number, number[]>();
    tokens.forEach((token, index) => {
      if (token.kind !== "delim") return;
      const closer = token;
      if (closer.canClose) {
        while (closer.left > 0) {
          const own = stacks.get(closer.char) ?? [];
          let found = -1;
          for (let depth = own.length - 1; depth >= 0 && own.length - depth <= MAX_LOOKBACK; depth--) {
            const t = tokens[own[depth] ?? 0];
            if (t?.kind === "delim" && pairs(t, closer)) {
              found = depth;
              break;
            }
          }
          const top = own[found];
          const opener = top === undefined ? undefined : tokens[top];
          if (found < 0 || top === undefined || opener?.kind !== "delim") break;
          const use = closer.char === TILDE ? 2 : opener.left >= 2 && closer.left >= 2 ? 2 : 1;
          const kept = own.slice(0, found + 1);
          for (const [char, list] of stacks) {
            if (char === closer.char) continue;
            while (list.length > 0 && (list[list.length - 1] ?? 0) > top) list.pop();
          }
          opener.opens.push(use);
          opener.left -= use;
          closer.closes.push(use);
          closer.left -= use;
          if (opener.left === 0) kept.pop();
          stacks.set(closer.char, kept);
        }
      }
      if (closer.canOpen && closer.left > 0) {
        const list = stacks.get(closer.char) ?? [];
        list.push(index);
        stacks.set(closer.char, list);
      }
    });
  }

  /** from 以降で最初の、長さ n の逆引用符の並び（並びは始まりの小さい順なので二分探索。コアと同じ）。 */
  private codeClose(from: number, to: number, n: number): number | null {
    const starts = this.runs.get(n) ?? [];
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((starts[mid] ?? 0) < from) lo = mid + 1;
      else hi = mid;
    }
    const start = starts[lo];
    return start !== undefined && start + n <= to ? start : null;
  }

  private codeText(from: number, to: number): string {
    let body = this.unmarked(from, to).map((c) => (c === NL ? SPACE : c));
    if (body.length >= 2 && body[0] === SPACE && body[body.length - 1] === SPACE && body.some((c) => c !== SPACE)) {
      body = body.slice(1, -1);
    }
    return str(body);
  }

  private autolinkEnd(from: number, to: number): number | null {
    let q = from;
    while (q < to && this.at(q) !== GREATER && this.at(q) !== LESS && !isSpace(this.at(q))) {
      // 埋め込んだ値の入った <…> は、自動のリンクにしない。
      if (this.at(q) === VALUE_MARK) return null;
      q++;
    }
    if (q >= to || this.at(q) !== GREATER) return null;
    let k = from;
    if (!(k < q && isAsciiLetter(this.at(k)))) return null;
    while (k < q && (isAlnum(this.at(k)) || this.at(k) === PLUS || this.at(k) === DOT || this.at(k) === DASH)) k++;
    const scheme = k - from;
    if (scheme < 2 || scheme > 32 || k >= q || this.at(k) !== COLON) return null;
    return q;
  }

  /** `[文字](URL)` の `]`・URL の始まり・`)` の位置。 */
  private link(open: number, to: number): [number, number, number] | null {
    let level = 1;
    let k = open + 1;
    let closed = false;
    while (k < to && k - open - 1 <= MAX_LINK_TEXT) {
      const c = this.at(k);
      // `\` が飛ばすのは直後の ASCII の記号だけ（値の印 U+FFFF は飛ばさず、次の周で印として読む。コアと同じ）。
      if (this.isMark(k, to) || (c === BACKSLASH && k + 1 < to && isPunct(this.at(k + 1)))) {
        k += 2;
        continue;
      }
      if (c === BACKTICK) {
        const n = this.run(k, to);
        const close = this.codeClose(k + n, to, n);
        k = close !== null ? close + n : k + n;
        continue;
      }
      if (c === BRACKET_OPEN) level++;
      if (c === BRACKET_CLOSE) {
        level--;
        if (level === 0) {
          closed = true;
          break;
        }
      }
      k++;
    }
    if (!closed || k + 1 >= to || this.at(k + 1) !== PAREN_OPEN) return null;
    const urlFrom = k + 2;
    let r = urlFrom;
    while (r < to && this.at(r) !== PAREN_CLOSE) {
      if (this.isMark(r, to)) {
        r += 2;
        continue;
      }
      if (isSpace(this.at(r)) || this.at(r) === LESS || this.at(r) === PAREN_OPEN) return null;
      r++;
    }
    if (r >= to) return null;
    return [k, urlFrom, r];
  }
}

function pairs(opener: Delim, closer: Delim): boolean {
  if (closer.char === TILDE) return opener.left >= 2 && closer.left >= 2;
  const both = (opener.canOpen && opener.canClose) || (closer.canOpen && closer.canClose);
  return !(both && (opener.length + closer.length) % 3 === 0 && !(opener.length % 3 === 0 && closer.length % 3 === 0));
}

function applying(look: Look, char: number, use: number, sign: number): Look {
  if (char === TILDE) return { ...look, strike: look.strike + sign };
  if (use === 2) return { ...look, bold: look.bold + sign };
  return { ...look, italic: look.italic + sign };
}

function span(text: string, look: Look, link: string | undefined, code: boolean): InlineSpan {
  const s: InlineSpan = { text };
  if (look.bold > 0) s.bold = true;
  if (look.italic > 0) s.italic = true;
  if (look.strike > 0) s.strike = true;
  if (code) s.code = true;
  if (link !== undefined) s.link = link;
  return s;
}

function emit(tokens: readonly Token[], outer: Look, link: string | undefined, out: InlineSpan[]): void {
  let look = outer;
  for (const token of tokens) {
    if (token.kind === "text") out.push(span(str(token.cps), look, link, false));
    else if (token.kind === "code") out.push(span(token.text, look, link, true));
    else if (token.kind === "link") emit(token.children, look, token.url, out);
    else {
      for (const use of token.closes) look = applying(look, token.char, use, -1);
      if (token.left > 0) out.push(span(String.fromCodePoint(token.char).repeat(token.left), look, link, false));
      for (const use of token.opens) look = applying(look, token.char, use, 1);
    }
  }
}

function merge(spans: readonly InlineSpan[]): InlineSpan[] {
  const out: InlineSpan[] = [];
  for (const s of spans) {
    if (s.text === "") continue;
    const last = out[out.length - 1];
    if (last !== undefined && sameLook(last, s)) out[out.length - 1] = { ...last, text: last.text + s.text };
    else out.push({ ...s });
  }
  return out;
}

function sameLook(a: InlineSpan, b: InlineSpan): boolean {
  return a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.code === b.code && a.link === b.link;
}

/** B・I・取り消し線・コード・リンクのボタンで、選んだ範囲を記法で囲む。返す範囲は、囲んだ中の文字（リンクは URL の欄）。 */
export type WrapKind = "bold" | "italic" | "strike" | "code" | "link";

export function wrapSelection(text: string, start: number, end: number, kind: WrapKind): { text: string; start: number; end: number } {
  let from = Math.max(0, Math.min(start, end, text.length));
  let to = Math.min(text.length, Math.max(start, end, 0));
  // 両端の空白は記号の外に出す（`** 世界 **` は開けも閉じもしない）。空白だけの範囲はそのまま。
  if (text.slice(from, to).trim() !== "") {
    while (/\s/.test(text[from] ?? "")) from++;
    while (/\s/.test(text[to - 1] ?? "")) to--;
  }
  const inner = text.slice(from, to);
  if (kind === "link") {
    const label = inner === "" ? "リンク" : inner;
    const url = "https://";
    const next = `${text.slice(0, from)}[${label}](${url})${text.slice(to)}`;
    const urlStart = from + label.length + 3;
    return { text: next, start: urlStart, end: urlStart + url.length };
  }
  const mark = kind === "bold" ? "**" : kind === "italic" ? "*" : kind === "strike" ? "~~" : "`";
  const next = `${text.slice(0, from)}${mark}${inner}${mark}${text.slice(to)}`;
  return { text: next, start: from + mark.length, end: from + mark.length + inner.length };
}

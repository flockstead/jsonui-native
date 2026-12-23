// HTML の取り込み（#343）の、ブラウザに描かせて読む薄い部分。
// 見えない iframe（sandbox で JS は止める）に描き、要素ごとの箱の位置と計算済みのスタイルを html-import.ts の形に写す。
// `snapshotBody` はテストの見本作り（scripts/html-snapshots.ts。Playwright の Chromium）でも同じものを使うので、
// 外の名前を使わない 1 つの関数に閉じる（文字列にしてページに渡す）。

import { SNAPSHOT_STYLES, type SnapshotBox } from "./html-import.ts";
import { parseSnapshotMessage, snapshotScript } from "./html-snapshot-message.ts";

/** 描く幅（CSS の px）。ランディングページのスマホ向けの見た目で読む。 */
export const SNAPSHOT_WIDTH = 390;

/** 画像の読み込みを待つ上限（ミリ秒）。届かない画像は大きさの分かる範囲で読む。 */
const LOAD_TIMEOUT = 5000;

/**
 * 文書の body を読む。外の名前を参照しない（Playwright の evaluate に文字列で渡す）。
 * 中身が文字とインラインの要素だけの要素は 1 つの文字（kind: text）にまとめ、ブロックの間の文字は #text にする。
 */
export function snapshotBody(doc: Document, styleNames: readonly string[]): SnapshotBox | null {
  const view = doc.defaultView;
  if (view === null || doc.body === null) return null;
  const DEFAULTS = new Set(["0px", "none", "normal", "static", "visible", "rgba(0, 0, 0, 0)", "0s", "auto", "nowrap", "1", "start", "row", "border-box"]);
  const SKIP = new Set(["script", "style", "noscript", "template", "head", "meta", "link", "title", "br", "wbr"]);
  const REPLACED = new Set(["img", "svg", "video", "iframe", "canvas", "object", "embed", "audio", "input", "select", "textarea", "hr"]);
  // CSS の動き（animation・transition）は終わった形で読む（途中の不透明度 0 などを写さない）。無限に繰り返すものは止める。
  for (const animation of doc.getAnimations?.() ?? []) {
    try {
      animation.finish();
    } catch {
      animation.cancel();
    }
  }
  // srcset・picture の source で出し分ける画像は、候補から 1 つ選ぶ（currentSrc は使わない。下の img の所）。
  // 幅の書き方（400w）なら描いた幅の 2 倍以上でいちばん小さいもの、無ければいちばん大きいもの。それ以外は最初の候補。
  const pick = (srcset: string | null, width: number): string | null => {
    const list = (srcset ?? "")
      .split(/,\s+/)
      .map((part) => part.trim().split(/\s+/))
      .filter((words) => words[0] !== undefined && words[0] !== "")
      .map((words) => ({ url: words[0]!.replace(/,$/, ""), w: /^\d+w$/.test(words[1] ?? "") ? Number.parseInt(words[1]!, 10) : null }));
    if (list.length === 0) return null;
    const sized = list.filter((c) => c.w !== null).sort((a, b) => a.w! - b.w!);
    if (sized.length === 0) return list[0]!.url;
    return (sized.find((c) => c.w! >= width * 2) ?? sized[sized.length - 1]!).url;
  };
  // ブラウザと同じ順に選ぶ：picture の中で media の合う最初の source、次に img の srcset（src より先。src は srcset の無いブラウザ向けの控え）。
  const fromSrcset = (img: HTMLImageElement): string | null => {
    const width = img.getBoundingClientRect().width;
    const picture = img.parentElement;
    for (const source of picture !== null && picture.tagName.toLowerCase() === "picture" ? Array.from(picture.querySelectorAll(":scope > source")) : []) {
      const media = source.getAttribute("media");
      if (media !== null && media.trim() !== "" && !view.matchMedia(media).matches) continue;
      const url = pick(source.getAttribute("srcset") || source.getAttribute("data-srcset"), width);
      if (url !== null) return url;
    }
    return pick(img.getAttribute("srcset") || img.getAttribute("data-srcset"), width);
  };
  // 閉じた details は中身が描かれないので、開いて読む（閉じていたことは details: "closed" で渡す）。
  const closed = new Set<Element>();
  for (const details of Array.from(doc.querySelectorAll("details"))) {
    if (!(details as HTMLDetailsElement).open) {
      closed.add(details);
      (details as HTMLDetailsElement).open = true;
    }
  }
  // タブ（role="tablist" の中の role="tab" と、aria-controls で指す role="tabpanel"）は、選ばれていない板が隠れていて描かれないので、
  // 出して読む（どのタブ・板かは tab・panel で渡し、取り込みが state と visible で切り替える。#786）。
  const tabs = new Map<Element, { group: number; index: number; selected: boolean }>();
  const panels = new Map<Element, { group: number; index: number }>();
  let tabGroups = 0;
  for (const list of Array.from(doc.querySelectorAll('[role="tablist"]'))) {
    const items = Array.from(list.querySelectorAll('[role="tab"]'));
    const targets = items.map((tab) => {
      const id = (tab.getAttribute("aria-controls") ?? "").trim().split(/\s+/)[0] ?? "";
      const panel = id === "" ? null : doc.getElementById(id);
      return panel !== null && panel !== tab && !panel.contains(tab) && !tab.contains(panel) ? panel : null;
    });
    if (items.length < 2 || items.length > 50 || targets.some((t) => t === null || panels.has(t)) || new Set(targets).size !== targets.length) continue;
    const group = tabGroups++;
    items.forEach((tab, index) => {
      const panel = targets[index];
      if (panel === null || panel === undefined) return;
      tabs.set(tab, { group, index, selected: tab.getAttribute("aria-selected") === "true" });
      panels.set(panel, { group, index });
      if (panel.hasAttribute("hidden")) panel.removeAttribute("hidden");
      if (view.getComputedStyle(panel).display === "none") (panel as HTMLElement).style.setProperty("display", "block", "important");
    });
  }
  // カウントダウンの締め切り（#787）: 名前に end・deadline などを含む data 属性か、time の datetime の値で、
  // 時差の付いた日時（Z か ±HH:MM）かエポックの数（10 桁は秒、13 桁はミリ秒）だけを読む（時差の無い日時は、読む人の時差で変わるので読まない）。
  const DEADLINE_NAME = /^data-.*(end|deadline|expire|countdown|limit|until|target|finish|close)/i;
  const DEADLINE_DATE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})$/;
  const timeOf = (raw: string): number | undefined => {
    const value = raw.trim();
    if (/^\d{13}$/.test(value)) return Number(value);
    if (/^\d{10}$/.test(value)) return Number(value) * 1000;
    const m = DEADLINE_DATE.exec(value);
    if (m === null) return undefined;
    const offset = m[3] ?? "Z";
    const zone = offset === "Z" ? "Z" : `${offset.slice(0, 3)}:${offset.slice(-2)}`;
    const ms = Date.parse(`${m[1]}T${m[2]}${zone}`);
    return Number.isFinite(ms) ? ms : undefined;
  };
  const deadlineOf = (el: Element): number | undefined => {
    if (el.tagName.toLowerCase() === "time") {
      const at = timeOf(el.getAttribute("datetime") ?? "");
      if (at !== undefined) return at;
    }
    for (const attr of Array.from(el.attributes)) {
      if (!DEADLINE_NAME.test(attr.name)) continue;
      const at = timeOf(attr.value);
      if (at !== undefined) return at;
    }
    return undefined;
  };
  let sawDeadline = false;
  // 相対の URL を解く基準（#814）。base 要素 → 文書の URL（http・https のときだけ。エディタの srcdoc の枠は about:srcdoc）→
  // 保存したページの「saved from url」の印 → canonical → og:url の順。分からなければ無い（取り込みが相対の URL を捨てて知らせる）。
  const httpUrl = (value: string | null | undefined): string | undefined => {
    const v = (value ?? "").trim();
    if (!/^https?:\/\//i.test(v)) return undefined;
    try {
      return new URL(v).href;
    } catch {
      return undefined;
    }
  };
  const savedFrom = (): string | undefined => {
    const comments = [...Array.from(doc.childNodes), ...Array.from(doc.documentElement?.childNodes ?? []), ...Array.from(doc.head?.childNodes ?? [])];
    for (const node of comments) {
      if (node.nodeType !== 8) continue;
      const m = /saved from url=\(\d+\)(\S+)/i.exec(node.nodeValue ?? "");
      if (m !== null) return httpUrl(m[1]);
    }
    return undefined;
  };
  const baseUrl =
    (doc.querySelector("base[href]") !== null ? httpUrl(doc.baseURI) : undefined) ??
    httpUrl(doc.URL) ??
    savedFrom() ??
    httpUrl(doc.querySelector('link[rel~="canonical"][href]')?.getAttribute("href")) ??
    httpUrl(doc.querySelector('meta[property="og:url"][content]')?.getAttribute("content"));
  // 計算済みの background-image の url(…) は、文書の基準で解いた絶対の URL になる。エディタの srcdoc の枠（base 要素なし）では
  // 基準がエディタの URL なので、エディタの場所からの相対の URL に戻す（取り込みが baseUrl から解く。#838）。
  const borrowed = doc.URL === "about:srcdoc" && doc.querySelector("base[href]") === null ? httpUrl(doc.baseURI) : undefined;
  const unborrow = (value: string): string => {
    if (borrowed === undefined) return value;
    const here = new URL(borrowed);
    const dir = here.origin + here.pathname.slice(0, here.pathname.lastIndexOf("/") + 1);
    return value.replace(/url\("([^"]*)"\)/g, (all, url: string) =>
      url.startsWith(dir) ? `url("${url.slice(dir.length)}")` : url.startsWith(`${here.origin}/`) ? `url("${url.slice(here.origin.length)}")` : all,
    );
  };
  const scrollX = view.scrollX;
  const scrollY = view.scrollY;
  const styleOf = (el: Element): Record<string, string> => {
    const computed = view.getComputedStyle(el);
    const out: Record<string, string> = {};
    for (const name of styleNames) {
      const value = computed.getPropertyValue(name);
      // 既定の値は書かない（見本の JSON を小さくする。読む側は無い値を既定として扱う）。
      // 文字の大きさの 0px は既定の値でなく、文字を隠す書き方なので書く。
      // 文字の色の透明も、文字を隠す（切り抜いた背景を見せる）書き方なので書く。-webkit-text-fill-color は color と同じなら書かない。
      if (name === "-webkit-text-fill-color" && value === computed.getPropertyValue("color")) continue;
      // object-fit の既定は fill（ほかの値の fill とは別に、ここだけ既定として落とす）。
      if (name === "object-fit" && value === "fill") continue;
      // white-space の既定は normal。nowrap はほかの値（flex-wrap）の既定と同じ書き方なので、ここだけ normal を落として nowrap を残す。
      if (name === "white-space") {
        if (value !== "normal") out[name] = value;
        continue;
      }
      // flex-grow の既定は 0（1 はほかの値の既定と同じ書き方なので、ここだけ 0 を落として 1 を残す）。
      if (name === "flex-grow") {
        if (value !== "0") out[name] = value;
        continue;
      }
      // z-index の既定は auto。1 はほかの値（opacity）の既定と同じ書き方なので、ここだけ auto を落として 1 を残す。
      if (name === "z-index") {
        if (value !== "auto") out[name] = value;
        continue;
      }
      // overflow の既定は visible。auto はほかの値（width など）の既定と同じ書き方なので、ここだけ visible を落として auto を残す
      // （前は auto も落とし、高さ 0 に畳んで中を切り取る閉じたメニュー・横に送る auto の帯が visible に化けていた。12-09）。
      if (name === "overflow-x" || name === "overflow-y") {
        if (value !== "visible") out[name] = value;
        continue;
      }
      // order の既定は 0（ほかの値の 0 とは別に、ここだけ既定として落とす）。
      if (name === "order" && value === "0") continue;
      // text-overflow の既定は clip（ほかの値の clip とは別に、ここだけ既定として落とす）。
      if (name === "text-overflow" && value === "clip") continue;
      if (name === "background-image" && value.includes("url(")) {
        out[name] = unborrow(value);
        continue;
      }
      if (value !== "" && (!DEFAULTS.has(value) || name === "font-size" || name === "color" || name === "-webkit-text-fill-color")) out[name] = value;
    }
    return out;
  };
  const nameOf = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.getAttribute("id");
    if (id) return `${tag}#${id}`;
    const cls = (el.getAttribute("class") ?? "").trim().split(/\s+/)[0];
    return cls ? `${tag}.${cls}` : tag;
  };
  /**
   * 描かれる子（flat tree）。open な shadow root を持つ要素（Web Components）は shadow の中の子を、slot は割り当てられた子
   * （無ければ slot の中身）を読む。light DOM の子だけを読むと、shadow の中に描いたボタン・見出しが丸ごと消える。closed な shadow は読めない。
   */
  const flatChildren = (el: Element): ChildNode[] => {
    const root = el.shadowRoot;
    return Array.from((root ?? el).childNodes).flatMap((node) => (node.nodeType === 1 && (node as Element).tagName.toLowerCase() === "slot" ? slotted(node as HTMLSlotElement) : [node]));
  };
  const slotted = (slot: HTMLSlotElement): ChildNode[] => {
    const assigned = slot.assignedNodes({ flatten: true }) as ChildNode[];
    return assigned.length > 0 ? assigned : flatChildren(slot);
  };
  const isInline = (node: Node): boolean => {
    if (node.nodeType === 3) return true;
    if (node.nodeType !== 1) return true;
    const el = node as Element;
    // shadow root を持つ要素は、中身を 1 つの文字として読めない（innerText・textContent は shadow の中を含まない）ので、枠として読む。
    if (el.shadowRoot !== null) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "br" || tag === "wbr") return true;
    if (REPLACED.has(tag)) return false;
    const display = view.getComputedStyle(el).display;
    if (display === "none") return true;
    if (display !== "inline") return false;
    return Array.from(el.childNodes).every(isInline);
  };
  const hasText = (el: Element): boolean => Array.from(el.childNodes).some((n) => (n.nodeType === 3 ? (n.textContent ?? "").trim() !== "" : n.nodeType === 1 && !(SKIP.has((n as Element).tagName.toLowerCase()) && (n as Element).getClientRects().length === 0) && hasText(n as Element))); // 描かない noscript（JS が動くページ）の中の文字は数えない
  /**
   * 小文字を大文字の形で描く書体の見た目か（font-variant-caps・font-feature-settings の small-caps 類、大文字だけの書体）。
   * 文字は「Gifts for Her」でも画面には「GIFTS FOR HER」と出るので、取り込む文字を大文字にする。
   * 大文字だけの書体は、小文字と大文字の同じ語の高さを canvas で比べて見分ける。
   * 書体ごとに 1 回だけ測る。canvas なのでページの描き直しは起きない。
   */
  const capsCache = new Map<string, boolean>();
  let capsContext: CanvasRenderingContext2D | null | undefined;
  const drawsCaps = (s: CSSStyleDeclaration): boolean => {
    if (/^(?:all-)?(?:small|petite)-caps$/.test(s.fontVariantCaps)) return true;
    if (/["'](?:smcp|c2sc|pcap|c2pc)["'](?!\s*(?:0|off)\b)/.test(s.fontFeatureSettings)) return true;
    const font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const known = capsCache.get(font);
    if (known !== undefined) return known;
    if (capsContext === undefined) capsContext = doc.createElement("canvas").getContext("2d");
    let caps = false;
    if (capsContext !== null) {
      capsContext.font = font;
      // 幅は等幅の書体でも同じになるので、上に伸びない小文字の高さを大文字の高さと比べる（x の高さ≒大文字の高さなら大文字の字）。
      const lower = capsContext.measureText("acemnorsuvwxz").actualBoundingBoxAscent;
      const upper = capsContext.measureText("ACEMNORSUVWXZ").actualBoundingBoxAscent;
      caps = upper > 0 && lower >= upper * 0.95;
    }
    capsCache.set(font, caps);
    return caps;
  };
  /** text-transform（upper・lower）と、小文字を大文字の形で描く書体を文字に当てる（書体が大文字で描くなら lowercase でも大文字）。 */
  const casedText = (text: string, s: CSSStyleDeclaration): string =>
    s.textTransform === "uppercase" || drawsCaps(s) ? text.toUpperCase() : s.textTransform === "lowercase" ? text.toLowerCase() : text;
  const visibleText = (el: Element): string => {
    const text = (el as HTMLElement).innerText ?? el.textContent ?? "";
    // innerText は text-transform を当てている。書体が大文字で描くなら、それも当てる（中の部分ごとの書体は runs が見る）。
    return drawsCaps(view.getComputedStyle(el)) ? text.toUpperCase() : text;
  };
  /** 文字の中の、まわりと違う見た目の部分とリンクを数える。 */
  const inlineInfo = (el: Element): { mixed: boolean; links: number; href?: string; look?: Element; anchor?: Element } => {
    const base = view.getComputedStyle(el);
    let mixed = false;
    let links = 0;
    const anchors = Array.from(el.querySelectorAll("a[href]"));
    // 文字がまるごと 1 つのリンクなら、要素全体を押せるリンクにする。
    // リンクの中の文字がみなリンクと同じ見た目なら、その見た目（字の大きさ・太さ・色）を要素の文字の見た目にする（look）。
    // li の中の小さな字のリンク（フッターの並び）を、li の 16px でなくリンクの 12px で描くため。中で見た目が分かれていれば部分に読む。
    if (anchors.length === 1 && (anchors[0]!.textContent ?? "").trim() === (el.textContent ?? "").trim()) {
      const anchor = anchors[0]!;
      const href = anchor.getAttribute("href") ?? undefined;
      const own = view.getComputedStyle(anchor);
      const same = (e: Element): boolean => {
        const s = view.getComputedStyle(e);
        return s.fontWeight === own.fontWeight && s.color === own.color && s.fontSize === own.fontSize && s.fontStyle === own.fontStyle && backgroundOf(e, anchor) === undefined;
      };
      const uniform = Array.from(anchor.querySelectorAll("*")).every((e) => !hasText(e) || same(e)) && backgroundOf(anchor, el) === undefined && decorationOf(anchor, el) === decorationOf(el, el);
      const plain = el.querySelectorAll("*").length === anchor.querySelectorAll("*").length + 1;
      if (uniform && plain) return { mixed: false, links: 0, href, look: anchor, anchor };
      if (uniform) return { mixed: false, links: 0, href, anchor };
    }
    links = anchors.length;
    for (const child of Array.from(el.querySelectorAll("*"))) {
      const s = view.getComputedStyle(child);
      if (s.fontWeight !== base.fontWeight || s.color !== base.color || s.fontSize !== base.fontSize || s.fontStyle !== base.fontStyle || decorationOf(child, el) !== decorationOf(el, el) || backgroundOf(child, el) !== undefined) {
        if (hasText(child)) mixed = true;
      }
    }
    return { mixed, links };
  };
  /** 祖先をたどって合わせた、文字の線（text-decoration は継承されないが、子の文字にも描かれる）。 */
  const decorationOf = (from: Element, upTo: Element): string => {
    const lines = new Set<string>();
    for (let e: Element | null = from; e !== null; e = e.parentElement) {
      for (const line of view.getComputedStyle(e).textDecorationLine.split(/\s+/)) if (line !== "none" && line !== "") lines.add(line);
      if (e === upTo) break;
    }
    return lines.size === 0 ? "none" : [...lines].sort().join(" ");
  };
  /** el の中（el は含めない）で、いちばん内側の塗りのある背景。 */
  const backgroundOf = (from: Element, upTo: Element): string | undefined => {
    for (let e: Element | null = from; e !== null && e !== upTo; e = e.parentElement) {
      const bg = view.getComputedStyle(e).backgroundColor;
      if (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg;
    }
    return undefined;
  };
  /**
   * ::before・::after の文字（content がひとつの文字列のときだけ。counter()・attr()・url() などは読まない）。
   * 本文を font-size: 0 で隠し、疑似要素で別の文字を見せる書き方（「マイル」など）を写すため。
   */
  const pseudoRun = (node: Element, which: "::before" | "::after", upTo: Element): Record<string, string> | null => {
    const s = view.getComputedStyle(node, which);
    const content = s.content;
    if (s.display === "none" || !/^"(?:[^"\\]|\\.)*"$/.test(content)) return null;
    // 要素そのものの absolute の疑似要素の文字は、文の続きでなく置いた文字（placedWords）。
    if (node === upTo && (s.position === "absolute" || s.position === "fixed")) return null;
    let text: string;
    try {
      text = JSON.parse(content) as string;
    } catch {
      text = content.slice(1, -1);
    }
    // アイコンのフォント（私用領域の字）は文字として写さない。
    if (text.trim() === "" || /^[\s\uE000-\uF8FF\u{F0000}-\u{10FFFF}]*$/u.test(text)) return null;
    text = casedText(text, s);
    return { text, fontWeight: s.fontWeight, color: s.color, fontStyle: s.fontStyle, fontSize: s.fontSize, decoration: decorationOf(node, upTo) };
  };
  /** 読み込み済みの Web フォント（FontFace）の名前。アイコンのフォントの字を絵に写すのは、その書体が読めているときだけ。 */
  const loadedFamilies = (): Set<string> => {
    const out = new Set<string>();
    try {
      // DOM の型の FontFaceSet は反復できる形を宣言していない（lib.dom.iterable に無い）。ブラウザでは反復できる。
      for (const face of Array.from(doc.fonts as unknown as Iterable<FontFace>)) {
        if (face.status === "loaded") out.add(face.family.replace(/^["']|["']$/g, "").toLowerCase());
      }
    } catch {
      // FontFaceSet が無い環境では、字を絵に写さない。
    }
    return out;
  };
  let families: Set<string> | undefined;
  const urlOf = (value: string): string | undefined => {
    const m = /url\("([^"]*)"\)/.exec(value);
    return m === null || m[1] === "" ? undefined : unborrow(`url("${m[1]}")`).slice(5, -2);
  };
  /**
   * 文字も子も無い要素が ::before・::after で見せる絵（ヘッダーのメニュー・検索・カートのアイコン）。
   * - アイコンのフォントの字（私用領域の 1〜2 字）: 読み込み済みの書体なら、要素の大きさの 3 倍の canvas に描いた PNG（data:）にする。
   * - mask-image の url: その絵を src に、塗る色（background-color）を tint に。
   * - background-image の url: その絵を src に。
   * 要素そのものの mask-image も見る。どれも無ければ無い。疑似要素の絵が要素より小さければ、その大きさも残す（取り込みが真ん中に置く）。
   */
  const pseudoIcon = (el: Element, width: number, height: number): SnapshotBox["icon"] => {
    const own = view.getComputedStyle(el);
    const ownMask = urlOf(own.getPropertyValue("mask-image") || own.getPropertyValue("-webkit-mask-image"));
    if (ownMask !== undefined) return { src: ownMask, tint: own.backgroundColor };
    for (const which of ["::before", "::after"] as const) {
      const s = view.getComputedStyle(el, which);
      if (s.display === "none" || s.content === "none" || s.content === "normal") continue;
      // 疑似要素の大きさ（px で決まり、要素より小さいときだけ。真ん中に置く）。
      const w = parseFloat(s.width);
      const h = parseFloat(s.height);
      const size = w > 0 && h > 0 && (w < width - 0.5 || h < height - 0.5) && w <= width + 0.5 && h <= height + 0.5 ? { width: w, height: h } : {};
      const mask = urlOf(s.getPropertyValue("mask-image") || s.getPropertyValue("-webkit-mask-image"));
      if (mask !== undefined) return { src: mask, tint: s.backgroundColor, ...size };
      const background = urlOf(s.backgroundImage);
      if (background !== undefined) return { src: background, ...size };
      if (!/^"(?:[^"\\]|\\.)*"$/.test(s.content)) continue;
      let text: string;
      try {
        text = JSON.parse(s.content) as string;
      } catch {
        continue;
      }
      if (!/^[\uE000-\uF8FF\u{F0000}-\u{10FFFF}]{1,2}$/u.test(text)) continue;
      families ??= loadedFamilies();
      const family = (s.fontFamily.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "").toLowerCase();
      if (!families.has(family)) continue;
      try {
        const canvas = doc.createElement("canvas");
        const scale = 3;
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext("2d");
        if (ctx === null) continue;
        ctx.scale(scale, scale);
        ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        ctx.fillStyle = s.color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, width / 2, height / 2);
        return { src: canvas.toDataURL("image/png") };
      } catch {
        continue;
      }
    }
    return undefined;
  };
  /**
   * 文字も子も無い位置指定の要素が ::before・::after で描く単色の形（ハンバーガーの上下の棒など）を、absolute の子の箱にする。
   * 疑似要素が absolute で、包含ブロックが要素（要素が static でない）、単色の塗りがあり、絵・transform が無いものだけ。
   * 位置は要素の padding の箱の左上から、計算済みの top・left（Chromium は px に解く）で決める。
   */
  const pickStyle = (style: SnapshotBox["style"], names: ReadonlyArray<keyof SnapshotBox["style"]>): SnapshotBox["style"] =>
    Object.fromEntries(names.filter((name) => style[name] !== undefined).map((name) => [name, style[name]]));
  /** 文字が、描く所の無い子（clip で切った sr-only・1px 以下の箱）の中にしか無いか。 */
  const onlyHiddenText = (el: Element): boolean =>
    Array.from(el.childNodes).every((node) => {
      if (node.nodeType === 3) return (node.textContent ?? "").trim() === "";
      if (node.nodeType !== 1 || !hasText(node as Element)) return true;
      const r = (node as Element).getBoundingClientRect();
      return (r.width <= 1 && r.height <= 1) || clippedAway(node as Element, r.width, r.height);
    });
  const pseudoShapes = (el: Element, rect: { x: number; y: number }): SnapshotBox[] => {
    const own = view.getComputedStyle(el);
    if (own.position === "static") return [];
    const out: SnapshotBox[] = [];
    for (const which of ["::before", "::after"] as const) {
      const s = view.getComputedStyle(el, which);
      if (s.display === "none" || s.content === "none" || s.content === "normal" || s.position !== "absolute") continue;
      // 動かすだけの transform（translateY(-5px) で縦の棒をずらす＋の印）は位置に足す。回す・拡大するものは飛ばす。
      const move = s.transform === "none" ? [0, 0] : /^matrix\(1, 0, 0, 1, (-?[\d.e+-]+), (-?[\d.e+-]+)\)$/.exec(s.transform)?.slice(1).map(Number);
      if (move === undefined || s.backgroundImage !== "none" || s.visibility === "hidden" || Number(s.opacity) === 0) continue;
      if (s.backgroundColor === "rgba(0, 0, 0, 0)" || s.backgroundColor === "transparent") continue;
      const pxOf = (v: string): number => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : NaN);
      const top = pxOf(s.top);
      const left = pxOf(s.left);
      const width = pxOf(s.width);
      const height = pxOf(s.height);
      if (!Number.isFinite(top) || !Number.isFinite(left) || !(width > 0) || !(height > 0)) continue;
      const style: SnapshotBox["style"] = { display: "block", position: "absolute", "background-color": s.backgroundColor };
      for (const corner of ["top-left", "top-right", "bottom-right", "bottom-left"] as const) {
        const radius = s.getPropertyValue(`border-${corner}-radius`);
        if (radius !== "" && radius !== "0px") style[`border-${corner}-radius`] = radius;
      }
      out.push({
        tag: "span",
        name: `${nameOf(el)}${which}`,
        kind: "element",
        x: rect.x + (parseFloat(own.borderLeftWidth) || 0) + left + (move[0] ?? 0),
        y: rect.y + (parseFloat(own.borderTopWidth) || 0) + top + (move[1] ?? 0),
        width,
        height,
        style,
        children: [],
      });
    }
    return out;
  };
  /** slot に割り当てた節の slot（shadow の中の場所）。割り当てが無ければ null。継ぐ見た目は slot の場所のものになる。 */
  const slotOf = (node: Node): Element | null => (node as Node & { assignedSlot?: Element | null }).assignedSlot ?? null;
  /** el かその中に、疑似要素の文字があるか。 */
  const hasPseudoText = (el: Element): boolean =>
    [el, ...Array.from(el.querySelectorAll("*"))].some((e) => view.getComputedStyle(e).display !== "none" && (pseudoRun(e, "::before", el) !== null || pseudoRun(e, "::after", el) !== null));
  /**
   * 文字の部分ごとの見た目とリンク（spans にする）。br は改行にする。疑似要素の文字も、その要素の前・後ろの部分にする。
   * 空白は el の white-space に従う: normal・nowrap は空白・タブ・改行を続けて 1 つの空白に、pre-line は改行を残し、pre・pre-wrap・break-spaces はそのまま。
   * 全角スペース・NBSP はまとめない（ブラウザと同じ）。text-transform の upper・lower は文字に当てる。
   */
  const runsOf = (el: Element): Array<Record<string, string>> => {
    const whiteSpace = view.getComputedStyle(el).whiteSpace;
    const keepAll = whiteSpace === "pre" || whiteSpace === "pre-wrap" || whiteSpace === "break-spaces";
    const keepLines = keepAll || whiteSpace === "pre-line";
    const runs: Array<Record<string, string>> = [];
    const push = (run: Record<string, string>): void => {
      const pieces = keepLines ? run.text!.split("\n") : [run.text!];
      pieces.forEach((piece, i) => {
        if (i > 0) runs.push({ text: "\n" });
        runs.push({ ...run, text: keepAll ? piece : piece.replace(/[ \t\r\f]+/g, " ").replace(keepLines ? /(?!)/ : /\n/g, " ").replace(/ {2,}/g, " ") });
      });
    };
    const walk = (node: Node): void => {
      if (node.nodeType === 3) {
        const parent = node.parentElement ?? el;
        // slot に割り当てた文字は、slot の場所の見た目（shadow の中の text-transform など）を継ぐ。
        const s = view.getComputedStyle(slotOf(node) ?? parent);
        const text = casedText(node.textContent ?? "", s);
        const run: Record<string, string> = { text, fontWeight: s.fontWeight, color: s.color, fontStyle: s.fontStyle, fontSize: s.fontSize, decoration: decorationOf(parent, el) };
        const background = backgroundOf(parent, el);
        if (background !== undefined) run.background = background;
        const anchor = parent.closest("a[href]");
        if (anchor !== null && el.contains(anchor)) run.href = anchor.getAttribute("href") ?? "";
        push(run);
      } else if (node.nodeType === 1) {
        const child = node as Element;
        if (child.tagName.toLowerCase() === "br") runs.push({ text: "\n" });
        else if (view.getComputedStyle(child).display !== "none") walkElement(child);
      }
    };
    const walkElement = (element: Element): void => {
      const before = pseudoRun(element, "::before", el);
      if (before !== null) push(before);
      for (const c of Array.from(element.childNodes)) walk(c);
      const after = pseudoRun(element, "::after", el);
      if (after !== null) push(after);
    };
    walkElement(el);
    if (!keepAll) {
      // 空白をまとめる: 前の（空でない）部分が空白か改行で終わるなら、次の頭の空白を落とす。改行の前の空白も落とす。
      let previous: Record<string, string> | undefined;
      for (const run of runs) {
        if (run.text === "\n") {
          if (previous !== undefined) previous.text = previous.text!.replace(/ $/, "");
        } else if (previous === undefined || /[ \n]$/.test(previous.text!)) run.text = run.text!.replace(/^ /, "");
        if (run.text !== "") previous = run;
      }
      if (previous !== undefined) previous.text = previous.text!.replace(/ $/, "");
    }
    return runs.filter((run) => run.text !== "");
  };
  /** 要素の中の文字を描いた幅（行の箱の左端から右端まで）。文字の箱が無ければ undefined。 */
  const textWidthOf = (el: Node): number | undefined => {
    const range = doc.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) return undefined;
    const left = rects.reduce((m, r) => Math.min(m, r.left), Number.POSITIVE_INFINITY);
    const right = rects.reduce((m, r) => Math.max(m, r.right), Number.NEGATIVE_INFINITY);
    return Math.round((right - left) * 100) / 100;
  };
  const rectOf = (rect: DOMRect): { x: number; y: number; width: number; height: number } => ({
    x: Math.round((rect.left + scrollX) * 100) / 100,
    y: Math.round((rect.top + scrollY) * 100) / 100,
    width: Math.round(rect.width * 100) / 100,
    height: Math.round(rect.height * 100) / 100,
  });
  /**
   * インラインの svg を、それだけで描ける SVG の文字列にする（ページの CSS で決めた塗り・線は、計算した値を属性に写す）。
   * ページの別の所に置いた記号（use の href="#…"）は defs に写す。スクリプト・foreignObject・on* の属性は落とす。
   * 大きすぎる（SVG_LIMIT 字を超える）ものは null（画像の代わりの枠にして知らせる）。
   */
  const SVG_LIMIT = 30000;
  // 写す塗り・線の値と、その既定（既定と同じなら書かない。SVG を短くする）。
  const PAINTED: Record<string, string> = { fill: "rgb(0, 0, 0)", stroke: "none", "stroke-width": "1px", "fill-rule": "nonzero", "stroke-linecap": "butt", "stroke-linejoin": "miter", opacity: "1", "fill-opacity": "1", "stroke-opacity": "1" };
  const svgMarkup = (el: Element, width: number, height: number): string | null => {
    const clone = el.cloneNode(true) as Element;
    const originals = [el, ...Array.from(el.querySelectorAll("*"))];
    const copies = [clone, ...Array.from(clone.querySelectorAll("*"))];
    originals.forEach((original, i) => {
      const copy = copies[i];
      if (copy === undefined) return;
      const tagName = original.tagName.toLowerCase();
      if (tagName === "script" || tagName === "foreignobject" || tagName === "style") {
        copy.remove();
        return;
      }
      for (const attr of Array.from(copy.attributes)) if (/^on/i.test(attr.name)) copy.removeAttribute(attr.name);
      if (["path", "circle", "rect", "ellipse", "line", "polyline", "polygon", "g", "svg", "use", "text"].includes(tagName)) {
        const cs = view.getComputedStyle(original);
        // 受け継ぐ値（opacity のほか）は、親と同じなら書かない（親から受け継ぐ）。svg 自身と opacity は既定と比べる。
        const up = original === el || original.parentElement === null ? null : view.getComputedStyle(original.parentElement);
        for (const [name, initial] of Object.entries(PAINTED)) {
          const value = cs.getPropertyValue(name);
          const inherited = name === "opacity" || up === null ? initial : up.getPropertyValue(name);
          if (value !== "" && value !== inherited) copy.setAttribute(name, value);
          else copy.removeAttribute(name);
        }
      }
    });
    const defs: string[] = [];
    for (const use of Array.from(clone.querySelectorAll("use"))) {
      const ref = (use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? "").trim();
      if (!ref.startsWith("#")) continue;
      const target = doc.getElementById(ref.slice(1));
      if (target !== null && !el.contains(target)) defs.push(new XMLSerializer().serializeToString(target));
    }
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(Math.round(width * 100) / 100));
    clone.setAttribute("height", String(Math.round(height * 100) / 100));
    let markup = new XMLSerializer().serializeToString(clone);
    if (defs.length > 0) markup = markup.replace(/>/, `><defs>${defs.join("")}</defs>`);
    return markup.length <= SVG_LIMIT ? markup : null;
  };

  // clip・clip-path で描く所が無くなる要素（読み上げだけに残す sr-only の書き方）。clip は absolute・fixed にだけ効く（#791）。
  const LENGTH = /^(-?[\d.]+)(px|%)?$/;
  const lengthOf = (value: string, whole: number): number | null => {
    const m = LENGTH.exec(value.trim());
    if (m === null) return null;
    const n = Number(m[1]);
    return m[2] === "%" ? (n / 100) * whole : n;
  };
  const clippedAway = (el: Element, width: number, height: number): boolean => {
    const computed = view.getComputedStyle(el);
    const position = computed.position;
    const clip = /^rect\((.*)\)$/.exec(computed.getPropertyValue("clip").trim());
    if (clip !== null && (position === "absolute" || position === "fixed")) {
      const [top, right, bottom, left] = (clip[1] ?? "").split(/[\s,]+/).filter((v) => v !== "");
      const edge = (value: string | undefined, auto: number): number | null => (value === undefined || value === "auto" ? auto : lengthOf(value, 0));
      const t = edge(top, 0);
      const r = edge(right, width);
      const b = edge(bottom, height);
      const l = edge(left, 0);
      if (t !== null && r !== null && b !== null && l !== null && (r <= l || b <= t)) return true;
    }
    const path = computed.getPropertyValue("clip-path").trim();
    const inset = /^inset\(([^)]*)\)$/.exec(path);
    if (inset !== null) {
      const values = (inset[1] ?? "").split(/\s+round\s+/)[0]?.split(/\s+/).filter((v) => v !== "") ?? [];
      const [a, b = a, c = a, d = b] = values;
      const top = a === undefined ? null : lengthOf(a, height);
      const right = b === undefined ? null : lengthOf(b, width);
      const bottom = c === undefined ? null : lengthOf(c, height);
      const left = d === undefined ? null : lengthOf(d, width);
      if (top !== null && right !== null && bottom !== null && left !== null && (top + bottom >= height || left + right >= width)) return true;
    }
    // 半径 0 の円・楕円も描く所が無い。
    return /^circle\(\s*0(px|%)?(\s|\))/.test(path) || /^ellipse\(\s*0(px|%)?\s+[^)]*\)|^ellipse\(\s*[^\s)]+\s+0(px|%)?(\s|\))/.test(path);
  };

  const read = (el: Element): SnapshotBox | null => {
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag)) return null;
    const style = styleOf(el);
    if (style.display === "none") return null;
    const box: SnapshotBox = { tag, name: nameOf(el), kind: "element", ...rectOf(el.getBoundingClientRect()), style, children: [] };
    if (clippedAway(el, box.width, box.height)) return null;
    if (tag === "a" && el.getAttribute("href") !== null) {
      box.href = el.getAttribute("href") ?? undefined;
      // 読み上げの名前（#1263）。見えないように切った「読み上げ専用の文字」も textContent には残る。
      const label = (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").replace(/\s+/g, " ").trim();
      if (label !== "") box.label = Array.from(label).slice(0, 200).join("");
    }
    const tab = tabs.get(el);
    if (tab !== undefined) box.tab = tab;
    const panel = panels.get(el);
    if (panel !== undefined) box.panel = panel;
    const deadline = deadlineOf(el);
    if (deadline !== undefined) {
      box.deadline = deadline;
      sawDeadline = true;
    }
    if (tag === "img") {
      const img = el as HTMLImageElement;
      // 遅れて読む画像の控えの data: の画素（1 画素の gif・空の svg）は、data-src を先に見る。
      const own = (img.getAttribute("src") ?? "").trim();
      const src = (fromSrcset(img) || (/^data:/i.test(own) ? img.getAttribute("data-src") || own : own || img.getAttribute("data-src")) || "").trim();
      // 相対の URL はそのまま渡す（取り込みが body の baseUrl から解く。#814）。
      if (src !== "") box.src = src;
      box.alt = img.getAttribute("alt") ?? undefined;
      return box;
    }
    if (tag === "video") {
      // 動画の URL（読み込んだもの・src・最初の source）と、ポスター・再生の属性。
      const video = el as HTMLVideoElement;
      // currentSrc は使わない（エディタの srcdoc の枠では、相対の URL をエディタの URL から解いてしまう）。相対の URL は取り込みが解く（#814）。
      const source = (video.getAttribute("src") || video.querySelector("source[src]")?.getAttribute("src") || "").trim();
      if (source !== "") box.src = source;
      const media: Record<string, string> = {};
      const poster = (video.getAttribute("poster") ?? "").trim();
      if (poster !== "") media.poster = poster;
      for (const name of ["autoplay", "loop", "muted", "controls", "playsinline"]) if (video.hasAttribute(name) || (name === "muted" && video.muted)) media[name] = "true";
      box.media = media;
      return box;
    }
    if (tag === "select") {
      // 選択欄は、選んでいる選択肢と選択肢の並び（value と見えている文字）を読む。取り込みが picker にする。
      const select = el as HTMLSelectElement;
      const field: Record<string, string> = { type: select.multiple ? "select-multiple" : "select", value: select.value };
      for (const name of ["name", "disabled"]) {
        const value = el.getAttribute(name);
        if (value !== null) field[name] = value;
      }
      box.field = field;
      box.choices = Array.from(select.options).slice(0, 1000).map((option) => ({ value: option.value, label: (option.label || option.text).replace(/\s+/g, " ").trim() }));
      return box;
    }
    if (tag === "input" || tag === "textarea") {
      const field: Record<string, string> = { type: tag === "textarea" ? "textarea" : (el.getAttribute("type") ?? "text").trim().toLowerCase() };
      if (tag === "textarea" && (el.textContent ?? "") !== "") field.value = el.textContent ?? "";
      for (const name of ["name", "placeholder", "rows", "maxlength", "autocomplete", "value", "disabled", "readonly", "checked"]) {
        const value = el.getAttribute(name);
        if (value !== null) field[name] = value;
      }
      box.field = field;
      return box;
    }
    if (tag === "svg") {
      const markup = svgMarkup(el, box.width, box.height);
      if (markup !== null) box.svg = markup;
      return box;
    }
    if (REPLACED.has(tag)) return box;
    const nodes = flatChildren(el);
    // slot に割り当てた子を読むときも、文字の読み方（innerText）は slot の中を含まないので、子を 1 つずつ読む。
    const flat = el.shadowRoot === null && nodes.length === el.childNodes.length && nodes.every((node, i) => node === el.childNodes[i]);
    // 読み上げだけの文字（sr-only の span）しか持たず、疑似要素が絵を描くアイコンのリンク（ヘッダーのカート）は、文字の無い要素と同じく絵を読む。
    if (flat && hasText(el) && box.width > 0 && box.height > 0 && onlyHiddenText(el) && !hasPseudoText(el)) {
      const icon = pseudoIcon(el, box.width, box.height);
      if (icon !== undefined) {
        box.icon = icon;
        return box;
      }
    }
    const placed = placedWords(el, box, style);
    if (flat && nodes.every(isInline) && placed.length === 0) {
      const pseudo = hasPseudoText(el);
      if (!hasText(el) && !pseudo) {
        if (box.width <= 0 || box.height <= 0 || el.children.length > 0) return null;
        const icon = pseudoIcon(el, box.width, box.height);
        if (icon !== undefined) box.icon = icon;
        else {
          const shapes = pseudoShapes(el, box);
          // 形が要素の外にはみ出す（ハンバーガーの上下の棒）なら、要素を形の全体を包む塗りの無い枠にし、要素の塗りも子の形にする。
          if (shapes.length > 0) {
            const own: SnapshotBox = { ...box, name: `${box.name}::self`, style: { display: "block", position: "absolute", ...pickStyle(box.style, ["background-color", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"]) }, children: [] };
            const all = own.style["background-color"] === undefined ? shapes : [own, ...shapes];
            const x = Math.min(box.x, ...all.map((b) => b.x));
            const y = Math.min(box.y, ...all.map((b) => b.y));
            const right = Math.max(box.x + box.width, ...all.map((b) => b.x + b.width));
            const bottom = Math.max(box.y + box.height, ...all.map((b) => b.y + b.height));
            const { "background-color": _, ...rest } = box.style;
            Object.assign(box, { x, y, width: right - x, height: bottom - y, style: rest, children: all });
          }
        }
        return box;
      }
      box.kind = "text";
      box.text = visibleText(el);
      const drawn = textWidthOf(el);
      if (drawn !== undefined) box.textWidth = drawn;
      // 文字の中の要素（time など）にある締め切りも、この文字の締め切りとして読む。
      if (box.deadline === undefined) {
        for (const inner of Array.from(el.querySelectorAll("*"))) {
          const at = deadlineOf(inner);
          if (at === undefined) continue;
          box.deadline = at;
          sawDeadline = true;
          break;
        }
      }
      const info = inlineInfo(el);
      if (info.href !== undefined && box.href === undefined) box.href = info.href;
      if (info.look !== undefined) {
        // 要素の文字の見た目を、文字を包むリンクの見た目にする（字の大きさ・太さ・形・色）。行の高さは要素のまま（行の箱は要素が決める）。
        const look = styleOf(info.look);
        for (const key of ["font-size", "font-weight", "font-style", "color", "-webkit-text-fill-color", "font-family"]) {
          if (look[key] !== undefined) style[key] = look[key]!;
          else delete style[key];
        }
      }
      if (info.anchor !== undefined) {
        // 文字を包む inline のリンクの左右の余白・枠・margin（ナビの項目の `li > a { padding: 0 10px }`）は、文字の左右の空きとして描かれる。
        // 要素の文字にまとめると消えるので、要素の左右の余白に足す（上下は inline では行の箱を広げないので足さない）。
        // 何行にも折れたリンクの余白は最初と最後の行の端にだけ付くので、1 行のリンクだけ。
        const a = view.getComputedStyle(info.anchor);
        if (a.display === "inline" && info.anchor.getClientRects().length === 1) {
          for (const side of ["left", "right"] as const) {
            const sum = (values: string[]): number => values.map((v) => parseFloat(v)).filter((v) => Number.isFinite(v) && v > 0).reduce((total, v) => total + v, 0);
            const inner = sum([a.getPropertyValue(`padding-${side}`), a.getPropertyValue(`border-${side}-width`)]);
            const extra = inner + sum([a.getPropertyValue(`margin-${side}`)]);
            if (extra < 1) continue;
            const own = parseFloat(style[`padding-${side}`] ?? "0");
            style[`padding-${side}`] = `${(Number.isFinite(own) ? own : 0) + extra}px`;
            // 描いた文字の幅（範囲の幅）はリンクの余白・枠を含む（margin は含まない）ので、その分を引いて字の幅にそろえる。
            if (box.textWidth !== undefined) box.textWidth = Math.max(0, box.textWidth - inner);
          }
        }
      }
      // 疑似要素の文字があれば、部分ごとに読む（本文が font-size: 0 でも、見えている文字を写す）。
      if (info.mixed || pseudo) box.mixed = true;
      if (info.links > 0) box.inlineLinks = info.links;
      if (info.mixed || pseudo || info.links > 0) {
        const runs = runsOf(el);
        // 部分は DOM の文字を読むので、::first-letter の大文字（「all day comfort」を「All day comfort」と描く札）が落ちる。
        // 部分をつないだ文字が見えている文字と大文字小文字だけ違うなら、見えている文字の大文字小文字を部分に写す。
        const shown = box.text ?? "";
        const joined = runs.map((run) => run.text ?? "").join("");
        if (joined !== shown && joined.length === shown.length && joined.toLowerCase() === shown.toLowerCase()) {
          let at = 0;
          for (const run of runs) {
            const length = (run.text ?? "").length;
            run.text = shown.slice(at, at + length);
            at += length;
          }
        }
        box.runs = runs as unknown as SnapshotBox["runs"];
        if (pseudo) box.text = runs.filter((run) => run.fontSize !== "0px").map((run) => run.text).join("");
      }
      return box;
    }
    collect(nodes, box, style);
    // 子を持つ要素の疑似要素の文字（値段の間の「 - 」など）も、隣の子の横に置いた文字にする。
    pseudoWords(el, box, style);
    box.children.push(...placed);
    // 子を持つ要素の疑似要素が描く小さな形（開閉の見出しの右端の＋を作る 2 本の棒）も子にする。::before は子の前、::after は後ろ。
    // 大きな形（写真に重ねる暗い幕など）は、重なり方を読めないので写さない。
    const marks = pseudoShapes(el, box).filter((shape) => shape.width <= 48 && shape.height <= 48);
    if (marks.length > 0) box.children = [...marks.filter((m) => m.name.endsWith("::before")), ...box.children, ...marks.filter((m) => m.name.endsWith("::after"))];
    if (tag === "details") {
      // 見出し（summary）と中身に分け、中身を 1 つの枠にまとめる（開閉で出し入れする）。
      const summary = box.children.findIndex((c) => c.tag === "summary");
      if (summary >= 0) {
        box.details = closed.has(el) ? "closed" : "open";
        const rest = box.children.filter((_, i) => i !== summary);
        const head = box.children[summary]!;
        if (rest.length > 0) {
          // 子が多くても引数の数の上限に当たらないよう、spread でなく畳み込みで求める。
          const x = rest.reduce((m, c) => Math.min(m, c.x), Number.POSITIVE_INFINITY);
          const y = rest.reduce((m, c) => Math.min(m, c.y), Number.POSITIVE_INFINITY);
          const width = rest.reduce((m, c) => Math.max(m, c.x + c.width), Number.NEGATIVE_INFINITY) - x;
          const height = rest.reduce((m, c) => Math.max(m, c.y + c.height), Number.NEGATIVE_INFINITY) - y;
          box.children = [head, { tag: "div", name: "details の中身", kind: "element", x, y, width, height, style: {}, children: rest }];
        } else box.children = [head];
      }
    }
    return box;
  };
  /** 子の並びを読んで box に足す。display: contents の要素は箱を作らないので、その子を同じ並びに引き上げる。 */
  /**
   * 子を持つ要素の ::before・::after の文字を、流れの中の最初の子の前・最後の子の後ろに置いた #text の子にする（ボタンの「add to cart」と値段の間の「 - 」）。
   * 疑似要素の箱は測れないので、字の幅を canvas で測って隣の子の横に置く。行を分ける（block・flex の）疑似要素・位置指定の疑似要素は置き場所が決まらないので読まない。
   */
  // 要素の absolute の疑似要素の文字（開閉の見出しの右端の「＋」）は描いた位置の absolute の文字に。前は文の続きにつないでいた（12-10）。
  const placedWords = (el: Element, box: SnapshotBox, style: Record<string, string>): SnapshotBox[] => {
    const own = view.getComputedStyle(el);
    return own.position === "static" ? [] : (["::before", "::after"] as const).flatMap((which) => {
      const s = view.getComputedStyle(el, which);
      const run = s.position === "absolute" ? pseudoRun(el, which, doc.documentElement) : null;
      const width = parseFloat(s.width), height = parseFloat(s.height), left = parseFloat(s.left), top = parseFloat(s.top);
      if (run === null || run.fontSize === "0px" || ![width, height, left, top].every(Number.isFinite) || width <= 0 || height <= 0) return [];
      const m = /^matrix\(([^)]*)\)$/.exec(s.transform)?.[1]?.split(",").map(Number) ?? [1, 0, 0, 1, 0, 0];
      const x = box.x + (parseFloat(own.borderLeftWidth) || 0) + left + (m[4] ?? 0);
      const y = box.y + (parseFloat(own.borderTopWidth) || 0) + top + (m[5] ?? 0);
      const textStyle: Record<string, string> = { position: "absolute", color: run.color ?? s.color, "font-size": run.fontSize ?? s.fontSize, "font-weight": run.fontWeight ?? s.fontWeight, "font-family": s.fontFamily, "text-align": s.textAlign, "line-height": s.lineHeight, ...(style["letter-spacing"] === undefined ? {} : { "letter-spacing": style["letter-spacing"] }) };
      return [{ tag: "#text", name: `${box.name}${which}`, kind: "#text" as const, x, y, width, height, textWidth: width, style: textStyle, text: (run.text ?? "").replace(/\s+/g, " ").trim(), children: [] }];
    });
  };
  const pseudoWords = (el: Element, box: SnapshotBox, style: Record<string, string>): void => {
    const flow = box.children.filter((c) => c.style.position !== "absolute" && c.style.position !== "fixed" && c.width > 0 && c.height > 0);
    if (flow.length === 0) return;
    for (const which of ["::before", "::after"] as const) {
      const run = pseudoRun(el, which, el);
      if (run === null || run.fontSize === "0px") continue;
      const s = view.getComputedStyle(el, which);
      if (s.position !== "static" && s.position !== "relative") continue;
      // flex の横並びの中の疑似要素は block になるが、子と同じ行に並ぶ。
      const own = view.getComputedStyle(el);
      const inRow = /flex$/.test(own.display) && !own.flexDirection.startsWith("column");
      if (!/^inline(?:-block)?$/.test(s.display) && !inRow) continue;
      if (capsContext === undefined) capsContext = doc.createElement("canvas").getContext("2d");
      if (capsContext === null) return;
      capsContext.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const spacing = parseFloat(s.letterSpacing) || 0;
      const raw = run.text ?? "";
      const width = capsContext.measureText(raw).width + spacing * [...raw].length;
      if (!(width > 0)) continue;
      const near = which === "::before" ? flow[0]! : flow[flow.length - 1]!;
      const x = which === "::before" ? near.x - width - (parseFloat(s.marginRight) || 0) : near.x + near.width + (parseFloat(s.marginLeft) || 0);
      const textStyle: Record<string, string> = {};
      for (const key of ["font-family", "text-align", "line-height", "letter-spacing", "white-space"]) if (style[key] !== undefined) textStyle[key] = style[key]!;
      textStyle.color = run.color ?? s.color;
      textStyle["font-size"] = run.fontSize ?? s.fontSize;
      textStyle["font-weight"] = run.fontWeight ?? s.fontWeight;
      textStyle["font-style"] = run.fontStyle ?? s.fontStyle;
      textStyle["font-family"] = s.fontFamily;
      const word: SnapshotBox = { tag: "#text", name: `${box.name}${which}`, kind: "#text", x, y: near.y, width, height: near.height, textWidth: width, style: textStyle, text: raw.replace(/\s+/g, " ").trim(), children: [] };
      if (which === "::before") box.children.unshift(word);
      else box.children.push(word);
    }
  };
  const collect = (nodes: ChildNode[], box: SnapshotBox, style: Record<string, string>): void => {
    // ブロックの間の文字は、親の文字の見た目だけを持つ（位置決め・変形などの知らせを文字ごとに重ねない）。
    const textStyle: Record<string, string> = {};
    for (const key of ["color", "font-family", "font-size", "font-weight", "font-style", "text-align", "text-decoration-line", "line-height", "letter-spacing", "white-space"]) {
      if (style[key] !== undefined) textStyle[key] = style[key]!;
    }
    for (const node of nodes) {
      if (node.nodeType === 1 && view.getComputedStyle(node as Element).display === "contents") {
        collect(flatChildren(node as Element), box, style);
        continue;
      }
      if (node.nodeType === 3) {
        const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
        if (text === "") continue;
        const range = doc.createRange();
        range.selectNodeContents(node);
        // text-transform の upper・lower は文字に当てる（部分の文字・innerText と同じ。#823）。
        // 小文字を大文字の形で描く書体も同じ。
        const host = slotOf(node) ?? node.parentElement;
        const shown = host === null ? text : casedText(text, view.getComputedStyle(host));
        const rect = rectOf(range.getBoundingClientRect());
        box.children.push({ tag: "#text", name: "文字", kind: "#text", ...rect, textWidth: rect.width, style: textStyle, text: shown, children: [] });
      } else if (node.nodeType === 1) {
        const child = node as Element;
        if (isInline(child) && hasText(child)) {
          // ブロックの間に置かれたインラインの要素（a・span など）は、1 つの文字として読む。
          const inline = read(child);
          if (inline !== null) {
            inline.kind = "text";
            inline.text = visibleText(child);
            const drawn = textWidthOf(child);
            if (drawn !== undefined) inline.textWidth = drawn;
            box.children.push(inline);
          }
          continue;
        }
        const read1 = read(child);
        if (read1 !== null) box.children.push(read1);
      }
    }
  };
  const body = read(doc.body);
  if (body !== null) {
    // スクロールバーの幅を含めない窓の大きさ（右・下に寄せた fixed の余白をずらさない）。
    body.viewportWidth = doc.documentElement.clientWidth || view.innerWidth;
    body.viewportHeight = doc.documentElement.clientHeight || view.innerHeight;
    // 締め切りがあるときだけ、読んだ時刻を残す（無いページの結果は、いつ読んでも同じにする）。
    if (sawDeadline) body.capturedAt = Date.now();
    if (baseUrl !== undefined) body.baseUrl = baseUrl;
    // 画面の地はブラウザでは html の背景（無ければ body の背景）が塗る。body に無く html にあるなら、その色を body の地として読む。
    const transparent = (value: string | undefined): boolean => value === undefined || value === "transparent" || /^rgba\(.*,\s*0\)$/.test(value);
    const rootColor = view.getComputedStyle(doc.documentElement).getPropertyValue("background-color");
    if (transparent(body.style["background-color"]) && !transparent(rootColor)) body.style["background-color"] = rootColor;
  }
  return body;
}

/**
 * HTML を見えない iframe に描いて読む（ブラウザのエディタから使う）。JS は動かさない（sandbox に allow-scripts を付けない）。
 * 画像は読み込みを待つ（上限 LOAD_TIMEOUT）。時間切れなら timedOut（外の CSS・画像が効いていない形かもしれない）。読めないときは box が null。
 */
export async function snapshotHtml(html: string): Promise<{ box: SnapshotBox | null; timedOut: boolean }> {
  const frame = document.createElement("iframe");
  // allow-same-origin だけ: 中の DOM を読めるが、スクリプト・フォームの送信・ポップアップは動かない。
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${SNAPSHOT_WIDTH}px;height:800px;border:0;visibility:hidden;pointer-events:none`;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const timeout = (): Promise<"timeout"> => new Promise((resolve) => timers.push(setTimeout(() => resolve("timeout"), LOAD_TIMEOUT)));
  try {
    const loaded = new Promise<"loaded">((resolve) => frame.addEventListener("load", () => resolve("loaded"), { once: true }));
    // 取り込むページの画像・CSS の取得に、エディタの場所をリファラとして付けない。
    frame.srcdoc = `<meta name="referrer" content="no-referrer">${html}`;
    document.body.append(frame);
    let timedOut = (await Promise.race([loaded, timeout()])) === "timeout";
    const doc = frame.contentDocument;
    // 読み込む前の空の文書（about:blank）を読んで、空の画面で上書きしない。
    if (doc === null || doc.URL !== "about:srcdoc") return { box: null, timedOut };
    // 遅れて読む画像（loading="lazy"）は見えない枠では読まれないので、先に読ませる。
    for (const img of Array.from(doc.images)) img.loading = "eager";
    const images = Promise.all(Array.from(doc.images).map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined)))).then(() => "loaded" as const);
    if ((await Promise.race([images, timeout()])) === "timeout") timedOut = true;
    return { box: snapshotBody(doc, SNAPSHOT_STYLES), timedOut };
  } finally {
    for (const timer of timers) clearTimeout(timer);
    frame.remove();
  }
}

/** JS を動かして読むとき、読み込みのあとページの JS が中身を入れ終わるのを待つ時間（ミリ秒）。 */
const SCRIPTED_SETTLE = 3000;
/** JS を動かして読むときの全体の上限（ミリ秒）。ページの JS が止まらなくても、ここで枠を捨てる。 */
const SCRIPTED_TIMEOUT = 30000;

/**
 * HTML を、ページの JS を動かして読む（#717。警告に同意したときだけ使う）。
 * 枠は sandbox="allow-scripts" だけ（allow-same-origin を付けない）なので、中は不透明なオリジンになり、エディタの DOM・Cookie・
 * localStorage・下書きの API の応答には触れない。フォームの送信・ポップアップ・上の窓の移動も止まる。
 * 親から中は読めないので、ページの末尾に読み取りのスクリプトを足し、postMessage で届く箱の木を検査して使う。
 * 届かないまま上限を過ぎたら timedOut。届いたが使えないときは reason。
 * ページの JS が止まらないとき、枠がエディタと同じスレッドで動くブラウザではこのタブも止まる（上限の時計も動かない）。確かめの窓で知らせる。
 */
export async function snapshotHtmlWithScripts(html: string): Promise<{ box: SnapshotBox | null; timedOut: boolean; reason?: string }> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${SNAPSHOT_WIDTH}px;height:800px;border:0;visibility:hidden;pointer-events:none`;
  // 毎回の合言葉。前に開いた枠の遅れた message を取り違えない。
  const nonce = crypto.randomUUID();
  let settle: (value: { box: SnapshotBox | null; timedOut: boolean; reason?: string }) => void = () => undefined;
  const result = new Promise<{ box: SnapshotBox | null; timedOut: boolean; reason?: string }>((resolve) => {
    settle = resolve;
  });
  const onMessage = (event: MessageEvent) => {
    // その枠の窓から届いたものだけ（不透明なオリジンなので event.origin は "null" で見分けられない）。
    if (event.source !== frame.contentWindow) return;
    const parsed = parseSnapshotMessage(event.data, nonce);
    if (parsed === null) return;
    settle(parsed.kind === "box" ? { box: parsed.box, timedOut: false } : { box: null, timedOut: false, reason: parsed.reason });
  };
  const timer = setTimeout(() => settle({ box: null, timedOut: true }), SCRIPTED_TIMEOUT);
  try {
    window.addEventListener("message", onMessage);
    // 読み取りのスクリプトはページより前に置く（閉じていない <!-- や <textarea> などに飲まれないように）。load を待ってから読むので、前に置いても中身は描き終わっている。
    // エディタに CSP を付けるときは、srcdoc が引き継ぐので script-src にこのスクリプトを許すこと（許さないと毎回時間切れになる）。
    frame.srcdoc = `<meta name="referrer" content="no-referrer"><script>${snapshotScript(snapshotBody, nonce, SCRIPTED_SETTLE, LOAD_TIMEOUT)}</script>${html}`;
    document.body.append(frame);
    return await result;
  } finally {
    clearTimeout(timer);
    window.removeEventListener("message", onMessage);
    frame.remove();
  }
}

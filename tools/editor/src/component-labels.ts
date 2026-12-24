// コンポーネント（部品の束・画面の components の名前）と、部品の中の置き場所（slot）を、運営の人が読める呼び名にする。
// 名前は英語の識別子なので、EC の店でよく使う名前だけを訳し、分からない名前はそのまま出す（定義を書いた人の名前が正）。
// React に触れない。

import { matchesQuery, matchRank, searchWords } from "./part-words.ts";
import { headedPage, headedTitle } from "./hiding-header.ts";
import { isObject, perDocument, type Json, type JsonObject } from "./json.ts";
import { isPlaceholderText } from "./placeholders.ts";
import { NEW_SCREEN_TITLE } from "./workspace.ts";

const COMPONENTS: Readonly<Record<string, string>> = {
  storeHeader: "店の頭（ロゴ・検索）",
  header: "画面の頭",
  searchBar: "検索の欄",
  promoBanner: "お知らせのバナー",
  banner: "バナー",
  heroPager: "大きな写真のページ送り",
  hero: "大きな写真",
  categoryRow: "カテゴリの並び",
  categories: "カテゴリの並び",
  recentShelf: "最近見た商品の棚",
  forYouShelf: "おすすめの商品の棚",
  productShelf: "商品の棚",
  relatedShelf: "関連する商品の棚",
  rankingGrid: "ランキング",
  ranking: "ランキング",
  allProductsButton: "すべての商品へのボタン",
  productCard: "商品のカード",
  productGrid: "商品の升目",
  productBuyBar: "カートに入れる帯",
  sectionHeader: "区切りの見出し",
  memberCard: "会員のカード",
  infoNote: "お知らせの文",
  productGallery: "商品の写真",
  productSummary: "商品の名前と値段",
  productOptions: "色・サイズの選び欄",
  productQuantity: "数の選び欄",
  productDescription: "商品の説明",
  divider: "区切り線",
  footer: "画面の下",
  couponCard: "クーポンのカード",
  reviewList: "レビューの一覧",
};

/** コンポーネントの呼び名。訳せないときは名前のまま。 */
export function componentLabel(name: string): string {
  return Object.hasOwn(COMPONENTS, name) ? (COMPONENTS[name] as string) : name;
}

/** 名前の言葉 → 部品のタブの絵。上から見て、初めに当てはまったもの（棚の種類など、細かいものを先に置く）。 */
const ICONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/ranking/i, "①"],
  [/recent/i, "↺"],
  [/forYou|recommend/i, "♡"],
  [/related/i, "∞"],
  [/gallery|hero|pager/i, "▨"],
  [/banner/i, "⚑"],
  [/search/i, "⌕"],
  [/coupon/i, "✂"],
  [/member/i, "☺"],
  [/review/i, "★"],
  [/option|swatch/i, "◉"],
  [/quantity/i, "±"],
  [/buy|cart/i, "⊕"],
  [/divider/i, "―"],
  [/button/i, "▭"],
  [/sectionHeader|title/i, "T"],
  [/description|summary|note|text/i, "≡"],
  [/categor|grid/i, "⊞"],
  [/shelf|row|list/i, "▥"],
  [/header/i, "▔"],
  [/footer|bar/i, "▁"],
  [/card/i, "▢"],
];

/** 部品のタブに出すコンポーネントの絵。名前から決め、分からなければコンポーネントの印（◆）。 */
export function componentIcon(name: string): string {
  return ICONS.find(([word]) => word.test(name))?.[1] ?? "◆";
}

const SLOTS: Readonly<Record<string, string>> = {
  content: "中身",
  loading: "読み込み中",
  error: "失敗したとき",
  empty: "0 件のとき",
  template: "1 件の形",
  header: "上",
  footer: "下",
  sectionHeader: "区切りの見出し",
  leftOverlay: "左へ払っているとき",
  rightOverlay: "右へ払っているとき",
};

/**
 * 部品の使い方（`@component/…`）を、同じコンポーネントの別の使い方と見分ける文字（「商品の棚」が並ぶときの「新着」「セール」）。
 * 渡している見出しなど。書いていない・式のときは null。
 */
export function componentWords(use: Json): string | null {
  return isObject(use) ? writtenWord(use.args, ["title", "heading", "text", "label", "name", "message"]) : null;
}

/** keys を順に見て、初めに見つかった書いてある文字（空・式は飛ばす）。無ければ null。 */
export function writtenWord(values: Json | undefined, keys: readonly string[]): string | null {
  if (!isObject(values)) return null;
  for (const key of keys) {
    const text = Object.hasOwn(values, key) ? values[key] : undefined;
    if (typeof text === "string" && text.trim() !== "" && !text.includes("${")) return text;
  }
  return null;
}

/** 部品の中の置き場所（slot）の呼び名。訳せないときは名前のまま。 */
export function slotLabel(slot: string): string {
  return Object.hasOwn(SLOTS, slot) ? (SLOTS[slot] as string) : slot;
}

/** 部品のタブに出す店のコンポーネントの名前（呼び名のあるものが先、名前のままのものは後ろ。探す文字があれば、呼び名・名前・ほかの言い方に含むものだけ）。 */
export function shopComponents(names: readonly string[], query: string): string[] {
  return names
    .filter((name) => matchesQuery(`${componentLabel(name)} ${name} ${searchWords("component", name)}`, query))
    .sort((a, b) => matchRank(componentLabel(a), query) - matchRank(componentLabel(b), query) || Number(!Object.hasOwn(COMPONENTS, a)) - Number(!Object.hasOwn(COMPONENTS, b)) || componentLabel(a).localeCompare(componentLabel(b), "ja"));
}

/**
 * 画面の呼び名（レイヤーなどで画面の名前の代わりに出す）。上の帯の題（navigation.title）か、いちばん初めの文字（新しい画面の見出し）。
 * 式を含む・無いときは null（呼ぶ側は画面の名前を出す）。
 */
export function screenTitle(document: Json | null): string | null {
  return screenTitleAt(document)?.title ?? null;
}

/** `screenTitle` の文字と、その場所（ドキュメントの根から）。無ければ null。 */
export function screenTitleAt(document: Json | null): { title: string; path: Array<string | number> } | null {
  if (!isObject(document)) return null;
  const navigation = document.navigation;
  const plain = (value: Json | undefined) => (typeof value === "string" && value.trim() !== "" && !value.includes("${") ? value.trim() : null);
  if (isObject(navigation)) {
    const title = plain(navigation.title);
    if (title !== null) return { title, path: ["navigation", "title"] };
  }
  let found: { title: string; path: Array<string | number> } | null = null;
  // 置いたままの「テキスト」は画面の題にならない。ほかに文字が無いときだけ使う。
  let untouched: { title: string; path: Array<string | number> } | null = null;
  // 文字の部品が無い画面は、初めのコンポーネントに渡した見出しで呼ぶ。
  let headed: { title: string; path: Array<string | number> } | null = null;
  let steps = 0;
  let inHeader = false;
  const visit = (value: Json | undefined, path: Array<string | number>): void => {
    if (found !== null || ++steps > 2000 || !isObject(value)) return;
    if (value.type === "text" && isObject(value.props)) {
      const title = plain(value.props.text);
      if (title === UNTOUCHED_TEXT) untouched ??= { title, path: [...path, "props", "text"] };
      // 重ねたヘッダーの「閉じる」などの押せる文字は題ではない。
      else if (title !== null && !(inHeader && value.onTap !== undefined)) {
        found = { title, path: [...path, "props", "text"] };
        return;
      }
    }
    if (typeof value.type === "string" && value.type.startsWith("@component/") && isObject(value.args)) {
      const title = plain(value.args.title);
      if (title !== null) headed ??= { title, path: [...path, "args", "title"] };
    }
    if (!Array.isArray(value.children)) return;
    // ヘッダーを重ねた画面は、後ろに書いてあるヘッダーが上に見える。
    if (headedTitle(value) !== null || headerOnTop(value)) {
      inHeader = true;
      visit(value.children[1], [...path, "children", 1]);
      inHeader = false;
    }
    value.children.forEach((child, i) => visit(child, [...path, "children", i]));
  };
  visit(document.body, ["body"]);
  return found ?? headed ?? untouched;
}

/** 部品の一覧から置いたままのテキストの文字（part-catalog の見本）。 */
const UNTOUCHED_TEXT = "テキスト";

/** 画面いっぱいのスクロールの上の端に、横いっぱいのヘッダーを重ねた箱か（手書きのヘッダー。エディタが付けた隠れるヘッダーは `headedTitle`）。 */
function headerOnTop(node: JsonObject): boolean {
  if (headedPage(node) !== null || node.type !== "stack" || !isObject(node.props) || node.props.alignment !== "top" || !Array.isArray(node.children) || node.children.length !== 2) return false;
  const [page, header] = node.children;
  return isObject(page) && page.type === "scroll" && isObject(header) && isObject(header.props) && header.props.width === "fill" && header.props.height !== "fill";
}

/** よくある画面の名前の呼び名。中身の初めの文字が題にならない画面（商品のページは商品名が入る所、商品の一覧は並べ替えの「新着」、起動画面は店のロゴの文字）だけ。 */
const SCREENS: Readonly<Record<string, string>> = {
  product: "商品のページ",
  collection: "商品の一覧",
  launch: "起動画面",
};

/** 画面の題。上の帯の題、よくある名前の呼び名、中身の初めの文字の順に見て、どれも無ければ画面の名前。お客さんに見える所へ書くときはこちらを使う。 */
export function screenName(name: string, document: Json | null | undefined): string {
  const at = screenTitleAt(document ?? null);
  if (at?.path[0] === "navigation") return at.title;
  return (Object.hasOwn(SCREENS, name) ? SCREENS[name] : at?.title) ?? name;
}

/** 運営の人に見せる画面の呼び名。`screenName` に、題を付けていない画面なら中身の文字を添えたもの。 */
export function screenLabel(name: string, document: Json | null | undefined): string {
  const title = screenName(name, document);
  if (title !== NEW_SCREEN_TITLE) return title;
  // 題を付けていない画面がいくつも並ぶと、開くまで見分けられない。中に書いた文字か、置いた店の部品を添える。
  const inside = insideOf(document ?? null);
  return inside === null ? title : `${title}（${inside}）`;
}

const INSIDE_LENGTH = 12;
const insideOf = perDocument((document) => firstInside(isObject(document) ? document.body : undefined));
const LETTERS = new Intl.Segmenter("ja");

/** 画面の中に自分で書いた初めの文字。無ければ初めのコンポーネントの呼び名。どちらも無ければ null。 */
function firstInside(body: Json | undefined): string | null {
  let component: string | null = null;
  let steps = 0;
  const visit = (value: Json | undefined): string | null => {
    if (++steps > 2000 || !isObject(value)) return null;
    if (typeof value.type === "string" && value.type.startsWith("@component/")) {
      component ??= componentWords(value) ?? componentLabel(value.type.slice("@component/".length));
      return null;
    }
    const text = value.type === "text" ? writtenWord(value.props, ["text"]) : value.type === "button" ? writtenWord(value.props, ["title"]) : null;
    // 翻訳の名前（@text/…）は、読んでも分からないので使わない。
    if (text !== null && !text.startsWith("@") && text.trim() !== NEW_SCREEN_TITLE && !isPlaceholderText(text)) return text.trim();
    for (const child of Array.isArray(value.children) ? value.children : []) {
      const found = visit(child);
      if (found !== null) return found;
    }
    return null;
  };
  const words = visit(body) ?? component;
  if (words === null) return null;
  // 太字などの印は外す。絵文字を途中で切らない。長い文章は初めだけ見る。
  const letters = [...LETTERS.segment(words.slice(0, 200).replace(/\*\*|~~|`/g, "").replace(/\s+/g, " "))].map((part) => part.segment);
  return letters.length > INSIDE_LENGTH ? `${letters.slice(0, INSIDE_LENGTH).join("")}…` : letters.join("");
}

/** 画面の表 → 呼び名ごとの画面の数。表は書き換えない（画面を直すと新しい表になる）ので、表ごとに 1 度だけ数える。 */
const labelCounts = new WeakMap<ReadonlyMap<string, Json | null>, Map<string, number>>();

/** 同じ呼び名の画面がほかにもあれば、画面の名前を添えた呼び名（「新しい画面（screen2）」）。並べて知らせる所で、どの画面か分かるようにする。 */
export function distinctScreenLabel(name: string, documents: ReadonlyMap<string, Json | null>): string {
  const label = screenLabel(name, documents.get(name));
  if (label === name) return label;
  let counts = labelCounts.get(documents);
  if (counts === undefined) {
    counts = new Map();
    for (const [other, document] of documents) {
      const text = screenLabel(other, document);
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    labelCounts.set(documents, counts);
  }
  // 自分も表に入っていれば、ほかにもあるのは 2 つ以上のとき。
  return (counts.get(label) ?? 0) > (documents.has(name) ? 1 : 0) ? `${label}（${name}）` : label;
}

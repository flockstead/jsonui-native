// コンポーネント（部品の束・画面の components の名前）と、部品の中の置き場所（slot）を、運営の人が読める呼び名にする。
// 名前は英語の識別子なので、EC の店でよく使う名前だけを訳し、分からない名前はそのまま出す（定義を書いた人の名前が正）。
// React に触れない。

import { isObject, type Json } from "./json.ts";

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

/** 部品の中の置き場所（slot）の呼び名。訳せないときは名前のまま。 */
export function slotLabel(slot: string): string {
  return Object.hasOwn(SLOTS, slot) ? (SLOTS[slot] as string) : slot;
}

/** 部品のタブに出す店のコンポーネントの名前（呼び名のあるものが先、名前のままのものは後ろ。探す文字があれば、呼び名か名前に含むものだけ）。 */
export function shopComponents(names: readonly string[], query: string): string[] {
  const text = query.normalize("NFKC").toLowerCase().trim();
  return names
    .filter((name) => text === "" || componentLabel(name).toLowerCase().includes(text) || name.toLowerCase().includes(text))
    .sort((a, b) => Number(!Object.hasOwn(COMPONENTS, a)) - Number(!Object.hasOwn(COMPONENTS, b)) || componentLabel(a).localeCompare(componentLabel(b), "ja"));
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
  let steps = 0;
  const visit = (value: Json | undefined, path: Array<string | number>): void => {
    if (found !== null || ++steps > 2000 || !isObject(value)) return;
    if (value.type === "text" && isObject(value.props)) {
      const title = plain(value.props.text);
      if (title !== null) {
        found = { title, path: [...path, "props", "text"] };
        return;
      }
    }
    if (Array.isArray(value.children)) value.children.forEach((child, i) => visit(child, [...path, "children", i]));
  };
  visit(document.body, ["body"]);
  return found;
}

/** 運営の人に見せる画面の呼び名。題が無ければ画面の名前。 */
export function screenLabel(name: string, document: Json | null | undefined): string {
  return screenTitle(document ?? null) ?? name;
}

/** 同じ呼び名の画面がほかにもあれば、画面の名前を添えた呼び名（「新しい画面（screen2）」）。並べて知らせる所で、どの画面か分かるようにする。 */
export function distinctScreenLabel(name: string, documents: ReadonlyMap<string, Json | null>): string {
  const label = screenLabel(name, documents.get(name));
  const shared = label !== name && [...documents].some(([other, document]) => other !== name && screenLabel(other, document) === label);
  return shared ? `${label}（${name}）` : label;
}

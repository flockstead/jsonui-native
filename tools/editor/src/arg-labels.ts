// コンポーネントの引数の名前（英語の識別子）を、右の欄で運営の人が読める呼び名にする。よくある名前だけを訳し、
// 分からない名前はそのまま出す（定義を書いた人の名前が正）。React に触れない。

/** 行き先の画面を受ける引数の呼び名。 */
export const ROUTE_LABEL = "タップすると移る画面";

const WORDS: Readonly<Record<string, string>> = {
  title: "見出し",
  heading: "見出し",
  subtitle: "小見出し",
  eyebrow: "見出しの上の小さな文字",
  label: "文字",
  text: "文字",
  note: "添え書き",
  description: "説明",
  caption: "添え書き",
  body: "本文",
  price: "値段",
  badge: "札の文字",
  cta: "ボタンの文字",
  button: "ボタンの文字",
  buttonTitle: "ボタンの文字",
  route: ROUTE_LABEL,
  to: ROUTE_LABEL,
  destination: ROUTE_LABEL,
  url: "リンク先",
  link: "リンク先",
  image: "画像",
  imageUrl: "画像",
  src: "画像",
  alt: "写真の説明（読み上げ用）",
  icon: "アイコン",
  color: "色",
  background: "地の色",
  colorFrom: "色（はじめ）",
  colorTo: "色（おわり）",
  tint: "色",
  count: "数",
  limit: "出す数",
  slot: "置く所",
  showSearch: "検索を出す",
  items: "並べるもの",
  name: "名前",
  product: "商品",
  collection: "コレクション（商品のまとまり）",
  tag: "タグ",
  sort: "並べる順",
  onSale: "セール中の商品だけ",
  q: "検索の言葉",
  intent: "おすすめの種類",
  width: "幅",
  added: "カートに入れたときの文字",
  showMore: "「すべて見る」を出す",
  moreTitle: "「すべて見る」の文字",
  searchPlaceholder: "検索欄に薄く出す文字",
  placeholder: "欄に薄く出す文字",
  tagline: "キャッチコピー",
  season: "シーズンの文字",
  creditTitle: "クレジットの見出し",
  creditNote: "クレジットの添え書き",
  lowName: "いちばん下のランクの名前",
  midName: "真ん中のランクの名前",
  midAt: "真ん中のランクになる金額",
  topName: "いちばん上のランクの名前",
  topAt: "いちばん上のランクになる金額",
};

/**
 * 並ぶ引数の呼び名。同じ呼び名になる引数が並ぶときは、見分けられるように名前を添える。
 * 行き先の画面を受ける引数（routes）は、呼び名が行き先と分からなければ添え書きを足す。
 */
export function argLabels(names: readonly string[], routes: ReadonlySet<string> = new Set()): Map<string, string> {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(argLabel(name), (counts.get(argLabel(name)) ?? 0) + 1);
  return new Map(
    names.map((name) => {
      const base = argLabel(name);
      const label = (counts.get(base) ?? 0) > 1 && base !== name ? `${base}（${name}）` : base;
      return [name, routes.has(name) && base !== ROUTE_LABEL ? `${label}（${ROUTE_LABEL}）` : label];
    }),
  );
}

/** 引数の呼び名。訳せないときは名前のまま。 */
export function argLabel(name: string): string {
  return Object.hasOwn(WORDS, name) ? (WORDS[name] as string) : name;
}

/** 引数を埋め込み先の選び手で選べるか（商品・コレクションは handle、画像は写真の URL）。分からない名前は undefined。 */
export function argPickKind(name: string): "image" | "product" | "collection" | undefined {
  if (name === "product" || name === "productHandle") return "product";
  if (name === "collection" || name === "collectionHandle") return "collection";
  if (name === "image" || name === "imageUrl" || name === "src") return "image";
  return undefined;
}

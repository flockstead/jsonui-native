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
  count: "出す数",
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

/** 取得したデータによくある名前の呼び名（コンポーネントの引数には使わない。`variant` などは引数だと別の意味になる）。 */
const DATA_WORDS: Readonly<Record<string, string>> = {
  checkoutUrl: "購入手続きのページ",
  statusPageUrl: "配送の様子のページ",
  endsLabel: "終わりの日",
  componentsText: "セットの中身",
  components: "セットの中身",
  stockLabel: "在庫の様子",
  stock: "在庫の数",
  amount: "値段",
  defaults: "選んだ種類",
  detail: "くわしい説明",
  group: "まとまりの名前",
  discountCodes: "クーポン",
  images: "写真",
  applied: "使っているか",
  applying: "使おうとしているか",
  moreError: "続きを読み込めなかったか",
  bundle: "セット",
  available: "在庫",
  filters: "絞り込み",
  spent: "買い物した額",
  hasMore: "続きがあるか",
  loadingMore: "続きを読み込み中か",
  lines: "商品の行",
  others: "ほかの商品",
  products: "商品の並び",
  options: "選べる種類",
  selected: "選んだもの",
  tab: "選んだタブ",
  input: "入力した文字",
  count: "数",
  quantity: "数",
  qty: "数",
  fav: "お気に入り",
  size: "サイズ",
  sizes: "サイズ",
  colorName: "色の名前",
  variant: "選んだ種類",
  brand: "ブランド",
  vendor: "ブランド",
  material: "素材",
  unitPrice: "1 つの値段",
  compareAtPrice: "元の値段",
  subtotal: "小計",
  total: "合計",
  discount: "割引",
  discountName: "割引の名前",
  shipping: "送料",
  tax: "税",
  refunded: "返金",
  code: "コード",
  date: "日付",
  status: "状況",
  rating: "評価",
  average: "評価の平均",
  reviewCount: "レビューの数",
  question: "質問",
  answer: "答え",
  address: "住所",
  zip: "郵便番号",
  phone: "電話番号",
  email: "メールアドレス",
  message: "お知らせの文",
  rank: "ランク",
  spentText: "買った合計",
  creditText: "ストアクレジット",
  loggedIn: "ログインの有無",
  soldOut: "売り切れ",
};

/**
 * 並ぶ引数の呼び名。同じ呼び名になる引数が並ぶときは、見分けられるように名前を添える。
 * 行き先の画面を受ける引数（routes）は、呼び名が行き先と分からなければ添え書きを足す。
 * 部品の宣言（written。仕様 1.6 節の argTypes）に呼び名があれば、それをそのまま使う。
 */
export function argLabels(names: readonly string[], routes: ReadonlySet<string> = new Set(), written: ReadonlyMap<string, { label?: string }> = new Map()): Map<string, string> {
  const argLabel = (name: string) => written.get(name)?.label ?? wordLabel(name);
  const counts = new Map<string, number>();
  for (const name of names) counts.set(argLabel(name), (counts.get(argLabel(name)) ?? 0) + 1);
  return new Map(
    names.map((name) => {
      const base = argLabel(name);
      const label = (counts.get(base) ?? 0) > 1 && base !== name ? `${base}（${name}）` : base;
      return [name, routes.has(name) && written.get(name)?.label === undefined && !base.startsWith(ROUTE_LABEL) ? `${label}（${ROUTE_LABEL}）` : label];
    }),
  );
}

const wordLabel = (name: string): string => argLabel(name);

/** 引数の呼び名。訳せないときは名前のまま。 */
export function argLabel(name: string): string {
  if (Object.hasOwn(WORDS, name)) return WORDS[name] as string;
  // 同じ種類の 2 つ目からは、名前の後ろに番号が付く（component-args.ts の title2）。
  const [, stem, number] = /^([A-Za-z]+)([2-9]|[1-9]\d+)$/.exec(name) ?? [];
  return stem !== undefined && Object.hasOwn(WORDS, stem) ? `${WORDS[stem]} ${number}` : name;
}

/** 取得したデータの名前の呼び名（よくある名前だけ。分からない名前はそのまま）。 */
export function dataLabel(name: string): string {
  return Object.hasOwn(DATA_WORDS, name) ? (DATA_WORDS[name] as string) : argLabel(name);
}

/** 引数を埋め込み先の選び手で選べるか（商品・コレクションは handle、画像は写真の URL）。分からない名前は undefined。 */
export function argPickKind(name: string): "image" | "product" | "collection" | undefined {
  if (name === "product" || name === "productHandle") return "product";
  if (name === "collection" || name === "collectionHandle") return "collection";
  if (/^image\d*$/.test(name) || name === "imageUrl" || name === "src") return "image";
  return undefined;
}

/** アプリが渡す値（env）の呼び名。 */
const ENV_WORDS: Readonly<Record<string, string>> = {
  now: "今の日時",
  cartCount: "カートの数",
  unread: "未読の数",
  locale: "アプリの言語",
  colorScheme: "ライト・ダーク",
  platform: "OS",
  favorites: "お気に入り",
  recent: "最近見た商品",
  customer: "ログインしているお客さん",
  loggedIn: "ログインしているか",
};

/** アプリが渡す値（`env.…`）の呼び名。分からない名前は null。 */
export function envLabel(name: string): string | null {
  return Object.hasOwn(ENV_WORDS, name) ? (ENV_WORDS[name] as string) : null;
}

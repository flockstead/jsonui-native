// 部品を探すときの言葉。運営の人は「クーポン」「写真」「一覧」のように作りたい物の名前で探すので、部品の名前・説明に無い言い方を足す。
// 値は空白で区切った言葉。その物をそのまま作れる部品だけに付ける（近いだけの物を出すと、置いてから違うと分かる）。React に触れない。

const WORDS: Readonly<Record<string, string>> = {
  text: "文章 もじ 見出し みだし タイトル 題 説明文 注意書き 本文 値段 価格 クーポンコード ラベル テキスト お知らせ 告知 注釈 但し書き",
  markdown: "文章 規約 利用規約 プライバシーポリシー 特定商取引 会社概要 記事 読み物 太字 リンク お知らせ ブログ",
  html: "文章 商品説明 お知らせ 記事 本文 ウェブ タグ",
  button: "電話 メール SNS インスタ LINE アンケート YouTube 外部サイト ホームページ リンク クーポン コピー 購入 買う 押す 申し込み 応募 シェア 共有 目次 ページ内リンク いちばん上へ戻る お問い合わせ PDF ダウンロード ウェブページ",
  image: "丸い写真 写真 しゃしん イラスト バナー ロゴ サムネイル 絵",
  video: "ムービー 映像",
  qrCode: "クーポン 会員証 チケット",
  barcode: "クーポン 会員証 ポイントカード 引換",
  table: "サイズ表 店舗一覧 料金表 比較 営業時間 定休日 スペック 配送 送料 日程 予定",
  chart: "円グラフ 棒グラフ 折れ線 割合",
  map: "店舗 店舗一覧 店舗情報 実店舗 お店 アクセス マップ 場所 住所",
  icon: "マーク 絵文字 ハート 星",
  textField: "フォーム 問い合わせ メール 名前 検索 住所 テキストボックス 入力フォーム お問い合わせ 要望",
  spacer: "余白 スペース 空き 間隔 すきま 隙間 空白",
  divider: "線 罫線 ライン 仕切り",
  progress: "プログレス ゲージ スタンプ ポイント 達成",
  confetti: "お祝い 演出 キラキラ 抽選",
  toggle: "オンオフ 切り替え 通知 チェックボックス 同意 同意する",
  picker: "プルダウン セレクト ドロップダウン ラジオ サイズ 色 サイズ選択",
  datePicker: "日時 予約 誕生日 生年月日",
  calendar: "予約 営業日 日程 スケジュール 予定",
  slider: "つまみ 範囲 価格帯",
  list: "一覧 ランキング 商品一覧 レビュー 横並び 口コミ お客様の声 横スクロール",
  grid: "一覧 商品一覧 タイル ギャラリー 格子 2列 並べて表示 二列",
  pager: "コーディネート ルックブック カルーセル スライドショー スライド バナー ギャラリー 写真 横スクロール 広告",
  swipeCards: "スワイプ 診断 好み",
  marquee: "テロップ ティッカー ニュース お知らせ",
  column: "縦並び グループ まとめる",
  row: "横並び グループ まとめる",
  stack: "写真の上に文字 重ね合わせ バッジ NEW 新着マーク 売り切れ 新しい",
  firstFit: "タブ 幅 収まる 切り替え",
  panel: "モーダル ポップアップ ダイアログ メニュー ドロワー お知らせ",
  async: "データ API",
};

const TEMPLATE_WORDS: Readonly<Record<string, string>> = {
  listRow: "メニュー リンク お知らせ 一覧",
  settingRow: "通知 設定",
  card: "コーディネート 着こなし スタッフ スナップ ルック 店舗一覧 ブランド クーポン 特集 記事 商品 キャンペーン バナー 写真 広告 告知 LP 福袋 ギフト 口コミ お客様の声",
  sectionHeader: "タイトル 題 見出し もっと見る",
  segmentTabs: "セグメント 切り替え 切替 tab",
  faq: "よくある質問 FAQ Q&A 開閉 折りたたみ アコーディオン 送料 返品 QA 折り畳み 配送",
  couponCode: "クーポン クーポンコード コピー 割引 キャンペーン 値引き",
  countdown: "残り時間 タイマー セール終了まで あと何日 締め切り 締切 期限 予告",
  bottomButton: "下に固定 購入",
  steps: "ステップ 流れ 使い方 ご利用方法 番号 順番",
  emptyState: "0件 ありません",
};

/** 店のコンポーネントのほかの言い方（呼び名は component-labels.ts）。 */
const COMPONENT_WORDS: Readonly<Record<string, string>> = {
  productShelf: "おすすめ 人気 ギフト 福袋 新着 新作 セール商品 横並び 商品一覧",
  productQuantity: "数量 個数",
  reviewList: "口コミ 評価 お客様の声 感想",
};

/** 部品 [type]・テンプレ [template:id] を探すときの、ほかの言い方。 */
export function searchWords(kind: "part" | "template" | "component", id: string): string {
  const words = kind === "part" ? WORDS : kind === "template" ? TEMPLATE_WORDS : COMPONENT_WORDS;
  return Object.hasOwn(words, id) ? (words[id] as string) : "";
}

/** 言い方を持つ名前（名前の付け間違いをテストで見つける）。 */
export const WORD_NAMES = { part: Object.keys(WORDS), template: Object.keys(TEMPLATE_WORDS) };

/** 探すときの形にそろえる（NFKC で全角・半角・結合文字を、ひらがなをカタカナにそろえ、大文字小文字を区別しない。ロケールに依らない）。 */
export function foldForSearch(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[\u3041-\u3096]/g, (kana) => String.fromCharCode(kana.charCodeAt(0) + 0x60));
}

/** 打った言葉（空白で区切る）がすべて [text] に含まれるか。何も打っていなければ全部当たる。 */
export function matchesQuery(text: string, query: string): boolean {
  const target = foldForSearch(text);
  return foldForSearch(query).split(/\s+/).filter(Boolean).every((word) => target.includes(word));
}

/** 見つかったものの並べる順（小さいほど先）。打った言葉が呼び名そのもの・呼び名の頭・呼び名の中・ほかの言い方や説明の中、の順。何も打っていなければ同じ。 */
export function matchRank(label: string, query: string): number {
  const [name, word] = [foldForSearch(label), foldForSearch(query).trim()];
  if (word === "" || name === word) return 0;
  return name.startsWith(word) ? 1 : name.includes(word) ? 2 : 3;
}

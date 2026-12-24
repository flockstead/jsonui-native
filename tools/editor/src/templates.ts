// よく使う形のテンプレ（左の「部品」の「テンプレ」）。置くと、箱と枠のまとまりがそのまま写される。
// 写したあとはふつうの部品と同じで、元のテンプレとはつながらない（使い回しの部品 #215 とは別）。
// 色はテーマのトークンを使わない（どのアプリのテーマにも無いかもしれない）。薄い文字は不透明度、線は半透明の灰色にして、
// ライト・ダークのどちらでも読めるようにする。押せる所は onTap を空の手順（[]）で書き、プロトタイプで手順を足す。
// 部品カタログの catalog-templates が、どのテンプレも同じ JSON で並べる（テストで確かめる）。React に触れない。

import { matchesQuery, matchRank, searchWords } from "./part-words.ts";
import type { JsonObject } from "./json.ts";

export interface Template {
  /** 部品の一覧で使う名前（`template:<id>` で置く）。 */
  id: string;
  label: string;
  icon: string;
  description: string;
  node: JsonObject;
}

/** 置くときの type の頭（部品の一覧・ドラッグの payload で、組み込みの type と分ける）。 */
export const TEMPLATE_PREFIX = "template:";

const SUB = { fontSize: 14, opacity: 0.6 } as const;
const LINE = "#8E8E9340";

/** 押すと答えが開く質問 1 組。開いているかは state.<key>（複製・追加では、input-bind.ts が別の名前にする）。 */
const question = (key: string, title: string): JsonObject => ({
  type: "column",
  props: { width: "fill" },
  children: [
    {
      type: "row",
      props: { spacing: 12, alignment: "center", width: "fill", padding: { horizontal: 16, vertical: 14 } },
      children: [
        { type: "text", props: { text: title, fontSize: 16, fontWeight: "semibold", width: "fill" } },
        { type: "icon", props: { name: `\${state.${key} == true ? 'chevronUp' : 'chevronDown'}`, size: 18, opacity: 0.6, accessibilityLabel: `\${state.${key} == true ? '閉じる' : '開く'}` } },
      ],
      onTap: { type: "setState", path: key, value: `\${state.${key} != true}` },
    },
    { type: "text", props: { text: "ここに答えを書きます。", fontSize: 15, opacity: 0.8, padding: { horizontal: 16, bottom: 16 } }, visible: `\${state.${key} == true}` },
    { type: "divider" },
  ],
});

/** カウントダウンのテンプレに書いた終わりの日時。置くとき（placing.ts）に、1 週間後の終わりに替える。 */
export const COUNTDOWN_END = "2030-12-31T23:59:59+09:00";
const LEFT = `(timestamp('${COUNTDOWN_END}') - env.now)`;

export const TEMPLATES: readonly Template[] = [
  {
    id: "listRow",
    label: "一覧の行",
    icon: "≡",
    description: "アイコン・見出しと説明・右端の ›。行全体を押せる",
    node: {
      type: "row",
      props: { spacing: 12, alignment: "center", width: "fill", padding: { horizontal: 16, vertical: 12 } },
      children: [
        { type: "icon", props: { name: "star", size: 24 } },
        {
          type: "column",
          props: { spacing: 2, width: "fill" },
          children: [
            { type: "text", props: { text: "見出し", fontSize: 17 } },
            { type: "text", props: { text: "説明の文", ...SUB, maxLines: 2 } },
          ],
        },
        { type: "icon", props: { name: "chevronForward", size: 16, opacity: 0.4 } },
      ],
      onTap: [],
    },
  },
  {
    id: "settingRow",
    label: "設定の行",
    icon: "◐",
    description: "名前・すき間・スイッチ",
    node: {
      type: "row",
      props: { spacing: 12, alignment: "center", width: "fill", padding: { horizontal: 16, vertical: 10 } },
      children: [
        { type: "text", props: { text: "通知", fontSize: 17 } },
        { type: "spacer" },
        { type: "toggle", props: { bind: "settings.notifications", accessibilityLabel: "通知" } },
      ],
    },
  },
  {
    id: "card",
    label: "カード",
    icon: "▭",
    description: "画像・見出し・説明。角丸の枠で、全体を押せる",
    node: {
      type: "column",
      props: { spacing: 8, width: "fill", padding: 12, cornerRadius: 12, border: { width: 1, color: LINE } },
      children: [
        { type: "image", props: { url: "https://example.com/image.png", contentMode: "fill", width: "fill", aspectRatio: 1.6, cornerRadius: 8, alt: "" } },
        { type: "text", props: { text: "見出し", fontSize: 17, fontWeight: "semibold" } },
        { type: "text", props: { text: "説明の文", ...SUB, maxLines: 2 } },
      ],
      onTap: [],
    },
  },
  {
    id: "sectionHeader",
    label: "節の見出し",
    icon: "H",
    description: "太字の見出しと、右に押せる「すべて見る」",
    node: {
      type: "row",
      props: { alignment: "center", width: "fill", padding: { horizontal: 16, top: 16, bottom: 8 } },
      children: [
        { type: "text", props: { text: "見出し", fontSize: 20, fontWeight: "bold", accessibilityHeading: true } },
        { type: "spacer" },
        { type: "text", props: { text: "すべて見る", fontSize: 15, opacity: 0.6 }, onTap: [] },
      ],
    },
  },
  {
    id: "profileHeader",
    label: "プロフィールの頭",
    icon: "☺",
    description: "丸い画像・名前・ひとこと",
    node: {
      type: "row",
      props: { spacing: 12, alignment: "center", width: "fill", padding: 16 },
      children: [
        { type: "image", props: { url: "https://example.com/avatar.png", contentMode: "fill", width: 56, height: 56, cornerRadius: 28, alt: "" } },
        {
          type: "column",
          props: { spacing: 2, width: "fill" },
          children: [
            { type: "text", props: { text: "名前", fontSize: 17, fontWeight: "semibold" } },
            { type: "text", props: { text: "ひとこと", ...SUB, maxLines: 2 } },
          ],
        },
      ],
    },
  },
  {
    id: "emptyState",
    label: "空のとき",
    icon: "○",
    description: "アイコン・説明・ボタンを中央にそろえる",
    node: {
      type: "column",
      props: { spacing: 12, alignment: "center", width: "fill", padding: 32 },
      children: [
        { type: "icon", props: { name: "info", size: 48, opacity: 0.4 } },
        { type: "text", props: { text: "まだありません", ...SUB, textAlign: "center" } },
        { type: "button", props: { title: "追加する" } },
      ],
    },
  },
  {
    id: "bottomButton",
    label: "下の大きなボタン",
    icon: "▬",
    description: "幅いっぱいのボタン（画面の下に置く）",
    node: {
      type: "column",
      props: { width: "fill", padding: { horizontal: 16, vertical: 12 } },
      children: [{ type: "button", props: { title: "続ける", width: "fill" } }],
    },
  },
  {
    id: "segmentTabs",
    label: "画面の中のタブ",
    icon: "⊟",
    description: "タップして中身を切り替えるタブ。初めは左のタブの中身が出る。どれが選択中かは、画面の読み上げでも伝わる",
    node: {
      type: "column",
      props: { spacing: 12, width: "fill", padding: 16 },
      children: [
        {
          type: "row",
          props: { spacing: 4, width: "fill", padding: 4, background: "#8E8E9326", cornerRadius: 10 },
          children: [
            { value: "all", title: "すべて" },
            { value: "new", title: "新着" },
            { value: "popular", title: "人気" },
          ].map(({ value, title }) => ({
            type: "button",
            props: {
              title,
              width: "fill",
              cornerRadius: 8,
              padding: { vertical: 8 },
              fontSize: 14,
              // テーマに依らない灰色（白い地で文字のコントラストが 5 以上。暗い地では店の色に変える）。state.tab が無い間は初めのタブを選んでおく。
              background: `\${(state.tab ?? 'all') == '${value}' ? '#6C6C70' : '#6C6C7000'}`,
              color: `\${(state.tab ?? 'all') == '${value}' ? '#FFFFFF' : '#6C6C70'}`,
              accessibilitySelected: `\${(state.tab ?? 'all') == '${value}'}`,
            },
            onTap: { type: "setState", path: "tab", value },
          })),
        },
        { type: "text", props: { text: "すべての中身", fontSize: 15 }, visible: "${(state.tab ?? 'all') == 'all'}" },
        { type: "text", props: { text: "新着の中身", fontSize: 15 }, visible: "${(state.tab ?? 'all') == 'new'}" },
        { type: "text", props: { text: "人気の中身", fontSize: 15 }, visible: "${(state.tab ?? 'all') == 'popular'}" },
      ],
    },
  },
  {
    id: "faq",
    label: "押すと開く質問",
    icon: "？",
    description: "よくある質問。質問を押すと、下に答えが出る。質問を増やすときは 1 組を複製する",
    node: {
      type: "column",
      props: { width: "fill" },
      children: [question("faq", "送料はいくらですか？"), question("faq2", "返品はできますか？"), question("faq3", "届くまで何日かかりますか？")],
    },
  },
  {
    id: "couponCode",
    label: "クーポンのコード",
    icon: "✂",
    description: "コードと、押すとコードをコピーするボタン",
    node: {
      type: "column",
      props: { spacing: 12, alignment: "center", width: "fill", padding: 16, cornerRadius: 12, border: { width: 1, color: LINE } },
      children: [
        { type: "text", props: { text: "クーポンコード", ...SUB } },
        { type: "text", props: { text: "WELCOME10", fontSize: 24, fontWeight: "bold" } },
        { type: "button", props: { title: "コードをコピー", width: "fill" }, onTap: [{ type: "copy", text: "WELCOME10" }, { type: "toast", message: "コードをコピーしました" }] },
      ],
    },
  },
  {
    id: "countdown",
    label: "カウントダウン",
    icon: "⏳",
    description: "終わりまでの残り時間（日・時・分・秒）。終わると「終了しました」に替わる",
    node: {
      type: "column",
      props: { spacing: 4, alignment: "center", width: "fill", padding: 16 },
      children: [
        { type: "text", props: { text: "終了まで", ...SUB }, visible: `\${env.now < timestamp('${COUNTDOWN_END}')}` },
        {
          type: "text",
          props: {
            text: `\${durationParts(${LEFT}).days}日 \${formatDuration(${LEFT} % 86400000, 'HH')}:\${formatDuration(${LEFT} % 3600000, 'mm')}:\${formatDuration(${LEFT} % 60000, 'ss')}`,
            fontSize: 28,
            fontWeight: "bold",
          },
          visible: `\${env.now < timestamp('${COUNTDOWN_END}')}`,
        },
        { type: "text", props: { text: "終了しました", fontSize: 17, fontWeight: "semibold" }, visible: `\${env.now >= timestamp('${COUNTDOWN_END}')}` },
      ],
    },
  },
  {
    id: "steps",
    label: "番号の付いた手順",
    icon: "①",
    description: "ご利用の流れ。番号・見出し・説明を上から並べる",
    node: {
      type: "column",
      props: { spacing: 16, width: "fill", padding: 16 },
      children: ["商品を選ぶ", "カートに入れる", "注文する"].map((title, i): JsonObject => ({
        type: "row",
        props: { spacing: 12, width: "fill" },
        children: [
          {
            type: "stack",
            props: { alignment: "center", width: 28, height: 28, background: "#8E8E9326", cornerRadius: 14 },
            children: [{ type: "text", props: { text: String(i + 1), fontSize: 14, fontWeight: "semibold" } }],
          },
          {
            type: "column",
            props: { spacing: 4, width: "fill" },
            children: [
              { type: "text", props: { text: title, fontSize: 16, fontWeight: "semibold" } },
              { type: "text", props: { text: "説明", ...SUB } },
            ],
          },
        ],
      })),
    },
  },
  {
    id: "scrollHeader",
    label: "スクロールで隠れるヘッダー",
    icon: "⇡",
    description: "画面の上に、いつも見えるヘッダーを重ねる。下へスクロールすると背景に色が付き、タブの行が隠れる",
    node: {
      type: "stack",
      props: { width: "fill", height: "fill", alignment: "top" },
      children: [
        {
          type: "scroll",
          props: { width: "fill", height: "fill", scrollState: "page", scrollThreshold: 8 },
          children: [
            {
              type: "column",
              props: { spacing: 12, width: "fill", padding: { horizontal: 16, top: 96, bottom: 32 } },
              children: [
                { type: "text", props: { text: "本文", fontSize: 17 } },
                { type: "text", props: { text: "下へスクロールすると、ヘッダーに塗りが付き、下の行が隠れます。上へ戻すと行が出ます。", ...SUB } },
                // 本文の代わりの箱（スクロールできる長さにして、隠れる動きを試せるようにする）。
                ...[1, 2, 3, 4].map(() => ({ type: "column", props: { width: "fill", height: 96, background: "#8E8E9326", cornerRadius: 12 } })),
              ],
            },
          ],
        },
        {
          type: "column",
          props: {
            spacing: 8,
            width: "fill",
            padding: { horizontal: 16, top: 8, bottom: 10 },
            background: "${state.page.scrolled ? '#8E8E9340' : '#8E8E9300'}",
            backgroundIgnoresSafeArea: "top",
            animation: { duration: 250 },
          },
          children: [
            {
              type: "row",
              props: { spacing: 12, alignment: "center", width: "fill" },
              children: [
                { type: "text", props: { text: "タイトル", fontSize: 22, fontWeight: "bold" } },
                { type: "spacer" },
                { type: "icon", props: { name: "search", size: 22 }, onTap: [] },
              ],
            },
            {
              type: "row",
              props: { spacing: 16 },
              visible: "${state.page.direction != 'down'}",
              transition: { type: "slide", edge: "top", duration: 200 },
              children: [
                { type: "text", props: { text: "すべて", fontSize: 15, fontWeight: "semibold" }, onTap: [] },
                { type: "text", props: { text: "新着", fontSize: 15, opacity: 0.6 }, onTap: [] },
                { type: "text", props: { text: "人気", fontSize: 15, opacity: 0.6 }, onTap: [] },
              ],
            },
          ],
        },
      ],
    },
  },
];

const byId: ReadonlyMap<string, Template> = new Map(TEMPLATES.map((template) => [template.id, template]));

/** `template:<id>` のテンプレ。テンプレの type でなければ null。 */
export function templateOf(type: string): Template | null {
  return type.startsWith(TEMPLATE_PREFIX) ? (byId.get(type.slice(TEMPLATE_PREFIX.length)) ?? null) : null;
}

/** テンプレを置くときの、新しい写し（置いた先で変えても元は変わらない）。 */
export function templateNode(type: string): JsonObject | null {
  const template = templateOf(type);
  return template === null ? null : (structuredClone(template.node) as JsonObject);
}

/** テンプレを探す（名前・説明・ほかの言い方に、打った言葉がすべて含まれるもの。部品を探すのと同じ比べ方）。 */
export function searchTemplates(query: string): Template[] {
  return TEMPLATES.filter((template) => matchesQuery(`${template.label} ${template.description} ${searchWords("template", template.id)} テンプレ template`, query)).sort((a, b) => matchRank(a.label, query) - matchRank(b.label, query));
}

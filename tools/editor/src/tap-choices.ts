// 右の「タップしたとき」を運営の人が組めるようにする決まり。React に触れない（Node のテストで確かめる）。
// - 足せる手順の種類（画面を開く・Web ページを開く・文字をコピー・お知らせ・シェア・戻る・アプリの処理）と、その欄。
// - 行き先の画面を日本語の呼び名で選ぶための候補と、開く画面が受け取る値（env.route で読むキー）の欄。
// - ここで変えない手順（開発する人が書いた request・setState など）を平易な一文にする。

import { dataLabel, argPickKind } from "./arg-labels.ts";
import { screenLabel } from "./component-labels.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { routeKeys } from "./release-routes.ts";

/** 運営の人が足して中身を変えられる手順の種類（アクションの type）。 */
export type PlainKind = "navigate" | "openURL" | "copy" | "toast" | "share" | "back" | "scrollTo" | "custom";

/** 手順 1 つの欄（アクションの直下のキー）。 */
export interface StepField {
  key: string;
  label: string;
  placeholder: string;
  /** 打たないと動かない欄。 */
  required: boolean;
}

export interface StepChoice {
  kind: PlainKind;
  /** 「＋ 手順を足す」に並べる呼び名。 */
  label: string;
  /** 選んだときに足すアクション（name はアプリの処理の名前）。行き先や文は空で足し、選ばせる。 */
  make(name?: string): JsonObject;
  fields: readonly StepField[];
}

/** アプリの処理の名前をまだ入れていない印（名前はスキーマで空にできない）。欄では空に見せ、公開の前に知らせる。 */
export const UNNAMED_CUSTOM = "unnamed";

/** 足せる手順。並びは「＋ 手順を足す」の並び（よく使う順）。 */
export const STEP_CHOICES: readonly StepChoice[] = [
  { kind: "navigate", label: "画面を開く", make: () => ({ type: "navigate", route: "", presentation: "push" }), fields: [] },
  {
    kind: "openURL",
    label: "Web ページ・電話・メールを開く",
    make: () => ({ type: "openURL", url: "https://" }),
    fields: [{ key: "url", label: "開く先（Web ページの URL・電話番号・メールアドレス）", placeholder: "https://example.com/", required: true }],
  },
  {
    kind: "copy",
    label: "文字をコピーする（クーポンのコードなど）",
    make: () => ({ type: "copy", text: "" }),
    fields: [{ key: "text", label: "コピーする文字", placeholder: "例: WINTER2026", required: true }],
  },
  {
    kind: "toast",
    label: "短いお知らせを出す",
    make: () => ({ type: "toast", message: "" }),
    fields: [{ key: "message", label: "お知らせの文", placeholder: "例: コードをコピーしました", required: true }],
  },
  {
    kind: "share",
    label: "シェアする",
    make: () => ({ type: "share", text: "" }),
    fields: [
      { key: "text", label: "シェアする文", placeholder: "例: 冬のセール開催中！", required: false },
      { key: "url", label: "シェアする URL", placeholder: "https://example.com/", required: false },
    ],
  },
  // 行き先はこの画面の中から選ぶ（page-places.ts）。選べる画面でだけ並べ、足すときに target を本文の名前に替える。
  { kind: "scrollTo", label: "この画面の中の場所へ移る（目次など）", make: () => ({ type: "scrollTo", target: "page1", to: "top" }), fields: [] },
  { kind: "back", label: "前の画面に戻る", make: () => ({ type: "back" }), fields: [] },
  {
    kind: "custom",
    label: "アプリの処理（ログアウトなど）",
    make: (name = UNNAMED_CUSTOM) => ({ type: "custom", name }),
    fields: [],
  },
];

const BY_KIND: ReadonlyMap<string, StepChoice> = new Map(STEP_CHOICES.map((choice) => [choice.kind, choice]));

/** 「＋ 手順を足す」に並べる 1 つ。 */
export interface StepMenuItem {
  id: string;
  label: string;
  make(): JsonObject;
}

/** よくあるアプリの処理の呼び名（ほかは名前のまま）。 */
const CUSTOM_WORDS: ReadonlyMap<string, string> = new Map([
  ["login", "ログイン"],
  ["logout", "ログアウト"],
  ["checkout", "購入の手続き"],
]);

/** アプリの処理の呼び名。 */
export function customLabel(name: string): string {
  const word = CUSTOM_WORDS.get(name);
  return word === undefined ? name : `${word}（${name}）`;
}

/** 「＋ 手順を足す」の並び。アプリの処理は、ほかの画面で使っている名前を 1 つずつ出して選ばせる（勝手に 1 つ目を入れない）。 */
export function stepMenu(customs: readonly string[]): StepMenuItem[] {
  return STEP_CHOICES.flatMap((choice): StepMenuItem[] =>
    choice.kind === "custom" && customs.length > 0
      ? [
          ...customs.map((name) => ({ id: `custom:${name}`, label: `アプリの処理：${customLabel(name)}`, make: () => choice.make(name) })),
          { id: choice.kind, label: "ほかのアプリの処理（名前を入れる）", make: () => choice.make() },
        ]
      : [{ id: choice.kind, label: choice.label, make: () => choice.make() }],
  );
}

/**
 * 手順 [i] が、お客さんに何も見えないまま終わるコピーか（後ろにお知らせが無い。端末は知らせないことがある）。
 * 開発する人が書いた手順が後ろにあれば、その中で知らせているかもしれないので何も言わない。
 */
export function silentCopy(steps: readonly Json[], i: number): boolean {
  const after = steps.slice(i + 1).map(plainKind);
  return plainKind(steps[i] ?? null) === "copy" && !after.includes("toast") && !after.includes(null) && !after.includes("custom");
}

/** コピーのすぐ後ろに「コピーしました」のお知らせを足す。 */
export function withCopyToast(steps: readonly Json[], i: number): Json[] {
  return [...steps.slice(0, i + 1), { type: "toast", message: "コピーしました" }, ...steps.slice(i + 1)];
}

/** 手順の種類（ここで中身を変えられるものだけ。ほかは null）。 */
export function plainKind(action: Json): PlainKind | null {
  if (!isObject(action) || typeof action.type !== "string") return null;
  const choice = BY_KIND.get(action.type);
  if (choice === undefined) return null;
  // 結果を返す戻る（back の result）は、前の画面が結果を読むので開発する人のもの。
  if (choice.kind === "back" && action.result !== undefined) return null;
  return choice.kind;
}

/** 手順の見出し（「1. 画面を開く」の所）。 */
export function stepLabel(action: Json): string {
  const kind = plainKind(action);
  if (kind !== null) return (BY_KIND.get(kind) as StepChoice).label.replace(/（.*）$/, "");
  return otherStepWords(action);
}

/** 行き先の画面の候補 1 つ。 */
export interface ScreenChoice {
  name: string;
  /** 選ぶ欄に出す呼び名（日本語の題があれば「題（名前）」）。 */
  label: string;
}

/** 行き先の画面の候補（呼び名の順）。題の無い画面は名前のまま。 */
export function screenChoices(docs: ReadonlyMap<string, Json | null>): ScreenChoice[] {
  return [...docs.entries()]
    .map(([name, document]) => {
      const title = screenLabel(name, document);
      return { name, title, label: title === name ? name : `${title}（${name}）` };
    })
    .sort((a, b) => a.title.localeCompare(b.title, "ja"))
    .map(({ name, label }) => ({ name, label }));
}

/** 開く画面が受け取る値の欄 1 つ。 */
export interface RouteField {
  key: string;
  label: string;
  /** 埋め込み先の選び手で選べるもの（商品・コレクション）。 */
  pick: "image" | "product" | "collection" | undefined;
}

/** 名前だけでは何か分からないキー（商品・コレクションの画面なら、その商品・コレクションを指す）。 */
const ID_KEYS: ReadonlySet<string> = new Set(["handle", "id", "slug"]);
const PICK_WORDS = { product: "商品", collection: "コレクション", image: "写真" } as const;

/**
 * 画面 [route] が受け取る値（画面の式が読む env.route のキー）の欄。画面が無い・読まないなら空。
 * 商品・コレクションの画面の handle・id は、その画面の種類の選び手で選べるようにする。
 */
export function routeFields(route: string, document: Json | null | undefined): RouteField[] {
  if (document === null || document === undefined) return [];
  return routeKeys(document).map((key) => {
    const direct = argPickKind(key);
    const pick = direct ?? (ID_KEYS.has(key) ? argPickKind(route) : undefined);
    // 呼び名の無いキー（handle・productHandle など）は、選び手の種類で呼ぶ。
    const word = dataLabel(key);
    const label = word === key && pick !== undefined ? `どの${PICK_WORDS[pick]}` : word;
    return { key, label, pick };
  });
}

/** ここで変えない手順の一文（開発する人が書いたもの）。 */
export function otherStepWords(action: Json): string {
  if (!isObject(action) || typeof action.type !== "string") return "読めない手順";
  switch (action.type) {
    case "request":
      return "お店のサーバに頼む（カートに入れる・クーポンを使うなど）";
    case "setState":
      return "画面の中の表示を切り替える";
    case "reload":
      return "中身を読み込み直す";
    case "loadMore":
      return "続きを読み込む";
    case "if":
      return "条件で分ける";
    case "alert":
      return "確かめる窓を出す";
    case "track":
      return "押された数を数える";
    case "call":
      return "決まった手順をまとめて実行する";
    case "scrollTo":
      return "画面の中の決まった所へスクロールする";
    case "swipeCard":
      return "カードを払う";
    case "focus":
      return "入力欄を選ぶ";
    case "haptic":
      return "スマホを震わせる";
    case "openSettings":
      return "スマホの設定を開く";
    case "requestReview":
      return "アプリの評価をお願いする";
    case "back":
      return "前の画面に戻る（結果を渡す）";
    default:
      return "アプリの決まった処理";
  }
}

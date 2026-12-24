// 画面のナビゲーションバー（ドキュメントの navigation。仕様 1.4 節）を読み書きする。右パネルの「ナビゲーションバー」の欄が使う。
// 既定値は JSON に書き足さない（全部が既定に戻ったら navigation ごと消す）。触っていないキーの順・値はそのまま残す。
// React に触れない（Node のテストで確かめる）。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";

/** バーのボタンの列のキー（右・左）。 */
export const BAR_BUTTON_KEYS = ["actions", "leadingActions"] as const;

export type BarButtonKey = (typeof BAR_BUTTON_KEYS)[number];

/** 選びで書く欄と、その値の並び（先頭が既定値）。 */
export const BAR_CHOICES = {
  bar: ["visible", "hidden"],
  back: ["auto", "hidden"],
  barStyle: ["automatic", "standard", "transparent", "scrollEdge"],
  appearance: ["system", "light", "dark"],
} as const;

export type BarChoiceKey = keyof typeof BAR_CHOICES;

/** 欄に出す値。書いていない欄は既定値。 */
export interface BarSettings {
  /** タイトル（`${}` も書ける）。書いていなければ空文字。 */
  title: string;
  bar: (typeof BAR_CHOICES.bar)[number];
  back: (typeof BAR_CHOICES.back)[number];
  barStyle: (typeof BAR_CHOICES.barStyle)[number];
  appearance: (typeof BAR_CHOICES.appearance)[number];
  /** 右のボタン（書いてある順。形が読めないものも、そのまま並べる）。 */
  actions: Json[];
  /** 左のボタン（書いてある順）。 */
  leadingActions: Json[];
  /** 題の代わりの画像。書いていない・形が読めなければ url が空文字。 */
  titleImage: { url: string; aspectRatio: number };
}

/** 題の画像の、幅 ÷ 高さの初めの値（横長のロゴ）。 */
export const TITLE_IMAGE_RATIO = 4;

function choice<K extends BarChoiceKey>(navigation: JsonObject, key: K): (typeof BAR_CHOICES)[K][number] {
  const value = navigation[key];
  const options: readonly string[] = BAR_CHOICES[key];
  return (typeof value === "string" && options.includes(value) ? value : options[0]) as (typeof BAR_CHOICES)[K][number];
}

/**
 * 画面のバーの設定。navigation が無い・null なら既定値。
 * 画面がオブジェクトでない、navigation がオブジェクトでも null でもない、actions・leadingActions が列でも null でもないときは null
 * （ここでは変えず、「画面のキー」の JSON で直す）。
 */
export function barOf(document: Json): BarSettings | null {
  if (!isObject(document)) return null;
  const raw = document.navigation;
  if (raw !== undefined && raw !== null && !isObject(raw)) return null;
  const navigation = isObject(raw) ? raw : {};
  const { actions, leadingActions, titleImage } = navigation;
  for (const list of [actions, leadingActions]) if (list !== undefined && list !== null && !Array.isArray(list)) return null;
  const image = isObject(titleImage) ? titleImage : {};
  const title = navigation.title;
  return {
    title: typeof title === "string" ? title : title === undefined || title === null ? "" : String(title),
    bar: choice(navigation, "bar"),
    back: choice(navigation, "back"),
    barStyle: choice(navigation, "barStyle"),
    appearance: choice(navigation, "appearance"),
    actions: Array.isArray(actions) ? actions : [],
    leadingActions: Array.isArray(leadingActions) ? leadingActions : [],
    titleImage: {
      url: typeof image.url === "string" ? image.url : "",
      aspectRatio: typeof image.aspectRatio === "number" && image.aspectRatio > 0 ? image.aspectRatio : TITLE_IMAGE_RATIO,
    },
  };
}

/** navigation を書き換えた画面の写し。空になったら navigation を消す。新しく足すときは body の前に置く。 */
function withNavigation(document: JsonObject, edit: (navigation: JsonObject) => void): JsonObject {
  const before = document.navigation;
  const navigation = isObject(before) ? copyObject(before) : {};
  edit(navigation);
  const empty = Object.keys(navigation).length === 0;
  const next: JsonObject = {};
  // もとから navigation のキーがあれば、その位置に書く。
  let placed = false;
  const had = Object.hasOwn(document, "navigation");
  for (const key of Object.keys(document)) {
    if (key === "navigation") {
      if (!empty) put(next, key, navigation);
      placed = true;
      continue;
    }
    if (key === "body" && !had && !placed && !empty) {
      put(next, "navigation", navigation);
      placed = true;
    }
    put(next, key, document[key] as Json);
  }
  if (!placed && !empty) put(next, "navigation", navigation);
  return next;
}

/** タイトルを書いた画面。空文字なら消す（タイトル無し）。 */
export function withBarTitle(document: JsonObject, title: string): JsonObject {
  return withNavigation(document, (navigation) => {
    if (title === "") delete navigation.title;
    else put(navigation, "title", title);
  });
}

/** 選びの欄を書いた画面。既定値（並びの先頭）なら消す。並びに無い値は書かない（今の値を残す）。 */
export function withBarChoice(document: JsonObject, key: BarChoiceKey, value: string): JsonObject {
  const options: readonly string[] = BAR_CHOICES[key];
  if (!options.includes(value)) return document;
  return withNavigation(document, (navigation) => {
    if (value === options[0]) delete navigation[key];
    else put(navigation, key, value);
  });
}

/** ボタンの列を書いた画面。空なら列のキーを消す。 */
export function withBarActions(document: JsonObject, actions: readonly Json[], key: BarButtonKey = "actions"): JsonObject {
  return withNavigation(document, (navigation) => {
    if (actions.length === 0) delete navigation[key];
    else put(navigation, key, [...actions]);
  });
}

/** 題の画像を書いた画面。url を空にしたら画像ごと消す（題の文字に戻る）。0 以下・数でない比は書かない（今の値を残す）。 */
export function withTitleImage(document: JsonObject, change: { url?: string; aspectRatio?: number }): JsonObject {
  return withNavigation(document, (navigation) => {
    const image = isObject(navigation.titleImage) ? copyObject(navigation.titleImage) : {};
    if (change.url !== undefined) put(image, "url", change.url);
    if (change.aspectRatio !== undefined && Number.isFinite(change.aspectRatio) && change.aspectRatio > 0) put(image, "aspectRatio", change.aspectRatio);
    if (typeof image.url !== "string" || image.url === "") {
      delete navigation.titleImage;
      return;
    }
    // 無い・壊れている（欄には既定の比が出る）なら、既定の比を書く。
    if (typeof image.aspectRatio !== "number" || !(image.aspectRatio > 0)) put(image, "aspectRatio", TITLE_IMAGE_RATIO);
    put(navigation, "titleImage", image);
  });
}

/** 新しいボタン。actions は左右のボタンすべて。id はほかのボタンと重ならない `action1`・`action2`…。 */
export function newBarAction(actions: readonly Json[]): JsonObject {
  const used = new Set(actions.flatMap((action) => (isObject(action) && typeof action.id === "string" ? [action.id] : [])));
  let n = 1;
  while (used.has(`action${n}`)) n += 1;
  return { id: `action${n}`, label: "ボタン" };
}

/**
 * ボタンのキーを書いた写し。undefined・空文字なら消す（id・label は必須なので、空文字でも消さずに書く）。
 * ボタンがオブジェクトでなければ null。
 */
export function withActionField(action: Json, key: "id" | "label" | "icon", value: string | undefined): JsonObject | null {
  if (!isObject(action)) return null;
  const copy = copyObject(action);
  const required = key === "id" || key === "label";
  if (value === undefined || (value === "" && !required)) delete copy[key];
  else put(copy, key, value);
  return copy;
}

/** 同じ id のボタンがあれば、その id（後のほうは使われない。仕様 1.4 節）。 */
export function duplicateActionIds(actions: readonly Json[]): string[] {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const action of actions) {
    if (!isObject(action) || typeof action.id !== "string") continue;
    if (seen.has(action.id)) duplicated.add(action.id);
    seen.add(action.id);
  }
  return [...duplicated];
}

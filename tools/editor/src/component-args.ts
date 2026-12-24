// 「コンポーネントにする」とき、中の文字・写真・タップして移る画面を、使う所ごとに変えられる引数にする。
// 引数にしないと、2 つ目を置いても同じ文字しか出せず、使い回せない。元の値は引数の既定値にもするので、見た目は変わらない。
// React に触れない。

import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";

/** 引数にする数の上限。大きな節をまるごとコンポーネントにしたとき、右の欄が何十行にもならないように、上から順にここまで。 */
export const MAX_CHANGEABLE = 12;

/** 見出しとみなす文字の大きさ（太字のとき・太さによらないとき）。 */
const BOLD_TITLE = 17;
const LARGE_TITLE = 20;
const BOLD: ReadonlySet<Json> = new Set<Json>(["semibold", "bold", "heavy", "black", 600, 700, 800, 900]);

/** そのまま引数に移せる、決まった文字か（式を含む文字は、引数の既定値では評価されないので移さない）。 */
const isPlain = (value: Json | undefined): value is string => typeof value === "string" && value.trim() !== "" && !value.includes("${");

/** 文字の部品を見出しと呼ぶか。 */
function isTitle(props: JsonObject): boolean {
  if (props.accessibilityHeading === true) return true;
  const size = typeof props.fontSize === "number" ? props.fontSize : 0;
  return size >= LARGE_TITLE || (size >= BOLD_TITLE && props.fontWeight !== undefined && BOLD.has(props.fontWeight));
}

const isUnset = (value: Json | undefined): boolean => value === undefined || value === null;

/**
 * 部品の props のうち引数にするキーと、引数の名前。太字・リンクの記法（markdown）は、埋め込んだ値では読まれない（仕様 13.6 節）
 * ので、引数にすると書式が消える。範囲ごとの文字（spans）があれば text は描かれない。
 * 読み上げの文が別に書いてあるものも、見える文字だけ変えると食い違うので、そのままにする。
 */
function changeableProps(type: string, props: JsonObject): Array<{ key: string; name: string }> {
  if (!isUnset(props.accessibilityLabel)) return [];
  switch (type) {
    case "text":
      if (!(isUnset(props.format) || props.format === "plain") || !isUnset(props.spans)) return [];
      return [{ key: "text", name: isTitle(props) ? "title" : "text" }];
    case "button":
      return [{ key: "title", name: "buttonTitle" }];
    case "image":
      // 写真を替えたら、読み上げの説明も替えられるように。
      return [{ key: "url", name: "image" }, { key: "alt", name: "alt" }];
    default:
      return [];
  }
}

/**
 * コンポーネントの中身 [body] の、決まった文字・ボタンの文字・写真・行き先（渡す値の無い navigate）を引数にする。
 * [reserved] はもう使っている引数の名前。返す args は、引数の名前と元の値（既定値にも、元の場所で渡す値にも使う）。
 */
export function liftChangeable(body: JsonObject, reserved: Iterable<string> = []): { body: JsonObject; args: JsonObject } {
  const args: JsonObject = {};
  const taken = new Set(reserved);
  const add = (base: string, value: string): string | null => {
    if (Object.keys(args).length >= MAX_CHANGEABLE) return null;
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}${i}`;
    taken.add(name);
    put(args, name, value);
    return "${args." + name + "}";
  };
  /** タップしたときの列の、行き先。値を渡す・結果を受け取る画面は、行き先だけ変えても動かないので、そのままにする。 */
  const tapped = (steps: Json): Json =>
    Array.isArray(steps)
      ? steps.map((step) => {
          if (!isObject(step) || step.type !== "navigate" || !isPlain(step.route) || !isUnset(step.params) || !isUnset(step.onResult)) return step;
          const read = add("route", step.route);
          if (read === null) return step;
          const next = copyObject(step);
          put(next, "route", read);
          return next;
        })
      : steps;
  const visit = (value: Json, depth: number): Json => {
    if (depth > 128) return value;
    if (Array.isArray(value)) return value.map((child) => visit(child, depth + 1));
    // 中で使うコンポーネントに渡す値は、そのコンポーネントの引数なのでそのまま。
    if (!isObject(value) || (typeof value.type === "string" && value.type.startsWith("@component/"))) return value;
    const next = copyObject(value);
    if (typeof value.type === "string" && isObject(value.props)) {
      const props = copyObject(value.props);
      for (const { key, name } of changeableProps(value.type, value.props)) {
        const plain = value.props[key];
        const read = isPlain(plain) ? add(name, plain) : null;
        if (read !== null) put(props, key, read);
      }
      put(next, "props", props);
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === "props" || key === "data" || key === "state") continue;
      if (key === "onTap") put(next, key, tapped(child));
      else if (!key.startsWith("on") && typeof child === "object" && child !== null) put(next, key, visit(child, depth + 1));
    }
    return next;
  };
  return { body: visit(body, 0) as JsonObject, args };
}

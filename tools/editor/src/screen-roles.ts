// 埋め込み先のアプリが名前で特別に使う画面（#1709）。親が `?launch=<名前>`・`?failure=<名前>`・`?keep=<名前,…>` で伝える。
// - launch：起動画面。アプリを開いてから最初の画面が出るまで、全体に重ねて出す画面（上の帯・下のタブは描かない）。
// - failure：読み込めないときの画面。通信できずに画面を読めなかったとき、アプリが代わりに出す画面（「もう一度」は custom の retry）。
// - keep：アプリが名前で使う画面（分析・通知の行き先など）。消すと、作り直しても元どおりにならないことがある。
// エディタはこの画面に印と説明を出し、消す窓で知らせる。React に触れない（Node のテストで確かめる）。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { tabId, tabsOf } from "./app-skeleton.ts";

/** 親が伝えた、名前で特別に使う画面。 */
export interface ScreenRoles {
  /** 起動画面の名前（無ければ省く）。 */
  launch?: string;
  /** 読み込めないときの画面の名前（無ければ省く）。 */
  failure?: string;
  /** アプリが名前で使う画面。 */
  keep: ReadonlySet<string>;
}

/** 画面の役目と、運営の人に出す言葉。 */
export interface ScreenRole {
  kind: "launch" | "failure" | "keep";
  /** キャンバスの札に付ける印。 */
  label: string;
  /** 右の欄に出す説明。 */
  note: string;
  /** 消す窓で出す知らせ。 */
  warning: string;
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** `?launch=` の値を読む。画面の名前として読めなければ null。 */
export function readLaunch(value: string | null): string | null {
  return value !== null && NAME.test(value) ? value : null;
}

/** `?keep=` の値（, 区切り）を読む。画面の名前として読めないものは除く。 */
export function readKeep(value: string | null): ReadonlySet<string> {
  return new Set((value ?? "").split(",").filter((name) => NAME.test(name)));
}

export const NO_ROLES: ScreenRoles = { keep: new Set() };

/** 画面の役目。特別でなければ null。起動画面と keep の両方に書かれたら起動画面。 */
export function screenRole(name: string, roles: ScreenRoles): ScreenRole | null {
  if (roles.launch === name) {
    return {
      kind: "launch",
      label: "起動画面",
      note: "アプリを開いてから最初の画面が出るまでの間、画面全体に重ねて出す画面です。上の帯と下のタブは出ません。公開すると、次にアプリを開いたときから変わります（入れて最初の 1 回だけは、アプリに入っている絵が出ます）。",
      warning: "この画面はアプリの起動画面です。消すと、アプリを開いたときにアプリに入っている仮の絵が出るようになります。",
    };
  }
  if (roles.failure === name) {
    return {
      kind: "failure",
      label: "読み込めないときの画面",
      note: "通信できないなどで画面を読み込めなかったとき、アプリが代わりに出す画面です。「もう一度」のボタンは、押すと読み込み直します。公開すると、次にアプリを開いたときから使われます（それまでは、アプリに入っている文が出ます）。",
      warning: "この画面は、読み込めないときにアプリが出す画面です。消すと、アプリに入っている文に戻ります。",
    };
  }
  if (roles.keep.has(name)) {
    return {
      kind: "keep",
      label: "アプリが使う画面",
      note: "アプリがこの名前で開く画面です（売上の分析や、決まった所からの行き先）。中身は自由に直せます。",
      warning: "アプリがこの名前で使っている画面です。消して同じ見た目の画面を作り直しても、名前が変わると分析や行き先が元どおりになりません。",
    };
  }
  return null;
}

/** アプリを開いて最初に出る画面（最初に選ぶタブ、無ければ先頭のタブの行き先）。骨格が無い・読めなければ null。 */
export function firstScreenOf(app: Json | null | undefined): string | null {
  const tabs = tabsOf(app);
  if (tabs.length === 0) return null;
  const initial = isObject(app) && typeof app.initialTab === "string" ? app.initialTab : null;
  const tab = (initial === null ? undefined : tabs.find((t) => tabId(t) === initial)) ?? tabs[0];
  return isObject(tab) && typeof tab.route === "string" && tab.route !== "" ? tab.route : null;
}

/** 役目があるのに、まだ無い画面と、そのたたき台（起動画面・読み込めないときの画面）。 */
export function missingRoles(roles: ScreenRoles, has: (name: string) => boolean): { name: string; label: string; template: JsonObject }[] {
  const out: { name: string; label: string; template: JsonObject }[] = [];
  if (roles.launch !== undefined && !has(roles.launch)) out.push({ name: roles.launch, label: "起動画面", template: launchTemplate() });
  if (roles.failure !== undefined && roles.failure !== roles.launch && !has(roles.failure)) out.push({ name: roles.failure, label: "読み込めないときの画面", template: failureTemplate() });
  return out;
}

/** 読み込めないときの画面のたたき台（知らせと「もう一度」。上の帯は出さない）。 */
export function failureTemplate(): JsonObject {
  return {
    version: 1,
    title: "読み込めないとき",
    navigation: { bar: "hidden" },
    body: {
      type: "column",
      props: { width: "fill", height: "fill", alignment: "center", spacing: 12, padding: 32 },
      children: [
        { type: "spacer" },
        { type: "icon", props: { name: "warning", size: 32 } },
        { type: "text", props: { text: "読み込めませんでした", fontSize: 17, fontWeight: "semibold" } },
        { type: "text", props: { text: "通信できる所で、もう一度お試しください。", fontSize: 14, textAlign: "center" } },
        { type: "button", props: { title: "もう一度" }, onTap: { type: "custom", name: "retry" } },
        { type: "spacer" },
      ],
    },
  };
}

/** 起動画面がまだ無いときに作る、たたき台（地の色の上に、読み込み中のくるくる）。 */
export function launchTemplate(): JsonObject {
  return {
    version: 1,
    title: "起動画面",
    body: {
      type: "column",
      props: { width: "fill", height: "fill", alignment: "center" },
      children: [{ type: "spacer" }, { type: "progress" }, { type: "spacer" }],
    },
  };
}

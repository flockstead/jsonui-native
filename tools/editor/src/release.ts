// リリース（いくつかの札をまとめて公開・戻す）の判定。公開できる札を選ぶ・人が読む名前にする。React には触らない。

import type { CheckIssue } from "./release-check.ts";
import { isObject, type Json } from "./json.ts";
import { localeBaseLabel, localeLabel } from "./locale-texts.ts";
import type { HostingRelease, HostingReleaseEntry, HostingScreen, ReleaseEntryInput, ReleaseKind } from "./hosting-client.ts";

/** まとめて公開の候補 1 つ（保存済みで、公開中と違う下書きのある札）。 */
export interface ReleaseCandidate extends ReleaseEntryInput {
  /** 公開中の版（まだ公開していなければ null）。 */
  publishedHash: string | null;
  /** 最後に変えた日時。戻したときなど、変えた日時でないなら空。 */
  updatedAt: string;
}

/**
 * 公開中と違う下書きのある札を、部品の束（名前の順。画面が使う部品を先に）→ 画面（最後に変えたものから。直したばかりの画面を探さずに選べる）→ 画面の言語の版（`<画面名>@<言語タグ>` の順）→ 画面のテスト（名前の順）→ テーマ → 名前付きのテーマ（名前の順）→
 * アプリの骨格（名前の順。骨格が指すテーマを先に）に並べる。下書きの無い札・公開中と同じ札は出さない。`theme` はテーマの札（まだ無ければ null）。
 */
export function releaseCandidates(
  screens: readonly HostingScreen[],
  theme: HostingScreen | null,
  apps: readonly HostingScreen[],
  libraries: readonly HostingScreen[] = [],
  namedThemes: readonly HostingScreen[] = [],
  tests: readonly HostingScreen[] = [],
  locales: readonly HostingScreen[] = [],
  releases: ReadonlyArray<Pick<HostingRelease, "at">> = [],
): ReleaseCandidate[] {
  // 札の日時は、公開・戻すでも今の時刻になる。その日時は直した日時ではない。
  const released = new Set(releases.map((release) => release.at));
  const edited = (s: HostingScreen) => (released.has(s.updatedAt) ? "" : s.updatedAt);
  const byName = (a: HostingScreen, b: HostingScreen) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const newest = (a: HostingScreen, b: HostingScreen) => (edited(a) > edited(b) ? -1 : edited(a) < edited(b) ? 1 : byName(a, b));
  const pick = (kind: ReleaseKind, list: readonly HostingScreen[], name: (s: HostingScreen) => string | null): ReleaseCandidate[] =>
    [...list]
      .sort(kind === "screen" ? newest : byName)
      .flatMap((s) => (s.draftHash !== null && s.draftHash !== s.publishedHash ? [{ kind, name: name(s), hash: s.draftHash, publishedHash: s.publishedHash, updatedAt: edited(s) }] : []));
  return [...pick("components", libraries, (s) => s.name), ...pick("screen", screens, (s) => s.name), ...pick("locale", locales, (s) => s.name), ...pick("tests", tests, (s) => s.name), ...pick("theme", theme === null ? [] : [theme], () => null), ...pick("namedTheme", namedThemes, (s) => s.name), ...pick("app", apps, (s) => s.name)];
}

/** 公開の窓を開いた所。screen: 選んでいる（か「この画面を公開」を押した）画面。components: 中身を直している店の共通のコンポーネントの束。app・theme: アプリ全体の設定・色。translation: 翻訳の画面。null: 何も選んでいない。 */
export type ReleaseFocus = { kind: "screen"; name: string } | { kind: "components"; name: string } | { kind: "app"; name: string } | { kind: "theme"; name: null } | { kind: "translation" } | null;

/** 言語の版の札の名前 `<元の札>@<言語タグ>` の元の札（画面・`_app.<アプリ名>`・`_components.<束の名前>`）。 */
function localeBase(name: string): { kind: ReleaseKind; name: string } {
  const base = name.slice(0, name.lastIndexOf("@"));
  if (base.startsWith("_components.")) return { kind: "components", name: base.slice("_components.".length) };
  if (base.startsWith("_app.")) return { kind: "app", name: base.slice("_app.".length) };
  return { kind: "screen", name: base };
}

/** 元の札とその言語の版の鍵（元の札だけを出して、訳した言語が古いままにならないように一緒に選ぶ）。 */
export function withLocales(candidates: readonly ReleaseCandidate[], key: string): string[] {
  return candidates.filter((c) => entryKey(c) === key || (c.kind === "locale" && c.name !== null && entryKey(localeBase(c.name)) === key)).map(entryKey);
}

/** 選んだ言語の版の元の札のうち、まだ出していない変更があるのに選んでいないもの（言語の版は元の下書きから作るので、その言語だけ直している途中の形になる）。 */
export function leftOutBases(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>): ReleaseCandidate[] {
  const bases = new Set(candidates.flatMap((c) => (c.kind === "locale" && c.name !== null && chosen.has(entryKey(c)) ? [entryKey(localeBase(c.name))] : [])));
  return candidates.filter((c) => bases.has(entryKey(c)) && !chosen.has(entryKey(c)));
}

/**
 * 公開の窓を開いたときに選んでおく札の鍵。開いている画面とその言語の版・テストだけにし、
 * ほかの人が直している途中の画面・アプリ全体の設定を、気づかずに一緒に公開しないようにする。
 * 翻訳の画面からなら言語の版だけ。元の札にも出していない変更があるものは選ばない（直している途中の形が、その言語にだけ出てしまう）。
 */
export function initialChoice(candidates: readonly ReleaseCandidate[], focus: ReleaseFocus): Set<string> {
  if (focus === null) return new Set();
  if (focus.kind === "translation") {
    const pending = new Set(candidates.map(entryKey));
    return new Set(candidates.filter((c) => c.kind === "locale" && c.name !== null && !pending.has(entryKey(localeBase(c.name)))).map(entryKey));
  }
  const tests = focus.kind === "screen" ? keptChoice(candidates, new Set([entryKey({ kind: "tests", name: focus.name })])) : [];
  return new Set([...withLocales(candidates, entryKey(focus)), ...tests]);
}

/**
 * 1 つの画面などから開いた窓で、ほかの変更と分けて前に出す札の鍵。開いた所の札は、チェックを外しても前に残す。
 * 翻訳からなら言語の版の全部（元の札に出していない変更があって選ばなかったものも、隠さない）。
 */
export function frontChoice(candidates: readonly ReleaseCandidate[], focus: ReleaseFocus, chosen: ReadonlySet<string>): Set<string> {
  const own = focus?.kind === "translation" ? candidates.filter((c) => c.kind === "locale").map(entryKey) : initialChoice(candidates, focus);
  return new Set([...own, ...chosen]);
}

/** 選んである札を先に並べる（一緒に選ばれた言語の版が、長い一覧の下に隠れて気づかれないことが無いように）。それぞれの中の順は変えない。 */
export function chosenFirst(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>): ReleaseCandidate[] {
  const picked = (candidate: ReleaseCandidate) => chosen.has(entryKey(candidate));
  return [...candidates.filter(picked), ...candidates.filter((candidate) => !picked(candidate))];
}

/** 取り直した後（公開・破棄の後）に選んだままにする札の鍵。前に選んでいたもののうち、まだ残っているものだけ（新しく増えた札は選ばない）。 */
export function keptChoice(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>): Set<string> {
  return new Set(candidates.map(entryKey).filter((key) => chosen.has(key)));
}

/**
 * 画面が使う店の共通のコンポーネントの名前。コンポーネントの中で使うコンポーネントもたどる。
 * 画面が自分の `components` に持つ名前は画面のものを使うので数えない（その中身は画面の木としてたどる）。
 */
export function usedComponents(documents: Iterable<Json | null>, library: Readonly<Record<string, Json>>): Set<string> {
  const used = new Set<string>();
  for (const document of documents) {
    const own = isObject(document) && isObject(document.components) ? document.components : {};
    const seen = new Set<string>();
    const stack: Json[] = [document];
    while (stack.length > 0) {
      const current = stack.pop();
      if (Array.isArray(current)) {
        for (const child of current) stack.push(child);
      } else if (isObject(current)) {
        const name = typeof current.type === "string" && current.type.startsWith("@component/") ? current.type.slice("@component/".length) : null;
        if (name !== null && !Object.hasOwn(own, name) && !seen.has(name)) {
          seen.add(name);
          used.add(name);
          if (Object.hasOwn(library, name)) stack.push(library[name] as Json);
        }
        for (const child of Object.values(current)) stack.push(child as Json);
      }
    }
  }
  return used;
}

/**
 * 画面が使う店の共通のコンポーネントのうち、アプリにまだ 1 度も出していないもの（出てきた順）。画面だけを公開すると、その所が空になる。
 * [released] は今公開中の共通のコンポーネントの表、[library] は下書きの表。公開中のものの中は公開中の定義でたどる（画面だけを公開したとき、
 * アプリが使うのはそちら。下書きで足した、まだ出していないものは要らない）。
 */
export function unreleasedComponents(document: Json | null, library: Readonly<Record<string, Json>>, released: Readonly<Record<string, Json>>): string[] {
  return [...usedComponents([document], { ...library, ...released })].filter((name) => Object.hasOwn(library, name) && !Object.hasOwn(released, name));
}

/** 選んだ画面に要るのに、アプリにまだ出していなくて、出す束も選んでいない共通のコンポーネント（名前と束）。同じものは 1 つ。 */
export function missingComponents(
  documents: Iterable<Json | null>,
  notChosen: readonly ReleaseCandidate[],
  { library, owners, released }: { library: Readonly<Record<string, Json>>; owners: ReadonlyMap<string, string>; released: Readonly<Record<string, Json>> },
): Array<{ name: string; library: string }> {
  const libraries = new Set(notChosen.map((entry) => entry.name));
  const names = new Set([...documents].flatMap((document) => unreleasedComponents(document, library, released)));
  return [...names].flatMap((name) => {
    const owner = owners.get(name);
    return owner !== undefined && libraries.has(owner) ? [{ name, library: owner }] : [];
  });
}

/**
 * 選んだ画面が使う店の共通のコンポーネントのうち、まだ出していない変更があるのに選んでいない束の札。
 * used: 選んだ画面が使うコンポーネントの名前。owners: コンポーネントの名前 → 束の名前。
 */
export function leftOutLibraries(candidates: readonly ReleaseCandidate[], chosen: ReadonlySet<string>, used: Iterable<string>, owners: ReadonlyMap<string, string>): ReleaseCandidate[] {
  const needed = new Set([...used].map((name) => owners.get(name)));
  return candidates.filter((c) => c.kind === "components" && c.name !== null && needed.has(c.name) && !chosen.has(entryKey(c)));
}

/** 2 つの画面の間の食い違い（結果のやりとり・params の渡し忘れ）の知らせか。直した画面でなく相手の画面の知らせになることがある。 */
const betweenScreens = (issue: Pick<CheckIssue, "kind" | "message">): boolean => issue.kind === "result" || (issue.kind === "route" && issue.message.startsWith("env.route."));

/**
 * 公開の前の検査の知らせのうち、選んだ札に関わるもの。画面の知らせは、その画面（か、その言語の版・テスト）を選んだときだけにする。
 * どの画面の見え方も変えうるもの（部品の束・テーマ・アプリの骨格と、その言語の版）を選んだときは、お客さんが見る画面の全部
 * （[live] を渡すと、一度も公開していない画面のうち選んでいないものを除く。まだアプリに無いので、今は直さなくてよい）。
 * 画面に結び付かない知らせ（screen が null）と、2 つの画面の間の食い違いはいつも残す。
 */
export function issuesForChosen<T extends Pick<CheckIssue, "screen" | "kind" | "message">>(issues: readonly T[], selected: ReadonlyArray<{ kind: ReleaseKind; name: string | null }>, live?: ReadonlySet<string>): T[] {
  const screens = new Set<string>();
  let wide = false;
  for (const entry of selected) {
    const { kind, name } = entry.kind === "locale" && entry.name !== null ? localeBase(entry.name) : entry;
    if (name === null || (kind !== "screen" && kind !== "tests")) wide = true;
    else screens.add(name);
  }
  return issues.filter((issue) => issue.screen === null || screens.has(issue.screen) || betweenScreens(issue) || (wide && (live === undefined || live.has(issue.screen))));
}

/**
 * 札を人が読む名前にする（画面「home」・画面「home」のテスト・テーマ・テーマ「shop」・アプリ「cafe」・部品の束「shop」）。
 * [screenName] を渡すと、画面をその呼び名（題の「ホーム」など）で呼ぶ。
 */
export function entryLabel(entry: { kind: ReleaseKind; name: string | null }, screenName: (name: string) => string = (name) => name): string {
  if (entry.kind === "theme") return "テーマ";
  if (entry.kind === "tests") return `画面「${screenName(entry.name ?? "")}」のテスト`;
  if (entry.kind === "locale") {
    const name = entry.name ?? "";
    const at = name.lastIndexOf("@");
    const base = localeBase(name);
    return `${base.kind === "screen" ? `画面「${screenName(base.name)}」` : localeBaseLabel(name.slice(0, at))}の${localeLabel(name.slice(at + 1))}の版`;
  }
  if (entry.kind === "namedTheme") return `テーマ「${entry.name ?? ""}」`;
  if (entry.kind === "components") return `店の共通のコンポーネント「${entry.name ?? ""}」`;
  return entry.kind === "app" ? `アプリ全体の設定「${entry.name ?? ""}」` : `画面「${screenName(entry.name ?? "")}」`;
}

/** 札を見分ける鍵（同じ名前の画面とアプリは別の札）。 */
export function entryKey(entry: { kind: ReleaseKind; name: string | null }): string {
  return entry.kind === "theme" ? "theme" : `${entry.kind}:${entry.name ?? ""}`;
}

/** リリースで札がどう動いたか（新しく公開・更新・公開をやめた）。 */
export function entryChange(entry: HostingReleaseEntry): string {
  if (entry.hash === null) return "公開をやめた";
  if (entry.previousHash === null) return "新しく公開";
  return entry.previousHash === entry.hash ? "変わらず" : "更新";
}

/** リリースを戻せるか。戻したリリースは戻せない（1 回だけ）。 */
export function canRollback(release: HostingRelease): boolean {
  return release.revertedBy === null;
}

/** まとめての公開・戻すで合わなかった札を 1 文にする。 */
export function conflictText(conflicts: ReadonlyArray<{ kind: ReleaseKind; name: string | null }> | undefined, screenName?: (name: string) => string): string | null {
  if (conflicts === undefined || conflicts.length === 0) return null;
  return `合わなかったもの: ${conflicts.map((entry) => entryLabel(entry, screenName)).join("、")}`;
}

/** 公開した日時（秒は出さない）。店の時間帯があればその時間で出す。 */
export function whenText(at: string, timeZone?: string): string {
  return new Date(at).toLocaleString(undefined, { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", ...(timeZone === undefined ? {} : { timeZone }) });
}

/** 最後に変えた日時の短い言い方（「今日 14:20」「昨日 9:05」「12月20日」、前の年なら年も）。読めない日時は null。 */
export function changedText(at: string, now: Date, timeZone?: string): string | null {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  const parts = (value: Date) => {
    const found = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h23", ...(timeZone === undefined ? {} : { timeZone }) }).formatToParts(value);
    const at = (type: string) => found.find((part) => part.type === type)?.value ?? "";
    return { year: Number(at("year")), month: Number(at("month")), day: Number(at("day")), time: `${Number(at("hour"))}:${at("minute")}` };
  };
  const [then, today] = [parts(date), parts(now)];
  const days = (Date.UTC(today.year, today.month - 1, today.day) - Date.UTC(then.year, then.month - 1, then.day)) / 86_400_000;
  if (days === 0) return `今日 ${then.time}`;
  if (days === 1) return `昨日 ${then.time}`;
  return `${then.year === today.year ? "" : `${then.year}年`}${then.month}月${then.day}日`;
}

const REACHED = "。アプリに出ています";
const LATE = "。アプリに届くまで、少し時間がかかっています";

/** 公開し終えた知らせ。[delivered] はアプリの読む所まで届いたか。何がアプリに出たかを名前で言う（多ければ初めの 2 つと残りの数）。 */
export function publishedText(names: readonly string[], delivered = true): string {
  const reached = delivered ? REACHED : LATE;
  if (names.length === 0) return delivered ? "公開しました" : `公開しました${reached}`;
  return `${names.slice(0, 2).join("、")}${names.length > 2 ? ` ほか ${names.length - 2} 件` : ""}を公開しました${reached}`;
}

/** 戻す前に聞く文。戻すとアプリから消えるもの（このとき初めて出たもの）があれば、名前で言う。 */
export function rollbackText(release: HostingRelease, nameOf: (entry: HostingReleaseEntry) => string): string {
  const what = release.kind === "rollback" ? "戻す前の見た目に、もう一度します" : "この公開の前の見た目に戻します";
  const gone = release.entries.filter((entry) => entry.hash !== null && entry.previousHash === null).map(nameOf);
  // この公開の後に、同じ共通のコンポーネントを置いた別の画面を公開していることがある（配信は札ごとに戻すので、気づかない）。
  const shared = release.entries.some((entry) => entry.kind === "components" && entry.hash !== null) ? "店の共通のコンポーネントも戻るので、この公開で足したコンポーネントを置いたほかの画面があれば、その所が空になります。" : "";
  return `${what}。${gone.length === 0 ? "" : `${gone.join("、")}は、アプリから消えます。`}${shared}エディタの下書きは変わりません。`;
}

/** 戻した後の知らせ。前の版があれば、下書きも戻す操作を案内する（初めて出したものは、破棄して戻る先が無い）。 */
export function rolledBackText(release: HostingRelease): string {
  if (release.kind === "rollback") return "戻したのを取り消しました";
  const discardable = release.entries.some((entry) => entry.hash !== null && entry.previousHash !== null);
  return `戻しました。エディタの下書きには、戻す前の変更が残っています（もう一度公開すると、また出ます）${discardable ? "。下書きも戻すなら、上の「変更を破棄」を押してください" : ""}`;
}

/** 出している知らせを、アプリに届いた後の言い方にする（届くまでの知らせでなければそのまま）。 */
export function arrivedText(text: string): string {
  return text.endsWith(LATE) ? `${text.slice(0, -LATE.length)}${REACHED}` : text;
}

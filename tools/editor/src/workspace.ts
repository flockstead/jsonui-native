// 作業画面（キャンバスに並んだ全部の画面を、その場で編集する面）の判定。React に触れない（Node のテストで確かめる）。
//
// 決まり:
// - 編集の正は、画面の名前 → 画面ドキュメントの表（Docs）。取り消し・やり直しはこの表を丸ごと 1 段にする
//   （どの画面を変えても、⌘Z 1 回で 1 つ前に戻る）。
// - 下書きは自動で保存する。保存済みの中身と違う画面だけを、1 つずつ順に送る（DraftSaver）。
//   送るときは、編集の元にした下書きのハッシュを If-Match に付ける。ほかで保存されていたら（412）上書きせず、
//   その画面の自動保存を止めて知らせる（読み込み直すまで）。

import { componentsOf } from "./components.ts";
import { headingNode } from "./hiding-header.ts";
import { jsonText, type Json, type JsonObject } from "./json.ts";
import { innerPath, unitPath } from "./margin-box.ts";
import { placeNew, withStack, type Clock } from "./placing.ts";
import { insertAt, moveNode, nodeAt, removeAt, rootOf, samePath, withRoot, type DocumentForm, type Drop, type Path } from "./tree.ts";

/** 画面の名前 → 画面ドキュメント（下書きが無い・読めない画面は null）。 */
export type Docs = ReadonlyMap<string, Json | null>;

/** 1 つの画面を差し替えた表を返す（元の表は変えない）。同じ値なら元の表をそのまま返す。 */
export function withDoc(docs: Docs, name: string, document: Json | null): Docs {
  if (docs.has(name) && Object.is(docs.get(name), document)) return docs;
  const next = new Map(docs);
  next.set(name, document);
  return next;
}

/** `docs` から画面 `name` を除いた表（無ければ同じ表を返す）。 */
export function withoutDoc(docs: Docs, name: string): Docs {
  if (!docs.has(name)) return docs;
  const next = new Map(docs);
  next.delete(name);
  return next;
}

/** 画面を消すときにすること。サーバの札を `hash` で消す・まだサーバに無いので手元だけ消す・保存が終わるのを待つ。 */
export type Deletion = { kind: "server"; hash: string } | { kind: "local" } | { kind: "wait" };

/** 選んでいるもの。画面の枠か、画面の中の部品（path は body から数える）か、矢印。 */
export type Selection =
  | { kind: "screen"; screen: string }
  /** path は最後に押した部品。others は Shift を押しながら一緒に選んだ部品（同じ画面の中だけ）。 */
  | { kind: "part"; screen: string; path: Path; others?: readonly Path[] }
  | { kind: "edge"; id: string }
  | null;

/**
 * 部品をタップしたときの次の選択。additive（Shift を押しながら）なら、同じ画面の選んでいる部品に足す・外す。
 * 足したら押した部品が path になり、外したら残りの最後が path になる。
 */
export function nextSelection(current: Selection, next: Selection, additive: boolean): Selection {
  if (!additive || next === null || next.kind !== "part" || current === null || current.kind !== "part" || current.screen !== next.screen) {
    return next !== null && next.kind === "part" ? { kind: "part", screen: next.screen, path: next.path } : next;
  }
  const chosen = [...(current.others ?? []), current.path];
  const without = chosen.filter((path) => !samePath(path, next.path));
  if (without.length < chosen.length) {
    const last = without[without.length - 1];
    return last === undefined ? { kind: "screen", screen: current.screen } : { kind: "part", screen: current.screen, path: last, others: without.slice(0, -1) };
  }
  return { kind: "part", screen: current.screen, path: next.path, others: chosen };
}

/** 選んでいる部品のパス（一緒に選んだものを先に、最後に押したもの）。 */
export function selectedPaths(selection: Selection): Path[] {
  return selection !== null && selection.kind === "part" ? [...(selection.others ?? []), selection.path] : [];
}

/** いくつかの部品を選ぶ（最後のものが主）。1 つも無ければ画面を選ぶ。 */
export function partsSelection(screen: string, paths: readonly Path[]): NonNullable<Selection> {
  const last = paths[paths.length - 1];
  if (last === undefined) return { kind: "screen", screen };
  return paths.length === 1 ? { kind: "part", screen, path: last } : { kind: "part", screen, path: last, others: paths.slice(0, -1) };
}

/**
 * 木が変わったあと（取り消し・やり直しなど）、もう無い部品を選びから外す。
 * 最後に押した部品が無くなったら、残った中の最後を主にする。1 つも残らなければ画面を選ぶ。変わらなければ同じものを返す。
 */
export function pruneSelection(selection: Selection, root: Json | null): Selection {
  if (selection === null || selection.kind !== "part") return selection;
  const paths = selectedPaths(selection);
  const alive = root === null ? [] : paths.filter((path) => nodeAt(root, path) !== null);
  if (alive.length === paths.length) return selection;
  const last = alive[alive.length - 1];
  if (last === undefined) return { kind: "screen", screen: selection.screen };
  const others = alive.slice(0, -1);
  return others.length === 0 ? { kind: "part", screen: selection.screen, path: last } : { kind: "part", screen: selection.screen, path: last, others };
}

/**
 * 新しい画面の初めの形。アプリの画面と同じく縦にスクロールする（`scroll` の中の `column`）ので、
 * 画面の高さを超えて下に部品を足しても、端末でもキャンバスでもスクロールして見られる。
 */
export function blankScreen(title: string): Json {
  // 足した部品の間が空くように、間を持つ column に並べる。左右の余白は部品が持つ（バナーや商品の棚は画面の端まで使う）。
  const heading = headingNode(title);
  return {
    version: 1,
    state: {},
    body: { type: "scroll", props: { width: "fill", height: "fill" }, children: [{ type: "column", props: { spacing: 12, padding: { bottom: 24 }, width: "fill" }, children: [heading] }] },
  };
}

/** 名前を打たずに作った画面の題。このまま公開しようとしたら知らせる（release-leftovers.ts）。 */
export const NEW_SCREEN_TITLE = "新しい画面";

/**
 * 新しい画面を作るときに打った名前から、画面の名前（行き先・URL に使う、英数字の名前）と見出しを決める。英数字の名前ならそのまま使い、
 * 日本語などなら見出しにして、名前は base から空いているものを自動で付ける（運営の人に英数字の名前を考えさせない）。
 */
export function newScreenNames(input: string, existing: Iterable<string>, base = "screen"): { name: string; title: string } {
  const text = input.trim();
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(text)) return { name: text, title: text };
  return { name: nextScreenName(existing, base), title: text === "" ? NEW_SCREEN_TITLE : text };
}

/** 自動で付けた名前を、ほかの人が先に使っていたときに試す回数。 */
const FREE_NAME_TRIES = 20;

/**
 * newScreenNames と同じに決め、自動で付けた名前がほかの人の作った画面（`used` が true）なら次の番号にする。
 * 打った名前はそのまま返す（使えないことは呼ぶ側が言う）。`used` が true を返した名前は、次の `existing` に入れておく。
 */
export async function freeScreenNames(input: string, existing: () => Iterable<string>, base: string, used: (name: string) => Promise<boolean>): Promise<{ name: string; title: string }> {
  let names = newScreenNames(input, existing(), base);
  for (let i = 0; i < FREE_NAME_TRIES && names.name !== input.trim() && (await used(names.name)); i++) names = newScreenNames(input, existing(), base);
  return names;
}

/** 新しい画面の名前の候補（`screen2` のように、まだ無い名前）。 */
export function nextScreenName(existing: Iterable<string>, base = "screen"): string {
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const name = `${base}${i}`;
    if (!taken.has(name)) return name;
  }
}

// ---- ドラッグで置く ----

/** 画面のドキュメントと、その根の部品。画面が無い・読めない（根が部品でない）なら null。 */
export function screenRoot(docs: Docs, screen: string): { document: Json; node: JsonObject & { type: string }; form: DocumentForm } | null {
  const document = docs.get(screen);
  if (document === undefined || document === null) return null;
  const found = rootOf(document);
  return found === null ? null : { document, ...found };
}

/** ドラッグで運ぶもの。部品の一覧からの新しい部品か、どこかの画面の部品。 */
export type DragPayload = { kind: "new"; type: string } | { kind: "move"; screen: string; path: Path };

/**
 * 運んだものを、画面 `screen` の `drop` に置く。別の画面の部品なら、元の画面から外して移す（2 つの画面を 1 回で変える）。
 * 置けなければ null（自分の中へ・根を動かす・読めない画面など）。
 */
export function dropPart(docs: Docs, payload: DragPayload, screen: string, drop: Drop, library: JsonObject = {}, clock?: Clock): { docs: Docs; path: Path } | null {
  if (drop === null) return null;
  const found = screenRoot(docs, screen);
  if (found === null) return null;
  const { document } = found;
  if (payload.kind === "new") {
    const placed = placeNew(found.node, drop, payload.type, docs.values(), { ...library, ...componentsOf(found.document) }, clock);
    return placed === null ? null : { docs: withDoc(docs, screen, withRoot(document, found.form, placed.root)), path: placed.path };
  }
  // 空の箱・一覧の下へ動かしたときも、新しく置くときと同じく縦に並べる枠にする。
  const ready = withStack(found.node, drop);
  if (ready === null) return null;
  const { root: opened, drop: to } = ready;
  if (payload.screen === screen) {
    const moved = moveNode(opened, unitPath(found.node, payload.path), to.parent, to.slot, to.index);
    // 同じ位置に戻すだけの移動は、取り消しの段にしない。
    if (moved === null || JSON.stringify(moved.root) === JSON.stringify(found.node)) return null;
    return { docs: withDoc(docs, screen, withRoot(document, found.form, moved.root)), path: innerPath(moved.root, moved.path) };
  }
  // ノード 1 つの置き場所（list の template など。必須のことがある）からは、別の画面へ移さない（元の画面がスキーマに合わなくなる）。
  if (payload.path[payload.path.length - 1]?.index === undefined) return null;
  const from = screenRoot(docs, payload.screen);
  if (from === null || payload.path.length === 0) return null;
  // 余白だけの箱の中の部品は、箱ごと動かす。
  const unit = unitPath(from.node, payload.path);
  if (unit[unit.length - 1]?.index === undefined) return null;
  const node = nodeAt(from.node, unit);
  const removed = node === null ? null : removeAt(from.node, unit);
  const placed = node === null ? null : insertAt(opened, to.parent, to.slot, to.index, structuredClone(node));
  if (removed === null || placed === null) return null;
  const next = withDoc(withDoc(docs, payload.screen, withRoot(from.document, from.form, removed.root)), screen, withRoot(document, found.form, placed.root));
  return { docs: next, path: innerPath(placed.root, placed.path) };
}

// ---- 下書きの自動保存 ----

/** 画面ごとの保存の様子。 */
export type SaveStatus =
  | { kind: "saved" }
  | { kind: "pending" }
  | { kind: "saving" }
  /** 送れなかった（次に変えたときに、もう一度送る）。 */
  /** retrying は、待って自動で送り直すか（通信が切れたなど）。 */
  | { kind: "failed"; message: string; retrying?: boolean }
  /** ほかで保存されていた（読み込み直すまで送らない）。 */
  | { kind: "conflict" }
  /** 開いたときに読めなかった（読めるまで直せず、送らない）。 */
  | { kind: "unread" }
  /** スキーマに合わないので送らない（直したら送る）。 */
  | { kind: "invalid"; count: number };

/** 送れなかった画面の、人が何かしないと直らない理由（ログイン切れなど。同じ理由は 1 つに）。無ければ null。 */
export function stoppedReason(statuses: ReadonlyMap<string, SaveStatus>): string | null {
  const reasons = new Set([...statuses.values()].flatMap((status) => (status.kind === "failed" && status.retrying !== true ? [status.message] : [])));
  return reasons.size === 0 ? null : [...reasons].join("／");
}

/** 一時的な失敗の後、下書きを送り直すまでの時間（テーマ・アプリ全体の設定と同じ）。続けて失敗したら倍ずつ延ばす。 */
export const SAVE_RETRY_MS = 5000;
/** 延ばす上限。 */
export const SAVE_RETRY_MAX_MS = 60_000;

/** 下書きを送った結果。`base` は 412 のとき、答えが届かなかった自分の保存が元の版より後に入っていたときの、その中身とハッシュ（合わせる元にする）。 */
export type SendResult = { ok: true; draftHash: string } | { ok: false; status: number; message: string; base?: { text: string; hash: string } };

export interface DraftSaverOptions {
  /** 下書きを送る。`baseHash` が null なら If-Match を付けない（新しい画面）。 */
  send(name: string, document: Json, baseHash: string | null): Promise<SendResult>;
  /** スキーマに合わない所の数（0 なら送ってよい）。 */
  problems(document: Json): number;
  /** 画面の保存の様子が変わったとき。 */
  onStatus(name: string, status: SaveStatus): void;
  /** 通信が切れた・サーバの一時的な失敗の後に、`ms` 待って `run` を呼ぶ（渡さなければ、自分では送り直さない）。 */
  retryLater?(run: () => void, ms: number): void;
}

/** 待てば直ることがある失敗か（届かない・時間切れ・混んでいる・サーバの失敗）。中身や権限の失敗は、送り直しても同じ。 */
export function isTemporaryFailure(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/** 開いたときに読めなかった画面の名前。 */
export function unreadScreens(statuses: ReadonlyMap<string, SaveStatus>): string[] {
  return [...statuses].filter(([, status]) => status.kind === "unread").map(([name]) => name);
}

interface Saved {
  /** 保存済みの中身（JSON の文字列）。まだ保存していない新しい画面は null。 */
  text: string | null;
  /** 保存済みの下書きのハッシュ（If-Match に使う）。新しい画面は null。 */
  hash: string | null;
  /** ほかで保存されていた・読み込めなかった（読み込み直すまで送らない）。 */
  conflict: boolean;
  /** 送れなかった中身（同じ中身は送り直さない。変われば送る）。 */
  failed: string | null;
  /** 送った答えが届かず、サーバの中身が text のままか分からない（元の中身に取り消しても、送って確かめる）。 */
  unsure?: boolean;
}

/** 読み込んだ画面 1 つ（`reset` に渡す）。 */
export interface LoadedScreen {
  name: string;
  document: Json | null;
  hash: string | null;
  /** 取れなかった画面。下書きがあるかもしれないので、If-Match なしで上書きしないよう送らない。 */
  blocked?: boolean;
}

/**
 * 下書きの自動保存。`update` に今の表を渡すと、保存済みと違う画面を 1 つずつ送る。
 * 送っている間に変わった画面は、送り終えてからもう一度見る（古い中身で新しい中身を上書きしない）。
 */
export class DraftSaver {
  private saved = new Map<string, Saved>();
  private latest: Docs = new Map();
  private inFlight = false;
  /** 送り直しを頼んであるか（失敗が重なっても 1 つだけ）。 */
  private retrying = false;
  /** 続けて一時的に失敗した回数（保存できたら 0 に戻す）。 */
  private misses = 0;
  /** 今送っている画面。 */
  private sending: string | null = null;
  /** 一時的な失敗で送れなかった画面（待って送り直すのはこれだけ）。 */
  private readonly temporary = new Set<string>();
  /** 読み込み直した回数。送っている間に読み込み直したら、その応答は捨てる（新しく読んだ中身を古い中身で上書きしない）。 */
  private generation = 0;
  /** 最後に知らせた様子（保存済みに戻ったときに知らせ直すため）。 */
  private readonly reported = new Map<string, SaveStatus["kind"]>();
  private readonly options: DraftSaverOptions;

  constructor(options: DraftSaverOptions) {
    this.options = options;
  }

  /** 読み込んだ（読み込み直した）画面で、覚えていることを全部置き換える。 */
  reset(screens: readonly LoadedScreen[]): void {
    this.generation += 1;
    this.inFlight = false;
    this.sending = null;
    this.saved = new Map(
      screens.map((s) => [s.name, { text: s.document === null ? null : jsonText(s.document), hash: s.hash, conflict: s.blocked === true, failed: null }]),
    );
    this.latest = new Map(screens.map((s) => [s.name, s.document]));
    this.reported.clear();
    this.temporary.clear();
    for (const s of screens) if (s.blocked) this.report(s.name, { kind: "unread" });
  }

  /** サーバから読み込んだ（または保存できた）中身とハッシュを覚える（衝突も解く）。 */
  remember(name: string, document: Json | null, hash: string | null): void {
    this.saved.set(name, { text: document === null ? null : jsonText(document), hash, conflict: false, failed: null });
  }

  /** 最後に保存できた（読み込んだ）中身の文字列。まだ保存していない・知らない画面は null。 */
  baseText(name: string): string | null {
    return this.saved.get(name)?.text ?? null;
  }

  /** 最後に保存できた（読み込んだ）版のハッシュ。 */
  baseHash(name: string): string | null {
    return this.saved.get(name)?.hash ?? null;
  }

  /** ほかで保存されて、送るのを止めているか。 */
  conflicted(name: string): boolean {
    return this.saved.get(name)?.conflict === true;
  }

  /**
   * 止めていた画面を、サーバの今の版 [server] から続ける。[next] はこれからの中身（合わせたもの。違えば次の update で送る）。
   * 手元の表も一緒に替える（替える前の中身を、新しいハッシュで送って上書きしない）。
   */
  settle(name: string, server: Json | null, hash: string | null, next: Json | null): void {
    this.remember(name, server, hash);
    this.latest = withDoc(this.latest, name, next);
    this.report(name, { kind: "saved" });
  }

  /** まだサーバに無い画面として覚える（最初の保存は If-Match を付けない）。 */
  rememberNew(name: string): void {
    this.saved.set(name, { text: null, hash: null, conflict: false, failed: null });
  }

  /**
   * 埋め込みで親が画面の組を差し替えたとき、まだ覚えていない画面を新しい画面として覚える。
   * 覚えていない画面は送らないので、これが無いと親が足した画面（店の新しい画面のページ・AI の道具が足した画面）が保存されない。
   * 下書きの無い画面（null）は覚えない。覚えた名前を返す。
   */
  adopt(screens: Iterable<readonly [string, Json | null]>): string[] {
    const adopted: string[] = [];
    for (const [name, document] of screens) {
      if (document === null || this.saved.has(name)) continue;
      this.rememberNew(name);
      adopted.push(name);
    }
    return adopted;
  }

  /** 保存済みと違う画面の名前（送れない画面も含む）。 */
  dirty(docs: Docs = this.latest): string[] {
    const names: string[] = [];
    for (const [name, document] of docs) {
      const saved = this.saved.get(name);
      if (document === null || saved === undefined) continue;
      if (saved.unsure === true || saved.text !== jsonText(document)) names.push(name);
    }
    return names;
  }

  /** 保存済みのハッシュ（公開に使う）。`document`（今の中身）が保存済みと違えば null。 */
  savedHash(name: string, document: Json | null | undefined): string | null {
    const saved = this.saved.get(name);
    if (saved === undefined || document === undefined || document === null) return null;
    return saved.text === jsonText(document) && saved.unsure !== true ? saved.hash : null;
  }

  /**
   * 画面を消すときにすること。送っている最中だけ待つ（保存の途中で消すと、あとから届いた保存で戻ってしまう）。
   * 送っていない変更（保存できない中身・衝突・送れなかった変更）は送られないので、最後に保存できたハッシュで消す。
   * 一度も保存できていない画面は、サーバに無いので手元だけ消す。読めなかった画面（中身が null）も、読んだときのハッシュで消す。
   */
  deletion(name: string, document: Json | null | undefined): Deletion {
    const saved = this.saved.get(name);
    if (saved === undefined || document === undefined || this.inFlight) return { kind: "wait" };
    return saved.hash === null ? { kind: "local" } : { kind: "server", hash: saved.hash };
  }

  /** 消した画面のことを忘れる（もう送らない・知らせない）。 */
  forget(name: string): void {
    this.saved.delete(name);
    this.reported.delete(name);
    if (this.latest.has(name)) {
      const next = new Map(this.latest);
      next.delete(name);
      this.latest = next;
    }
  }

  private report(name: string, status: SaveStatus): void {
    this.reported.set(name, status.kind);
    this.options.onStatus(name, status);
  }

  /** 今の表を渡す。違う画面があれば送り始める。保存済みに戻った画面（取り消しなど）は「保存済み」と知らせ直す。 */
  update(docs: Docs): Promise<void> {
    this.latest = docs;
    const dirty = new Set(this.dirty(docs));
    for (const [name, document] of docs) {
      const saved = this.saved.get(name);
      if (saved === undefined || document === null) continue;
      if (!dirty.has(name)) {
        if (saved.failed !== null) this.saved.set(name, { ...saved, failed: null });
        const last = this.reported.get(name);
        if (last !== undefined && last !== "saved" && last !== "conflict" && last !== "unread" && !(this.inFlight && last === "saving")) this.report(name, { kind: "saved" });
        continue;
      }
      if (saved.conflict) continue;
      const text = jsonText(document);
      if (saved.failed === text) continue;
      // 送れなかった中身から変わったら、送れなかった印を外す（間に変更があったので、元の中身に戻しても送り直す。
      // 外さないと、戻したときに何も知らせ直さず「保存できない」のまま残る）。
      if (saved.failed !== null) this.saved.set(name, { ...saved, failed: null });
      const count = this.options.problems(document);
      if (count > 0) this.report(name, { kind: "invalid", count });
      else if (!(this.inFlight && this.reported.get(name) === "saving")) this.report(name, { kind: "pending" });
    }
    return this.flush();
  }

  /** 送れなかったものも、もう一度送る（人がやり直したとき。`names` を渡せばその画面だけ）。 */
  retry(docs: Docs = this.latest, names?: ReadonlySet<string>): Promise<void> {
    for (const [name, saved] of this.saved) if (saved.failed !== null && names?.has(name) !== false) this.saved.set(name, { ...saved, failed: null });
    return this.update(docs);
  }

  private scheduleRetry(): void {
    if (this.retrying || this.options.retryLater === undefined) return;
    this.retrying = true;
    this.options.retryLater(() => {
      this.retrying = false;
      const names = new Set(this.temporary);
      this.temporary.clear();
      if (names.size > 0) void this.retry(this.latest, names);
    }, Math.min(SAVE_RETRY_MS * 2 ** this.misses, SAVE_RETRY_MAX_MS));
    this.misses += 1;
  }

  /**
   * [document]（今の中身）に、サーバとまだそろっていない分があるか（変更・送っている最中・答えが届かなかった・止めている）。
   * あれば、ほかの人の版に置き換えない。送っている間に取り消して元の中身に見えていても、置き換えると後から届く答えと食い違う。
   */
  touched(name: string, document: Json | null | undefined): boolean {
    const saved = this.saved.get(name);
    if (saved === undefined || document === undefined || document === null) return true;
    return saved.conflict || saved.unsure === true || this.sending === name || saved.text !== jsonText(document);
  }

  /** 止めた画面を、いったん「送れなかった」に戻して後で送り直す（合わせるための読み込みが、通信で失敗したとき）。 */
  postpone(name: string, message: string): void {
    const saved = this.saved.get(name);
    const document = this.latest.get(name);
    if (saved === undefined || !saved.conflict || document === undefined || document === null) return;
    this.saved.set(name, { ...saved, conflict: false, failed: jsonText(document) });
    this.report(name, { kind: "failed", message, retrying: true });
    this.temporary.add(name);
    this.scheduleRetry();
  }

  /** 送っている最中か、まだ送れていない変更（送れない画面の変更も含む）があるか。閉じる・読み込み直す前の確かめに使う。 */
  get hasUnsaved(): boolean {
    return this.inFlight || this.dirty().length > 0;
  }

  private sendable(name: string): boolean {
    const saved = this.saved.get(name);
    const document = this.latest.get(name);
    if (saved === undefined || saved.conflict || document === undefined || document === null) return false;
    if (saved.failed === jsonText(document)) return false;
    return this.options.problems(document) === 0;
  }

  private async flush(): Promise<void> {
    while (!this.inFlight) {
      const name = this.dirty().find((n) => this.sendable(n));
      if (name === undefined) return;
      const document = this.latest.get(name) as Json;
      const saved = this.saved.get(name) as Saved;
      const text = jsonText(document);
      const generation = this.generation;
      this.inFlight = true;
      this.sending = name;
      this.report(name, { kind: "saving" });
      let result: SendResult;
      try {
        result = await this.options.send(name, document, saved.hash);
      } catch (error) {
        result = { ok: false, status: 0, message: error instanceof Error ? error.message : String(error) };
      }
      // 送っている間に読み込み直したら、この応答は捨てる（読み込み直した側が続きを送る）。
      if (generation !== this.generation) return;
      this.inFlight = false;
      this.sending = null;
      // 送っている間に忘れた（消した）画面の応答は捨てる（覚え直さない・知らせない）。
      if (!this.saved.has(name)) continue;
      if (result.ok) {
        this.misses = 0;
        this.saved.set(name, { text, hash: result.draftHash, conflict: false, failed: null });
        // 送っている間にまた変わっていれば、今の中身で決める（送れるなら続けて送る、スキーマに合わなければ送れない）。
        this.report(name, this.statusNow(name));
      } else if (result.status === 412) {
        this.saved.set(name, { ...saved, ...result.base, conflict: true, unsure: false });
        this.report(name, { kind: "conflict" });
      } else {
        // 同じ中身は続けて送らない（同じ失敗を繰り返さない）。次に変えたら送る。一時的な失敗なら少し待って送り直す。ほかの画面は続けて送る。
        const current = this.latest.get(name);
        const changed = current !== undefined && current !== null && jsonText(current) !== text;
        // 送っている間に変わっていたら、今の中身で決める（保存済みに戻した・スキーマに合わない・送り直す）。
        this.saved.set(name, { ...saved, failed: changed ? null : text, unsure: saved.unsure === true || isTemporaryFailure(result.status) });
        this.report(name, changed ? this.statusNow(name) : { kind: "failed", message: result.message, retrying: isTemporaryFailure(result.status) });
        // ログイン切れも、間をあけて送り直す（ログインし直すか、埋め込んだ親が新しいトークンを出せば通る。戻ってきたことに気づけないことがある）。
        if (!changed && (isTemporaryFailure(result.status) || result.status === 401)) {
          this.temporary.add(name);
          this.scheduleRetry();
        }
      }
    }
  }

  /** 送り終えた時点の今の中身での様子（update と同じ判定）。 */
  private statusNow(name: string): SaveStatus {
    if (!this.dirty().includes(name)) return { kind: "saved" };
    const document = this.latest.get(name);
    const count = document === undefined || document === null ? 0 : this.options.problems(document);
    return count > 0 ? { kind: "invalid", count } : { kind: "pending" };
  }
}

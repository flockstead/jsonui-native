// キャンバスのページ（Figma のページ）。画面を名前の頭（最初の「-」の前）でまとめ、キャンバスには今のページの画面だけを出す。
// ページはエディタの中だけの見方で、配る JSON にも保存にも入らない。React に触れない（Node のテストで確かめる）。

/** ページ 1 つ。 */
export interface Page {
  /** ページの名前（画面名の頭）。 */
  name: string;
  /** そのページの画面の名前（名前の順）。 */
  screens: string[];
}

/** 全部の画面を入れる 1 つのページの名前（null なら名前の頭で分ける）。 */
let singlePage: string | null = null;

/**
 * 全部の画面を 1 つのページ [name] に置く（null で名前の頭で分ける形に戻す）。
 * 埋め込み（アプリの管理画面）では画面の名前が home・cart のように頭を持たず、1 画面ずつのページに割れてしまうので、1 枚のボードに並べる。
 */
export function setSinglePage(name: string | null): void {
  singlePage = name;
}

/** 全部の画面を 1 ページに置いているか（新しい画面の名前にページの頭を付けない）。 */
export function isSinglePage(): boolean {
  return singlePage !== null;
}

/**
 * 画面が入るページの名前。最初の「-」の前（`cafe-home` → `cafe`）。「-」が無い・先頭にある名前は、名前そのもの。
 * 画面名は英数字で始まる（SCREEN_NAME）ので、空のページ名にはならない。setSinglePage で 1 ページにしていれば、その名前。
 */
export function pageOf(screen: string): string {
  if (singlePage !== null) return singlePage;
  const cut = screen.indexOf("-");
  return cut > 0 ? screen.slice(0, cut) : screen;
}

/** コードポイントの並びで比べる（ロケールに依らない）。 */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 画面の名前から、ページの一覧を作る（ページも画面も名前の順。同じ名前は 1 つにまとめる）。 */
export function pagesOf(screens: Iterable<string>): Page[] {
  const byPage = new Map<string, Set<string>>();
  for (const screen of screens) {
    const page = pageOf(screen);
    const set = byPage.get(page) ?? new Set<string>();
    set.add(screen);
    byPage.set(page, set);
  }
  return Array.from(byPage, ([name, set]) => ({ name, screens: Array.from(set).sort(compare) })).sort((a, b) => compare(a.name, b.name));
}

/**
 * 今のページを決める。選んでいる画面があればそのページ、無ければ覚えていたページ（まだあれば）、それも無ければ最初のページ。
 * ページが 1 つも無ければ null。
 */
export function currentPage(pages: readonly Page[], remembered: string | null, selectedScreen: string | null): string | null {
  if (selectedScreen !== null) {
    const page = pageOf(selectedScreen);
    if (pages.some((p) => p.name === page)) return page;
  }
  if (remembered !== null && pages.some((p) => p.name === remembered)) return remembered;
  return pages[0]?.name ?? null;
}

/**
 * 取り消し・やり直しで画面の中身が変わったとき、見せるページ。変わった画面が今のページにあれば null（移らない）。
 * 今のページに無ければ、変わった画面のうち名前の順で最初の画面のページ（Figma と同じく、変わった所へ移る）。
 * 中身は参照で比べる（履歴の段は、変えていない画面の中身を同じオブジェクトのまま持つ）。
 */
export function pageToShow(before: ReadonlyMap<string, unknown>, after: ReadonlyMap<string, unknown>, page: string | null): string | null {
  const changed = new Set<string>();
  for (const [name, value] of after) if (before.get(name) !== value) changed.add(name);
  for (const name of before.keys()) if (!after.has(name)) changed.add(name);
  if (changed.size === 0) return null;
  const names = Array.from(changed).sort(compare);
  if (names.some((name) => pageOf(name) === page)) return null;
  // 消えた画面のページには移れない（ページごと消えていることがある）ので、残っている画面を先に見る。
  const shown = names.find((name) => after.has(name)) ?? null;
  return shown === null ? null : pageOf(shown);
}

// 公開する画面に残っている、置いたままの文字（はじめの題・文字の無い選択肢・まだ書いていない写真の説明）を知らせる文にする。React に触れない。

import { blankOptions } from "./blank-component.ts";
import { screenTitleAt } from "./component-labels.ts";
import { escapeToken, type Json } from "./json.ts";
import { unnamedPhotos } from "./repeat-items.ts";
import { NEW_SCREEN_TITLE } from "./workspace.ts";

export interface Leftover {
  screen: string;
  text: string;
  /** 直す部品の場所（JSON Pointer）。 */
  at: string;
}

/** 画面の順に、1 つの画面で題・選択肢・写真の説明の順に並べる。 */
export function leftovers(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name, draft }) => {
    const label = labelOf(name);
    const title = screenTitleAt(draft);
    const options = blankOptions(draft);
    const photos = unnamedPhotos(draft);
    const found: Leftover[] = [];
    if (title?.title === NEW_SCREEN_TITLE) found.push({ screen: name, at: title.path.map((step) => `/${escapeToken(String(step))}`).join(""), text: `画面「${label}」の見出しが、作ったときのままです。お客さんにも「${NEW_SCREEN_TITLE}」と見えます` });
    if (options[0] !== undefined) found.push({ screen: name, at: options[0], text: `画面「${label}」に、文字の無い項目が残っている選択肢が ${options.length} つあります` });
    if (photos[0] !== undefined) found.push({ screen: name, at: photos[0], text: `画面「${label}」に、タップできるのに説明が空の写真が ${photos.length} 枚あります（画面を読み上げて使う人に、何の写真か伝わりません）` });
    return found;
  });
}

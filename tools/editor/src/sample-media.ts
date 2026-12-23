// 写真・動画の部品を置いたときに入れる見本の URL（templates.ts・tree.ts の example.com）を見分ける。

import type { Json } from "./json.ts";

const SAMPLE_MEDIA = /^https:\/\/example\.com\//;

/** 置いたばかりの写真の URL（まだ選んでいない印）。 */
export const SAMPLE_IMAGE = "https://example.com/image.png";

/** まだ写真・動画を選んでいない URL か（無い・空・置いたときの見本のまま）。このまま公開すると、お客さんには何も出ない。 */
export function isUnchosenMedia(url: Json | undefined): boolean {
  return url === undefined || (typeof url === "string" && (url.trim() === "" || SAMPLE_MEDIA.test(url)));
}

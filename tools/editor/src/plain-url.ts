// 「Web ページ・電話・メールを開く」の欄に、運営の人が普通に打ったもの（03-1234-5678・shop@example.com・example.com）を、アプリが開ける URL にする。
// 動画の部品で再生できない、動画サイトのページの URL も見分ける。React に触れない。

import { escapeToken, isObject, type Json } from "./json.ts";
import type { Leftover } from "./release-leftovers.ts";

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** 足したときの「https://」を残したまま、後ろに URL を貼ったもの。 */
const DOUBLED = /^(?:https?:\/\/)+(?=(?:[a-z][a-z0-9+.-]*:\/\/|tel:|mailto:)\S)/i;
const EMAIL = /^[^\s@/:?#]+@[^\s@/:?#]+\.[^\s@/:?#.]+$/;
const DOMAIN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+(?:[/:?#]\S*)?$/i;

/** 電話番号に見えるなら、数字だけにしたもの（頭の + は残す）。 */
function phoneOf(text: string): string | null {
  // 「+81 (0)3-…」の (0) は、国の番号を付けたときは打たない。
  const plain = text.replace(/[‐-―−ー]/g, "-").replace(/^(\+[\d\s-]+)\(0\)/, "$1");
  if (!/^\+?[\d(][\d\s()-]*\d$/.test(plain)) return null;
  const digits = plain.replace(/[^\d+]/g, "");
  return /^\+?\d{6,15}$/.test(digits) ? digits : null;
}

/** 打ったもの [text] を、アプリが開ける URL にする。式・もう URL になっているもの・何か分からないものは、前後の空白を除くだけ。 */
export function openableUrl(text: string): string {
  const url = text.trim().replace(DOUBLED, "");
  if (url.includes("${")) return text;
  // 「https://」の後ろに、電話番号やメールアドレスを打ったもの。
  const rest = url.replace(/^https?:\/\//i, "").normalize("NFKC").trim();
  const phone = phoneOf(rest);
  if (phone !== null) return `tel:${phone}`;
  if (EMAIL.test(rest)) return `mailto:${rest}`;
  if (/^tel:/i.test(url)) return `tel:${phoneOf(url.slice(4).normalize("NFKC").trim()) ?? url.slice(4).trim()}`;
  if (SCHEME.test(url) && !/^[a-z0-9.-]+\.[a-z]+:\d/i.test(url)) return url;
  return DOMAIN.test(rest) ? `https://${rest}` : url;
}

/** 開く URL を、押すと何が起きるかの一言にする（書きかけ・式なら null）。problem は、アプリで開けないもの。 */
export function openNote(url: string): { text: string; problem: boolean } | null {
  if (url.includes("${") || /^(?:https?:\/\/)?$/i.test(url.trim())) return null;
  const ready = openableUrl(url);
  if (/^tel:/i.test(ready)) return !/[\d#*]/.test(ready) ? { text: "電話番号を確かめてください。", problem: true } : { text: `タップすると、${ready.slice(4).replace(/^\/\//, "")} に電話をかけます。`, problem: false };
  if (/^mailto:/i.test(ready)) return { text: `タップすると、${ready.slice(7).split("?")[0]} へのメールを書く画面が開きます。`, problem: false };
  return isOpenable(ready) ? null : { text: "このままではアプリで開けません。https:// で始まる URL・電話番号・メールアドレスのどれかを入れてください。", problem: true };
}

/** アプリが開ける形の URL か（http(s) は行き先の名前まで、ほかはアプリ・OS が決めるので頭の言葉だけを見る）。 */
export function isOpenable(url: string): boolean {
  if (!SCHEME.test(url) || /\s/.test(url)) return false;
  return !/^https?:/i.test(url) || (/^https?:\/\/[^/?#]/i.test(url) && URL.canParse(url));
}

/** 動画のページを出すサイト（ファイルそのものの URL ではないので、動画の部品では再生できない）。 */
const VIDEO_SITES: ReadonlyArray<[RegExp, string]> = [
  [/(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/, "YouTube"],
  [/(?:^|\.)(?:vimeo\.com)$/, "Vimeo"],
  [/(?:^|\.)tiktok\.com$/, "TikTok"],
  [/(?:^|\.)instagram\.com$/, "Instagram"],
];

/** 動画の URL [url] が、動画サイトのページのものなら、そのサイトの名前。 */
export function videoSite(url: Json | undefined): string | null {
  if (typeof url !== "string" || url.includes("${") || !URL.canParse(url.trim())) return null;
  const { hostname, pathname } = new URL(url.trim());
  // player.vimeo.com/external/….m3u8 などは、ファイルそのもの。
  if (/\.(?:mp4|m3u8|mov|m4v)$/i.test(pathname)) return null;
  return VIDEO_SITES.find(([host]) => host.test(hostname))?.[1] ?? null;
}

/** 動画サイトのページの URL を入れた動画の部品（画面ごとに 1 行ずつ）。 */
export function unplayableVideos(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name, draft }) => {
    const found: Leftover[] = [];
    const visit = (value: Json, at: string, depth: number): void => {
      if (depth > 256) return;
      if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
      if (!isObject(value)) return;
      const site = value.type === "video" && isObject(value.props) ? videoSite(value.props.url) : null;
      if (site !== null) found.push({ screen: name, at, text: `画面「${labelOf(name)}」の動画は、${site} のページの URL なので再生できません。動画のファイル（mp4 など）の URL にするか、画像とボタンで ${site} を開くようにしてください` });
      for (const [key, child] of Object.entries(value)) if (key !== "state") visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
    };
    if (draft !== null) visit(draft, "", 0);
    return found;
  });
}

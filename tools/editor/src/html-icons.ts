// HTML 取り込み：アイコンフォント（Material Icons・Material Symbols の合字）で描いた字を、組み込みの icon にする。
// 字の幅が字の大きさほどしかないのに英小文字の名前が長い（arrow_forward が 16 × 16 に描かれている）なら、合字で 1 つの絵に
// なっている。端末・プレビューには同じフォントが無いので、そのままだと「arrow_forward」の文字が出て並びを押し広げる。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, innerWidth, px } from "./html-style.ts";

/**
 * Material の合字の名前 → 組み込みのアイコンの名前（schema/icons.json の android と、同じ意味の絵の別名）。
 * 表にない名前は、絵が分からないので描いた大きさの空きにする。
 */
export const MATERIAL_ICONS: Readonly<Record<string, string>> = {
  account_circle: "personCircle",
  add: "plus",
  add_circle: "plusCircle",
  add_shopping_cart: "cart",
  apparel: "tshirt",
  arrow_back: "chevronBack",
  arrow_back_ios: "chevronBack",
  arrow_back_ios_new: "chevronBack",
  arrow_forward: "chevronForward",
  arrow_forward_ios: "chevronForward",
  attach_file: "attach",
  bar_chart: "chart",
  beach_access: "beach",
  bookmark: "bookmark",
  calendar_today: "calendar",
  call: "phone",
  cast: "cast",
  chat_bubble: "comment",
  check: "check",
  check_circle: "checkCircle",
  chevron_left: "chevronBack",
  chevron_right: "chevronForward",
  close: "close",
  coffee: "cup",
  confirmation_number: "ticket",
  content_copy: "copy",
  credit_card: "creditCard",
  dark_mode: "darkMode",
  delete: "trash",
  delete_outline: "trash",
  directions_car: "car",
  download: "download",
  edit: "edit",
  edit_square: "compose",
  email: "mail",
  expand_less: "chevronUp",
  expand_more: "chevronDown",
  favorite: "heart",
  favorite_border: "heart",
  filter_list: "filter",
  flight: "airplane",
  forum: "chat",
  fullscreen: "fullscreen",
  grid_view: "grid",
  group: "people",
  help: "help",
  history: "history",
  home: "home",
  hotel: "bed",
  image: "photo",
  info: "info",
  keyboard_arrow_down: "chevronDown",
  keyboard_arrow_up: "chevronUp",
  language: "globe",
  light_mode: "lightMode",
  link: "link",
  list: "list",
  local_cafe: "cup",
  local_dining: "restaurant",
  local_offer: "tag",
  local_phone: "phone",
  local_shipping: "shipping",
  location_on: "location",
  lock: "lock",
  logout: "logout",
  luggage: "luggage",
  mail: "mail",
  map: "map",
  menu: "menu",
  mic: "mic",
  more_horiz: "moreHorizontal",
  more_vert: "more",
  movie: "movie",
  navigate_before: "chevronBack",
  navigate_next: "chevronForward",
  notifications: "bell",
  notifications_none: "bell",
  open_in_new: "external",
  package_2: "box",
  pause: "pause",
  percent: "percent",
  person: "person",
  person_add: "personAdd",
  person_outline: "person",
  phone: "phone",
  photo_camera: "camera",
  place: "location",
  play_arrow: "play",
  qr_code_2: "qrCode",
  receipt_long: "receipt",
  redeem: "gift",
  refresh: "refresh",
  remove: "minus",
  repeat: "repost",
  restaurant: "restaurant",
  schedule: "clock",
  search: "search",
  sell: "tag",
  send: "send",
  settings: "settings",
  share: "share",
  shopping_bag: "bag",
  shopping_bag_outlined: "bag",
  shopping_cart: "cart",
  sim_card: "simCard",
  star: "star",
  star_half: "starHalf",
  stars: "sparkles",
  stop: "stop",
  storefront: "store",
  straighten: "ruler",
  swap_vert: "sort",
  takeout_dining: "takeout",
  thumb_down: "thumbDown",
  thumb_up: "thumbUp",
  train: "train",
  tv: "tv",
  visibility: "eye",
  volume_off: "mute",
  volume_up: "volume",
  warning: "warning",
};

/** アイコンフォントで描いた字なら、その名前（組み込みに無ければ null）・大きさ・描いた中身の幅と高さ。違えば undefined。 */
export function iconGlyph(box: SnapshotBox): IconGlyph | undefined {
  const text = (box.text ?? "").trim();
  const size = px(box.style["font-size"]);
  if (size === undefined || size <= 0 || box.runs !== undefined) return undefined;
  // 「…」で切った字は、要素の幅が切った後の幅なので、ふつうの語でも字 1 つ分の幅になりうる（Material のアイコンは省略しない）。
  if (box.style["text-overflow"] === "ellipsis") return undefined;
  // 合字の名前は英小文字・数字・_ だけ。字 1 つ分の幅（大きさの 1.3 倍まで）に 4 字以上、または _ 入りの名前が収まる。
  // ふつうの英語の 4 字は大きさの 2 倍ほどの幅になるので、ふつうの文字は当たらない。幅・高さは余白と枠線を除いた中身で比べる。
  if (!/^[a-z][a-z0-9_]*$/.test(text) || !(text.length >= 4 || text.includes("_"))) return undefined;
  const width = innerWidth(box);
  const height = box.height - (px(box.style["padding-top"]) ?? 0) - (px(box.style["padding-bottom"]) ?? 0) - border(box.style, "top") - border(box.style, "bottom");
  if (width <= 0 || width > size * 1.3 || height > size * 2) return undefined;
  return { name: MATERIAL_ICONS[text] ?? null, size: Math.round(size), width: Math.round(width), height: Math.round(Math.max(height, 0)) };
}

/** アイコンフォントの字の見分けの結果。 */
export interface IconGlyph {
  /** 組み込みのアイコンの名前。表に無い合字は null。 */
  name: string | null;
  /** 字の大きさ（icon の size）。 */
  size: number;
  /** 余白・枠線を除いた描いた幅と高さ（名前が分からないときの空きの大きさ）。 */
  width: number;
  height: number;
}

/** icon に置き換えるときに捨てる、文字にしか無い props（大きさは size で決まるので width・height も）。opacity・offset などは引き継ぐ。 */
const TEXT_ONLY = ["text", "spans", "fontSize", "fontWeight", "italic", "lineHeight", "letterSpacing", "maxLines", "minimumScaleFactor", "textAlign", "textDecoration", "typography", "fontFamily", "format", "color", "width", "height"];

/**
 * 変換した後の text を icon（名前が分からなければ描いた大きさの空きの column）に置き換える。色は text の色を引き継ぐ。
 * 地の色・枠のある字（丸いボタン）は枠で包んであるので、枠は残して中のただ 1 つの text を置き換える。
 */
export function toIcon(out: Record<string, unknown>, glyph: IconGlyph): void {
  if (out.type !== "text") {
    const kids = Array.isArray(out.children) ? (out.children as Record<string, unknown>[]) : [];
    if (kids.length === 1 && typeof kids[0] === "object" && kids[0] !== null) toIcon(kids[0], glyph);
    return;
  }
  const props = { ...((out.props ?? {}) as Record<string, unknown>) };
  const color = props.color;
  for (const key of TEXT_ONLY) delete props[key];
  if (glyph.name === null) {
    out.type = "column";
    out.props = { ...props, width: glyph.width, height: glyph.height };
  } else {
    out.type = "icon";
    out.props = { ...props, name: glyph.name, size: glyph.size, ...(color !== undefined ? { color } : {}) };
  }
  delete out.children;
}

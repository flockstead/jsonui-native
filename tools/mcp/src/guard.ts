// 取り込むページの届け先の制限（#1038）。MCP の道具は AI が呼ぶので、渡される URL は信用できない入力として扱う。
// http・https だけを開き、既定では手元の機械・社内の網（localhost・私的なアドレス）へは読み込まない（ページの中の画像・CSS・JS も同じ）。
// 自分の開発中のサイトを取り込むときだけ、環境変数 JSONUI_MCP_ALLOW_PRIVATE=1 で許す。

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { fail, ok, type Result } from "../../editor/src/result.ts";

/** 開いてよい URL か。よければ URL、だめなら理由。 */
export function checkUrl(raw: string, allowPrivate: boolean): Result<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail(`URL として読めない: ${raw.slice(0, 200)}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return fail(`http と https の URL だけを開く（${url.protocol} は開かない）`);
  if (url.username !== "" || url.password !== "") return fail("利用者名・パスワードの入った URL は開かない");
  if (!allowPrivate && isPrivateHost(url.hostname)) {
    return fail(`手元の機械・私的なアドレス（${url.hostname}）は開かない（自分の開発中のサイトなら JSONUI_MCP_ALLOW_PRIVATE=1 で許す）`);
  }
  return ok(url);
}

/** 名前か IP の字面だけで、手元の機械・私的な網と分かるか（DNS は引かない）。 */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "" || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  const version = isIP(host);
  if (version === 4) return privateV4(host);
  if (version === 6) return privateV6(host);
  return false;
}

/** 名前を引く関数（テストでは差し替える）。 */
export type Lookup = (hostname: string) => Promise<string[]>;

const dnsLookup: Lookup = async (hostname) => (await lookup(hostname, { all: true })).map((a) => a.address);

/**
 * 名前を DNS で引いて、私的なアドレスに向いていれば true。引けない名前も true（止める）：Node で引けなくても
 * Chromium の側（DNS over HTTPS など）で引けて、私的なアドレスへつながるかもしれないため。
 * プロキシ越しに読むとき（unresolvedIsPrivate が false）は、名前はプロキシが引き、手元では引けないのがふつうなので、引けない名前は通す。
 * Node と Chromium は別々に名前を引くので、引くたびに違うアドレスを返す名前（DNS rebinding）は防ぎきれない（README に書いた残る穴）。
 */
export async function resolvesPrivate(hostname: string, cache: Map<string, Promise<boolean>>, resolve: Lookup = dnsLookup, unresolvedIsPrivate = true): Promise<boolean> {
  if (isPrivateHost(hostname)) return true;
  if (isIP(hostname.replace(/^\[|\]$/g, "")) !== 0) return false;
  let pending = cache.get(hostname);
  if (pending === undefined) {
    pending = resolve(hostname).then(
      (addresses) => addresses.length === 0 || addresses.some((a) => isPrivateHost(a)),
      () => unresolvedIsPrivate,
    );
    cache.set(hostname, pending);
  }
  return pending;
}

/**
 * ページの中の読み込み 1 つを通すか（ページ本体・リダイレクトの先・画像・CSS・JS・XHR・WebSocket の全部に使う）。
 * data:・blob:・about:blank は外へ出ないので通す。http・https・ws・wss 以外は止める。私的なアドレスは許されていなければ止める。
 */
export function requestPolicy(allowPrivate: boolean, resolve: Lookup = dnsLookup, options: { behindProxy?: boolean } = {}): (raw: string) => Promise<"allow" | "block"> {
  const cache = new Map<string, Promise<boolean>>();
  return async (raw) => {
    if (raw.startsWith("data:") || raw.startsWith("blob:") || raw === "about:blank") return "allow";
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return "block";
    }
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return "block";
    if (url.username !== "" || url.password !== "") return "block";
    if (allowPrivate) return "allow";
    return (await resolvesPrivate(url.hostname, cache, resolve, options.behindProxy !== true)) ? "block" : "allow";
  };
}

function privateV4(host: string): boolean {
  const parts = host.split(".").map(Number);
  const [a = -1, b = -1] = parts;
  const [, , c = -1] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function privateV6(host: string): boolean {
  if (host === "::" || host === "::1") return true;
  // IPv4 を写した形（::ffff:127.0.0.1・::ffff:7f00:1）は中の IPv4 で見る。
  const mapped = /^::ffff:(?:0:)?(.+)$/.exec(host);
  if (mapped !== null && mapped[1] !== undefined) {
    const inner = mapped[1];
    if (isIP(inner) === 4) return privateV4(inner);
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(inner);
    if (hex !== null) {
      const hi = parseInt(hex[1] ?? "0", 16);
      const lo = parseInt(hex[2] ?? "0", 16);
      return privateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return true;
  }
  // NAT64（64:ff9b::/96）は末尾の IPv4 へつながるので、その IPv4 で見る。
  const nat64 = /^64:ff9b::(.+)$/.exec(host);
  if (nat64 !== null && nat64[1] !== undefined) return privateV6(`::ffff:${nat64[1]}`);
  const first = parseInt(host.split(":")[0] || "0", 16);
  // 6to4（2002::/16）は次の 32 ビットの IPv4 へつながる。
  if (first === 0x2002) {
    const [, hi = "0", lo = "0"] = host.split(":");
    return privateV6(`::ffff:${hi}:${lo}`);
  }
  // fc00::/7（一意の私的なアドレス）・fe80::/10（リンクの中だけ）・ff00::/8（マルチキャスト）。
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
}

/** Chromium に渡すプロキシの設定（Playwright の proxy の形）。 */
export interface ProxySettings {
  server: string;
  bypass?: string;
  username?: string;
  password?: string;
}

/**
 * 環境変数（HTTPS_PROXY・HTTP_PROXY・NO_PROXY。小文字も）からプロキシの設定を読む。無ければ undefined。
 * Playwright の Chromium は環境変数のプロキシを使わないので、渡さないと会社・クラウドのプロキシの内側ではどのページも開けない。
 */
export function proxyFromEnv(env: NodeJS.ProcessEnv): ProxySettings | undefined {
  const raw = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy;
  if (raw === undefined || raw === "") return undefined;
  let url: URL;
  try {
    url = new URL(raw.includes("://") ? raw : `http://${raw}`);
  } catch {
    return undefined;
  }
  const settings: ProxySettings = { server: `${url.protocol}//${url.host}` };
  if (url.username !== "") settings.username = decodeURIComponent(url.username);
  if (url.password !== "") settings.password = decodeURIComponent(url.password);
  const bypass = (env.NO_PROXY || env.no_proxy || "").split(",").map((v) => v.trim()).filter((v) => v !== "").join(",");
  if (bypass !== "") settings.bypass = bypass;
  return settings;
}

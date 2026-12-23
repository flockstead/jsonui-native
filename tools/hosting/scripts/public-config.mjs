// 配信用の Worker（ROLE=public）の wrangler の設定を、土台（wrangler.jsonc）から作る。deploy.mjs が使う。

/**
 * 1 つの相手（IPv4、IPv6 は /64）が 60 秒に Worker まで届けられる数。前のキャッシュが返した分は数えない。
 * 携帯の回線や社内の網では多くの人が 1 つの IP を共有するが、同じ画面はキャッシュが返すので、残るのは初めての画面・版ぐらいになる。
 */
export const PUBLIC_REQUESTS_PER_MINUTE = 300;

/** 数える束縛の番号（アカウントの中で重ならない正の整数。同じ番号の束縛は、別の Worker とも数を分け合う）。 */
export const PUBLIC_LIMITER_NAMESPACE = "4201";

export function publicWorkerConfig(base, { name, vars }) {
  // 静的ファイル（エディタ）は返さない。
  const { assets: _assets, ...rest } = base;
  return {
    ...rest,
    name,
    workers_dev: true,
    preview_urls: false,
    vars: { ...base.vars, ROLE: "public", ...vars },
    // 公開中の応答を Worker の前で返す。キーはパス・クエリと Vary の見出しで、置き直すと空から始まる。
    // エディタの Worker では有効にしない（無料の静的ファイルへの要求まで、Worker への要求と数えられるようになるため）。
    cache: { enabled: true },
    ratelimits: [{ name: "PUBLIC_LIMITER", namespace_id: PUBLIC_LIMITER_NAMESPACE, simple: { limit: PUBLIC_REQUESTS_PER_MINUTE, period: 60 } }],
  };
}

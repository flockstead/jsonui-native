// 埋め込みのエディタが親の窓に頼み、同じ id の答えを待つ配管（整理の情報 #1638・管理 API のトークン #1640）。
// 親との受け渡しは EmbedChannel で差し替えられる（テストは偽の親を渡す）。

import type { EmbedConfig } from "./embed.ts";

/** 親の窓との受け渡し。 */
export interface EmbedChannel {
  post(message: unknown): void;
  listen(handler: (origin: string, data: unknown) => void): () => void;
}

/**
 * 親へ `{...message, id}` を送り、read が同じ id の答えと読んだものを返すまで待つ。timeoutMs のうちに来なければ onTimeout(id)。
 * 答えを待つ間だけ聞く（答えか時間切れで聞くのをやめる）。
 */
export function askParent<T extends { id: number }>(
  channel: EmbedChannel,
  message: Record<string, unknown>,
  id: number,
  read: (origin: string, data: unknown) => T | null,
  timeoutMs: number,
  onTimeout: (id: number) => T,
): Promise<T> {
  return new Promise((resolve) => {
    const stop = channel.listen((origin, data) => {
      const reply = read(origin, data);
      if (reply === null || reply.id !== id) return;
      clearTimeout(timer);
      stop();
      resolve(reply);
    });
    const timer = setTimeout(() => {
      stop();
      resolve(onTimeout(id));
    }, timeoutMs);
    channel.post({ ...message, id });
  });
}

/** ブラウザの親の窓との受け渡し。親の窓から来た、type が types のどれかの知らせだけを聞く。 */
export function windowChannel(config: EmbedConfig, types: readonly string[]): EmbedChannel {
  return {
    post: (message) => window.parent.postMessage(message, config.parentOrigin),
    listen: (handler) => {
      const onMessage = (event: MessageEvent) => {
        if (event.source !== window.parent) return;
        const type = typeof event.data === "object" && event.data !== null ? (event.data as { type?: unknown }).type : undefined;
        if (typeof type !== "string" || !types.includes(type)) return;
        handler(event.origin, event.data);
      };
      window.addEventListener("message", onMessage);
      return () => window.removeEventListener("message", onMessage);
    },
  };
}

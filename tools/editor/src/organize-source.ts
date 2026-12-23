// 整理のタブ（#999）とアーカイブした画面の隠し方（#1170）が読み書きする先。配信の Worker（/v1/admin/meta）か、
// 埋め込みの親の窓（embed.ts の meta-get / meta-save。#1638）。

import { askParent, type EmbedChannel } from "./embed-channel.ts";
import { META_GET, META_SAVE, readMetaReply, type EmbedConfig, type MetaReply } from "./embed.ts";
import type { HostingClient, HostingResult } from "./hosting-client.ts";
import type { EntryMeta, MetaPatch } from "./organize.ts";

/** 整理の情報の読み書きの先。配信の client はそのまま渡せる。 */
export type OrganizeSource = Pick<HostingClient, "meta" | "saveMeta" | "list" | "listComponentLibraries">;

/** 親が答えるまで待つ時間。 */
export const META_TIMEOUT_MS = 10_000;

function failure<T>(message: string): HostingResult<T> {
  return { ok: false, status: 0, message, problems: [] };
}

/** 親の答えを読み取りの結果にする。 */
export function metaResult(reply: MetaReply): HostingResult<{ meta: Record<string, EntryMeta> }> {
  if (!reply.ok) return failure(reply.message);
  return reply.meta === undefined ? failure("親の答えに整理の情報が無い") : { ok: true, value: { meta: reply.meta } };
}

/** 親の答えを書き込みの結果にする。 */
export function saveResult(reply: MetaReply): HostingResult<{ saved: number }> {
  if (!reply.ok) return failure(reply.message);
  return reply.saved === undefined ? failure("親の答えに書いた数が無い") : { ok: true, value: { saved: reply.saved } };
}

/**
 * 埋め込みの親に整理の情報を預ける先。画面の一覧・部品の束は配信のものが無いので空（配信中の印は出ない）。
 * 親が時間内に答えなければ「答えが無い」で失敗にする。
 */
export function embedOrganizeSource(config: EmbedConfig, channel: EmbedChannel, timeoutMs = META_TIMEOUT_MS): OrganizeSource {
  let next = 0;
  const ask = (message: { type: typeof META_GET } | { type: typeof META_SAVE; meta: Record<string, MetaPatch> }): Promise<MetaReply> =>
    askParent(channel, message, ++next, (origin, data) => readMetaReply(config, origin, data), timeoutMs, (id) => ({ id, ok: false, message: "埋め込み先が整理の情報に答えない" }));
  return {
    meta: async () => metaResult(await ask({ type: META_GET })),
    saveMeta: async (meta: Record<string, MetaPatch>) => saveResult(await ask({ type: META_SAVE, meta })),
    list: async () => ({ ok: true, value: { screens: [] } }),
    listComponentLibraries: async () => ({ ok: true, value: { components: [] } }),
  };
}

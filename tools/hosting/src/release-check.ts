// 本物の D1 で、まとめて公開（リリース）と戻すを 1 回だけ通して確かめる（#719）。main のデプロイ（scripts/deploy.mjs）が毎回呼ぶが、
// 済んでいれば何もしない（記録を読むだけ）。見本のアプリが読まない画面 `release-check` を下書きに置き、リリースで公開し、
// そのリリースを戻し（はじめて公開した画面なので公開をやめる）、最後に画面を消す。リリースの記録だけが残り、D1 の書き出し
// （index.json）に載る。途中で止まっても、次のデプロイで続きから進む。

import { checkDocument } from "./document.ts";
import type { Store } from "./store.ts";

export const RELEASE_CHECK_SCREEN = "release-check";
export const RELEASE_CHECK_NOTE = "本物の D1 でまとめて公開・戻すを確かめる（#719）";
const ACTOR = "deploy (release-check)";
const DOCUMENT = JSON.stringify({ body: { type: "text", props: { text: "まとめて公開の確かめ" } } });

export interface ReleaseCheckOptions {
  now: () => string;
  newId: () => string;
}

/** 確かめを進める。返すのはログの行。確かめが崩れたら `ok: false`。 */
export async function ensureReleaseCheck(store: Store, options: ReleaseCheckOptions): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  const fail = (line: string) => ({ ok: false, lines: [...lines, line] });
  let release = (await store.releases.list(1000)).find((r) => r.kind === "publish" && r.note === RELEASE_CHECK_NOTE) ?? null;

  if (release === null) {
    const screen = await store.getScreen(RELEASE_CHECK_SCREEN);
    if (screen?.publishedHash != null) return fail(`${RELEASE_CHECK_SCREEN} が記録なしで公開中。確かめを始めない`);
    const checked = await checkDocument(DOCUMENT);
    if (!checked.ok) return fail(`確かめの画面が検査を通らない: ${checked.message}`);
    if (screen === null) {
      if ((await store.createDraft(RELEASE_CHECK_SCREEN, checked, ACTOR, options.now())) !== "ok") return fail("確かめの画面を作れない");
    } else if (screen.draftHash !== checked.hash) {
      if ((await store.saveDraft(RELEASE_CHECK_SCREEN, checked, ACTOR, options.now(), screen.draftHash ?? undefined)) !== "ok") return fail("確かめの画面の下書きを置けない");
    }
    const published = await store.releases.publish(options.newId(), [{ name: RELEASE_CHECK_SCREEN, hash: checked.hash }], RELEASE_CHECK_NOTE, ACTOR, options.now());
    if (!published.ok) return fail(`まとめて公開できない: ${published.reason}`);
    if ((await store.getScreen(RELEASE_CHECK_SCREEN))?.publishedHash !== checked.hash) return fail("まとめて公開したのに公開中の版が変わらない");
    release = published.release;
    lines.push(`まとめて公開した（${release.id}）`);
  }

  if (release.revertedBy === null) {
    const reverted = await store.releases.rollback(options.newId(), release.id, RELEASE_CHECK_NOTE, ACTOR, options.now());
    if (!reverted.ok) return fail(`戻せない: ${reverted.reason}`);
    if ((await store.getScreen(RELEASE_CHECK_SCREEN))?.publishedHash !== null) return fail("戻したのに公開をやめていない");
    lines.push(`戻した（${reverted.release.id}）`);
  }

  const left = await store.getScreen(RELEASE_CHECK_SCREEN);
  if (left !== null) {
    if (left.publishedHash !== null || left.draftHash === null) return fail(`${RELEASE_CHECK_SCREEN} が公開中のまま残っている`);
    if ((await store.deleteScreen(RELEASE_CHECK_SCREEN, left.draftHash)) !== "ok") return fail("確かめの画面を消せない");
    lines.push("確かめの画面を消した");
  }
  if (lines.length > 0) lines.push("まとめて公開と戻すを確かめた（記録は書き出しの index.json に載る）");
  return { ok: true, lines };
}

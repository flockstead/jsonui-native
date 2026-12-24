// 置く人ごとの設定（deploy.settings.json。無くてよい）を読む。scripts/deploy.mjs が使う。

/** 設定に書かないときの名前。 */
export const DEFAULT_SETTINGS = {
  /** 管理 API の Worker（Access の内側）の名前。 */
  adminWorker: "jsonui-editor",
  /** 配信用の Worker の名前。`<名前>.<アカウントのサブドメイン>.workers.dev` が、アプリの読む住所になる。 */
  publicWorker: "jsonui-cdn",
};

const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,52}[a-z0-9])?$/;
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * 設定の本文（ファイルが無ければ null）を読む。知らないキー・形の違う値は、黙って既定に戻さずに止める。
 *
 * `exportRepository`（`持ち主/名前`）と `exportRepositoryId`（数字の ID）は、D1 の書き出し（GET /v1/export）を読んでよい GitHub の
 * リポジトリ。両方を書いたときだけ書き出しの口が開く（書かなければ 404）。
 *
 * `retiredWorkers` は、住所を移して使い終わった Worker の名前。置き終わって新しい住所が答えた後に消す。
 */
export function deploySettings(text) {
  if (text === null) return { ...DEFAULT_SETTINGS, exportVars: {}, retiredWorkers: [] };
  const value = JSON.parse(text);
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("deploy.settings.json はオブジェクトで書く");
  const shapes = { adminWorker: WORKER_NAME, publicWorker: WORKER_NAME, exportRepository: REPOSITORY, exportRepositoryId: /^[0-9]+$/ };
  for (const [key, entry] of Object.entries(value)) {
    if (key === "retiredWorkers") continue;
    if (!Object.hasOwn(shapes, key)) throw new Error(`deploy.settings.json の知らないキー: ${key}`);
    if (typeof entry !== "string" || !shapes[key].test(entry)) throw new Error(`deploy.settings.json の ${key} の形が違う`);
  }
  const { exportRepository, exportRepositoryId, retiredWorkers = [], ...names } = value;
  if (!Array.isArray(retiredWorkers) || !retiredWorkers.every((name) => typeof name === "string" && WORKER_NAME.test(name))) {
    throw new Error("deploy.settings.json の retiredWorkers は Worker の名前の配列で書く");
  }
  if ((exportRepository === undefined) !== (exportRepositoryId === undefined)) {
    throw new Error("deploy.settings.json の exportRepository と exportRepositoryId は両方書く");
  }
  const settings = { ...DEFAULT_SETTINGS, ...names };
  if (settings.adminWorker === settings.publicWorker) throw new Error("deploy.settings.json の adminWorker と publicWorker は別の名前にする");
  if (retiredWorkers.includes(settings.adminWorker) || retiredWorkers.includes(settings.publicWorker)) {
    throw new Error("deploy.settings.json の retiredWorkers に、いま使う Worker の名前がある");
  }
  return { ...settings, retiredWorkers, exportVars: exportRepository === undefined ? {} : { EXPORT_REPOSITORY: exportRepository, EXPORT_REPOSITORY_ID: exportRepositoryId } };
}

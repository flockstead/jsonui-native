import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error 型の無い置くための台本（deploy.mjs と同じ .mjs）。
import { DEFAULT_SETTINGS, deploySettings } from "../scripts/settings.mjs";

test("設定が無ければ既定の名前で、D1 の書き出しの口は開かない", () => {
  assert.deepEqual(deploySettings(null), { ...DEFAULT_SETTINGS, exportVars: {} });
  assert.deepEqual(deploySettings("{}"), { ...DEFAULT_SETTINGS, exportVars: {} });
});

test("名前と、書き出しを読んでよいリポジトリを変えられる", () => {
  const settings = deploySettings(JSON.stringify({ publicWorker: "screens-a1", exportRepository: "someone/app", exportRepositoryId: "42" }));
  assert.deepEqual(settings, {
    adminWorker: DEFAULT_SETTINGS.adminWorker,
    publicWorker: "screens-a1",
    exportVars: { EXPORT_REPOSITORY: "someone/app", EXPORT_REPOSITORY_ID: "42" },
  });
});

test("形の違う設定は、既定に戻さずに止める", () => {
  const wrong = [
    [],
    null,
    { publicworker: "a" },
    { publicWorker: "" },
    { publicWorker: "A_b" },
    { publicWorker: "-a" },
    { publicWorker: "a".repeat(55) },
    { publicWorker: DEFAULT_SETTINGS.adminWorker },
    { exportRepository: "someone/app" },
    { exportRepositoryId: "42" },
    { exportRepository: "someone", exportRepositoryId: "42" },
    { exportRepository: "someone/app", exportRepositoryId: 42 },
  ];
  for (const value of wrong) assert.throws(() => deploySettings(JSON.stringify(value)), JSON.stringify(value));
  assert.equal(deploySettings(JSON.stringify({ publicWorker: "a".repeat(54) })).publicWorker.length, 54);
});

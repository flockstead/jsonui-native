import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error 型の無い置くための台本（deploy.mjs と同じ .mjs）。
import { DEFAULT_SETTINGS, deploySettings } from "../scripts/settings.mjs";

test("設定が無ければ既定の名前で、D1 の書き出しの口は開かない", () => {
  assert.deepEqual(deploySettings(null), { ...DEFAULT_SETTINGS, exportVars: {}, retiredWorkers: [] });
  assert.deepEqual(deploySettings("{}"), { ...DEFAULT_SETTINGS, exportVars: {}, retiredWorkers: [] });
});

test("名前と、書き出しを読んでよいリポジトリを変えられる", () => {
  const settings = deploySettings(JSON.stringify({ publicWorker: "screens-a1", exportRepository: "someone/app", exportRepositoryId: "42" }));
  assert.deepEqual(settings, {
    adminWorker: DEFAULT_SETTINGS.adminWorker,
    publicWorker: "screens-a1",
    exportVars: { EXPORT_REPOSITORY: "someone/app", EXPORT_REPOSITORY_ID: "42" },
    retiredWorkers: [],
  });
});

test("使い終わった Worker は、いま使う名前と重ならないときだけ受ける", () => {
  assert.deepEqual(deploySettings('{"publicWorker":"screens-a1","retiredWorkers":["screens"]}').retiredWorkers, ["screens"]);
  const { adminWorker, publicWorker } = DEFAULT_SETTINGS;
  for (const retiredWorkers of [[publicWorker], [adminWorker], ["screens", publicWorker], "screens", null, [""], [1], ["a/b"]]) {
    assert.throws(() => deploySettings(JSON.stringify({ retiredWorkers })), JSON.stringify(retiredWorkers));
  }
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

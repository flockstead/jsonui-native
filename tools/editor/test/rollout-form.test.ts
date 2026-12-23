import assert from "node:assert/strict";
import { test } from "node:test";
import { describeRollout, readRolloutForm, rolloutFormValues } from "../src/rollout-form.ts";

test("割合は 1〜100 の整数だけ（cap-1・cap・cap+1 と空）", () => {
  const read = (percent: string) => readRolloutForm({ percent, minAppVersion: "", platforms: [] });
  for (const ok of ["1", "100", " 50 "]) assert.equal(read(ok).ok, true, ok);
  for (const bad of ["", "0", "101", "1.5", "-1", "１０", "1e2", "abc"]) assert.equal(read(bad).ok, false, bad);
});

test("アプリの版は空なら見ない。形が違えば断る", () => {
  const read = (minAppVersion: string) => readRolloutForm({ percent: "10", minAppVersion, platforms: [] });
  const empty = read("  ");
  assert.equal(empty.ok && empty.rule.minAppVersion, null);
  const version = read("2.0.1");
  assert.equal(version.ok && version.rule.minAppVersion, "2.0.1");
  for (const bad of ["v2", "2.0-beta", "1.2.3.4.5", "２．０"]) assert.equal(read(bad).ok, false, bad);
});

test("OS は全部か 1 つも選ばなければ見ない。並びは決まった順", () => {
  const read = (platforms: Array<"ios" | "android" | "web">) => readRolloutForm({ percent: "10", minAppVersion: "", platforms });
  const none = read([]);
  assert.equal(none.ok && none.rule.platforms, null);
  const all = read(["web", "ios", "android"]);
  assert.equal(all.ok && all.rule.platforms, null);
  const two = read(["android", "ios"]);
  assert.deepEqual(two.ok && two.rule.platforms, ["ios", "android"]);
});

test("置いた条件を入力欄に戻し、1 行で表す", () => {
  const rule = { percent: 25, minAppVersion: "2.0", platforms: ["ios" as const] };
  assert.deepEqual(readRolloutForm(rolloutFormValues(rule)), { ok: true, rule });
  assert.equal(describeRollout(rule), "25%・アプリ 2.0 以上・iOS");
  assert.equal(describeRollout({ percent: 100, minAppVersion: null, platforms: null }), "100%・すべての OS");
  assert.deepEqual(readRolloutForm(rolloutFormValues(null)), { ok: true, rule: { percent: 10, minAppVersion: null, platforms: null } });
});

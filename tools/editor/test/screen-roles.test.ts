import assert from "node:assert/strict";
import { test } from "node:test";
import { failureTemplate, firstScreenOf, launchTemplate, missingRoles, NO_ROLES, readKeep, readLaunch, screenRole } from "../src/screen-roles.ts";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Json } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const validate = createValidator(JSON.parse(readFileSync(join(repo, "schema", "jsonui.schema.json"), "utf8")) as Json);

test("起動画面と、アプリが名前で使う画面の役目を言う（#1709）", () => {
  const roles = { launch: "launch", keep: new Set(["home", "launch"]) };
  assert.equal(screenRole("launch", roles)?.kind, "launch");
  assert.equal(screenRole("launch", roles)?.label, "起動画面");
  assert.equal(screenRole("home", roles)?.kind, "keep");
  assert.equal(screenRole("cart", roles), null);
  assert.equal(screenRole("launch", NO_ROLES), null);
});

test("名前として読めない値は役目にしない", () => {
  assert.equal(readLaunch(null), null);
  assert.equal(readLaunch(""), null);
  assert.equal(readLaunch("起動画面"), null);
  assert.equal(readLaunch("a".repeat(64)), "a".repeat(64));
  assert.equal(readLaunch("a".repeat(65)), null);
  assert.deepEqual(readKeep("home,,カート,order"), new Set(["home", "order"]));
  assert.deepEqual(readKeep(null), new Set());
});

test("最初の画面は最初に選ぶタブ、無ければ先頭のタブ", () => {
  const tabs = [
    { id: "home", label: "ホーム", icon: "home", route: "home" },
    { id: "cart", label: "カート", icon: "cart", route: "cart" },
  ];
  assert.equal(firstScreenOf({ version: 1, tabs }), "home");
  assert.equal(firstScreenOf({ version: 1, initialTab: "cart", tabs }), "cart");
  assert.equal(firstScreenOf({ version: 1, initialTab: "nope", tabs }), "home");
  assert.equal(firstScreenOf({ version: 1, tabs: [] }), null);
  assert.equal(firstScreenOf(null), null);
});

test("起動画面のたたき台はスキーマに通る", () => {
  assert.deepEqual(validate(launchTemplate()), []);
});

test("読み込めないときの画面の役目と、無い役目の画面のたたき台", () => {
  const roles = { launch: "launch", failure: "error", keep: new Set(["error"]) };
  assert.equal(screenRole("error", roles)?.kind, "failure");
  assert.deepEqual(
    missingRoles(roles, () => false).map((m) => m.name),
    ["launch", "error"],
  );
  assert.deepEqual(missingRoles(roles, (name) => name === "launch").map((m) => m.name), ["error"]);
  assert.deepEqual(missingRoles(NO_ROLES, () => false), []);
  // 同じ名前を両方に書いたら起動画面だけ。
  assert.deepEqual(missingRoles({ launch: "x", failure: "x", keep: new Set() }, () => false).map((m) => m.label), ["起動画面"]);
});

test("読み込めないときの画面のたたき台はスキーマに通り、もう一度は custom の retry", () => {
  assert.deepEqual(validate(failureTemplate()), []);
  assert.ok(JSON.stringify(failureTemplate()).includes('"name":"retry"'));
});

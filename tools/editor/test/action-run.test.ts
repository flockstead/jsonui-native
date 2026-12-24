import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { canonicalJson } from "../src/canonical-json.ts";
import { mergeEquivalentKeys } from "../src/json-keys.ts";
import { parseActionList, type ActionList, type Issue } from "../src/action-parse.ts";
import { overlayData } from "../src/explore-nodes.ts";
import { ActionRunner, describeAppAction, FetchError, type ActionResult } from "../src/action-run.ts";

// 両実装の ActionTableTest と同じ形で、共有の表 schema/samples/actions を回す。

const APP_FUNCTIONS: Record<string, (args: Json[]) => Json> = {
  double: (args) => (args.length === 1 && typeof args[0] === "number" ? args[0] * 2 : null),
  append: () => "app",
  filter: () => "app",
};

const DIR = new URL("../../../schema/samples/actions/", import.meta.url);

/** 表の返事（`{handled: 値}` / `{failed: 文言, data: 値}` / それ以外）を結果にする。 */
function result(response: Json | undefined): ActionResult {
  if (!isObject(response)) return "notHandled";
  if (Object.hasOwn(response, "handled")) return { handled: response.handled as Json };
  if (typeof response.failed === "string") return { failed: response.failed, data: (response.data ?? null) as Json };
  return "notHandled";
}

/** 表の画面の data に、ノードの data（layers）を重ねた、いちばん内側から見える data。 */
function visibleData(c: JsonObject): Json {
  const layers = ((c.layers ?? []) as JsonObject[]).flatMap((layer) => Object.entries(layer) as Array<[string, Json]>);
  const screen = (c.data ?? {}) as Json;
  return overlayData(screen, layers);
}

type Case = JsonObject & { name: string; expect: JsonObject };

test("共有の表（アクションの実行）を見本の実行器で回す", async () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
  assert.ok(files.length >= 3);
  let total = 0;
  const failures: string[] = [];
  for (const file of files) {
    // 両実装のパーサと同じく、正規等価なキーを 1 つにまとめて読む。
    const cases = (mergeEquivalentKeys(JSON.parse(readFileSync(new URL(file, DIR), "utf8")) as Json) as unknown as { cases: Case[] }).cases;
    assert.ok(cases.length > 0, file);
    for (const c of cases) {
      total++;
      try {
      const name = `${file}: ${c.name}`;
      const parseIssues: Issue[] = [];
      const list = parseActionList(c.run, "run", parseIssues);
      const actions: Record<string, ActionList> = {};
      for (const [key, value] of Object.entries((c.actions ?? {}) as JsonObject)) actions[key] = parseActionList(value, `actions.${key}`, parseIssues);
      assert.deepEqual(parseIssues.map((i) => `${i.code}@${i.location}`), (c.parseIssues ?? []) as string[], `${name}: parseIssues`);

      const calls: string[] = [];
      const issues: string[] = [];
      let state: Json = (c.state ?? {}) as Json;
      const handler = (c.handler ?? {}) as JsonObject;
      const fetchQueue = Array.isArray(c.fetch) ? [...c.fetch] : null;
      const strings = (c.strings ?? {}) as Record<string, string>;
      const focus = c.focus as JsonObject | undefined;
      const runner = new ActionRunner({
        getState: () => state,
        setState: (next) => {
          state = next;
        },
        // data は画面の data、layers は外側から順のノードの data（11.1 節）。たどる検査と同じ重ね方で渡す。
        scope: () => ({ data: visibleData(c) }),
        actions,
        functions: APP_FUNCTIONS,
        strings: (key) => (Object.hasOwn(strings, key) ? (strings[key] as string) : null),
        report: (issue) => issues.push(`${issue.code}@${issue.location}`),
        handler: (action) => {
          calls.push(describeAppAction(action));
          const key = action.type === "custom" ? `custom:${action.name as string}` : action.type;
          return result(Object.hasOwn(handler, key) ? handler[key] : undefined);
        },
        ...(fetchQueue === null
          ? {}
          : {
              fetch: (request: Json) => {
                calls.push(`fetch ${canonicalJson(request)}`);
                const response = fetchQueue.shift();
                if (response === undefined) throw new FetchError("no more responses");
                const r = response as JsonObject;
                if (Object.hasOwn(r, "ok")) return r.ok as Json;
                if (typeof r.throw === "string") throw new Error(r.throw);
                throw new FetchError(typeof r.fail === "string" ? r.fail : "", (r.data ?? null) as Json);
              },
            }),
        ...(c.reload === undefined
          ? {}
          : {
              reload: (source: string) => {
                calls.push(`reload ${canonicalJson({ source })}`);
                return result(c.reload);
              },
            }),
        ...(c.loadMore === undefined
          ? {}
          : {
              loadMore: (source: string) => {
                calls.push(`loadMore ${canonicalJson({ source })}`);
                return result(c.loadMore);
              },
            }),
        ...(c.scroll === undefined
          ? {}
          : {
              scroll: (request: { target: string; to?: string; key?: string; align?: string; animated: boolean }) => {
                calls.push(`scrollTo ${canonicalJson(request as JsonObject)}`);
                return result(c.scroll);
              },
            }),
        ...(c.swipe === undefined
          ? {}
          : {
              swipe: (target: string, direction: string) => {
                calls.push(`swipeCard ${canonicalJson({ target, direction })}`);
                return result(c.swipe);
              },
            }),
        ...(focus === undefined
          ? {}
          : {
              focus: (id: string | null) => {
                calls.push(`focus ${canonicalJson({ id })}`);
                return id === null || ((focus.accept ?? []) as Json[]).includes(id);
              },
            }),
      });
      const outcome = await runner.run(list, "run", (c.locals ?? {}) as JsonObject);
      const expect = c.expect;
      assert.equal(outcome, expect.outcome, `${name}: outcome`);
      assert.equal(canonicalJson(state), canonicalJson((expect.state ?? {}) as Json), `${name}: state`);
      assert.deepEqual(calls, (expect.calls ?? []) as string[], `${name}: calls`);
      assert.deepEqual([...issues].sort(), [...((expect.issues ?? []) as string[])].sort(), `${name}: issues`);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }
  }
  assert.deepEqual(failures.slice(0, 60).map((f) => f.split("\n").slice(0, 8).join(" | ")), [], `${failures.length} 件の食い違い`);
  assert.ok(total >= 600, `${total}`);
});

test("reload などの返事が undefined でも落とさず、処理しなかったとして報告する", async () => {
  const issues: string[] = [];
  let state: Json = {};
  const runner = new ActionRunner({
    getState: () => state,
    setState: (next) => {
      state = next;
    },
    reload: () => undefined as unknown as ActionResult,
    report: (issue) => issues.push(`${issue.code}@${issue.location}`),
  });
  const list = parseActionList({ do: { type: "reload", source: "s" }, finally: { type: "setState", path: "done", value: true } }, "run", []);
  assert.equal(await runner.run(list, "run"), "completed");
  assert.deepEqual(issues, ["actionNotHandled@run.do"]);
  assert.deepEqual(state, { done: true });
});

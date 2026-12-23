import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

// #428: テストの中で stdout に記録を多く書いても、node --test の結果の受け渡しが壊れない（test/setup.ts が stderr に向ける）。
// setup を外すと、この環境（Linux・Node 22）では毎回「Unable to deserialize cloned data」で落ちた。
test("テストの中の console.info が多くても、node --test の結果の受け渡しが壊れない", { timeout: 60_000 }, () => {
  const setup = fileURLToPath(new URL("./setup.ts", import.meta.url));
  const fixture = fileURLToPath(new URL("./fixtures/many-logs.fixture.ts", import.meta.url));
  // 外側の node --test が子に渡す印を消し、ふつうの node --test として走らせる（印があると結果を直列化して stdout に書く）。
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--import", setup, "--test", fixture], {
    encoding: "utf8",
    env,
    timeout: 50_000,
  });
  assert.doesNotMatch(run.stdout + run.stderr, /Unable to deserialize/);
  assert.equal(run.status, 0, run.stdout.slice(-2000));
  assert.match(run.stdout, /# pass 400/);
});

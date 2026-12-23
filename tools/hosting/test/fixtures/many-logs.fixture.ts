// stdout.test.ts が子のプロセスで走らせる。テストの中から stdout に記録を多く書く（#428 の再現）。
import { test } from "node:test";

for (let i = 0; i < 400; i++) {
  test(`画面を消すと一覧から消える ${i}`, async () => {
    console.info("画面を消した", JSON.stringify({ name: "_app.a", hash: "a669a5de583cd27b".repeat(1 + (i % 20)), actor: "me@example.com" }));
    await new Promise((resolve) => setImmediate(resolve));
  });
}

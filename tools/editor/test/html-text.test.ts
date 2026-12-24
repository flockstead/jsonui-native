import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MAX_HTML_LENGTH, readHtml, type HtmlSpan } from "../src/html-text.ts";
import { isObject, type Json, type JsonObject } from "../src/json.ts";

/** 共有の表（コアと同じ期待値）。 */
const table = JSON.parse(readFileSync(new URL("../../../schema/samples/components/html.json", import.meta.url), "utf8")) as { cases: JsonObject[] };

/** 表の形にする（線は 1 つだけで、取り消し線が勝つ）。 */
function span({ underline, ...rest }: HtmlSpan): Json {
  return { ...rest, ...(underline && !rest.strike ? { textDecoration: "underline" } : {}) } as Json;
}

test("共有の表（schema/samples/components/html.json）の行が、コアと同じかたまりになる", () => {
  let checked = 0;
  for (const c of table.cases) {
    const props = isObject(c.props) ? c.props : {};
    const expect = isObject(c.expect) ? c.expect : {};
    const [unit, count, suffix = ""] = Array.isArray(c.textRepeat) ? c.textRepeat : [];
    if (typeof unit === "string") {
      const first = readHtml(unit.repeat(Number(count)) + String(suffix))[0];
      const spans = first?.kind === "paragraph" ? first.spans : [];
      assert.equal(spans.reduce((n, s) => n + Array.from(s.text).length, 0), expect.length, String(c.name));
      assert.equal(spans.length, expect.spanCount, String(c.name));
      if (expect.lastSpan !== undefined) assert.deepEqual(spans.map(span).at(-1), expect.lastSpan, String(c.name));
    } else if (typeof props.text === "string") {
      const blocks = readHtml(props.text).map(({ kind, indent, ...rest }) => ({
        type: kind,
        ...rest,
        ...(indent > 0 ? { indent } : {}),
        ...("spans" in rest ? { spans: rest.spans.map(span) } : {}),
        ...("items" in rest ? { items: rest.items.map((item) => item.map(span)) } : {}),
      }));
      // 見本は、リンクの色と、使わないコードの言語を読まない。
      const wanted = JSON.parse(JSON.stringify(expect.blocks), (key, value) => (key === "language" || key === "color" ? undefined : value));
      assert.deepEqual(blocks, wanted, String(c.name));
    } else continue;
    checked++;
  }
  assert.ok(checked > 90, `${checked}`);
});

test("壊れた・長い HTML でも、長さに比例する時間で終える", () => {
  for (const unit of ["<", "<a ", "</a", "&", "<!--", "<b><i>", "<script>", "<svg>", "<p", "<ul><li>", "a='", "<a href=\"", "</script ", "<table><td>"]) {
    const from = performance.now();
    readHtml(unit.repeat(MAX_HTML_LENGTH));
    assert.ok(performance.now() - from < 2000, unit);
  }
});

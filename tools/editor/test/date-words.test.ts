// カレンダーの見本の描画が使う言葉を、コアと同じ表（schema/samples/calendar/behavior.json の names）で確かめる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DATE_WORDS, dateLanguage } from "../src/date-words.ts";

interface NamesCase {
  name: string;
  fn: string;
  props: { locale?: string; weekStart?: string };
  month: string;
  expect: { weekdays: string[]; title: string };
}

const table = JSON.parse(readFileSync(new URL("../../../schema/samples/calendar/behavior.json", import.meta.url), "utf8")) as { cases: NamesCase[] };

test("カレンダーの曜日と月の見出しはコアの表と同じ", () => {
  const cases = table.cases.filter((c) => c.fn === "names");
  assert.ok(cases.length > 0);
  for (const c of cases) {
    const words = DATE_WORDS[dateLanguage(c.props.locale ?? "en")];
    const [year, month] = c.month.split("-").map(Number);
    const names = words.calendarWeekdays;
    assert.deepEqual(c.props.weekStart === "monday" ? [...names.slice(1), names[0]] : names, c.expect.weekdays, c.name);
    assert.equal(words.title(year ?? 0, words.longMonths[(month ?? 0) - 1] ?? ""), c.expect.title, c.name);
  }
});

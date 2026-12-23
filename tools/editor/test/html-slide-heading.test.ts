// 見出しと並ぶ帯・今の札だけ拡大した帯のカルーセルを、ブラウザで見えていた札から始める（html-slide-start.ts）。
// test/html/slide-heading.html を Chromium で描いた結果（slide-heading.snapshot.json。描き直しは scripts/html-snapshots.ts）で確かめる。
// 実在のページを一括で取り込んで、切り取る枠の中で帯の包みが見出しと並ぶカルーセル（帯の包みが枠のただ 1 つの子でない）を回さず、
// 窓の左の外の札から並べて、見えていた札が帯の translateX の分だけ右へずれていた。今の札だけ scale で大きく描く形は、
// 描いた箱が隣の札に重なるので、札が左から順に並ぶかを scale を外した元の箱で比べる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import { startAtVisibleSlide } from "../src/html-slide-start.ts";

const snapshot = JSON.parse(readFileSync(join(import.meta.dirname, "html", "slide-heading.snapshot.json"), "utf8")) as SnapshotBox;

/** 名前が `name` の箱を深さ優先で探す。 */
function find(box: SnapshotBox, name: string): SnapshotBox | undefined {
  if (box.name === name) return box;
  for (const c of box.children) {
    const hit = find(c, name);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

const titles = (track: SnapshotBox): string[] => track.children.map((slide) => `${slide.children[0]?.text}@${Math.round(slide.x)}`);

test("見出しと並ぶ帯でも、窓の左の外の札を後ろへ回し、見えていた札を描いた位置から並べる", () => {
  const track = find(startAtVisibleSlide(snapshot), "div.track");
  assert.ok(track !== undefined);
  const order = titles(track);
  assert.deepEqual(order.map((t) => t.split("@")[0]), ["Cotton cover", "Steel hooks", "Paper guide", "Wooden lid", "Folding handle"]);
  // 拡大した札は描いた位置（ブラウザで見えていた左の端）に置く。
  assert.equal(order[0], "Cotton cover@39");
  assert.equal(track.style.transform, "none");
});

test("取り込んだ横の並びは、見えていた札から始まる", () => {
  const json = JSON.stringify(htmlToDocument(snapshot).document);
  const at = (t: string): number => json.indexOf(`"${t}"`);
  assert.ok(at("What is in the box today") < at("Cotton cover"), json);
  assert.ok(at("Cotton cover") < at("Steel hooks") && at("Paper guide") < at("Wooden lid") && at("Wooden lid") < at("Folding handle"), json);
});

test("帯へ降りられる子が 2 つ以上並ぶ枠では、どちらの帯が窓の中かを決められないので回さない", () => {
  const wrap = (track: SnapshotBox): SnapshotBox => ({ ...track, name: "div.viewport", x: 0, style: { display: "block", position: "relative" }, children: [track] });
  const track = find(snapshot, "div.track");
  const section = find(snapshot, "section.section");
  assert.ok(track !== undefined && section !== undefined);
  const twice: SnapshotBox = { ...snapshot, children: [{ ...section, children: [wrap(track), wrap(track)] }] };
  assert.equal(startAtVisibleSlide(twice), twice);
});

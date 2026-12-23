// 公開の前の検査の入口（src/release-gate.ts）を、画面 JSON を置いたフォルダに回す。画面 JSON をリポジトリで持つ利用者の CI から呼べる形。
// 使い方: node --experimental-strip-types scripts/check-screens.ts <画面のフォルダ> [--app <骨格の JSON>] [--no-routes]
//           [--functions <名前,名前>] [--components <type,type>] [--actions <type,type>] [--library <x.y.z>] [--min-library]
//           [--capabilities <アプリの能力宣言の JSON>] [--data <データの契約の JSON>] [--component-library <部品の束の JSON>] [--theme <テーマの JSON>]
//           [--tests <画面のテストのフォルダ>] [--explore]
//   画面の名前はファイル名から .json を除いたもの。--no-routes は組の外の画面への遷移を見ない（一部の画面だけを置いたフォルダ）。
//   --functions はアプリが登録した式の関数の名前（カンマ区切り）。渡さないと、組み込みでない関数を呼ぶ式を全部知らせる。
//   --components・--actions はアプリが登録したカスタムコンポーネント・受けるアクションの type。渡さないと、組み込みでないものを全部知らせる。
//   --library は届けるアプリの一番古いライブラリの版。それより新しい能力（能力表の since）を使う所を知らせる（古いアプリで黙って崩れる）。
//   --min-library は画面ごとに要るライブラリの版と、それを決めた能力を出す（検査の結果は変えない）。
//   --capabilities はアプリの能力宣言（schema/app-capabilities.schema.json）。宣言に無い custom・params・props・関数の引数の数・env の
//   キーを知らせ、--functions・--components・--actions・--library を渡さなければ宣言から決める。
//   --data はデータの契約（schema/data-contract.schema.json）。データソースの request に当てた見本の応答に無いパスを読む式
//   （data.<名前>.value.…・list の項目の item.…・部品に渡した args.…）と、見本の値の型と食い違う式（数と文字の + など）を知らせる。--component-library を渡すと、画面が使う束の部品の中身も見る（式の型の検査も、束の部品が書く state を数える。渡さないと束の部品を使う画面の state の型は見ない）。
//   --theme はアプリのテーマ（仕様 15 節の JSON）。テーマに無い名前を指す @color/・@space/・@radius/・@typography/・@style/ のトークン
//   （画面・骨格・部品の束）と、テーマの defaults が styles に無い名前を指す所を知らせる。
//   --tests は画面のテスト（docs/spec/screen-tests.md。sdui-test.jar と同じファイル）も回す。--data の見本の応答を given.data の既定にする。
//   --explore は画面の状態をたどる検査（docs/spec/screen-explore.md）も回す。--tests・--explore のどちらも、画面かデータの契約が読めずに回せなかった・
//   上限で途中までしか見ていない画面を「見ていない」と出す（終了コードは変えない）。
//   画面・骨格・部品の束・テーマが sdui-json-native の JSON Schema（schema/sdui.schema.json）に通るかもいつも見る（場所ごとに 1 行）。
//   見つけたものを 1 行ずつ出し、1 つでもあれば終了コード 1。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isObject, type Json } from "../src/json.ts";
import { screensIn } from "../src/release-check-files.ts";
import { checkForRelease, type GateIssue } from "../src/release-gate.ts";
import { BASE_LIBRARY_VERSION, parseLibraryVersion, requiredLibrary } from "../src/release-library.ts";
import { createReleaseValidators } from "../src/validate.ts";

const USAGE = "使い方: check-screens.ts <画面のフォルダ> [--app <骨格の JSON>] [--no-routes] [--functions <名前,名前>] [--components <type,type>] [--actions <type,type>] [--library <x.y.z>] [--min-library] [--capabilities <JSON>] [--data <JSON>] [--component-library <JSON>] [--theme <JSON>] [--tests <フォルダ>] [--explore]";
const VALUED = ["--app", "--functions", "--components", "--actions", "--library", "--capabilities", "--data", "--component-library", "--theme", "--tests"];
const args = process.argv.slice(2);
const dir = args.find((a, i) => !a.startsWith("--") && !VALUED.includes(args[i - 1]));
const valueOf = (flag: string): string | undefined | null => {
  const i = args.indexOf(flag);
  if (i < 0) return null;
  return args[i + 1];
};
const values = Object.fromEntries(VALUED.map((flag) => [flag, valueOf(flag)]));
if (dir === undefined || VALUED.some((flag) => values[flag] === undefined)) {
  console.error(USAGE);
  process.exit(2);
}
const names = (flag: string): Set<string> | null => {
  const value = values[flag];
  return typeof value === "string" ? new Set(value.split(",").map((name) => name.trim()).filter((name) => name !== "")) : null;
};
const library = values["--library"];
if (typeof library === "string" && parseLibraryVersion(library) === null) {
  console.error(`--library は x.y.z の版（${library}）`);
  process.exit(2);
}
const read = (path: string): Json => JSON.parse(readFileSync(path, "utf8")) as Json;
// 指定が無いときだけ undefined（中身が null のファイルは、形の違うものとして知らせる）。
const readAt = (flag: string): Json | undefined => {
  const path = values[flag];
  return typeof path === "string" ? read(path) : undefined;
};
const app = readAt("--app") ?? null;
const componentLibrary = readAt("--component-library") ?? null;
const theme = readAt("--theme") ?? null;
const contract = readAt("--data");
const capabilities = readAt("--capabilities");
const testsDir = values["--tests"];
const tests =
  typeof testsDir === "string"
    ? (readdirSync(testsDir, { recursive: true }) as string[])
        .filter((f) => f.endsWith(".json"))
        .sort()
        .map((f) => {
          const document = read(join(testsDir, f));
          const screen = isObject(document) ? document.screen : undefined;
          return { screen: typeof screen === "string" ? screen : f, document };
        })
    : [];
if (typeof testsDir === "string" && tests.length === 0) {
  console.error(`--tests のフォルダに画面のテストが無い（${testsDir}）`);
  process.exit(2);
}
const screens = screensIn(dir);
const report = await checkForRelease(
  {
    screens,
    apps: app === null ? [] : [{ document: app }],
    libraries: componentLibrary === null ? [] : [{ document: componentLibrary }],
    themes: theme === null ? [] : [{ document: theme }],
    tests,
    ...(contract === undefined ? {} : { contract }),
    ...(capabilities === undefined ? {} : { capabilities }),
  },
  {
    validators: createReleaseValidators(read(fileURLToPath(new URL("../../../schema/sdui.schema.json", import.meta.url)))),
    explore: args.includes("--explore"),
    check: {
      checkRoutes: !args.includes("--no-routes"),
      functions: names("--functions"),
      components: names("--components"),
      actions: names("--actions"),
      library: typeof library === "string" ? library : null,
    },
  },
);
const print = (issue: GateIssue) => console.log(`${issue.screen}${issue.path === "" ? "" : ` ${issue.path}`}: ${issue.message}`);
for (const issue of report.issues) if (issue.stage === "input") print(issue);
if (args.includes("--min-library")) {
  for (const screen of [...screens, ...(app === null ? [] : [{ name: "(app)", document: app }])]) {
    const req = requiredLibrary(screen.document);
    const top = req.needs.filter((n) => n.since === req.version).map((n) => n.feature);
    // 最初の版で読めるなら能力は並べない（どの画面も column・text などで雑音になる）。
    if (req.version === BASE_LIBRARY_VERSION) {
      console.log(`${screen.name}: ライブラリ ${req.version} 以上`);
      continue;
    }
    console.log(`${screen.name}: ライブラリ ${req.version} 以上${top.length > 0 ? `（${top.slice(0, 5).join("・")}${top.length > 5 ? " ほか" : ""}）` : ""}`);
  }
}
for (const issue of report.issues) if (issue.stage !== "input") print(issue);
if (typeof testsDir === "string") console.log(`画面のテスト: ${report.tests.passed} 件が通り、${report.tests.failed} 件が落ちた`);
const STAGES = { input: "渡したもの", schema: "スキーマの検査", check: "公開の前の検査", tests: "画面のテスト", explore: "状態をたどる検査" };
for (const { stage, screen, reason } of report.skipped) console.log(`${screen === "" ? "（全部の画面）" : screen}: ${STAGES[stage]}で見ていない所がある（${reason}）`);
const total = report.issues.length;
console.log(total === 0 ? "問題なし" : `${total} 件`);
process.exit(total === 0 ? 0 : 1);

// 公開の前の検査の知らせ（release-check.ts）のうち、運営の人が自分で直せるものを、開発の言葉を使わない文にする。
// 運営の人に向かないもの（式・state・データの契約・アプリの宣言など）は null を返し、呼ぶ側は「開発する人に見てもらう所」にまとめる。
// React に触れない。

import type { CheckIssue } from "./release-check.ts";

/** 運営の人が直せる知らせなら平易な文、そうでなければ null。 */
export function plainIssue(issue: Pick<CheckIssue, "kind" | "message">): string | null {
  const { kind, message } = issue;
  if (kind === "route") {
    const screen = /^行き先の画面 (.+) が公開する画面の中に無い$/.exec(message);
    if (screen !== null) return `タップすると移る画面「${screen[1]}」がありません。行き先を変えるか、その画面を作ってください`;
    const item = /^(タブ|リンク)の画面 (.+) が公開する画面の中に無い$/.exec(message);
    if (item !== null) return item[1] === "タブ" ? `下のタブで開く画面「${item[2]}」がありません` : `リンクで開く画面「${item[2]}」がありません`;
    return null;
  }
  if (kind === "theme" && message.startsWith("色 ")) {
    const mode = /（(明るい|暗い)テーマ）/.exec(message);
    return `文字・アイコンの色が後ろの色とほとんど同じで、見えません${mode === null ? "" : `（${mode[1]}見た目のとき）`}。どちらかの色を変えてください`;
  }
  if (kind === "empty") return "並べるものが 0 件のときに出すものがありません（0 件のときは何も出ません）";
  if (kind === "a11y") return "押せる所に、読み上げで読む名前がありません（画面を読み上げて使う人には「ボタン」としか聞こえません）。中に文字を入れるか、読み上げの名前を付けてください";
  return null;
}

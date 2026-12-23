# 画面の履歴とタブごとの履歴の模型（Lean 4）

仕様 1.5 節「ライブラリ標準の画面の遷移」（実装は `JsonUINavigationStack`）を Lean 4 で書き直したもの。
`navigate`（push・modal・sheet・root・知らない値は push）、`back`（結果つきも）、`close`、`dismiss`、`popTo`、
`onResult` 付きの `navigate`（送った画面 `from` も）、結果の受け取り、保存からの読み戻しを扱う。
`params` は正規化した JSON の文字列として持ち、シートの高さは既定だけを扱う。結果の値は中身を見ないので、表の値の番号として持つ。

| ファイル | 中身 |
| --- | --- |
| `JsonUINavModel/Stack.lean` | 模型。並び `entries`、次の番号 `next`、結果を待つ画面 `reqs`、読み戻しで失った画面 `lost`、受け取っていない結果 `pending` と、出来事を当てる `step` |
| `JsonUINavModel/Proofs.lean` | 証明した性質（下の表） |
| `JsonUINavModel/Tabs.lean` | タブごとの履歴（仕様 18.1 節、`JsonUITabNavigation`）。タブを選ぶ・もう一度選ぶ・`root` でのタブの移動・OS の戻る操作ではじめのタブへ |
| `JsonUINavModel/TabsProofs.lean` | タブの性質の証明（下の 2 つめの表） |
| `Main.lean` | 差分テストの表を作る実行ファイル（出来事の列をでたらめに作って当てる） |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/navigation-stack/model-random.json` を、`jsonui-nav-model tabs <件数> <種> \| python3 difftest/tabs.py` で `schema/samples/app/tabs-model-random.json` を作り直す |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `step_inv` | どの出来事を当てても崩れない：並びは空にならない、最初の画面はモーダルでない、番号は前から増える（重ならない）、番号はどれも `next` より小さい、画面は 100 枚まで、結果を待つ画面のすぐ下はそれを開いた画面、失った印と受け取っていない結果は並びにある画面のもの |
| `deliver_to_opener` | 結果を待つ画面を値つきで閉じると、結果はその画面を `onResult` 付きで開いた画面に届く（実装は「すぐ下の画面」に置くが、それがいつも開いた画面） |
| `navigate_awaits` | `onResult` 付きで（`root` でなく、いちばん上の画面から）開けたら、開いた画面は今の画面への結果を待つ |
| `take_once`・`take_only_entry` | 結果は届いた画面だけが 1 回だけ受け取る（`onResult` は 1 回だけ走る） |
| `first_kept` | `root` で入れ替える以外、最初の画面は消えない（戻る・閉じる・払う・`popTo` で最初の画面まで閉じない） |
| `append_fresh` | 新しく開いた画面の番号は、並びのどの画面の番号とも違う |
| `append_full` | 100 枚あれば開かない |
| `back_root` | 最初の画面だけなら `back` は何もしない |

## タブで証明した性質

| 定理 | 意味 |
| --- | --- |
| `tstep_inv` | どの出来事でも、タブの数と履歴の数が合い、選んでいるタブは範囲の内、どのタブの履歴も上の `Inv` を満たす |
| `other_tabs_kept` | 選んでいたタブでも移った先のタブでもないタブの履歴は変わらない（タブを切り替えても、ほかのタブの履歴は残る） |
| `reselect_root` | 選んでいるタブをもう一度選ぶと、そのタブは最初の画面だけになる |
| `root_switches_tab` | `root` でタブの最初の画面へ `navigate` すると、そのタブに移り、移る前と後のタブはどちらも最初の画面だけになる |
| `backToStart_keeps` | OS の戻る操作ではじめのタブへ移るのは、選んでいるタブが最初の画面だけのときだけで、どのタブの履歴も変えない |

## 突き合わせ

`schema/samples/navigation-stack/model-random.json`（200 件、種 20261208）は模型が決めた期待値の表で、形は `stack.json`・`results.json` と同じ。
`navigation-stack/` の表は全部、Swift の `NavigationStackTests`・Kotlin の `NavigationStackTest` が読む。上限の 100 枚まで積む行もある。
Kotlin は 200 件と、別の種の 3000 件で一致した。Kotlin の読み戻しの番号を 1 つずらすとテストが赤になるのを見た。

`schema/samples/app/tabs-model-random.json`（200 件）はタブの表で、形は `tabs.json` と同じ。Swift の `AppDocumentTests.testTabsTable`・Kotlin の `AppDocumentTest.tabsTable` が `tabs.json` と一緒に読む。
Kotlin は 200 件と、別の種の 3000 件で一致した。Kotlin の `params` の `{}` の扱いを逆にすると赤になるのを見た。

## 見つかったこと

仕様は「消えた番号は使い直さない」と書いていたが、保存から戻した履歴は並びにある最大の番号の次から振るので、
戻す前に消えた画面の番号はまた使うことがある（並びにある画面の番号とは違う。`step_inv` の「番号はどれも `next` より小さい」）。
害は無いので、仕様の文を実装に合わせた。

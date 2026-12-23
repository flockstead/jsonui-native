# アクション列の実行の模型（Lean 4）

仕様 9 節の「アクションの実行」（実装は `JsonUIActionRunner`）のうち、どの順に実行し、どこで止まるかを Lean 4 で書き直したもの。
値の評価は扱わず、アクションを 3 種類に絞る（`custom` の返事には「待っている間に取り消された」も入れる。取り消しは両実装で API が違うので、表には出さず証明だけ）：アプリに渡す `custom`（返事は名前で決める）、条件を書いた値そのものにした `if`、`actions` の名前を呼ぶ `call`。
列の書き方（配列・1 つだけ・`{"do", "finally"}` と、その中の 1 つだけ）は報告の場所を変えるので、模型に入れる。

| ファイル | 中身 |
| --- | --- |
| `JsonUIActionModel/Run.lean` | 模型。列を実行する `execList`、`do` / `finally` の本体を順に実行する `execSteps`、1 つを実行する `perform` |
| `JsonUIActionModel/Proofs.lean` | 証明した性質（下の表） |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/actions/run-model-random.json` を作り直す |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `inv_preserved`・`run_bounds` | 1 回の実行で、アプリに渡すアクションは 1000 個まで、数えるアクションは 1001 個まで、入る `call` は 32 段まで。「上限に達した」の印は数が 1000 を超えたときだけ立つ |
| `exhausted_frozen` | 上限に達した後は、`finally` も含めて何も実行せず、報告も増えない（`actionLimit` の報告は 1 回だけ） |
| `stop_on_failure` | 列の途中のアクションが失敗したら、後ろのアクションは実行しない |
| `finally_runs` | 上限に達しておらず取り消されていなければ、`finally` は本体の結果（成功・失敗）によらず本体の後に実行する |
| `stop_on_cancel`・`finally_skipped_on_cancel` | 取り消されたら（画面が閉じたなど）、続くアクションも `finally` も実行しない。取り消しは外の列へそのまま伝わる |
| `failed_custom_fails` | `custom` が failed を返したら、`onFailure` の結果によらず成功にはならない |

再帰は燃料で止める。表を作るときは燃料が足りたこと（`fuelOut` が立っていないこと）を確かめ、足りなかった行は捨てる。

## 突き合わせ

`schema/samples/actions/run-model-random.json`（200 件、種 20261208）は模型が決めた期待値の表で、形は `run.json` と同じ。
`actions/` の表は全部、Swift の `ActionTableTests.testActionTables`・Kotlin の `ActionTableTest.actionTables` が読む。
`call` は自分や互いを呼べるので、入れ子の上限とアクションの数の上限にも届く（200 件のうち十数件）。
Kotlin は 200 件と、別の種の 3000 件で一致した。表の報告を 1 つ書き換えると Kotlin のテストが赤になるのを見た。

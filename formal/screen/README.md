# 画面の読み込みの状態の模型（Lean 4）

画面のドキュメントを取得するときの状態の移り変わり（`docs/spec/screen-loading.md`。キャッシュを読む・取得する・取り消す・
キャッシュに書く）を Lean 4 の関数として書き直したもの。Swift・Kotlin の `JsonUIScreenLoadState` と同じ名前・同じ判定。
ドキュメント・失敗は番号で表す。Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIScreenModel/Load.lean` | 模型 |
| `JsonUIScreenModel/Proofs.lean` | 証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <表>` で表を作り直す。`table.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `succeeded_stale`・`failed_stale` | 遅れて終わった古い取得（今の取得でない番号）の成功・失敗は、状態も指示も変えない |
| `run_inv` | 出来事をいくつ流しても、進んでいる取得はいつも一番新しく始めた番号 |
| `succeeded_writes_newest` | キャッシュに書く指示は、一番新しく始めた取得の成功からしか出ない |
| `failed_no_effects` | 失敗はキャッシュに触らない |
| `fetch_cancels_previous` | 新しい取得を始めるときは、進んでいる取得を先に取り消す（同時に 2 つ進まない） |
| `step_lastId` | 取得の番号は増えるだけ（使い回さない） |

## 突き合わせ

模型が期待値を決めた表は `schema/samples/screen/load-model-random.json`（種 20261210、400 件・3000 歩）。形は `load.json` と同じで、
古い番号の成功・失敗を多めに混ぜる。`cache` は書く指示を出た順に当てた後のキャッシュの中身で、`ScreenLoadStateTests`・
`ScreenLoadStateTest` が両方の表を読む。

- 状態の判定に食い違いは無かった。成功の番号の確かめを外した Kotlin は、模型の表で赤になる。
- 模型が前提にする「書く指示の順に書く」を、読み込み役（`JsonUIScreenLoader`）が守っていなかった：書くたびに別々に始めるので、
  多重のディスパッチャ・actor でないキャッシュでは 2 つの書き込みが同時に走り、遅れて終わった古い結果が残りうる。
  前の書き込みが終わってから次を呼ぶよう直した（両 OS。再現のテスト `cacheWritesRunOneAtATimeInOrder`）。
- 模型の外：パース、時計、キャッシュの読み込みの取り消し（読み込み役の番号で捨てる）、別の画面の読み込み役どうしの書く順。

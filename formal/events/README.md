# 連打の扱いの模型（Lean 4）

仕様 10 節の「連打の扱い」（`concurrency`・`debounceMs`。実装は両方のコアの `JsonUIEventGate`）を Lean 4 で書き直したもの。
時刻（ミリ秒）を受け取ってレンダラへの指示（`start`・`cancel`・`schedule`）を返すだけの状態機械なので、そのまま写せる。
時刻の足し算の溢れ（2^63-1 に丸める）は模型では扱わない（各実装のテストで確かめている）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIEventsModel/Gate.lean` | 模型。`step`（`trigger`・`tick`・`finished`）と、レンダラが指示どおりに動いたときの走っている実行の集まり |
| `JsonUIEventsModel/Proofs.lean` | 証明した性質（下の表） |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/events/gate-model-random.json` を作り直す |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `at_most_one_running`・`at_most_one` | レンダラが指示どおりに始め・取り消し、終わったら `finished` を渡すなら、走っている実行はいつも高々 1 つで、ゲートの今の実行 |
| `start_is_fresh` | 始める実行の番号は、それまでのどの番号より大きい |
| `drop_never_cancels` | `drop` は、どの入力でも取り消さない |
| `debounce_trigger_only_schedules` | `debounceMs` が正なら、イベントが来ただけでは始めず、期限を予約するだけ |
| `early_tick_keeps_deadline` | 期限前の `tick` は同じ期限をもう一度予約し、待っているイベントを失わない |
| `finished_other_keeps` | 今の実行でない番号の `finished` は何も変えない（取り消した古い実行の終わりで、今の実行を忘れない） |
| `finished_current_idle` | 今の実行が終わり、待っているものが無ければ忙しくない（引っ張って更新のインジケータが消える） |

## 突き合わせ

`schema/samples/events/gate-model-random.json`（400 件、種 20261208）は模型が決めた期待値の表で、形は `gate.json` と同じ。
Swift・Kotlin の `ActionTableTests` / `ActionTableTest` が `gate.json` と一緒に読む。期限ちょうど・1 前・1 後の `tick`、
今の・古い・まだ無い番号の `finished`、負の `debounceMs` を混ぜる。Kotlin は一致した。表を Python に写した実装で、
期限の比べ方を `>` にした・どの番号の `finished` でも今の実行を忘れる、の 2 つの壊し方がどちらも赤になるのを見た。

## 回し方

```sh
cd formal/events
lake build
difftest/run.sh 400 20261208 ../../schema/samples/events/gate-model-random.json
```

## 締め切りのイベント（Expiry.lean）

仕様 1.1 節の「締め切りのイベント」（`expiresAt` と `onExpire`。実装は `JsonUIExpiry.decide`）の模型。
値は、締め切りの数値（エポックからのミリ秒）・`null`・読めない値に絞る。

| 定理 | 意味 |
| --- | --- |
| `fires_reached` | 走るのは、締め切りが読めて、`env.now` がそれに達しているとき（`≥`）だけ |
| `fires_when_due` | 締め切りに達していて、前に走った締め切りとも時刻とも違えば必ず走る（取りこぼさない） |
| `no_refire` | 前に走った締め切りでは走らず、走ったときと同じ `env.now` の間は別の締め切りでも走らない |
| `fixed_deadline_at_most_once` | 締め切りが変わらなければ、`env.now` がどう動いても（止まる・戻る・`null`）走るのは多くて 1 回 |
| `issues_only_new` | 報告は、読めない値が前の判定の値と違うときだけ |
| `fires_mark`・`quiet_keeps` | 走ったら印は走った締め切りと時刻を覚え、走らなければ前のまま |

`schema/samples/events/expire-model-random.json`（300 件、種 20261208）は模型が決めた表で、読み方は `expire.json` の `decide` と同じ。
Swift の `ExpiryTests`・Kotlin の `ExpiryTest` が `expire.json` と一緒に読む。締め切り・`env.now` を基準の時刻の前後の少ない値から選び、
ちょうど同じ時刻・1 ミリ秒前後・`env.now` が止まる・戻る・`null`、読めない値（`"x"`・`"tomorrow"`・`true`・`[1]`）を混ぜる。
Kotlin は 300 件と、別の種の 5000 件で一致した。表の `fires` を 1 つ書き換えると Kotlin のテストが赤になるのを見た。

```sh
cd formal/events
lake build
.lake/build/bin/jsonui-events-model expire 300 20261208 | python3 difftest/expire.py > ../../schema/samples/events/expire-model-random.json
```

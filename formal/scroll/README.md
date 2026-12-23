# スクロールの今いる区切りと端の呼び出しの模型（Lean 4）

スクロールで「今いる区切り」（`scrollSpy`。どの節が線にかかっているか、節へ動かしている間の行き先の持ち方）と、
端に届いたときの呼び出し（`onEndReached`。範囲・取りこぼし・繰り返さない決まり）を Lean 4 の関数として書き直したもの。
Swift・Kotlin の `JsonUIScrollSpy`・`JsonUIEndReachedGate` と同じ名前・同じ判定。長さは 1/4 pt、時刻は 1/4 秒の整数で数える。
Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIScrollModel/Spy.lean` | 今いる区切りの模型（線の位置、遅延描画で描かれていない節、行き先の持ち方） |
| `JsonUIScrollModel/EndReached.lean` | 端の呼び出しの模型（範囲、描かれた・消えた・止まった） |
| `JsonUIScrollModel/Proofs.lean` | 証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル（`spy`・`end`） |
| `difftest/` | `run.sh <件数> <種> <節の表> <端の表>` で表を作り直す。`table.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `section_fold_mem`・`section_is_child` | 決めた節は、すぐ中の貼り付かない子の `id` のどれか（無いものを書かない） |
| `resolve_expires` | 節へ動かしている間の行き先は、上限の時刻を過ぎたら必ず外れる |
| `hold_only_sections` | 行き先を持つのは、節へ動かすときだけ |
| `clampThreshold_range` | 端の範囲（`threshold`）は 1〜上限に収める |
| `appeared_fires_in_zone` | 呼ぶのは、描かれた項目が端の範囲にあるときだけ |
| `appeared_fired`・`appeared_visible`・`appeared_keeps` | 呼んだら項目の数を覚え、描かれた項目を数える |
| `appeared_quiet`・`appeared_no_repeat` | 同じ項目の数のまま範囲の中をスクロールしても、繰り返し呼ばない |
| `idle_without_pending` | 捨てた呼び出しが無ければ、止まっても呼ばない |

## 突き合わせ

模型が期待値を決めた表は `schema/samples/layout/scroll-spy-model-random.json`（種 20261210、400 件と行き先 110 件）と
`schema/samples/lists/end-reached-model-random.json`（400 件）。形は手の表（`scroll-spy.json`・`end-reached.json`）と同じで、
`ScrollSpyTests`・`ScrollSpyTest`・`EndReachedTests`・`EndReachedTest` が両方読む。

- 実装との食い違いは無かった。模型の表を壊すと、Kotlin のテストが模型の行の名前で赤になる。
- 模型の外：スクロールの位置を測る配管（SwiftUI の座標・Compose の LazyListState）、時刻の取り方。

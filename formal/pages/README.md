# pager・swipeCards の番号の模型（Lean 4）

`pager` の今のページ（仕様 14.3 節）と `swipeCards` のいちばん上のカード（14.4 節）の番号の決め方、指を離したときに払い切ったかの判定を、
Lean 4 の関数（`page`・`settle`・`top`・`current`・`decide`）として書き直したもの。Swift・Kotlin の `JsonUIComponent.Pager`・`JsonUISwipeDeck` と同じ名前。
Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIPagesModel/Pages.lean` | 模型と証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <pager の表> <swipeCards の表>` で 2 つの表を作り直す。`table.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `page_range` | 出すページはいつも 0 以上で、項目があれば最後のページ以下（範囲の外を描かない） |
| `page_reported` | 報告するのは `null` でも整数でもない値のときだけ |
| `settle_fixed` | 範囲の中のページを書いたら、同じページで止まっても書き直さない（書き戻しが往復しない） |
| `settle_some` | 書くのは `bind` があり、今のページと違うときだけで、書く番号は止まったページそのもの |
| `top_range`・`current_range` | いちばん上の番号はいつも 0〜count（count は払い終えた印で `empty` を描く） |
| `top_next` | 払い切って次の番号 t+1 を書くと、いちばん上はちょうど 1 枚進む |
| `current_pending` | 払い終えて書いた番号があればそれを使う（払ったカードが戻って見えない） |
| `decide_zero`・`decide_dir` | 動かしていなければ払わない。払う向きは動いた向き |
| `decide_flip` | 左右を入れ替えた動きは、入れ替えた向きに払う（向きで判定が偏らない） |
| `decide_mono` | 払い切った動きより同じ向きに大きく動かしても払い切る |

## 突き合わせ

模型が期待値を決めた表は 2 つ（どちらも種 20261208、300 件ずつ）。

- `schema/samples/inputs/pager-model-random.json`：`page`・`settle`（形は `values.json` と同じ。`InputTests`・`InputTest` が `inputs/` を全部読む）
- `schema/samples/swipe/deck-model-random.json`：`top`・`current`・`decide`（形は `deck.json` と同じ。`SwipeDeckTests`・`SwipeDeckTest` が手で書いた表と合わせて読む）

範囲の境目（-2〜count+2）、大きな整数（2^52・2^53）、分母が 2・4・8 の小数、`0.0`、数でない値、ちょうど 幅 × threshold の動き・その前後、
速さ ±799・±800・±801、幅 0・負を混ぜる。

- Kotlin は 5000 件ずつで模型と一致した。投げ戻しの境目・速さの境目を `>` と `>=` で入れ替えた Kotlin は赤になる。
- 実装との食い違いは無かった。
- 模型の外：無限・NaN（手で書いた `deck.json` が受け持つ）、指の動きから描く形（`shape`・`stack`・`exit`）。
  数は有理数で持つので、表は倍精度でちょうど表せる数（整数と、分母が 2 の累乗の小数）だけで作る。

## 回し方

```sh
cd formal/pages
lake build                                            # 模型と証明を確かめる
difftest/run.sh 300 20261208 ../../schema/samples/inputs/pager-model-random.json ../../schema/samples/swipe/deck-model-random.json
```

先に Lean 4（`lean-toolchain` の版）を入れておく。

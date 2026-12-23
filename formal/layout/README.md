# 並べ方の模型（Lean 4）

仕様 13 節の「折り返しの並び」（`row` の `wrap`。実装は `JsonUIFlowLayout.place`）を Lean 4 で書き直したもの。
長さは 1/4 pt を 1 とする自然数で持つ（表の値を 0.25 pt の倍数にして、Swift・Kotlin の浮動小数でも誤差なく比べるため）。
入るかの判定のゆらぎ 0.5 pt は 2。

| ファイル | 中身 |
| --- | --- |
| `JsonUILayoutModel/Flow.lean` | 模型。行に分ける `breakLines` と、位置・大きさを決める `place` |
| `JsonUILayoutModel/Proofs.lean` | 折り返しの並びについて証明した性質（下の表） |
| `JsonUILayoutModel/Sizing.lean` | `column` / `row` の中の大きさの判定（コアの `JsonUIMainAxisSizing`：残りを分け合うか・交わる向きの `scroll` が中身の大きさを取るか・交わる向きをほかの子に合わせるか）の模型と証明 |
| `JsonUILayoutModel/KeepPosition.lean`・`KeepPositionProofs.lean` | 前に項目が入っても見ている項目の位置を保つ判定（SwiftUI のレンダラの `JsonUIKeepPosition`）の模型と証明 |
| `JsonUILayoutModel/Linear.lean`・`LinearProofs.lean` | `column` / `row` の主軸で残りを分け合う子に長さを配る決まりと、Compose の px の配り方の模型と証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/layout/flow-model-random.json` を作り直す |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `breakLines_flatten` | 行を順につなぐと、もとの子の並びに戻る（子が消えない・重ならない・順が変わらない） |
| `breakLines_nonempty` | どの行も空でない |
| `breakLines_fit` | 2 つ以上の子を持つ行は、行の幅 + 0.5 pt に収まる（はみ出すのは「1 つだけで行より広い子」だけ） |
| `breakLines_greedy` | となり合う 2 行で、後ろの行の最初の子は前の行の残りに入らなかった（詰められるのに送った子は無い） |
| `breakLines_unbounded` | 行の幅が決まらなければ 1 行 |

## 突き合わせ

`schema/samples/layout/flow-model-random.json`（1000 件、種 20261208）は模型が決めた期待値の表で、形は `flow.json` と同じ。
Swift の `FlowLayoutTests`・Kotlin の `FlowLayoutTest` が `flow.json` と一緒に読む。
幅は「ちょうど入る・ゆらぎでぎりぎり入る・入らない」が出やすいように少ない値から選び、幅 0 の子・幅 0 の行・決まらない幅も混ぜる。
Kotlin は一致し、判定の `>` を `>=` にした・真ん中揃えのずれを変えた Kotlin がどちらも赤になるのを見た。

## 大きさの判定（Sizing.lean）

部品の種類・`width`・`height`・`aspectRatio`・並べる向き・主軸の上限の有無の組み合わせは有限なので、
`jsonui-layout-model sizing` が全部の組み合わせ（2,448 件）の期待値を `schema/samples/layout/sizing.json` に書き出し、
Swift の `MainAxisSizingTests`・Kotlin の `MainAxisSizingTest` が読む。

| 定理 | 意味 |
| --- | --- |
| `fixed_never_stretches` | 主軸に固定の長さがあれば、残りを分け合わない |
| `hugs_not_stretches` | 交わる向きの `scroll` が中身の大きさを取るときは、残りを分け合わない（2 つの判定が食い違わない） |
| `unbounded_hugs` | 主軸に上限が無ければ `scroll`・`list`・`grid`・`marquee` は分け合わない |
| `aspect_never_follows` | `aspectRatio` があれば交わる向きをほかの子に合わせない |
| `spacer_stretches` | `spacer` は、固定の長さが無ければいつも分け合う |
| `fill_stretches` | 主軸の `fill` は上限のある並びで残りを分け合う。ただし空の `swipeCards` を除く（前は `column` の中の `height: fill` の入力欄・`divider`・バーの `progress` が反例で、仕様 13 節の表と食い違っていた。両実装を仕様に合わせて直した） |

## 回し方

```sh
cd formal/layout
lake build
difftest/run.sh 1000 20261208 ../../schema/samples/layout/flow-model-random.json
.lake/build/bin/jsonui-layout-model sizing | python3 difftest/sizing.py > ../../schema/samples/layout/sizing.json
.lake/build/bin/jsonui-layout-model keep 600 20261208 | python3 difftest/keep.py > ../../schema/samples/layout/keep-position.json
.lake/build/bin/jsonui-layout-model linear 200 20261208 | python3 difftest/linear.py > ../../schema/samples/layout/linear-model-random.json
```

## 位置を保つ判定（KeepPosition.lean）

`onStartReached` を持つ縦の `list`・`grid` で前に項目を足したとき、SwiftUI の `ScrollView` はスクロール量をそのまま保つので、
見ていた項目が下へずれる。iOS のレンダラは、見えている先頭の項目と枠の上端からの距離を覚えておき、その項目の添字が変わったら
`scrollTo` で同じ距離に戻す（`JsonUIKeepPosition`。Compose の Lazy の並びは自分で保つので、Kotlin に同じ判定は無い）。
項目の枠は Swift では辞書に持つが、選ぶときは前の描画の並びの順に回す（#807）。模型も並びの順に回し、選ぶ位置が回す順によらず
0.5 pt の幅に収まることと、同じ行に並ぶ項目なら並びの前を選ぶことを証明した。
`scrollTo` の `anchor` の縦の位置は比なので `Rat` で持つ。

| 定理 | 意味 |
| --- | --- |
| `top_eligible` | 選ぶ項目は見えていて（下端が枠の上端より下・高さがある）、前の描画の並びにあり、測った枠を使う |
| `top_near_min` | 見えている項目があれば必ず選び、それはいちばん上の項目から 0.5 pt 以内（回す順によらない `topGo_near` から） |
| `top_same_row` | 並びの順に見て、見えている最初の項目より 0.5 pt を超えて上の項目が後ろに無ければ（グリッドの同じ行）、その項目を選ぶ（#807。Compose の Lazy の並びが覚える先頭と同じ） |
| `prepend_restores` | 前に項目を足したら、並べ直す前に書き留めた見えている先頭の項目を、書き留めた位置に戻す |
| `append_keeps` | 後ろに足しただけなら戻さない |
| `holds_initial`・`holds_after_entries` | 初めの並びの前はどの項目も `onStartReached` に伝え、並びを受け取った後はその並びの項目を伝える |
| `anchorY_places` | 戻す `anchor` の縦の位置で `scrollTo` すると、項目の上端は書き留めた位置に来る |
| `corrected_places` | `scrollTo` が測った枠と違う長さで合わせても、合わせ直した位置で書き留めた位置に来る |

`jsonui-layout-model keep` は、枠を測る・忘れる・測る順を入れ替える・並びに無い古い項目を混ぜる・前に足す・後ろに足す・
先頭を消す・前を入れ替える・空にする、をでたらめに組んだ場面を作り、`schema/samples/layout/keep-position.json`（600 場面と、
合わせ直しの 150 件、グリッドの行に上端を ±0.75 pt までずらして並べた 200 場面）に書き出す。グリッドの場面は、後ろの項目が
前より 0.25・0.5・0.75 pt 上にある境目を含む。表を Python に写した Swift の実装で、測った順に回す（#807 の前の形）・選び直さない・
0.5 pt の余裕を消す・`<` を `<=` にする、の壊し方がどれもグリッドの場面で赤になるのを見た（それぞれ 10・7・7・4 場面）。
Swift の `JsonUIKeepPositionTests` が読む。キーは日本語・結合文字・異体字セレクタ付きの絵文字を含む。
表を Python に写した実装で、添字の比べ方・選ぶ向き・書き留めを使わない、の 3 つの壊し方がどれも赤になるのを見た。


## 残りの分け方（Linear.lean）

`column` / `row` の主軸では、分け合わない子を前から測り、最後の残り（間隔を除いた長さ − 固定の長さの合計）を、分け合う子
（`spacer`・主軸の `fill`）で等分する。iOS（`JsonUILinearLayout`）は等分を小数のまま渡し、Android（`Modifier.weight(1f)`）は
端末の画素の整数にして、丸めた合計と残りの差を前の子から 1 画素ずつ足し引きする（`composeShares`）。

| 定理 | 意味 |
| --- | --- |
| `sum_lengths` | 長さの合計 = 固定の長さの合計 + 分け合う子の数 × 1 つ分 |
| `lengths_fill_limit` | 分け合う子があり固定の長さが入るなら、子の長さの合計は間隔を除いた長さちょうど（末尾が枠の末尾に来る） |
| `share_nonneg` | 分け合う子の長さは 0 以上 |
| `composeShares_sum` | Android の配り方でも、合計はちょうど残り |
| `composeShares_close` | Android の配り方で、どの子も等分との差が 1 画素未満（iOS との差は子ごとに 1 画素未満） |

`jsonui-layout-model linear` は、固定の高さ（`column`）・幅（`row`）の並びに、固定の長さの `stack`・主軸が `fill` の `stack`・
`spacer` をでたらめに並べ、`padding`・`spacing`・`alignment` を変えた 200 の画面を作り、`schema/samples/layout/linear-model-random.json`
（`frames.json` と同じ形）に書き出す。両 OS のレイアウトのテスト（Swift の `JsonUILayoutTests`・Kotlin の `JsonUILayoutTest`）が
`frames.json` と一緒に描いて比べる。割り切れない取り分の丸めは仕様で決めない（上の定理で差の上限だけを決める）ので、表は取り分が整数になる場面だけ。

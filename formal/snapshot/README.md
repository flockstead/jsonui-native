# state の保存と復元の模型（Lean 4）

仕様 2.1 節（`state` の保存と復元。`JsonUIStateSnapshot`）を Lean 4 で書き直したもの。Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUISnapshotModel/Snapshot.lean` | 模型。値・入れ子の深さ・正規化した JSON（キーを UTF-16 の順、空白なし、制御文字は `\u00xx`）・型まで同じ値・`encode`・`decode` |
| `JsonUISnapshotModel/Proofs.lean` | 証明した性質（下の表） |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/state/snapshot-model-random.json` を作り直す。`table.py` は整形 |

## 証明した性質

JSON の読み手は `parse` として外から受け取り、どんな読み手でも成り立つ形で示す。

| 定理 | 意味 |
| --- | --- |
| `encode_some_iff` | 保存するのは、上限のバイト数と 512 段に収まるときだけ。そのときの文字列は包んだ値の正規化した JSON |
| `depth_wrap`・`encode_deep_state`・`encode_shallow` | 包むと 1 段深くなるので、深さ 512 の `state`（`setState` が通す深さ）は保存しない。511 段までは大きさが収まれば保存する |
| `decode_too_large` | 大きすぎる文字列は読まずに報告する |
| `decode_restored` | 戻すのはいつもオブジェクトで、そのとき形は正しく、保存した `initial` は今の初めの値と同じ |
| `decode_ignored` | 報告せずに戻さないのは、形が正しく `initial` だけが違うとき |
| `decode_wellShaped`・`decode_invalid_indep` | 形が正しければ報告しない。報告するかどうかは今の文書の初めの `state` によらない（形を先に確かめる） |

## 突き合わせ

`schema/samples/state/snapshot-model-random.json`（200 件・507 行、種 20261208）は、模型が決めた期待値の表。形は `snapshot.json` と同じで、
Swift・Kotlin の `StateSnapshotTests`・`StateSnapshotTest` がそのまま読む。保存の行のすぐ後に、その文字列を同じ初めの値で戻す行を置く（往復）。
ほかに、保存した文字列を壊した・変えた行（途中で切る・配列で包む・`initial` か `state` が無い・`state` がオブジェクトでない・`null`・別の `initial`・
余分なキー・前後の空白・キーの並びが逆・空）と、保存しなかった値の文字列を直に戻す行を混ぜる。

- 値には日本語・NFD の「か + U+3099」・絵文字・制御文字・U+2028・U+FFFF・U+10FFFF を入れ、キーには UTF-16 の順とコードポイントの順が逆になる組（U+FF21 と U+1F600 など）を入れる。
- 上限のバイト数は 3 割の件で、包んだ文字列のバイト数の −1・±0・+1 にする。深さ 510〜512 の `state` を 1 割混ぜる。
- 表のファイルも入れ子 512 段の上限で読むので、深い `state` は `stateText`・`expectedText` に JSON の文字列で書く（両方のテストが読む）。
- Kotlin は 3000 件（約 7,600 行）で模型と一致した。保存の深さの判定を 1 段ゆるめた Kotlin は赤になる。
- 模型の外：小数の数（表は整数だけ。`1.0`・`-0` の読み方は `snapshot.json` の手書きの行）。正規等価なキー（NFD と NFC）は読むときに 1 つにまとまる（仕様 7 節）ので、
  1 つのオブジェクトに両方を入れない。

## 回し方

```sh
cd formal/snapshot
lake build                                            # 模型と証明を確かめる
difftest/run.sh 200 20261208 ../../schema/samples/state/snapshot-model-random.json
```

先に Lean 4（`lean-toolchain` の版）を入れておく。

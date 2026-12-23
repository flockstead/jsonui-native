# version の読み方の模型（Lean 4）

画面ドキュメント（仕様 1 節）・アプリの骨格（18 節）・部品の束（2.2 節）の `version` の読み方と、互換性（17 節）の「新しい版は報告して読める範囲で読む」を、
Lean 4 の 1 つの関数 `readVersion` として書き直したもの。Lean の標準ライブラリだけで動く（版は `lean-toolchain`）。

| ファイル | 中身 |
| --- | --- |
| `JsonUIVersionModel/Version.lean` | 模型と証明 |
| `Main.lean` | 差分テストの表を作る実行ファイル |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/version/model-random.json` を作り直す。`table.py` は整形 |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `readVersion_range` | 読んだ版はいつも 1〜1,000,000（読めない値でも、読める版で描き続ける） |
| `readVersion_missing` | 無ければ読める版で、報告しない |
| `readVersion_invalid` | `invalidVersion` は 1〜1,000,000 の整数でない値のときだけで、そのとき読める版で読む |
| `readVersion_unsupported` | `unsupportedVersion` は読める版より新しい 1,000,000 までの整数のときだけで、そのとき書いてある版で読む |
| `readVersion_quiet` | 報告しないなら、書いてある版（読める版以下）で読む。例外はアプリの骨格の `null` |
| `readVersion_same_kinds`・`readVersion_null` | 3 つの読み方の違いは `null` だけ（画面と部品の束は `invalidVersion`、アプリの骨格は書かないのと同じ） |

## 突き合わせ

`schema/samples/version/model-random.json`（400 件、種 20261208）は、模型が決めた期待値の表。値は JSON の書き方のまま（`versionText`）持ち、
Swift の `VersionModelTests`・Kotlin の `VersionModelTest` がそのまま文書に埋め込んで読む（`1.0`・`1e6`・`-0`・`10e-1` を区別するため）。
書き方を変えた数、範囲の境目（0・1・999999.5・1000000・1000000.5・1000001・`1e7`）、文字列・真偽・配列・オブジェクト・`null`・無いを混ぜる。

- Kotlin は 4000 件で模型と一致した。アプリの骨格の `null` を読めない値にした Kotlin は赤になる。
- 仕様の文のずれ（実装に合わせて文を直した）：1 節の表は「1 以上の整数」で、新しい版は `unsupportedVersion` と書いていたが、
  3 つの実装とも 1,000,000 より大きい数を読めない値（`invalidVersion`）にしている。18 節の表は「1 節と同じ」だったが、アプリの骨格だけ `null` を報告しない。
- 模型の外：倍精度で丸まる書き方（`1.0000000000000001` は実装では 1）。表は倍精度でちょうど表せる数だけで作る。

## 回し方

```sh
cd formal/version
lake build                                            # 模型と証明を確かめる
difftest/run.sh 400 20261208 ../../schema/samples/version/model-random.json
```

先に Lean 4（`lean-toolchain` の版）を入れておく。

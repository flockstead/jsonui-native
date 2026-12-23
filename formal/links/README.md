# URL の対応表の模型（Lean 4）

仕様 18.2 節「URL から開く画面の対応表」（実装は `JsonUIDeepLinks`）のうち、URL を分けて読み、パターンに当て、値を取るところを
Lean 4 で書き直したもの。実装と同じく、文字列は UTF-8 のバイトの並びで扱う（OS の URL の型を使わない）。
対応の読み方の報告（形の悪い対応）は扱わず、`app/links.json` が見る。`params` のひな形の置き換えは、表を作る実行ファイル（`Main.lean`）が行う。

| ファイル | 中身 |
| --- | --- |
| `JsonUILinkModel/Links.lean` | 模型。パーセントエンコードを解く `decode`、パターンを分ける `parsePattern`、URL を分ける `request`、当てる `capture`、クエリを足す `addQuery`、対応を前から見る `firstMatch` |
| `JsonUILinkModel/Proofs.lean` | 証明した性質（下の表） |
| `Main.lean` | 差分テストの表を作る実行ファイル（`params` のひな形の置き換えもここ） |
| `difftest/` | `run.sh <件数> <種> <出力>` で `schema/samples/app/links-model-random.json` を作り直す（URL は `gen.py` がでたらめに作る） |

## 証明した性質

| 定理 | 意味 |
| --- | --- |
| `match_first` | 当たった対応は、URL のパスに当たる最初の対応で、その `route` は開ける。値はその対応で取った値にクエリの値を足したもの |
| `refused_stops` | 最初に当たった対応の `route` を `canOpen` が断れば、後ろの対応に当たっても開かない（アプリが決める） |
| `lookup_addQuery` | 同じ名前の値は、パスで取った値が先、クエリの中では先に書いた値 |
| `capture_length` | 当たれば、パターンとパスの区切りの数は同じ |
| `capture_instance` | パターンの取る区切りに好きな値を入れたパスは、そのパターンに当たり、入れた値が取れる |
| `decodeAll_filter` | 空の区切り（続く `/`・末尾の `/`）は数えない |
| `unescape_plain` | `%` を含まない区切りは、解いても変わらない |

## 突き合わせ

`schema/samples/app/links-model-random.json`（200 件、種 20261208）は模型が決めた期待値の表で、形は `links.json` と同じ。
Swift の `DeepLinksTests`・Kotlin の `DeepLinksTest` が `links.json` と一緒に読む。
Kotlin は 200 件（URL 1643 本）と、別の種の 2500 件で一致した。Kotlin で `canOpen` が断ったときに次の対応を見るようにすると赤になるのを見た。

# 仕組み：JSON からネイティブの UI になるまで

sdui-json-native は、サーバから届いた画面の JSON を、iOS では SwiftUI、Android では Jetpack Compose の部品で描きます。Web ビューは使いません。このページは、その流れと、動的な値の扱いを図で示します。決まりの全体は [設計](../design/state-actions-data.md) と [仕様](../spec/schema-v1.md) にあります。

## 描画の流れ

![sdui-json-native が 1 つの JSON を iOS・Android のネイティブの UI にする流れ](../images/rendering-flow.svg)

1. **サーバ** が画面の JSON（`state`・`data`・`actions`・`body`）を配ります。JSON は手で書くか、HTML の取り込み・AI（MCP サーバ）で作り、`tools/hosting` で公開します。
2. **コア**（`SduiNativeCore` / `sdui-json-native-core`）が JSON をパースし、値を Store に集め、式を評価し、アクションを実行します。何をするかの判定はここに置くので、iOS と Android で同じ結果になります。両方のテストが `schema/samples` の同じ表を読み、式・アクション・並べ方などは Lean 4 の模型が期待値を決めます。
3. **レンダラ**（`SduiView`）は、Store の変化を購読して OS の部品で描くだけです。スタイルを書かない部品は、各 OS の標準の見た目になります。
4. **タップ・入力** はイベント（`onTap` など）からアクションとしてコアに戻り、Store が変わると、変わったキーを読むノードだけを描き直します。

通信・画面の行き先・独自の処理はアプリが渡します（ライブラリは HTTP を叩きません）。詳しくは [アプリが受け持つこと](app-responsibilities.md)。

## 動的な値

![動的な値の流れ](../images/dynamic-values.svg)

- 値の出どころは 3 つの木と一時スコープです。`state` は画面の中の値で、書き換えられるのはここだけ（`setState`・入力欄）。`data` は API の結果で、アプリの DataFetcher が取り、`status`（`loading`・`success`・`error`）と `value` を持ちます。`env` はアプリが渡す読み取り専用の値（ロケール・ログイン状態・画面の引数など）です。`item`・`index`（list の 1 行）や `result`（`request` の応答・戻った画面が返した値）は、その場だけで読めます。
- JSON の props には `"${state.qty * 2}"` のように式を書き、Store の値を読みます。式の書き方は [仕様の 5 節](../spec/schema-v1.md#5-式言語) にあります。
- パースのときに、各ノードの式が読むキー（`state.keyword`・`data.cart` など）を抜き出しておき、そのキーが変わったノードだけを描き直します。大きな画面でも、入力のたびに全体を評価し直しません。
- 式のエラーや読めない値でアプリを落とさず、既定値で描いて報告に流します。
- 読み込み中・失敗・空の出し分けは `async` の部品が `data.<名前>.status` を見て行い、条件の出し分けは `visible`、一覧は `list` の `template` が `item` ごとに描きます。

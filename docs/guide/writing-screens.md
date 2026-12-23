# 画面の JSON の書き方（入門）

並べる・動かす・取ってきたデータを出す・ほかの画面へ移る、の順に、商品の一覧の画面を 1 つ作りながら覚えます。読み終わると、[部品カタログの JSON](../../tools/editor/samples/catalog/) を読んで真似できるようになります。細かい決まりは [仕様](../spec/schema-v1.md) にあります。

試すときは、[導入ガイド](getting-started.md) の 2 節の `hello.json` を、ここの JSON に入れ替えてください（4 節からは、データを返す fetcher も要ります）。

## 1. 並べる

画面はノードの木です。ノードは `type`（部品の種類）・`props`（その部品への指定）・`children`（中に並べるノード）でできています。いちばん外側は `version` と `body` です。

```json
{
  "version": 1,
  "body": {
    "type": "column",
    "props": { "padding": 16, "spacing": 12, "width": "fill" },
    "children": [
      { "type": "text", "props": { "text": "今日のおすすめ", "fontSize": 24, "fontWeight": "bold" } },
      {
        "type": "row",
        "props": { "spacing": 8, "alignment": "center" },
        "children": [
          { "type": "icon", "props": { "name": "star", "size": 20, "color": "#C8873A" } },
          { "type": "text", "props": { "text": "リネンのシャツ" } },
          { "type": "spacer" },
          { "type": "text", "props": { "text": "¥4,900", "color": "#666666" } }
        ]
      }
    ]
  }
}
```

並べる部品は次の 4 つから始めます。

| `type` | 並べ方 |
| --- | --- |
| `column` | 縦に並べる |
| `row` | 横に並べる |
| `stack` | 重ねる（後に書いたものが手前） |
| `scroll` | 入りきらない中身をスクロールさせる |

- 間は `spacing`、内側の余白は `padding`、揃えは `alignment`（`start`・`center`・`end`）です。
- 幅と高さは、書かなければ中身の大きさです。親いっぱいに広げるときは `"width": "fill"` と書きます。
- 左右は `left`・`right` でなく `start`・`end` と書きます（右から左に書く言語で入れ替わります）。
- `padding`・`background`・`cornerRadius`・`border`・`opacity` などの見た目は、どの部品にも書けます（[仕様 12 節](../spec/schema-v1.md)）。

## 2. 値を持って、動かす

画面の中で変わる値は `state` に置きます。文字列の中に `${…}` と書くと、その値を読みます。押したときなどの動きは `on…` に書きます。

```json
{
  "version": 1,
  "state": { "quantity": 1 },
  "body": {
    "type": "column",
    "props": { "padding": 16, "spacing": 12 },
    "children": [
      { "type": "text", "props": { "text": "数量：${state.quantity}" } },
      {
        "type": "button",
        "props": { "title": "増やす", "disabled": "${state.quantity >= 5}" },
        "onTap": { "type": "setState", "path": "quantity", "value": "${state.quantity + 1}" }
      },
      {
        "type": "button",
        "props": { "title": "減らす", "disabled": "${state.quantity <= 1}" },
        "onTap": { "type": "setState", "path": "quantity", "value": "${state.quantity - 1}" }
      },
      {
        "type": "text",
        "props": { "text": "お 1 人さま 5 点までです", "color": "#B3261E" },
        "visible": "${state.quantity >= 5}"
      }
    ]
  }
}
```

- `setState` の `path` には、`state.` を書きません（`"quantity"`。中の値は `"form.email"` のように点でつなぐ）。読むときは `state.` を付けます。
- 文字列が `${…}` だけなら、値の型が残ります（`"${state.quantity + 1}"` は数の 2）。ほかの文字と混ぜると文字になります。
- 出す・出さないは `visible` です。偽になるのは `false` と `null` だけで、`0` や空の文字は真です。数で分けるときは `${state.quantity > 0}` のように比べて書きます。
- 選び分けは `${条件 ? 値 : 値}`、`null` のときの代わりは `${値 ?? 代わり}` です。
- 動きをいくつも続けるときは、`onTap` に配列で並べます。上から順に実行し、失敗したらそこで止まります。

よく使うアクションです。全部は [仕様 1.3 節](../spec/schema-v1.md) にあります。

| `type` | すること |
| --- | --- |
| `setState` | `state` に書く |
| `if` | `condition` が真なら `then`、そうでなければ `else` |
| `navigate`・`back` | ほかの画面へ移る・戻る |
| `request` | アプリに取得や送信を頼む（結果は `onSuccess`・`onFailure`） |
| `reload` | データを取り直す |
| `openURL`・`share`・`toast`・`alert` | リンク・共有・短い知らせ・確認 |
| `custom` | アプリが用意した処理を名前で呼ぶ |

## 3. 入力する

入力の部品は、`bind` に書いた `state` の場所を読み書きします。`setState` を書かなくても、打つたびに値が入ります。

```json
{
  "version": 1,
  "state": { "keyword": "", "inStock": false },
  "body": {
    "type": "column",
    "props": { "padding": 16, "spacing": 12, "width": "fill" },
    "children": [
      { "type": "textField", "props": { "bind": "keyword", "placeholder": "商品を探す", "submitLabel": "search" } },
      { "type": "toggle", "props": { "bind": "inStock", "label": "在庫のあるものだけ" } },
      {
        "type": "text",
        "props": { "text": "「${state.keyword}」で探します" },
        "visible": "${!isEmpty(trim(state.keyword))}"
      }
    ]
  }
}
```

ほかに `picker`（選ぶ）・`slider`（つまみ）・`datePicker`（日付）・`calendar`（期間）があります。

## 4. 取ってきたデータを出す

サーバの値は `data` に名前を付けて宣言します。`request` の中身は、そのままアプリの fetcher に渡ります。書き方はアプリと決めてください（ここでは `endpoint` と `params`）。結果は `data.<名前>.value` に入ります。

```json
{
  "version": 1,
  "data": {
    "products": { "request": { "endpoint": "products", "params": { "category": "shirts" } } }
  },
  "body": {
    "type": "async",
    "source": "products",
    "loading": { "type": "skeleton", "props": { "shape": "text", "lines": 3, "padding": 16 } },
    "error": {
      "type": "column",
      "props": { "padding": 16, "spacing": 8 },
      "children": [
        { "type": "text", "props": { "text": "読み込めませんでした" } },
        { "type": "button", "props": { "title": "もう一度" }, "onTap": { "type": "reload", "source": "products" } }
      ]
    },
    "content": {
      "type": "list",
      "props": { "items": "${data.products.value.items}", "key": "id", "spacing": 12, "padding": 16 },
      "template": {
        "type": "row",
        "props": { "spacing": 8, "width": "fill" },
        "children": [
          { "type": "text", "props": { "text": "${item.name}" } },
          { "type": "spacer" },
          { "type": "text", "props": { "text": "${formatCurrency(item.price, 'JPY')}" } }
        ]
      },
      "empty": { "type": "text", "props": { "text": "商品はまだありません" } }
    }
  }
}
```

この画面は、fetcher が次の形の JSON を返すと動きます。

```json
{ "items": [{ "id": "p-1", "name": "リネンのシャツ", "price": 4900 }] }
```

- `async` は、読み込み中・失敗・届いた後を出し分けます。3 つとも書いてください。
- `list` は、`items` の 1 つごとに `template` を描きます。その中では `item`（その項目）と `index`（0 からの番号）を読めます。
- `key` には、項目を見分けるキーの名前を書きます。並びが変わっても、行の状態が正しい項目に付いていきます。

## 5. ほかの画面へ移る

`navigate` の `route` に画面の名前を、`params` に渡す値を書きます。

```json
{
  "version": 1,
  "body": {
    "type": "button",
    "props": { "title": "詳しく見る" },
    "onTap": { "type": "navigate", "route": "product", "params": { "id": "p-1" } }
  }
}
```

開いた画面では、渡した値を `env.route` で読みます（`"${env.route.id}"`）。`env` はアプリが渡す読み取り専用の値で、JSON からは書けません。どの名前でどの画面を開くかは、アプリが決めます。`SduiNavigationHost` を使うと、画面の履歴と戻る操作まで任せられます（[アプリが受け持つこと](app-responsibilities.md) の 8 節）。

## 6. 同じものを何度も書かない

- **画面の中で使い回す形** は、`components` に部品として書き、`@component/<名前>` で使います。中では、渡した値を `args` で読みます。
- **色・余白・文字の決まり** は、画面に直接書かずにテーマへ置き、`@color/…`・`@space/…`・`@typography/…` で参照します。テーマを替えると、全部の画面が一度に変わります（[導入ガイド](getting-started.md) の「テーマ」）。

ここまでを 1 つにまとめた画面です。

```json
{
  "version": 1,
  "state": { "liked": [] },
  "data": {
    "products": { "request": { "endpoint": "products", "params": { "category": "shirts" } } }
  },
  "components": {
    "productRow": {
      "args": { "id": "", "name": "", "price": 0 },
      "body": {
        "type": "row",
        "props": { "spacing": 12, "alignment": "center", "padding": 12, "width": "fill", "background": "#F6F2EC", "cornerRadius": 12 },
        "onTap": { "type": "navigate", "route": "product", "params": { "id": "${args.id}" } },
        "children": [
          {
            "type": "column",
            "props": { "spacing": 4 },
            "children": [
              { "type": "text", "props": { "text": "${args.name}", "fontWeight": "semibold", "color": "#2B2118" } },
              { "type": "text", "props": { "text": "${formatCurrency(args.price, 'JPY')}", "color": "#6B5B4B" } }
            ]
          },
          { "type": "spacer" },
          {
            "type": "icon",
            "props": {
              "name": "${contains(state.liked, args.id) ? 'heart.fill' : 'heart'}",
              "size": 24,
              "color": "#B3261E",
              "accessibilityLabel": "お気に入り"
            },
            "onTap": { "type": "setState", "path": "liked", "value": "${toggle(state.liked, args.id)}" }
          }
        ]
      }
    }
  },
  "body": {
    "type": "async",
    "source": "products",
    "loading": { "type": "skeleton", "props": { "shape": "text", "lines": 3, "padding": 16 } },
    "error": {
      "type": "column",
      "props": { "padding": 16, "spacing": 8 },
      "children": [
        { "type": "text", "props": { "text": "読み込めませんでした" } },
        { "type": "button", "props": { "title": "もう一度" }, "onTap": { "type": "reload", "source": "products" } }
      ]
    },
    "content": {
      "type": "list",
      "props": { "items": "${data.products.value.items}", "key": "id", "spacing": 12, "padding": 16 },
      "template": {
        "type": "@component/productRow",
        "args": { "id": "${item.id}", "name": "${item.name}", "price": "${item.price}" }
      },
      "empty": { "type": "text", "props": { "text": "商品はまだありません" } }
    }
  }
}
```

## 7. 思ったとおりに出ないとき

壊れた JSON でもアプリは落ちず、読めない所を飛ばして描き続けます。何も出ないときは、次を見ます。

- **ログ。** 開発のビルドでは、読めなかった所と理由がログに出ます。
- **`check-screens`。** 綴り違い・型の合わない式・書いても効かない所のキーを、動かす前に知らせます（[公開の前に画面を検査する](check-screens.md)）。
- **コードエディタの補完。** VS Code などの設定で [`schema/sdui.schema.json`](../../schema/sdui.schema.json) を画面のフォルダに当てると、キーの候補と誤りが出ます。

## 次に読むもの

- [部品カタログの JSON](../../tools/editor/samples/catalog/)：部品ごとの書き方と、動く見本（見本のアプリで開けます）
- [仕様](../spec/schema-v1.md)：13 節（部品）、12 節（見た目）、5 節（式と関数）、9〜11 節（アクションとデータ）
- [画面のテスト](../spec/screen-tests.md)：押したときの動きを、JSON で書いて確かめる

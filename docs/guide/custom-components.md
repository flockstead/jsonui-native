# カスタムコンポーネント

組み込みにないコンポーネント（アプリのデザインシステムの部品など）を、JSON の `type` から使えるようにします。決まりは [仕様 13.3 節](../spec/schema-v1.md#133-カスタムコンポーネント) にあります。

## JSON

組み込みと同じ形で書きます。`props` の `${}` はライブラリが評価してから渡します。

```json
{
  "type": "rating",
  "props": { "value": "${data.product.value.rating}", "label": "${t('rating.label')}", "padding": 8 },
  "onTap": { "type": "navigate", "route": "reviews" },
  "children": [{ "type": "text", "props": { "text": "レビューを見る" } }]
}
```

## 登録する

```swift
var components = JsonUIComponents()
components.register("rating") { node in
    AnyView(
        VStack {
            StarRating(value: node.props.integer("value", in: 0...5) ?? 0, label: node.props.text("label"))
                .onTapGesture { node.fire("onTap") }
            node.child(0)
        }
    )
}

JsonUIView(document: document).jsonUIComponents(components)
```

```kotlin
val components = JsonUIComponents().with("rating") { node ->
    Column {
        StarRating(
            value = node.props.integer("value", 0..5) ?: 0,
            label = node.props.text("label"),
            modifier = Modifier.clickable { node.fire("onTap") },
        )
        node.Child(0)
    }
}

JsonUIConfiguration(components = components) { JsonUIView(document) }
```

## ライブラリが受け持つもの・アプリが描くもの

- ライブラリが受け持つ: `visible`、共通のスタイル（`padding`・`background`・`width`・`cornerRadius` など。中身の外側に掛ける）、`onAppear`。
- アプリが描く: 中身だけ。渡される `JsonUICustomNode` から次のものを使います。
  - `type`・`id`
  - `props`: 評価済みの値を読む `JsonUIProps`（下の表）
  - 子: `childCount` と、`index` 番目の子を描く `child(_:)`（Compose は `Child(index)`）
  - スロット（ノードを値に持つキー）: `slotNames`・`hasSlot(_:)`・`slot(_:)`（Compose は `Slot(name)`）
  - イベント: `hasEvent(_:)` と、アクション列を実行する `fire(_:)`（連打の扱いは組み込みのイベントと同じ）

## props の読み方

壊れた値でクラッシュさせないため、`props` は型ごとの読み方で読みます。無い・`null` は `nil`（`null`）で報告しません。読めない値は `invalidProp` を報告して `nil` を返すので、既定値で描いてください。

| 読み方 | 受け付ける値 |
| --- | --- |
| `string` | 文字列だけ |
| `text` | 文字列。数値・bool は文字にする |
| `number` | 数値（範囲を渡すと、その外は報告） |
| `integer` | 整数の値（`3.0` も可） |
| `bool` | `true` / `false` |
| `color` | `#RRGGBB` などの色、またはテーマの `@color/…` |
| `length` | 長さ、またはテーマの `@space/…`・`@radius/…` |
| `choice` | 渡した名前のどれか（`"small"`・`"large"` など） |
| `array` / `fields` | 配列 / オブジェクトをそのまま |
| `value` | どの値もそのまま |

- 文字列から数値への読み替えはしません（`"1"` は数値として読めません）。サーバの JSON で変えたいときは式（`toNumber`）で書きます。
- アプリ独自の確かめに通らなかったときは、`report(key, message)` で同じ場所に報告します。
- 読むたびに報告するので、ビューの本体で毎回読むより、値が変わったときに読むのがおすすめです。

## 注意

- `type` は正規化せず、コードポイントの並びで比べます。組み込みの `type`（`text` など）と同じ名前と、`@component/` で始まる名前（画面の中の部品。仕様 1.6 節）は使われません。将来組み込みが増えたときに重ならないよう、アプリの接頭辞（`myapp.rating` など）を付けるのがおすすめです。
- 登録の無い `type` は、何も描かずに `invalidNode` を報告します。古いアプリに新しい部品の JSON を配ったときは、`visible` と `env`（アプリの版など）で出し分けてください。

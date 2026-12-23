# 設計: 状態管理・アクション・データの流し込み

- ステータス: **合意済み（2026-11-17）**。スキーマ v1・式言語・Store のコアは実装済み（決まりの詳細は [`docs/spec/schema-v1.md`](../spec/schema-v1.md)）。アクションの実行・データソースはフェーズ 2 の実装 (#6, #15) で入れます。
- 関連 Issue: #1 スキーマ v1 / #6 アクション / #15 データバインディング / #16 画面 JSON の取得 / #7 カスタムコンポーネント / #19 解析・エラー報告 / #8 両実装の一致テスト / #18 パフォーマンス

## 1. なぜこれが JsonUI のキモなのか

JSON → View の「見た目の変換」は、コンポーネントを 1 つずつ足していけば素直に作れます。ライブラリの価値を決めるのは、次の 3 つをどう抽象化するかです。

1. **State**: 画面の中で変わる値（入力中のテキスト、選択中のタブ、カートの数）をどこに持ち、どう参照するか
2. **Data**: API で受け取った値をどう UI に流し込むか（ローディング・エラーも含めて）
3. **Action**: タップなどのイベントで何が起きるか、それをアプリ側の処理とどうつなぐか

ここを後から作り直すと、サーバが配信している JSON をすべて書き換えることになります。そのためフェーズ 2 の実装より前に、スキーマ v1 (#1) の段階で形を決めておきます。

### 設計の原則

| 原則 | 意味 |
| --- | --- |
| **ロジックはサーバ、配線はクライアント** | 業務ロジック（価格計算、権限判定）はサーバで済ませて値として送る。クライアントの式は「表示のための最小限の加工」に留める。 |
| **ネットワークはアプリのもの** | ライブラリ自身は HTTP を叩かない。取得処理・認証・リトライはアプリが注入する。例外は同梱の動画のプロバイダ（`JsonUIAVPlayerVideo`・`JsonUIMedia3Video`）で、アプリが渡したときだけ OS・Media3 のプレーヤーが URL から取得する。認証・キャッシュは差し替えの口（`asset`・`mediaSourceFactory`）で渡す。 |
| **宣言的・決定的** | 同じ JSON と同じ State なら iOS / Android で同じ結果になる。共有サンプル (#8) で検証できる仕様にする。 |
| **壊れても落ちない** | 未定義の参照・式エラー・未知のアクションはクラッシュさせず、既定値で描画しつつ報告フック (#19) に流す。 |
| **閉じた語彙 + 開いた拡張点** | 組み込みのアクション・関数は少数に絞り、足りないものは `custom` やアプリ登録の関数で補う。 |

## 2. 全体像

```
┌──────────────── Screen document (JSON) ────────────────┐
│  state:   初期 State           data:  データソース宣言   │
│  actions: 名前付きアクション     body:  ノードツリー       │
└──────────────────────────────────────────────────────────┘
            │ parse
            ▼
┌──────────── JsonUI runtime（画面ごとに 1 つ）────────────┐
│  Store ── 値のツリー (JsonValue)                          │
│    ├ state.*   画面 State（JSON から書き換え可）          │
│    ├ data.*    データソースの結果と読み込み状態            │
│    ├ env.*     アプリが渡す読み取り専用の値               │
│    └ (local)   item / index など、テンプレート内の一時スコープ │
│  Evaluator ── `${...}` の式を Store に対して評価            │
│  ActionDispatcher ── 組み込みアクション実行 / アプリへ委譲  │
└────────────────────────────────────────────────────────────┘
      ▲ 注入                        ▲ 注入
  DataFetcher（API 取得）     ActionHandler（custom・navigate 等）
```

## 3. 画面ドキュメントの構造

現在のスキーマはノード 1 つ（`type` / `props` / `children`）だけですが、State やデータソースを持たせるため、ルートを **画面ドキュメント** にすることを提案します（#1 への影響）。

```json
{
  "version": 1,
  "state": {
    "quantity": 1,
    "selectedTab": "detail",
    "form": { "email": "" }
  },
  "data": {
    "product": {
      "request": { "endpoint": "product", "params": { "id": "${env.route.productId}" } }
    }
  },
  "actions": {
    "addToCart": {
      "type": "request",
      "request": { "endpoint": "cart.add", "body": { "id": "${env.route.productId}", "qty": "${state.quantity}" } },
      "onSuccess": [
        { "type": "reload", "source": "cart" },
        { "type": "custom", "name": "showToast", "params": { "message": "カートに追加しました" } }
      ]
    }
  },
  "body": { "type": "column", "children": [ "..." ] }
}
```

- `body` だけを持つ最小形（`{"version":1,"body":{...}}`）も許可します。ノード単体の JSON（現行サンプル）は互換のため `body` として扱います。
- ノードには共通プロパティとして `id`、`visible`（式）、イベント（`onTap`, `onAppear`, `onChange` など）を追加します。

## 4. State のモデルとスコープ

### 4.1 スコープ

| 名前空間 | 持ち主 | JSON から書き換え | ライフタイム | 用途 |
| --- | --- | --- | --- | --- |
| `state` | 画面 | 可（`setState`） | 画面が表示されている間 | 入力値、選択状態、開閉、数量 |
| `data` | ランタイム | 不可（データソースだけが書く） | 画面と同じ | API の結果と読み込み状態 |
| `env` | アプリ（`now` だけはライブラリも入れる） | 不可 | アプリが更新するまで | ログイン状態、ロケール、画面パラメータ、カート件数、今の時刻など |
| ローカル | テンプレート | 不可 | その繰り返し要素の中だけ | `item`, `index`（#15 のリスト描画）。画面の部品（`components`）の中は `args` だけで、外のローカルは見えない |

- **値は JSON の値（null / bool / number / string / array / object）だけ**を持ちます。両プラットフォームで同じ表現にでき、比較やシリアライズが単純になるためです。Swift / Kotlin 側では `JsonValue` という共通の列挙型で表します。
- **画面をまたぐ共有 State は `env` 経由**にします。JSON から書ける「グローバル State」は持たせません。カート件数のような値はアプリの持ち物であり、JSON 側が書き換えるとアプリ側の真実と食い違うためです。JSON から更新したい場合は `custom` アクションでアプリに依頼し、アプリが `env` を更新します。
- ホストアプリ側での受け方は §4.4 にまとめます。
- ローカルスコープの名前が `state` などと衝突した場合は、内側（ローカル）を優先します。

### 4.2 書き換え

State の書き換えは `setState` アクションだけが行います（双方向バインディングの入力系コンポーネントも内部的には `setState` を発行します）。書き換えはメインスレッドで直列に適用し、1 つのアクション列の中の連続した書き換えは 1 回の再描画にまとめます。

```json
{ "type": "setState", "path": "quantity", "value": "${state.quantity + 1}" }
{ "type": "setState", "path": "form.email", "value": "" }
```

`path` は `state.` を省略したドット区切りのパスです（配列は `items.0.done`）。式ではなくパスにするのは、書き込み先を静的に検証できるようにするためです。

### 4.3 入力系コンポーネント（双方向バインディング）

```json
{ "type": "textField", "props": { "bind": "form.email", "placeholder": "メールアドレス" },
  "onChange": { "type": "setState", "path": "emailError", "value": null } }
```

`bind` は `state` 配下のパスです。入力のたびに Store が更新され、その後で `onChange` が走ります。検索ボックスのように重い処理をつなぐ場合のために、`onChange` には `debounceMs` を指定できるようにします。

### 4.4 ホストアプリでよくある「画面をまたぐ値」の受け方

ネイティブアプリでは、アプリ全体の Store を持たず、各画面が自分でデータを取得している構成がよくあります。その場合でも、実質的に画面をまたいで共有される値は次の 3 種類に整理できます。

| 種類 | 例 | よくある仕組み | JsonUI での受け方 |
| --- | --- | --- | --- |
| 永続化された値 | ログイン状態、カート ID、国・言語、未読数 | iOS: `UserDefaults` / `@AppStorage`、Android: DataStore など | `env`（アプリが値を渡し、変われば差し替え） |
| データ層のキャッシュ | カートの件数バッジ（別の画面で追加すると件数が更新される） | GraphQL クライアントの正規化キャッシュの購読など | データソースの「購読型」取得（§7.6） |
| アプリ全体の文脈 | テーマ、ログアウト処理、モーダル内かどうか | iOS: `Environment`、Android: `CompositionLocal` | テーマは #14、処理は `custom` アクション、文脈は `env` |

つまり「JSON から書けるグローバル State」がなくても、**(1) アプリの値を `env` で読めること** と **(2) アプリ側のキャッシュ更新がデータソースに伝わること** の 2 つがあれば足ります。

また、サーバ定義のブロックを並べる画面では、**ブロックごとに自分のデータを取得する**構成もよくあります。これに合わせ、データソースは画面のルートだけでなく任意のノードにも宣言できるようにします（§7.1）。

## 5. バインディング構文

### 5.1 `${...}`

文字列の値の中に `${式}` を書くと、その部分が評価されます（#15 の例と同じ記法です）。

| 書き方 | 結果の型 |
| --- | --- |
| `"${state.quantity}"`（文字列全体が 1 つの `${}`） | 式の値の型をそのまま保つ（number なら number） |
| `"残り ${data.product.value.stock} 点"`（埋め込み） | 文字列。`null` は空文字として連結 |
| `"$${literal}"` | エスケープ。文字列 `${literal}` になる |

- **どのプロパティでも式を書ける**ようにします。プロパティ側に「式を受け付けるか」のフラグは持たせません。その代わり、評価結果がプロパティの型に合わない場合は既定値にフォールバックし、報告します。
- パース時に式を構文解析して AST にしておき、描画のたびに文字列を解析し直さないようにします。

### 5.2 なぜ DivKit の `@{}` のような独自ブロックにしないか

DivKit は `@{}` の中に関数・型変換・配列操作まで持つ大きな式言語を実装しています。表現力は高い反面、仕様が大きく、両プラットフォームで挙動を完全に一致させるコストも高くなります。JsonUI では記法は似せつつ、**言語は意図的に小さく**します（次章）。

## 6. 式言語のスコープ

### 6.1 入れるもの

| 分類 | 内容 |
| --- | --- |
| リテラル | `null`, `true`, `false`, 数値, `'文字列'` |
| 参照 | `state.a.b`, `data.x.value.items[0]`, `item.title`, `env.locale` |
| 演算子 | `+ - * / %`, `== != < <= > >=`, `&& \|\| !`, 三項 `a ? b : c`, null 合体 `a ?? b` |
| 関数呼び出し | 組み込みの純粋関数（下表）と、アプリが登録する純粋関数 |

組み込み関数の候補（最小限から始めます）:

| 関数 | 例 |
| --- | --- |
| `length(x)` / `isEmpty(x)` | 文字列・配列・オブジェクト |
| `formatNumber(n, 桁)`・`formatCurrency(n, 通貨)` | `formatCurrency(1200, 'JPY')` → `"¥1,200"`。端末のロケールに従わず、`ja`・`en` の書き方に決めて両プラットフォームでそろえる（仕様 5.4 節） |
| `formatDate(値, 書式, 言語, 時差)` | `formatDate(item.createdAt, 'M/d(E) H:mm', env.locale, env.timeZone)` → `"11/23(月) 19:00"`。書式は Unicode の日付の書式の一部、時差は `±HH:MM` の決まった値（仕様 5.4 節） |
| `lowercase` / `uppercase` / `trim` | 文字列 |
| `contains(arr_or_str, x)` | 配列・文字列 |
| `t(key, args)` | アプリの文言辞書の参照（仕様 16 節） |

### 6.2 入れないもの

- 変数宣言・代入・ループ・ラムダ・ユーザー定義関数（チューリング完全にしない）
- 暗黙の型変換（`'1' == 1` は `false`。数値の整数/小数の違いだけは同一視）
- 日付・正規表現などの組み込み型（必要ならアプリ登録の関数で）

### 6.3 評価ルール

- 存在しないパス、型の合わない演算は **`null`** になります。例外は投げません。
- `null` を含む算術は `null`、比較は `==`/`!=` 以外は `false`。
- 文字列への埋め込みでは `null` は空文字、数値は「ロケール非依存の最短表現」（`1.0` ではなく `1`）。整形したい場合は `formatNumber` を使います。
- 評価ステップ数に上限を設け、超えたら `null` を返して報告します（悪意のある巨大な式への防御）。
- 仕様の正しさは `schema/samples/expressions/` に「式・入力 State・期待値」の表を置き、Swift / Kotlin 両方のテストで同じ表を検証します（#8）。

## 7. データソース

### 7.1 宣言

画面ドキュメントの `data` に、名前付きでデータソースを宣言します。**ライブラリは HTTP を知りません。** `request` の中身はアプリの `DataFetcher` にそのまま渡され、アプリが自分の API クライアント（認証・共通ヘッダ・リトライ込み）で解決します。

```json
"data": {
  "product": {
    "request": { "endpoint": "product", "params": { "id": "${env.route.productId}" } },
    "load": "onAppear"
  },
  "reviews": {
    "request": { "endpoint": "reviews", "params": { "id": "${env.route.productId}", "sort": "${state.reviewSort}" } },
    "load": "onAppear",
    "reloadOn": ["state.reviewSort"]
  },
  "recommend": {
    "initial": { "items": [] },
    "request": { "endpoint": "recommend" },
    "load": "manual"
  }
}
```

| キー | 意味 |
| --- | --- |
| `request` | アプリに渡す不透明なリクエスト記述。中の文字列は式として評価してから渡す。`endpoint` は URL でも論理名でもよい（アプリが解釈） |
| `load` | `onAppear`（既定）/ `manual`（`reload` アクションで初めて読む） |
| `reloadOn` | 依存する State のパス。変わったら再取得（直前のリクエストはキャンセル） |
| `initial` | 取得前の `value`。サーバが画面 JSON に初期データを埋め込む場合にも使う |
| `paging` | ページ送り（`items`・`cursor`・`hasMore` のパス）。続きのページを `loadMore` で取り、項目を前の値の後ろに足す（仕様 11.2 節） |

- `data` は任意のノードにも書けます。そのノードの子孫からだけ参照でき、ノードが表示されたときに読み込みます（ブロックのような部品が自分のデータを持つケース）。名前が衝突した場合は内側が優先です。
- `request` の中で取得先の API を区別したい場合（例: 自前の API と外部サービスの API を併用している）は、`{"api": "catalog", "operation": "ProductList", ...}` のように書き、アプリの Fetcher が振り分けます。ライブラリはこの中身を解釈しません。

### 7.2 読み込み状態の表現

各データソースは Store の `data.<名前>` に次の形で公開されます。

```json
{ "status": "idle | loading | success | error", "value": <JSON>, "error": { "code": "...", "message": "..." } }
```

- 再取得中も直前の `value` は残します（stale-while-revalidate。画面がちらつかない）。
- `paging` を書いたデータソースだけ、`loadingMore`（続きを取得中）・`hasMore`（続きがある）・`moreError`（続きの最後の失敗）も出します。続きの失敗では `status`・`value`・`error` は変えません。
- `paging` は 1 回きりの取得を前提にします。値を流している途中の購読（7.6 節）の間は、続きを読みません。
- `error` の中身はアプリの `DataFetcher` が決めます。

### 7.3 ローディング・エラーの描画

式で `status` を見て `visible` を切り替えることもできますが、頻出なので専用ノード `async` を用意します。

```json
{
  "type": "async",
  "source": "product",
  "loading": { "type": "skeleton", "props": { "lines": 3 } },
  "error":   { "type": "column", "children": [
    { "type": "text", "props": { "text": "読み込みに失敗しました" } },
    { "type": "button", "props": { "title": "再試行" }, "onTap": { "type": "reload", "source": "product" } }
  ]},
  "content": { "type": "text", "props": { "text": "${data.product.value.name}" } }
}
```

`loading` / `error` を省略した場合は、アプリが登録した既定のプレースホルダを使います（#16 の「アプリ側でカスタマイズ可能」と同じ仕組み）。

### 7.4 アプリからの値の流し込み（push 型）

API 以外にも、アプリがすでに持っている値（ログインユーザー、カート件数、WebSocket の更新）を流したい場面があります。これは `env` で受けます。アプリは `env` の値を差し替えるだけで、それを参照しているノードが再描画されます。

### 7.5 画面 JSON 自体の取得との関係

画面 JSON の取得・キャッシュ (#16) は、このデータソースの一段外側にあります。#16 の「レイアウトとデータを同じレスポンスで返す」ケースは `initial` で、「レイアウトはキャッシュ、データは毎回取得」のケースは `request` で表せるので、両方に対応できます。

### 7.6 購読型のデータソース（キャッシュ更新の反映）

カートの件数バッジのように、別の画面での更新（カートに追加）を、アプリ側のキャッシュ（GraphQL クライアントの正規化キャッシュなど）経由で反映したい場合があります。そのため `DataFetcher` は 1 回きりの取得だけでなく、**値の列（Swift: `AsyncSequence`、Kotlin: `Flow`）を返せる**ようにします。

- 1 回きりで十分なアプリは `fetch` だけを書けばよい（`values` の既定の実装は「購読しない」を返す）
- キャッシュを購読できるクライアントを使うアプリは、キャッシュが更新されるたびに新しい値を流す
- ライブラリは受け取るたびに `data.<名前>.value` を更新して再描画する。データソースのノードが消えたら購読を止める

これにより、JsonUI 側に「画面をまたぐ State」を持たなくても、アプリのキャッシュを真実として画面同士の整合が取れます。

## 8. アクション

### 8.1 イベント

ノードの `on*` プロパティにアクション（または配列）を書きます。

| イベント | 発生タイミング |
| --- | --- |
| `onTap` | タップ |
| `onAppear` / `onDisappear` | ノードが表示された・消えた（impression 計測 #19 にも使う） |
| `onChange` | 入力系コンポーネントの値が変わった |
| `onSubmit` | キーボードの確定 |
| `onRefresh` | プルリフレッシュ（スクロール系のノード） |
| `onEndReached` | 一覧（`list`・`grid`）の末尾に近づいた（ふつうは `loadMore` を書く） |

### 8.2 組み込みアクション

| `type` | 内容 | 主なパラメータ |
| --- | --- | --- |
| `setState` | State を書き換える | `path`, `value` |
| `reload` | データソースを再取得 | `source` |
| `loadMore` | `paging` を書いたデータソースの続きのページを取得して足す | `source` |
| `scrollTo` | 画面の中の、`id` で指した並び（`scroll`・`list`・`grid`）を先頭・末尾・`key` の子や項目へ動かす（ライブラリの画面が受け持つ。アプリのハンドラには渡さない） | `target`, `to`（`top` / `bottom`）か `key`, `animated` |
| `request` | 書き込み系のリクエスト（POST 等）をアプリの Fetcher に送る | `request`, `onSuccess`, `onFailure` |
| `navigate` | 画面遷移をアプリに依頼 | `route`（論理名）, `params`, `presentation`（`push` / `modal` / `sheet` / `root`）, `detents`（`sheet` の高さ） |
| `openURL` | 外部 URL / ディープリンクを開く | `url` |
| `back` | 前の画面に戻る | なし |
| `track` | 解析イベント（#19） | `name`, `params` |
| `call` | 名前付きアクションを呼ぶ | `name`, `args` |
| `if` | 条件分岐 | `condition`, `then`, `else` |
| `custom` | アプリ登録のハンドラに委譲 | `name`, `params` |
| `alert` | ダイアログか下から出る選択肢を出し、選ばれたボタンのアクションを実行（仕様 9 節） | `title`, `message`, `buttons`, `style` |
| `toast` | 短いお知らせを出すようアプリに依頼 | `message` |
| `share` | 文と URL を共有シートで出す（アプリが処理しなければ画面が OS の標準で出す） | `text`・`url` |
| `copy` | 文をクリップボードに入れる（同上） | `text` |
| `haptic` | 触覚の反応（同上） | `style` |
| `openSettings` | OS のこのアプリの設定画面を開く（同上） | — |
| `requestReview` | OS のレビュー依頼を出す（iOS は同上。Android はストアのライブラリが要るのでアプリが処理する） | — |

- `navigate` / `openURL` / `back` も **最終的にはアプリのハンドラが実行**します。ライブラリは「既定の実装」を持ちますが、アプリが上書きできます（ルーティングはアプリごとに違うため）。
- 未知の `type` は、まずアプリのハンドラに `custom` と同じ形で渡し、アプリも処理しなければ何もせず報告します。これにより、古いアプリに新しいアクションが届いても落ちません。

### 8.3 合成

- **配列 = 順番に実行**。前のアクションが非同期（`request` 等）なら、完了を待ってから次へ進みます。
- **失敗したらそこで止まる**。`request` の失敗時は `onFailure` があればそれを実行し、配列の残りは実行しません。
- `onSuccess` / `onFailure` の中では、結果を `result` という一時スコープで参照できます（`"${result.orderId}"`、`"${result.error.message}"`）。
- **`finally` は必ず実行**。アクション列を `{"do": [...], "finally": [...]}` の形で書くと、`do` が成功しても途中で失敗しても `finally` を実行します。
- `call` で名前付きアクションを呼ぶとき、`args` は呼び出し先で `args` スコープとして参照できます。同じ処理をボタンごとに重複して書かずに済みます。

```json
"onTap": {
  "do": [
    { "type": "setState", "path": "submitting", "value": true },
    { "type": "request",
      "request": { "endpoint": "order.create", "body": { "items": "${state.cart}" } },
      "onSuccess": [
        { "type": "track", "name": "order_completed", "params": { "id": "${result.orderId}" } },
        { "type": "navigate", "route": "orderComplete", "params": { "id": "${result.orderId}" } }
      ],
      "onFailure": [
        { "type": "setState", "path": "errorMessage", "value": "${result.error.message}" }
      ] }
  ],
  "finally": [
    { "type": "setState", "path": "submitting", "value": false }
  ]
}
```

イベントには、アクション 1 つ・アクションの配列・`do` / `finally` のオブジェクトのどれでも書けます。

### 8.4 並行実行とキャンセル

- 同じノードのイベントが連打された場合、前のアクション列が終わるまで次を無視するか（既定）、キャンセルして新しい方を走らせるかを `concurrency: "drop" | "replace"` で選べるようにします。この判定はコアに置き、SwiftUI / Compose はそれを呼ぶだけにします（#33）。
- 画面が閉じたら、実行中のアクション列と取得中のデータソースはキャンセルします（Swift: `Task` のキャンセル、Kotlin: 画面スコープの `CoroutineScope`）。

## 9. アプリ側の拡張ポイント

両プラットフォームで **名前と責務を揃えます**。以下はシグネチャのスケッチで、確定版ではありません。

実装（`JsonUIActionHandler` / `JsonUIDataFetcher` / `JsonUIActionRunner`）では、`context` は渡していません。画面ごとの情報はアプリがハンドラを作るときに持たせられるためで、必要になったら別の型で足します。実行の決まりは [`docs/spec/schema-v1.md`](../spec/schema-v1.md) の 9 節です。

### 9.1 Swift

```swift
/// JSON の値。Store・式・データソースの共通表現。
public enum JsonValue: Sendable, Hashable {
    case null, bool(Bool), number(Double), string(String)
    case array([JsonValue]), object([String: JsonValue])
}

/// データソースの取得をアプリが実装する。
public protocol JsonUIDataFetcher: Sendable {
    /// 1 回きりの取得。
    func fetch(_ request: JsonValue, context: JsonUIContext) async throws -> JsonValue
    /// 購読型の取得（§7.6）。既定実装は nil を返し、データソースは fetch を 1 回呼ぶ。
    func values(_ request: JsonValue, context: JsonUIContext) -> AsyncThrowingStream<JsonValue, Error>?
}

/// アクションの結果。
public enum JsonUIActionResult: Sendable {
    case handled(JsonValue = .null)     // result スコープに入る値
    case failed(JsonUIError)
    case notHandled                     // ライブラリの既定実装 or 報告へ
}

/// navigate / openURL / custom などをアプリが実装する。
public protocol JsonUIActionHandler: Sendable {
    @MainActor
    func handle(_ action: JsonUIAction, context: JsonUIContext) async -> JsonUIActionResult
}

/// 式から呼べる純粋関数を登録する。
public struct JsonUIFunction: Sendable {
    public init(_ name: String, _ body: @Sendable ([JsonValue]) -> JsonValue)
}

/// 描画のエントリポイント。
public struct JsonUIView: View {
    public init(document: JsonUIDocument, env: JsonValue = .object([:]))
}

// アプリ側の設定（SwiftUI の Environment で渡す）
ContentView()
    .jsonUIDataFetcher(MyFetcher(api: apiClient))
    .jsonUIActionHandler(MyActionHandler(router: router))
    .jsonUIStrings(JsonUIStrings { key in Bundle.main.localizedString(forKey: key, value: nil, table: nil) })
    .jsonUIFunctions([.init("formatPoint") { args in ... }])
    .jsonUIIssueReporter { issue in Logger.report(issue) }   // #19
    .jsonUITheme(theme)
    .jsonUIImageProvider { image in AnyView(MyImage(image)) }  // 画像の取得はアプリ
    .jsonUIVideoProvider { state in AnyView(JsonUIAVPlayerVideo(state: state)) }  // 動画の再生はアプリ（同梱の AVPlayer も使える）
```

実装（#4・#85）の名前: `jsonUIDataFetcher`・`jsonUIActionHandler`・`jsonUIStrings`・`jsonUIIssueReporter`・`jsonUIFunctions`・`jsonUITheme`・`jsonUIImageProvider`・`jsonUIVideoProvider`・`jsonUIAsyncPlaceholder`。Compose（#5）の `JsonUIConfiguration` の引数も同じ名前（`dataFetcher`・`actionHandler`・`strings`・`issueReporter`・`functions`・`theme`・`imageProvider`・`videoProvider`・`asyncPlaceholder`）にそろえる。

### 9.2 Kotlin

```kotlin
// jsonui-core（Android / Compose 非依存）
sealed interface JsonValue {
    data object Null : JsonValue
    data class Bool(val value: Boolean) : JsonValue
    data class Number(val value: Double) : JsonValue
    data class Str(val value: String) : JsonValue
    data class Array(val items: List<JsonValue>) : JsonValue
    data class Object(val fields: Map<String, JsonValue>) : JsonValue
}

interface JsonUIDataFetcher {
    /** 1 回きりの取得。 */
    suspend fun fetch(request: JsonValue, context: JsonUIContext): JsonValue
    /** 購読型の取得（§7.6）。既定実装は fetch の結果を 1 つ流して終わる。 */
    fun watch(request: JsonValue, context: JsonUIContext): Flow<JsonValue> = flow { emit(fetch(request, context)) }
}

sealed interface JsonUIActionResult {
    data class Handled(val result: JsonValue = JsonValue.Null) : JsonUIActionResult
    data class Failed(val error: JsonUIError) : JsonUIActionResult
    data object NotHandled : JsonUIActionResult
}

fun interface JsonUIActionHandler {
    suspend fun handle(action: JsonUIAction, context: JsonUIContext): JsonUIActionResult
}

class JsonUIFunction(val name: String, val body: (List<JsonValue>) -> JsonValue)

// jsonui-compose
@Composable
fun JsonUIView(document: JsonUIDocument, modifier: Modifier = Modifier, env: JsonValue = JsonValue.Object(emptyMap()))

// アプリ側の設定（CompositionLocal で渡す）
JsonUIConfiguration(
    dataFetcher = remember(apiClient) { MyFetcher(apiClient) },
    actionHandler = MyActionHandler(navController),
    strings = remember { JsonUIStrings { key -> stringsOf(context)[key] } },
    functions = listOf(JsonUIFunction("formatPoint") { args -> ... }),
    issueReporter = { issue -> Logger.report(issue) },
    theme = theme,
    imageProvider = { image -> MyImage(image) },   // @Composable (JsonUIComponent.Image) -> Unit
    videoProvider = { state -> JsonUIMedia3Video(state) },   // @Composable (JsonUIVideoState) -> Unit。jsonui-compose-video
    asyncPlaceholder = { phase, retry -> MyPlaceholder(phase, retry) },   // @Composable (JsonUIAsyncPhase, () -> Unit) -> Unit。loading / error だけ
) {
    JsonUIView(document)
}
```

### 9.3 `JsonUIAction` の形

組み込みアクションは型付き（Swift の enum、Kotlin の sealed class）でパースし、`custom` と未知のアクションは `name` + `params: JsonValue` で渡します。アプリ側は `switch` / `when` で自分の関心のあるものだけ処理し、それ以外は `notHandled` を返します。

## 10. SwiftUI / Compose との統合

### 10.1 共通の考え方

- **Store・式評価・アクション実行はプラットフォーム非依存のコアに置きます。** Kotlin は `jsonui-core`、Swift は SwiftUI 非依存のターゲット `JsonUICore` です。共有サンプルのテストはここに対して実行します。
- UI 層は「Store の変化を購読して再描画する」アダプタだけを持ちます。
- 画面のタイトルとバーのボタン（仕様 1.4 節）は、コアが評価した `JsonUINavigationBar` を各 OS の標準のバーに出します。SwiftUI は画面の中から `navigationTitle`・`toolbar` で出せるので `JsonUIView` が自分に付け、Compose は同じ仕組みが無いので `JsonUINavigationBarState`（`CompositionLocal` で渡す入れ物）に書き込み、外のバーが読みます。どちらもボタンの `onTap` は画面のモデルで実行します。Android の標準の見た目（Material 3 のバー、ライブラリ標準の画面の履歴と遷移）は別のモジュール（`jsonui-compose-navigation`）にまとめ、`jsonui-compose` を Material に依存させません。自前のデザインシステムでバーを描くアプリは `jsonui-compose` だけを入れ、`JsonUINavigationBarState` を読みます。
- ライブラリ標準の画面の遷移（仕様 1.5 節）は、履歴の規則（積む・モーダル・入れ替え・戻る・閉じる・左上のボタン・上限）をコアの `JsonUINavigationStack` に置き、iOS の `JsonUINavigationHost`（`NavigationStack` とシート）と Compose の `JsonUINavigationHost`（Navigation 3）は、その履歴を描いて OS の戻る操作を履歴に返す配管だけにします。使うかどうかはアプリが選び、使わなければ従来どおり `navigate`・`back` はアプリのハンドラに届きます。
- 各ノードの式は依存するパス（`state.quantity` など）をパース時に抽出しておけるので、**変わったパスに依存するノードだけを再評価**する細かい購読が可能です。まず画面単位の再描画で作り、大きな画面でスクロールの様子・絞り込みを書くたびに全体を評価し直してカクついたので、`state` のすぐ下のキーの単位で、変わったキーを読むノードだけを描き直すようにしました（仕様 2.2 節。`env.now` は 5.4 節）。画面の `data` も、取得のたび・`append` の流し込みのたびに画面全体を評価し直さないよう、データソースの名前の単位で同じように描き直します。アプリが渡す `env` も、すぐ下のキーの単位で同じように描き直します。

### 10.2 SwiftUI

**決定（2026-11-17）: iOS 16 対応とし、後で Observation に移行しやすい形にする。** iOS 16 を対象に残しているアプリや、`ObservableObject` ベースで書かれているアプリにもそのまま組み込めるようにするためです。

- **公開 API を Combine / Observation に依存させない。** Store の公開面は次の 3 つだけにします。
  ```swift
  @MainActor
  public final class JsonUIStore {
      public func value(at path: JsonPath) -> JsonValue           // 読む
      public func values(at path: JsonPath) -> AsyncStream<JsonValue>  // 購読する
      public func set(_ value: JsonValue, at path: JsonPath) throws // 書く（setState が使う。state 以外は readOnly）
  }
  ```
  このほか、アプリが `env` を差し替える `updateEnv(_:)` と、レンダラが式を評価するための `scope(functions:)`（その時点の値の読み取り専用のスコープ）を公開しています。どちらも Combine / Observation には依存しません。
  `@Published` のプロパティや `ObservableObject` 準拠を公開せず、アプリやカスタムコンポーネント (#7) からは常にこの API を通します。
- **再描画の仕組みは内部の 1 層に閉じ込める。** iOS 16 では、パスごとの小さな「セル」を内部の `ObservableObject` として持ち、ノードの View はそのノードの式が依存するパスのセルだけを `@ObservedObject` で購読します。
- **移行の手順（iOS 17 以上に上げるとき）。** セルを `@Observable` に置き換え、View 側の購読を「読むだけ」に変えます。公開 API とコア（式評価・アクション実行）は変わらないので、変更は SwiftUI アダプタの内部に限られます（目安は数日）。
- 両方の実装を併存させる必要が出た場合も、`if #available(iOS 17, *)` でアダプタを切り替えるだけで済む構造にします。
- 非同期のアクション・データ取得は `Task` で走らせます。Store の購読は画面が見えている間だけ張り（`onAppear` / `onDisappear`）、実行中のアクション列は、上に別の画面を押した・タブを切り替えたなどで隠れただけでは止めず、画面（`JsonUIView` が持つモデル）が破棄されたときに取り消します（#4 で決定）。Store の書き換えは `@MainActor` で行います。
- 描画中に出た報告（読めない props・式のエラー）は、同じものを画面ごとに 1 回にまとめ、描画の外で報告先に流します（描き直しのたびに重ねない。描画中にアプリの状態を書き換えさせない）。

### 10.3 Jetpack Compose

- コアの Store は `values(path): Flow<JsonValue>`（内部は `StateFlow`）で変化を公開し、Compose 側で `collectAsState()` します。コアを Compose ランタイムに依存させないためです。
- 細かい購読をする段階では、Compose 側でパスごとに `derivedStateOf` を作るか、Store を Compose の Snapshot State（`mutableStateOf`）で実装した Compose 専用アダプタを用意します。
- 非同期処理は画面のモデルのスコープ（画面の履歴の `ViewModel` の子。必ず次の順番で走る `Dispatchers.Main`）で実行し、`JsonValue` を `@Immutable` として扱って再コンポーズを抑えます。
- SwiftUI と同じく、`state`・画面の `data`・ノードの `data`・`env` の変化では変わったキー（データソースの名前）を読むノードだけを描き直します（仕様 2.2 節。値がオブジェクトでなくなったときだけ、内部のモデルが `revision` を進めて画面単位で描き直す）。Store の購読は `JsonUIView` がコンポジションにある間だけ張ります。画面のモデル（`state` と実行中のアクション列）は画面の履歴（`LocalViewModelStoreOwner` の `ViewModel`。Navigation Compose なら `NavBackStackEntry`）に置き、上に画面を積んでも残します（iOS の `@StateObject` とそろえる。#63）。列を取り消すのは、別の内容のドキュメントに替わったとき、保存されずにコンポジションから外れたとき（`if` で消した・リストの項目が消えた。iOS でビューが階層から外れたのと同じ）、持ち主が破棄されたときです。列はいつも今のアプリのハンドラを呼びます（回転の後に前の画面のハンドラを呼ばない）。ライブラリは Navigation に依存せず、`ViewModelStoreOwner` だけを見ます。持ち主が無いとき（プレビューなど）は、コンポジションから外れたときに取り消します。描画中の報告は SwiftUI と同じく、同じものを画面ごとに 1 回にまとめ、描画の外で流します。
- `JsonUIConfiguration` を入れ子にしたときは、渡さなかった設定を外側から引き継ぎます（SwiftUI の Environment と同じ）。
- プロセス再生成のときは `state` を `rememberSaveable` と同じ保存先（`SaveableStateRegistry`）から復元します（回転では `ViewModel` ごと残る。§12。仕様 2.1 節）。

## 11. 他の SDUI との比較

ロジックをどこまでクライアントに持たせるかで、おおまかに 3 つに分かれます。

| ライブラリ | State | データの流し込み | アクション | 式言語 |
| --- | --- | --- | --- | --- |
| **DivKit** (Yandex) | 変数（グローバル / ローカル）、トリガーで変数変化に反応 | 変数・テンプレート。取得は主にアプリ側 | URL 形式（`div-action://set_variable?...`）に加え、`typed` で型付きアクションも書ける | `@{}`。関数・型が多い大きな言語 |
| **Airbnb Ghost Platform** | セクション単位。クライアントに汎用 State はほぼ持たない | サーバ（GraphQL）がデータ込みの UI を返す | 型付きの Action をクライアントのハンドラが処理 | なし（サーバで計算） |
| **Flutter Remote Flutter Widgets (rfw)** | アプリが渡す `DynamicContent` | アプリが値を流し込む | イベント名と引数をアプリに通知するだけ | なし（参照のみ） |
| **Nubank Beagle / Nimbus**（開発停止） | Context（`@{}` で参照） | `sendRequest` アクションで取得して Context に書く | 型付き（`setContext`, `sendRequest`, `navigate` 等） | 小さめの演算子 + 関数 |
| **JsonUI（本提案）** | `state` / `data` / `env` / ローカルの 4 スコープ | 宣言的データソース + アプリ注入の Fetcher | 型付き + 合成（配列・`call`・`if`）+ `custom` | `${}`。小さく固定 + アプリ登録の純粋関数 |

JsonUI の立ち位置は「Ghost Platform / rfw よりクライアントで完結できることを増やし（フォーム入力、タブ切替、楽観的な表示更新を往復なしで）、DivKit より言語を小さく保つ」中間です。Beagle の Context と `sendRequest` に近い設計ですが、取得を「アクション」ではなく「宣言的なデータソース」にして、ローディング・エラー・再取得をランタイムが一律に扱えるようにしている点が違います。

## 12. 決定事項（2026-11-17）

レビューで次のとおり決めました。

1. **iOS の最低バージョン**: iOS 16 対応。Store の公開 API を閉じて、後で Observation に移行しやすい形にする（§10.2）。
2. **`env` の予約キー**: `env.route`（画面パラメータ）と `env.locale`、`env.now`（今の時刻。画面の式が読み、アプリが入れていなければライブラリが入れて 1 秒ごとに進める。仕様 5.4 節。#211 で追加）だけを予約し、それ以外はアプリが自由に使う。
3. **JSON から書けるグローバル State**: 持たない。画面をまたぐ値はアプリの持ち物として扱い（§4.4）、`env` と購読型データソース（§7.6）で受ける。
4. **エラー時の後処理**: アクション列に `finally` を用意し、成功・失敗にかかわらず実行する（§8.3）。
5. **State の保存と復元**: 画面回転・プロセス再生成のときだけ `state` を復元する（iOS は `SceneStorage` 相当、Android は `rememberSaveable` 相当）。アプリの再起動では初期値に戻す。サーバが画面を変えた（文書の初めの `state` が違う）ときは戻さない。iOS はアプリが `restorationID` を渡した画面だけ（仕様 2.1 節。#78）。
6. **データソースのキャッシュ**: アプリの Fetcher の責務とする（アプリがすでに持っている GraphQL などのキャッシュを活かすため）。ライブラリ側で追加のキャッシュを持つかは #16 で判断する。
7. **組み込み関数の初期セット**: §6.1 の関数から始め、足りないものはアプリ登録の関数で補う。整形の関数（`formatNumber`・`formatCurrency`・`formatDate`）は端末の設定を読まない決まった書き方にし、共有サンプル（#8）で両プラットフォームの結果を検証する。
8. **フォームの入力チェック**: 当面は式と `setState` で書く。よく使う形が見えてから専用の `validate` を検討する。
9. **楽観的更新**: 組み込みでは支援しない。先に `setState` で表示を変え、`onFailure` で元に戻す書き方で対応する。

## 13. 段階的な導入（案）

| 段階 | 内容 | 関連 |
| --- | --- | --- |
| スキーマ v1 | 画面ドキュメントのルート構造、`${}` 記法、`on*` イベント、アクションの形をスキーマに入れる（中身の実装はまだでよい） | #1 |
| 2a | Store・式評価のコアと共有テスト（`schema/samples/expressions/`） | #2, #3, #8, #15 |
| 2b | `setState` / `if` / `call` / `custom` / `navigate` / `openURL` と入力系コンポーネント | #6 |
| 2c | データソースと `async` ノード、`request` / `reload` | #15, #16 |
| 3 | `track`・エラー報告、細かい購読による再描画の最適化 | #18, #19 |

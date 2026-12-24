# 仕様: 画面ドキュメントのユニットテスト

画面ドキュメント（1 節）を描かずに、コアの Store・アクションの実行（9 節）・式の評価（5 節）だけで「操作 → 状態・アクション・表示」を確かめるテストの書式と、実行器 `SduiScreenTest`（Kotlin はコアの `io.github.flockstead.sdui.core.testing`、Swift は `SduiNativeCore` の `SduiScreenTest`）の決まり。アプリを出し直さずに画面 JSON を足す・変えるとき、実機で触らずに振る舞いを確かめるためのもの。

- 実行器はレンダラを使わない。アプリのハンドラと取得は、テストに書いた返事を返す偽物に置き換える（ネットワークに出ない）。
- 両実装は同じテストで同じ失敗を返す。表は `schema/samples/screen-tests/`（生成は `schema/tools/gen_screen_tests.py`）。失敗は手順の番号・確かめ・先で比べ、文言は比べない。

## 書式

テスト 1 つは次のオブジェクト。画面の JSON の隣に置くファイルでは `{"screen": "<画面の名前>", "tests": [テスト…]}` の形で並べる。

```json
{
  "name": "売り切れなら通知のボタンを出す",
  "given": {
    "state": { "qty": 1 },
    "data": { "product": { "status": "success", "value": { "stock": "sold_out" } } },
    "env": { "locale": "ja" },
    "actions": { "custom:subscribeRestock": { "handled": null } },
    "fetch": [{ "ok": { "id": 1 } }]
  },
  "steps": [
    { "expect": { "visible": ["notify-button"], "hidden": ["add-to-cart"] } },
    { "tap": "notify-button" },
    { "expect": { "state": { "notified": true }, "actions": [{ "type": "custom", "name": "subscribeRestock" }] } }
  ]
}
```

### `given`（はじめの様子）

| キー | 意味 |
| --- | --- |
| `state` | 画面の `state` に重ねる値（オブジェクトどうしは入れ子ごとに重ね、ほか（`null` を含む）は置き換える） |
| `data` | データソースの名前 → 値（`{"status": "success", "value": …}` など、`data.<名前>` で読める形そのまま）。取得は走らせない。画面の `data` に書いたデータソースは、読み込む前の値（`status: idle`）から始め、ここに書いたもので置き換える |
| `env` | `env` の値（オブジェクト） |
| `actions` | アプリに渡るアクションへの返事。キーは `custom:<name>` か、ほかのアクションの `type`（`navigate`・`toast`・`reload`・`loadMore` など）。値は `{"handled": 値}`（成功）か `{"failed": 文言, "data"?: 値}`（失敗）。値を配列で書くと、そのキーのアクションが来るたびに順に使い、尽きたら書かなかったときと同じ（確認の窓の後に失敗の窓が出るような、同じ種類のアクションに別の答えを返す手順に使う）。書かないアクションは `handled: null` の成功、`alert` だけは処理しない（`actionNotHandled`） |
| `fetch` | `request` アクションの取得への返事を順に（`{"ok": 値}` か `{"fail": 文言, "data"?: 値}`）。尽きたら失敗 |

### `steps`（手順）

テストのキーは `name`・`given`・`steps` だけ、`given` のキーは上の 5 つだけで、型が違う・知らないキーがあれば手順 -1 の失敗にして手順を走らせない。手順はオブジェクトで、次のキーのどれか 1 つだけを持つ（2 つ以上・0 個・知らないキーは手順の失敗）。

| 手順 | 意味 |
| --- | --- |
| `{"tap": id}` | `id` のノードの `onTap` を実行し、終わるまで待つ |
| `{"event": {"id": id, "name": イベント}}` | `id` のノードの任意のイベント（`onAppear` など）を実行する |
| `{"input": {"id": id, "value": 値}}` | 入力部品に値を入れたのと同じ: 評価した `props.bind` の先に値をそのまま書き、`onChange` を実行する。書けないパスなら書かずに `invalidProp` を報告する。描画で入らない値は手順の失敗、今の表示と同じ値は何もしない（下の「入らない値」）。選べない日は：`calendar` の `"YYYY-MM-DD"` が押せない日（`min`〜`max` の外・`disabledDates`）、範囲の `calendar` の `{start, end}` のどちらかが押せない日・終わりが始まりより前・間に `disabledDates` がある、`datePicker` の `"YYYY-MM-DD"` が日付を選ぶ部品で選べる範囲（`min`〜`max` を 1582-10-15〜9999-12-31 に収めたもの）の外（日付として読めない値はそのまま書く） |
| `{"swipe": {"id": id, "direction": "left" か "right"}}` | `swipeCards`（14.4 節）のいちばん上のカードを払い切ったのと同じ: いちばん上の番号を `bind` の値から 14.4 節の決まりで決め（整数でない値は `invalidProp` を報告して 0）、`bind` が無ければ実行器の中で持つ番号（ノードと項目の番号ごと、0 から）を使う。<br>・次の番号を `bind`（か実行器の中）に書いてから、払ったカードの `item`・`index` で `onSwipeLeft` / `onSwipeRight` を実行する（無ければ何もしない）。<br>・残りのカードが無い・`swipeCards` でない・`direction` が違うときは手順の失敗。<br>・`bind` が読めないパスなら `invalidProp` を報告して、`bind` が無いときと同じく実行器の中の番号で払う（レンダラと同じ）。<br>・`bind` に書けない（途中が配列・文字列など）なら `invalidProp` を報告し、払わなかったことにする（アクションを実行しない） |
| `{"menu": {"id": id, "item": 番号}}` | `button`・`icon` の `menu`（13 節）を開いて、`item` 番目（0 から。読めない項目を読み飛ばして詰めた番号）の項目を選んだのと同じ: その項目の `onTap` を、ノードと同じスコープ（項目の中なら `item`・`index`）で実行する。`menu` が無い・番号の項目が無い・`item` が 0 以上の整数でないときは手順の失敗 |
| `{"swipeAction": {"id": id, "side": "leading" か "trailing", "item": 番号}}` | 一覧の行を払って出したボタン（14.1 節の `swipeActions`）の `side` 側の `item` 番目（読めないボタンを読み飛ばして詰めた番号）を押したのと同じ: その `onTap` を行の `item`・`index` で実行する。部品を使う行は、使う側に書いた `swipeActions` を使う側のスコープ（部品の `args` は入れない）で実行する。行（縦の `list` の `template` のルート。`list` の `axis` は `list` 自身のスコープで評価し、`horizontal` なら払えない）でない・`swipeActions` が無い・番号のボタンが無い・`side` か `item` が違うときは手順の失敗 |
| `{"reorder": {"id": id, "from": 番号, "to": 番号}}` | 縦の `list` の行を長押しして動かし、離したのと同じ（14.1 節の `reorder`。番号は 0 から）: `from` 番の行を `to` 番へ動かした配列を `reorder.bind` に書いてから、動かした項目を `item`、新しい番号を `index` にして `onReorder` を実行する（無ければ書くだけ）。<br>・`from` と `to` が同じなら、書かず `onReorder` も実行しない。<br>・行を並べ替えられない `list`（`reorder` が無い・読めない、横、`section` で区切る、`items` が `bind` と同じ配列でない）・`props.disabled` が `true` の `list`（描画は見ないが、ほかの手順とそろえる）・番号の行が無い・番号が 0 以上の整数でないときは手順の失敗。<br>・同じ向きの `scroll` の中の `list`（描画では動かせない）は見分けない（公開の前の検査が知らせる） |
| `{"data": {名前: 値}}` | データソースの値を差し替える（応答が届いた・変わった） |
| `{"env": 値}` | `env` を差し替える |
| `{"expect": {…}}` | 下の確かめ |

ノードは `id` で指す（`body` から子・スロットをたどる）。同じ `id` が 2 つ以上ある（本文とバーをまたいでも）ものは指せない（指したら手順・確かめの失敗）。無い `id` を指した失敗の文言には、近い `id`（`/` の前の頭と同じ・最後の区切りが同じ・小文字にしてコードポイントで 2 つ以内の書き換えで同じになるもの）を辞書の順に 3 つまで添える（表 `schema/samples/screen-test-ids/near.json`）。部品（1.6 節）を使うノードは使う側の `id` で指し、部品の中のノードは中の `id` で指す。部品の中の式は描画と同じく `args` で評価する。

- **同じ部品を 2 回以上使う画面**では、中のノードの `id` が重なって指せないので、囲む部品の使う側の `id` を外側から `/` でつないだ名前で指す（`"card-a/fav"`、部品の中の部品なら `"shelf/first/fav"`）。
  - 使う側の `id` は、展開したノードの `id`（1.6 節。使う側に書いていなければ部品の中身のルートの `id`）で、どちらも無い使う側は飛ばしてつなぐ。
  - 部品の中のノードは、そのままの `id` とつないだ名前の両方で引ける（そのままの `id` が 1 つだけなら今までどおり指せる）。つないだ名前も重なれば指せない。そのままの `id`（`"card-a/fav"` という `id` のノード）とつないだ名前がぶつかったら、重なったとみなす。
  - 項目の番号はいちばん後ろに付ける（部品の中の list なら `"tags/tag[1]"`、list の `template` が部品なら `"c/fav[1]"`）。
  - 中身のルートそのもの（スイッチ 1 つの部品など）は、使う側の `id` がルートの `id` になるので、使う側の `id` だけで指す（`{"type": "@component/prefToggle", "id": "push-sale"}` の中身のルートの toggle は `"push-sale"` で指す。`"push-sale/toggle"` は無い）。

- **項目の中のノード**（`list`・`grid`・`pager`・`swipeCards` の `template` の中）は、`id` の後ろに項目の番号（0 から）を付けて `"plus[1]"` のように指す。
  - 項目の中の項目は外側から順に `"tag[1][0]"`。
  - 持ち主の `items` を評価し、その番号の要素を `item`、番号を `index` にして中を評価する（描画と同じ）。
  - 番号の数は、ノードを囲む項目の段の数と同じでなければ失敗。
  - 番号の無い `"plus"`、項目の外のノードに番号を付けたもの、`0` で始まる番号（`[01]`）も失敗（`[01]` などはそのままの `id` として引き、無ければ失敗）。
  - 番号の項目が無い（`items` が配列でない・数より大きい。32 ビットの整数に収まらない番号も）ときは「出ていない」とみなす（`hidden` は通り、`tap` などは失敗、`text` は失敗）。そのままの文字の `id`（`"a[0]"` という `id` のノード）があれば、そちらを先に引く（項目の中の `[数字]` で終わる `id` は指せないので付けない）。
  - `list` の `sectionHeader` の中は番号では指さず、項目の外として（`item` 無しで）評価する。
- **ナビゲーションのバー**（1.4 節）のボタンは `navigation.actions`・`navigation.leadingActions` に書いた `id` で（左右で重なった `id` は `actions` のもの）、検索欄は `navigation.search` で指す。
  - バーは `navigation.bar` が `hidden` でなければいつも出ていて押せる（`visible` は通り、`hidden` は失敗）。
  - `hidden` の画面ではバーを描かないので出ていない（`tap` などは失敗）。
  - ボタンは `tap`（`onTap`）、検索欄は `input`（`bind` に書いて `onChange`）と `event` の `onSubmit`・`onCancel`。
  - `text` はボタンの評価した `label`、検索欄は `bind` の値を、本文のノードと同じく評価したままの値で比べる（`null` は `null`）。

`tap`・`event`・`input`・`swipe`・`menu`・`swipeAction` は、ノードが出ていない（自分か先祖の `visible` が偽）とき・描いていないスロット（`async` の選ばれていないスロット・項目のある並びの `empty`）の中にあるときと、`props.disabled` が `true` のとき（`swipeAction` は除く。行を払うボタンは描画でも行の `disabled` を見ない）は実行せず、手順の失敗にする。項目のある `menu` を持つノードの `onTap`・`onLongPress`（`tap`・`event`）も、描画で走らないので手順の失敗（項目は `menu` の手順で選ぶ）。

**走らないイベント**: ノードに書いてあっても描画では走らないイベントを `tap`・`event` で起こそうとしたら、実行せずに手順の失敗にする（テストが緑でも端末では何も起きない、を防ぐ）。props は評価した値で見る。

- 部品が違うもの。`onTap`・`onLongPress` は `button`・`text`・`image`・`icon`・`column`・`row`・`stack`、`onChange` は入力部品と `pager`・`table`・`panel`、`onSubmit`・`onBlur` は `textField`、`onRefresh` は `list`・`grid`・`scroll`、`onEndReached`・`onStartReached` は `list`・`grid`、`onReorder` は `list`、`onDismiss` は `panel`、`onLink` は `text`・`markdown`・`html`、`onPinTap` は `map`、`onRowTap` は `table`、`onSwipeLeft`・`onSwipeRight` は `swipeCards` だけで走る。ほかのイベントはどの部品でも走る。
- `zoomable` の `image` の `onTap`・`onLongPress`、横の `list`・`scroll` の `onRefresh`、`reorder` が無い・効かない（横・見出しで区切る）`list` の `onReorder`、`bind` が無い（読めない）部品の `onChange`・`onSubmit`・`onBlur`・`onDismiss`（使えない・開かない）、`sortable` の列の無い `table` の `onChange`、確定キーが改行を入れる `textField`（複数行で `submitLabel` が無い）の `onSubmit`。
- `event` の `onReorder` は、配列を動かさずにアクション列だけを走らせる（`item`・`index` は無い）。行を動かした後を確かめるときは、`reorder` の手順を使う。
- 外の `scroll` に入れて効かなくなった `list`・`scroll` の `onRefresh` のように、先祖で決まるものは見ない（公開前の検査が知らせる）。
- アプリのカスタムコンポーネントは自分でイベントを走らせるので、どのイベントも起こせる。

**入らない値**: 描画の入力部品に入らない値を `input` で入れようとしたら、書かずに手順の失敗にする。描画と同じコアの判定で、評価した props を見て決める。

- `textField`：文字列でない値と、今の表示から `maxLength`（コードポイントで数える）を超えて増える文字。`submitLabel` のある複数行の欄では、今の表示に改行を 1 つ足しただけの文字も（確定キーは改行を入れず `onSubmit` になる。`onSubmit` は `event` で起こす）。
- 検索欄（`navigation.search`）：文字列でない値。
- `toggle`：`true` / `false` でない値。
- `picker`：`options` のどの値とも同じでない（型も含めて）値。
- `slider`：つまみの止まる位置（`min`〜`max` の刻み）でない値。範囲の `slider` は `[下限, 上限]` で、下限が上限以下・どちらも止まる位置のものだけが入る。
- `pager`：ページの番号（0〜ページの数 - 1 の整数）でない値。
- `calendar`・`datePicker`：選べない日（表の `input` の行）。日付として読めない値はそのまま書く。
- 今の表示と同じ値（`bind` の値が無くて初めの位置に出ている `slider` に、その位置の数を入れるときも）は、描画でも動きが無いので、書かず `onChange` も実行しない（失敗にはしない）。
- アプリのカスタムコンポーネントは、どの値もそのまま書く。

### `expect`（確かめ）

| キー | 確かめること | 失敗の `target` |
| --- | --- | --- |
| `state` | 書いたキーが今の `state` にあり同じ値（オブジェクトは入れ子まで部分一致、配列とほかの値はそのもの。無いキーは `null` と比べる） | 違ったパス（`state.a.b`） |
| `visible` | その `id` のノードと先祖の `visible` がすべて真で、先祖のスロットがどれも描かれている（`async` の選んだスロット、項目の無い並びの `empty`。106 行目の決まり） | `id` |
| `hidden` | `visible` に当たらない（自分か先祖の `visible` が偽か、描かれていないスロットの中） | `id` |
| `enabled` | その `id` のノードの評価した `props.disabled` が `true` でない（`text` と同じく出ていないノードも評価する。バーのボタン・検索欄はいつも通る。項目が無ければ失敗） | `id` |
| `disabled` | その `id` のノードの評価した `props.disabled` が `true`（`true` だけ。式が `"yes"` などになっても押せる） | `id` |
| `text` | `id` → 文字。そのノードの評価した `props` の `text`（無ければ `title`、それも無ければ `label`）がその値。描くときと同じく、数値・bool は `${}` の埋め込みと同じ文字にしてから比べる（`"${state.qty}"` は `"1"`。Markdown の記法・名前付きのスタイルは見ない。出ていないノードも比べる） | `id` |
| `props` | `id` → `props` のオブジェクト。そのノードの評価した `props` に、書いたキーがあり同じ値（`state` と同じく、オブジェクトは入れ子まで部分一致、配列とほかの値はそのもの、無いキーは `null` と比べる）。`text` と違い文字にせず評価したままの値で比べる（色の `"#2F7A52"`、`maxLines` の `2`）。`text` と同じく出ていないノードも評価し、項目が無ければ失敗。ナビゲーションのバーのボタン・検索欄は `props` を持たないので失敗（`text` で確かめる）。値がオブジェクトでなければ手順の失敗 | 違ったパス（`<id>.color`、`<id>.font.weight`）か `id` |
| `actions` | 前の `actions` の確かめから後にアプリに渡ったアクションの列。数が同じで、それぞれ書いたキーがある（部分一致）。形は `{"type": …}` に共有の表 `schema/samples/actions` の calls と同じ中身（`navigate` は `route`・`params`・`presentation`、`custom` は `name`・`params` など）を足したもの | 空 |
| `requests` | 前の `requests` の確かめから後に、`request` アクションが取得に渡した中身（評価した `request`。`endpoint`・`params`・`body` など）の列。数が同じで、それぞれ書いたキーがある（部分一致）。`given.fetch` の返事が尽きて失敗した取得も入る | 空 |
| `issues` | テストの初めから出た報告（6 節）の `code` の列がその列と同じ | 空 |

失敗は `{step, check, target, message}`。`step` は手順の番号（0 から。`steps` が無いなどテスト全体の誤りは -1）、`check` は確かめの名前か、手順が実行できなかった（無いノード・イベントの無いノード・`bind` の無いノード・知らない手順）ときの `step`。1 つの手順が失敗しても、続く手順は実行する。


確かめは `state` → `visible` → `hidden` → `enabled` → `disabled` → `text` → `props` → `actions` → `requests` → `issues` の順に行い、`state` のキーと `text`・`props` の `id`・`props` のキーは UTF-16 の順に見る（失敗の並びを両実装でそろえるため）。`expect` の知らないキー・型の違う値は手順の失敗。

## コマンド（`sdui-test.jar`）

画面 JSON をリポジトリで持つ利用者の CI 向けに、依存を全部入れた jar 1 つで回せる（`kotlin/sdui-json-native-test-cli`。作るのは `./gradlew :sdui-json-native-test-cli:cliJar`、出るのは `build/libs/sdui-test.jar`）。

```sh
java -jar sdui-test.jar <画面のフォルダ> <テストのフォルダ> [--json] [--data <データの契約>] [--component-library <部品の束>]
```

- テストのフォルダの下の `*.json`（入れ子のフォルダも、パスの順）を読む。ファイルは `{"screen": "<画面の名前>", "tests": [テスト…]}` で、画面は `<画面のフォルダ>/<画面の名前>.json`（フォルダの外を指す名前は断る）。
- 全部通れば 0、落ちたテストがあれば 1、引数・ファイルの誤り（無い画面・読めない JSON など）は 2 で終わる。`--json` は `{"results": [{file, screen, index, name, passed, failures}]}` を書く。
- 画面の読み込みで出た報告（6 節）は注意として出すが、落ちにはしない（公開の前の検査 `check-screens` が受け持つ）。
- `--data` はデータの契約（`schema/data-contract.schema.json`。公開の前の検査 `check-screens --data` と同じファイル）。画面の `data` のデータソースのうち、`request` が契約の `match` に当たり、テストの `given.data` に書いていないものは `{"status": "success", "value": <見本>}` から始める（API の応答の形をテストごとに書かなくてよい）。書いたものはそのまま、当たらないものは今までどおり読み込む前から始まる。契約が読めなければ 2 で終わる。
- `--component-library` は部品の束（1.6 節。配信の `/v1/components/<アプリ>` に置くもの）。画面の `@component/…` をこの束から展開して読む（束を使う画面は、渡さないと知らない部品の注意が出て、中のノードを指せない）。読めなければ 2 で終わる。
- ライブラリ自身の見本の画面（`tools/editor/samples`）のテストは `tools/editor/screen-tests/<アプリ>/` にあり、Kotlin はこのコマンドで、Swift はコアの実行器で同じファイルを回す（書き方の見本を兼ねる）。

## 対象外（実行器がしないこと）

描画と非同期の配管を使わないので、次はこのテストでは確かめられない。端末での確かめか、それぞれの共有の表に任せる。

- イベントのゲート（`concurrency`・`debounceMs`）。手順は 1 つずつ終わるまで待つ。
- ノードの `data`・`reloadOn`・`refreshInterval` の取得、`onAppear`・締め切りのイベントの自動の実行（`event` の手順で明示して走らせる）。`env.now` も自動では進まない（`env` の手順で書く）。
- `scrollTo`・`focus`・`swipeCard` はレンダラが受け持つので、`actionNotHandled` の報告になる。
- `navigate`（`root` を除く）に空でない `onResult` があり、`given.actions` の `navigate` の返事が `{"handled": 値}` で値が `null` でなければ、その値を開いた画面が `back` の `result` で返した値とみなし、その手順の後に `onResult` を一時スコープの `result` に値を入れて走らせる（報告の場所は描画と同じ `onResult`。返事を配列で書けば `navigate` が来るたびに順に使う）。
  - 返事が無い・`handled` が `null`・失敗なら走らせない（`result` の無い `back`・戻る操作で閉じたのと同じ）。
  - `onResult` の中の `navigate` が結果を返し続けても、1 つの手順で 16 回走らせたら残りを捨てて手順の失敗にする。
- `reload`・`loadMore` は取得をせず、アプリに渡ったアクションと同じく `actions` に `{"type": "reload", "source": <名前>}`（`loadMore` も同じ形）で記録する。返事は `given.actions` の同じ `type`（`"reload": {"failed": "…"}` など。書かなければ成功）で、データソースの値は変わらない（読み直した後の様子は `data` の手順で書く）。
- `visible` は `visible` の式と、描画と同じスロットの出し分け（`async` の `content`・`loading`・`error` は `data.<source>` で選んだもの（14.2 節の `SduiAsyncPhase.of`）だけ、`list`・`grid`・`pager`・`swipeCards` の `empty` は項目が無いとき（`swipeCards` は `bind` の番号が項目の数に届いたときも）だけ、`panel` の中身は `bind` が `true` の間だけ出ている）を見る。`bind` の無い `swipeCards` の払い終え、`pager` の見えるページは見ない。出ていないノードは押せない（手順の失敗）。
- `issues` はアクションの実行と式の評価で出た報告だけ（パースの報告は `SduiDocument.issues` で見る）。
- `menu` の項目・`swipeActions` のボタンの `label` は確かめない（押す手順だけ）。`sectionHeader` の中の項目ごとの評価は指せない。

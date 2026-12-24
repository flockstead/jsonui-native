# 仕様: 画面の状態をたどる検査

画面ドキュメント（1 節）の状態を、押す・アプリの返事を変えるの組で幅優先にたどり、どの押し方でも「黙って崩れる」ことが起きないかを機械で確かめる。画面のユニットテスト（`docs/spec/screen-tests.md`）は書いた手順だけを確かめるので、書き手が思い付かなかった押し方・返事の組は漏れる。そこを埋める。

- 実行器は `SduiScreenExplorer`（Kotlin はコアの `io.github.flockstead.sdui.core.testing`。Swift はコアの `SduiNativeCore` の同じ名前の型。同じ表 `schema/samples/screen-explore` で同じ結果になる）。描画はせず、本物の Store・アクションの実行（9 節）・式の評価（5 節）を使う。ネットワークに出ない。
- 同じ決まりの TypeScript の実装 `exploreScreen`（`tools/editor/src/explore.ts`）もあり、同じ表で同じ結果になる。
- 表は `schema/samples/screen-explore/`（生成は `schema/tools/gen_screen_explore.py`）。見つけたものは種類・コード・場所・手順・テストで比べ、文言は比べない。

## たどり方

1. 初めの状態は、画面のユニットテストと同じく、画面の `state` に `given.state` を重ね、`data` は読み込む前の値（`status: idle`）に `given.data` を重ね、`env` は `given.env`。
   - `given` のキーは `state`・`data`・`env` だけを見る。
   - データソースに届きうる値の見本（`responses`：名前 → `value` の候補の列。データの契約 `schema/data-contract.schema.json` の見本の応答を渡す）と、`request` アクションの応答の見本（`requests`：`{"match": {…}, "sample": 値, "errors"?: [{"message", "data"?}]}` の列。データの契約の `responses` と同じ形）も受け取る。
   - `errors` は失敗の見本で、当たる `request` アクションとデータソースの失敗の候補になる。
   - 開いた画面が返しうる値（`results`：行き先の名前 → 値の列。その画面の探索の `returns` を渡す）も受け取る。
2. 状態は Store の値（`state`・`data`・`env` の組）で見分ける。同じ値の状態は 1 度だけたどる。
3. 1 つの状態で起こせる手は、ノードを木の順（自分 → `children` → スロット）に見て、自分と先祖の `visible` がどれも真で、`props.disabled` が `true` でないものの、次の手（ノードごとにこの順）。そのあとにデータソースの応答の手。
   - 入力部品（`toggle`・`picker`・`slider`・`textField`・`datePicker`・`calendar`）は値を入れる手（`input`）：`bind` に値を書き、`onChange` を実行する（画面のユニットテストの `input` と同じ。書けない `bind` は書かずに `invalidProp` を報告し、`onChange` も走らせない）。
     - 値の候補は下の表の順で、画面のユニットテストの `input` で入らない候補と、今の表示と同じになる候補（`null` の `toggle` の `false`、`null` の `textField` の `""` など。`docs/spec/screen-tests.md` の「入らない値」）は除く。
     - 入力部品（`calendar` を含む）の `onChange` は、入れる候補が無くても単独の手にしない。
     - 表（`table`）の見出しを押す並べ替え（`bind`）は手にしない（描く行の順を変えるだけ。表の `onChange` もたどらない）。
   - イベント（`events` のキー）を起こす手。名前の UTF-16 の順。項目のある `menu` を持つノードの `onTap`・`onLongPress` は除く（押すとメニューが開くため）。
   - `swipeCards`（仕様 14.4 節）の `onSwipeLeft`・`onSwipeRight` は、いちばん上のカードを払う手（画面のユニットテストの `swipe` と同じ）。
     - いちばん上の番号は `bind` の値から `SduiSwipeDeck.top` で決め（整数でなければ `invalidProp` を報告して 0）、`bind` が無い・読めない（`invalidProp`）なら、探索の状態に持つその束の払った数とする（初めは 0。画面のユニットテストの実行器が中で数えるのと同じ。払った数が違えば別の状態）。残りのカードが無ければ手にしない。
     - 手は `bind` に次の番号を書いてから（書けなければ `invalidProp` を報告してイベントを走らせない）、イベントをそのカードの `item`・`index` で実行する。
     - `null` でない `bind` を書いていれば（読めない値でも）、払う向きのイベントが無い向きも払う手にする（番号が進むため。イベントのある向きの後に、左 → 右の順）。
   - 描画では走らないイベント（[画面のテスト](screen-tests.md) の「走らないイベント」）は手にしない。`neverOperable`・`deadEnd` の押せるノードにも、部品が違って走らないイベントは数えない。
   - `menu`（仕様 13 節）の項目を選ぶ手。項目の順に、その `onTap` を実行する（場所は `<ノードの場所>.menu.<番号>.onTap`、`event` は `menu.<番号>.onTap`）。
   - 行を並べ替えられる `list`（仕様 14.1 節の `reorder`）は、1 行目を 2 行目の後ろへ動かす手（`event` は `onReorder`。画面のユニットテストの `reorder` の `from` 0・`to` 1 と同じ）。`menu` の手の前に起こす。
     - もう一度起こすと元の並びに戻るので、`onReorder` がほかの `state` を変えなければ、`list` 1 つにつき状態は 2 倍までしか増えない。ほかの並びはたどらない（この手で変わる `state` は、文字の入力と同じく `neverOperable` で確かめられない値とみなす）。
     - `onReorder` が無くても並びが変わるので起こす。行が 1 つ以下・`items` が `bind` と同じ配列でないなど、画面のユニットテストで手順の失敗になるときは起こさない。`onReorder` を単独では起こさない。
   - 縦の `list` の行（`template` のルート。`sectionHeader` のルートは払えない）の `swipeActions`（仕様 14.1 節）のボタンを押す手。
     - `leading` → `trailing`、それぞれ書いた順に、その `onTap` を実行する（場所は `<行の場所>.swipeActions.<side>.<番号>.onTap`、`event` も `swipeActions.<side>.<番号>.onTap`）。
     - 画面のユニットテストの `swipeAction` と同じく、`list` の `axis` は `list` 自身のスコープで評価して `horizontal` なら起こさず、行の `props.disabled` は見ず（`disabled` の行でもこの手だけは起こす）、行のスコープ（部品を使う行でも部品の `args` は入れない）で実行する。
   - データソースの応答の手（`data`）：画面の `data` の名前の UTF-16 の順に、読み込み中（`{"status": "loading", "value": 今の value, "error": null}`）、失敗（`{"status": "error", "value": 今の value, "error": 失敗の候補}`）、成功（`{"status": "success", "value": 候補, "error": null}`）。
     - どれも今の値のほかのキー（ページ送りの `loadingMore`・`hasMore`・`moreError`）は残す。
     - 成功の候補は、`given.data` に書いた成功の `value`、`responses` の見本の順（同じ値は 1 つ）で、空でない配列の見本のあとには 0 件の配列も足す。
     - 失敗の候補は、`requests` のうちデータソースの `request`（`${}` を評価する前のもの）に当たる行の `errors` の順（`{"message", "data"}`。`data` を省けば `null`。`message` が文字でない要素は読み飛ばし、同じ値は 1 つ）で、無ければ `{"message": "explore", "data": null}` の 1 つ。
     - 今の値と同じものは除く。`paging`（スキーマ 11.2 節）のあるデータソースは、成功のとき `loadingMore` を偽・`moreError` を `null`・`hasMore` をライブラリと同じ決まり（項目の配列が 10000 個未満で、`paging.hasMore` のパスがあればその値が `true`、無ければ届いたページの項目が空でない）にする。
     - さらに 1 ページ目が届いている（`status` が `success`・`value` があり `loadingMore` が偽）ときは、続きの読み込み中（`loadingMore` を真・`moreError` を `null`）、続きの失敗（`loadingMore` を偽・`moreError` を `{"message": "explore", "data": null}`）と、今の値が成功の候補のどれかと同じ（1 ページ目のまま）なら、成功の候補ごとに、その `paging.items` の項目を今の項目に足した続きのページ（`direction` が `prepend` なら前に。項目が配列でない・空の候補は足さない）も届ける。
     - 続きのページは 1 回だけ足す（足した値からは足さない）。
   - ナビゲーションのバー（`navigation`）の手：ボタン（`actions`、続けて `leadingActions`）を並びの順に押す手（`onTap`。場所は `navigation.actions.<番号>`・`navigation.leadingActions.<番号>`、`node` はボタンの `id`）、検索欄（`search`）に文字を入れる手（`input`。`bind` に書いて `onChange`。候補は `textField` と同じで `maxLength` は無い）、`onCancel`・`onSubmit`（場所は `navigation.search`）。バーはいつも出ていて押せるものとする。ノードのあとに起こす。
   - 項目（`list`・`grid`・`pager`・`swipeCards` の `template`、`list` の `sectionHeader`）の中のノードは、持ち主の `items` の 1 件目を `item`（`index` は 0）として評価し、出ているか・押せるかを決める（`items` が配列でない・0 件なら出ていない）。
   - `async` の中は、今の `data.<source>` で描くスロット（スキーマ 14.2 節の表。読み込む前・読み込み中で値が無ければ `loading`、失敗して値が無ければ `error`、それ以外の値があれば `content`）の中のノードだけが出ている。描かないスロットの中は評価せず、押せない。`source` が画面の `data` の名前でない（ノードの `data`。たどらない）ときは、どのスロットの中も出ているものとして見る。
   - `panel` の中身は、`bind`（部品の `args` も足したスコープで評価した props の値）の先の `state` が `true` の間だけ出ている（13 節。`null`・真偽値でない値は閉じている）。閉じた `panel` の中は評価せず、押せない。

| 部品 | 入れる値の候補 |
| --- | --- |
| `toggle` | `true`・`false` |
| `picker` | 選択肢の `value`（先頭から 8 つ） |
| `slider` | `min`・`max`（範囲の `slider` は入れない） |
| `textField` | `""`・`"テスト"`・`"❤️"` と、それまでに画面の式が `==`・`!=` で比べた文字の定数（見つけた順に 8 つまで。1 回の評価（1 つの状態の見回り・1 つの手）の中で見つけたものは UTF-16 の順に足す。コードポイントで 200 文字まで。クーポンの番号など）のうち `maxLength`（コードポイントで数える）以下のもの、と `maxLength` が 1〜200 ならちょうどの長さの `"あ…"` |
| `datePicker` | `min`・`max`（あれば。`"YYYY-MM-DD"`） |
| `calendar`（1 日を選ぶもの） | `min` から先の最初の押せる日、`max` から前の最後の押せる日（どちらも 62 日まで探す）、`today`（押せるなら）。どれも `"YYYY-MM-DD"`。`min`・`max`・`today` の無いものは入れない（端末の今日に頼らない）。範囲の `calendar` は入れない |

4. 手はイベントのアクション列を実行する。アプリに渡るアクションへの返事は枝に分ける。
   - `custom`：成功（`handled: null`）・失敗（文言 `explore`）
   - `request` の取得：`requests` のうち `match` のキーがどれも取得の `request` にあって値が同じ（型も含めて同じ）見本のそれぞれでの成功（書いた順、同じ値は 1 つ。当たる見本が無ければ値 `null` の成功 1 つ）・当たる行の `errors` のそれぞれでの失敗（データソースと同じ読み方。無ければ文言 `explore`・`data` が `null` の失敗 1 つ）。テストでは `given.fetch` の `{"ok": 値}`、失敗は `{"fail": 文言}`（`data` が `null` でなければ `"data": 値` も）に書く。
   - `alert`：ボタンの番号の順、最後にボタンを選ばずに閉じる
   - `navigate`（`root` でなく `onResult` を書いたもので、評価した行き先が `results` にあるもの）：結果なし（戻るだけ）、`results` の値の順。
     - 値を選んだら、手のアクション列を終えた後に、選んだ順に `onResult` を一時スコープの `result` にその値を置いて走らせる（場所は `onResult`。`onResult` の中の `navigate` も同じく選び、1 つの手で 16 回まで。画面のユニットテストの実行器と同じ。16 回を超えて続く手順は、実行器では手順の失敗になるのでテストを `null` にする。捨てた分は `truncated` に数えない）。
     - テストでは `given.actions` の `navigate` に、手順の中で呼ばれたどの `navigate` への返事も呼ばれた順の列で書く（`{"handled": 値}`、結果なし・ほかの `navigate` は `{"handled": null}`。後ろの結果なしは省き、全部が結果なしなら書かない）。
   - ほか（`results` に無い行き先の `navigate`・`back`・`toast` など）は処理した（返事 `null`）。`back` が `result` で返した値（`null` でないもの）は `returns` に集める。`reload`・`loadMore`・`scrollTo`・`focus`・`swipeCard` も走ったものとして続ける（先は描画と画面の外）
   - 枝は「1 つ目の返事を選ぶ」実行から始め、その実行で出会った返事の選び場所ごとに、ほかの返事を選ぶ実行を足していく（選び場所の手前は同じ選び方を繰り返す）。
5. 幅優先。手数が `maxDepth` の状態でも手を走らせるが、そこで見つけたものは数えず、まだ見ていない状態が出たときだけ打ち切ったとする（見た状態に戻るだけなら打ち切らない）。
   - 状態の数が `maxStates` に達したら新しい状態を足さない（初めの状態は上限に関わらず数える）。
   - 1 つの手の実行が `maxRuns` 回に達したら残りの枝を走らせない。
   - どれかで止めたら `truncated: true`（見つけたものが空でも「この上限の中では無い」の意味）で、当たった上限の名前を `truncatedBy` に `maxDepth`・`maxStates`・`maxRuns` のこの順で並べる（どれを上げれば先までたどれるかの手がかり。打ち切らなければ空）。
   - 既定は `maxDepth` 6・`maxStates` 500・`maxRuns` 16。

## 見つけるもの

たどり着いた状態ごと（初めの状態を含む）に、出ている（自分と先祖の `visible` が真）`template` の外のノードの `visible`・部品の `args`・`props` を評価し、手を実行した間の評価・実行も合わせて、次を集める。

| `kind` | 何か | `code` | `location` |
| --- | --- | --- | --- |
| `issue` | 実行・評価の報告（6 節。`unknownFunction`・`actionFailed`・`invalidProp` など） | 報告の種類 | 報告の場所 |
| `undefinedRead` | 式が、あるオブジェクトに無いキーを読んだか、文字・数・真偽（中を持たない値）のメンバを読んだ（`state.err.text` の err が文字。どちらも評価は黙って `null`。`null` のメンバは数えない） | 読んだパス（`state.user.name`。添字が文字の定数なら `.` でつなぎ、数の定数は `[0]`、定数でなければ `[…]`（`state.m[…]`）。名前から始まらないなら `…`） | 式の場所 |
| `typeMismatch` | どちらも `null` でない値の、型の合わない演算（評価は黙って `null`・`false`） | 演算子（`+`・`==` など） | 式の場所 |
| `deadEnd` | 初めの状態では押せるノードがあったのに、手を 1 つ以上進めた状態（読み込み中のデータソースがある状態は除く）で 1 つも無くなった（画面の中では先へ進めない）。画面に 1 つだけ（一番短いもの） | 空 | `body` |
| `visibleOverlap` | 同じ親の子で、`visible` が同じ値を読んで出し分けている 2 つ以上のうち、全部ではない 2 つ以上が同時に出た | 同時に出た子の添字（`1,2`） | 親の `children`（`body.children`） |
| `neverOperable` | 押す・入れるノードが、たどったどの状態でも出ていて押せる（`disabled` でない）ことが無かった | ノードの `id`（無ければ空） | ノードの場所 |

- `neverOperable` が見る「押す・入れるノード」は `onTap`・`onLongPress`・`onSubmit` を持つノード（`menu` を持つノードの `onTap`・`onLongPress` は除く）と入力部品（`toggle`・`picker`・`slider`・`textField`・`datePicker`・`calendar`）。
  - `deadEnd` の「押せるノード」は、それに `menu` を持つノード、`onPinTap`・`onRowTap` を持つノード、今払える `swipeCards`（残りのカードがあり払う手がある。払う向きのイベントを持つかでは数えない）、今行を並べ替えられる `list`、払うボタンのある行（`disabled` でも）を足したもの。入れる候補が尽きた入力部品も押せるものに数える。
- `visibleOverlap` の組にするのは、`visible` が 1 つの `${式}` だけで、式がパス・定数・`==`・`!=`・`!`・`&&`・`||`・`??`・`? :`（添字は定数）だけでできているノード（関数・大小の比較・計算を含む式は、件数で増える札・絞り込みのように重なって出るのが当たり前なので見ない）。それを、式が読むパス（`state.tab`・`item.id`。定数でない添字は `[…]`）の集まりが同じものどうしでまとめる（パスが無い式・1 つだけの組は見ない）。
  - 探索の終わりに、たどった（親が出ていた）どの状態でも一緒に出る・一緒に消える兄弟を 1 つのかたまりにし、いつも出るかたまりを外す（check-screens の出し分けの検査と同じ考え方。見出しと本文が一緒に出て「もっと見る」と入れ替わるのは矛盾にしない）。
  - かたまりが 2 つ以上あり、ある状態で 2 つ以上・全部ではないかたまりが出たら出す。
  - 残りのかたまりの全部が出るのは「すべて」の選択（絞り込みの「すべて」など）とみなして数えない。`code` は出たかたまりの子の添字を全部並べる。
- `neverOperable` は打ち切らずに全部たどれたとき（`truncated: false`）だけ出し、`steps` は空、`test` は `null`。
  - 項目の中（`template` の中）のノードは、項目が来ないこともあるので見ない。
  - 自分か先祖の `visible`・自分の `props.disabled`・囲む `async` の `source`・囲む `panel` の `bind` の先が、たどらない値（`env`、成功の値の候補（`given.data` の成功の値・`responses`）が無いデータソース、先祖のノードの `data`（`given.data` で値を渡したものは除く））を読むノードも、確かめられないので見ない。
  - `bind` が定数の文字でない（部品の `args` を通すなど）`panel` の中のノードも見ない。
  - 少数の候補でしか試さない入力（`textField`・`slider`・`datePicker`・`calendar`・検索欄）が書く `state` と、その入力の手・確定（`onSubmit`）・欄を離れる（`onBlur`）手で値が変わった `state` の 1 段目のキーで出し分けるノードも同じく見ない。
  - たどった `navigate` の `onResult` の中（入れ子の `if`・`request`・`custom` の結果・`alert` のボタン・`call` の先も）の `setState` が書く `state` の 1 段目のキーで出し分けるノードも見ない（開いた画面が返す値は `results` の見本でしか試さず、無ければ `onResult` を走らせないので、その値でだけ出るノードがある）。
  - `props.disabled` を定数の `true` で書いたノード（わざと押せなくしたもの）も見ない。

`undefinedRead` は次を数えない（無いことを確かめる、ふつうの書き方）。

- 画面の外が入れるキー：`env` の 1 段目（`env.now`・`env.route` など。アプリ・端末が入れる。`env.route.city` のような 2 段目より奥は数える）と、ノードの `props.scrollState` に定数で書いた名前の `state`（`state.feed.direction`。描くときにレンダラが書く）。
- `null` の中を読む（読み込み前の `data.x.value` の中など）。配列の範囲の外も数えない。文字・数・真偽の中を読むのは数える（中を持たないので、いつ読んでも `null`）。
- `??` の左、`? :` の条件、`&&`・`||`・`!` の中、`null` か真偽の定数と `==`・`!=` で比べる側（`state.liked[item.id] == true`：無ければ偽とみなす書き方）。
- ノードの `visible`・`props.disabled`、アクションの `condition` の式が、全体でパス 1 つだけのもの（`${state.promo}`・`${state.user.promo}`・`${state['promo']}`：あれば出す）。途中のキーが無くても数えない。
- 関数の引数（`isEmpty(state.x)` など）は数える（`??` で受けて渡す）。

`typeMismatch` の型の合わない演算は、`==`・`!=` は種類（null・真偽・数・文字・配列・オブジェクト）が違う値どうし、`+` は数どうし・文字どうし以外、`-`・`*`・`/`・`%` は数どうし以外、`<`・`<=`・`>`・`>=` は数どうし・文字どうし以外、単項の `-` は数以外。

同じ `kind`・`code`・`location` は 1 つにまとめ、最初に見つけたもの（幅優先なので一番短い手数）を残す。並びは手数 → `kind` → `location` → `code`（文字は UTF-16 の順）。

## 結果

```json
{
  "findings": [{
    "kind": "undefinedRead",
    "code": "state.error.message",
    "location": "body.children.1.props.text",
    "message": "…",
    "steps": [{ "node": "save", "location": "body.children.0", "event": "onTap", "outcomes": ["failure"] }],
    "test": { "given": { "actions": { "custom:save": { "failed": "explore" } } }, "steps": [{ "tap": "save" }] }
  }],
  "states": 4,
  "truncated": false,
  "truncatedBy": [],
  "notExplored": [{ "node": "stay", "location": "body.children.1", "reason": "range" }],
  "returns": []
}
```

- `steps` は初めの状態からの手。`node` はノードの `id`（無ければ `null`）、`location` はノードの場所（データの応答は `data.<名前>`）、`event` はイベントの名前（入力は `input`、データの応答は `data`）、`outcomes` はその手の中でアプリに渡ったアクションへの返事の順（`success`・`failure`・`button:<番号>`・`dismiss`・`noResult`・`result`。`navigate` の値の候補が 2 つ以上あれば `result:<番号>`（0 から）。`results` に無い行き先の `navigate` は書かない。`request` の取得で成功の候補が 2 つ以上あれば `success:<番号>`、失敗の候補が 2 つ以上あれば `failure:<番号>`（0 から））、`value` は入れた値・届いた値（ほかは `null`）。
- `test` は同じ手順の画面のユニットテスト（`name`・`given`・`steps`）。
  - 手順の最後に、手順を終えた後の `state` 全体を `expect.state` で確かめる（返事の書き方を誤って別の枝に進めば落ちる）。
  - 手の実行で出た報告（`kind: issue` で、描くときの評価でなく手を走らせた間に出たもの。画面のテストの実行器も報告する）は、同じ `expect` に、手順の間に出た報告からその 1 つを除いた `code` の列を `issues` で書く（直す前の画面では落ち、直せば通る）。
  - ほかの見つけたもの（描くときの評価の報告・`undefinedRead`・`typeMismatch`・`deadEnd`・`visibleOverlap`）は実行器が確かめられないので、`name` に何を見つけたかと、直した後の様子（表示・`visible`・`enabled`・`hidden`）を `expect` に書き足すことを書く（文は両実装で同じ。例：`報告 unknownFunction（body.children.0.onTap.0.value）が出ないこと`、`state.user.name を読む（body.children.0.props.text）のは確かめない。直した後の表示を expect に足す`）。
  - `onTap` は `tap`、入力は `input`、データの応答は `data`、`swipeCards` を払う手は `swipe`（`{"id", "direction": "left" | "right"}`。手順の表の `value` は `null`）、`menu` の項目は `menu`（`{"id", "item": 番号}`）、行を並べ替える手は `reorder`（`{"id", "from": 0, "to": 1}`。手順の表の `value` は `null`）、行の `swipeActions` は `swipeAction`（`{"id", "side", "item": 番号}`）、ほかは `event`。
  - `given` は探索の `given` の `state`・`data`・`env` に、`custom`・`alert`・`navigate` への返事（`given.actions`）と取得の返事の列（`given.fetch`）を足す。
  - ノードは画面のユニットテストと同じく `id` で指し、同じ `id` が 2 つ以上あれば、囲む部品の使う側の `id` を `/` でつないだ名前（`"card-a/pick"`）が 1 つだけならそれで指す。
  - 項目（`template`）の中のノードは、探索が 1 件目で評価するので、その名前の後ろに囲む項目の段の数だけ `[0]` を付けて指す（`"row[0]"`、入れ子は `"cell[0][0]"`）。
  - `id` の無いノード・どちらの名前でも 1 つに決まらないノード・`[0]` を付けた名前がほかのノード・ナビゲーションのバーのボタンの `id` と同じノード・項目の中で `id` が `[数字]` で終わるノード（実行器が番号と読む）・`sectionHeader` の中のノード・ナビゲーションのバーを押す・入れる手順と、同じアクションへの返事が手順の中で変わる手順はテストの書式で書けないので `null`。
- `states` はたどった状態の数（初めの状態を含む）。
- `notExplored` は、値の候補を作れず、たどったどの状態でも値を入れなかった入力部品（出ていて押せたもの）。
  - `node` はノードの `id`（無ければ `null`）、`location` はノードの場所、`reason` は `range`（範囲を選ぶ `slider`・`calendar`）・`noBind`（評価した `bind` が無い・読めないパス）・`noValues`（選択肢の無い `picker`、`min`・`max` の無い `datePicker`、`min`・`max`・`today` の無い `calendar` など）。
  - 並びは `location` の順（UTF-16）。見つけたものには数えない（終わりの番号は変えない）が、その入力で変わる先はたどっていないので、`given` の `state` に値を書いて回し直すか、画面のテストで確かめる。
- `returns` は、たどった手で `back` が `result` で返した値（`null` でないもの。見つけた順、同じ値は 1 つ、8 個まで。超えた分は捨て、`truncated` に数えない）。この画面を開く画面の探索の `results` に渡す。

## コマンド

```
java -jar sdui-test.jar explore <画面のフォルダ> [--data <データの契約>] [--component-library <部品の束>] [--given <初めの様子>]
    [--json] [--max-depth <数>] [--max-states <数>] [--max-runs <数>]
```

- フォルダの下の `*.json`（入れ子のフォルダも）のうち、ルートが `body` か `type` を持つオブジェクトを画面として、1 つずつたどる（アプリの文書・テーマ・部品の束は読み飛ばす）。`--given` を付けなければ `given` は無い（画面の `state` から始める）。`--given` は初めの様子のファイル（`state`・`data`・`env` だけを持つオブジェクト。ほかのキーは引数の誤り）で、どの画面もそこから始める。`env` はたどらないので、`env.now`・`env.route` で出し分ける画面は、分かれ目ごとに `--given` を変えて回す。
- アプリの関数・文言は渡さない（アプリの関数を使う画面は `unknownFunction` の `issue` が出る。アプリの関数を足すなら `SduiScreenExplorer` をテストから呼ぶ）。
- `--data` はデータの契約。画面のデータソースのうち `request` が契約の `match` に当たるものは、当たる見本の応答を全部（契約に書いた順、同じ値は 1 つ）`responses` に渡す（同じ `match` に状態の違う見本を並べれば、どれもたどる。画面のテストの `--data` が既定に使うのは先に書いた 1 つ）。契約の見本は全部 `requests` にも渡す（`request` アクションの成功の値の候補。行の `errors` は `request` アクションとデータソースの失敗の候補）。`--component-library` は画面が使う部品の束。
- 全部の画面を 1 回たどった後、`onResult` を持つ画面（`--component-library` の部品の束が `onResult` を持てば全部の画面）は、同じフォルダの画面（名前はファイル名から `.json` を除いたもの）の `returns` を行き先の名前で `results` に渡してたどり直す（結果はたどり直したもの。開いた画面の `returns` は 1 回目のもので、`onResult` の値で返す値が変わる画面の先は見ない）。
- 見つけたものが無ければ 0、あれば 1、引数・ファイルの誤り（読めない画面の JSON を含む）は 2 で終わる。`--json` は `{"screens": [{file, timedOut, states, truncated, truncatedBy, notExplored, returns, findings}]}`。
- ライブラリ自身の見本 `tools/editor/samples` は、`sdui-json-native-test-cli` のテストがフォルダごとに（部品の束 `<フォルダ>.components.json` と `examples/shared/data-contract.json` を付けて）たどり、見つけたもの 0 を保つ。

## 対象外

- ナビゲーションのバーの `title`・ボタンの `label`・`badge`・検索欄の `placeholder` の式は評価しない（押す・入れる手としてだけたどる）。

- 項目の 2 件目より後、範囲の `slider`、範囲の `calendar`、`pager` の `bind` は入れない・見ない。`sectionHeader` は区切りごとでなく、項目の 1 件目で評価する。
- ノードの `data`（ノード単体のデータソース）の応答はたどらない。
  - 子孫からは、読み込む前の値（`{"status": "idle", "value": initial, "error": null}`。`paging` があればページのキーも）に見え、同じ名前の画面の `data` を隠す（スキーマ 11.1 節）。
  - 読み込む前なので、`value` の中を読んでも `undefinedRead` に数えない。
  - 届いた後の表示は確かめないので、画面のテストか、`given.data` に値を書いて確かめる（画面の `data` に無い名前なら、その値で描く）。
  - データソースの `loadingMore`・`hasMore`・`moreError` は変えない。
  - `responses` に画面に無いデータソースの名前があっても使わない（知らせない）。
- `deadEnd` は押せるノードがあるかだけを見る（ノードの `data` は読み込む前の値のままなので、届いた後にだけ押せるものが出る画面では出ることがある。押しても状態が変わらないノード、`navigate`・`back` で画面を出るボタンも押せるものに数える。OS の戻る操作は見ない）。項目の中のノードの出し分けは項目の 1 件目だけで見る。
- 評価の印（無いキー・型の食い違い）は、実行器だけが式の評価に付ける内部の受け口で集める。描画は付けないので、描画の結果と報告は変わらない。Swift も同じ形（スコープを作るときに受け口を渡す。受け口は参照型の受け手）にする。
- 画面のユニットテストの対象外（イベントのゲート、ノードの `data` の取得、締め切りのイベントの自動の実行）も同じく対象外。`results` に無い行き先の `navigate` の `onResult` は走らせない（開いた画面が返す値の候補が無い）。`navigate` の先の画面はたどらない（`returns` を渡すのはコマンド）。

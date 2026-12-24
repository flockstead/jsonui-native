# 仕様: 画面ドキュメント v1 と式言語

設計の背景は [`docs/design/state-actions-data.md`](../design/state-actions-data.md)。この文書は、両実装（`SduiNativeCore` / `sdui-json-native-core`）が同じ結果を出すための決まりを書く。振る舞いの正は `schema/samples/` の共有テスト表で、両実装のテストが同じ表を読む。

## 1. 画面ドキュメント

```json
{ "version": 1, "state": {}, "data": {}, "actions": {}, "navigation": {}, "components": {}, "body": { "type": "column" } }
```

| キー | 型 | 既定 | 不正なとき |
| --- | --- | --- | --- |
| `version` | 1〜1,000,000 の整数（`1.0`・`1e0` も 1） | 1 | 読めない値（`null`・小数・0 以下・1,000,000 より大きい数・数でない値）は `invalidVersion` を報告して 1。読める版より新しい版は `unsupportedVersion` を報告し、書いてある版として読める範囲で読む。表は `schema/samples/version/model-random.json`（Lean の模型 `formal/version` が決めた） |
| `state` | オブジェクト | `{}` | `invalidState` を報告して `{}` |
| `data` | 名前 → データソース | `{}` | `invalidDataSource` を報告して、その項目を読み飛ばす |
| `actions` | 名前 → アクション列 | `{}` | `invalidAction` を報告 |
| `navigation` | 画面のタイトルとバー（1.4 節） | 無し | `invalidNavigation` を報告して、その値を既定値にする |
| `components` | 名前 → 部品の定義（1.6 節） | `{}` | `invalidNode` を報告して、その部品（オブジェクトでなければ全部）を無いものとする |
| `body` | ノード | 必須 | パースが失敗する（`invalidBody`） |

- ルートに `type` があり `body` が無いもの（ノード単体）は、`body` だけのドキュメントとして読む（ルートに書いた `components` は部品として読まない）。
- ルートがオブジェクトでなければ `rootIsNotAnObject`、`body` が読めなければ `invalidBody` でパースが失敗する。それ以外の誤りは、報告（issue）を残して読み続ける。

### 1.1 ノード

| キー | 意味 |
| --- | --- |
| `type` | 空でない文字列。無ければそのノードを読み飛ばす（`invalidNode`） |
| `id` | 文字列 |
| `props` | オブジェクト。どの値にも `${}` を書ける（パース時に構文解析しておく） |
| `children` | ノードの配列。読めない子は読み飛ばし、残りを詰める |
| `visible` | bool か `${式}`。省略時は表示。`null`・`false` だけが偽（5.3 節）で、偽なら描かず、場所も間隔も取らない。偽から真に戻ると `onAppear` をもう一度実行する |
| `transition` | `visible` が変わって出入りするときの動き。`fade`（透明から現れ、透明になって消える）・`slide`（辺の側から自分の大きさだけ滑って現れ、そちらへ滑って消える。透明にもなる）・`scale`（0.8 倍から元の大きさになって現れ、0.8 倍に縮んで消える。透明にもなる）の名前だけか、`{type, edge, duration, curve}`。<br>・`edge` は `slide` の辺で `top`・`bottom`・`start`・`end`（書字方向に従う。省略・`null` は `bottom`。ほかの種類では使わない）、`duration`・`curve` は 12 節の `animation` と同じ。<br>・`column`・`row`・`stack`・`scroll` の子に書いたときだけ動く（ほかの場所では動かさずに出し入れする）。最初に描くときは動かさない。<br>・消えている間も、出入りの動きが終わるまでは場所を取り、周りの子は同じ動きで新しい位置へ移る。<br>・読めない値は `invalidNode` を報告して動かさない（場所は `<ノード>.transition`、オブジェクトの中の値は `<ノード>.transition.<キー>`）。<br>・`type` が無い・`null` なら `<ノード>.transition.type` に報告して動かさない。<br>・`edge`・`duration`・`curve` だけが読めないときは、そこを既定値にして動かす。<br>・知らないキーは `<ノード>.transition.<キー>` に報告する。名前は大文字小文字を区別する |
| `appear` | 初めて画面の見える範囲に入ったときに一度だけ動かす、出てくるときの動き（下の「出現の動き」）。書き方・読めない値の報告は `transition` と同じ（場所は `<ノード>.appear`）。どのノードにも書ける（`panel` では効かない）。`transition` と並べて書ける |
| `sticky` | 縦の `scroll` のすぐ中の子に書くと、スクロールしてもその子が上端に貼り付く（見出し・タブの切り替えなど）。次の貼り付く子が来ると、それに押し出されて入れ替わる。<br>・bool か `${式}` で、読み方は `visible` と同じ（`null`・`false` だけが偽）。省略時は貼り付かない。<br>・`visible` が偽の子でも、`sticky` が真なら区切りになる（描くものの無い見出しになり、前の見出しはそこで外れる）。<br>・効くのは自分でスクロールする縦の `scroll` のすぐ中だけで、ほかの場所（横の `scroll`・同じ向きの `scroll` の中でスクロールしない `scroll`・`column` など）では、書いても今までどおりに並べる。<br>・貼り付いた子の後ろを本文が通るので、透けさせないときは子に `background` を書く。<br>・自分でスクロールする縦の `scroll` は、`sticky` の有無によらず `list` と同じく見えている所の子だけを描く（中身の幅を取るときの例外は 13 節の `scroll`）。<br>・式の値が変わって区切りが動くと、区切りをまたいだ子は作り直す（中の入力の途中の状態は消え、`onAppear` がもう一度走る）。<br>・区切り方は共有の表 `schema/samples/layout/sticky.json` |
| `expiresAt` | 締め切り。エポックからのミリ秒の数値か、時差の付いた日時の文字列（読み方は `timestamp(値)` と同じ）か、それを返す `${式}`。`env.now` が達すると `onExpire` を 1 回だけ実行する（下の「締め切りのイベント」）。省略・`null` なら締め切りは無い |
| `data` | このノードの子孫から参照できるデータソース |
| `menu` | 押すと開くメニュー（`button`・`icon` だけ。13 節）。項目 `{label, icon, role, onTap}` の配列 |
| `swipeActions` | 一覧の行を横に払うと出すボタン（縦の `list` の `template` のルートだけ。14.1 節）。`{leading, trailing, fullSwipe}` で、ボタンは `menu` の項目と同じ形 |
| `scrollEffect` | スクロールの位置に合わせて子の見た目を毎フレーム変える（引き伸ばし・視差・薄れ）。自分でスクロールする縦の `scroll` のすぐ中の子（`sticky` を書いた子を除く）だけ。`{stretch, parallax, fade}`（13.9 節） |
| `on` + 大文字で始まるキー | イベント（`onTap`・`onLongPress`・`onAppear`・`onDisappear`・`onChange`・`onSubmit`・`onBlur`・`onRefresh` など）。値はアクション列 |
| その他でノードを値に持つキー | スロット（`async` の `content`・`loading`・`error` など） |
| その他 | そのまま残す（`async` の `source` など、コンポーネントが読む） |

- 出入りのイベント: `onAppear` はノードが描かれたとき、`onDisappear` は描かれなくなったときに実行する。
  - 描かれなくなるのは、`visible` が偽になった・`async` のスロットが替わった・遅延描画の `list`・`grid`・`pager`・自分でスクロールする縦の `scroll` で項目が作られなくなった（画面から外れて少し後）・`push` で上に画面を積んだ・タブを替えた・画面を閉じたとき（シート・`modal` で上に開いた画面の下は、両 OS とも出ているままとみなすので走らない。データソースも止めず、閉じて戻っても `onAppear` は走らず読み直さない。上に開いている間にその画面が履歴から消えたら、そのとき走る）。
  - 出入りのたびに何度でも走り、`list` の項目では項目ごとに走る。
  - `onDisappear` の後に同じノードが出直せば `onAppear` がもう一度走る。
  - 回転などの構成の変更で画面を作り直すだけのときは、両 OS とも走らない（Android は作り直した後に出直さなかったノード、たとえば一覧の外に出た項目だけ、作り直しの後に `onDisappear` が走る）。
  - 登録の無い未知の `type` のノードは、どちらも実行しない。
  - 消える動き（`transition`）の途中で出し直したときの順は決めない。
- `onDisappear` の列は、画面を閉じても取り消さない（閉じた画面の表示の時間などを `track` で最後まで送れる。ほかのイベントの列は画面を閉じると取り消す。9 節）。閉じた後に走ったアクションもアプリのハンドラに渡り、`setState` は閉じた画面の `state` に書く（見えるものは変わらない）。`debounceMs` で待っている間に画面を閉じた分は実行しない（閉じたときに走り出していた列だけを最後まで走らせる）。アプリのハンドラが返らなければ、その列は残り続けるので、`onDisappear` から呼ぶハンドラは必ず返す。連打の扱いはほかのイベントと同じ（10 節）。
- 出現の動き（`appear`）: ノードの枠が初めて窓の見える範囲に入ったときに、一度だけ動き始めの見た目から元の見た目へ動かす（節や部品が画面に入ってきたときのフェード・せり上がり）。表は `schema/samples/appear/visibility.json`（`SduiAppear`）。
  - 見えたか: ノードの外枠（`padding`・背景を含む。動かす前の位置）と窓（同じ座標）を比べ、縦・横の両方で、窓に入っている長さが 0.2 ×（枠の長さと窓の長さの小さい方）以上で 0 より長ければ見えた（窓より高い枠は窓の高さの 2 割で見えた）。
    - 長さ 0 の向きは、位置が窓の範囲（端を含む）にあれば見えた。
    - 数でない・無限大の値、負の長さ、大きさ 0 の窓は見えていない。窓の大きさが取れなければ、枠を窓とみなす。
    - 窓は、端末の窓のうちノードを見せている範囲で、外側の `scroll`・`list`・`grid` が切り抜いた所や、上のバー・タブのバーの下に隠れた所は見えていないとみなす（隠れている間に動き終わらないように。`SduiAppear.viewport`）。
    - レンダラは、枠のうち祖先に切り取られずに見えている部分を測り、縦・横それぞれで、その端が枠の端より 0.5 を越えて内側ならそこで切られたとみなしてその端を、そうでなければ窓の端を使って窓と重ねる（iOS はスクロールの枠から中身の余白にした分（バーの裏。iOS 18 以降はスクロールの実の形の contentInsets、それより前は安全領域）を除いた範囲と枠を重ねて、Android はスクロールが切り取った後の枠で、見えている部分を出す）。
  - 動き始めの見た目: `fade` は透明、`slide` は `edge` の側へ 24 ずらして透明（`bottom` なら下からせり上がる。`start` / `end` は書字方向に従う）、`scale` は 0.8 倍で透明。動き始めの見た目の間も、場所は元の大きさで取る（周りの子は動かない）。動きは `duration`・`curve`（12 節の `animation` と同じ）で、元の見た目へ。
  - 一度だけ: 動かしたノードを、画面（`SduiScreenModel`）がノードの場所ごと（`list`・`grid` などの項目では項目のキーごと）に覚え、同じ画面ではスクロールで戻ってきても、遅延描画の項目を作り直しても繰り返さない。覚えた印は保存しないので、画面を開き直すとまた動く。`visible` で隠して出し直しても繰り返さない（出し直しの動きは `transition`）。
  - 端末の「視差効果を減らす」（Android は「アニメーションを削除」）の設定や、見本の画面のスクショのテスト（iOS は動きを止めた撮影）では、初めから元の見た目で描く。Android のスクショのテストは動き終わりまで待って撮る。
  - 画面を開いた時点で見えているノードは、最初のコマの後すぐ動く。部品を使うノードに書くと、中身のルートに書いたものの代わりに使う（`transition` と同じ）。
- 締め切りのイベント（`expiresAt` と `onExpire`）: ノードを描いている間、`env.now`（5.4 節）が `expiresAt` の時刻に達したら（`env.now ≥ 締め切り`。ちょうど同じでも）`onExpire` を実行する。クーポンの期限・セールの終わり・ワンタイムの表示の打ち切りなどで、`state` を書き換えて表示を替える・取り直す使い方を想定する。判定は共有の表 `schema/samples/events/expire.json`（Lean の模型 `formal/events` が決めた表 `expire-model-random.json` もある）。
  - 判定に使う今の時刻は `env.now` だけ（端末の時計は直接読まない）。`expiresAt` と空でない `onExpire` を持つノードがあれば、画面は `env.now` を読む画面になり、ライブラリが秒の切れ目ごとに進める（5.4 節）。そのため実行は締め切りから最大で約 1 秒遅れる。アプリが `env.now` を入れていればその値で判定する。`env.now` が数値でない（`null` など）間は実行しない（報告しない）。
  - 「越えた瞬間」ではなく「達しているか」で決める。画面を開いた時点・ノードが描かれ始めた時点（`visible` が真になった・一覧の項目が作られた）ですでに過ぎていれば、最初の判定ですぐ実行する。アプリが裏にいる間は `env.now` が進まないので実行せず、前面に戻って `env.now` を入れ直したときに実行する。
  - 1 回だけ: 実行した締め切りの時刻を、画面（`SduiScreenModel`）がノードの場所ごと（`list`・`grid` などの項目では項目のキーごと。連打の扱いのゲートと同じ単位。10 節）に覚え、同じ時刻ではもう実行しない（`env.now` が進んでも、描き直しても、ノードが一度消えて出直しても）。
    - `expiresAt` の値が別の時刻に変われば、その時刻に達したときにもう一度 1 回実行する（覚えるのは最後に実行した時刻だけで、別の時刻で実行した後に元の時刻へ戻せば、また実行する。同じ時刻を別の書き方（数値と日時の文字列）にしても同じ締め切り）。ただし、実行したときと同じ `env.now` の間は、締め切りの値が別の過ぎた時刻に変わっても実行せず、`env.now` が進んでから 1 回実行する（`onExpire` が `expiresAt` を書き換え続けても、同じ時刻の間に止まらず走り続けない）。
    - 覚えたものは保存しない（2.1 節）。画面を開き直すと、過ぎた締め切りでもう一度実行する。
  - `expiresAt` が読めない値（時差の無い日時・日付だけ・数字の文字列・bool・配列・オブジェクト・絶対値が 10^15 を超える数値）なら `<ノード>.expiresAt` に `invalidProp` を報告し、締め切りは無いものとする。報告は値が前の判定から変わったときだけで、`env.now` が進むたびには繰り返さない。`onExpire` の列は、ほかのイベントと同じく画面を閉じると取り消し、連打の扱い（10 節）も同じ。
  - 部品を使うノード（`@component/<名前>`）には書けない（書けるキーのほかなので `invalidNode` を報告して読まない。1.6 節）。締め切りは部品の `body` の根のノードに書き、時刻は `args` で渡す。

どのコンポーネントにも書けるスタイル（`padding`・`width`・`background` など）は 12 節。基本コンポーネントの `props` は 13 節、`list`・`grid`・`async` は 14 節。

### 1.2 データソース

`request`（必須。中身はライブラリでは解釈しない）、`load`（`onAppear` / `manual`、既定 `onAppear`）、`reloadOn`（Store のパスの配列。`state.sort` のように名前空間から書く。`env` を丸ごと書いたときは、ライブラリが進める `env.now` の変化では読み直さない。5.4 節）、`initial`、`paging`（ページ送り。11.2 節。`null` は書かないのと同じ）、`refreshInterval`（一定の間隔で取得し直す秒数か `${式}`。11.3 節。`null` は書かないのと同じ）。

### 1.3 アクション列とアクション

アクション列は、アクション 1 つ・アクションの配列・`{ "do", "finally", "concurrency", "debounceMs" }` のどれか。`concurrency` は `drop`（既定）/ `replace`、`debounceMs` は 0〜600000 の整数。

| `type` | 必須 | その他 |
| --- | --- | --- |
| `setState` | `path`（`state.` を省いたパス。`${}` を含められる） | `value` |
| `reload` | `source` | |
| `loadMore` | `source` | |
| `request` | `request` | `onSuccess`・`onFailure`（アクション列） |
| `navigate` | `route` | `params`、`presentation`（`push` / `modal` / `sheet` / `root`。省略・`null` は `push`。それ以外の値は、文字列でなくても `invalidAction`）、`detents`（`sheet` のときだけ。`medium` / `large` の配列）、`transition`（`push`・`modal` のときだけ。`standard` / `none` / `fade`。省略・`null` は `standard`）、`onResult`（アクション列。1.5 節） |
| `openURL` | `url` | |
| `back` | | `result`（開いた側の `onResult` に返す値。1.5 節） |
| `track` | `name` | `params` |
| `call` | `name` | `args` |
| `if` | `condition` | `then`・`else`（アクション列） |
| `custom` | `name` | `params`、`onSuccess`・`onFailure`（アクション列） |
| `alert` | `title` | `message`、`buttons`（ボタンの配列）、`style`（出し方） |
| `toast` | `message` | |
| `focus` | `id`（ノードの `id` の文字列か `null`。`null` はフォーカスを外す。`${}` を書け、評価した値が空でない文字列でも `null` でもなければ実行のときに `actionFailed`。9 節） | |
| `share` | `text`・`url` の少なくとも一方（`null` でない値） | |
| `copy` | `text`（`null` 不可） | |
| `haptic` | | `style`（`light` / `medium` / `success` / `warning` / `error`。省略・`null` は `medium`） |
| `openSettings` | | （無し） |
| `requestReview` | | （無し） |
| `scrollTo` | `target`（空でない文字列）と、`to`（`top` / `bottom`）か `key` のどちらか 1 つ | `animated`（bool。省略・`null` は `true`）、`align`（`start` / `center`。`key` のときだけ効く。省略・`null` は `start`） |
| `swipeCard` | `target`（空でない文字列）と `direction`（`left` / `right`） | （無し） |

- 必須のキーが無い・形が違うアクションは、`invalidAction` を報告して読み飛ばす。
- `alert` の `style` は出し方で、`alert`（既定。画面の中央のダイアログ。iOS の `alert`、Android の `AlertDialog`）か `actionSheet`（下から出る選択肢の並び。iOS の `confirmationDialog`、Android の下から出るシートの一覧。「写真を撮る / ライブラリから選ぶ / キャンセル」のような選択に使う）。`null` は指定なし（`alert`）。
  - 知らない値・文字列でない値は `invalidAction` を `L.style` に報告して、`alert` として読む（`alert` は読み飛ばさない。新しい版で増える出し方を、古いアプリがダイアログで出せるように）。大文字小文字を区別する。
  - 出すのはアプリのハンドラで、`style` はそのままハンドラに渡す（ボタンの `role`・`onTap`・返す番号は `alert` と同じ）。
  - iPad では、`actionSheet` を押した部品から出すかはアプリが決める。
- `alert` のボタンは `{ "label", "role", "onTap" }`。
  - `label` は必須（`null` は不可。文字列でなくてもよく、評価した値が文字列でなければ、表示は `${}` の埋め込みと同じ規則で文字列にする）、`role` は `default`（既定）/ `cancel` / `destructive`、`onTap` はアクション列。
  - `buttons`・`role`・`message`・`onTap` の `null` は指定なし（ボタンなし・`default`・`null`・何もしない）と同じ。
  - `buttons` が配列でない・ボタンがオブジェクトでない・`label` が無い・知らない `role`・`cancel` が 2 つ以上（iOS のアラートは取り消しのボタンを 1 つしか持てない）のときは、`alert` ごと読み飛ばす。
  - `onTap` の中の誤りは、ボタンの場所（`L.buttons.i.onTap`）で報告し、そのアクションだけを読み飛ばす。
- `share`・`copy`・`haptic`（と、下の `openSettings`・`requestReview`）は、どのアプリでも同じ形で使う OS の機能（共有シート・クリップボード・触覚）。
  - パラメータを評価してアプリのハンドラに渡し、ハンドラが `notHandled` を返す（ハンドラが無いときも）と、ライブラリの画面が OS の標準で処理する（iOS は `UIActivityViewController`・`UIPasteboard`・`UIImpactFeedbackGenerator` / `UINotificationFeedbackGenerator`、Android は `ACTION_SEND` の選択の画面・`ClipboardManager`・`View.performHapticFeedback`）。
  - アプリの出し方にしたいときだけ、ハンドラで処理して `handled` を返す。
  - 写真の選択・位置・カメラのように権限やアプリの事情が絡むものは `custom` のまま。
- `share` の `text`・`url` は評価した値を、`${}` の埋め込みと同じ規則で文字列にして渡す（`null` は空）。評価して両方が空文字なら、`actionFailed` を報告して失敗（空の共有シートを出さない。アプリのハンドラにも渡さない）。iOS は `text` と `url`（URL として読めれば URL）を別々に渡し、Android は空でないものを改行でつないだ 1 つの文にする。共有シートを出したら次へ進み、閉じるのは待たない（何を選んだか・取り消したかは JSON から分からない）。
- `copy` の `text` は評価した値を同じ規則で文字列にして入れる（空文字も入れる）。「コピーしました」は後ろに `toast` で書く（Android 13 以上は OS も知らせを出す）。
- `haptic` の `style` は評価しない。知らない値・文字列でない値は `invalidAction` を `L.style` に報告して、`medium` として読む（`haptic` は読み飛ばさない。新しい版で増える種類を、古いアプリがふつうの反応で鳴らせるように）。大文字小文字を区別する。Android 11 より前は `success` を `medium` と同じ、`error` を `warning` と同じ反応にする（成功・失敗の触覚が無いため）。端末の設定で触覚を切っていれば鳴らないが、処理したことにして続ける。触覚の無い環境（macOS）では `notHandled` のまま（`actionNotHandled` を報告して続ける）。
- `openSettings` は OS のこのアプリの設定画面（通知・位置などの許可を直す所）を開く。キーは要らず、ほかのキーは読み飛ばす（評価もしない）。
  - アプリのハンドラに渡し、`notHandled` なら画面が OS の標準で開く（iOS は `UIApplication.openSettingsURLString`、Android はこのアプリの情報の画面 `Settings.ACTION_APPLICATION_DETAILS_SETTINGS`）。開いたら次へ進み、戻ってくるのは待たない。
  - OS が開けなかったとき（Android で設定の画面が見つからない・断られた）は `failed`（列を止める）。
  - 許可を断られた後に「設定で許可してください」と案内するときに使う（許可そのものを求めるのは `custom`）。
- `requestReview` は OS のレビュー依頼を出す。キーは要らない。
  - 出すか・いつ出すかは OS が決める（年に数回までなど）ので、頼めたら処理したことにして次へ進み、出たか・書いたかは JSON から分からない。
  - アプリのハンドラに渡し、`notHandled` なら iOS は画面が OS の標準で頼む（`AppStore.requestReview(in:)`）。
  - Android の OS 自体にはレビュー依頼の仕組みが無く、ストアのライブラリ（Google Play の In-App Review など）が要るので、ライブラリは依存を足さず、アプリのハンドラで処理する（処理しなければ `actionNotHandled` を報告して続ける）。
  - iOS で前面の画面（シーン）が無いときは `failed`（列を止める）。
  - iOS で開発中は毎回出て、TestFlight では出ない（OS の決まり）。
  - macOS では両方とも `notHandled` のまま。
- `swipeCard` の `target` が無い・空・文字列でない、`direction` が `left` / `right` 以外（大文字小文字も区別）のときは、`invalidAction` を報告して読み飛ばす。
- `scrollTo` の `to` と `key` を両方書く・どちらも無い（`null` だけも含む）・`to` が `top` / `bottom` 以外（大文字小文字も区別）・`animated` が bool でも `null` でもない・`align` が `start` / `center` 以外のときは、`invalidAction` を報告して読み飛ばす。
- `navigate` の `presentation` の意味: `push` は今の画面の上に積む、`modal` はモーダルで開く、`sheet` は下から出るシート（iOS の `presentationDetents` のシート、Android の Material 3 の `ModalBottomSheet`）で開く、`root` は開いているモーダルをすべて閉じ、ナビゲーションの履歴を消して `route` の画面だけにする（ログアウトのあとにホームへ戻すなど。戻る操作で前の画面に戻れない）。実際の遷移はアプリのハンドラが行い、ライブラリは値を評価して渡すだけ。
- `sheet` の `detents` はシートが止まれる高さ。
  - `medium`（画面の半分ほど）と `large`（画面いっぱい）の配列で、書いた順と重なりは意味を持たない。
  - シートはいちばん低い高さで開き、2 つあれば引き上げて広げられる（`medium` だけなら半分の高さ、`large` だけなら画面いっぱいのシート）。
  - 省略・`null`・空の配列は `["medium", "large"]`。
  - 配列でない値は `L.detents`、知らない値・文字列でない要素は `L.detents.i` に `invalidAction` を報告して読み飛ばし、`navigate` は読める高さで開く（読める高さが無ければ既定。新しい版で増える高さを、古いアプリが読める高さで開けるように）。
  - `sheet` でない `presentation` の `detents` は読まない（報告もしない）。
  - アプリのハンドラには、並べ直した高さ（`SduiSheet`）を、開き方 `SduiPresentation` の `sheet` の値として渡す（両 OS とも同じ名前）。
- シートの出し方の項目（今は `detents`）は、`navigate` の上の段に並べる（後から足す項目も同じ段に足す）。iPad の幅の広い画面では、iOS がシートを中央のカードとして出し、高さは使わない（OS の出し方に従う）。
- シートは画面として開くモーダルの 1 つで、`back`・閉じる・下に払う・左上の × はモーダルと同じ（1.5 節）。中の画面は別の画面ドキュメント。
- `navigate` の `transition` は画面の移り方。
  - `standard`（既定）はその OS の標準（iOS は `push` が横から、Android は `push` が Navigation 3 の標準の 0.7 秒で薄れて入れ替わる動き。`modal` はどちらも下から出る）、`none` は動かさずにすぐ切り替える、`fade` は前の画面が薄れて次の画面が浮かび上がる（クロスフェード。両 OS とも 0.22 秒）。両 OS で自然に出せる種類だけを持つ。
  - 開いた画面が持ち、JSON の `back`・閉じるボタン（×）・OS の戻るボタン（Android の 3 ボタンの戻る）で戻るときは、開いたときの逆に動く。
  - 何画面かまとめて閉じるとき（モーダルを中で積んだ画面ごと閉じる・下の画面から送った `back`）は、閉じる画面のうちいちばん下の画面の移り方で動く（`SduiNavigationStack` の `movingEntry`・`transition`）。
  - タブを移るとき・選んでいないタブの履歴が変わるときは、この動きを使わない（タブの切り替えは `tabTransition`）。
  - OS が動かす戻る操作（iOS の左上の戻るボタンと画面の端から払う戻る、Android の予測型の戻るジェスチャー）は、種類によらずその OS の動きのまま（指に付いて動き、途中でやめられる）。
  - 読むのは `push` と `modal` だけで、`sheet`（下から出るシートそのものが動き）・`root`（履歴を入れ替える）の `transition` は読まない（報告もしない。公開前の検査が知らせる）。
  - 文字列でない値・知らない値は `invalidAction` を `L.transition` に報告して `standard` で読み、`navigate` は読み飛ばさない（新しい版で増える種類を、古いアプリが標準の動きで開けるように）。
  - アプリのハンドラには読んだ種類（`SduiNavigationTransition`）を、開き方 `SduiPresentation` の `push`・`modal` の値として渡す。
- 画面としてのモーダルは `navigate` の `presentation: "modal"`（または `"sheet"`）で開き、`back` で閉じる。画面の中のシート・タブの切り替えは、`state` の値（`state.showSheet`・`state.selectedTab`）と `setState` で書く（表示はレンダラのコンポーネント）。
- `navigate` の `onResult` は、開いた画面が `back` の `result` で値を返したときに、開いた側の画面で実行するアクション列（`request` の `onSuccess` と同じく、一時スコープの `result` で返った値を読む）。`navigate` を実行するときには評価せず、そのままアプリのハンドラに渡す（Swift の `onResult:`・Kotlin の `onResult`）。`presentation: "root"` の `onResult` は走らない（戻る先の画面が残らない）ので、空でなければ `invalidAction` を `L.onResult` に報告して捨てる（`navigate` は読み飛ばさない）。
- `back` の `result` は評価して、アプリのハンドラに渡す（Swift の `.back(result:)`・Kotlin の `Back(result)`）。キーを書かなければ値を返さない（`nil` / `null`）。`result: null` は `null` という値を返す。
- 知らない `type` は、`type` 以外のキーをパラメータとしてそのまま持ち、アプリに渡す。
- 組み込みの `type` は今後も増える（増えた `type` は、それまで知らない `type` としてアプリに渡っていたものが、組み込みの規則で読まれるようになる）。アプリ独自のアクションは `custom` と `name` で書く。

### 1.4 画面のタイトルとナビゲーションバー（`navigation`）

```json
"navigation": {
  "title": "${state.product.name}",
  "bar": "visible",
  "back": "auto",
  "actions": [
    { "id": "share", "label": "共有", "icon": "share", "onTap": { "type": "shareSheet", "text": "${state.product.url}" } },
    { "id": "like", "label": "いいね", "icon": "${state.liked ? 'heart.fill' : 'heart'}", "onTap": { "type": "setState", "path": "liked", "value": "${!state.liked}" } }
  ]
}
```

画面のタイトル・戻るボタン・左右のボタンを、画面の中の部品ではなく、各プラットフォームの標準のバー（iOS は NavigationStack のバー、Android は Material 3 の TopAppBar）で描くための値。描くのはアプリのナビゲーション（ライブラリの標準のナビゲーション、またはアプリが自分で書いたもの）で、ライブラリのコアは、式を評価した値（`SduiNavigation.resolve` → `SduiNavigationBar`）を出すだけ。

| キー | 値 | 既定 | 不正なとき |
| --- | --- | --- | --- |
| `title` | 文字列・数値・bool。`${}` を書ける | タイトル無し | 配列・オブジェクトは `invalidNavigation` を報告してタイトル無し |
| `bar` | `visible` / `hidden` | `visible` | 報告して `visible` |
| `back` | `auto`（戻れる画面があれば出す）/ `hidden` | `auto` | 報告して `auto` |
| `barStyle` | `automatic` / `standard` / `transparent` / `scrollEdge`（バーの背景の出し方） | `automatic` | 報告して `automatic` |
| `titleDisplay` | `inline` / `large`（タイトルの出し方） | `inline` | 報告して `inline` |
| `appearance` | `system` / `light` / `dark`（この画面を出している間の見た目） | `system` | 報告して `system` |
| `titleImage` | 題の代わりの画像 `{ "url", "aspectRatio" }`（下） | 画像無し（題の文字） | 報告して画像無し |
| `actions` | ボタンの配列。並びはバーの右側の並び | ボタン無し | 配列でなければ報告してボタン無し |
| `leadingActions` | ボタンの配列。並びはバーの左側の並び（下） | ボタン無し | 配列でなければ報告してボタン無し |
| `search` | 検索欄 `{ "bind", "placeholder", "onChange", "onSubmit", "onCancel" }`（下） | 検索欄無し | オブジェクトでなければ `navigation.search` に報告して検索欄無し |

ボタンは `{ "id", "label", "icon", "badge", "onTap" }`。

- `id`: 空でない文字列（必須）。同じ画面の中で一意。同じ `id` のボタンは、先のものを使い、後のものは `L.id` に報告して読み飛ばす（`id` は正規化せず、コードポイントの並びで比べる）。
- `label`: 文字列・数値・bool（必須。`${}` を書ける）。アイコンで描くときも、読み上げの名前に使う。
- `icon`: アイコンの名前（`schema/icons.json` の名前。`share`・`heart.fill`）か `${}`。
  - 名前の形は「ASCII の小文字で始まり、ASCII の英数字が続く。塗りつぶし版は末尾に `.fill`」。
  - `${` を含む文字列（`$${` の文字そのものも）は式として扱い、名前の形かは評価してから確かめる。それ以外で形が違えば `L.icon` に報告し、アイコン無し（文字で描く）にしてボタンは残す。
  - 名前があるか（その OS で描けるか）は描く側が決める。
  - 描くときは `icon` の部品と同じく、アプリの絵、無ければ同梱の絵（iOS は SF Symbols、Android は Material Symbols）で描き、どちらにも無い名前は文字で描く。
- `badge`: ボタンの右上のバッジ（カートの点数・未読の数など）。決まりはタブの `badge`（18 節）と同じで、`${}` を書け、描くたびに評価する。1 以上の整数は数字（99 を超えたら `99+`）、文字列はそのまま、`true` は印（点）だけ。`null`・`false`・空文字・1 未満の数・整数でない数は出さない。配列・オブジェクト（式の値を含む）は `L.badge` に報告してバッジ無しにし、ボタンは残す。アイコンのボタンは右上に重ね（iOS は赤い丸、Android は Material 3 の `BadgedBox`）、文字のボタンは文字の後ろに並べて描き、読み上げはボタンの名前に続けてバッジの文字を読む（印だけのバッジは読まない。タブと同じ）。
- `onTap`: アクション列（1.3 節）。中の誤りはその場所（`L.onTap.i`）で報告して、そのアクションだけを読み飛ばす。
- オブジェクトでない・`id` が無い・空・文字列でない・`label` が無い・`null`・配列・オブジェクトのボタンは、その場所（`L`・`L.id`・`L.label`）に報告して読み飛ばす。
  - 見る順は、オブジェクトか → `id` → `label` → `id` の重なり → `icon` → `badge` → `onTap`（`label` が読めないボタンは、`id` が重なっていても `L.label` に報告する。`icon` が読めずに残ったボタンも `id` を取る）。
  - 報告の場所の添字は元の配列の添字（読み飛ばしたボタンも数える）。
  - 評価したボタンは `onTap` の場所（`navigation.actions.i.onTap`）を持ち、アクションを実行するときはこの場所を使う。

`leadingActions` は `actions` と同じ形で、読み方・評価・描き方も同じ（上の `L` は `navigation.leadingActions.i`）。違うのは次だけ。

- 戻るボタン（← ・‹）・閉じるボタン（×）がある画面では、それを左端に残し、その右に並びどおりに置く（`back: hidden` なら左端から）。戻るボタンの代わりにはならない。
- `id` は `actions` と合わせて一意。重なったら `actions` のものを使い、`leadingActions` のものは `navigation.leadingActions.i.id` に報告して読み飛ばす。

`titleImage` は、題の文字の代わりにバーの真ん中に出す画像（ブランドのロゴなど）。

```json
"title": "みどり書店",
"titleImage": { "url": "https://cdn.example.com/logo.png", "aspectRatio": 4 }
```

- `url`: 文字列（必須。`${}` を書ける）。評価した値が `null`・空文字なら画像無し（報告しない）、文字列でなければ `navigation.titleImage.url` に報告して画像無し。
- `aspectRatio`: 幅 ÷ 高さ。0 より大きい数値（必須。式は書けない。取得の前に場所を決めるため）。無い・読めないときは `navigation.titleImage.aspectRatio` に報告して画像無し。
- 見る順は、オブジェクトか → `url` → `aspectRatio`（報告は初めの 1 つ）。
- 大きさ: 高さ 32pt / dp、幅は高さ × `aspectRatio`。左右のボタンの間に入らなければ、比を保って縮める。バーの高さは変えない。文字の大きさの設定でも変えない。
- 置き場所: 両 OS とも真ん中（Android は Material 3 の `CenterAlignedTopAppBar`。`titleImage` が読めた画面は、画像を出せずに題の文字になっても真ん中のまま）。
- 絵は、アプリが `image` の部品に渡している画像ローダー（`imageProvider`）で描く（`contentMode` は `fit`、`alt` は `title`）。色は塗り替えない。ローダーを渡していないアプリでは題の文字を出す。取得に失敗したときに何を描くかは `image` と同じくローダーが決める（`alt` の文字を描けば、題の文字の大きさで出る）。
- `title` は、読み上げの名前と、画像を出せないときの文字、iOS の次の画面の戻るボタンの名前に使う。画像を出している間、題の文字は描かない。
- `titleImage` が読めた画面の `titleDisplay` はいつも `inline`（`large` と書いても使わない。報告しない）。
- アプリが自分でバーを描くとき（Android）は、`SduiNavigationBar.leadingItems` を戻る・閉じるボタンの後ろに並べて押されたら `SduiNavigationBarState.tap` に渡し、題は `SduiNavigationBarState.showsTitleImage` が真なら `TitleImage()`、偽なら `title` を描く。題を真ん中に置く画面は `SduiNavigationBar.centersTitle` が真。

評価（`resolve`。描き直すたびに評価し、評価の誤りはそのたびに報告する）:

- `title`: 文字列・数値・bool は `${}` の埋め込み（3 節）と同じ形の文字列。式だけの `title` が `null` ならタイトル無し（報告しない。`"件数: ${x}"` のように文字と混ざっていれば、`null` は空文字として埋め込む）。配列・オブジェクトは `navigation.title` に報告してタイトル無し。空文字は空文字（タイトル無しとは別）。
- `label`: 同じ形。`null` は空文字。配列・オブジェクトは `navigation.actions.i.label` に報告して空文字（ボタンは残す。並びが変わらないように）。
- `icon`: 評価した値が名前の形の文字列ならそのアイコン。`null` はアイコン無し（報告しない）。それ以外は `navigation.actions.i.icon` に報告してアイコン無し。
- `bar`・`back`・`barStyle`・`titleDisplay`・`appearance` は式を書けない（`${}` は知らない値として報告する）。
- `appearance`: この画面を出している間の見た目（明るいアプリの中の、黒い背景の 1 画面など）。`system` は固定しない（テーマ・骨格の `appearance`、それも無ければ端末。15.3 節・18 節）。`light`・`dark` は、テーマ・骨格の `appearance` より勝つ。
  - 画面の中: テーマの色をその見た目で引き（15.3 節）、中の既定の色（文字・入力など）もその見た目で描く。画面の中の部品として描いた入れ子の画面は、自分の `appearance` を読まない（外の画面の見た目のまま）。
  - 画面の外: 標準のホスト（`SduiNavigationHost`・`SduiTabHost`）の中では、選んでいるタブの下の層（シートでない層）のいちばん上の画面の見た目で、画面のバー・タブのバー・状態バーの文字（とアイコン）を描く（`dark` なら明るい文字）。画面がホストに見た目を伝え、ホストがその見た目を掛ける（iOS はホストが `preferredColorScheme` を掛ける。Android はホストが Material の色と状態バーの明暗を掛け、状態バーは固定する前の明暗を覚えて、外れたら戻す）。下のジェスチャー・ボタンの帯の明暗は変えない。標準のホストの外では、画面の中だけを変える。
  - 戻る・タブを替えると、次にいちばん上になった画面の見た目（指定が無ければテーマ・骨格・端末）に戻る。シートの中の画面は、画面の中だけをその見た目にする（シートのバー・状態バー・シートの外は変えない）。
  - 切り替えに動きは付けない。画面を開いたとき・閉じ始めたときに切り替わる。画面を開いた最初の一瞬は、画面がまだ見た目を伝えていないので、テーマ・骨格・端末の見た目のことがある（暗い画面の上に暗い画面を開くと、一瞬明るくなることがある）。
- `barStyle`: バーの背景の出し方。画像をバーの下まで敷く画面（12 節の `ignoresSafeArea`）で使う。
  - `automatic`: OS・アプリの既定（今までどおり）。iOS はスクロールの先頭でバーが透けることがあり、骨格の `navigationBar` の背景（18 節）があればいつも出す。Android はいつも背景を付ける。
  - `standard`: いつも背景を付ける（端まで巻き戻しても透けない）。
  - `transparent`: いつも透かす（文字とボタンだけを描く）。
  - `scrollEdge`: 中身がスクロールの先頭にある間は透かし、下へスクロールして中身がバーの下に潜ったら背景を付ける（最初は透明なバーが、スクロールすると色付きになる）。
    - iOS は中の縦の `scroll`・`list`・`grid` が先頭から下へ動いたかを測り（iOS 18 以降はスクロールの位置と上の余白から動いた量で決め、スクロールがバーの下まで敷いているかに左右されない。iOS 16・17 は中身の先頭が、スクロールが受け取った上の安全領域より上へ動いたかで決める）、`toolbarBackground` の `.hidden` と `.visible` を切り替える（OS の `.automatic` は骨格の背景に負け、iOS 26 以降のガラスのバーでは色の背景を付けないので使わない）。
    - `transparent`・`scrollEdge` の画面では、iOS 26 以降が中の縦のスクロールの上の縁に掛けるぼかしも消す（透かしたバーの下の画像がぼけないように）。
    - Android は中身のスクロールの連鎖で動いた量を足して決め（`SduiNavigationBarState.isScrolled`）、色を動かして切り替える。
    - Android は `scrollTo` のようにスクロールの連鎖を通らない動きでは切り替わらない（iOS は位置で測るので切り替わる。`scrollTo` の後のバーは決めない）。
    - Android は、バーを出す画面が替わったとき（別の画面に移った・読み直して中身を作り直した）に先頭から数え直す。開いた画面から戻って、中身のスクロール位置が残っているときは引き継ぐ（縮んだ大きなタイトルも同じ）。
    - 縦のスクロールが複数あるときは、どれかが潜っていれば背景を付ける（iOS は最後に動いたものの状態。決めない）。
  - 画面の指定が骨格の `navigationBar` の背景の出し方より勝つ（色は骨格のまま）。
    - iOS では外で掛けた `toolbarBackground` の出し方が画面の中のものより勝つので、標準のタブ（`SduiTabHost`）は画面の指定を読んで掛ける。
    - アプリが自分でバーの背景を掛けるときは、`toolbarBackground` の代わりに `sduiNavigationBarBackground(_:)` を使う（直接掛けると `barStyle` が効かない）。
    - Android の標準のホスト（`SduiNavigationHost`・`SduiTabHost`）は、`transparent`・`scrollEdge` の画面だけ中身を画面の上端から置いてバーを重ね、バー（とアプリが空けていない状態バー）の高さを安全領域として中身に渡す。
    - 中身はその分だけ下がり、`ignoresSafeArea` を書いたノードだけがバーの下まで広がる。
    - `automatic`・`standard` の画面はバーの下に中身を置く（重ねない）。
    - バーを隠した画面（`bar` が `hidden`）を重ねずに置くときも、中身を画面の上端から置き、アプリが空けていない状態バーの高さを安全領域として中身に渡す（iOS の安全領域と同じ。中身はその分だけ下がり、`ignoresSafeArea: top` を書いたノードだけが状態バーの裏まで広がる）。
  - `bar: hidden` の画面ではバーを描かない（`barStyle` は読むが使わない。Android のホストは `transparent`・`scrollEdge` なら状態バーの高さだけを渡す）。
  - `bar: hidden` の画面の状態バーの帯は、両 OS で同じに扱う。
    - 縦の `scroll`・`list`・`grid` の中身は、安全領域の上の線で切る（スクロールしても状態バーの裏を通らない。iOS は `ScrollView` の上の縁で切る）。`barStyle` が `transparent`・`scrollEdge` の画面も同じ（Compose のスクロールは自分の枠で切るので、iOS もそろえる）。状態バーの裏まで通すときは、そのノードに `ignoresSafeArea: top` を書く（枠が画面の上端まで広がる）。
    - `barStyle` が `transparent`・`scrollEdge` でない画面では、帯は画面のルート（`body` のノード）の `background`（色かグラデーション）で塗る（すりガラス `material` は帯を塗らない。塗りを広げる 12 節の `backgroundIgnoresSafeArea: top` をルートに書いたときは、帯と同じ量だけ広げ、すりガラスも広げる）。
      - グラデーションは帯とルートの枠を 1 つの範囲として掛ける。
      - ルートに `ignoresSafeArea: top` があれば、ルートの枠ごと広がる。
      - ルートに背景が無い・`cornerRadius`・`blur`・`opacity` を書いたときは塗らない（Android は骨格の `navigationBar` の背景（18 節）があればその色、無ければホストの背景。iOS はホストの背景）。
      - ルートが画面の上端に接していないときの描き方は決めない。
      - ルートが `menu` を持つ・`button` のときは決めない。
      - アプリの画面が `SduiView` の上に自分の部品を置くとき（`SduiView` が画面の上端にないとき）の描き方は決めない（Android の標準のホストは、`transparent`・`scrollEdge` と同じく中身を画面の上端から置き、`SduiView` だけが状態バーの分を空ける。バーを隠す・透かす画面の `SduiView` は画面の上端に置く）。
    - 状態バーの文字の色は決めない。
  - バーの文字とボタンの色は変えない（敷いた画像が暗いなら、テーマか骨格の `appearance` で暗い見た目にする）。
- `titleDisplay`: タイトルの出し方。いつ縮み・いつ広がるかは両 OS で同じにする。文字の大きさ・縮むときの動きの手触りだけは各 OS の標準に従う。
  - `inline`（既定）: バーの中の小さなタイトル（iOS は `.inline`、Android は標準の高さの TopAppBar）。書かない画面も両 OS で同じにするため、iOS でも OS・アプリの既定（最初の画面を大きなタイトルにする）には任せず、画面の指定として `.inline` を掛ける。
  - `large`: バーの下に大きなタイトルを出し、中身を上へスクロールするとバーの中の小さなタイトルに縮む。下へ戻すと大きく戻る。
    - iOS は `.large`（large title）。
    - Android は Material 3 の `LargeTopAppBar` と `exitUntilCollapsedScrollBehavior`。
    - 縮みに合わせるのは画面の中の、自分でスクロールする縦の `scroll`・`list`・`grid` の動き（指で動かしたときも、`scrollTo` で動かしたときも同じ）。
    - 上へ動かすと、先にタイトルが縮みきり、その後で中身がバーの下へ潜る。
    - 指で下へ戻すと、中身が先頭に着いてからタイトルが広がる。
    - `scrollTo` で先頭へ戻したときは、縮んだまま（中身の先頭は小さなバーのすぐ下。そこから指で引くと広がる）。中身がスクロールしない画面では大きいまま。
  - `barStyle` と一緒に書ける。`transparent`・`scrollEdge` では大きなタイトルも透けたバーに出す。大きなタイトルが出ている間は、`transparent` のほかはバーの背景の出し方を OS の標準に任せる（iOS は大きなタイトルの間は背景を透かし、縮みきったら付ける。Android は Material の LargeTopAppBar の色）。`scrollEdge` の背景は、タイトルが縮みきって中身がバーの下へ潜り始めたときに付く（縮んでいる間は付かない。両 OS で同じ）。`bar: hidden` の画面では読むが使わない。
  - Android の標準のホストが描くバー（`SduiTopAppBar`）で効く。アプリが自分でバーを描くときは `SduiNavigationBar.titleDisplay` を読む。
- `search`: バーの検索欄。商品一覧・設定・メッセージの画面のように、OS の標準の検索欄をバーに置く。
  ```json
  "search": { "bind": "query", "placeholder": "メニューを探す", "onChange": { "do": [{ "type": "reload", "source": "items" }], "concurrency": "replace", "debounceMs": 300 } }
  ```
  - `bind`（必須）: 入力を書く `state` の下のパス（`state.` は書かない。`textField` の `bind` と同じ）。`${}` は書けない（画面に 1 つの欄で、組み立てる要が無い）。無い・文字列でない・空・パスとして読めない・`${` を含むときは `navigation.search.bind` に報告して検索欄無し。
  - `placeholder`: 空のときに出す文字。`title` と同じ形（`${}` を書け、`null` は無し。配列・オブジェクトは `navigation.search.placeholder` に報告して無し）。省略は無し（OS の既定の「検索」は出さない。両 OS で同じにするため）。
  - 欄の文字は `bind` の値（評価のたびに読む）。文字列はそのまま、`null`・無いは空、数値・bool は `${}` の埋め込みと同じ形。配列・オブジェクトは `navigation.search.bind` に報告して空。
  - 入力: 打つたびに、`bind` の今の値（上の形の文字）と違えば（コードポイントの並びで比べる）入力全体を文字列として `bind` に書き、その後で `onChange` を実行する（`textField` と同じ。正規化・前後の空白の除去はしない。ほかのアクションが `bind` を変えても `onChange` は実行しない）。`onChange` の `concurrency`・`debounceMs` は 10 節のとおり（検索で取り直すなら `replace` と `debounceMs`）。報告の場所・ゲートのキーは `navigation.search.onChange`。
  - 欄の表示は `bind` の今の値に合わせる。`onChange` が `bind` を書き戻した（前後の空白を除いたなど）ときも、その値になる（両 OS とも Store の今の値を読む）。
  - `onSubmit`: キーボードの確定キー（検索）で実行する。キーボードは下げ、検索中のまま（打ち消しのボタンは残る）。場所は `navigation.search.onSubmit`。
  - `onCancel`: 打ち消し（iOS の「キャンセル」、Android の欄の頭の ←）で、欄を空にし（空でなければ `bind` に空文字を書いて `onChange`）、選択とキーボードを外した後に実行する。
    - 場所は `navigation.search.onCancel`。
    - `onChange` に `debounceMs` があれば、空にした分の `onChange` は待ってから走るので、実際に走るのは `onCancel` が先になる。
    - 検索中に画面を閉じた・タブを替えたときは打ち消しにしない（iOS で `isSearching` が偽になっても実行しない）。
    - 欄の中の ×（文字を消す。欄を選んでいて文字がある間だけ出る）は空文字の入力と同じで、`onCancel` は実行しない。
  - 出し方: タイトルの行の下にいつも出す（スクロールで隠さない）。iOS は `searchable` の `navigationBarDrawer(displayMode: .always)`、Android は Material 3 の検索欄（たたんだ `SearchBar` の形）。打ち消しのボタンは欄を選んでから打ち消すまで出る（キーボードを下げても・ほかの欄に移っても残る。iOS は欄の右の「キャンセル」、Android は欄の頭の ←。選ぶ前の Android の頭は虫めがね）。iOS は欄を選ぶとタイトルの行を畳んで欄を上へ寄せる（OS の標準の動き。Android はタイトルの行を残す）。検索の候補の画面は出さない（結果は画面の中身に JSON で描く）。
  - `bar: hidden` の画面では読むが出さない。Android の戻る操作は欄の打ち消しに使わない（キーボードが出ていれば下げ、無ければ画面を戻す）。
  - Android の標準のホストが描くバー（`SduiTopAppBar`）で効く。アプリが自分でバーを描くときは `SduiNavigationBar.search` を読み、入力・確定・打ち消しを `SduiNavigationBarState` の `searchInput`・`searchSubmit`・`searchCancel` で渡す。
- 戻るボタンは、描くナビゲーションが OS の戻る操作と同じように 1 つ前の画面に戻す（アプリの ActionHandler は呼ばない）。`auto` は、積んだ画面の 2 枚目以降なら戻るボタン（← ・‹）、モーダルの最初の画面なら閉じるボタン（×）を出し、どちらでもない最初の画面では出さない。`hidden` は出さないが、Android の戻るボタン・ジェスチャーは止めない（iOS の標準のバーは戻るボタンを隠すとスワイプで戻る操作も止まる。これは OS の振る舞い）。
- 知らないキーは報告せずに読み飛ばす（17 節）。ノード単体（旧形式）のドキュメントには `navigation` は無い。
- `leadingActions`・`titleImage` は 0.3.0 で足した。前の版のライブラリは報告せずに読み飛ばす（左のボタンは出ず、題は `title` の文字）。
- 表は `schema/samples/navigation/navigation.json`。

### 1.5 ライブラリ標準の画面の遷移（`SduiNavigationStack`）

アプリは `navigate`・`back` を自分のナビゲーションで処理してもよいし（1.3 節）、ライブラリ標準の画面の遷移（iOS は `SduiNavigationHost`、Compose は `sdui-json-native-compose-navigation` の `SduiNavigationHost`）に任せてもよい。標準の遷移は、画面の履歴をコアの `SduiNavigationStack` で決め、iOS は `NavigationStack` とシート、Android は Navigation 3 の `NavDisplay` で描く。

- 履歴は画面の並び。項目は `id`・`route`・`params`・`modal`（モーダルの始まりか）・`sheet`（シートの始まりなら、その高さ）。`id` は最初の画面が 0 で、積むたびに 1 つ進め、消えた番号は使い直さない（同じ `route` を 2 回積んでも、画面の状態を分けられる）。保存から戻した履歴（Compose のプロセスの作り直しの後）は、並びにある最大の番号の次から振る（戻す前に消えた画面の番号は、また使うことがある。並びにある画面の番号とはいつも違う）。
- `navigate` の `presentation`: `push`（と知らない値）は今の画面の上に積む（モーダルの中ならそのモーダルの中）。`modal` はモーダルの始まりとして積む。`sheet` はシートの始まり（`modal` の始まりで、高さ `detents` を持つもの）として積む（中で積んだ画面・閉じ方・左上の ×・上限は `modal` と同じ）。`root` は履歴を `route` の画面だけにする（開いているモーダルも閉じる）。
- `back`: いちばん上の画面を消す（モーダルの最初の画面ならそのモーダルを閉じる）。最初の画面だけのときは何もせず、アプリのハンドラに回す（アプリを抜けるなどはアプリが決める）。
- 閉じる（`dismiss`。iOS のシートを下に払ったとき）: いちばん上のモーダルを、中で積んだ画面ごと消す。モーダルが無ければ何もしない。
- 戻る（`popTo id`。OS の戻るジェスチャーで履歴が縮んだとき）: その画面より上を消す。`id` が無い・いちばん上なら何もしない。
- 左上のボタン（1.4 節の `back: auto`）: モーダルの始まりは ×、最初の画面は無し、それ以外は ←。
- 積める画面は最初の画面を含めて 100 まで（`onAppear` で `navigate` し続ける画面でも止まる）。上限での `navigate`（`root` を除く）は履歴を変えず、アクションは失敗（`failed`）になる。
- `route` が文字列でない `navigate` と、アプリが開かないと決めた `route`（`canOpen`）は、アプリのハンドラに回す。`navigate`・`back` 以外のアクションもアプリのハンドラに回す。
- × はモーダルの始まりの画面に、sdui-json-native でない画面にも出す。中の sdui-json-native の画面の `navigation.back` が `hidden` なら出さない。× は自分の画面から上を閉じる（2 回押しても下の画面は消さない）。
- 画面の中の部品として描いた入れ子の sdui-json-native の画面は、バーに何も出さない。
- シートの描き方: iOS はシートに `presentationDetents` を付け、高さが 2 つあれば掴む所（grabber）を出す。Android は `ModalBottomSheet` で、中で積んだ画面と、シートの中から開いたモーダル・シートは、そのシートの中（次のシートは上に重ねたシート）に出す。下に払う・外を押す・OS の戻る操作は、シートを、中で積んだ画面と中から開いたモーダルごと閉じる（シートの始まりから上を消す。中で積んだ画面から 1 枚だけ戻るのは ← か JSON の `back`）。選んでいないタブのシートは、そのタブを選ぶまで出さない。
- 履歴の保存: Compose は回転・プロセスの作り直しの後も履歴を戻す。iOS はビューが持つ間だけ（プロセスの作り直しの後は最初の画面から）。
- 結果の受け渡し（「住所を選んで戻る」など）:
  - `onResult` が空でない `navigate`（`root` を除く）で開いた画面は、結果を待つ（`navigate` を送った画面がいちばん上でないとき、たとえば `request` を待つ間に別の画面を開いていたときは待たない。送った画面でない画面で `onResult` を走らせない）。開いた側は、その画面のすぐ下の画面（並びは上からしか縮まないので、結果を待つ画面より先に開いた側が消えることは無い）。
  - 結果を待つ画面から `result` 付きの `back` を送ると、その画面から上を閉じ、すぐ下の画面への結果（受け取る画面の `id`・`onResult`・評価した `result`）を預かる。上に積んだ画面が待っていた結果は捨てる。
  - 受け取る画面の中の `SduiView`（入れ子でないもの）が結果を受け取り、その画面の `state` で `onResult` を実行する（一時スコープは `result` だけ。`navigate` を書いた所の `item` などは見えない。報告の場所は `onResult`。連打の扱いのゲートは `onResult` の列ごと）。
    - 入れ子の `SduiView`（画面の中の部品として描いた画面）から送った `navigate` は、`onResult` を捨てて開き、`invalidAction`（場所 `onResult`）を報告する（`onResult` は入れ子の画面の `state` に向けて書いてあるので、外の画面の `state` で走らせない。開いた画面が値を返しても何も走らない）。
    - Android で受け取る画面が描かれていない間に届いた結果は、描かれたときに受け取る。受け取った結果は消え、2 回は走らない。
  - 預かる結果は 1 つまで。受け取る前に次の結果が来たら置き換える。受け取る画面が履歴から消えたら捨てる。
  - `result` の無い `back`・× ・下に払う・外を押す・OS の戻る操作（`dismiss`・`popTo`）・`root` では返さない（`onResult` は走らない）。`onResult` を付けずに開いた画面の `result` は捨てる。最初の画面での `back` は、`result` があってもアプリのハンドラに回す。
  - 結果を待つことと受け取る前の結果は保存しない（Compose で回転・プロセスの作り直しの後に値を返しても、`onResult` は走らない）。アクション列は保存できる形にしないので、Compose は結果を待っていた画面だけを覚え、その画面が `back` で値を返したら、画面を閉じたうえで `back` を失敗にして捨てたことを報告する（`actionFailed`。列はそこで止まり `finally` は走る。値を返さない `back`・← ・× はいつもどおり）。iOS は履歴をプロセスの作り直しの後に戻さないので起きない。
  - `navigate`・`back` を自分のナビゲーションで処理するアプリには、`onResult` と評価した `result` がそのまま届く。受け取る画面で `onResult` を実行するには、自分の履歴に `SduiNavigationStack` を使い、画面の `SduiView` に `SduiNavigationResults` を渡す（iOS は `.sduiNavigationResults(_:)`、Compose は `LocalSduiNavigationResults`。入れ子の `SduiView` は受け取らない）。
- 表は `schema/samples/navigation-stack/stack.json` と、結果の受け渡しの `results.json`。Lean の模型（`formal/navigation`）が決めた `model-random.json` は、出来事をでたらめに当てた列で両方を比べる（結果は開いた画面に届く・1 回だけ受け取る・最初の画面は消えない、などを証明した）。

### 1.6 画面の中で使い回す部品（`components`）

同じカード・同じ一覧の行を画面の中で何度も書かないように、ルートの `components` に部品を書き、ノードの `type` に `@component/名前` と書いて使う。部品は画面と一緒に配るか、いくつもの画面で使う部品を画面とは別の JSON（部品の束。下の「部品の束」）にまとめて配る。

```json
{
  "components": {
    "menuRow": {
      "args": { "title": "無題", "price": 0 },
      "body": { "type": "row", "children": [
        { "type": "text", "props": { "text": "${args.title}" } },
        { "type": "text", "props": { "text": "${args.price} 円" } }
      ] }
    }
  },
  "body": { "type": "list", "props": { "items": "${data.menu}" },
    "template": { "type": "@component/menuRow", "args": { "title": "${item.name}", "price": "${item.price}" } } }
}
```

- 定義は `args`（受け取る引数の名前と既定値。省略は `{}`）と `body`（中身のノード。必須）と `argTypes`（引数の種類の宣言。下の「引数の種類の宣言」）だけを持つ。既定値の `${}` は評価しない（文字のまま渡す）。
- 使うノードに書けるのは `type`・`args`・`id`・`visible`・`sticky`・`transition`・`appear`・`swipeActions`（14.1 節。行を部品にしたとき、払うボタンは使う側に書く）だけ。ほかのキー（`props`・`children`・`on*` など）は報告して読まない。押したときの動きは部品の中に書くか、部品を `column` などで包んで書く。
- 読み込むとき、使う所に部品の `body` を展開する。展開したノードの場所は使う所の場所（`body.children.2`）。ほかのノードと同じく、報告の場所は元の JSON の添字（6 節）で、描くときの場所（イベント・データソース）は読めた子の添字で数える。`id`・`transition`・`appear` は使う側に書けばそれを、無い・`null`・読めない（報告する）なら部品の中身のルートのものを使う。`visible`・`sticky` は使う側のものだけを使う（中身のルートには書けない）。
- `args` の値は、使う側のスコープ（`list` の `item`・`index` などを含む）で評価する。部品の中は `args` だけを一時スコープにして描き、使う側の `item`・`index`・外側の部品の `args` は見えない。`state`・`data`・`env` は画面のものがそのまま見える（使う所の祖先のノードの `data`（11.1 節）も見える。部品ごとの `state` は無い）。使う側が書かなかった引数は既定値になる。`null` と書いた引数は `null` のまま。
- 名前は正規化せずに比べる（NFD の「か + U+3099」と NFC の「が」は別の部品。1 つの `components` に正規等価な名前は並べられない。両実装とも、読むときに最初の綴りの名前で後の定義を持つ。8 節）。空の名前も、定義してあれば `@component/` で使える。`@component/` は大文字小文字を区別する（`@Component/…` はアプリのカスタムコンポーネント）。
- 報告はどれも `invalidNode`。部品の中身の誤りは、定義の場所（`components.<名前>.body…`）に 1 回だけ報告し、使う所では報告しない（使っていない部品も確かめる）。中身の中で使う部品は、使う所に書けるキー・名前・引数を確かめ、中身は展開しない。
  - `components` に無い名前は、使う所の `type` に報告して、そのノードを読み飛ばす。`body` が無い・読めない部品を使う所は、黙って読み飛ばす。
  - 部品が宣言していない引数は `args.<名前>` に報告して除く。`args` がオブジェクトでなければ報告して `{}`。
  - 中身のルートを部品にはできない（`components.<名前>.body.type` に報告して、その部品の中身は無いものとする）。中身のルートの `visible`・`sticky`・`swipeActions` は報告して読まない（式も確かめない）。
- 展開の上限: 部品の中で、展開している途中の部品をまた使ったら（循環）、その使う所の `type` に報告して読み飛ばす。
  - 入れ子は 8 段まで（画面から使った部品が 1 段目）で、9 段目を報告して読み飛ばす。
  - 1 つの画面で部品を展開するのは 1000 回まで（`list` の `template` は項目の数によらず 1 回）で、1001 回目から報告して読み飛ばす。
  - 展開して作るノードは 1 つの画面で 10000 個まで（中身の大きい部品を何度も使っても木が膨らみすぎないように）で、10001 個目から読み飛ばし、最初に読み飛ばしたノードの場所に 1 回だけ報告する。
  - 展開したあとの木のノードの深さ（根が 1。部品の使い方は中身のルートに置き換わるので数えない）は 512 段まで（手で書いた JSON が入れ子の上限で届く深さを超えないように）で、部品の中で 513 段目になるノードを読み飛ばし、最初に読み飛ばしたノードの場所に 1 回だけ報告する。
  - 数える順は、ノードの子 → スロット（キーの UTF-16 の順）の深さ優先。
- 表は `schema/samples/parse/components.json`（Lean の模型 `formal/components` が決めた `components-model-random.json` も）。

#### 引数の種類の宣言（`argTypes`）

部品を置く人が、JSON や式を見ずに引数を埋められるように、引数ごとに値の種類・選択肢・範囲・呼び名を書ける。使うのはエディタ（宣言に合う欄を出す）と公開前の検査だけで、アプリは読まない（中身を確かめず、値も変えない。合わない値もそのまま渡る）。宣言の無い引数は、名前と既定値から欄を決める。

```json
{ "args": { "title": "新着", "sort": "new", "count": 10 },
  "argTypes": {
    "title": { "type": "text", "label": "見出し", "required": true },
    "sort": { "type": "choice", "label": "並び順", "options": [["new", "新しい順"], ["best", "売れている順"]] },
    "count": { "type": "number", "label": "件数", "min": 1, "max": 20, "description": "多いと下が遠くなります" } },
  "body": { "type": "text", "props": { "text": "${args.title}" } } }
```

| キー | 意味 |
| --- | --- |
| `type`（必須） | `text`（文字か数）・`number`・`boolean`・`choice`（`options` の値のどれか）・`color`（`#RRGGBB` などか `@color/<名前>`）・`image`・`url`（URL の文字）・`screen`（画面の名前。`navigate` の `route`）・`product`・`collection`（アプリの決めた商品・コレクションの名前の文字） |
| `label`・`description` | 欄の呼び名と、添える説明 |
| `required` | 真なら、既定値も渡した値も空（`null`・空文字）の所を検査が知らせる |
| `options` | `choice` の `[値, 呼び名]` の並び（`choice` には必須。値は文字列） |
| `min`・`max` | `number` の範囲（どちらもその値を含む） |

- 検査は、使う所の固定の値と既定値を見る。`${}` のある値は見ない。`null` は「指定なし」とみなす。
- 0.2.x までのライブラリは、`argTypes` を知らないキーとして `invalidNode` を報告し、そのまま描く（見た目も値も変わらない）。

#### 部品の束（`SduiComponentLibrary`）

いくつもの画面で使う部品は、画面とは別の JSON にまとめて配れる。アプリがそれを取得・キャッシュし（ライブラリは HTTP を叩かない）、`SduiComponentLibrary.parse` で読んで、画面のパース（`SduiDocument.parse` の `componentLibrary`）や画面の読み込み役（`SduiScreenLoader` の `componentLibrary`。`SduiScreenView` の `componentLibrary` も同じ）に渡す。束そのものの `issues` は、束を読んだアプリが報告の口へ流す（画面のパースでは流さない）。スキーマは `$defs/componentLibrary`。

```json
{ "version": 1, "components": {
  "menuRow": { "args": { "title": "無題" }, "body": { "type": "text", "props": { "text": "${args.title}" } } } } }
```

- ルートに書けるのは `version`（省略は 1。`null` を含む読めない値は `invalidVersion`（画面の `version` と同じ）、新しい版は `unsupportedVersion` を報告して読める範囲で読む）と `components`（画面の `components` と同じ形・同じ読み方）だけ。ほかのキーは `invalidNode` を報告して読まない。ルートがオブジェクトでなければパースの失敗。
- 束の誤りは、束をパースしたときに束の `issues` に 1 回だけ出す（場所は束の JSON の中。`components.<名前>.body…`）。使う画面のパースでは、束の部品の中身の誤りを報告しない（展開の上限・循環は、ほかの部品と同じく画面の報告に出す）。
- 画面の `@component/名前` は、画面の `components` に同じ名前があればそれを、無ければ束の部品を使う。画面の部品の中で使う部品も同じに探す。
- 束の部品の中で使う部品は、束の中だけから探す（使う画面の部品で中身が変わらないように）。束をパースするときも束の中だけで確かめる。画面の部品と束の部品は、名前が同じでも別の部品として循環を数える。
- 引数・一時スコープ・展開の上限は、画面の部品と同じ（上限は画面ごとに、画面と束の部品を合わせて数える）。
- 部品は画面をパースするときに展開するので、束を差し替えても、パース済みの画面は変わらない。アプリは、画面を読む前に束を用意する（束が変わったら画面をパースし直すのは、束を渡す側）。束は中身で比べられる（同じ JSON から読んだ束は等しい）。
- 使った束の部品の中身が `env.now` を読めば、その画面は `env.now` を読む画面になる（5.4 節。引数の既定値の `${}` は評価しないので見ない）。
- 表は `schema/samples/parse/component-library.json`。

## 2. Store

ルートは `{ "state", "data", "env" }`（ほかにノードの `data` の置き場所 `nodeData` があるが、式からは見えない。11.1 節）。パスは名前空間から書く（`state.form.email`）。書けるのは `state` の下だけで、それ以外への書き込みはエラー。パスの途中が無い・`null` ならオブジェクトを作って進む。配列は範囲内の添字の置き換えだけができ、末尾への追加はしない。

パスの区切りが `0` か「0 で始まらない 9 桁までの ASCII の数字」のときだけ、配列の添字として読む（`01`・`-1`・全角数字は添字ではない）。

パスは `.`（U+002E）のコードポイントで区切る。文字（書記素）単位では区切らないので、`.` の直後に結合文字・ZWJ・異体字セレクタがあってもそこで区切る（`a.\u0301b` は `a` と `\u0301b`）。全角の `．` は区切りではない。空の区切り（`a..b`、先頭・末尾の `.`）を含むパスは読めない。表は `schema/samples/paths/`。

### 2.1 `state` の保存と復元

画面の回転・プロセスの作り直しのときだけ `state` を戻す（設計の決定 5）。アプリを起動し直したとき・同じプロセスの中で画面を開き直したときは、文書の初めの値から始める。`data`・`env` は保存しない（データソースは取り直し、`env` はアプリが渡し直す）。

- 保存する文字列は `{"initial": 文書の初めの state, "state": 今の state}` の正規化した JSON（3 節と同じ。キーを UTF-16 の順に並べ、空白なし）。
- UTF-8 で 65,536 バイトを超えるときは保存しない（`invalidState` を報告。戻すときは初めの値）。
- 保存する文字列の入れ子が 5.5 節の上限（512 段）を超えて読み戻せないときも、保存しない（`invalidState` を報告。戻すときは初めの値）。`setState` は深さ 512 の `state` を通す（9 節）が、`{"state": …}` で包むと 1 段深くなるため。
- 戻すのは、読めて、`initial` が今の文書の初めの `state` と同じ（型まで同じ値。5 節の `==` と同じく `0` と `-0`、`1` と `1.0` は同じ。キーも文字列もコードポイントで比べ、正規化しない）ときの `state` だけ。違うとき（サーバが画面を変えた）は報告せずに初めの値で描く。
- 先に形を確かめる。読めない（入れ子の深さが 5.5 節の上限を超えるときを含む）・大きすぎる・オブジェクトでない・`initial` か `state` が無い・`state` がオブジェクトでないときは、`initial` が違っても `invalidState`（場所 `state`）を報告して初めの値で描く。ほかのキーは無視する。
- Compose: `SduiView` の呼び出しの場所ごとに `SaveableStateRegistry`（`rememberSaveable` と同じ保存先）に保存する。回転では画面のモデル（`ViewModel`）ごと残るので、保存した値は使わない。
- Compose: 回転・履歴から戻ったとき（モデルが残っているとき）にドキュメントが替わっていれば、保存した値は使わず初めから作る。
- iOS: `SduiView(document:env:restorationID:)` に `restorationID` を渡したときだけ、`SceneStorage` に保存する（回転ではビューの状態がそのまま残る）。保存した値は別のプロセスで保存したものだけを戻す。ID は画面の履歴の項目ごとに一意にする（開くたびに新しい ID を作り、ナビゲーションの履歴と一緒に保存する）。戻すかを決めるまで中身は描かない（ノードの `onAppear` は戻した後）。上に画面を積んで隠れている間の変化は保存しない。
- 大きすぎるときの報告は、保存のたびに重ねず画面ごとに 1 回。

表は `schema/samples/state/`（`snapshot-model-random.json` は Lean の模型 `formal/snapshot` が決めた）。

### 2.2 描き直す範囲

`state` が変わったとき、レンダラは画面全体ではなく、変わったキーを読むノードだけを描き直す（スクロールの様子（13.8 節）・絞り込みを書くたびに、大きな画面をまるごと評価し直さない）。見た目は画面ごと描き直したときと同じで、変わるのは描き直す手間だけ。

- キーは `state` のすぐ下のキー（`state.cart.items` なら `cart`）。それより深くは分けない（同じキーの下の別の値が変わっても描き直す）。変わったかは、前に描いた `state` と、すぐ下のキーごとに式の `==`（5 節。NFC と NFD は別、`1` と `1.0`・`0` と `-0` は同じ）で比べる。増えた・消えたキーも変わったとみなす。`state` がオブジェクトでなくなった（なくなっていた）ときは画面ごと描き直す。
- ノードが読むキーは、描くときに評価する式（自分の `props`・`visible`・`sticky`・`menu` と `swipeActions` の見出し・ほかのキー・部品の `args`、子とスロットの `visible`・`sticky`。`env.now` と同じ所。5.4 節）と、締め切りのイベントを持つノードの `expiresAt`（1.1 節）の `state.<キー>`・`state['<キー>']` と、`props` の `bind`（`state` の下のパスの先頭）で決める。
  - `state` を丸ごと使う式・`state[式]` で引く式・式で書いた `bind` は、どのキーも読むとみなす。
  - イベントのアクション列と `data` の `request` は描くときに評価しないので見ない（実行するときの今の値で評価する）。構文エラーの式は読まないとみなす。キーはコードポイントの並びで比べる。
- 描き直すのはそのノードだけで、子孫は、自分が読むキーが変わったときだけ描き直す（子の `visible`・`sticky` に書いたキーは、並べる親も読むので親も描き直すが、そのキーを読まない兄弟や子孫は描き直さない）。画面の `navigation` は `state`・画面の `data`・`env` のどこが変わっても評価し直す。
- 画面の `data` も同じ決め方で描き直す。キーは `data` のすぐ下のキー（データソースの名前。`data.feed.value` なら `feed`）で、ノードが読むキーは上と同じ所の `data.<キー>`・`data['<キー>']` と、`async` の `source`（その名前のデータソースの値で描くスロットを決める。14.2 節）で決める（`bind` は `state` の下なので見ない）。
  - `data` を丸ごと使う式・`data[式]` で引く式は、どのキーも読むとみなす。
  - 取得のたび・`append` の流し込み（11 節）のたびに、そのデータソースを読むノードだけを描き直す。
  - ノードの `data` の中から同じ名前で引く式は、外側の画面の `data` の同じ名前が変わっても描き直す（多めに描き直すのは見た目を変えない）。
- アプリが渡す `env` も同じ決め方で描き直す。キーは `env` のすぐ下のキー（`env.locale` なら `locale`）で、ノードが読むキーは上と同じ所の `env.<キー>`・`env['<キー>']` で決める。
  - `env` を丸ごと使う式・`env[式]` で引く式は、どのキーも読むとみなす。
  - 文言を引く `t`（16 節）は `env.locale` を読むとみなす（言語を切り替えるアプリは `env.locale` を変える）。
  - アプリが足した関数は、引数だけで値が決まるとみなす（`env` を引数で渡さずに読む関数は、変わっても描き直さない）。
  - `env` がオブジェクトでなくなった（なくなっていた）ときは画面ごと描き直す。
  - `now` だけが変わったときの決め方は 5.4 節（締め切りのイベントを持つノードも描き直す）。
  - `now` とほかのキーが一緒に変わったときは、`now` を読むノード（5.4 節）と、ほかの変わったキーを読むノードを描き直す。
  - 表は `state-reads.json` の `envNodes`（読むキー）と `envChanges`（変化から描き直すもの）。
- ノードの `data`（11.1 節。置き場所 `nodeData` の `{ 持ち主: { 名前: 値 } }`）も同じ決め方で描き直す。変わったデータソースの名前を持ち主ごとに上と同じに比べて集め、その名前を読むノードだけを描き直す（持ち主は分けない。同じ名前なら、ほかのノードの `data` や画面の `data` を読むノードも描き直すが、見た目は変えない）。取得前の値を書いたとき（遅延描画の項目が出るたび）も同じ。`nodeData` や、変わった持ち主の値がオブジェクトでない（でなくなった）ときは画面ごと描き直す。
- 判定はコアの `SduiStateReads`（`SduiNode.stateReads`・`SduiNode.dataReads`・`changedKeys`・`changedNodeDataNames`）、表は `schema/samples/screen/state-reads.json`（`nodes`・`dataNodes`・`changes`・`nodeDataChanges`）。読むキーの値が同じなら式の値が同じになることは Lean の模型 `formal/expression`（`Reads.lean`）で証明し、模型が決めた表を `schema/samples/screen/reads-model-random.json` に置く。

## 3. `${}` の埋め込み

- 文字列全体が 1 つの `${式}` なら、式の値をそのまま使う（型を保つ）。
- 文字や他の `${}` と混ざっていれば文字列になる。埋め込みは `null` → 空文字、bool → `true` / `false`、数値 → 4 節の表現、配列・オブジェクト → 正規化した JSON（キーを UTF-16 の順に並べ、空白なし）。
- `$${` は `${` という文字そのもの。左から読む（`$$${x}` は `$` と `${x}` という文字）。
- `${` の後、式の文字列リテラル（`'…'`）の外にある最初の `}` までを式とする。閉じていなければ、`${` から後ろをそのまま文字として残し、`expressionSyntax` を報告する。
- 構文エラーの式は `null` として扱い、報告する。

## 4. 数値の文字列表現

JavaScript の `Number#toString` と同じ。整数なら小数点なし（`1.0` → `1`）、`-0` は `0`。絶対値が 10^-6 未満か 10^21 以上のときだけ指数表記（`1e-7`、`1e+21`）。それ以外は最短で元の値に戻る桁数の 10 進表記。

## 5. 式言語

### 5.1 字句

- 空白: スペース・タブ・改行・CR
- 数値: `123`・`1.5`（指数表記・先頭の `.` は書けない。前の `0` は書いてよい: `007` は 7）。`.` の後が数字でなければ数はそこまでで、`.` はメンバーの `.`（`1.a` は `1` の `.a`、`1. 5` は `1` の `.5`、`1.5.0` は `1.5` の `.0`。どれも `null`）。最も近い倍精度の数に丸め、有限でなければ（`1` の後に `0` が 309 個など）構文エラー
- 文字列: `'…'` だけ。エスケープは `\'`・`\\`・`\n`・`\t`
- 名前: `[A-Za-z_][A-Za-z0-9_]*`。`null`・`true`・`false` は予約語。ASCII 以外のキーは `state['名前']` で引く
- `.` の後の数字だけの並びは、メンバー名として読む（`items.0`）。`.` の前後には空白を書いてよい（`state . n` は `state.n`、`items. 0` は `items.0`）。`.` の後の名前は予約語でもよい（`state.null` はキー `null`）

### 5.2 構文と優先順位（低い順）

`a ? b : c` → `??` → `||` → `&&` → `==` `!=` → `<` `<=` `>` `>=` → `+` `-` → `*` `/` `%` → 単項 `!` `-` → `.name` `[式]` → 関数呼び出し `name(引数, …)`（名前に対してだけ）

### 5.3 評価

- 名前は `state`・`data`・`env` と一時スコープ（`item`・`index`・`result`・`args`・`link`（`text`・`markdown`・`html` の `onLink` の中。13.6・13.7 節）・`page`（`paging` を書いたデータソースの `request` の中。11.2 節））から引く。内側が優先。無ければ `null`。
- `.name` は、オブジェクトならキー、配列なら添字（2 節の添字の文字列。`state.items.0`）。
- `[式]` は、オブジェクトなら文字列のキー、配列なら 0 以上の整数の数値。文字列で配列は引けない（`state.items['0']` は `null`）。
- キーはコードポイントの並びが完全に同じものだけが当たる（正規化しない。NFD の「が」のキーは NFC の「が」で引けない）。
- それ以外・範囲外は `null`。
- 真偽: `null` と `false` だけが偽（`0`・`''` は真）。`!`・`&&`・`||` は bool を返す。`&&`・`||`・`??`・`?:` は短絡評価。
- `==` / `!=`: 型が違えば等しくない（`'1' == 1` は `false`）。数値は整数・小数を区別しない。文字列はコードポイントの並びで比べ、正規化しない（NFC の「が」と NFD の「か + U+3099」は等しくない）。配列・オブジェクトは中身で比べる（キーも正規化しない）。NaN（アプリの値から入りうる）はどの値とも、自分とも等しくない（IEEE 754 と同じ。`contains`・`remove`・`toggle`・`filter` も `==` で比べるので、NaN は見つからない）。
- `<` `<=` `>` `>=`: 数値どうしか文字列どうし（UTF-16 のコード単位の順）だけ。それ以外は `false`。片方が NaN（アプリの値から入りうる）なら、4 つとも `false`（IEEE 754 と同じ）。
- `+`: 数値どうしは足し算、文字列どうしは連結。それ以外は `null`（暗黙の変換をしない）。
- `-` `*` `/` `%`: 数値どうしだけ。`/`・`%` の 0 割りは `null`。`%` は割られる数の符号（`-7 % 2` は `-1`）。結果が有限でなければ `null`。
- `a ?? b`: `a` が `null` のときだけ `b`。

### 5.4 関数

組み込み関数が優先し、次にアプリが登録した関数を引く。どちらにも無ければ `null` と `unknownFunction`。アプリの関数が失敗したら（Kotlin で例外を投げたら）`null` と `functionFailed`。引数の数・型が合わなければ `null`。

| 関数 | 結果 |
| --- | --- |
| `length(x)` | 文字列はコードポイントの数（❤️ は 2、NFD の「が」は 2）、配列・オブジェクトは要素数 |
| `isEmpty(x)` | `null`・空文字列・空配列・空オブジェクトなら `true`、他の値は `false` |
| `lowercase(s)` / `uppercase(s)` | ロケールに依存しない、コードポイントごとの変換（`straße` → `STRASSE`。文脈の規則は使わず `ΟΔΟΣ` → `οδοσ`） |
| `trim(s)` | 前後の Unicode White_Space（全角スペース U+3000 を含む）を除く。U+200B（ゼロ幅スペース）は White_Space ではないので残す |
| `replace(s, a, b)` | `s` の中の `a` を、前から重ならずに全部 `b` に置き換えた文字列（`replace(state.zip, '-', '')`）。UTF-16 のコード単位の並びで探し、正規化しない（NFC の「が」は NFD の「か + U+3099」に当たらない。NFD の中の「か」には当たり、残った U+3099 は前の文字に付く）。`a` が空文字なら `s` のまま。引数が 3 つの文字列でなければ `null`。結果が 5.5 節の文字列の長さの上限を超えたら `null` と `evaluationStepLimit`。組み込みなので、アプリが同じ名前の関数を登録していても組み込みが呼ばれる |
| `substring(s, from)`・`substring(s, from, to)` | 文字列の `from` 番目から `to` 番目の手前までの部分（`to` を省くと最後まで）。番号はコードポイントで数え（`length` と同じ。❤️ は 2、NFD の「が」は 2 で、途中で切れば結合文字・異体字セレクタだけが残る）、`slice` と同じく負の添字は末尾から、範囲の外は端に収め、`to` が `from` 以下なら空文字。文字列でない・添字が整数でなければ `null`（例：`substring(replace(state.zip, '-', ''), 0, 3)` で郵便番号の上 3 桁） |
| `contains(a, x)` | 配列なら `==` で要素を探す。文字列どうしなら部分文字列か（空文字列は常に含まれる） |
| `toNumber(x)` | 数値はそのまま。文字列は前後の空白（`trim` と同じ）を除いて `-?[0-9]+(\.[0-9]+)?`（ASCII の数字だけ）なら最も近い数値（IEEE 754 の最近接・偶数丸め。小さすぎれば符号付きの 0）。全角数字・桁区切り（`1,000`）・指数（`1e3`）・先頭の `+`・`.5`・`1.` と、有限でない結果は `null`。ほかの型も `null` |
| `t(key, 値…)` | アプリが渡す文言の表から `key` の文言を引き、`{0}`・`{1}`… を 2 つ目・3 つ目…の引数で置き換える（16 節）。無いキーは `null` と `missingString` |
| `matches(s, pattern)` | 文字列 `s` の全体が正規表現 `pattern` に当たるか（5.6 節）。パターンの誤りは `null` と `invalidPattern` |
| `append(a, x)` | 配列 `a` の末尾に `x` を足した配列 |
| `remove(a, x)` | `a` から `==` で `x` と等しい要素をすべて除いた配列 |
| `toggle(a, x)` | `a` が `x` を含んでいれば `remove(a, x)`、含んでいなければ `append(a, x)`（複数選択のチェックに使う） |
| `concat(a, b)` | 2 つの配列をつないだ配列 |
| `slice(a, from)`・`slice(a, from, to)` | `from` 番目から `to` 番目の手前までの部分（`to` を省くと最後まで）。負の添字は末尾から数える（`-1` は最後の要素）。範囲の外は端に収め、`to` が `from` 以下なら空の配列。添字が整数でなければ `null` |
| `formatNumber(x)`・`formatNumber(x, 桁)` | 数値を 3 桁ごとに `,` で区切った文字列（`1234.5` → `"1,234.5"`）。`桁`（0〜20 の整数）を渡すと、小数をその桁で四捨五入して 0 で埋める（`formatNumber(12, 2)` → `"12.00"`）。下の「数値の整形」 |
| `formatDate(値, 書式)`・`formatDate(値, 書式, 言語)`・`formatDate(値, 書式, 言語, 時差)` | 日付・日時を書式どおりの文字列にする（`formatDate('2026-11-23T10:00:00Z', 'M/d(E) H:mm', 'ja', '+09:00')` → `"11/23(月) 19:00"`）。下の「日付の整形」 |
| `timestamp(値)` | 時差の付いた日時の文字列（`'2026-11-23T10:00:00Z'`）を、エポックからのミリ秒の数値にする。下の「時刻の差」 |
| `durationParts(差)` | ミリ秒の差を `{days, hours, minutes, seconds}` に分ける（`durationParts(90061000)` → `{"days": 1, "hours": 1, "minutes": 1, "seconds": 1}`） |
| `formatDuration(差, 書式)` | ミリ秒の差を書式どおりの文字列にする（`formatDuration(8130000, 'HH:mm:ss')` → `"02:15:30"`） |
| `relativeTime(時刻, 今)`・`relativeTime(時刻, 今, 言語)` | `時刻` が `今` からどれだけ前・後か（`"3分前"`・`"in 2 hours"`） |
| `formatCurrency(x, 通貨)` | 金額の文字列（`formatCurrency(1200, 'JPY')` → `"¥1,200"`、`formatCurrency(-12.5, 'USD')` → `"-$12.50"`）。下の「数値の整形」 |
| `move(a, from, to)` | `from` 番目の要素を抜いて `to` 番目に入れた配列（並べ替え）。どちらかの添字が 0〜要素数 − 1 の外なら元の配列のまま（`setState` で一覧を消さないように）。添字が整数でなければ `null` |
| `filter(a, パス, x)` | 要素の中の `パス`（`'meta.tier'` のようなドット区切りの文字列）の値が `==` で `x` と等しい要素だけの配列（並びは元のまま。`filter(state.items, 'category', state.selected)`）。パスが無い要素・オブジェクトでも配列でもない要素は、その値を `null` として比べる。パスが文字列でない・空・空の区切り（`a..b`）を含むなら `null` |
| `sortBy(a, パス)`・`sortBy(a, パス, 'desc')` | 要素の中の `パス` の値で並べ替えた配列。比べ方は `<` と同じ（数値は大小、文字列は UTF-16 のコード単位の順。ロケールの照合順は使わない）。数値の要素、文字列の要素、それ以外（`null`・真偽値・配列・オブジェクト・パスが無い。アプリの値から入る有限でない数も）の順にまとめ、それ以外は元の並びのままいちばん後ろに置く。同じ値の要素は元の並びを保つ（安定）。`'desc'` は数値どうし・文字列どうしの順だけを逆にする（まとまりの順と、同じ値の要素の並びは変えない）。3 つ目の引数は `'asc'` か `'desc'` だけで、ほかは `null`。パスの読めないときは `filter` と同じく `null` |
| `every(a, パス, x)`・`some(a, パス, x)` | 要素の中の `パス` の値が `==` で `x` と等しいかを、`every` はすべての要素について、`some` はどれか 1 つについて確かめる真偽値（要素の値の読み方とパスの読めないときは `filter` と同じ）。空の配列は `every` が `true`、`some` が `false`。「全部に値がある」は「値の無いものが無い」で書く（`!some(state.items, 'size', null)`）。`every(state.items, 'size', null)` は「全部に値が無い」 |

配列の関数（`append`〜`sortBy`）は新しい配列を返し、元の値（`state` など）は変えない（`every`・`some` は真偽値を返す）。

- 書き換えるには結果を `setState` で書く（`{"type": "setState", "path": "selectedTags", "value": "${toggle(state.selectedTags, item.id)}"}`）。
- 1 つ目の引数（`concat` は両方）の `null` は空の配列として読む（まだ書いていない `state` に足せる。`append(null, 1)` は `[1]`）。配列でも `null` でもない値は `null`。
- 足した結果が 10000 個（`list` の項目の上限）を超え、引数のどの配列よりも長くなったら `null` と `evaluationStepLimit`（もとから 10000 個を超える配列に `remove`・`move`・`slice`・`filter`・`sortBy` を使っても `null` にしない）。
- この 8 つと `every`・`some` の名前は組み込みなので、アプリが同じ名前の関数を登録していても組み込みが呼ばれる。
- 表は `schema/samples/expressions/arrays.json`。

**数値の整形（`formatNumber`・`formatCurrency`）。** OS の整形器を使わず、ライブラリの決まった書き方で出す（端末のロケールや ICU の版で、空白の種類（U+00A0・U+202F）や記号の位置が変わらないように）。

- 書き方は `ja`・`en` の形: 3 桁ごとに `,`、小数点は `.`、負の数は先頭に `-`（U+002D）。指数表記は使わない（`1e21` は `"1,000,000,000,000,000,000,000"`、`1.5e-7` は `"0.00000015"`）。ほかのロケールの書き方（`1.234,5` など）はまだ持たない。足すときは、最後の引数にロケールを足す。
- `桁` を省くと、数値の最短の 10 進表記（3 節の埋め込みと同じ桁）をそのまま出す（`0.1 + 0.2` は `"0.30000000000000004"`）。
- 丸めは、最短の 10 進表記の桁を四捨五入する（0 から遠い方へ。`2.5` → `3`、`-2.5` → `-3`）。2 進の値ではなく書いた桁で丸めるので、`formatNumber(1.005, 2)` は `"1.01"`。丸めて 0 になった値には `-` を付けない（`formatNumber(-0.001, 2)` は `"0.00"`。`-0` も `"0"`）。
- `通貨` は ASCII の大文字 3 文字（ISO 4217）。記号と小数の桁は `JPY` `¥`・0 桁、`USD` `$`・2 桁、`EUR` `€`・2 桁、`GBP` `£`・2 桁、`KRW` `₩`・0 桁、`CNY` `CN¥`・2 桁。ほかのコードはコードと空白を前に付けて 2 桁（`formatCurrency(5, 'CHF')` は `"CHF 5.00"`）。負の数は記号の前に `-`（`"-¥1,200"`）。`¥` は U+00A5（全角の `￥` ではない）。
- `x` が数値でない・`桁` が 0〜20 の整数でない・`通貨` が大文字 3 文字でない・引数の数が違うときは、報告なしで `null`（ほかの関数と同じ）。
- 単位を後ろに付けるときは、文字とつなぐ（`"${formatNumber(state.total)}円"`）。
- 表は `schema/samples/expressions/format.json`（生成は `schema/tools/gen_number_format.py`）。

**日付の整形（`formatDate`）。** 端末のロケール・暦・タイムゾーンの表を使わず、書式・言語・時差だけで結果が決まる。

- `値` は `"YYYY-MM-DD"`（日付だけ）か、`"YYYY-MM-DDTHH:mm"` に `:ss`（さらに `.` と 1〜9 桁の小数の秒）と時差（`Z` か `±HH:MM`）を続けてよい日時。ASCII の数字だけ、`T`・`Z` は大文字だけ。時は 00〜23、分・秒は 00〜59（`24:00`・うるう秒は書けない）。年は 0001〜9999（13.1 節の `datePicker` と同じ先発グレゴリオ暦）。小数の秒は読むが出さない。
- `書式` は `datePicker` の `format`（13.1 節。`y`・`M`・`d`・`E` と `'…'`）に、時刻の字を足したもの: `H`・`HH`（0〜23 時）、`h`・`hh`（12 時間制。0 時と 12 時は `12`）、`m`・`mm`（分）、`s`・`ss`（秒）、`a`（午前・午後。名前は下の「言語ごとの言葉」）。`datePicker` の `format` には時刻の字は書けない。
- `言語` は下の「言語ごとの言葉」のタグ（`ja-JP`・`en_US` のように地域が付いていてもよい）。省く・`null` なら `en`。ほかの言語は `en`（関数なので報告しない）。端末の言語に合わせるなら `env.locale` を渡す。
- `時差` は `Z`・`UTC`・`±HH:MM`（時は 00〜23、分は 00〜59）。`値` に時差が書いてあるときだけ、その時刻を `時差` の時刻に直す（`'2026-11-23T10:00:00Z'` を `'+09:00'` で `19:00`）。`値` に時差が無い（日付だけ・時差の無い日時）なら直さず、書いたままの日時を出す。`時差` を省く・`null` なら、`値` の時差のまま出す。地域の名前（`Asia/Tokyo`）と夏時間は持たない。今の時差は、アプリが `env` に入れて渡す（`env.timeZone` など。夏時間のある地域では、その時点の時差を入れ直す）。
- 直した日時が 0001-01-01 より前か 9999-12-31 より後になったら `null`。
- `値`・`書式` が文字列でない・読めない書式（13.1 節と同じ規則に、時刻の字の数の上限: `H`・`h`・`m`・`s` は 2、`a` は 1）・読めない `時差`・`言語` か `時差` が文字列でも `null` でもない・引数の数が違うときは、報告なしで `null`。
- 表は `schema/samples/expressions/format-date.json`（生成は `schema/tools/gen_format_date.py`）。

**言語ごとの言葉。** `formatDate`・`relativeTime`・`datePicker` の `format`・`calendar` が使う月・曜日などの名前は、ライブラリが持つ下の表で決まる（端末の表は使わない。コアの `SduiDateWords`）。

| 言語 | 月 `MMM` / `MMMM` | 曜日 `E`〜`EEE` / `EEEE` | 午前・午後 | `relativeTime`：60 秒未満（前 / 後） | `relativeTime`：分・時間・日・月・年 |
| --- | --- | --- | --- | --- | --- |
| `en` | `Jan` / `January` | `Mon` / `Monday` | `AM`・`PM` | `just now` / `in a moment` | `3 minutes ago`・`in 1 hour`・`… day(s)`・`… month(s)`・`… year(s)`（1 のときは単数形） |
| `ja` | `1月` | `月` / `月曜日` | `午前`・`午後` | `たった今` / `まもなく` | `3分前`・`2時間後`・`5日前`・`1か月前`・`2年後` |
| `zh-Hant` | `1月` | `週一` / `星期一` | `上午`・`下午` | `剛剛` / `馬上` | `3 分鐘前`・`2 小時後`・`5 天前`・`1 個月前`・`2 年後` |
| `zh-Hans` | `1月` | `周一` / `星期一` | `上午`・`下午` | `刚刚` / `马上` | `3分钟前`・`2小时后`・`5天前`・`1个月前`・`2年后` |
| `ko` | `1월` | `월` / `월요일` | `오전`・`오후` | `방금` / `곧` | `3분 전`・`2시간 후`・`5일 전`・`1개월 전`・`2년 후` |

- タグは `-`・`_` で区切り、ASCII の大文字小文字を区別せずに読む。見るのは最初の部分だけで、`zh` のときだけ 2 つ目の部分も見る：`Hant`・`TW`・`HK`・`MO` なら `zh-Hant`、ほか・無ければ `zh-Hans`（`zh-Hans-HK` は簡体字）。
- `zh-Hant`・`zh-Hans`・`ko` は 0.3.0 から。それより古いライブラリは `en` で出す（`datePicker`・`calendar` は `locale` に報告する。英語で読めるので、要るライブラリの版には数えない）。
- この表に無い言語は、アプリが登録した関数（下）で書く。

**時刻の差（`timestamp`・`durationParts`・`formatDuration`・`relativeTime`）。** 時刻は、エポック（1970-01-01T00:00:00Z）からのミリ秒の数値で扱う。関数は今の時刻を自分で読まない（同じ引数なら同じ結果にするため）。今の時刻は引数で渡す。画面では、ライブラリが入れる `env.now`（下の「今の時刻」）を渡す。

- 時刻の引数は、絶対値が 1e15 以下の数値か、時差の付いた日時の文字列（`formatDate` の `値` と同じ形で、`Z` か `±HH:MM` が要る）。日付だけ・時差の無い日時は、いつのことか決まらないので読めない。小数の秒は上 3 桁をミリ秒として読む（4 桁目からは切り捨てる）。
- `timestamp(値)`: 時刻の引数をミリ秒の数値にする（数値はそのまま）。差は引き算で作る（`timestamp(data.sale.value.endsAt) - env.now`）。
- 差の引数（`durationParts`・`formatDuration`）は、絶対値が 2e15 以下の数値（ミリ秒）。負は 0 として読み、1 秒に満たない分は切り捨てる（`999` は 0 秒）。
- `durationParts(差)`: `days`（日の数）・`hours`（0〜23）・`minutes`（0〜59）・`seconds`（0〜59）のオブジェクト。
- `formatDuration(差, 書式)`: 書式の字は `d`（日）・`H`/`HH`（時）・`m`/`mm`（分）・`s`/`ss`（秒）。2 つ並べると 2 桁まで 0 で埋める。`'…'` の引用と英字でない文字は `formatDate` と同じ。各単位の値は、書式にあるそれより大きい単位のうち、すぐ上のもので割った余り（大きい単位が書式に無ければ全部。`formatDuration(5400000, 'mm:ss')` は `"90:00"`、`'HH:mm'` で 26 時間 3 分は `"26:03"`）。ほかの英字・字の数の超過・閉じていない `'`・空の書式は `null`。
- `relativeTime(時刻, 今, 言語)`: 差（`時刻 − 今`）の絶対値を秒に切り捨てて、次の区切りで出す。`今` より後なら「後」・`in …`。
  - 60 秒未満は数を書かない（上の表）。差が 0 は前として扱う。
  - 60 分未満は分、24 時間未満は時間、30 日未満は日、365 日未満は 30 日を 1 か月、それより上は 365 日を 1 年として数える（どれも切り捨て）。暦の月・年や「昨日」は数えない（時差によらず同じ結果にするため）。
  - 言い方は上の表。`言語` は `formatDate` と同じ読み方（ほかの言語・省略・`null` は `en`）。
- 引数の数・型が合わない・読めない値は、報告なしで `null`。
- 表は `schema/samples/expressions/time.json`（生成は `schema/tools/gen_time_functions.py`）。

**今の時刻（`env.now`）。** 画面の式が `env.now` を読むとき、ライブラリが `env.now` に今の時刻（エポックからのミリ秒。小数は切り捨て）を入れ、時計の秒の切れ目ごとに進めて描き直す（`"あと${formatDuration(timestamp(data.sale.value.endsAt) - env.now, 'H:mm:ss')}"` が 1 秒ごとに進む）。

- 進めるときに入れる値は、時計の秒の切れ目（1000 の倍数）に切り捨ててそろえる（起きる時刻の遅れのばらつきで、押したときの `env.now` から足した締め切りまでの残りが 10 → 8 秒と飛ばないように）。前の `env.now` がそろえた値から 1 秒未満の先なら前の値のまま（早く起きても戻さない）。1 秒以上先なら（端末の時計が後ろへ直された）そろえた値にする。最初の描画・出直したとき・前面に戻ったときの値はそろえない（ミリ秒の今の時刻）。判定は `SduiNowClock.tick`、表は `now.json` の `tick`。
- 読むかは、画面のドキュメントの `${}` の式（`state` の初めの値を除く。`actions`・`data`・`navigation` も含む）で決める。`env.now`・`env['now']` のほか、`env` を丸ごと使う式・`env[式]` で引く式も読むとみなす。読まない画面には入れず、描き直さない。構文エラーの式は読まないとみなす。`expiresAt` と空でない `onExpire` を持つノード（1.1 節「締め切りのイベント」）があれば、式に `env.now` が無くても読むとみなす。
- アプリが `env` に `now` を入れていれば（値が `null` でも）、その値を使い、ライブラリは入れも進めもしない（スクショ・テストで時刻を止める）。`env` がオブジェクトでないときも入れない。
- 進めるのは、画面が出ていて、アプリが前面にいる間だけ（iOS は `scenePhase` か、画面の載っている窓のシーンが `active`（UIKit のアプリに `UIHostingController` で載せた画面には `scenePhase` が届かないため）、Android は画面のライフサイクルが `STARTED` 以上）。出直したとき・前面に戻ったときは、すぐに今の時刻を入れ直す。最初の描画から `env.now` は入っている。
- `env` の `now` だけが変わったとき（進めたとき・アプリが `now` だけを変えたとき）は、画面全体ではなく、描くときに評価する式が `env.now` を読むノードだけを描き直す（自分の `props`・`visible`・`sticky`・`menu` と `swipeActions` の見出し・ほかのキー・部品の `args`、または子とスロットの `visible`・`sticky` が読むノードと、締め切りのイベントを持つノード（締め切りに達したかを判定し直す）。子孫は、自分が `env.now` を読むときだけ描き直す（2.2 節と同じ）。`now` のほかも変わったときは、ほかの変わったキーを読むノードも描き直す（2.2 節））。
  - 判定は `SduiNowClock.reads(node)`（`SduiNode.readsNow`）と `onlyNowChanged`（`now` を除いて式の `==` で比べる）、表は `now.json` の `nodes`・`changes`。
- データソースの `reloadOn` に `env` を丸ごと書いたときは、`now` を除いて比べる（`env.now` が進むたびに読み直さない）。今の時刻で読み直したいなら `env.now` と書く（11 節）。
- タブのラベル・バッジ（18 節）は画面のドキュメントの外なので対象外。そこで今の時刻を使うなら、アプリが `env` に入れる。
- 判定は `SduiNowClock`（`reads`・`ticks`・`env`・`tick`・`delay`・`watched`）。表は `schema/samples/screen/now.json`。

### 5.5 上限

| 上限 | 値 | 超えたとき |
| --- | --- | --- |
| 式の長さ（UTF-16） | 2048 | `expressionTooLong`、式は `null` |
| 構文木の高さ（葉は 1。括弧は数えない） | 64 | `expressionTooDeep` |
| 構文解析の再帰（`?:` の入れ子・括弧・単項演算子・関数の引数・添字 `[ ]` の中の式。最上位の式も 1 段） | 256 | `expressionTooDeep` |
| 1 回の評価で訪れるノード数 | 10000 | `evaluationStepLimit`、結果は `null` |
| 配列の関数（5.4 節）が足して作る配列の要素数 | 10000 | `evaluationStepLimit`、その呼び出しは `null`（式のほかの部分は続ける） |
| JSON の入れ子の深さ | 512 | JSON のパースが失敗する |
| 文字や複数の `${}` をつないで作る文字列・`+` でつなぐ文字列・`t()`・`replace()` が作る文字列の長さ（UTF-16） | 1000000 | `evaluationStepLimit`、その文字列（`+` はその演算、`t()`・`replace()` はその呼び出し）は `null` |
| `setState` で書いた後の `state`（深さ 512・値の数 100000・文字列の長さの合計 1000000。9 節） | — | `actionFailed`、書かない |

### 5.6 正規表現（`matches`）

フォームの入力チェック（郵便番号・電話番号・メールアドレスの形など）のための正規表現。プラットフォームの正規表現（ICU・java.util.regex）は細部が違い（`\d` が全角数字に当たるか など）、書き方によって時間が指数的に伸びるので、次の小さな文法をコードポイントの並びに対して両実装が自前で解釈する。表は `schema/samples/expressions/patterns.json`（`schema/tools/gen_patterns.py` で作る。後半の乱数の行は Python の `re.fullmatch` と突き合わせている）。

- いつも文字列の全体に当てる。先頭の `^` と末尾の `$` は書いてよい（意味はない）。それ以外の場所の `^`・`$` は誤り。
- 1 文字は 1 コードポイント（❤️ は `..`、NFD の「が」は `..` に当たる）。正規化せず、大文字小文字を区別する。
- `.` はどのコードポイントにも当たる（改行にも当たる）。
- `\d` は `0-9`、`\w` は `A-Za-z0-9_`（ASCII だけ。全角数字・かなは当たらない）、`\s` は `trim` と同じ空白（全角スペースを含む）。`\D`・`\W`・`\S` はその補集合。
- `\n`・`\r`・`\t`、`\u{16 進 1〜6 桁}`（サロゲートと U+10FFFF より大きい値は誤り）。`\` の後にそのまま書ける文字は `\ . [ ] ( ) { } * + ? | ^ $ - /`。ほかの `\`（`\b`・`\1` など）は誤り。
- クラス `[…]`・`[^…]`: 1 文字、範囲 `a-z`（端は 1 文字。逆順は誤り）、`\d` などを並べる。`-` は先頭か末尾ならそのままの文字、範囲の端にも書ける（`[--a]` は `-` から `a`）。それ以外の場所は `\-` と書く。`]` と `[` は `\` を付ける。空のクラスは誤り。
- 括弧 `(…)`・`(?:…)`（同じ意味。取り出しはしない）、`|`（空の枝もよい）、量指定子 `*`・`+`・`?`・`{n}`・`{n,}`・`{n,m}`（`m` 以下は `n` 以上）。量指定子は重ねてよい（`a+?` は `(a+)?` と同じ）。先読み・名前付きの括弧・後方参照は無い。
- 量指定子の前に何も無い（`*a`）、閉じていない括弧、エスケープしていない `]`・`}`・`{` は誤り。

上限（超えたら `null`）:

| 上限 | 値 | 超えたとき |
| --- | --- | --- |
| パターンの長さ（コードポイント。先頭の `^`・末尾の `$` も数える） | 1000 | `invalidPattern` |
| `{n,m}` の数 | 1000 | `invalidPattern` |
| 括弧の入れ子 | 100 | `invalidPattern` |
| 組み立てた命令の数（最後の照合の成功の 1 を含む。1 文字・クラス = 1、`x*` = x + 2、`x?` = x + 1、`x+` = x と `x*`、`{n,m}` = n 個の x と m − n 個の `x?`、`{n,}` = n 個の x と `x*`、k 本の枝の `\|` = 枝の合計 + 2(k − 1)。`{n,m}`・`{n,}`・`x+` の必ず繰り返す n 個は、x が 0 命令（`()` など、空文字にしか当たらない本体）でも 1 個を 1 と数える） | 2000 | `invalidPattern` |
| 照合の仕事量 `(文字列のコードポイント数 + 1) × 命令の数` の、1 回の式の評価の中の合計 | 2,000,000 | 上限を超える呼び出しが `null` と `evaluationStepLimit`（式のほかの部分は続ける。`${}` の埋め込みは 1 つずつ数え直す） |

引数が 2 つの文字列でなければ、ほかの関数と同じく報告なしで `null`。誤ったパターンも `null` なので、`matches(s, p) ?? false` と書ける。

## 6. 報告（issue）

`code@location` の形で比べる。報告の順番は決めない（テストは並べ替えて比べる。同じ報告が何回出るかは比べる）。`location` はドキュメントの中のパス（`body.children.0.onTap.2`、`data.reviews.reloadOn.1`）。`children` の添字は元の JSON の添字（読み飛ばした子も数える）。

| code | 意味 |
| --- | --- |
| `invalidVersion` / `unsupportedVersion` | `version` が不正 / 新しすぎる |
| `invalidState` | `state` がオブジェクトでない |
| `invalidNode` | ノード・`id`・`props`・`children` の形の誤り、組み込みのノードに要るスロット・キーが無い（14 節）、描くときに登録の無い `type`（13.3 節） |
| `invalidAction` | アクション・アクション列の形の誤り |
| `invalidProp` | `props` の値の誤り（スタイルの色・長さ、テーマに無いトークンなど。12〜15 節） |
| `invalidTheme` | テーマの JSON の値の誤り（15 節） |
| `invalidDataSource` | データソースの形の誤り |
| `invalidNavigation` | `navigation` の形の誤り、評価した `title`・`label`・`icon`・`badge` が読めない（1.4 節） |
| `invalidApp` | アプリの骨格のドキュメントの形の誤り、評価したタブの `label`・`badge` が読めない（18 節） |
| `expressionSyntax` / `expressionTooLong` / `expressionTooDeep` | 式の構文エラー・上限 |
| `unknownFunction` / `functionFailed` / `evaluationStepLimit` | 評価時の問題（`evaluationStepLimit` は `matches` の仕事量の上限と、配列の関数の要素数の上限も含む） |
| `invalidPattern` | `matches` のパターンの誤り・上限（5.6 節） |
| `missingString` | `t` のキーが文言の表に無い、文言の `{番号}` に当たる引数が無い（16 節） |
| `unknownAction` / `actionNotHandled` / `actionFailed` / `actionLimit` | アクションの実行時の問題（9 節） |
| `dataSourceFailed` | データソースを読めなかった（11 節） |
| `screenLoadFailed` | 画面のドキュメントを読めなかった（`docs/spec/screen-loading.md` の 4 節） |
| `mediaFailed` | 動画を再生できなかった（アプリの動画のプロバイダが知らせた取得・再生の失敗。場所は `video` の `props.url`。13 節） |

スキーマ（`schema/sdui.schema.json`）と報告の関係: 報告の無い入力はスキーマに通る。

- `invalidVersion`・`invalidState`・`invalidNode`・`invalidAction`・`invalidDataSource`・`invalidNavigation`・`invalidProp`・`invalidTheme`・`invalidApp` を報告する入力はスキーマに通らない。
- 報告の場所ごとに、スキーマもその場所（かその下）で断る。ただし、実行時の値で決まるもの（テーマに無いトークン、`list` の `key` で引いた値、`bind` の先の `state` の値、アプリが登録していない `type`、`navigation` の式の値）と、配列の要素の一部どうしの重なり（`navigation` のボタンの `id`、アプリの骨格のタブの `id`・`initialTab` のタブがあるか）はスキーマでは断れないので、スキーマはその場所を断らない。
- `schema/tools/check_samples.py` が共有の見本と表でこれを確かめる。

## 7. JSON の読み方

- RFC 8259 に厳密に従う（`01`・`1.`・`.5`・`+1`・文字列の中の生の制御文字・`\u` の後が 16 進 4 桁でないものは失敗）。表は `schema/samples/json/cases.json`。
- 先頭の BOM は読み飛ばす。バイト列は UTF-8 として読み、不正なバイト列は U+FFFD に置き換える。
- 対になっていないサロゲート（`\uD800` など）は U+FFFD に置き換える。
- 同じキーが 2 回あれば後の値を使う。
- オブジェクトのキーに、結合文字（一般カテゴリ Mn・Mc・Me。U+034F COMBINING GRAPHEME JOINER は並びを区切る）が 30 より多く続く所があれば失敗（正規等価なキーをまとめる正規化が、並べ替えの要る長い並びに長さの 2 乗の時間かかるため。UAX #15 の Stream-Safe Text Format と同じ 30）。キーでない文字列の値は断らない。

## 8. 既知の差（今は揃えていないもの）

- 1 つのオブジェクトに、正規等価なキー（NFC と NFD の「が」、KELVIN SIGN と `K` など）は 2 つ持たない（Swift の `Dictionary` が同一視するため、両実装をこれにそろえる）。パースでは最初の綴りのキーで後の値を持つ。パスへの書き込み（`setState` など）では、正規等価なキーがあればその綴りのまま、その値に書く。読み出し（パス・式・`props`）は完全一致のままなので、NFD のパスで NFC のキーは引けない。異体字セレクタ・全角は正規等価ではないので別のキー。表は `schema/samples/json/cases.json` の `keys`。
  - そのため、NFD のパスで NFC のキーに書いたあと、同じ NFD のパスで読むと `null`（書いた値は NFC のキーで読める）。
  - 正規等価かどうかは Unicode の版に依存する（新しい版で分解が足された文字は、OS・JDK の版でずれうる）。表には古くから安定した文字だけを使う。
- パス（`JsonPath`）どうしの比較（`reloadOn` の重複など）は、区切りをコードポイントで比べる。
- `scroll` の `showsIndicators`（13 節）は、Compose に標準のスクロールバーが無いので Android では無視する（バーを出さない）。
- 骨格の `navigationBar.title`（題の文字の色。18 節）は、iOS では大きなタイトル（1.4 節の `titleDisplay: large`）の画面に効かない（SwiftUI に大きなタイトルの色を画面ごとに決める道が無く、OS の色のまま）。小さなタイトルの画面と Android はその色で描く。
- `background` のグラデーション（12 節）の色の間の補間は、iOS（Core Graphics）と Android（Skia）で同じ sRGB の直線の補間にそろえるが、不透明度の違う色の間（`#000` から `#FFF0` など）は、途中の色が両方で少しずれうる。透明へ消すときは、RGB を同じにした色（`#000` から `#0000`）で書く。
- `fontFamily` の `rounded`（12 節）は、Android に標準の丸ゴシックが無いので `system` で描く。`serif`・`monospace` の書体はプラットフォームで違う（iOS は New York・SF Mono、Android は Noto Serif・Droid Sans Mono など）。`lineHeight` は、iOS・macOS では書体の本来の行の高さとの差を行の間隔にし、Android は行の高さを本来の高さ以上にして行の中央に文字を置くので、1px ほどずれうる。`@font/<名前>` の名前は正規化せず、コードポイントの並びで引く。
- `italic`（12 節）は、iOS は日本語・中国語などの文字を傾けない（書体に斜体が無く、英字だけ傾く）が、Android は日本語も傾けて描く。日本語の強調には `fontWeight` か色を使う。`monospace` の書体は、日本語・全角の記号の幅と間隔がプラットフォームで違う（等幅なのは英数字だけ）。等幅は英数字（コード・数字の桁そろえ）にだけ使う。
- 文字の大きさの設定（13 節）による拡大の幅は OS で違う。iOS はいちばん大きい設定（アクセシビリティの大きいサイズ）で本文が約 3 倍、Android は最大 2 倍で、Android 14 以降は大きい文字ほど控えめに拡大する。固定の `height` の枠に文字を入れると、拡大した端末で切れる・はみ出すので、文字の入る枠には高さを書かない（`maxLines` で行を抑える）。大きさの決まった枠に入れる文字は、12 節の `textScaling` で拡大を止めるか上限を付ける。
- 固定の `height` に入りきらない `text` は、両 OS とも、枠に丸ごと入る行だけを上から描き、最後に見える行の末尾を `…` にする（12 節の `textOverflow: "clip"` なら `…` を付けない。`maxLines` が枠より多くても、枠の高さが勝つ）。何行入るかは書体の本来の行の高さで決まるので OS で違う（大きさ 16 の日本語を高さ 44 に入れると、iOS は 2 行、Android は 1 行。部品カタログの「文字」）。見せる行の数をそろえたいときは、`height` を書かずに `maxLines` で決める。
- `blur`（12 節）は、Android 11 以下（API 30 以下）ではぼかさない（描画のぼかしが API 31 からのため）。
- `material`（12 節）は、iOS は系のすりガラス（`Material`）で後ろをぼかすが、Android は後ろをぼかさず、明るい・暗いの表示に合わせた半透明の塗り（明るい表示は白 `#FFFFFF`、暗い表示は `#1C1C1E`。`ultraThin`〜`thick` で不透明度 0.35・0.55・0.72・0.85）で近づける。
- `shadow`（12 節）は、Android 8.1 以下（API 27 以下）では描かない（図形のぼかしの影をハードウェアの描画で描けないため）。ぼかしの計算は iOS（Core Animation）と Android（Skia）で同じ標準偏差に合わせるが、画素の単位では一致しない。
- `animation`（12 節）は、iOS ではこのノードと中身の、そのとき変わった見た目をすべて動かす（文字の色・大きさ、`background` のグラデーションなども動きうる）。
  - Android は 12 節に挙げたキーだけを動かし、ほかはすぐ切り替える。
  - 同じ見た目にしたいときは、12 節に挙げたキーだけを変える。
  - `width` / `height` を指定なし・`fill` と数の間で変えたときは、両 OS とも今の大きさから枠を動かすが、中身は iOS は枠に合わせて並べ直しながら動かし、Android は新しい大きさで並べたまま動く枠の中に揃えて置く。
  - 長さは、Android はミリ秒の整数に丸めて使う（0.5 ミリ秒未満は両方ともすぐ切り替える）。
  - `spring` は、iOS は周期と減衰比、Android は同じ周期になるばねの硬さ（`(2π ÷ 周期)²`）で描くので、動きの終わりがわずかに違いうる。
- `transition`（1.1 節）を付けた子のうち `column` / `row` の残りを取る子（主軸の `fill`・`spacer`・`scroll`・`list`・`grid`・`pager` など）は、両 OS とも出ている間と出入りの動きの間は残りを分け合う（消え終わったら場所を取らない）。
  - ただし Android は分け合う長さを動かさない（現れるときは最初のコマから分けた長さを取り、消えるときは動き終わるまで取ったまま。周りの子はそのときすぐ新しい位置へ移る）が、iOS は周りの子を出入りの動きに合わせて新しい位置へ動かす。
  - 周りの子の動きは、iOS は `transition` を持つ最初の子の長さ・速さの変わり方で、Android は出入りする子ごとの長さ・速さの変わり方で動く（子どうしで長さをそろえれば同じになる）。
  - 親の外にあるもの（親の親の、ほかの子）は、Android は出入りする子の大きさの変化について滑らかに動くが、iOS はすぐ新しい位置に移る。
- `focus`（9 節）: iOS は、アプリが `SduiView` の外から使えなくした（`.disabled(true)` で包んだ）欄も「使えない欄」として断るが、Android にはその仕組みが無いので移す。iOS は確定キーでキーボードを一度下げてから `onSubmit` を実行するので、`onSubmit` の `focus` で次の欄に移るときに、キーボードが下がりかけてから戻ることがある（Android は下げずに移す）。
- `navigate` の `presentation: modal` で覆われた下の画面（1.1 節）は、Android では描いていないので、覆われている間は `env` の更新と `env.now` の進みが届かない（戻ったときに今の値になる）。覆われたまま端末を回転すると、Android だけ下の画面の `onDisappear` が走り、戻ると `onAppear` が走る。
- `button` の組み込みの既定のスタイル（15.2 節）は、iOS と Android で値が違う（それぞれのプラットフォームの標準の塗りのボタンに似せる）。同じ見た目にしたいときは、テーマの `defaults.button` に置き換える。
- 色を書かない部品の強調の色：iOS はアプリの Asset の `AccentColor`、Android はアプリが `LocalSduiAccentColor` で渡した色（ライブラリは Material に依存せず、アプリのテーマを自分では読まない。渡さなければ Material 3 の既定の primary）。1 色で受けるので、テーマの `appearance` を固定した画面ではアプリが見た目に合う色を渡す。`toggle` の `switch` は iOS は OS の緑のまま。引っ張って更新の印と読み込み中の既定のくるくるは、Android だけ渡した色になる（iOS は OS の灰色）。

## 9. アクションの実行

`SduiActionRunner` がアクション列を実行する。表は `schema/samples/actions/`（`run-model-random.json` は Lean の模型 `formal/actions` が決めた、順と止まり方の表）。

- **順番**: 列は先頭から順に実行し、前のアクションの完了（`request` の応答・アプリのハンドラの返事）を待ってから次に進む。
- **評価の時点**: パラメータの `${}` は、そのアクションを実行する直前に評価する。前のアクションの `setState` が見える。
- **失敗**: アクションが失敗したら列はそこで止まり、列全体が失敗になる。入れ子の列（`if` の `then`・`call` の先・`onSuccess`）の失敗は外の列に伝わる。
- **`finally`**: 列（`do`）が成功しても失敗しても実行する。`finally` の中の失敗も列の失敗になる。
- **取り消し**: 画面が閉じるなどで取り消されたら、続くアクションも `finally` も実行しない（Swift は `.cancelled` を返し、Kotlin は `CancellationException` を投げる）。
- **場所**: 実行時の報告の場所は、パース時と同じドキュメントの中のパス。
  - 列の場所が `L` なら、配列で書いた `i` 番目は `L.i`、`{"do", "finally"}` で書いたものは `L.do.i` / `L.finally.i`、1 つだけ書いたものは `L`（`do` / `finally` に 1 つだけなら `L.do` / `L.finally`）。
  - `if` の中は `…then` / `…else`、`request`・`custom` の中は `…onSuccess` / `…onFailure`、`alert` のボタンの中は `…buttons.i.onTap`（ボタンの文字の式は `…buttons.i.label`）、`call` の先は `actions.名前` から数える。
  - パラメータの式の誤りは、そのキーを足した場所（`L.0.value`、`L.0.params.x`、未知の `type` ならキーの直下 `L.0.level`）。

| アクション | 動き | 失敗になるとき |
| --- | --- | --- |
| `setState` | `value` を評価して `state.path` に書く（途中のオブジェクトは作る）。`path` に `${}` があれば、`value` より先に評価して埋め込みの文字列（数値は最短表現）にし、ドット区切りのパスとして読む（`liked.${item.id}` で `list` の項目ごとに書く。値の中の `.` も区切りになる。`$${` は文字の `${`） | 書けないパス（配列の範囲外など）、path の評価で報告が出た（構文エラー・未知の関数など。打ち間違いで別のキーに書かないため）、`${}` の結果がパスとして読めない（空の区切りができる・`${}` だけで書いた path が配列やオブジェクトになる。前後に文字があれば、配列・オブジェクトも埋め込みの JSON の文字列になる）、区切りが 256 を超える、書いた後の `state` が上限（9 節）を超える（書かない）。`actionFailed` を報告 |
| `if` | `condition` を評価し、真（`null`・`false` 以外）なら `then`、偽なら `else` を実行 | 選んだ列が失敗したとき |
| `call` | `args` を呼び出し元のスコープで評価し、`actions.名前` を実行。呼び出し先から見える一時スコープは `args` だけ | 呼び出し先が失敗したとき、入れ子の上限 |
| `request` | `request` を評価して Fetcher に渡す。成功なら `result` に応答を入れて `onSuccess` を実行し、列を続ける。失敗なら `result` に `{"error": {"message", "data"}}` を入れて `onFailure` を実行し、列を止める | Fetcher の失敗。`SduiError` 以外の失敗は、`message` を固定の `request failed`・`data` を `null` にし、中身は `actionFailed` で報告する（プラットフォームで文言が変わるため）。Fetcher が無いときは `actionNotHandled` を報告して失敗（`onFailure` は実行しない） |
| `reload` | データソースの取り直しに渡す。返事はアプリのハンドラと同じ形 | 取り直しが `failed` を返したとき。`notHandled` や、取り直しの仕組みが無いときは `actionNotHandled` を報告して続ける |
| `loadMore` | データソースの続きのページの取得に渡す（11.2 節）。返事は `reload` と同じ形 | `reload` と同じ |
| `focus` | `id` を評価し、その `id` のノードの `textField`（今の画面に描いているもの）にフォーカスを移す（キーボードが出る）。<br>・`null` なら、この画面の欄（`id` の無い欄も含む）からフォーカスを外す（キーボードを下げる）。ライブラリが自分で行い、アプリのハンドラには渡さない。<br>・次の描画を待ってから欄を引くので、同じ列の前の `setState` で出した・使えるようにした欄にも移せる（見つからなければ数フレームだけ待ち直してから失敗にする）。<br>・`list`・`grid`・`pager` の `template` の中の欄は、描いている数に関係なく `id` では選べない（どの項目も同じ `id` になるため）。<br>・欄は画面ごとにコアの `SduiFocusRegistry` で引く（表は `schema/samples/focus/registry.json`） | `id` の評価で報告が出た・空の文字列・文字列でも `null` でもない（`actionFailed`）。その `id` の欄が描かれていない・2 つ以上ある・使えない（`disabled`・`bind` が無い）・移せなかった（`actionFailed`）。Kotlin でレンダラの移し替えが例外を投げたときも `actionFailed`。フォーカスを移す仕組みが無い（レンダラを使わずにランナーだけを動かす・iOS 以外の Apple の環境）ときは `actionNotHandled` を報告して続ける。`${}` が報告なしに `null` になったとき（無いパス）は、フォーカスを外す |
| `alert` | `title`・`message`・各ボタンの `label` を評価して、アプリのハンドラに渡す（`style`・`role`・`onTap` はそのまま。`style` の `${}` は評価しない）。ハンドラは、選ばれたボタンの番号（0 から）を `handled` の値で返す。番号が返れば、そのボタンの `onTap` を同じ一時スコープで実行し（場所は `L.buttons.i.onTap`）、列を続ける。`null` は「ボタンを選ばずに閉じた」で、何も実行せずに続ける | ハンドラが `failed` を返したとき・選んだボタンの `onTap` が失敗したとき。`null` でも範囲内の整数でもない値（範囲外・小数・文字列・真偽値）は `actionFailed` を報告して失敗。`notHandled` は `actionNotHandled` を報告して、ボタンを実行せずに続ける |
| `scrollTo` | 画面の中の、`id` が `target` の並び（自分でスクロールする `scroll`・`list`・`grid`）を動かす。<br>・アプリのハンドラには渡さない（ライブラリが描いた画面が受け持つ）。<br>・`target` は書いたとおりの文字列で引く（`${}` は評価しない）。<br>・`to: top` は先頭、`bottom` は末尾（横の並びでは書く向きの始まりの側・終わりの側。左から右の言語では左端・右端）。<br>・`key` は評価して文字列にし（数値は最短表現。`list` の `key` と同じ）、`scroll` ならすぐ中の子のうち `id` が同じ最初のもの、`list`・`grid` なら `key` で引いた値が同じ項目の先頭を、並びの先頭（横は書く向きの始まりの側）に合わせる。<br>・`list`・`grid` の `padding` の前の側の余白は、そのとき枠の外へ出る（`to: top` では余白も見せる）。<br>・縦の `scroll` に `stickyInset`（13 節）があれば、その長さだけ手前で止める（上に重ねたヘッダーの裏に潜らない）。<br>・貼り付く子（`sticky`。1.1 節）のある `scroll` では、さらに子のかたまりの見出し（その子より前で最後に貼り付く子）の高さだけ手前で止め、子の上端を貼り付いた見出しの直下に合わせる（見出しの裏に潜らない。見出しそのものへは手前で止めない。まだ一度も描いていない見出しの高さは、描いた見出しのうち最も高いものとみなす）。<br>・`align: center` なら、`key` の子・項目の真ん中を並びの枠の真ん中に合わせる（横に流れるタブで、選んだタブを真ん中に寄せるなど）。端に近くて真ん中まで動けないものは端で止まる。`padding` は中身の一部とみなし、`stickyInset`・見出しの高さは見ない（枠全体の真ん中）。動き終わった後の `scrollState` の `section` は、いつもどおり上端の線で決まる。<br>・行き先は次の描画の後に引くので、同じ列の前の `setState` で出てきた子・増えた項目、`onAppear` の時点ではまだ出ていない並びも指せる。キーは正規化せずに比べる（NFC と NFD は別）。<br>・`animated` の動きは両 OS とも 500 ミリ秒（`SduiScrollRequest` の `ANIMATION_MILLIS`・`animationMillis`。曲線は OS の標準で、Android は `FastOutSlowInEasing`、iOS は `easeInOut`。遠い行き先でも速く飛ばない。Android の `list`・`grid` で描いていない項目へは、描いている項目の大きさから距離を見積もって動かし、終わりに残りを合わせる）。<br>・動かし始めたら次へ進み、動き終わるのは待たない。`list` の遅延描画でまだ描いていない項目も指せる（添字で動かす） | 画面が `failed` を返したとき（ライブラリの画面は返さない）。`target` の並びが画面に無い（`visible` が偽のものも含む。下の `firstFit` のときを除く。選んでいないタブの画面・同じ向きの `scroll` の中で自分ではスクロールしない並び・項目が無く `empty` を描いている `list` も含む）・`key` の子や項目が無い・`key` を評価した値が文字列でも数値でもない・画面の外で実行した（ランナーに画面のスクロールを渡していない）ときは、`actionNotHandled` を報告して何もせずに続ける。`key` の子があっても描いていない（`visible` が偽）なら、報告せずに動かさない。`firstFit` の下にある `target` の並びが出ていないときも、理由によらず同じ（どの子を選ぶかは `if` で見分けられない。入れば等分、入らなければ流れるタブで、両方の `template` に同じ部品を使えるように）。同じ `id` の並びが 2 つ出ていれば、後に出たものを動かす（それが消えれば、まだ出ている中で後に出たものに戻る） |
| `swipeCard` | 画面の中の、`id` が `target` の `swipeCards`（14.4 節）のいちばん上のカードを、`direction` へ指で払い切ったときと同じに飛ばす（読み上げの操作と同じ）。<br>・飛び終えてから番号を `bind` に書き、`onSwipeLeft` / `onSwipeRight` を実行するのも指のときと同じ。<br>・アプリのハンドラには渡さない（ライブラリが描いた画面が受け持つ）。<br>・`target` は書いたとおりの文字列で引く（`${}` は評価しない。NFC と NFD は別）。<br>・次の描画の後に引くので、同じ列の前の `setState` で戻したカードも払える。飛ばし始めたら次へ進み、飛び終わるのは待たない。<br>・同じ `id` の `swipeCards` が 2 つ出ていれば（`list` の `template` の中に並べたときも）、後に出たものを払う | 画面が `failed` を返したとき（ライブラリの画面は返さない）。Kotlin で画面の払う口が例外を投げたときは `actionFailed`（`scrollTo` と同じ）。`target` の `swipeCards` が画面に無い（選んでいないタブの画面も含む）・残りのカードが無い（`empty` を描いている）・飛ばしている途中・画面の外で実行した（ランナーに画面の払う口を渡していない）ときは、`actionNotHandled` を報告して何もせずに続ける |
| `share` | `text`・`url` を評価して、アプリのハンドラに渡す（`notHandled` なら画面が OS の共有シートを出す。1.3 節） | 評価した `text`・`url` がどちらも空文字（`null` を含む）なら `actionFailed` を報告して失敗（ハンドラに渡さない）。ほかは下の行と同じ |
| `copy`・`haptic`・`openSettings`・`requestReview` | パラメータを評価して、アプリのハンドラに渡す（`notHandled` なら画面が OS の標準で処理する。Android の `requestReview` は除く。1.3 節） | 下の行と同じ |
| `custom` | `params` を評価して、アプリのハンドラに渡す（`onSuccess`・`onFailure` はそのまま。ハンドラは実行しない）。ハンドラが `handled` を返したら、`result` にその値（値を付けなければ `null`）を入れて `onSuccess` を実行し、列を続ける。`failed` を返したら、`result` に `{"error": {"message", "data"}}` を入れて `onFailure` を実行し、列を止める（`request` と同じ形） | ハンドラが `failed` を返したとき（報告はしない）・`onSuccess` が失敗したとき。Kotlin でハンドラが例外を投げたときは `actionFailed` を報告して失敗（`onFailure` は実行しない）。`notHandled` やハンドラが無いときは `actionNotHandled` を報告して、どちらも実行せずに続ける |
| `navigate`・`openURL`・`back`・`track`・`toast`・未知の `type` | パラメータを評価して、アプリのハンドラに渡す | ハンドラが `failed` を返したとき（報告はしない。アプリが自分で知っている失敗のため）。Kotlin でハンドラ・取り直しが例外を投げたときは `actionFailed` を報告して失敗。`notHandled` やハンドラが無いときは `actionNotHandled` を報告して続ける |

- `call` の名前が無ければ `unknownAction` を報告し、何もせずに続ける。
- `result`・`args` は、その列の中だけの一時スコープ。`onSuccess`・`onFailure` の外では `result` は `null`。
- 上限: `call` の入れ子は 32 段まで（33 段目の `call` で `actionLimit`、失敗）。
  - 1 回の実行で実行するアクションは 1000 個まで（1001 個目で `actionLimit`、以降は `finally` も含めて何も実行しない）。
  - `setState` のパスの区切りは 256 まで（`${}` を評価した後に数える。固定のパスも同じ。257 以上は `actionFailed`）。
  - `setState` は、書いた後の `state` 全体が次の上限に収まるときだけ書き、超えるなら書かずに `actionFailed`（`${state.x}` で前の値を包み直す・複製する・つなぐ JSON で、値が指数的に膨らんで落ちる・固まることがないように）: 入れ子の深さ 512 段（オブジェクト・配列だけを数え、`state` のオブジェクトが 1 段目。スカラーは段を増やさない。JSON のパースの上限と同じ）、値の数 100000（`state` のオブジェクト自身も含め、オブジェクト・配列・スカラーをそれぞれ 1 つ）、文字列の長さの合計 1000000（UTF-16 の単位。キーは数えない）。
  - 値の数と文字列の長さは、同じ値を何度も持つときは出てくる回数だけ数える。
  - 上限を見るのは `setState` だけで、初めの `state`・入力欄・スクロール・復元の書き込みは数えない。そのため書く前の `state` がすでに上限を超えていることがあり、そのときは、すでにある値（パスを完全一致で引ける値）を、上限に収まる値で置き換える書き込みだけを通す（片付けられるように。まだ無いパスへの書き込みは、途中のオブジェクトを作って値が増えるので通さない）。
  - 前の値が上限に収まっていれば、深さ・値の数・文字列の長さのどれもそれより大きくない値に限る（このとき `state` 全体も大きくならない）。
  - 前の値そのものが上限を超えていれば比べない（長すぎる文字列を小さなオブジェクトに置き換えるなど。`state` 全体の値の数は増えることがあるが、書く値は上限に収まる）。
  - 表は `schema/samples/actions/run.json` の `setState: the state may …` の行。
  - パスへの書き込みと深さ・区切りの上限は Lean の模型（`formal/state`）が決めた `schema/samples/actions/setstate-model-random.json` も比べる。
- 連打の扱い（`concurrency`）と `debounceMs` の判定は `SduiEventGate` が受け持つ（10 節。このランナーは 1 回の実行だけを扱う）。
- 取り消しは両実装で API が違う（Swift は `.cancelled`、Kotlin は `CancellationException`）ので、共有の表では比べず、それぞれのテストで確かめる。Kotlin では、この実行が取り消されていないのにアプリから届いた `CancellationException`（`withTimeout` など）は、ふつうの失敗として扱う。

## 10. 連打の扱い

`SduiEventGate` が、同じイベントが続けて来たときの扱いを決める。タイマーや非同期の処理は持たず、時刻（ミリ秒）を受け取って指示（`start`・`cancel`・`schedule`）を返すだけ。レンダラはイベントごとに 1 つ持ち、指示どおりにランナーを動かす。表は `schema/samples/events/`。

- 入力は 3 つ。`trigger`（イベントが来た）、`finished`（実行が終わった。成功・失敗・取り消しを問わない）、`tick`（予約した時刻になった）。
- 実行には 1 から順に番号を振る。
- `debounceMs` が無い・0 以下のとき: `trigger` ですぐ実行する。
  - 実行中でなければ `start`。
  - 実行中なら、`drop`（既定）は何もしない。`replace` は `cancel`（今の実行）と `start`（新しい実行）。
- `debounceMs` が正のとき: `trigger` のたびに期限を「その時刻 + `debounceMs`」に置き直し、`schedule`（期限）を返す。`tick` で期限に達していれば（`>=`）、上と同じ規則で実行する。期限に達していない `tick` は同じ期限をもう一度 `schedule` する（タイマーが早く起きてもイベントを失わないため）。待っているイベントが無い `tick` は何もしない。
- `finished` は、今の実行の番号のときだけ「実行中でない」に戻す。それ以外の番号は何もしない。
- 期限の計算が溢れたら 2^63-1 に丸める（JSON の数値では表せないので、各実装のテストで確かめる）。
- 時刻は単調な時計のミリ秒で、`trigger` と `tick` に同じ時計を使う（Swift は `ContinuousClock`、Android は `SystemClock.uptimeMillis()` など）。
- `debounceMs` と `drop` を組み合わせると、期限が来たときにまだ前の実行が終わっていなければ、その入力は捨てられる。検索欄のように最後の入力を必ず反映したいときは `replace` を使う。
- ゲートは状態を持つので、ノードのイベントごとに 1 つを持ち続ける。`list` / `grid` の `template` の中では項目ごとに別のゲートを持つ（項目のキーで分ける。`SduiDataScope.owner(location:itemKeys:)`）。画面の JSON が差し替わって設定が変わったら、前のゲートで実行中のものを取り消してから作り直す。

## 11. データソースの読み込み

画面の `data` に宣言したデータソースを `SduiDataSources` が読み、`data.<名前>` に次の形で書く。表は `schema/samples/data/`。

```json
{ "status": "idle | loading | success | error", "value": <JSON>, "error": null | { "message": "…", "data": <JSON> } }
```

- 状態の移り変わりは `SduiDataSourceState` が決める（出来事を受け取って、取得の開始・取り消しの指示を返すだけの純粋な型）。
- 最初は `status: idle`、`value` は `initial`（無ければ `null`）、`error` は `null`。
- 取得を始めると `loading`。`value` と `error` は前のものを残す（取得し直す間も画面がちらつかない）。
- 成功したら `success`、`value` を取得した値に、`error` を `null` にする。
- 購読型の取得: `SduiDataFetcher.values` が値の列（Swift は `AsyncThrowingStream`、Kotlin は `Flow`）を返したら、それを読む。`nil` / `null`（既定）なら `fetch` を 1 回呼ぶ（成功は `succeeded` として一度に受け取る）。アプリのキャッシュを購読できるなら、キャッシュが更新されるたびに値を流すと、`data.<名前>.value` がそのたびに変わる（設計書 7.6 節）。値を流したあとに失敗したら、その時点で購読は終わり、次に表示されても購読し直さない（`reload` で読み直す）。
- 失敗したら `error`、`error` を `{message, data}` にし、`value` は前のものを残す。`SduiError` 以外の失敗は `message` を固定の `request failed` にし、中身は `dataSourceFailed` で報告する。Fetcher が無いときは `message` が `no fetcher` の失敗にして `dataSourceFailed` を報告する。
- レンダラ（`SduiView`）の扱い:
  - 画面を初めて描くときにデータソースを作る。`initial` は最初の描画から見える。
  - 画面が表示されたら `start`、消えたら `stop`。上に別の画面を積んだ・タブを替えたのは「消えた」に入る。回転などの構成の変更でコンポジションを作り直すだけのときは入らない（取得中の読み込み・待っている `reload` を続ける）。
  - `start` は、同じ表示のノードの `onAppear` のアクション列より先に呼ぶ。`onAppear` で書いた値は、`request` には見えない（見せたいときは `reloadOn` に書く）。
  - Fetcher・文言の表は、取得のたびに、アプリがその時に渡しているものを使う。後から渡した Fetcher は、次の取得（`reload` など）から使う。式から呼べる関数は、データソースを作ったときのものを使い続ける。

| 出来事 | 動き |
| --- | --- |
| `start`（画面が表示された） | `load` が `onAppear`（既定）で、`status` が `idle`、または値を流している途中の購読を `stop` で止めていたなら取得する。`manual` は読まない。`stop` を挟まずに 2 回来ても、購読は 1 つのまま |
| `stop`（画面が消えた） | 取得中なら取り消す。値をまだ受け取っていなければ `idle` に戻す。値を流している途中の購読なら、受け取った値（`success`）を残す。終わった結果（`success`・`error`）はそのまま |
| `reload`（`reload` アクション） | いつでも取得し直す。取得中なら古い取得を取り消す |
| `refresh`（`refreshInterval` の時が来た。11.3 節） | 待つ条件に当たるときだけ取得し直す。それ以外は何もしない |
| `changed`（`reloadOn` のどれかが変わった） | 表示中（`start` から `stop` まで）で、`status` が `idle` でなければ取得し直す（取得中なら古い取得を取り消す） |
| 購読型の取得が値を流した（`received`） | `success` にし、`value` をその値に、`error` を `null` にする。取得は続いているものとして扱う（何度も流す）。表示されていない（`stop` の後の `reload`）なら、その値を受け取って購読を取り消し、`onAppear` なら次の `start` で購読し直す（画面に出ていない間は購読しない。`manual` は `start` だけでは購読し直さない。消えている間の `reloadOn` の変化・`refreshInterval` では読み直す） |
| 購読型の取得が終わった（`finished`） | 取得を終える。値を 1 つも流さずに終わったら、`message` が `no value` の失敗にし、`dataSourceFailed` を報告する |
| 取得の結果 | 今の取得の番号のときだけ受け取る（流した値・終わり・失敗のどれも）。取り消した古い取得の結果は捨てる |

- `request` の `${}` は、取得を始める時点の State で評価する（報告の場所は `data.<名前>.request`）。
- `reloadOn` に書けるのは `state.*` と `env.*` のパスだけ。`data.*` などは、自分の結果で自分を取得し直す無限ループになりうるので、`invalidDataSource`（場所は `data.<名前>.reloadOn.<i>`）を報告して外す。同じパスが重なったら 1 つにまとめる。
- `reloadOn` の変化は、購読を始めた時点の値と比べる（`start` の直後の変化も取りこぼさない）。
- 消えている間（`stop` から次の `start` まで）に `reloadOn` のどれかが変わっていたら、出直した `start` で 1 回取得し直す（`changed` と同じ。`status` が `idle` なら読まない）。`stop` の時点の値と `start` の時点の値を比べ、間で変わって戻ったものは変化とみなさない。`start` が自分で読み始めたときは重ねて読まない。止まっている間も、続いていたアクション列（`navigate` の `onResult` など）は Store を書き換えうる。
- `reload` アクションは、そのデータソースの次の結果（取得が終わって `loading` から抜けたとき）を待つ。成功（購読型なら最初の値）なら続け、失敗なら列を止める。画面が消えたら失敗で返す。知らない名前は `actionNotHandled`。アクションの実行が取り消されたら、待ちだけを外して取り消しで返り、取得そのものは続ける。

### 11.1 ノードに書いた `data`

任意のノードに `data` を書ける。表は `schema/samples/datascope/`。

- そのノードの子孫からだけ見える。名前が重なったら内側が優先（画面の `data` より、外側のノードより）。宣言した名前は、まだ読んでいなくても外側の同じ名前を隠す（値は `null`）。
- 名前は完全一致（コードポイントの並び）で引く。ただし内側の名前は、正規等価（NFC と NFD、KELVIN SIGN と `K`）で綴りの違う外側の名前も隠す（`data` は正規等価なキーを 2 つ持たないため。7 節）。隠された名前は、式では `null`、名前から引いても見つからない。式から見える `data` のキーの綴りは内側の宣言のもの。大文字小文字・異体字セレクタ・全角は別の名前。
- 結果は Store の `nodeData.<owner>.<名前>` に書く。式から `nodeData` は見えない（式のルートは `state`・`data`・`env` だけ）。ノードが消えても結果は消さない（`stop` と同じく、終わった結果は残す）。
- `owner` はノードを区別する文字列で、`SduiDataScope.owner(location, itemKeys)` で作る。`location` はノードの場所、`itemKeys` はそのノードを囲む `list` / `grid` の項目のキー（外側から順）。キーはコードポイントを 16 進で `-` でつなぎ、`/` で区切って足す（`a.template/6b-3a-31`）。正規等価で綴りの違うキーも別の `owner` になる。
- 見える範囲は `SduiDataScope` が決める。`entering(owner, names)` で 1 段足し、`target(name)` で名前のデータソース（画面か、どのノードか、値の置き場所）を引く（隠されていれば `null`）。子孫の式は `SduiStore.scope(functions, data)` に範囲を渡して評価する。子孫のイベント（`onTap`・`onAppear` など）のアクションの式も同じ範囲で、`call` の先・`request` の `onSuccess` などの中からも見える（`SduiActionRunner` の `scoped`。表は `schema/samples/actions/run.json` の `layers` のある行）。ただし `navigate` の `onResult` は、開いた画面が閉じてから画面の範囲で走るので、書いた所のノードの `data` は見えない（1.5 節。画面の `data` は見える）。
- そのノードの `SduiDataSources` を `owner` 付きで作り、ノードが表示されたら `start`、消えたら `stop` する（読み込みの決まりは画面の `data` と同じ）。`request` は、そのノードの外側の範囲と、そのノードの一時スコープ（`template` の中なら `item`・`index`）で評価する。同じノードの兄弟の名前や自分の結果は見えない（外側に同じ名前があれば、外側の値を読む）。実行時の報告の場所は `<ノード>.data.<名前>`。
- `reload` アクションと `async` の `source` は、その場所の範囲で `target(name)` を引き、どのノードの `SduiDataSources` か（または画面か）を決める。その場所の範囲に、そのノード自身の `data` は入らない（子孫だけに見えるため。`async` に `data` を書いても、自分の `source` からは引けない。イベントの `reload`・式も同じ）。
- レンダラは、画面の `data` と同じく、ノードを初めて描くときにデータソースを作り（`initial` は最初の描画から見える）、ノードが出たら `start`（そのノードの `onAppear` の列より先）、消えたら `stop` する（回転などの構成の変更では止めない。作り直した後のコンポジションに出てこなかったノードは、そこで止める）。`nodeData` が変われば、変わった名前を読むノードを描き直す（2.2 節）。
  - 同じノード（同じ `owner`）でも、一時スコープ（`item`・`index`）が替わったら（`key` の無い `list` の先頭に項目を足したときなど）、前のデータソースを止めて作り直し、出ていればすぐ読む。`request` はいつも今の項目で評価する。
  - 読み終えた結果とデータソースは、ノードが消えても画面が生きている間は残る（出直したときに前の値から描く）。

### 11.2 ページ送り（`paging` と `loadMore`）

長い一覧を、末尾に近づいたら次のページを取って前の値の後ろに足す。データソースに `paging` を書き、`list`・`grid` の `onEndReached`（14.1 節）か、ボタンの `loadMore` アクションで続きを読む。表は `schema/samples/data/paging.json`。

```json
"data": {
  "results": {
    "request": { "endpoint": "search", "query": "${state.q}", "after": "${page.cursor}" },
    "reloadOn": ["state.q"],
    "paging": { "items": "edges", "cursor": "pageInfo.endCursor", "hasMore": "pageInfo.hasNextPage" }
  }
}
```

- `paging` のキー（パスはどれも 1 ページ分の応答の中のパス）: `items`（必須。項目の配列。`""` なら応答そのものが配列）、`cursor`（次のページを指す値）、`hasMore`（続きがあるかの真偽）、`direction`（続きのページを足す向き。`append`（既定。今の項目の後ろ）か `prepend`（前。チャットの古いメッセージを上へ読み返す一覧）。`null` は書かないのと同じ。ほかの値（大文字小文字の違う綴り・文字列でない値を含む）はその場所に報告して `append`。`items` が無くても報告する）。
  - `items` が無い・読めないときは `paging` を無いものとし、`<場所>.paging.items` に `invalidDataSource`。
  - `cursor`・`hasMore` が読めない（空・`a..b`・文字列でない）ときはその場所に報告して無いものとする。知らないキーも報告する。
  - `paging` がオブジェクトでなければ `<場所>.paging` に報告して無いものとする。
- `request` の中では一時スコープ `page`（`{"index", "cursor"}`）が見える。1 ページ目（`start`・`reload`・`reloadOn` の変化）は `{"index": 0, "cursor": null}`。続きのページは、`index` が読んだページの数（0 から数えた次のページの番号。ページ番号の API は `${page.index + 1}` などと書く）、`cursor` が今の値の `paging.cursor` のパスの値（無ければ `null`）。
- `paging` を書いたデータソースは、`data.<名前>` に `loadingMore`（続きを取得中）・`hasMore`（続きがある）・`moreError`（続きの最後の失敗。`error` と同じ形）も出す。書かないデータソースの形は変わらない。
- **続きを読む（`loadMore`）**: 表示中で、1 ページ目を読み終えていて（`status` が `success`）、ほかの取得（1 ページ目・続き・値を流している途中の購読）が無く、`hasMore` のときだけ取得する。それ以外は何もしない（同時に 2 回来ても 1 回だけ読む）。続きはアプリの `fetch` で 1 回だけ取る（購読はしない）。
- **`hasMore`**: 1 ページ目を読む前は `false`。項目の配列が今の値に無い・10000 個（`list` の上限）以上なら `false`。`paging.hasMore` を書いたら、今の値のそのパスが `true` のときだけ `true`（`"yes"`・`1` は偽）。書かなければ、最後に読んだページの項目が空でなければ `true`。
- **足し方**: 続きのページが届いたら、新しいページの値の `items` のパスを「今の項目 + 新しい項目」（`direction` が `prepend` なら「新しい項目 + 今の項目」）にしたものを値にする（カーソル・`hasMore` など、ほかの所は新しいページのもの）。今の値か新しいページの `items` が配列でなければ、値を残して `moreError` を `{"message": "invalid page"}` にし、`<場所>.paging.items` に `dataSourceFailed` を報告する。
- **失敗**: 続きの取得の失敗は `moreError` に入れ、`status`・`value`・`error` は変えない。次の `loadMore` で、もう一度同じページを読む（`moreError` は始めたときに `null` に戻る）。`SduiError` 以外の失敗の扱いは 1 ページ目と同じ。
- **重なったとき**: 続きの取得中に 1 ページ目から読み直す（`reload`・`reloadOn` の変化）と、続きの取得は取り消して捨てる（`moreError` も `null` に戻す）。画面が消えたら（`stop`）続きの取得も取り消す（値は残す）。取り消した取得の結果は捨てる。
- **`loadMore` アクション**: 続きの結果を待つ。成功なら続け、失敗・取り消しなら列を止める。続きをすでに取得中なら、新しく読まずにその結果を待つ（2 回来ても 1 回だけ読み、どちらも同じ結果で続く）。それ以外で読まなかったとき（上の条件に当たらない）は待たずに続ける。知らない名前は `actionNotHandled`。名前の引き方は `reload` と同じ（その場所から見える `data`）。
- 項目のキー（`list` の `key`）が重なったときは、ふつうの `list` と同じく `i:<添字>` にして報告する（14.1 節）。

### 11.3 一定の間隔で取得し直す（`refreshInterval`）

表示している間、前の取得が終わってから決まった秒数ごとに取得し直す（在庫・配送状況・タイムラインなど）。表は `schema/samples/data/refresh.json`（状態）と `schema/samples/parse/documents.json`（読み方）。

```json
"data": {
  "orders": { "request": { "endpoint": "orders" }, "refreshInterval": 30 }
}
```

- 値は秒の数。5〜86400 の外は範囲に収めて `invalidDataSource`（場所は `<場所>.refreshInterval`）を報告する（短すぎる間隔でサーバに負荷をかけないため）。数でなければ報告して無いものとする。`null` は書かないのと同じ。
- **式で書く**: `${式}` を書くと、条件で止められる（お届け済みになった注文の配送状況・終わった試合のスコアなど）。
  - 読むときには評価せず、1 ページ目の取得が終わるたび（そのときの `state`・`data`・`env` で。取得した値も読める）と、時が来て取得し直す前に評価し直す。
  - 評価した値が `null`・0 以下の数なら止める（報告しない）。
  - 0 より大きい数は上と同じく 5〜86400 に収め、外なら報告する。
  - 数でも `null` でもなければ `invalidDataSource` を報告して止める。
  - 決め方の表は `schema/samples/refresh/interval.json`（`SduiDataSource.resolveRefreshInterval`）。
  - 止めた後は、次に取得が終わったとき（`reload`・`reloadOn` の変化など）にまた評価する。

  ```json
  "order": { "request": { "endpoint": "order" }, "refreshInterval": "${data.order.value.status == 'delivered' ? null : 60}" }
  ```

- **待つ条件**: 表示中（`start` から `stop` まで）で、アプリが前面にいて（iOS は 5.4 節の `env.now` と同じ決め方、Android は画面の Activity が `STARTED` 以上。別の Activity の下にいる間は止まり、モーダルに覆われただけなら止まらない。macOS では見ない）、一度は読み終えていて（`status` が `success` か `error`）、ほかの取得（1 ページ目・続きのページ・値を流している途中の購読）が無いときだけ待つ。`manual` は、最初の `reload` で読み終えてから待つ。購読型の取得は、値を流している間は待たず、流し終えてから待つ。
- **測り方**: 1 ページ目の取得が終わった時（成功・失敗・流し終えた）から測る。`reload`・`reloadOn` の変化で取得し直したら、その終わりから測り直す。時計は戻らない時計で、端末の時刻を変えても変わらず、端末が眠っている間は進まない（iOS は `SuspendingClock`、Android は `System.nanoTime` と `delay`）。
- **待つ秒数**（`SduiDataSourceState.refreshDelay`）: `refreshInterval × 2^min(続けて失敗した数, 3)`。続けて失敗すると 2・4・8 倍に延び、成功（購読なら値を受け取った）で元に戻る。値を 1 つも流さずに終わった購読も失敗に数える。続きのページの失敗は数えない。
- 時が来たら `refresh` の出来事として取得し直す（`reload` と同じく 1 ページ目から。`status` は `loading` になり、`value` は残す）。続きのページまで読んでいた値は 1 ページ目に戻る。
- 画面が消えたら・前面を離れたら待ちをやめ、表示し直したら・前面に戻ったら、前の取得が終わった時から測った残りを待つ（もう時が来ていればすぐ取得し直す）。
- 取得し直す途中で画面が消えたら、ほかの取得と同じく `idle` に戻る（11 節の `stop`）。`onAppear` は次の `start` ですぐ読み、`manual` は次の `reload` まで待たない。

### 11.4 届いた値を足していく（`mode: "append"`）

購読型の取得（11 節）で、届いた値を差し替えずに今の値に足していく（チャットの返答の文字が少しずつ出る・タイムラインに新しい項目が増える）。表は `schema/samples/stream/append.json`（足し方。Lean の模型 `formal/datasource` が決めた `append-model-random.json` も）と `schema/samples/data/stream.json`（状態）。

```json
"data": {
  "reply": { "request": { "endpoint": "chat.stream" }, "mode": "append", "limit": 4000 },
  "timeline": { "request": { "endpoint": "timeline.live" }, "mode": "append", "limit": 200, "initial": [] }
}
```

- `mode` は `replace`（既定。今までどおり差し替え）か `append`。ほかの値は `invalidDataSource`（場所は `<場所>.mode`）を報告して `replace`。
- `limit` は残す項目の数（配列）・コードポイントの数（文字列）。1〜10000 の整数で、既定は 1000。範囲の外は範囲に収め、整数でなければ既定にして、どちらも `invalidDataSource`（場所は `<場所>.limit`）を報告する。
- `paging` と一緒には使えない。両方あれば `invalidDataSource`（場所は `<場所>.mode`）を報告して `replace` にする。
- **足し方**（`SduiStreamAppend`。値どうしの純粋な関数）:
  - 届いた値が配列: 今の値が配列なら後ろにつなぎ、`null` ならその配列にする。
  - 届いた値が文字列: 今の値が文字列なら後ろに連結し、`null` ならその文字列にする。今の値が配列なら 1 項目として足す（ログの行など）。
  - 届いた値がそのほか（オブジェクト・数・真偽）: 今の値が配列なら 1 項目として足し、`null` なら 1 項目の配列にする。
  - 型が合わない（文字列の今の値に配列・オブジェクトが届いた など）: 今の値が `null` だったとして足し直し、`dataSourceFailed`（場所は `data.<名前>`）を報告する。
  - `null` が届いたら値を変えずに報告する。
  - `limit` を超えたら古い側から捨てる（配列は項目、文字列はコードポイント）。文字列を切った先頭が結合文字（U+0300〜U+036F・U+3099〜U+309A・U+FE00〜U+FE0F・U+200D・U+1F3FB〜U+1F3FF・U+E0100〜U+E01EF）なら、それも捨てる（`limit` を超えない。文字の途中から始めない）。数え方は式の `length` と同じコードポイントで、端末の設定で変わらない。
- **いつから足すか**: 新しい取得（`start`・`reload`・`changed`・`refresh`）の最初の値は、`initial`（無ければ `null`）に足す。それまでは前の値を見せたままにする（取得し直す間に空にならない）。同じ取得の 2 つ目からは今の値に足す。画面が消えて購読し直したときも新しい取得なので、`initial` から足し直す。
- 1 回きりの取得（`values` が `nil` / `null` の Fetcher。`succeeded`）は、`append` でも差し替える。
- 速すぎる更新の間引き・接続の状態の見せ方は、アプリの取得の実装が受け持つ（値を流す間隔をアプリが決める）。

## 12. スタイル

`props` に書く見た目の指定。`SduiStyle`（どのコンポーネントにも書ける）と `SduiTextStyle`（文字を出すコンポーネントが読む）が、評価済みの `props` から読む。表は `schema/samples/style/`。

- 値が `null`、またはキーが無いものは「指定なし」。報告しない（`${state.x}` が未設定のとき）。
- 読めない値は `invalidProp`（場所は `<ノード>.props.<キー>`）を報告し、指定なしとして描く。
- 長さの単位は iOS の pt・Android の dp。**長さ**は 0 以上 10000 以下の数。
- 左右は書字方向に従う `start` / `end` で書く（`left` / `right` は使わない。アラビア語などでは左右が入れ替わる）。

| キー | 値 |
| --- | --- |
| `padding` | 長さ（四辺とも）か、`{top, bottom, start, end, horizontal, vertical}`。辺ごとの指定が `horizontal` / `vertical` より勝ち、どちらも無い辺は 0。知らないキー・読めない辺は `invalidProp`（場所は `props.padding.<キー>`）を報告し、その辺は書かなかったものとする（オブジェクトなら、辺がすべて読めなくても四辺 0 の指定になる） |
| `width` / `height` | 長さか `"fill"`（親いっぱい。`column` の `height`・`row` の `width` の `fill` は、ほかの子を測った残りを `spacer`・`scroll` と等分する）。省略時は中身の大きさ |
| `minWidth` / `maxWidth` / `minHeight` / `maxHeight` | 幅・高さの下限と上限。長さ（`padding` を含む）。下限が上限より大きければ下限が勝つ。<br>・`width` / `height` が数なら、その数を下限と上限に収める。<br>・指定なし・`fill` なら、上限までの大きさを中身に使わせ、下限より小さければ下限まで広げる（中身は 13 節の揃えで置く）。**下限は、親が使わせてよい大きさまでしか広げない**（横幅 100 の枠の中の `minWidth: 200` は 100）。<br>・残りを分け合う子・ほかの子に合わせる子・スクロールの中での振る舞いは 13 節。<br>・下限・上限だけが変わったときは、`animation` があっても動かさず、すぐ切り替える（ほかの見た目と同時に変わったときは、iOS では一緒に動く） |
| `aspectRatio` | 幅 ÷ 高さ。0 より大きく 1000 以下 |
| `background` | 色、または線形のグラデーション `{linear: {colors, stops, from, to}}`。<br>・`colors` は 2 以上 16 以下の色の配列（`@color/…` も書ける）、`stops` は色と同じ数の 0 以上 1 以下の数で小さい順（同じ値は可。色をくっきり切り替える）、省略・`null` は等間隔。<br>・`from` / `to` は始点・終点で、`stack` の `alignment` と同じ 9 点（`start` / `end` は書字方向に従う）、省略・`null` は、もう片方を書いていればその反対の点（中心について点対称。`from: "bottom"` だけなら `bottom` → `top`）、どちらも無ければ `top` / `bottom`。<br>・枠の中の 2 点を結ぶ向きに、`background` の色と同じく角丸の内側を塗る。<br>・読めない色が 1 つでもあれば、その色の場所（`props.background.linear.colors.<i>`）に報告して背景なし。このとき `stops` は読まず報告もしない（`from` / `to` は読んで報告する）。<br>・色が 2 未満・17 以上・配列でないときは `props.background.linear.colors` に報告して背景なし。`stops` が読めなければ報告して等間隔。<br>・`from` / `to` が読めなければ報告して省略と同じに扱い、同じ点なら `props.background.linear.to` に報告して `top` → `bottom`。<br>・`linear` も `radial` も無ければ `props.background` に、知らないキーは `props.background.<キー>`・`props.background.linear.<キー>` に報告する。<br>・**放射状のグラデーション** `{radial: {colors, stops, center, radius}}` は、`center` から外へ色を変える。<br>・`colors`・`stops` の読み方・報告は `linear` と同じ（場所は `props.background.radial.…`）。<br>・`center` は 9 点の名前か `{x, y}`（どちらも 0 以上 1 以下。`x` は書き始めの辺から測り、右から左の画面では右から。省いた方は 0.5）、省略・`null` は `center`。<br>・`radius` は 0 より大きく 10 以下の数（既定 0.5）。<br>・形は枠と同じ縦横比の楕円で（正方形の枠なら円）、横の半径は枠の幅 × `radius`、縦の半径は枠の高さ × `radius`（真ん中で 0.5 なら 4 辺に接する）。楕円の外は最後の色。<br>・読めない `center`・`radius` は報告して既定、`{x, y}` の知らないキーは `…center.<キー>` に報告する。<br>・`linear` と `radial` を両方書いたら `linear` を使い `props.background.radial` に報告する |
| `cornerRadius` | 長さ、または角ごとの長さのオブジェクト `{topStart, topEnd, bottomStart, bottomEnd}`。背景と中身をこの角丸で切り抜く（枠線・影も同じ形）。長さなら 4 つの角に同じ値。<br>・オブジェクトの左右は書字方向に従い（`topStart` は日本語・英語では左上）、書かない・`null` の角は 0、`{}` は 4 つとも 0（角丸なしで切り抜く）。<br>・読めない角は `props.cornerRadius.<キー>` に報告して 0、知らないキーは `props.cornerRadius.<キー>` に報告する（知らないキーを先に、UTF-16 の順で）。<br>・長さでもオブジェクトでもなければ `props.cornerRadius` に報告して角丸なし。<br>・角の半径が枠に収まらないときは、書き始め側の上下の和・書き終わり側の上下の和がそれぞれ短い辺を超えたらその 2 つを同じ比で縮め、それでも上・下の辺の長さを超える組が残れば 4 つを同じ比で縮める（4 つ同じ値なら短い辺の半分まで）。角は円弧 |
| `border` | `{width, color}`。`width` は長さで、省略時・読めないときは 1（読めなければ `props.border.width` に報告）。`color` は必須で、無い・`null` なら `props.border` に、読めなければ `props.border.color` に報告して枠線なし。知らないキーは `props.border.<キー>` に報告 |
| `opacity` | 0 以上 1 以下 |
| `shadow` | 枠の外側に落とす影 `{color, blur, x, y}`。<br>・数の意味は Figma のドロップシャドウ（CSS の `box-shadow`）と同じで、`cornerRadius` の角丸の枠の形の影を、ぼかしの標準偏差 `blur ÷ 2` でぼかし、`x`・`y` だけずらして、枠の外側にだけ描く（背景が透明・半透明でも枠の内側には描かない。中身の形には沿わない）。<br>・`color` は色（既定 `#00000040`）、`blur` は 0 以上 100 以下の数（既定 4）、`x`・`y` は -1000 以上 1000 以下の数（既定 0・4。`x` の正は書き終わり側、`y` の正は下）。キーの省略・`null` は既定値。<br>・読めない値は `props.shadow.<キー>` に報告して既定値、知らないキーは `props.shadow.<キー>` に報告する。<br>・オブジェクトでなければ `props.shadow` に報告して影なし。`{}` は既定の影 |
| `offset` | 描く位置のずらし `{x, y}`。並びの中の大きさ・位置（親が測る枠、後ろの兄弟の位置）は変えず、描く所だけを動かす（CSS の `position: relative` と `translate` と同じ）。押せる所・読み上げの枠も一緒に動く。<br>・`x`・`y` は -1000 以上 1000 以下の数（既定 0。`x` の正は書き終わり側、`y` の正は下）。重なりは描く順のとおり（後ろの兄弟が上）。キーの省略・`null` は 0。<br>・読めない値は `props.offset.<キー>` に報告して 0、知らないキーは `props.offset.<キー>` に報告する。<br>・オブジェクトでなければ `props.offset` に報告してずらさない。`animation` では動かさない。<br>・出現の動き（`appear`）の見えたかの判定と、`id` の枠（`scrollTo` など）は、ずらす前の位置で決める。`panel` に書いたときは決めない |
| `animation` | スタイルの値が変わったとき（`${}` の結果が変わったとき）に、前の見た目から新しい見た目へ動かす。`{duration, curve}`。<br>・`duration` は 0 以上 10000 以下のミリ秒（既定 300。`0` はすぐ切り替える）、`curve` は速さの変わり方で `easeInOut`（既定。3 次ベジェ 0.42, 0, 0.58, 1）・`easeIn`（0.42, 0, 1, 1）・`easeOut`（0, 0, 0.58, 1）・`linear`・`spring`（ばね。減衰比 0.825 で、`duration` はばねの周期。少し行き過ぎて戻る）。<br>・動かすのは、このノードの `opacity`・`background` の色・`cornerRadius`・`border`・`width` / `height`（数から数へは値を、指定なし・`fill` と数の間では今の大きさから新しい大きさへ枠を動かす。中身は新しい大きさで並べる）・`padding`。<br>・キーの省略・`null` は既定値、読めない値は `props.animation.<キー>` に報告して既定値、知らないキーは `props.animation.<キー>` に報告する。<br>・オブジェクトでなければ `props.animation` に報告して動かさない。<br>・`{}` は 300 ミリ秒の `easeInOut`。名前は大文字小文字を区別する |
| `blur` | 背景と中身を枠の中でぼかす量。0 以上 100 以下の数で、ぼかしの標準偏差は `blur ÷ 2`（`shadow` の `blur` と同じ）。ぼかしは枠（`cornerRadius` の角丸）の外にはみ出さず、枠の外の色を混ぜない。枠の外は透明とみなして混ぜるので、不透明な `background` でも縁の近く（標準偏差の 3 倍ほどの幅）は透ける。`0` はぼかさない。読めない値は報告して、ぼかさない |
| `material` | 背景の下に敷くすりガラス。`ultraThin`・`thin`・`regular`・`thick` のどれか（後ろほど不透明）で、枠の後ろにあるものを透かしてぼかす。上に `background` を重ねられる（半透明の色で色味を足す）。名前は大文字小文字を区別する。読めない値は報告して、敷かない |
| `ignoresSafeArea` | 安全領域（状態バー・ナビゲーションバー・下の帯）を無視して広げる辺。`top`・`bottom`・`all`。<br>・画像を状態バーの下まで敷く画面で、画面の端に接するノード（`body`・`scroll`・`list` など）に書く。<br>・バーを透かすには `navigation.barStyle`（1.4 節）も書く。名前は大文字小文字を区別する。読めない値は報告して、広げない。<br>・iOS は SwiftUI の `ignoresSafeArea(.container, edges:)`（キーボードの分は無視しない）。<br>・Android は、画面の上にバーを重ねて描く側（標準のホストでは `barStyle` が `transparent`・`scrollEdge` の画面）が渡した高さ（`LocalSduiSafeArea`）の分だけ、親に伝える大きさは変えずに中身を広げて上（下）へずらして置く。広げた所は押せない（押せるのは元の枠の中）。<br>・iOS は広げた枠が押せる範囲と測る枠（`id` で測る位置）になる。押せる範囲と測る枠は決めない。<br>・Android は `automatic`・`standard` の画面では広げない（渡す高さが 0。iOS はバーと状態バーの下まで広げる）。<br>・バーを隠した画面（`bar: hidden`）では、両 OS とも状態バーの裏まで広げる（1.4 節）。<br>・端に接していないノード・大きさを決めたノード・入れ子で両方に書いたときの描き方は決めない。<br>・Android の標準のホストは下の帯を受け持たない（`bottom` はアプリが下の帯を空けずに渡したときだけ効く） |
| `backgroundIgnoresSafeArea` | 塗り（`background` の色・グラデーションと `material`）だけを、安全領域の外まで広げる辺。`top`・`bottom`・`all`。中身と枠（大きさ・押せる範囲・測る枠）は動かさない。<br>・画面の上に重ねた固定のヘッダーの塗りを状態バーの下まで広げ、文字・アイコンは安全領域の中に置くのに使う（iOS の `.background(Color.x.ignoresSafeArea())` の形）。<br>・広げる量は `ignoresSafeArea` と同じ（iOS は安全領域、Android は重ねて描く側が渡した高さ。`automatic`・`standard` の画面では Android は広げない）。<br>・グラデーションは広げた範囲全体を 1 つの範囲として掛ける。<br>・`ignoresSafeArea` で枠ごと広げた辺はそれ以上広げない。<br>・`cornerRadius`・`blur`・`opacity` を書いたノードは塗りを枠で切る・枠の層に描くので広げない（読めた値によらない。`cornerRadius: 0`・`opacity: 1` でも広げない。読めずに報告した値は書かなかったものとみなす）。<br>・`backgroundIgnoresSafeArea` の読めない値は報告して、広げない。<br>・`opacity` などを `animation` で動かしている間も、行き先の値で決める。<br>・Android の標準のホストは下の帯を受け持たない（`bottom` はアプリが下の帯を空けずに渡したときだけ効く）。<br>・iOS はノードが画面の端（安全領域の線）に接していなければ広がらない。<br>・端に接していないノードの描き方と、`button`・`menu` を持つノードでの描き方は決めない |
| `fontSize` | 0 より大きく 1000 以下 |
| `fontWeight` | `ultraLight`(100)・`thin`(200)・`light`(300)・`regular`(400)・`medium`(500)・`semibold`(600)・`bold`(700)・`heavy`(800)・`black`(900)、または 100〜900 の 100 刻みの数。名前の大文字小文字は区別する |
| `color` | 文字の色。`background` と同じグラデーション（線形 `{linear: {colors, stops, from, to}}`・放射状 `{radial: {colors, stops, center, radius}}`）も書ける（読み方・報告は `background` と同じで、場所は `props.color.…`）。<br>・グラデーションは `text`（`spans` を含む）・`button` の文字と `markdown` のかたまりごと（段落・見出し・項目・記号・コード）に、描いた文字の範囲（いちばん左の行の左端からいちばん右の行の右端まで、上から下まで。`width: fill` でも枠の幅ではない）全体へ 1 つ掛け、行ごとには掛けない。<br>・`spans` の部分は、自分の `color` を書いたものとリンクの部分（ノードで 1 色の色）を 1 色で塗る。<br>・ほかの部品（入力・選択・`toggle` の見出しなど）はグラデーションの最初の色の 1 色で塗る。<br>・`divider`・`progress`・`skeleton` の `color` はこの文字の色ではなく部品の色で、グラデーションは書けない（`props.color` に報告して既定の色）。<br>・`textAlign` などで文字のかたまりが動いても、グラデーションは文字と一緒に動く |
| `textAlign` | `start` / `center` / `end`（行どうしの揃えと、`text`・`button` が文字より広い枠（`width: fill` など）にあるときの文字のかたまりの横の置き場所。縦は上。折り返した行も、枠の幅の中で同じ向きに揃う。ほかの入力系は行どうしの揃えだけ（`textField` の `placeholder` も、入力した文字と同じ揃え）。`start` / `end` は画面の向き（`layoutDirection`）の先頭・末尾で、文字列の中身の向きでは決めない。左から右の画面に右から左の段落を置いても、`start` は左） |
| `maxLines` | 1 以上 1000 以下の整数。省略時は行数を制限しない。入力欄（`textField`）の行数には使わない（13.1 節の `minRows`・`maxRows`） |
| `minimumScaleFactor` | `maxLines` の行に入りきらない `text`（`spans` を含む）・`button` の文字を、字の大きさをこの割合まで小さくして入れる。<br>・0 より大きく 1 以下の数（`1` は縮めない。省略時も縮めない）。<br>・ほかの部品（入力・選択・`toggle` の見出しなど）では使わない。<br>・縮めても入らなければ、今までどおり最後の行の末尾を `…` にする。<br>・縮めるのはノード全体を同じ割合で（`spans` の部分ごとには決めない）。<br>・`maxLines` が無ければ使わない（報告しない）。<br>・iOS は SwiftUI の `minimumScaleFactor`、Android は Compose の `TextAutoSize.StepBased`（字の大きさを 0.25 ずつ）で、縮めた大きさの細かい値と、`lineHeight`・`letterSpacing` を一緒に縮めるかは OS で違ってよい。<br>・大見出し・値引きの数字のように 1 行で見せたい文字が、端末の書体の字の幅で折れるのを防ぐのに使う |
| `textOverflow` | 枠・`maxLines` に入りきらない `text`（`spans`・`format: markdown` を含む）・`button` の文字の切り方。`ellipsis`（既定。最後に見える行の末尾を `…` にする）か `clip`（`…` を付けず、入る行だけを描く）。<br>・`clip` の折り返しは、行の数を制限しないときと同じ。最後に見える行に入りきらない語は、次の（見えない）行へ行くので描かない（字の途中では切らない）。<br>・固定の `height` に入りきらないときは、`ellipsis` と同じく、丸ごと入る行だけを上から描く。<br>・読み上げは、描いていない所も含めて全部を読む。<br>・`minimumScaleFactor`（1 未満）が効いている文字では使わない（縮めても入らなければ `…`）。<br>・ほかの部品（入力・選択・`toggle` の見出し・`markdown`・`table` など）では使わない。名前は大文字小文字を区別する |
| `textScaling` | 利用者の文字の大きさの設定（iOS の Dynamic Type、Android のフォントの倍率）に、どこまで従うか。書いたノードと、その子孫の文字に効く。<br>・`system`（既定。設定のとおり）、`fixed`（拡大も縮小もしない）、1 以上 10 以下の数（標準の大きさのその倍までは設定に従い、それより大きくしない。標準より小さい設定にはそのまま従う）。省略・`null` は、外側のノードの指定のまま。<br>・内側のノードに書いたものが勝つ（`fixed` の中の `system` は、その中だけ設定のとおりに戻す）。<br>・`fontSize` だけでなく、`lineHeight`・`letterSpacing`、入力欄・`calendar`・`chart`・`table` の文字にも効く。`panel` の中身にも効く。<br>・数の上限は、iOS では設定の段のうち超えない所まで（1.3 なら約 1.24 倍）、Android ではその倍率の設定の端末と同じ拡大。<br>・OS が別に出すもの（`menu`・`picker` の一覧、`datePicker` のダイアログ、`navigation` のバー・タブのバー）と、遷移した先の画面には効かない。行（`list` の `template` のルート）に書いたものは、その行の `swipeActions` のボタンには効かない（`list` に書けば効く）。<br>・大きな文字が要る利用者がいるので、時計の数字・ロゴのような文字・決まった大きさの札だけに使い、本文は止めずに上限を付ける |
| `fontFamily` | 書体。`system`（標準）・`serif`（明朝・セリフ体）・`monospace`（等幅）・`rounded`（丸ゴシック）、またはアプリが登録した書体 `@font/<名前>`（名前は最初の `/` より後ろ全部で、空にはできない。Swift は `.sduiFonts([名前: フォント名])`、Compose は `SduiConfiguration(fonts = mapOf(名前 to FontFamily))` で登録する）。登録の無い名前は標準の書体で描く（JSON ではなくアプリの登録の誤りなので報告しない）。大文字小文字を区別する |
| `italic` | bool。斜体にするか |
| `lineHeight` | 行の高さ（行の上端から次の行の上端まで）。0 より大きく 1000 以下。1 行目の上と最後の行の下には足さず、行と行の間だけを広げる。書体の本来の行の高さより小さい値は、本来の行の高さで止める（詰めない。行は重ねない）。文字の大きさと同じく利用者の設定に従って拡大する |
| `letterSpacing` | 文字の間隔。-100 以上 100 以下（負で詰める）。利用者の設定に従って拡大する |
| `textDecoration` | `none`・`underline`（下線）・`strikethrough`（取り消し線）。`none` は名前付きのスタイルの線を消すとき |

**色**は `#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA`（16 進。大文字小文字は問わない。アルファは末尾で、Android の `#AARRGGBB` とは順番が違う）。半角の `#` と ASCII の 16 進数字だけを受け付け、`red` のような名前や `#` の無いものは `invalidProp`。長さと色は、テーマのトークン（`@space/…`・`@radius/…`・`@color/…`）でも書ける（15 節）。

- キー（`padding` の辺の名前なども）と、`fill`・`fontWeight` の名前は正規化せず、コードポイントの並びで比べる。
- 数の `-0` は `0` として読む。

**描く順番**（外側から）: `offset`（押せる所・読み上げの枠も一緒に動く） → `opacity` → `shadow` → `border` → `cornerRadius` で切り抜き（`blur` があれば角丸がなくても枠で切り抜く） → `material` → `blur` → `background` → `width` / `height`（と下限・上限）/ `aspectRatio` の枠 → `padding` → 中身（`list`・`grid` の `padding` はスクロールの内側に付く。14.1 節）。`width` / `height` は `padding` を含む大きさ（CSS の `box-sizing: border-box` と同じ）。

### 12.1 読み上げ

VoiceOver（iOS）・TalkBack（Android）の読み上げの指定。どのコンポーネントの `props` にも書け、`SduiAccessibility` が評価済みの `props` から読む。表は `schema/samples/accessibility/`。読み方（`null`・キーが無いものは指定なし、読めない値は `invalidProp` を報告して指定なし、キーはコードポイントの並びで比べる）は 12 節と同じ。

| キー | 値 |
| --- | --- |
| `accessibilityLabel` | 空でない文字列。読み上げる名前。付けたノードは子孫と合わせて 1 つの要素になり、子孫の文字の代わりにこの名前を読む |
| `accessibilityHint` | 空でない文字列。押したときに起きることの説明（`button` だけ。下の注意） |
| `accessibilityHidden` | `true` / `false`。`true` なら、ノードと子孫を読み上げない（飾りの画像など） |
| `accessibilityHeading` | `true` / `false`。`true` なら見出しとして読む（見出しだけを順にたどれる。下の注意） |
| `accessibilitySelected` | `true` / `false`。`true` なら選択中として読む（チップ・タブ風のボタン・絞り込みの星など、選ばれていることを持つ部品。iOS の `isSelected`、Android の `selected`。読まれ方の言い回しはプラットフォームで違う）。式で状態に合わせて切り替える |

- 空の文字列は `invalidProp`（読み上げを消すのか既定に戻すのかがプラットフォームで違うため）。読ませたくないときは `accessibilityHidden` を使う。
- 文字列は書いたまま読ませる（正規化・前後の空白の削除をしない）。
- 名前付きのスタイル（15.1 節）には書けない（テーマの JSON の `styles` に書くと `invalidTheme` を報告して使わない）。
- **優先順位**: `accessibilityHidden: true` がいちばん強く、ほかの指定もコンポーネントの読み上げ（`image` の `alt`、`text`・`button` の文字）も読まない。次に `accessibilityLabel` が、コンポーネントが読むもの（`alt`・`text`・`title`・子孫の文字）の代わりになる。`alt` が無い・空の `image`（飾りとして読まない）も、`accessibilityLabel` があればそのラベルで読む。
- `accessibilityHidden: false`・`accessibilityHeading: false`・`accessibilitySelected: false` は指定なしと同じ（レンダラがもともと読まないもの、たとえば `alt` の無い画像・`pager` の位置の点を読ませる指定にはならない）。
- `accessibilityHeading: true` は、ノードを子孫と合わせて 1 つの要素にし、見出しとして読む。
- `accessibilitySelected: true` は、`button`（と `progress`）では要素をまとめ直さずに選択中の印を足し、ほかのノードでは見出しと同じく子孫と合わせて 1 つの要素にして印を足す。ラベルの文字に「選択中」と書き足す必要はない。
- **押せるノードの中の押せるノード**（押せるカードの中の、お気に入りのアイコンなど）は、`accessibilityLabel` があっても無くても、別の読み上げの要素のまま残り、それだけを押せる。外のノードの読み上げに、中の押せるノードのラベルは入らない（押せないノードのラベルは、Android では外のノードと一緒に読む）。外のノードに `accessibilityLabel`・`accessibilityHidden` があるときは、上のとおり中の押せるノードごとまとめる（隠す）ので当たらない。外が見出し・選択中・`swipeActions` のある行・`swipeCards` のカードのときは、iOS は中も 1 つの要素にまとめ、Android は中の押せるノードを別に残す（プラットフォームの差）。
- **効くコンポーネント**（`SduiAccessibility.applied(toType:)` が決める。表は `schema/samples/accessibility/applied.json`）:
  - `accessibilityHidden` はどのコンポーネントにも効く。
  - 入力（`textField`・`toggle`・`picker`・`datePicker`・`calendar`・`slider`）と `map` では、ラベル・ヒント・見出し・選択中を使わない（入力の読み上げ・操作を消さないため。入力は自分の値を読む。報告もしない）。
  - `accessibilityHint` は `button` だけ。iOS はラベルの後に、Android は押したときの説明（TalkBack の「ダブルタップで〜」）として読む。読まれ方の言い回しはプラットフォームで違う。
  - `hidden: true` のときは、ほかの指定を使わない。
- 未定: ラベル・見出しを付けたノードの中に押せる子（`button`）があるときの読み上げと操作（押せるものの外側には付けない）、読むものが無い見出し、読み上げの順番の指定、`button` 以外の役割（traits / role）。
- 文字の大きさの設定（iOS の Dynamic Type、Android のフォントの倍率）には、`fontSize` が従って拡大する（13 節）。`image` の `alt` は必須にしない（無ければ飾りとして読まない。13 節）。

## 13. 基本コンポーネント

`type` ごとの `props`（スタイル以外）を `SduiComponent.resolve` が評価済みの `props` から読む。表は `schema/samples/components/`。読み方（`null` は指定なし、読めない値は `invalidProp` を報告して既定値）は 12 節と同じ。スタイルはどのコンポーネントにも書ける。

| `type` | `props` | 既定 |
| --- | --- | --- |
| `text` | `text`: 文字列。数値・bool は 3 節の埋め込みと同じ形で文字にする。配列・オブジェクトは報告して空文字。`spans`: 部分ごとに装飾した文字（13.6 節）。`format`: `plain`・`markdown`（文の中の記法だけを読む。13.6 節）、`linkColor`・`codeBackground`: `format: markdown` のリンクの色・コードの後ろの塗り。折り返した文字の枠の幅は、描いた行のうちいちばん長い行の幅（親が許す幅いっぱいにはならない。`button` の文字も同じ。両 OS。`width` を書けばその幅） | `""`・`spans` なし・`plain`・`#007AFF`・`#7676801F` |
| `image` | `url`: 空でない文字列（キーが無ければ報告。`null` は読み込み中とみなして報告しない）、`contentMode`: `fit`（全体を収める）/ `fill`（枠を埋めて切り抜く）、`alt`: 読み上げ用の説明（無い・空文字なら飾りの画像として読み上げない）、`zoomable`: bool（その場で拡大できるか。下の「拡大」）。大きさは下の「`image` の大きさ」 | `url` なし・`fit`・`alt` なし・`false` |
| `video` | 動画。`url`: `image` の `url` と同じ読み方、`poster`: 再生できるまで出す画像の URL（空でない文字列。`contentMode` で収め、アプリの画像ローダーで読む。無ければ黒で塗る）、`autoplay`: bool（画面に半分以上見えたら自動で再生する。下の「動画の再生」）、`loop`: bool（終わったら初めから繰り返す）、`muted`: bool（音を消す。省略・`null`・読めないときは `autoplay` と同じ）、`controls`: bool（OS の標準の再生の操作を出す）、`contentMode`・`alt`: `image` と同じ（`alt` が無ければ読み上げない）。<br>・大きさは「`image` の大きさ」と同じく JSON だけで決める | `url` なし・`poster` なし・`false`・`false`・`autoplay` と同じ・`true`・`fit`・`alt` なし |
| `map` | 地図とピン（下の「地図」）。`latitude` / `longitude`: 真ん中の緯度（−90〜90）・経度（−180〜180）の数、`zoom`: 縮尺（0〜20 の数。小数も書ける。Web メルカトルの段で、1 増えると 2 倍に拡大）、`pins`: ピンの配列（要素は `{latitude, longitude, title, tint}`）、`interactive`: bool（指で動かす・拡大できるか）、`alt`: 地図全体の読み上げの説明（無い・空文字なら「Map」）。ピンを押したときは `onPinTap`。大きさは「`image` の大きさ」と同じく JSON だけで決める | `0`・`0`・`14`・ピンなし・`true`・`Map` |
| `icon` | 名前で指す、各 OS の標準の絵のアイコン（13.5 節）。`name`: 空でない文字列（キーが無ければ報告。`null` は報告しない）、`size`: 一辺の長さ（`width`・`height`・`aspectRatio` の枠を書いても絵はこの大きさのまま、枠の左上に置く）、`color`: 色（12 節の文字の `color` と同じグラデーションも書ける。絵の余白を含めた `size` の正方形全体に掛け、絵の形で切り抜く）、`alt`: 読み上げ用の説明（無い・空文字なら飾りとして読み上げない） | `name` なし（大きさぶん空ける）・`24`・文字の既定の色・`alt` なし |
| `button` | `title`: `text` と同じ、`disabled`: bool。押したときは `onTap` | `""`・`false` |
| `column` | 子を縦に並べる。`spacing`: 長さ、`alignment`: 子の横の揃え `start` / `center` / `end`、`items`・`key`: `template` を繰り返す項目（下の「並びの繰り返し」） | `0`・`start`・`[]`・なし |
| `row` | 子を横に並べる。`spacing`: 長さ、`alignment`: 子の縦の揃え `start`（上）/ `center` / `end`（下）、`wrap`: bool（`true` なら入らない子を次の行に送る折り返しの並び。下の「折り返しの並び」）、`lineSpacing`: 長さ（`@space/…`・`@radius/…` も可。`wrap` のときの行と行の間）、`minColumnWidth`: 1 以上の長さ（同上。`wrap` のときの 1 列の最小の幅）、`lineAlignment`: `start` / `center` / `end`（`wrap` のときの行の寄せ方）、`items`・`key`: `template` を繰り返す項目（下の「並びの繰り返し」） | `0`・`center`・`false`・`0`・なし・`start`・`[]`・なし |
| `stack` | 子を重ねる（後の子が手前）。`alignment`: `topStart`・`top`・`topEnd`・`start`・`center`・`end`・`bottomStart`・`bottom`・`bottomEnd`（`start` / `end` は縦が中央） | `topStart` |
| `firstFit` | 子を前から順に見て、中身の大きさのまま入る最初の 1 つだけを描く。どれも入らなければ最後の子を描く（「全部のタブが入れば等分、入らなければ横に流す」など。下の「入るほうを描く」）。`axis`: 入るかを見る向き `horizontal` / `vertical` | `horizontal` |
| `spacer` | `column` / `row` の残りを埋める（ほかの子を測った残りを、主軸の `fill`・`scroll` と等分する）。それ以外（`stack` の中・ルート・`scroll` の中）では `minLength` の大きさだけを取る。`minLength`: 長さ（SwiftUI の既定の最小間隔ではなく 0） | `0` |
| `scroll` | 子をスクロールさせる。親の残り（`column` / `row` の中では主軸の残りを `spacer`・`fill` と等分、それ以外では親いっぱい）に広がる。<br>・ただし親の並べる向きと交わる向きの `scroll`（`column` の中の横・`row` の中の縦）は、主軸の長さ（`column` の中なら `height`、`row` の中なら `width`）が無ければ残りを分け合わず、中身の大きさ（いちばん大きい子に合わせた長さ）を取り、交わる向きには親いっぱいに広がる（`fill` を書けば残りを分け合う）。<br>・子は間隔 0 で縦（横）に並べ、交わる向きに `alignment` で揃える（縦なら子の横の揃え、横なら子の縦の揃え。`start` は縦なら左・横なら上、`end` は縦なら右・横なら下。中身が枠より小さいときは枠の中で揃える。写真をめくる横の並びを縦の中央に置くなら `center`）。<br>・同じ向きの `scroll` の中（大きさの上限が無い向き。自分でスクロールする同じ向きの `list`・`grid` の行・`header`・`footer` の中も同じ）では、スクロールせずに並べるだけ。<br>・ただし外側の `scroll` との間か自分に、その向きの固定の大きさ（縦なら `height` の数、横なら `width` の数、または `aspectRatio`）を持つノードがあれば、上限があるので自分でスクロールする（`list`・`grid` も同じ。高さ 240 の `column` の中の `height: fill` の `scroll` は、240 の枠でスクロールする）。<br>・外側の `scroll` がスクロールさせている向きを主軸に持つ `column` / `row`（その向きに固定の大きさが無いもの）の中では、残りを分け合わずに中身の大きさを取る（縦の `scroll` の中の `column` に置いた横の `scroll` は、中身の高さになる）。<br>・子にノードの `sticky`（1.1 節）を書くと、その子はスクロールしても上端に貼り付く（縦だけ）。<br>・`id` を書くと `scrollTo` アクション（9 節）で動かせる。<br>・自分でスクロールする縦の `scroll` は、`list` と同じく開いたときに子を全部は組まず、見えている所とその少し先の子から組む（Android は `LazyColumn`。iOS は、`sticky` を書いた子が無ければ上から順に組んで組んだ子を持ち続け、見えている所の下端から半画面先まではすぐ、スクロールが止まっている間に 8 画面先まで 1 つずつ前もって組む。`sticky` を書いた子があれば `LazyVStack`。節が画面に入る 1 コマで大きな木を組んで引っかからないように）。<br>・組むことと見えることは別で、子の `onAppear` はその子が画面に入るとき（少し前のこともある）に走り、画面から外れて少し後に `onDisappear` が走る。子の `data` は見えている間だけ動く。<br>・スクロールで外れた子の入力の途中の状態は、`bind` した `state` のほかは残るとは限らない。<br>・まだ描いていない子の中の欄へは `focus`（9 節）が届かないので、先に `scrollTo` でその子を出す）。<br>・横の `scroll` と、同じ向きの `scroll` の中でスクロールしない `scroll` は、子を全部描く。<br>・中身の幅を取る縦の `scroll`（`row` の中で `width` の無いもの・外側の横の `scroll` か `marquee` の中にあるもの）も、`sticky` を書いた子が無ければ子を全部描く（見えていない子の幅を測れないため。子の `onAppear` は開いたときに全部走る）。<br>・`sticky` を書いた子（値が偽でも）があれば、そこでも見えている所だけを描く。<br>・`axis`: `vertical` / `horizontal`、`showsIndicators`: bool（Android では無視。8 節）、`alignment`: `start` / `center` / `end`、`scrollState`・`scrollThreshold`: スクロールの様子を `state` に書く（13.8 節）、`stickyInset`: 長さ（`@space/…`・`@radius/…` も可）。<br>・`stack` で上に重ねた固定のヘッダーの高さで、貼り付く子・`scrollTo` で止める位置・`section` の線を上端からこれだけ下げる（下の「上に重ねたヘッダー」） | `vertical`・`true`・`start`・書かない・`0`・`0` |
| `markdown` | Markdown の文字（13.7 節）。`text`: `text` と同じ読み方、`spacing`: かたまりの間の長さ、`linkColor`: リンクの色、`codeBackground`: コードの後ろの塗り | `""`・`12`・`#007AFF`・`#7676801F` |
| `html` | HTML の文字（13.7.1 節）。`text`・`spacing`・`linkColor`・`codeBackground`: `markdown` と同じ | `""`・`12`・`#007AFF`・`#7676801F` |
| `divider` | 横の区切り線。`row` の中では、ほかの子を測った残りの幅を取る。`thickness`: 長さ、`color`: 色（グラデーションは書けない） | `1`・プラットフォームの既定の色 |
| `progress` | 進み具合のバー・円。`value`: 0〜1 の数か `null`（`null`・省略なら終わりの見えない形）、`shape`: `bar`（バー。高さ 4 で幅いっぱい、`row` の中では残りの幅を取る）/ `circle`（円。40×40）、`color`: 進んだ所の色（グラデーションは書けない）、`trackColor`: 残りの所の色。形のキーが `style` でないのは、`style` が名前付きのスタイル（15.1 節）のため | `null`・`bar`・プラットフォームの既定の色（iOS はアクセントの色と薄い灰色 `#78788033`、Android は Material の primary（アプリが `LocalSduiAccentColor` で強調の色を渡せばその色）・secondaryContainer） |
| `skeleton` | 読み込み中に出す、出来上がりの形をなぞった仮の表示（スケルトン。ふつうは `async` の `loading` に置く）。`shape`: `text`（文字の行の帯）/ `rect`（角の丸い箱。画像・カードの代わり）/ `circle`（丸。アイコン・顔写真の代わり）、`lines`: 1〜20 の整数（`text` の行の数）、`color`: 塗りの色（グラデーションは書けない） | `text`・`1`・`#78788033`（明るい表示・暗い表示のどちらでも見える半透明の灰。`progress` の溝と同じ） |
| `marquee` | 中身（子を `row` と同じに横に並べたもの）を、帯の中で横に流し続ける（お知らせ・キャンペーンの帯など）。<br>・帯の幅は親いっぱい（`row` の中では、ほかの子を測った残りの幅を取る。上限の無い横の中では中身の幅）、高さは中身の高さ（`height` で高くしたときは、縦は `alignment` に従う）。<br>・中身は横に上限なしで測り（`scroll` の横の中と同じ。文字は折り返さない）、帯の外にはみ出した分は切る。<br>・`speed`: 速さ（pt / dp 毎秒。0 より大きく 1000 以下）、`direction`: 中身が進む向き `start`（書き始めの端へ。左から右の画面なら左へ）/ `end`、`spacing`・`alignment`: `row` と同じ。<br>・中身は 1 つだけ描き（子を 2 度描かないので `onAppear`・`track` も 1 度）、帯の端の外へ出切ったら反対の端の外から入る。中身が帯より短くても長くても同じに流す。<br>・1 周は（中身の幅 + 帯の幅）÷ `speed` 秒で、位置は共有の表 `schema/samples/marquee/offset.json` で決める。<br>・出るたびに先頭（中身の先頭が帯の先頭）から流し始め、押しても止めない。<br>・「視差効果を減らす」（iOS）・「アニメーションを削除」（Android）では止めて先頭に置く（Android は画面を出し直したときに効く）。<br>・裏にいる間は描き直さず、戻ると流し始めからの時間の位置から続く | `30`・`start`・`0`・`center` |
| `confetti` | 紙吹雪を一度だけ舞わせる（セール・お祝いの演出）。大きさは `width`・`height`・`aspectRatio` で決め（どれも無い向きは 0）、ふつうは `stack` の中で両方 `fill` にして、重ねた物の上に舞わせる。<br>・枠の外へ出た片は描かない（枠で切る。打ち上げる片は枠の下の外から入ってくる）。<br>・押す操作は下の兄弟へ通し（13 節の「止まる」ものに入らない）、読み上げでは読まない。<br>・`count`: 片の数（1 以上 300 以下の整数）、`colors`: 片の色の配列（1 以上 16 以下。片ごとに乱数で選ぶ。1 つでも読めなければ `props.colors` に報告して既定の色）、`origin`: `bottom`（枠の下の中央・左右の端の近くの 3 か所から打ち上げ、ひらひら落とす）/ `top`（枠の上から降らせる）、`duration`: 舞い始めてから消え終わるまで（ミリ秒。1000 以上 10000 以下。終わりの 900（長さの半分を超えない）で薄くなって消える）、`delay`: 出てから舞い始めるまで（ミリ秒。0 以上 10000 以下）、`seed`: 乱数の種（0 以上 4294967295 以下の整数。同じ種なら両 OS で同じ舞い方）、`trigger`: 何でもよい値で、変わると舞わせ直す（`"${state.burst}"` を押すたびに足すなど）。<br>・最初に出たときと `trigger` が変わったときに舞わせ、同じ画面に戻っただけでは舞わせ直さない（画面の状態が残る間。舞っている途中で離れて戻ったときは、舞い始めからの時間の位置から続ける。`visible` で消して出し直したときは舞わせる）。<br>・各片の形（短冊・正方形・円）・大きさ・位置・回転・裏返る見かけ（縦の縮み）・陰を付けた色は、時刻と枠の大きさから決め（乱数は `seed` からの mulberry32）、共有の表 `schema/samples/confetti/frames.json`（`schema/tools/gen_confetti.py`）で決める。<br>・「視差効果を減らす」（iOS）・「アニメーションを削除」（Android）では舞わせない（何も描かない）。舞い終わったら描き直しを止める | `100`・黄・赤・青・緑・紫・白・`bottom`・`4000`・`0`・`0`・`null` |
| `qrCode` | QR コード（チケット・会員証・支払いの提示など）。`value`: 符号にする文字（`text` と同じ読み方。NFC などの正規化はしない）。<br>・UTF-8 のバイト列をバイトモード（ECI なし）で符号にし、型番（1〜40）は入る中でいちばん小さいもの、マスクは JIS X 0510 の減点がいちばん小さいもの（同じなら番号の小さい方）を選ぶ（同じ値なら両 OS で同じ升目。共有の表 `schema/samples/qr/codes.json`）。空なら何も描かない（報告しない）。<br>・`errorCorrection` の段階の上限（`low` 2953・`medium` 2331・`quartile` 1663・`high` 1273 バイト）を超えると `props.value` に報告して何も描かない。<br>・`errorCorrection`: `low` / `medium` / `quartile` / `high`（上げるほど汚れに強く、升目が細かくなる）、`color`: 黒の升目の色（グラデーションは書けない）。<br>・白の升目は塗らず、周りの余白（クワイエットゾーン）も描かないので、読ませるには明るい `background` と `padding`（升目 4 つ分ほど）を付ける。<br>・大きさを書かなければ 160×160、`width`・`height`・`aspectRatio` のどれかを書けば枠に収まる正方形（`width` だけなら、その幅の正方形）を真ん中に描く。<br>・升目の一辺は画素の整数倍にそろえ（1 升が 1 画素に満たない小さな枠だけ端数）、余りは周りに均等に空ける（置き方は共有の表 `qr/codes.json` の `layout`）。<br>・読み上げでは読まない（`accessibilityLabel` を書けば、その名前で読む） | `""`・`medium`・黒 |
| `barcode` | 1 次元のバーコード（会員証・ポイントカード・引換券など）。<br>・`value`: 符号にする文字（`text` と同じ読み方）。<br>・ASCII の表示できる文字（U+0020〜U+007E）を 1〜80 文字。空なら何も描かない（報告しない）。それ以外の文字（日本語・絵文字・制御文字）や 81 文字以上は `props.value` に報告して何も描かない。<br>・`format`: `code128`（今はこれだけ）。<br>・符号の組は B から始め（先頭が C に当たる値は C で始める）、数字が続く所だけ C にする（先頭か末尾の 4 けた以上・途中の 6 けた以上・値全体が偶数けたの数字。奇数けたは先頭なら最後の 1 けたを、途中・末尾なら最初の 1 けたを B で書く）。<br>・検査の値は開始と「中身の値 × 位置」の和を 103 で割った余り（同じ値なら両 OS で同じ線。共有の表 `schema/samples/barcode/code128.json`）。`color`: 線の色（グラデーションは書けない）。<br>・隙間と前後の余白（クワイエットゾーン）は塗らないので、読ませるには明るい `background` と `padding`（升 10 個ぶんほど）を付ける。<br>・幅を書かなければ 240、高さを書かなければ 80（向きごと）。<br>・`aspectRatio` を書けば両方の既定を使わず、その比の枠にする。<br>・線は高さいっぱいに伸ばし、1 升の幅は画素の整数倍にそろえて（1 升が 1 画素に満たない狭い枠だけ端数）、余りは左右に均等に空ける（置き方は共有の表 `barcode/code128.json` の `layout`）。文字は添えない（下に `text` を置く）。<br>・読み上げでは読まない（`accessibilityLabel` を書けば、その名前で読む） | `""`・`code128`・黒 |
| `table` | 行と列のある表（サイズ表・仕様の表・比べる表など。下の「表」）。<br>・`columns`: 列の配列（1〜12。文字・数・bool は見出しだけの列、オブジェクトは `{title, align, width, key}`。`title` は見出しの文字（`text` と同じ読み方）、`align` はその列のセルと見出しの文字の横の揃え `start` / `center` / `end`、`width` は固定の幅（セルの余白を含む長さ。書かなければ中身から決める）、`key` はオブジェクトの行でこの列のセルを引くパス、`color`・`background`・`fontWeight` は列の文字の色・塗り・太さ、`sortable` は見出しを押してこの列で並べ替えられるか（下の「並べ替え」））、`rows`: 行の配列（0〜500。値の配列なら列の順にセル、オブジェクトなら列の `key` のパスで引いたものがセル。セルは文字・数・bool か、見た目付きのセル `{text, icon, color, background, fontWeight, textDecoration, alt}`）、`header`: bool（見出しの行を出すか）、`headerColor`: 色（見出しの行の文字の色）、`rowHeader`: bool（1 列目を見出しの列にする）、`frozenColumns`: 0〜11 の整数（横に収まらないとき、表が自分で横にスクロールし、書き始め側のこの数の列を止める）、`frozenBackground`: 色（止めた列の下に敷く地）、`striped`: bool（2 行目・4 行目…を `stripeColor` で塗る）、`gridLines`: `rows`（行と行の間に線）/ `all`（行と列の間に線）/ `none`、`headerBackground`・`stripeColor`・`dividerColor`: 色（グラデーションは書けない）、`cellPadding`: セルの内側の余白（`padding` と同じ書き方）、`bind`: 並べ替えの状態 `{column, descending}` を読み書きする `state` の下のパス（13.1 節と同じ書き方。下の「並べ替え」） | 列なし（報告）・行なし・`true`・列の `color`（無ければノードの文字の色）・`false`・`0`・プラットフォームの画面の地の色（iOS は `systemBackground`、Android はライトで白・ダークで黒）・`false`・`rows`・`#7676801F`・`#7676800F`・プラットフォームの既定（`divider` と同じ）・横 12 縦 8・なし（並べ替えない） |
| `chart` | 数の並びのグラフ（売上の推移・アンケートの割合など。下の「グラフ」）。<br>・`variant`: `bar`（棒）/ `line`（折れ線）/ `area`（折れ線の下を塗る）/ `pie`（円）/ `donut`（真ん中の空いた円）、`items`: 項目のオブジェクトの配列（0〜200）、`label`: 項目の名前を引くパス、`series`: 系列の配列（1〜8。`{name, value, color, variant}`。`value` は値（数）を引くパス、`color` は色、`variant` はその系列の描き方 `bar` / `line` / `area`（棒と線を重ねる複合グラフ））、`stacked`: bool（系列を順に積み上げる）、`min`・`max`: 縦の軸の下端・上端（数）、`showLegend`: bool（凡例）、`showGrid`: bool（目盛りの横の線）、`valuePrefix`・`valueSuffix`: 目盛りと読み上げの値の前・後ろに付ける文字、`alt`: 読み上げの説明、`gradient`: bool（棒・面をグラデーションで塗る）、`curve`: `linear`（直線）/ `smooth`（なめらかな曲線）、`tooltip`: bool（押す・なぞると値を吹き出しで出す）、`animate`: bool（出たときに伸ばして描く） | `bar`・項目なし・名前なし（空）・系列なし（報告）・`false`・値から・値から・円か系列が 2 つ以上なら `true`・`true`・`""`・`""`・値から作る・`false`・`linear`・`false`・`false` |
| `panel` | 画面の中に重ねるパネル（横から出る引き出し・下から出るシート。下の「画面の中に重ねるパネル」）。子がパネルの中身。`bind`: 開いているか（bool）を読み書きする `state` の下のパス（13.1 節と同じ書き方。無い・読めないときは報告して開かない）、`edge`: `bottom`（下から出るシート）・`start`・`end`（書き始め側・書き終わり側から出る引き出し）。イベント `onDismiss`: 利用者が閉じたとき | なし・`bottom` |

- `button` のほか、`text`・`image`・`icon`・`column`・`row`・`stack` にも `onTap` を書ける。書いたときは枠全体（`padding`・背景を含む）が押せ、読み上げではボタンとして扱う。押したときの見た目の反応はプラットフォームの既定（Android は波紋、iOS は無し）。入れ子で両方に `onTap` があれば、押した場所にいちばん近い（内側の）ものだけが走る。入力系・`scroll`・`list`・`grid`・`pager`・カスタムコンポーネント・`zoomable` の `image` では、`onTap` を書いても枠は押せない（カスタムコンポーネントは自分で `fire` する。13.3 節）。
- **`image` の拡大（`zoomable: true`）**: その場で 2 本指のピンチで拡大・縮小し（中心は枠の真ん中で、指の間の点ではない。ずらしは倍率の比で伸ばしてから収める）、ダブルタップで 2.5 倍にする（押した所を指の下に残す）。拡大しているときのダブルタップで元の大きさに戻る。
  - 倍率は 1〜4 倍（元より小さくしない）で、ピンチを終えたときに 1.05 倍より小さければ元の大きさに戻す（1 の近くで止まって、めくれなくならないように）。拡大している間は 1 本指でずらせる。
  - ずらしは絵が枠の外の余白を見せない範囲（どちらの向きも 枠の長さ × (倍率 − 1) ÷ 2 まで）に収める。拡大した絵は枠（`padding` の内側）で切る。
  - 元の大きさの間は 1 本指のドラッグを受けないので、`pager` の中に置けば横のめくりはそのまま効き、拡大している間はめくらずにずらす（元の大きさに戻すとめくれる）。
  - 押す操作は拡大に使うので、`onTap`・`onLongPress` は走らせず（入力系と同じく報告もしない）、1 回だけの押しも受け止めて外側の `onTap` に届けない。
  - 外側の `onLongPress` が長押しで走るかは決めない（iOS は走り、Android は走らない。JSON の側で、拡大できる画像を長押しのある枠に入れない）。読み上げでは拡大しない（OS の拡大機能を使う）。
  - ダブルタップで拡大・元に戻すときは 250 ミリ秒、ピンチを終えて元の大きさに戻すときは 200 ミリ秒かけて、どちらも `easeOut`（3 次ベジェ 0, 0, 0.58, 1）で倍率とずらしをそれぞれまっすぐ動かす（両 OS で同じ。`SduiImageZoom.doubleTapMillis`・`settleMillis`）。ピンチ・ずらしの最中は指に付いてすぐ動かす。
  - 動かしている途中にピンチ・ずらしを始めたら、動きを止めて指に付ける。
  - 拡大の状態は画面の中だけで持ち、`url` が変わる・画面の中身を作り直すと元の大きさに戻る（`state` には書かない）。別の画面・別のタブ・一覧の外から戻っただけなら残す。
  - `imageProvider` が無いときの仮の枠は拡大しない。
  - 倍率・ずらしの決め方はコアの `SduiImageZoom`（表は `schema/samples/image/zoom.json`）。
  - 全画面のギャラリーは専用のアクションを持たず、`zoomable` の `image` を `template` にした `pager` の画面を `navigate` の `modal` で開いて作る（`params` に画像の並びと番号を渡し、`bind` の `state` を `null` から始めて、`pager` の `onAppear` で `${state.page ?? env.route.index ?? 0}` を書く。Android は作り直しで `onAppear` がもう一度走るので、めくった後のページを `params` の番号で上書きしないため。見本は部品カタログの「画像」）。
- `onLongPress`（長押し）は、`onTap` を書けるノード（`button` と、`text`・`image`・`icon`・`column`・`row`・`stack`）に書ける。
  - 長押しの長さは OS の標準で、決まったときに軽い振動を返す（Android は長押しの標準の振動、iOS は軽い触覚）。
  - 長押しでは `onTap` を走らせない（指を離しても）。
  - `onTap` が無くても `onLongPress` があれば枠全体が押せ（短く押しても何もしない）、読み上げではボタンとして扱う（TalkBack は長押しの操作、VoiceOver はダブルタップして押したまま）。
  - 押せない `button`（`disabled`）では走らない。
  - 入れ子では、`onTap` と同じく内側のものだけが走る（`onLongPress` を持つノードの中の、`onTap` だけのノードを長押しすると、内側の `onTap` が走り、外の `onLongPress` は走らない。`onTap` を持つノードの中の、`onLongPress` だけのノードを短く押すと、何も走らない）。
  - 読み上げのラベル（`accessibilityLabel`）を付けても、押せる枠はボタンとして読み、長押しの操作を持つ。
  - 長押しで出すメニュー（iOS の `contextMenu`）は持たない（`onLongPress` から `alert` などを出す）。
- **`menu`（押すと開くメニュー）**: `button`・`icon` のノードに `menu` を書くと、押すと項目の並びが部品のそばに重なって開く（「…」のボタンで「編集 / 共有 / 削除」を選ぶなど。iOS の `Menu`、Android は部品に寄せた一覧）。
  - 項目は `{label, icon, role, onTap}` で、JSON の順に並べる。
  - `label`（必須）は項目の文字で `${}` を書け、開いている間に描くたびに評価する（数・bool は `${}` の埋め込みと同じ形。配列・オブジェクトは `<項目>.label` に `invalidProp` を報告して空の文字）。
  - `icon` は 13.5 節のアイコンの名前（空でない文字列。`${}` は評価せずそのまま名前として引く。アプリの絵、無ければ同梱の絵。どちらにも無い名前は文字だけ）。
  - `role` は `default`（既定）か `destructive`（削除など元に戻せない操作。赤く描く）。
  - `onTap` は選んだときのアクション列で、選ぶとメニューは閉じる（項目の外を押しても閉じ、何も走らない）。
  - 選んだ項目の列は、ゲートのキー・報告の場所をノードの `menu.<i>.onTap` として走らせる（`concurrency`・`debounceMs` はイベントと同じ）。
  - 描くとき・選んだとき・outline の `<i>` は、読めない項目を読み飛ばして詰めた後の番号（パースの報告の `<i>` だけは JSON の配列の番号）。
  - 項目のあるメニューを持つノードでは、ノードの `onTap`・`onLongPress` は走らない（書いてあれば `invalidNode` を `<ノード>.onTap`・`<ノード>.onLongPress` に報告する。列は読んで残す）。
  - 押せない `button`（`disabled`）は開かない。
  - 読み上げではボタンとして読み、「押す」操作で開く（`accessibilityLabel` を付けても同じ）。
  - `button`・`icon` 以外に書いた `menu` は、空の配列でも `invalidNode` を `<ノード>.menu` に報告して無視する（`null` だけは報告しない）。
  - カスタムコンポーネントでも同じで、`menu` はコンポーネントに渡さない。
  - `menu` が配列でなければ `<ノード>.menu` に、項目がオブジェクトでない・`label` が無い（`null` を含む）ときは `<ノード>.menu.<i>` に、`icon`・`role` が読めなければ `<ノード>.menu.<i>.icon`・`.role` に `invalidNode` を報告する（項目は読み飛ばし、`icon`・`role` は既定にする）。空の配列・`null` はメニューが無いのと同じ。
  - 表は `schema/samples/parse/documents.json`。
- **表（`table`）**: セルは文字で、ノードの文字の見た目（`fontSize`・`color` など。13 節の `text` と同じ）で描き、見出しのセルは太さだけを semibold にする。
  - セルの文字は列の幅で折り返し（ノードの `maxLines`・`minimumScaleFactor` はセルに効かない。行を切らずに全部出す）、縦は行の中で中央に置く。行の高さはその行のセルのうち最も高いもの。
  - 幅は親いっぱい（`row` の中ではほかの子を測った残り、上限の無い横の中（横の `scroll` の中など）では中身の幅で、そのまま横にスクロールする表になる）、高さは中身。
  - 見出しの行は `headerBackground` で塗る。
  - 線（太さ 1）は、行の下（最後の行を除く）と、`all` なら列の書き終わり側（最後の列を除く）に引く。
  - 外側の枠線・角丸は共通の `border`・`cornerRadius` で付ける。
  - 列の幅: 固定の列（`width`）はその幅。中身から決める列の「中身の幅」は、その列の見出しとセルを 1 行で描いた幅（`cellPadding` を含む）のうち最も広いもの。
    - 残り（使える幅 − 固定の列の和。負なら 0）に中身の幅の和が収まれば、余りを中身の幅に比例して足す（中身の幅が全部 0 なら等分）。
    - 収まらなければ広い列から細くする（中身の幅の狭い列から順に見て、残りの幅を残りの列で等分した幅に収まる列は中身の幅のまま、収まらない列はどれもその等分の幅にする。数・サイズなどの短い列は折り返さず、長い文の列だけが折り返す）。ただし、どの列も「中身の幅と 48 の小さい方」より細くしない。
    - ただし、途中で折り返すと読めない短い語（数・サイズ・価格など）の見出し・セルがある列は、それを 1 行で描いた幅より細くせず、足りない分はほかの列を細くする。
      - 短い語は、コードポイント 12 個までで、U+0021〜U+007E・U+00A0〜U+052F・U+2011・U+2019・U+20A0〜U+20CF・U+2212 だけの文字（`&`・`/`・`?`・ソフトハイフン・先頭でない `-` を除く）と、文字の無いセル。日本語を含むもの（「30秒」）・メールアドレスのような長い語は数えない。判定は `SduiTableCellAppearance.keepsOneLine`、表は `schema/samples/table/words.json`。
      - 語の幅が全部は入らないときは、広い語の列から順にあきらめて（下限を 48 に戻して）、入る語だけを守る。
    - 下限の和も入らなければ下限のまま（表が親に伝える幅は使える幅までで、中身は書き終わり側へはみ出す。切るかは親が決める）。中身から決める列が無ければ固定の幅の和が表の幅。上限の無い横の中では、どの列も中身の幅。
    - 決め方はコアの `SduiTableLayout.columnWidths`（表は `schema/samples/table/columns.json`）。
    - 各 OS はセルを測って渡すだけ（Android は dp に直して渡し、列の境目を画素に丸める）。
  - セルの見た目: セルにオブジェクト `{text, icon, color, background, fontWeight, textDecoration, alt}` を書くと、そのセルだけの見た目になる（比べ表の ✓・×、値下げ前の価格の取り消し線、在庫の色分けなど）。`text` は `text` と同じ読み方の文字。`icon` は文字の前に置くアイコンの名前（`icon` と同じ名前。登録の無い名前は大きさぶん空けて `<props>.rows` に報告する。セルの場所までは決めない。公開の前の検査がセルの場所で知らせる）で、大きさはセルの文字の大きさ（利用者の文字の大きさの設定に従う）の 1.2 倍、文字との間は 4、色はセルの文字の色。`text` が空ならアイコンだけ。`alt` を書くと読み上げは文字の代わりに `alt` を読む（✓ のアイコンだけのセルを「あり」と読ませる）。知らないキー・読めない値はセルの場所の `.<キー>` に報告して、書かなかったものとする（空の `alt` は報告せず書かなかったものとする）。セルの文字はグラデーションで塗らない（ノードの `color` がグラデーションなら最初の色）。どれが勝つかは次のとおり（コアの `Table.lines()`。表は `schema/samples/table/cells.json`）:
    - 塗り: 行の塗り（見出しの行の `headerBackground`・縞の `stripeColor`）→ 列の `background` → セルの `background` の順に下から重ねる（透ける色は下の色と混ざる）。列の `background` は見出しの行にも塗る（おすすめの列を見出しから目立たせる）。
    - 文字の色: 見出しの行は `headerColor`・列の `color` の先に書いたもの、データの行はセルの `color`・列の `color` の先に書いたもの。どれも無ければノードの文字の色。
    - 太さ: 見出しの行は semibold（600）。データの行はセルの `fontWeight`・列の `fontWeight` の先に書いたもの。どれも無ければ、`rowHeader` の 1 列目は semibold、それ以外はノードの太さ。`rowHeader` の 1 列目は行の見出しとして読み上げる。
    - 文字の線: セルの `textDecoration`。無ければノードの `textDecoration`。
  - 止める列（`frozenColumns`）: 1 以上なら、列の中身の幅（固定の列は固定の幅）の和が使える幅に収まるかを見る。収まれば今までどおり（余りを分けて親いっぱい）。
    - 収まらなければ、列を縮めずに中身の幅で並べ、表は親の幅のまま自分で横にスクロールする（スクロールのつまみは出さない）。
    - 書き始め側の `frozenColumns` 列はスクロールせずその場に残り、流れる列の上に重なる。
    - 止めた列の幅の和が使える幅の半分を超えるなら、超えなくなるまで書き終わり側から止める列を減らす（流れる列の見える所を残す。0 列になれば止めずに表全体を流す）。
    - 止めた列には `frozenBackground` の地を敷き（列・セルの塗りはその上）、止めた列の書き終わり側に区切りの線（太さ 1、`dividerColor`。`gridLines` に関係なく引く）を引く。
    - 行の高さは止めた列と流れる列で同じ（行のセルのうち最も高いもの）。
    - 上限の無い横の中（横の `scroll` の中）では止めない（今までどおり中身の幅）。列の数以上の値は報告して列の数 − 1 にする。読み上げは止めない表と同じ（行の順・列の順）。
    - スクロールするか・何列止めるかはコアの `SduiTableLayout.frozenColumns`（共有の表 `schema/samples/table/frozen.json`）、止めた列の幅の和は `SduiTableLayout.frozenWidth`。スクロールの位置は表が持ち、読み上げでも横に送れる。
  - 行: 配列の行で列より多いセルは捨てて `<props>.rows.<i>` に、オブジェクトの行で列の `key` のパスに値が無いセル・`null` のセルは空の文字（報告しない）。
    - 配列のセルは `<props>.rows.<i>.<j>`（オブジェクトの行は `.<key のパス>`）に報告して空の文字。オブジェクトのセルは見た目付きのセル（上）。
    - 配列でもオブジェクトでもない行は `<props>.rows.<i>` に報告して描かない。
    - 501 行目からは描かずに `<props>.rows` に報告する（表は行を全部描く。長い一覧は `list`）。
    - 13 列目からは描かずに `<props>.columns` に報告する。
    - 読めない列（`null`・配列）は `<props>.columns.<i>` に報告し、見出しの空の列として位置を残す（配列の行のセルがずれないように）。
    - 表は `schema/samples/components/table.json`。
  - 列が無い（`columns` が空）表は何も描かず、枠は大きさ 0 で残る（`padding`・`background` などノードの共通の指定はそのまま効く）。Android は 1 つのセルの幅・高さを 32766 px（測る制約の上限）で抑え、超えた分は切る（落ちないための上限で、ふつうの表では届かない）。
  - 押す操作: ノードに `onRowTap` を書くと、データの行のセルを押したとき、その行を一時スコープ `item`（JSON に書いた行のまま。値の配列かオブジェクト）と `index`（`rows` の中の番号。読めない行を飛ばしても、書いた位置の番号）にして `onRowTap` を実行する（ゲートのキー・報告の場所はノードの `onRowTap`。`list` の中なら外の `item` は隠れる）。
    - 見出しの行は押せない。セルの枠全体（余白・塗りを含む）が押せ、止めた列のセルを押しても同じ行。
    - 押したときの見た目の反応はプラットフォームの既定（Android は行全体に波紋、iOS は無し）。
    - 読み上げではデータのセルを 1 つずつボタンとして読み、押すと行の `onRowTap`。`onRowTap` が無ければセルは押せない。`onTap` を書いても表の枠は押せない。
    - `stack` で上に重ねたときは、下の兄弟へ押す操作を通さない（自分で描くもの）。
  - 並べ替え: `bind` を書いた表は、`bind` の先の `{column, descending}` で行を並べ替えて描く。
    - `column` は `sortable: true` の列の番号（0 から）、`descending` は大きい順か（無い・`null` は小さい順）。
    - `bind` の先が `null`・無いときは書いた順のまま（報告しない）。それ以外（オブジェクトでない・`column` が整数でない・範囲の外・`sortable` でない列・`descending` が bool でも `null` でもない）は `<props>.bind` に報告して書いた順のまま。
    - 比べるのは列の生の値（配列の行は位置、オブジェクトの行は列の `key` のパスの値、見た目付きのセルは `text`）で、数は数として、文字と bool は文字（bool は `"true"`・`"false"`）として Unicode のコードポイントの並びで比べる（正規化・大文字小文字・言語の並びは使わない。両 OS で同じ）。
    - 数は文字より前、空（`null`・無い・空の文字・配列・そのほかのオブジェクト）は向きによらず最後、同じ値は書いた順のまま（安定）。大きい順は空でない値の並びを逆にする。
    - 決め方の表は `schema/samples/table/sort.json`。
    - 押す: `bind` があれば、`sortable` の列の見出しのセルを押せる（読み上げではボタン）。押すと、今の `bind` の値から次の状態を決めて `bind` に書き（同じ列なら向きを裏返す。ほかの列・並べ替えていない・読めない値なら、その列の小さい順）、そのあと `onChange` を実行する（13.1 節の入力と同じ）。`bind` が無い表の見出しは押せない（`sortable` は効かない）。
    - 見た目: 並べ替えた列の見出しは、文字の後ろに向きの印（小さい順は `chevronUp`、大きい順は `chevronDown`。見出しの文字の色・大きさで、セルのアイコンと同じ大きさと間隔）を出す。印の場所は `sortable` の列なら並べ替えていなくても空けておく（押しても列の幅が変わらない）。読み上げでは並べ替えた列の見出しを選ばれたものとして読む（向きは読まない）。
    - `onRowTap` の `item`・`index` は並べ替える前の行（`index` は `rows` の中の書いた位置）。縞（`striped`）は描く順で数える。
  - 読み上げ: セルを行の順・列の順に 1 つずつ読み、見出しのセルは見出しとして読む（Android は表として、行と列の位置も読む）。
- **グラフ（`chart`）**: 幅は親いっぱい、高さは書かなければ 200（`height`・`aspectRatio` で決める）。各 OS は 1 枚の絵として描き、外の部品を使わない（iOS は SwiftUI の `Canvas`、Android は Compose の `Canvas`。棒の位置・軸・円の割合はコアの `SduiChartLayout` と `SduiComponent.Chart` が決める。表は `schema/samples/chart/layout.json`）。
  - 読み方: `items` の各項目（オブジェクトでない項目は `<props>.items.<i>` に報告して飛ばす。201 個目からは描かずに `<props>.items` に報告する）から、`label` のパスで名前（`text` と同じ読み方。`null`・無いものは空、配列・オブジェクトは `<props>.items.<i>.<パス>` に報告して空）を、各系列の `value` のパスで値を引く。
    - 値は数だけで、`null`・無いものは「値なし」、ほかは `<props>.items.<i>.<パス>` に報告して値なし。
    - 読めない系列（オブジェクトでない・`value` が無い・読めない）は報告して、値の無い系列として位置（既定の色）を残す。
    - 9 個目からの系列は描かずに `<props>.series` に報告する。
    - 系列の `variant` は `bar`・`line`・`area` だけで、ほか（`pie` など）は `<props>.series.<j>.variant` に報告してグラフの `variant` で描く。
    - `curve` の知らない値は報告して `linear`。
    - `pie`・`donut` は 1 つ目の系列だけを使い（2 つ以上なら `<props>.series` に報告）、負の値は報告して値なし。
    - `min` ≥ `max` なら `<props>.max` に報告して両方を捨てる。
    - 表は `schema/samples/components/chart.json`。
  - 縦の軸: 描く値（積み上げなら積んだ上端）の最小と最大に、`bar`・`area` は 0 も入れる（`line` は入れない）。値が無ければ 0 と 1。書いた `min`・`max` はそのまま端にする。
    - 上端が下端以下なら広げる（片方だけ書いたなら、書いていない側を書いた値の絶対値（0 なら 1）だけずらす。どちらも値からなら、両方 0 なら上端を 1、正なら下端を 0、負なら上端を 0）。
    - 刻みは (上端 − 下端) / 4 以上の、1・2・5 × 10 の累乗のいちばん小さい値。
    - 書いていない端は刻みの倍数へ広げ、目盛りは端の間の刻みの倍数（倍数は割った値に 10⁻⁹ の幅を見て切り上げ・切り捨てる。10 の累乗は掛け算・割り算を 1 回にして作る）。
    - 数が大きすぎる・細かすぎて目盛りを作れないとき（端が有限でない・目盛りが 2 つ未満・同じ値の目盛りが並ぶ）は、0〜1（刻み 0.25）の軸にする。
    - 目盛りの文字は `formatNumber` と同じ書き方で、小数は刻みの桁数（刻みが 0.5 なら 1 桁。20 桁まで）。
    - 負の数は `-` を `valuePrefix` の前に付ける。
  - 複合グラフ: 棒・線・面のグラフでは、系列ごとの `variant`（無ければグラフの `variant`）でその系列を描く。棒は棒の系列だけを数えて並べ（線・面の系列は場所を取らない）、積み上げは同じ描き方の系列どうしで積む（棒の上に線が積まれない）。縦の軸に 0 を入れるのは棒・面の系列が 1 つでもあるとき。重ねる順は、面の塗り → 棒 → 線（面の線を含む）と点で、系列の順はその中で保つ（`SduiComponent.Chart.seriesVariant`・`bar(item:series:)`。表は `layout.json` の `seriesVariants`・`bars`）。円・ドーナツでは系列の `variant` を使わない。
  - 棒・線・面: 積み上げなら、項目ごとに正の値は 0 から上へ、負の値は 0 から下へ、系列の順に積む（値なしは積まない）。
    - 項目は描く所の幅を等分し、棒（系列が 2 つ以上で積み上げでなければ、並べた棒の組）は項目の幅の 0.6 を真ん中に置く。線・面の点は項目の真ん中。
    - 値なしの所で線と面を切る（項目が 24 以下なら点に丸を付ける。前後が値なしで 1 つだけ残った点には、いつも丸を付ける）。項目が無ければ棒・点は描かない（位置と幅は 0）。
    - 面は下端（積み上げでなければ 0）から上端までを色の 30% で塗る。
    - `gradient` なら、棒は値の端で色そのまま・もとの端（0 か、積んだ下の系列の端。負の値の棒では上）で色の 40% へ、面は描く所の上端で色の 45%・下端で 0% へ、縦にまっすぐ変わるグラデーションで塗る（線・点・円は変えない）。
    - `curve: smooth` なら、線と面の上端・下端を、続く点ごとに単調な 3 次エルミート曲線（Steffen の方法）でつなぐ：点の間の値の差を d とし、中の点の傾きは前後の d が同じ符号なら 符号 × 2 × min(|前の d|, |後の d|, |前の d + 後の d| / 4)、違う符号か 0 を含めば 0、端の点はその間の d（差が数の範囲を超えて有限でない傾きは 0）。
    - 点 i から i + 1 への 3 次ベジェ曲線の制御点は、横が点の間の 1/3・2/3、値が「値 i + 傾き i / 3」「値 i+1 − 傾き i+1 / 3」（`SduiChartLayout.smooth`。表は `layout.json` の `smooth`）。
    - この曲線は隣り合う 2 点の値の外へ出ない（山の上を飛び越えない）。点が 2 つまでなら直線。
    - 0 の線（範囲の外なら近い端。色は目盛りの線より濃い控えめな色）を引き、`showGrid` なら目盛りの横の線も引く。
    - 書き始め側に目盛りの文字、下に項目の名前を出し、入らなければ、項目の幅の倍数がいちばん広い名前の幅 + 4 以上になる最小の数ごとに出す（`SduiChartLayout.labelStride`）。
    - 目盛りの文字も、目盛りの間が文字の高さ + 4 より狭い（大きな文字など）ときは同じ数え方で間引く（0 の目盛りがあれば 0 から数えて残す。線は間引かない。`SduiChartLayout.tickLabelShown`）。軸の外へ出た値は描く所で切る。書き終わり側の向き（RTL）では左右を入れ替える。
  - 円・ドーナツ: 正の値の割合で、真上から時計回りに描く（値なし・0 以下は描かない。どれも描けなければ何も描かない）。ドーナツの穴は半径の 0.6。色は項目の順に既定の 8 色（`series` の `color` は使わない）。
  - 色・凡例: 系列の色の既定は `#4E79A7`・`#F28E2B`・`#E15759`・`#76B7B2`・`#59A14F`・`#EDC948`・`#B07AA1`・`#FF9DA7` を順に（9 番目からは頭に戻る）。
    - 凡例（`showLegend`）は下に、色の丸と名前（円は項目の名前、ほかは系列の名前）を折り返して並べる。
    - 文字（目盛り 11・項目の名前 11・凡例 12）は文字の大きさの設定に従って大きくし（ほかの文字と同じ）、どれも 1 行で、入らなければ末尾を … で切る。
    - 文字と線の色は OS の控えめな色（iOS は `secondary`、Android は Material 3 の onSurfaceVariant・outlineVariant、0 の線は outline）。
  - 吹き出し（`tooltip`）: `true` なら、グラフを押すと項目を選び、横になぞると指の下の項目を追う（動き始めからの横の動きが縦より大きく 10 を超えたら追う。動きは受け取らないので、親の縦・横のスクロールやめくりは止めない）。
    - 同じ項目をもう一度押すか、項目の外（描く所の上下の外・円の外と穴）を押すと消す。
    - 選ぶ項目は、棒・線・面は描く所の幅を等分したどれか（書き始め側からの位置。`SduiChartLayout.item`）、円は真ん中からの距離が穴の半径以上・外の半径以下で、真上から時計回りの割合が入る切れ（`SduiChartLayout.slice`。大きさ 0 の切れは選ばない）。
    - 選んだ項目には、棒・線・面は縦の線（0 の線の色）を引き、ほかの項目の棒を色の 35% に薄くし、線・面の点に半径 5 の丸を付ける。
    - 円は選んだ切れを真ん中の角度の向きへ 6 ずらす（`tooltip` の円は、ずらす分だけ半径を 6 小さく描く）。
    - 吹き出しは見出し（項目の名前）と、系列ごとの行（色の丸・名前・値。値なしは `-`。円は「値 (割合%)」1 行。値の書き方が割合と同じ文字（割合を値にして `valueSuffix` を `%` にしたグラフの「46%」など）なら、割合を重ねずに値だけ）で、値の書き方は読み上げと同じ（`tooltipContent`。表は `layout.json` の `tooltip`）。
    - 棒・線・面は描く所の上端から 4 下に、選んだ項目の真ん中に合わせてグラフの幅に収め（`SduiChartLayout.tooltipStart`）、円は書き始め側の上の角に出す。
    - 地と文字の色は Material 3 の inverseSurface・inverseOnSurface（明るい表示で `#313033` と `#F4EFF4`、暗い表示で `#E6E1E5` と `#313033`）、角丸 8・内側の余白 8、文字は 12（見出しと値は semibold）。項目が減って選んだ項目が無くなったら出さない。
    - 選んでいる項目は画面の state に書かない（読み上げの要約は変わらない）。
  - 出たときの動き（`animate`）: `true` なら、窓の見える範囲に初めて入ったとき（判定は 1.1 節の `appear` と同じ。スクロールの下の方のグラフは、見えるまで軸・目盛り・名前・凡例だけを描いて待つ）に 700 ミリ秒かけて描き上げる。
    - 進みは見えてからの時間 t（0〜1）を 1 − (1 − t)³ でゆるめたもの p（`SduiChartLayout.reveal`。表は `layout.json` の `reveal`）。
    - 棒は軸の 0（0 が軸の範囲の外なら近い端）o から伸ばし（棒の両端の値 v をどちらも o + (v − o) × p にする。積み上げの段も間を開けずに一緒に伸びる）、線・面は描く所を書き始め側から幅 × p だけ見せ、円は割合の始まりと終わりに p を掛けて真上から回す。軸・目盛り・名前・凡例は初めから全部描く。
    - 動くのは画面に出て初めて描くときだけで、値が変わっても描き直しで動かさない。
    - 出たときに動かさなかったグラフ（`animate` が無い・動きを減らす設定）は、後で `animate` が付いても動かさない。
    - 途中で `animate` が外れたら、描き上げた絵にする。
    - OS の「視差効果を減らす」（Android はアニメーションの長さ 0）と、見本のスクショのテストでは動かさず、描き上げた絵を出す。動いている間も押す操作（`tooltip`）は受ける。
  - 押す操作と読み上げ: `tooltip` でなければ、グラフは押せない（祖先の `onTap` はそのまま走る）。
    - `stack` で上に重ねたときは、下の兄弟へ押す操作を通さない（自分で描くもの）。
    - 読み上げでは 1 つの要素として `alt` を読み、無ければ「名前: 値」を `; ` でつないだ説明（系列が 2 つ以上なら「名前: 系列 値, 系列 値」、円は「名前: 値 (割合%)」（値が割合と同じ文字なら「名前: 値」）、値なしは `-`。値は `formatNumber` の書き方に `valuePrefix`・`valueSuffix` を付けたもの。割合は四捨五入した整数。表は `schema/samples/chart/layout.json` の summary）を読む。
    - 読むものが無ければ（項目も `alt` も無い）読み上げで読まない。
- **画面のルートの大きさと場所**: `SduiView` の大きさはルートのノードの大きさで決まり、渡された枠いっぱいには広がらない（アプリの画面の一部に埋めても、前後の部品を押しのけない）。枠より小さいときにどこへ置くかは、置いた側の OS の決まりに従う（SwiftUI は真ん中、Compose は左上）。画面として使うときは、アプリが iOS で左上に寄せる（利用ガイド）。
- **`image` の大きさ**: 枠は JSON（`width`・`height`・`aspectRatio`）だけで決め、読み込んだ画像の大きさやアプリの画像ローダー（`imageProvider`）の描き方では変えない（読み込みの前後と OS で大きさが変わらない）。
  - `width` も `aspectRatio` も無ければ幅を、`height` も `aspectRatio` も無ければ高さを 0 にして（`padding` は足す）、`invalidProp` を `<props>.width`・`<props>.height` に報告する（`fill` は大きさを書いたものとする）。
  - ローダーの描いたものは枠いっぱいに広げて渡し、枠の外は切り抜く。判定はコアの `SduiImageFrame`。
- **動画の再生（`video`）**: 画面の中で同時に再生するのは 1 本だけ。
  - どれを再生するかはコアの `SduiVideoPlayback` が、見え方（動画の枠の面積のうち画面に見えている割合と、枠の上端・書き始め側の端）・利用者の操作（再生・一時停止）・最後まで再生した・描かなくなった・画面の表と裏の出来事から決める（表は `schema/samples/video/playback.json`）。
  - 見えている割合は 0〜1 に収め、数でない値（NaN・無限大）は 0 とする。枠の上端・書き始め側の端も、数でなければ 0。id は正規化せず、コードポイントの並びで比べる。
  - 自動の再生は `autoplay` の動画のうち割合が 0.5 以上（ちょうどは再生する）のものから、割合の大きい順・上・書き始め側・レンダラが付けた id の順に 1 本選ぶ。
  - 同じコマに現れた動画は届いた順でなくこの順で選ぶ（レンダラは同じコマの見え方をまとめて `SduiVideoPlayback` に渡し、まとめの終わりに 1 度だけ選ぶ。同じコマに同じ動画の見え方が複数届いたら最後のものだけを使い、コマの途中の揺れは拾わない）。
  - 選んだ動画が利用者に止められていれば何も再生しない（ほかの動画に替えない）。
  - 自動で再生している動画は割合が 0.5 を下回るまで替えず、利用者が再生した動画は全く見えなくなるまで止めない。
  - 利用者が止めた・最後まで再生した（`loop` でない）・利用者が別の動画を再生して止まった動画は、割合が 0.5 を下回るまで自動では再生しない。
  - アプリが裏に回る・別の画面が上に乗る（後ろに見えているシートの下も）・別のタブを選ぶと何も再生せず、戻ると自動の再生だけを選び直す（利用者が再生していた動画は続きから再生しない）。
  - 読み込み（取得・デコーダの用意）は、少しでも見えている（割合が 0 より大きい）動画・再生している動画・見えなくなった動画のうち新しく見えなくなった 2 本までに限る（`SduiVideoPlayback.prepared`。一度も見えていない動画・再生できなかった動画は残さない。画面が裏に回っても手放さない。プロバイダはそれ以外の動画の読み込みを始めず、読み込んだものは手放して `poster` を出す。読めない URL の `mediaFailed` も、読み込むまでは報告しない。表は同じ `playback.json`）。
  - 再生はアプリが渡す動画のプロバイダが行い（iOS は `sduiVideoProvider`、Android は `SduiConfiguration` の `videoProvider`。同梱の `SduiAVPlayerVideo`・`sdui-json-native-compose-video` の `SduiMedia3Video` も使える）、プロバイダが無ければ `poster` だけを出す。
  - `poster`（無ければ黒）はプロバイダが最初のコマを描けるまで見え、プロバイダが失敗を知らせたら `mediaFailed` を `props.url` に報告して `poster` を出し続け、その動画は描かなくなるまで再生しない（自動の再生はほかの動画から選び直す）。
  - 見えている割合は、枠のうち窓（画面全体）に入っている面積の割合で、画面の中の `scroll` の切り抜きは見ない（計算はコアの `SduiVideoPlayback.visible`。表は `schema/samples/video/visibility.json`）。
  - 押す操作は再生の操作（`controls`）に使い、`onTap` を書いても枠は押せない。
  - スクショのテスト（動きを止めた撮影）では再生せず `poster` を出す。`stack` の下の兄弟へは押す操作を通さない。
- **地図（`map`）**: 真ん中（`latitude`・`longitude`）と縮尺（`zoom`）で決めた範囲を、枠いっぱいに描く。
  - 縮尺は Web メルカトルの段で、`zoom` の段では世界の幅が 256 × 2^`zoom`（枠の長さの単位）になる（`SduiMapCamera`。表は `schema/samples/map/camera.json`）。
  - 緯度・経度は、経度を −180〜180、緯度を ±85.05112878 度に収めてから世界の正方形の中の位置 x = (経度 + 180) ÷ 360 × 世界の幅、y = (1 − ln(tan φ + sec φ) ÷ π) ÷ 2 × 世界の幅（φ は緯度のラジアン）にし、真ん中の位置との差を枠の真ん中に足して枠の中の位置にする（左上が 0）。
  - 経度の差が世界の幅の半分より大きいときは、世界の幅を足し引きして近い側に置く（ちょうど半分は回さない）。枠の中かは両端を含めて決める。
  - プロバイダが範囲を経度・緯度の幅で受けるときは、経度の幅を 幅 × 360 ÷ 世界の幅（360 で止める）、緯度の幅を枠の上端と下端の y の緯度の差（y は世界の正方形の中に収める）とする。
  - `latitude`・`longitude` は、無い・`null` なら 0（報告しない）、数でない・範囲の外なら `invalidProp` を報告して 0。
  - `zoom` は、無い・`null` なら 14、数でなければ報告して 14、0〜20 の外なら報告して 0〜20 に収める。
  - 描く緯度は ±85.05112878 度（Web メルカトルで描ける範囲）に収める。
  - ピン（`pins`）: 配列の要素はオブジェクトで、`latitude`・`longitude`（数。範囲は真ん中と同じ）が要る。
    - `title`（文字列。ピンの読み上げの名前。プロバイダの地図ではピンの名前として出してよい。無い・空文字なら「Pin」）、`tint`（ピンの色。12 節の色。無ければ `#EA4335`）は書かなくてよい。
    - 読めない要素は `<props>.pins.<番号>` に `invalidProp` を報告して描かない（番号は配列の中の位置で、ほかの要素はそのまま描く）。
    - `title`・`tint` だけが読めない要素は、`<props>.pins.<番号>.title`・`.tint` に報告してその値を既定にする（`null` は報告しない）。
    - 配列でない値（`null` を除く）は報告してピンなし。
    - 要素は 500 個まで読み、それより多ければ `<props>.pins` に報告して先頭の 500 個だけを描く（上限の報告を先にする）。
    - 代わりの絵では後の要素が手前に描かれる（プロバイダの地図での重なりはその地図に従う）。
  - ピンを押すと `onPinTap` を実行する。押したピンの要素（JSON に書いた形のまま）を `item`、配列の中の番号を `index` で読める（ゲートのキー・報告の場所はノードの `onPinTap`）。地図の何も無い所を押しても何もしない。`onTap` を書いても地図の枠は押せない。
  - `interactive` が `true` なら、指で動かす・2 本指で拡大縮小できる（OS の地図の標準の操作）。動かした位置・縮尺は描き直しても保ち、`latitude`・`longitude`・`zoom` の値が変わったときにその位置へ戻す。`false` なら動かせず、`scroll` の中の小さな地図では指の動きを `scroll` に渡す。
  - 地図を描くのはアプリが渡す地図のプロバイダ（iOS は `sduiMapProvider`、Android は `SduiConfiguration` の `mapProvider`。同梱の `SduiMapKitMap` も使える）。地図の絵（タイル）の取得はプロバイダの地図が行い、ライブラリは取得しない。プロバイダが無いとき・スクショのテスト（動きを止めた撮影）では、代わりに淡い色の下地の上にピンを置いた絵を描く（ピンは先が座標を指す一辺 28 の丸い印で、位置は上の縮尺で決める（左から測り、右から左の言語でも裏返さない）。座標が枠の外のピンは描かない。動かせない）。代わりの絵でもピンは押せ、読み上げる。
  - 読み上げ: 地図全体を `alt` の名前の 1 つの要素とし、その中にピンを `title` の名前のボタンとして並べる（押すと `onPinTap`）。
- **画面の中に重ねるパネル（`panel`）**: 置いた場所では場所も間隔も取らず（`visible` が偽のノードと同じ）、開いている間だけ窓全体（ナビゲーションバー・タブのバーの上）に重ねて描く。
  - 開いているかは `bind` の値で決める（`toggle` と同じ読み方。`true` だけが開く。`null` は閉じている。bool 以外は `<props>.bind` に `invalidProp` を報告して閉じている。表は `schema/samples/inputs/values.json` の `panelOpen`）。
  - 開くのも閉じるのも `bind` の値を書くアクション（`setState`）で行う。
  - 中身は閉じている間は描かない（開くたびに `onAppear` を実行する）。
  - 利用者が閉じる操作（後ろの幕を押す・パネルを出てきた辺へ払う・Android の戻る操作・iOS の読み上げの「戻る」の操作）をしたら、今の `bind` の値が `true` のときだけ（`panelDismiss`）、`false` を書き、`onChange`（13.1 節の入力と同じ）、`onDismiss` の順に実行する。
  - アクションが `false` を書いて閉じたときは `onDismiss` を実行しない。
  - 下から出るシートは、幅が窓いっぱい（Android は 640 まで、中央。iPad の iOS は OS の標準のシートの幅）、高さが掴むところの領域（上端から 48）と中身の高さの和（窓の高さから上の安全領域を引いた高さまで。超えた分は切り抜くので、長い中身は `scroll` に入れる）。
  - 引き出しは、高さが窓いっぱいで、幅が 320 と（窓の幅 − 56）の小さい方（0 より小さくしない。`drawerWidth`）。
  - 中身は `column` と同じに上から縦に並べ（子の幅は中身の幅いっぱいに広げない。書き始め側に寄せる）、安全領域の内側に置く。
  - ノードのスタイル（`padding`・`background` など）は中身の枠に掛かる（中身の枠はパネルの幅いっぱい。`width` を書いたら、その幅で書き始め側に寄せる）。
  - `background` が色なら、その色でパネルの地（シートの掴むところの領域・角・ホームの帯の下、引き出しの全体）も塗る（テーマの地に合わせたシート。Android の掴むところの色は地の明るさで選ぶ）。グラデーションは中身の枠だけに塗る。
  - `transition` は置いた場所では効かない（並びの間隔も取らない）。中身は掴むところの下から始める。
  - パネルの地の色（`background` の色を書かないとき）・角・幕・開閉の動きは各 OS の標準（iOS はシートと、横から滑る引き出し。Android は Material 3 のボトムシートとモーダルのナビゲーションドロワー）。
  - 開いている間は読み上げのフォーカスをパネルの中に閉じ込める。
  - 選んでいないタブの画面のパネルは、`bind` の値が `true` のままでも、そのタブに戻るまで出さない（閉じたことにはしない）。
  - 同時に 2 つ以上開いたときの重なり方は決めない（1 つずつ開く）。
  - スクショのテスト（動きを止めた撮影）では、開いているパネルを開ききった所で描く。
- **`progress` の読み方**: `value` が 0〜1 の外の数は 0〜1 に収めて `invalidProp` を報告する（`50` は `1`。割合で書く）。
  - 数でない値（`"0.5"` などの文字列・bool・配列・オブジェクトと、アプリの値から式で入る NaN）は報告して終わりの見えない形にする。
  - 大きさは決まっていて（バーは高さ 4、円は 40×40）、`width`・`height`・`aspectRatio` を書いても中の絵は変わらず、枠の左上に置く。
  - 終わりの見えない形は、バーは溝の 3 割の塗りが 1.2 秒で流れ（両 OS とも時計で数え、並べたバーはそろって流れる）、円は iOS が標準のくるくる（40×40 の枠の真ん中）、Android が回る弧。
  - 読み上げは各 OS の進み具合と同じ（「何パーセント」、終わりの見えない形は処理中）で、名前は `accessibilityLabel`（12.1 節。付けても進み具合は読む）。
  - 押した操作は、ほかの描くノードと同じく枠全体（`width`・`height` を書けばその枠、`padding` を含む）で止める。
  - 表は `schema/samples/components/progress.json`。
- **`skeleton` の形と動き**: `text` は高さ 12・角の丸み 4 の帯を、間を 8 空けて `lines` 本、幅いっぱいに並べる（2 本以上なら最後の帯は書き始め側から 6 割の幅。全体の高さは 12 × 行 + 8 × (行 − 1)）。
  - `rect` は角の丸み 8 の箱で、幅は書かなければいっぱい、高さは書かなければ 16（`height`・`aspectRatio` を書けば枠いっぱい）。
  - `circle` は、大きさを書かなければ 40×40、書けば枠に収まる丸（幅だけ書けばその幅の丸。枠が正方形でなければ、短い辺の丸を枠の上の書き始め側に置く。押したときは、丸の外も含めて枠全体で止まる）。
  - `row` の中では、`text`・`rect` は残りの幅を分け合う。
  - `lines`・`shape` が読めなければ報告して既定を使う（`lines` は `text` 以外では使わないが、読めなければ報告する）。
  - 全体が 1.6 秒で 1 周する明滅をし、不透明度は 0.7 + 0.3 × cos(2π × 秒 ÷ 1.6)（0.4〜1）。
  - 端末の「視差効果を減らす」（iOS）・「アニメーションを削除」（Android のアニメーションの速度が 0）なら止めて、不透明度 1 で描く。
  - 数え始めは両 OS とも時計（出た時刻の違うスケルトンもそろって明滅する。iOS は時刻、Android は起動からの時間）。
  - 読み上げでは読まない（読ませたいときは、囲むノードに `accessibilityLabel`。12.1 節）。
  - 判定はコアの `Skeleton.pulseOpacity`・`Skeleton.lineWidthFraction`（表は `schema/samples/components/skeleton.json`・`schema/samples/skeleton/pulse.json`）。
  - 画面の JSON そのものを取得している間の表示は、ライブラリでは形が分からないので、アプリが決める（利用ガイド）。
- `stack` で重なった所を押したときは、手前の子が描いた所（`text`・`image`・`video`・`map`・`icon`・`divider`・`progress`・`skeleton`・`qrCode`・`barcode`・`table`・`chart` と、`background`・`material` のあるノード）で止まり、その下の兄弟には届かない（下の兄弟の `onTap` は走らない）。
  - 塗りの無い `column`・`row`・`stack`・`spacer` の空いた所と、`border` だけの枠の内側は通す。
  - 手前の子の外側（祖先）の `onTap` は、今までどおり走る。
  - 止まるのはノードの枠全体（`padding` を含む。角丸の外の角も）で、描いた所だけではない（`width: fill` の短い文字・余白のある画像・`markdown`・`html` の行の間の空いた所でも止まる）。
  - `opacity: 0` で見えないノードでも止まる（見えないものを重ねて下を押させたいときは `visible: false` にする）。

- `type` は大文字小文字を区別し、正規化しない。`@component/` で始まる `type` は画面の部品（1.6 節）で、カスタムコンポーネントには回さない。これ以外の `type` は `unknown` として、アプリが登録したカスタムコンポーネント（13.3 節）で描く。登録が無いときは何も描かず（場所も取らず、子も描かない。両プラットフォームのレンダラで同じ）、イベント（`onAppear` を含む）も実行しない。
- 文字（`text`・`button` の `title` など）の大きさの指定が無ければ 17（iOS の本文と同じ）、色の指定が無ければ明るい表示では黒・暗い表示では白（iOS の `primary`）。`fontSize` は利用者の文字の大きさの設定に従って拡大する（iOS の Dynamic Type、Android の sp。止める・上限を付けるのは 12 節の `textScaling`）。
- `button` は枠全体（`padding`・背景を含む）が押せる。`disabled` のときは全体を不透明度 0.4 で描く。見た目の既定は、プラットフォームの標準の塗りのボタン（15.2 節の組み込みの既定）。テーマの `defaults.button` を置けば、そのスタイルに置き換わる（空の配列なら文字だけ。`title` の色は文字の既定と同じ）。
- 固定の `width` / `height` は、描くときに 32766 px（端末の画素）までに抑える（Compose の制約で表せない大きさで落ちないため）。
- `aspectRatio` の枠は、親が使わせてよい幅・高さ（決まっていない向きは長さの上限 10000）を 10000 までに抑え、その中に比を保って収まるいちばん大きい枠にする（まず幅いっぱい、高さが足りなければ高さいっぱい。SwiftUI の `aspectRatio(_:contentMode: .fit)` と同じ決め方）。とても細い・平たい比でも、比で決まる長さは 10000 を越えない（Android は固定の長さと同じく 32766 px にも抑える）。判定はコアの `SduiAspectRatioFit`、表は `schema/samples/layout/aspect-fit.json`。
- 既定値は、SwiftUI と Compose で既定が違うもの（`column` の揃えは SwiftUI が中央・Compose が左、`stack` は SwiftUI が中央・Compose が左上）を、どちらかに寄せて明示したもの。レンダラは既定値に頼らず、この値を必ず渡す。
- `column`・`row`・`stack` に中身より大きい枠（`width`・`height`・`fill`・`aspectRatio`）があるときは、子を枠全体の中で自分の `alignment` で揃える（`column` の `center` は枠の幅の中央。`column` の縦・`row` の横は先頭から並べる）。`text`・`button` の文字は横を `textAlign`（無ければ先頭）、縦を上に置く（12 節）。ほかのノードの中身は枠の左上に置く。
- 残りを分け合う子（`spacer`・`scroll`・`list`・`grid`・`pager`・`swipeCards`、`row` の中の `divider`・バーの `progress`・`text` と `rect` の `skeleton`・入力系）でも、主軸（`column` の中では `height`、`row` の中では `width`）に固定の大きさがあれば、残りを分け合わずにその大きさを取る（残りはほかの子で分け合う）。`column` の中の `height` の無い `pager` に `aspectRatio` があるときも、分け合わずに比で決まる高さを取る（14.3 節）。
- **下限と上限（`minWidth`・`maxWidth`・`minHeight`・`maxHeight`。12 節）のある子**:
  - 主軸の残りを分け合う子は、分けた長さと上限の小さい方になる。余った長さはほかの子に配らず、並びの終わりに残す（真ん中に寄せるときは、`column` の `alignment: center` の中に置く）。下限は、分けた長さより広げない。
  - 交わる向きに上限のある子は、ほかの子に合わせず（下の「交わる向きをほかの子に合わせる子」に入らず）、上限までの自分の大きさを取る。下限だけなら今までどおりほかの子に合わせ、下限は効かない（`row` に書いた `minHeight` も、合わせる子の高さには効かない。`row` に `height` を書く）。
  - スクロールの中（大きさに上限の無い向き）でも、上限を書いた向きには上限がある。その向きに動く `list`・`scroll` は、上限の長さを取り、中で自分でスクロールする（項目が少なくても縮まない）。`fill` も上限の長さになる。
  - `aspectRatio` と一緒に書くと、上限までの大きさの中で比の枠を決める。
- **交わる向きをほかの子に合わせる子**: `height`（と `aspectRatio`）の無い `row` の直接の子で、自分も `fill` 以外の `height`（長さ・トークン）と `aspectRatio` を持たず、高さが親に従うもの（項目が 1 つ以上ある `list`・`grid`・`pager`・`swipeCards`（`swipeCards` は払い切った後も）、`scroll`（どちらの向きでも）、`height` が `fill` の子）は、row の高さを決めない。
  - `padding` を含めた外枠の高さを、合わせる子を除いた row の子（場所を取るもの。`panel` は数えない）の高さの最大ちょうど（そういう子が無ければ 0）にし（`padding` より低ければ中身は 0 まで縮む）、幅は今までどおり（主軸の残りを分け合うか、固定の幅か、中身の幅）。`transition` を付けた子でも同じ。
  - 合わせる子が 2 つ以上あれば、どれもほかの子の高さに合わせる。
  - row がどこにあっても（ルート・`column`・`stack`・`scroll` の中でも）同じ。
  - 合わせる子だけの row は高さが 0 になるので、中身を見せるには row か子に `height` を書く。
  - 縦横を入れ替えた形: `width`（と `aspectRatio`）の無い `column` が `row` の直接の子のときは、その `column` の直接の子で、自分も `fill` 以外の `width`（長さ・トークン）と `aspectRatio` を持たず、幅が親に従うもの（上と同じ部品と、`width` が `fill` の子）が、`column` の幅を決めず、ほかの子の幅の最大ちょうど（無ければ 0）になる。`row` の中にない `column`（ルート・`column`・`stack`・`scroll` の中）は、今までどおり親の幅いっぱいに広がる。
  - 合わせないもの: 項目の無い `list`・`grid`・`pager`・`swipeCards`（`empty` の大きさを取り、row の高さ・column の幅を決める）、固定の大きさ・上限（`maxHeight` / 縦横を入れ替えた形では `maxWidth`）か `aspectRatio` のある子、中身で大きさが決まる子。
    - `column` の中で幅いっぱいに広がる `divider`・入力系・バーの `progress`・`marquee`・`skeleton`・`markdown`・`html` も合わせず、`row` の中の `column` では親の取り分の幅を取る（`column` に `width` を書く）。
    - 合わせるのは直接の子だけで、間に大きさの無いノードを挟んだ中の `list` などが row の高さ・column の幅をどう決めるかは決めない（間のノードに大きさを書く）。
- **折り返しの並び（`row` の `wrap: true`）**: タグ・絞り込みのチップ・サイズの選択のように、幅に応じて行が変わる並び（CSS の `flex-wrap: wrap`）。
  - 行の幅: `width` が無ければ `fill` と同じに親から使わせてよい幅を取り（`column` の中なら親の幅いっぱい、`row` の中なら残りを分け合う）、それを行の幅にする。`width` を書けばその幅（`padding` を除いた中身の幅）。行の幅が決まらない所（横の `scroll`・`marquee` の中など、横の大きさに上限の無い所）では折り返さず 1 行に並べ、中身の幅を取る。
  - 子の大きさ: 子は行の幅を上限として測る（長い `text` は行の幅で折り返す）。`width: fill` の子は行の幅いっぱいを取る（1 行を占める）。`spacer` は描かず、間隔も取らない。`visible` が偽の子は場所も間隔も取らない（ほかの並びと同じ）。
  - 置き方: 子を書き始めの側から `spacing` を空けて並べ、「今の行の幅 + `spacing` + 次の子の幅」が行の幅を 0.5（pt / dp）より多く越えるとき、次の子を次の行の先頭に送る（文字の幅の小数のゆらぎで行が割れないように）。行の最初の子は、行より広くても置く（はみ出す）。行の高さは行の中でいちばん高い子で、子は行の中で `alignment`（既定 `center`）で上下に揃える。行は `lineAlignment`（既定 `start`）で、行の幅の中の書き始めの側・真ん中・終わりの側に寄せる（右から左の画面では右から並べる。中央揃えの見出しの下のタグなどに `center`）。行と行の間は `lineSpacing`。並び全体の高さは行の高さと行の間の和（子が無ければ 0）に `padding` を足したもの。
  - 同じ幅の列（`minColumnWidth`）: 幅の広い端末では 3 列・4 列に、狭い端末では 2 列・1 列になるカードの並び（CSS の `repeat(auto-fit, minmax(160px, 1fr))` や `flex: 1 1 160px`）。
    - 列の数: 「列の数 × (`minColumnWidth` − 0.25) + `spacing` の和 ≤ 行の幅」を満たす最大（0.25 は画素への丸めで列が減らないように）。1 つも入らなければ 1 列。並べる子（`visible` が偽の子・`spacer` は数えない）の数を超えない（少ない子が行を分け合って広がる）。
    - 1 列の幅は、行の幅から `spacing` の和を引いた残りの等分。子は列の幅を上限として測り、列の書き始めの側に置く。`width: fill` の子は列の幅いっぱい（カードはふつう `fill` にする）。列より広い子ははみ出す（隣の列は動かない）。欠けた最後の行の列も同じ幅。
    - 行の高さ・`alignment`・`lineSpacing` は折り返しの並びと同じ。`lineAlignment` は効かない（列が行を埋めるため）。行の幅が決まらない所では、`minColumnWidth` を書かないときと同じ 1 行。
    - 1 より小さい値は `invalidProp` を報告して、書かないのと同じ。`wrap` が真でなければ、`minColumnWidth`・`lineAlignment` は読むが効かない。
  - 置き方の決まりはコアの `SduiFlowLayout.place`・`SduiFlowLayout.columns`（表は `schema/samples/layout/flow.json`）。レンダラは子を測ってからこれで置く。`wrap` が `false` なら今までの `row` と同じ（`lineSpacing` は読むが効かない）。
- **入るほうを描く（`firstFit`）**: 描いた中身の大きさで並べ方を変える。文字の数で見積もる式と違い、書体や文字の大きさの設定が変わっても外れない。測った大きさは `state` に書かない（読めない）。
  - 候補は `visible` が偽でない子。前から順に、`axis` の向きに上限なしで測った大きさ（`padding` を含む外枠）が、`firstFit` が使ってよい長さ以下なら（ちょうども入る）、その子を描く。最後の候補は測らずに描く。候補が無ければ大きさ 0。
  - 測るとき、主軸（`axis` の向き）の残りを分け合う子（`fill`・`spacer` など）は、いちばん長い子の長さ × 分け合う子の数で数える。描くときは等分になるので、合計は入っても、等分した長さより長い子があれば入らない。この数え方は、候補の中の `column`・`row` のどの深さにも及ぶ（交わる向きに動く `scroll` や、別の向きの `firstFit` の中も）。`axis` の向きに動く `scroll`・`list`・`grid`・`marquee` は中身の長さで測り、その中には及ばない（分け合う子も中身の大きさのまま数える）。`maxWidth`・`maxHeight` のある向きの分け合う子は、上限の長さになる。
  - 縦に長い `list`・`grid` は、iOS では先頭の項目から長さを見積もる。項目の大きさがそろわない並びで入るかを決めるなら、最後の候補に置くか、`column` の `template` で並べる。
  - 何も描かない候補（項目も `empty` も無い `list` など）は、大きさ 0 なので入る。`firstFit` は 4 段まで重ねられる。それより深い `firstFit` は測らずに最後の候補を描き、報告する。
  - 使ってよい長さに上限が無い所（同じ向きの `scroll` の中など）では、最初の候補を描く。
  - 子の大きさは、`column`（`axis` が `vertical` なら `row`）に 1 つだけ置いたときと同じに決める（横の `scroll` は中身の高さになる）。枠は描いた子の大きさになり、親の残りは分け合わない。`firstFit` 自身に大きさを書けば、その枠の左上に置く。
  - 描かなかった子は出ていない扱いになる：`onAppear`・`data` の取得・`onExpire` は走らず、読み上げも `scrollTo`・`focus` の行き先にもならない。幅が変わって描く子が替わると、前の子の `onDisappear` と新しい子の `onAppear` が走り、入力の途中やスクロールの位置は引き継がない。子の `transition` は効かない。
  - 候補の中に同じ `id` を書くと、画面のテストから指せない。候補ごとに違う `id` にする。アプリの部品（カスタムコンポーネント）は、Android では測るためにもう 1 度組み立てられることがある（その間 `LocalSduiScreenVisibility` は `HIDDEN`）。
- **並びの繰り返し（`row`・`column` の `template`）**: 色の丸・サイズ・タグのように、数の決まっていない小さなものを、`list` を使わずに並べる（スクロールはしない）。
  - ノードにスロット `template` を書くと、`props.items`（配列）の項目ごとに `template` を 1 つずつ並べる。`template` の中の式は、一時スコープの `item`（項目の値）と `index`（0 からの番号）を読める。外側の `list` などの `item`・`index` は隠れる。
  - 並べ方は、`template` を項目の数だけ `children` に書いたときと同じ（`spacing`・`alignment`・`wrap`・`lineSpacing`、残りを分け合う `fill`・`spacer`、`visible` が偽の項目は場所も間隔も取らない、`transition` の出入り）。
  - `items`・`key` の読み方とキーの決まりは `list` と同じ（14.1 節）。ただし**項目は 100 個まで**（スクロールせずに全部を描くため。超えた分は描かずに `props.items` に報告する）。それより多い並びは `list`・`grid` にする。
  - `items` が空・無い・`null` なら何も並べない（`empty` は無い。無いときの表示は、`visible` を書いた隣のノードで出す）。
  - `template` を書いたら `children` は描かない（中身のある `children` があれば `invalidNode` を `children` に報告する）。前後に別のものを置くときは、外側の `row`・`column` で包む。`template` が無ければ `items`・`key` は効かない。
  - `scroll` の子にした `row`・`column` の中の項目は、`scrollTo` の `key` で指せない（指せるのは `scroll` の直接の子の `id` と `list`・`grid` の項目）。
- 逆に子が親の枠より大きいとき（はみ出し）は、子の固定の `width` / `height` を縮めない。
  - `column`・`row`・`stack` は、大きさの指定（固定・`fill`・指定なし）によらず、親が渡せる大きさより大きくならない（はみ出す子に合わせて広がらない。指定なしのものは、親の並べる向きと交わる向き（`column` の中なら横、`row` の中なら縦、`stack` の中なら両方）で）。
  - はみ出す子は、枠（`padding` の内側）の中で親（すぐ外の `column`・`row`・`stack`）の `alignment` で置く（`column` の横・`row` の縦・`stack` の両方。`start` は末尾の側に、`center` は両側に半分ずつ、`end` は先頭の側にはみ出す）。
  - 主軸（`column` の縦・`row` の横）では先頭から置き、末尾の側にはみ出す。
  - はみ出した所は切り抜かない（`cornerRadius` があるときだけ切る）。
- `scroll` の枠が子より小さいとき（横の `scroll` の高さ・縦の `scroll` の幅が、いちばん大きい子より小さいとき）も、子の固定の大きさを縮めない。
  - 子は `scroll` の `alignment` で交わる向きに揃えて置き（`start` は横なら上・縦なら左、`center` は両側に半分ずつ、`end` は横なら下・縦なら右にはみ出す）、枠（`padding` の内側）からはみ出した所は切る（`cornerRadius` が無くても切る。同じ向きの `scroll` の中でスクロールしないときも切る。スクロールの向きは、スクロールで見せる）。
  - 例: 高さ 150 の横の `scroll` に高さ 200 と 300 の子を置くと、子は上を揃えて 200・300 のまま描かれ、150 より下は見えない（`center` なら、それぞれの子の中央が枠の中央に来る）。
  - エディタは、交わる向きの固定の長さが枠の内側より大きい子に注意を出す。
- `list` の項目（`template` の根）が、交わる向き（横の `list` の高さ・縦の `list` の幅）で枠より大きいときも、項目の固定の大きさを縮めず、横の `list` なら上、縦の `list` なら先頭（左）に揃えて置く（`scroll` の `start` と同じ）。枠の外に出た所をどこまで描くか（項目の影など）は決めない。
- 例: `fill` の body（`column`）に画面より広い画像を置くと、body は画面の幅のまま、画像は body の `alignment` の向きにはみ出す（`start` なら右へ）。大きさの指定の無い `column` の中なら、その `column` も親の幅で止まり、その `column` の `alignment` で置く。
- 上の形（`column`・`row`・`stack`・`scroll` の、すぐ中の子と、`list` の項目のはみ出し）以外は、はみ出しの位置を決めない（プラットフォームで違いうるので、JSON の側で避ける）: ルート（body）自身のはみ出し、親の並べる向き（`column` の中の縦・`row` の中の横）で、大きさの指定の無い `column`・`row`・`stack` の中身が親の取り分より大きいとき（その向きでは親の大きさで止まるとは限らない）、親が渡す大きさが 0 のときの外枠の大きさ、`aspectRatio` の枠の中、`scroll` の子の中（すぐ中の子は上の項）、`list` の項目の中（項目そのものは上の項）、`grid`・カスタムコンポーネントの中、文字など中身で大きさが決まるもの、主軸ではみ出した子より後ろの子、`center` で差が奇数のときの 0.5 の丸め、残りを分け合う子の取り分が 1（pt / dp）で割り切れないときの 1 未満の丸め（iOS は小数のまま、Android は端末の画素の整数にして、合計との差を前の子から 1 画素ずつ合わせる。どちらも合計は残りちょうどで、子ごとの差は 1 画素未満）、残りを分け合う子（`scroll`・`list`・`grid`・主軸の `fill` など）が固定の大きさを持ち、取り分より大きいとき。
  - どの場合も子の固定の大きさは縮めず、描画は続ける。
- 並び方（位置と大きさ）は共有の表 `schema/samples/layout/frames.json` で両レンダラを確かめる。文字の大きさはフォントで変わるので、表は文字を含まない形で書く。
- 知らない `props` のキーは報告しない（新しい版のキーを古いアプリが読んだときに、報告で埋まらないようにする）。
- `list`・`grid`・`pager`・`swipeCards`・`async` は 14 節。入力系（`textField`・`toggle`・`picker`・`datePicker`・`calendar`・`slider`）は 13.1 節。

### 13.1 入力系

入力は `props.bind` の Store のパスに書く。表は `schema/samples/components/inputs.json`（`props` の読み方）と `schema/samples/inputs/`（値の読み方と入力の受け付け。`textField` の受け付けと `datePicker` の日付は、Lean の模型 `formal/inputs` が期待値を決めた `fields-model-random.json` も）。

| `type` | `props` | 既定 |
| --- | --- | --- |
| `textField` | `bind`、`placeholder`: `text` と同じ、`keyboard`: `text`・`email`・`number`・`decimal`・`phone`・`url`、`contentType`（自動入力）: `name`・`givenName`・`familyName`・`email`・`username`・`password`・`newPassword`・`oneTimeCode`・`phone`・`postalCode`・`addressLine1`・`addressLine2`・`city`・`region`・`country`・`creditCardNumber`、`secure`: bool（入力を伏せる）、`maxLength`: 1 以上 10000 以下の整数、`disabled`: bool、`minRows`・`maxRows`: 1 以上 100 以下の整数（欄の行数。`maxRows` は `minRows` 以上）、`submitLabel`（確定キー）: `done`・`next`・`send`・`search`・`go`、`autocorrect`（自動修正）: bool、`autocapitalize`（自動の大文字化）: `none`・`words`・`sentences`・`characters` | `text`・指定なし・`false`・制限なし・`false`・`1`・`minRows`・指定なし・欄の種類で決める・欄の種類で決める |
| `toggle` | `bind`、`label`: `text` と同じ、`disabled`: bool、`tint`: 色（12 節。`@color/…` も書ける）、`variant`: `switch` / `checkbox` | `""`・`false`・OS の既定（iOS は緑（`checkbox` はアクセントの色）、Android は Material 3 の既定の色（アプリが `LocalSduiAccentColor` で強調の色を渡せばその色））・`switch` |
| `picker` | `bind`、`options`: 選択肢 `{value, label}` の配列（1000 個まで）、`placeholder`: `text` と同じ（どれも選んでいないときに出す）、`disabled`: bool | `[]`・`""`・`false` |
| `datePicker` | `bind`、`placeholder`: `text` と同じ（どの日も選んでいないときに出す）、`min`・`max`: 選べる最初・最後の日 `"YYYY-MM-DD"`（含む）、`disabled`: bool、`format`: 選んでいる日の出し方（下）、`locale`: `format` の月・曜日の名前の言語 | `""`・制限なし・制限なし・`false`・`"YYYY-MM-DD"`・`en` |
| `calendar` | `bind`、`range`: bool（`true` なら始まりと終わりの 2 日）、`min`・`max`: `datePicker` と同じ、`disabledDates`: 選べない日 `"YYYY-MM-DD"` の配列（1000 個まで）、`labels`: 日ごとの小さな文字（`{"YYYY-MM-DD": 文字}`。1000 個まで）、`weekStart`: `sunday`・`monday`、`locale`: `datePicker` と同じ、`today`: 今日の印を付ける日、`disabled`: bool、`tint`: 色（選んだ日の丸と範囲の帯。`@color/…` も書ける） | `false`・制限なし・`[]`・`{}`・`sunday`・`en`・端末の今日・`false`・OS の既定（iOS はアクセントの色、Android は Material 3 の primary（アプリが `LocalSduiAccentColor` で強調の色を渡せばその色）） |
| `slider` | `bind`、`min`・`max`: -1e15〜1e15 の数（`max` は `min` 以上）、`step`: 正の数（刻み）、`range`: bool（`true` なら下限と上限を選ぶ）、`disabled`: bool、`tint`: 色（12 節。`@color/…` も書ける） | `0`・`1`・刻まない・`false`・`false`・OS の既定（iOS はアクセントの色、Android は Material 3 の primary（アプリが `LocalSduiAccentColor` で強調の色を渡せばその色）） |

- `bind` は `state` の下のパスを、`setState` の `path` と同じ形（`state.` を書かないドット区切り。`form.email`・`items.0.done`）で書く。
  - 区切りも `setState` と同じく 256 まで（257 以上は読めないとみなす。入力のたびに `state` がパスの深さまで入れ子になり、書き込み・比べ・保存の再帰が深くなりすぎないように。`scrollState`・`pager` の `bind`・バーの検索欄の `bind` も同じ）。
  - 解釈した結果は `state.` から始まる Store のパス。
  - 無い・`null`・読めないときは `<props>.bind` に `invalidProp` を報告し、入力できない部品として描く。
  - `template` の中なら `${index}` などで組み立てられる（`props` は評価してから読む）。
- 表示: `textField` は `bind` の値が文字列ならそのまま、`null`（未設定）なら空、数値・bool は 3 節の埋め込みと同じ形にする。配列・オブジェクトは `invalidProp` を `<props>.bind` に報告して空。`toggle` は bool ならその値、`null` はオフ、それ以外は報告してオフ。
- `toggle` の `tint` は、オンのときのスイッチの色だけを変える（iOS の `tint`。Android はオンの溝をその色にし、つまみは溝の明るさで白か黒）。オフの見た目は OS の既定のまま。読めない色は `invalidProp` を報告して既定の色。
- `toggle` の `variant` は見た目だけを変え、値の読み書き・`onChange`・`disabled` は同じ。
  - `switch`（既定）は文字を先頭、スイッチを末尾に置く。
  - `checkbox` は四角い箱を先頭、文字を後ろに置き（文字は残りの幅で折り返し、箱は 1 行目にそろえる。狭い取り分でも箱は縮めない）、行全体を押せる。オンの箱は塗ってチェックを描き、オフは枠線だけ。
  - `tint` はオンの箱の色（Android はチェックを箱の明るさで白か黒、省略時は Material 3 の onPrimary。iOS はチェックを白）で、省略は OS の既定（iOS はアクセントの色、Android は Material 3 の既定の色）。
  - 読み上げは、Android は `Role.Checkbox`、iOS はボタンに選択中（`isSelected`）、iOS 17 からは切り替えの特性も付ける。
  - 箱の形は iOS に標準のチェックボックスが無いので両 OS とも描く（Android は Material 3 の `Checkbox` の大きさ・角・線の太さ、iOS は 22pt の角の丸い箱と SF Symbols の `checkmark`）。
  - 知らない値・文字列でない値は `invalidProp` を `<props>.variant` に報告して `switch`、`null` は省略と同じ。
  - 表は `schema/samples/components/inputs.json`。
  - 名前は、`style`（名前付きスタイル）と重ならないように、部品の種類の違いを `variant`、形の違いを `shape`（`progress`・`skeleton`）と呼ぶ。
- 入力: `textField` は入力のたびに `TextField.edit(input, current)` で受け付けるかを決め、受け付けたら入力全体を文字列として `bind` に書き、その後で `onChange` を実行する（`toggle` は反転した bool を書いて `onChange`）。
  - 受け付けない入力（下の `maxLength`、今の表示と同じ入力）では、Store を変えず `onChange` も実行しない（レンダラは表示を今の値に戻す）。
  - ほかのアクションの `setState` などで `bind` の値が変わったときも `onChange` は実行しない（`onChange` の中で同じ `bind` に書いても繰り返さない）。
  - `onChange` の `debounceMs` は 10 節のとおり。
  - `number` のキーボードでも文字列のまま書く（数として使うときは式で変える）。入力は正規化も前後の空白の除去もしない。
- `picker` の選択肢: `options` の要素は `{value, label}`。
  - `value` は文字列・数値・bool で、選んだときに `bind` にそのまま書く。
  - `label` は `text` と同じ読み方で、無い・`null` なら `value` を 3 節の埋め込みと同じ形で出す（`label` が配列・オブジェクトなら `options.<i>.label` に報告して同じく `value`）。
  - オブジェクトでない要素は `options.<i>` に、`value` が無い・`null`・配列・オブジェクトの要素は `options.<i>.value` に報告して除く。
  - `value` が前の要素と式の `==`（5.3 節。文字列はコードポイントの並び、`1` と `1.0`・`-0` と `0` は等しい。文字列の `"1"` と数値の `1` は別）で等しい要素も `options.<i>.value` に報告して除く（前のものが残る）。
  - 除いた要素の `label` は確かめない（報告しない）。
  - 1000 個を超えた分は `options` に 1 回報告して読まない。
  - `options` が配列でなければ報告して選択肢なし。
  - 選択肢はデータソースの値から `"${data.sizes.value}"` のように渡せる。
- `picker` の表示と選択: `bind` の値と `==` で等しい `value` の選択肢を選んでいるものとし、その `label` を出す。
  - `null`・どれとも等しくない値は、どれも選んでいないとして `placeholder` を薄く出す（報告しない。選択肢が後から読み込まれることがあるため）。
  - 配列・オブジェクトは `<props>.bind` に報告して、どれも選んでいない。
  - 押すと選択肢の一覧（iOS はメニュー、Android は重ねて出す一覧）を出し、選んでいるものに印を付ける。
  - 選ばれたら、その `value` を書いて `onChange` を実行する。
  - 今の値と等しい選択肢を選び直したときは、書かず `onChange` も実行しない。
  - 判定はコアの `Picker.selectedIndex`・`Picker.select`（表は `schema/samples/inputs/values.json` の `selected`・`select`。Lean の模型 `formal/inputs` が決めた表 `inputs/picker-model-random.json` と、`options` の読み方の表 `components/picker-model-random.json` も）。
- `datePicker` の日付: 値は `"YYYY-MM-DD"` の文字列（先発グレゴリオ暦。年は 4 桁で 0001〜9999、月・日は 2 桁。ASCII の数字だけ）。
  - 時刻もタイムゾーンも持たない（端末のタイムゾーン・暦・ロケールで日がずれないように。日時が要るときは、日付と別の入力で組み立てる）。
  - 2 月 29 日はうるう年（4 で割り切れ、100 で割り切れないか 400 で割り切れる年）だけ。
  - `bind` の値が `null` ならどの日も選んでいないとして `placeholder` を薄く出し、読めない値（暦に無い日・形の違う文字列・文字列でない値）は `<props>.bind` に報告して同じく選んでいない。
  - `min`・`max` が読めなければ報告して制限なし、`max` が `min` より前なら `max` に報告して `max` を使わない。範囲の外の値も、そのまま出す（書き直さない）。
- `datePicker` の表示と選択: 選んでいる日は `format` があればその書式で、無ければ `"YYYY-MM-DD"` のまま出す（どちらも端末の言語・地域の設定は使わない）。
  - 押すと日付を選ぶ部品（iOS は暦の形の `DatePicker` のシート、Android は端末の日付選択のダイアログ）を、選んでいる日（無ければ端末の今日）を選べる範囲に収めた日で開き、範囲の外の日は選べなくする。
  - 部品で選べるのは `min`・`max` を 1582-10-15〜9999-12-31 に収めた範囲（1582-10-15 より前は、iOS・Android とも端末の暦の部品がユリウス暦で数え、日がずれるため。`max` がそれより前なら `max` の 1 日だけ）。
  - 開くときの日と範囲はコアの `DatePicker.openingDay`・`DatePicker.pickableRange`（表は `values.json` の `opening`）。
  - iOS は日を押すか確定の印、Android は OK で選ぶ。開いたまま選べなくなったら閉じる。
  - Android で Activity の無い場所に置かれ、ダイアログを出せないときは、ノードの場所に `invalidNode` を報告して開かない。
  - 選ばれた日は範囲に収めて `"YYYY-MM-DD"` で書き、`onChange` を実行する。
  - 今の値と同じ文字列になる日を選んだときは、書かず `onChange` も実行しない。
  - 判定はコアの `DatePicker.date`・`DatePicker.select`（表は `schema/samples/inputs/values.json` の `date`・`pickDate`）。
- `datePicker` の `format`・`locale`: `format` は Unicode の日付の書式の一部で、`y`（年。`y` は 0 を詰めない、`yy` は下 2 桁、`yyy`・`yyyy` はその桁数まで 0 を詰める）・`M`（月。`M`・`MM` は数字、`MMM` は短い名前、`MMMM` は長い名前）・`d`（日。`d`・`dd`）・`E`（曜日。`E`〜`EEE` は短い名前、`EEEE` は長い名前）を書ける。
  - `'…'` で囲んだ文字はそのまま出し（`''` は `'` 1 つ）、英字でない文字（日本語・記号・絵文字など）もそのまま出す。
  - ほかの ASCII の英字・上の字数を超えるもの（`MMMMM` など）・閉じていない `'`・空の文字列は `format` に報告して、`format` が無いときと同じく `"YYYY-MM-DD"` で出す。
  - `locale` は 5.4 節の「言語ごとの言葉」のタグ（`ja-JP`・`en_US`・`zh-TW` のように地域が付いていてもよい）。
  - 無ければ `en`、それ以外は `locale` に報告して `en`。
  - 名前は 5.4 節の表。`en` の短い名前は長い名前（`January`・`Sunday` など）の先頭 3 文字（9 月は `Sep`）。曜日は先発グレゴリオ暦で数える。
  - 端末の設定に合わせたいときは、`locale` に `${env.locale}` を書く（表に無い言語の端末では、そのたびに `locale` に報告して `en` で出す）。
  - 判定はコアの `SduiDateFormat`・`DatePicker.display`（表は `schema/samples/inputs/values.json` の `display`、`schema/samples/components/inputs.json`）。
  - 例: `"format": "M月d日(E)", "locale": "ja"` で `11月23日(月)`。
- `calendar` の値: 範囲でなければ `bind` の値は `datePicker` と同じ `"YYYY-MM-DD"`。
  - `range: true` なら `{"start": "YYYY-MM-DD", "end": "YYYY-MM-DD" か null}`（`end` が `null`・無いときは始まりだけ選んだ途中）。`null` はどの日も選んでいない。
  - 読めない値（暦に無い日・形の違う文字列・範囲で `start` が読めないオブジェクトや文字列）は `<props>.bind` に報告して選んでいない。
  - 範囲で `end` だけが読めなければ報告して始まりだけ、`end` が `start` より前なら報告して入れ替える。
  - どれも Store は書き直さない（押したときに書く）。
  - 範囲（`min`・`max`）の外の日も、そのまま出す。
  - 判定はコアの `Calendar.selection`（表は `schema/samples/calendar/behavior.json` の `selection`）。
- `calendar` の押した日: 押せるのは、`disabled` でなく `bind` が読めて、`min`〜`max` の中で `disabledDates` に無い日（`bind` はレンダラが見て、残りの判定はコアの `Calendar.isSelectable`）。範囲でなければ押した日を書く。
  - 範囲なら、始まりだけ選んでいて、押した日が始まりの日以後で、間（両端を除く）に `disabledDates` の日が無ければ終わりにして `{"start": 始まり, "end": 押した日}` を書く（始まりの日をもう一度押すと 1 日の範囲）。それ以外（何も選んでいない・両方選んである・始まりより前・間に選べない日がある）は押した日を新しい始まりにして `{"start": 押した日, "end": null}` を書く。
  - 書いた後で `onChange` を実行する。今の値と同じ値になるときは、書かず `onChange` も実行しない。
  - 判定はコアの `Calendar.select`（表は `behavior.json` の `selectable`・`select`。この節の判定は、Lean の模型 `formal/calendar` が期待値を決めた `model-random.json` も）。
- `calendar` の升目: 月の見出し（`en` は `December 2026`、`ja`・`zh-Hant`・`zh-Hans` は `2026年12月`、`ko` は `2026년 12월`）と、前の月・次の月へ送る矢印、曜日の見出し（`weekStart` の曜日から。名前は `datePicker` の `E` と同じ短い名前。`zh-Hant`・`zh-Hans` は `週`・`周` を付けない `日`〜`六`）、日の升目を、この順に縦に並べる。
  - 升目は週ごとに 7 つ並べ、週の数は月によって 4〜6（月の外の升は空ける）。
  - 日の升は横に 7 等分した幅で、選んだ日（範囲の始まり・終わり、始まりだけの途中）は `tint` で塗った丸（丸の上の数字は、塗りの明るさが半分を超えれば黒、それ以外は白。`toggle` のつまみと同じ判定で、半透明の色は地の色と重ねて見る）、範囲の間は丸の高さの薄い帯でつなぎ、今日（`today`、無ければ端末のタイムゾーンの今日）は印を付ける（iOS は文字を `tint` の色の太字、Android は Material 3 と同じ枠の丸）。
  - 押せない日は薄く描き、押しても何もしない。`labels` の文字は日の下に小さく 1 行で出し（入りきらなければ半分の大きさ（端末の文字の大きさの設定で大きくする前の半分）まで縮め、それでも入らなければ末尾を … で切る）、`labels` が 1 つでもあれば升を高くする（iOS 52・Android 56。無ければ iOS 44・Android 44。端末の文字の大きさの設定で `labels` の文字が大きくなれば、日の丸と重ならないように、その分だけさらに高くする）。
  - 読み上げは日ごとのボタンで、`ja` は `2026年12月5日(土)`、`en` は `Saturday, December 5, 2026`、`zh-Hant`・`zh-Hans` は `2026年12月5日 星期六`、`ko` は `2026년 12월 5일 토요일` の後に、`labels` の文字があれば `, ` と文字を続け、選んだ日は「選択中」にする。
  - 送る矢印の読み上げは `ja` が `前の月`・`次の月`、`en` が `Previous month`・`Next month`、`zh-Hant` が `上個月`・`下個月`、`zh-Hans` が `上个月`・`下个月`、`ko` が `이전 달`・`다음 달`。
  - `disabled` か `bind` が読めないときは全体を薄く描き、日も矢印も払う操作も効かない（升ごとの薄さは重ねない）。
  - 文字の見た目（12 節の `color`・`fontSize` など）は読まない（升目の文字は OS の部品に合わせる）。
  - 判定はコアの `Calendar.weeks`・`Calendar.mark`・`Calendar.weekdayNames`・`Calendar.title`・`Calendar.accessibilityLabel`（表は `behavior.json` の `weeks`・`mark`・`names`）。
- `calendar` の月: 初めは選んでいる日（範囲なら始まり）の月、無ければ今日の月を、送れる月（`min` の月〜`max` の月。無ければ 0001 年 1 月〜9999 年 12 月）に収めて出す。
  - 矢印か、升目を横に払って（48 pt / dp 以上。左へ払うと次の月、右から左の画面では逆）1 か月ずつ送り、送れる月の外へは送らない（その矢印は薄くして押せない）。
  - 出している月はレンダラの中だけで持つ（`bind` は変えない。Android は画面の作り直しでも残す）。
  - `props` が変わって送れる月の外になったら、送れる月に収める。
  - 判定はコアの `Calendar.openingMonth`・`Calendar.month(_:movedBy:)`（表は `behavior.json` の `opening`・`move`）。
- `calendar` の `disabledDates`・`labels` の読み方: `disabledDates` が配列でなければ報告して選べない日なし。
  - 1000 個を超えたら先に `disabledDates` に 1 回報告して 1001 個目からは読まず、日付として読めない要素は `disabledDates.<i>` に報告して除く（同じ日が 2 回あってもよい）。
  - `labels` がオブジェクトでなければ報告して文字なし。
  - キーは UTF-16 の順に読み、1000 個を超えたら先に `labels` に 1 回報告して 1001 個目からは読まない。
  - 日付でないキー・配列やオブジェクトの値は `labels.<キー>` に報告して除き、`null` の値は報告せずに除く。
  - 文字列・数値・bool は `text` と同じ形（3 節の埋め込み）の文字にする。どちらもデータソースの値から `"${data.prices.value.labels}"` のように渡せる。
  - 表は `schema/samples/components/calendar.json`。
- `slider` の値: `range` が偽なら `bind` の値は数 1 つ、真なら `[下限, 上限]` の配列。
  - `null`（未設定）は、1 つなら `min`、範囲なら `[min, max]` の位置に出す（書き込まない）。
  - 数は刻みに合わせた位置に出し、`min`〜`max` の外なら端に収めて `<props>.bind` に `invalidProp` を報告する（刻みに合っていないだけなら報告しない。サーバの値を刻みとずらして持つことがあるため）。範囲で下限が上限より大きければ入れ替えて報告する。
  - 数でない値・2 つの数でない配列は報告して、`null` と同じ位置に出す。
  - どれも Store は書き直さない（動かしたときに書く）。
  - `min`・`max`・`step` が数でなければ報告して既定を使い、`min`・`max` が -1e15〜1e15 の外なら報告して端に収め（幅を倍精度で数えられるように）、`max` が `min` より小さければ `max` に報告して `max` を `min` とする（動かせない）。`step` が 0 以下なら報告して刻まない。
- `slider` の刻み: 選べる位置は `min`・`min + step`・`min + 2 × step`… と `max`（`max - min` が `step` で割り切れなくても `max` は選べる）。
  - 指の位置・`bind` の値は、その中で最も近い位置にする（真ん中ならば大きい方）。
  - 刻みは 10 進の小数として数える（`step: 0.1` の 3 つ目は `0.30000000000000004` ではなく `0.3`。`min`・`max`・`step` がどれも小数 9 桁までの 10 進の数（の最も近い倍精度の数）で、10 の累乗を掛けて整数にしても 2^53 未満なら、その整数で数える。そうでなければ倍精度のまま同じ式で数える）。
  - 指の位置・`bind` の値は、読んだ倍精度の数のまま近さを比べる（`step: 0.15` で `bind` が `0.575` なら、倍精度の `0.575` は真ん中の少し下なので `0.5`）。
  - 刻まないときは、`min`〜`max` に収めた位置をそのまま書く。
  - 判定はコアの `Slider.value`・`Slider.bounds`・`Slider.snap`（表は `schema/samples/inputs/slider.json` と、Lean の模型 `formal/slider` が期待値を決めた `slider-model-random.json`）。
- `slider` の入力: 指で動かしている間は、刻みに合わせた位置が変わるたびに `bind` に書く（同じ式で値を出している文字も動きに合わせて変わる）。
  - `onChange` は動かしている間は実行せず、指を離したときに、動かし始めたときの `bind` の値と式の `==`（配列は要素ごと）で違えば 1 回だけ実行する（動かして元に戻したなら実行しない）。
  - 範囲のつまみは、もう片方を越えない（越える所まで動かすと、もう片方と同じ位置で止まる。2 つが重なったら、動かした向きで動くつまみを決める）。
  - 押して離しただけでは動かさない（両 OS とも。iOS の標準の `Slider` と同じ）。
  - 縦に動かし始めたときは、つまみを動かさず親のスクロールに譲る。
  - 範囲で 2 つのつまみが重なっていなければ、押した所に近い方を動かす（判定はコアの `Slider.nearestThumb`・`Slider.thumbMovingBy`。表は `slider.json` の `nearestThumb`・`thumbMovingBy`）。
  - 読み上げの「増やす」「減らす」と、Android のキーボードの矢印（1 つの値のときだけ）では、隣の刻み（刻まないなら `max - min` の 10 分の 1）へ 1 段動かし、書いてすぐ `onChange` を実行する。
  - 判定はコアの `Slider.slide`・`Slider.nudge`・`Slider.shouldRunOnChange`（表は `slider.json` の `slide`・`slideThumb`・`nudge`・`release`）。
  - `disabled` か `bind` が読めないとき、`max` が `min` と同じときは動かせず、薄く描く。
  - 動かしている間にノードが消えた・`props` が変わって操作が取り消されたときも、指を離したときと同じく `onChange` を実行するか決める（Android。iOS は次に触れたときに決める）。
- `slider` の見た目: 1 つの値は、iOS は標準の `Slider`（`tint` は溝の選んだ所の色）、Android は Material 3 のスライダーの形（高さ 16dp の溝を選んだ所と残りに分け、間に縦長のつまみ。刻みが 2〜26 個のときは溝に刻みの点を出す）で描く。範囲は、iOS に標準の部品が無いので、標準の `Slider` と同じ形（細い溝と白い丸いつまみ 2 つ）を自前で描き、Android は Material 3 の範囲のスライダーの形にする。読み上げは値の数（4 節の形。割合ではない）を読み、範囲は下限・上限のつまみを、この順に別の要素として読む。
- 複数行: `maxRows` が 2 以上の `textField` は複数行の入力欄にする。
  - 高さは `minRows` 行から始め、入力に合わせて `maxRows` 行まで伸び、超えた分は欄の中でスクロールする（長い行は欄の幅で折り返す）。
  - `maxRows` を省くと `minRows` と同じ（`minRows` だけ書くと高さを固定）。空の欄の長い `placeholder` は `minRows` 行に入るだけ折り返し、欄を伸ばさない。
  - 1 行の高さは文字の見た目（12 節の `fontSize`・`lineHeight`）の 1 行。
  - `minRows`・`maxRows` が 1〜100 の整数でなければ報告して書いていないものとし（`minRows` は 1。`minRows` が読めなければ `maxRows` は 1 と比べる）、`maxRows` が `minRows` より小さければ `maxRows` に報告して `minRows` にする。
  - `secure` の欄は 1 行で、2 以上を書いていればその行数に報告する。
  - 12 節の `maxLines`（文字の行数の上限。テーマの `styles` からも来る）は入力欄の行数に使わない（見た目のスタイルで確定キーの意味を変えないため）。
  - 判定はコアの `TextField.minRows`・`TextField.maxRows`・`TextField.isMultiline`（表は `schema/samples/components/inputs.json`）。
- 確定キー: `submitLabel` はキーボードの確定キーの種類（iOS の `returnKeyType` の `done`・`next`・`send`・`search`・`go`、Android の `ImeAction` の `Done`・`Next`・`Send`・`Search`・`Go`。キーに出る文字は OS が端末の言語で決める）。読めない値は報告して指定なし。
  - 指定なしは、1 行なら `done`、複数行なら確定キーを改行のキーにする（Return で改行を入れ、`onSubmit` は実行しない）。
  - 複数行でも `submitLabel` を書けば、確定キー（ソフトキーボードの確定キーと、外付けのキーボードの Return・Enter。修飾キー付きも同じ）は改行を入れずに `onSubmit` を実行する（改行は 2 文字以上の貼り付けと外からの値でだけ入る。変換中の Return・Enter は変換の確定のまま）。
  - `next` もキーの見た目だけで、フォーカスは移さない（ほかの確定キーと同じく `onSubmit` を実行してキーボードを下げる）。
  - 次の欄へ移すときは、`onSubmit` に `focus` アクション（9 節）で次の欄の `id` を書く（`{"type": "focus", "id": "password"}`）。
  - 判定はコアの `TextField.returnInsertsNewline`。
- 自動修正・自動の大文字化: `autocorrect` は自動修正（iOS の `autocorrectionType`、Android の `KeyboardOptions.autoCorrectEnabled`。自動修正をしない欄は、Android でも IME に候補の帯と打った語の下線を出させない（`TYPE_TEXT_FLAG_NO_SUGGESTIONS`。iOS は `autocorrectionType = .no` で出ない。この印を見ずに候補を出す IME もある（Gboard など）。入力の種類を `TYPE_TEXT_VARIATION_VISIBLE_PASSWORD` に替えれば多くの IME が候補を止めるが、かな入力・自動入力の扱いまで変わるので、ライブラリは替えない））、`autocapitalize` は自動の大文字化（iOS の `autocapitalizationType` の `none`・`words`・`sentences`・`allCharacters`、Android の `KeyboardCapitalization` の `None`・`Words`・`Sentences`・`Characters`）。
  - 読めない値は報告して指定なし。指定なしは欄の種類で決める: 文を打つ欄（`keyboard` が `text` で、`secure` でなく、`contentType` が `email`・`username`・`password`・`newPassword`・`oneTimeCode`・`creditCardNumber`・`postalCode` でない）なら自動修正あり・`sentences`、ほかは自動修正なし・`none`。
  - `secure` の欄は `autocorrect: true` でも自動修正しない。
  - クーポンコード・会員番号など、文でない欄で `keyboard` が `text` のときは `autocorrect: false` を書く（大文字だけのコードなら `autocapitalize: "characters"` も）。
  - 判定はコアの `TextField.autocorrects`・`TextField.capitalization`。
- `onSubmit` は `textField` で確定キー（Return・IME の確定キー）が押されたときに実行する（`secure` でも同じ。上のとおり、`submitLabel` の無い複数行の欄では実行しない）。
- `onBlur` は `textField` からフォーカスが外れたときに実行する（ほかの欄へ移った・欄の外をタップしてキーボードを下げた・確定キー・`focus` アクションで外した、など。`secure` でも同じ）。
  - 確定キーで外れたときは `onSubmit` の後に実行する（`onSubmit` の `focus` で次の欄へ移るときも、移った後に前の欄の `onBlur`）。フォーカスを持たないまま（打たずに）は実行しない。
  - 欄が画面から消える（画面を離れる・`visible` が偽になる）ときに実行するかは決めない（OS で違ってよい）ので、それに頼る処理は書かない。
  - 画面のテストでは `{"event": {"id": <欄>, "name": "onBlur"}}` で起こす。
  - iOS は `UITextField`・`UITextView` の編集の終わり、Android は Compose のフォーカスの変化で見る。
- キーボードを下げる: `textField` の入力中に、画面の中のスクロール（`scroll`・`list`・`grid`・`pager`）を指で動かすか、入力欄の外をタップすると、フォーカスを外してキーボードを下げる（JSON に書くものは無い）。
  - iOS はスクロールに合わせて指で引き下ろせ（`scrollDismissesKeyboard(.interactively)`）、Android はスクロールが始まったときに下げる。
  - タップは下のボタンや `onTap` にもそのまま届く（押した操作も実行される）。
  - 入力欄の上（欄そのもの。`padding`・枠など共通のスタイルで外側に足した所は含まない）で始まったタップ・スクロールでは下げない（欄の中でカーソルを動かす・ほかの欄へ移る・長い文字を横に送る）。
  - 見るタップの範囲は、Android は `SduiView` の中、iOS は窓全体（アプリが描いたタブバーなども含む）。確定キーでも下がる（上の `onSubmit`）。
  - カスタムコンポーネント（13.3 節）の中のスクロールにも効く。
- `maxLength` はコードポイントで数える（NFD の「が」は 2、絵文字の家族は ZWJ も含めて数える）。超える入力は丸ごと受け付けず、Store を変えない（途中で切ると結合文字や絵文字の途中で切れうるため）。ただし今の値より短くなる入力は受け付ける（初期の `state` や `setState` で値がすでに超えていても消せるように）。
  - 変換中（IME の未確定の文字がある間）も、受け付けた入力は書いて `onChange` を実行する（Android のキーボードは英字でも打っている単語を変換中として持つので、書かないと確定まで Store が古いままになる）。
  - 変換中に受け付けない入力は書かないが、表示は戻さない（変換を壊さない）。
  - 確定したときに確かめ直し、受け付けなければ表示を今の値に戻す。
  - 判定はコアの `TextField.accept`（表は `schema/samples/inputs/values.json` の `accept`）。
  - 変換中かは、iOS は `UITextField` の `markedTextRange`、Android は `TextFieldValue` の `composition` で見る。
  - macOS は変換中かを見ず、未確定の文字も確定した入力として確かめる。
  - 変換中に `bind` の値が変わったときは、書いたのが誰かで分ける。その欄の `onChange`（大文字にする・整形するなど）が書き換えたときは表示には合わせず（変換を壊さない）、確定したときの入力をその時の値に対して確かめて書く（打っている文字が勝つ）。
  - ほかのアクション（送信のボタンの `setState` で欄を空にする、その欄の `onSubmit` など）が書いたときは、表示をその値に合わせて変換を終える（未確定の文字は捨てる）。
  - 見分け方は、欄が最後に入力を書いた後に、その欄の `onChange` 以外のイベントの列が `setState` で `bind`（の中か、`bind` を含む所）に書いたか（コアの `SduiChainActivity` が、列のゲートのキーと書いたパスで最近の 32 個の書き込みを覚える。それより前の分が残っていなければ書いたとみなす。表は `schema/samples/events/activity.json`。合わせるかの判定は `TextField.syncsDisplay`。表は `values.json` の `syncsDisplay`）。
  - ほかの列が書いた後、表示を合わせる前に、文字の変わらない入力の通知（選択・変換の範囲だけが変わった）が来たときも、前の文字を書き戻さずに合わせる。
  - 列の外（アプリが Store に書いた、データソースの結果など）で変わったときは、その欄の書き換えと同じに扱う。macOS は変換中を見ないので、いつも合わせる。
- 使えないとき（`disabled` が真か `bind` が無い。`slider` は `max` が `min` 以下も）の `toggle`・`picker`・`datePicker`・`calendar`・`slider` は押せず、ノードの背景・枠線・`padding` を含めて全体を不透明度 0.4 で描く（`button` と同じ。両 OS とも）。ただし iOS の OS の部品（`switch` の `toggle` と 1 つの値の `slider`）は OS の使えない見た目のまま部品だけを薄くし、ノードの背景・枠線は薄くしない（重ねて薄くすると見えなくなるため）。
- 大きさ: `textField`・`toggle`・`picker`・`datePicker`・`calendar`・`slider` は横に広がる（`row` の中ではほかの子を測った残りを分け合う）。
  - `picker`・`datePicker` は選んでいる文字を先頭、開く印を末尾に置き、選んでいる文字（無ければ `placeholder`）は 1 行に収めて、入りきらなければ末尾を … で切る（折り返さない）。
  - `toggle` は文字を先頭、スイッチを末尾に置き、長い文字でもスイッチは縮めない。
  - `row` で残りを分け合って取り分がスイッチの幅より狭くなっても、スイッチは潰さない（両 OS とも取り分の幅のまま、足りない分のスイッチを先頭側（隣の `spacer` の側）にはみ出させる。はみ出した所は隣の子と重なりうるので、取り分が狭くなりうる `row` では `toggle` の前に `spacer` を置く）。
  - `secure` で `keyboard` が `number`・`decimal` なら、数字のキーボードのまま伏せる。
- `bind` の値の変化（ほかのアクションの `setState` など）は、表示にそのまま反映する。表示の関数の報告は、レンダラが値の変わったときだけ出す（描き直しのたびに同じ報告を出さない）。
- `bind` はキーと同じ綴りで書く。綴りの違う正規等価なキー（NFC と NFD）が既にあると、書き込みはそのキーに入り、読み出しは完全一致なので、打った値が表示に戻らない（7 節の決まり。実際の JSON ではまず起きない）。

### 13.2 フォームの書き方

入力チェック専用の仕組み（`validate`）は持たず、式と `setState` で書く（設計書の決定 8）。見本は `schema/samples/documents/signup-form.json`。

- **ルール**: 必須は `!isEmpty(trim(state.form.name))`（`trim(null)` は `null` で、`null != ''` は真になるので、`!= ''` と書くと値が無いときに通ってしまう。条件は値が無いときに偽になる形で書く）、文字数は `length(…)`、形は `matches(…, パターン)`（5.6 節）、数の範囲は `toNumber(…) >= 18`（読めない値は `null` で、比較は `false`）。アプリ独自の判定は、アプリが登録した関数（5.4 節）で書く。
- **エラーの表示**: エラー文の `text` に `visible` で条件を書く。打ち始める前から出さないときは、送信の最初の `setState` で `state.submitted` を `true` にし（欄ごとなら `state.touched.<名前>` を、打ち終わってから責めるなら `onBlur` で、打つたびに出すなら `onChange` で立てる）、条件に足す。郵便番号・電話番号のように打ち終わるまで形が合わない欄は、`onBlur` で立てると 1 文字目から赤くならない。
- **送信ボタン**: `button` の `disabled` に式を書く（送信中・同意していない など）。
- **まとめて送る**: 送信のアクションで `if` に全部の条件を書き、`then` で `request` の `body` に `${state.form}` を渡す。
- **サーバのエラー**: Fetcher が `SduiError` の `data` にフィールドごとのエラー（`{"fields": {"email": "登録済みです"}}` など）を入れ、`onFailure` で `state.serverErrors` に写して、各欄の下に出す。入力し直したら、その欄の `onChange` で消す。欄に結び付かない失敗（通信の失敗など）は `result.error.message` を写して出す。見本の送信の動きは `schema/samples/actions/run.json` の `signup sample` の行で固定している。
- **編集のフォームの初めの値**: 入力の `bind` は `state` だけなので、サーバの今の値（登録済みの住所など）は、読み終えてから `state` に写す。
  - データソースを `load: manual` にし、画面の本体の `onAppear` で `reload` してから `setState` で写す（`reload` は取得が終わるまで待ち、成功なら続き、失敗なら列を止める。9 節・11 節）。
  - `onAppear` は戻ってくるたびに走るので、写したら `state.loaded` などを立て、`if` で 2 回目からは写さない（打ちかけの値を消さない）。
  - 読み込み中・失敗の表示は、フォームを `async`（`source` にそのデータソース）で包めばそのまま出る（`manual` の読む前は読み込み中）。
  - 失敗の表示（`async` の `error`）から読み直すボタンにも、同じ `reload` と `setState` を書く。

  ```json
  "data": { "address": { "request": { "endpoint": "address" }, "load": "manual" } },
  "state": { "form": { "zip": "", "street": "" }, "loaded": false },
  "body": { "type": "async", "id": "page", "source": "address", "content": { … フォーム … },
    "onAppear": { "type": "if", "condition": "${!state.loaded}", "then": [
      { "type": "reload", "source": "address" },
      { "type": "setState", "path": "form", "value": "${data.address.value}" },
      { "type": "setState", "path": "loaded", "value": true } ] } }
  ```

  画面のテスト（`docs/spec/screen-tests.md`）では `reload` はレンダラが受け持つので `actionNotHandled` の報告になって続く。`given.data` に `{"address": {"status": "success", "value": …}}` を書き、`{"event": {"id": "page", "name": "onAppear"}}` で起こせば、続く `setState` がその値を写す。
- **キーボード・自動入力**: `textField` の `keyboard` と `contentType`（13.1 節）。
- **パターンの `\`**: 式の文字列の中では `\\` と書き（5.1 節の文字列のエスケープ）、JSON の中ではさらに 2 倍になる（`"${matches(state.form.zip, '\\\\d{3}')}"`）。読みにくいときは、パターンを `state` に置いて `matches(state.form.zip, state.patterns.zip)` と書ける。

### 13.3 カスタムコンポーネント

アプリは、組み込みでない `type` を描くもの（SwiftUI では `AnyView` を返す関数、Compose では Composable）を `SduiComponents` に登録して渡す（SwiftUI は `.sduiComponents(_:)`、Compose は `SduiConfiguration(components = …)`）。

- `type` は正規化せず、コードポイントの並びで引く（NFC で登録したものは NFD の `type` では引けない）。組み込みの `type` と `@component/` で始まる `type`（1.6 節の部品）は登録しても使わない（組み込みが優先する。組み込みの種類が増えたら、同じ名前の登録は使われなくなる。17 節）。入れ子に渡したら足し合わせ、同じ `type` は内側が優先する。
- ライブラリが受け持つもの: `visible`、共通のスタイル（12 節。中身の外側に掛け、枠が中身より大きいときは中身を左上に置く）、`onAppear`、`id` の付いたノードの外枠の記録（レイアウトの表）。アプリは中身だけを描く。
- アプリに渡すもの（`SduiCustomNode`）: `type`・`id`・評価済みの `props`（下の `SduiProps`。名前付きのスタイル（15.1 節）を重ねた後のもの。スタイルのキーも含む）、子の数と子を描くもの（場所は `<ノード>.children.<番号>`）、スロットの名前（UTF-16 の順）と描くもの（場所は `<ノード>.<名前>`）、イベントの有無と実行（`fire`。連打の扱いは 10 節のとおり）。範囲の外の子・無いスロットは何も描かない。子・スロットは `stack` の中と同じ扱いで描く（`spacer` は `minLength` の大きさだけ）。
- 登録の無い `type` は、`invalidNode` を `<ノード>.type` に報告する（描き直しのたびに出さず、画面ごとに同じ報告は 1 回）。`visible` が偽のノードは、登録の有無を見ず、報告もしない。
- 登録したものが何も描かなくても、ノードは 1 つの（大きさ 0 の）中身として置く（スタイルの大きさ・`onAppear`・並びの間隔は、ほかのノードと同じ）。
- 並び方は共有の表 `schema/samples/layout/frames.json` の `custom:` の行で両レンダラを確かめる（テストが表の説明どおりのコンポーネントを登録する）。

#### props の読み方

カスタムコンポーネントは、評価済みの `props` を `SduiProps` で読む。読み方は 12 節と同じ（キーは正規化せず、コードポイントの並びで比べる。無い・`null` は指定なしで `null`、報告しない。読めない値は `<props>.<キー>` に `invalidProp` を報告して `null`）。表は `schema/samples/props/custom.json`。

| 読み方 | 受け付ける値 |
| --- | --- |
| `value` | どの値もそのまま（`null` は指定なし。`-0` はそろえないので、数として比べるなら `number` で読む） |
| `string` | 文字列だけ（数値・bool は報告） |
| `text` | 文字列。数値・bool は 3 節の埋め込みと同じ形で文字にする。配列・オブジェクトは報告 |
| `number` | 数値。範囲（両端を含む）を渡せば、その外は報告。`-0` は `0` |
| `integer` | 整数の値（`3.0` も整数、`-0` は `0`）。範囲（両端を含む）は 32 ビットの中で渡し、渡さなければ 32 ビットの全体（-2147483648〜2147483647） |
| `bool` | `true` / `false`（文字列・数値は報告） |
| `color` | 12 節の色、またはテーマの `@color/…`。結果は `SduiColor` |
| `length` | 12 節の長さ（0〜10000）、またはテーマの `@space/…`・`@radius/…` |
| `choice` | 渡した名前のどれか（大文字小文字を区別し、正規化しない。異体字セレクタの有無も別の名前。名前が空ならどれも読めない） |
| `array` / `fields` | 配列 / オブジェクトをそのまま（中のキーはコードポイントの並びで比べて引く。Swift の `Dictionary` の `[]` は正規等価で引くので使わない） |
| `props` | オブジェクトの中を、同じ決まりで読む読み手。報告の場所は `<props>.<キー>.<中のキー>`、テーマは同じ |

- 文字列から数値・bool への読み替えはしない（`"1"` は数値として読めない）。変えたいときは式（`toNumber`）で書く。
- 読むたびに報告するので、`props` の評価結果が変わったときだけ読む（描き直しのたびに読むと、同じ報告が出続ける）。
- アプリ独自の確かめは `report(key, message)` で、同じ場所（`<props>.<キー>`）に `invalidProp` として報告する。

### 13.4 組み込みにしないもの（書き方）

次のものは、`state`・`setState`・`visible` と基本コンポーネントで書けるので、組み込みのコンポーネントにしない。見本は `schema/samples/documents/tabs-accordion-badge.json` と `schema/samples/documents/stepper-segmented.json`。

- **タブ**: 選んでいるタブを `state` に持ち、見出しの `button` の `onTap` で `setState` する。中身は `visible: "${state.tab == 'details'}"` で切り替える。選んでいる見出しの見た目は、`background`・`color` を同じ条件の式で書く。見えないタブの中身は描かない（入力欄の値は `bind` した `state` に残る。切り替えて出すたびに中身の `onAppear` が走る）。
- **アコーディオン**: 開いているかを `state` に持ち、見出しの `onTap` で `setState`（`value: "${!state.faqOpen}"`）する。中身は `visible` で出し入れする。開閉の動き（アニメーション）は付けない。
- **バッジ**: `stack`（`alignment: topEnd`）に本体と小さな `stack`（`background`・`cornerRadius`・`padding`）を重ね、件数を `text` で書く。0 件で消すのは `visible: "${state.unread > 0}"`、上限の表示は `"${state.unread > 99 ? '99+' : state.unread}"`。
- **ステッパー**: 数を `state` に持ち、−・＋ の `button` の `onTap` で `setState` する。値は範囲に収める式で書く（`value: "${state.quantity > 1 ? state.quantity - 1 : 1}"`）。端では `disabled: "${state.quantity <= 1}"` で押せなくする（`disabled` だけに頼らず、値の式でも収める）。
- **セグメント（選択肢から 1 つ）**: 選んでいる値を `state` に持ち、`row` に並べた `button`（`width: fill` で幅をそろえ、`cornerRadius: 0` でつなげる。組み込みの既定は角丸。文字は組み込みの既定で中央）の `onTap` で、その値を `setState` する。選んでいるものの見た目は、`background`・`color` を `"${state.size == 'm' ? '#1A73E8' : '#F1F3F4'}"` のような条件の式で、両方の側の色を書く（`null` にすると、組み込みの既定の塗りのボタンの色になる。15.2 節）。選択肢が多い・長いときは `picker`（13.1 節）を使う。

カルーセル・ページャ（横にめくって、今のページを `state` に結び付けるもの）は、この形では書けないので組み込みの `pager`（14.3 節）で描く。動画・Web コンテンツなどは組み込みにせず、カスタムコンポーネント（13.3 節）で描く。

### 13.5 アイコンの名前

- 組み込みの名前は `schema/icons.json` に置く（`home`・`search`・`bell`・`heart`・`chevronBack`・`more` など、英語の lowerCamelCase）。塗りつぶし版は名前の末尾に `.fill` を付けて指す（`heart.fill`）。
- 絵は各 OS の標準にする。iOS は SF Symbols、Android はライブラリに同梱した Material Symbols（Outlined・太さ 400。Apache License 2.0）。同じ名前でも OS ごとに絵は違う（例: `more` は iOS が横の三点、Android が縦の三点。`chevronBack` は iOS が山形、Android が矢印）。塗りつぶし版の無い SF Symbols は、`.fill` でも同じ絵で描く。
- 絵は `size` の正方形の中に収める。Material Symbols は 24 の枠に 20 ほどの絵を描く決まりなので、SF Symbols も一辺の 1/12 を余白にして同じ大きさに見せる。
- 右から左の画面では、向きのある絵（`chevronBack`・`chevronForward`・`send` など。`icons.json` の `androidMirrored`）を左右反転する。iOS は SF Symbols の決まりに任せる。
- アプリは同じ名前で絵を上書きし、新しい名前を足せる（Swift は `.sduiIcons([名前: Image])`、Compose は `SduiConfiguration(icons = mapOf(名前 to ImageVector))`。内側の指定が勝つ）。アプリの絵は `color` で単色に塗り替え（テンプレートの絵として扱う）、余白を足さずに `size` の正方形いっぱいに収める。名前は正規化せず、コードポイントの並びで比べる（`heart` を登録しても `heart.fill` は覆わない。表は `schema/samples/icons/lookup.json`）。
- 組み込みにもアプリにも無い名前は、`size` の空きにして、`props.name` に `invalidProp` を報告する（レンダラが報告する。コアは名前を確かめない）。

### 13.6 部分ごとに装飾した文字（`text` の `spans`）

文の一部だけを太字・色・リンクにするときは、`text` の `props.spans` に部分を順に書く。`spans` があれば `text` は使わず、部分をつないだ 1 つの文字のかたまりとして描く（折り返し・`maxLines`・`textAlign`・`lineHeight`・`letterSpacing` は全体に掛かる）。表は `schema/samples/components/spans.json`。

```json
{ "type": "text", "props": { "spans": [
  { "text": "続けると " },
  { "text": "利用規約", "color": "@color/accent", "textDecoration": "underline", "link": "terms" },
  { "text": " に同意したことになります" } ] },
  "onLink": { "type": "navigate", "route": "${link}" } }
```

- 部分のキー: `text`（`text` の `props.text` と同じ読み方。無い・`null` は空文字）、`fontSize`・`fontWeight`・`color`・`italic`・`fontFamily`・`textDecoration`（12 節と同じ読み方）、`backgroundColor`（文字の後ろの塗り。色）、`link`。見た目の指定の無いものは、ノードの `props` の文字の見た目のまま。`textDecoration: "none"` は、ノードの線をその部分だけ消す。読めない値はその部分の下（`<props>.spans.<添字>.<キー>`）に報告して指定なしにする。知らないキーは報告しない。
- `spans` が `null`・無いときは `text` を描く。配列でなければ `<props>.spans` に報告して `text` を描く。要素がオブジェクトでなければ `<props>.spans.<添字>` に報告して読み飛ばす（`null` は報告せず読み飛ばす）。部分は 1000 個まで。超えた分は描かず、`<props>.spans` に 1 回報告する（超えた後ろの要素は読まない）。
- **リンク**: `link` が `null` 以外（文字列・数値・オブジェクトなど何でもよい）の部分はリンク。押すと、ノードの `onLink` を、一時スコープ `link` にその値を入れて実行する（`${link}`。繰り返しの `item` なども見え、外側に同じ名前があれば `link` が勝つ）。ライブラリは URL として開かない（開くなら `onLink` に `openURL` を書く）。`onLink` が無ければ、リンクの部分も押せない文字として描く。
- 同じノードに `onTap` もあるとき、リンクの部分を押したら `onLink` だけを実行し、`onTap` は実行しない。それ以外の所を押したら `onTap` を実行する。
- リンクの部分の色は、ノードで 1 色にそろえる: 最初のリンクの部分の `color`、無ければノードの文字の色（iOS の SwiftUI はリンクを 1 色でしか塗れないため、両方でそろえる）。2 つ目以降のリンクの部分の `color` は使わない。
- 読み上げは全体を 1 つの文字として読む。リンクの部分を個別に選べるかは各 OS の標準のリンクの扱いに任せる（`accessibilityLabel` や `onTap` でノードを 1 つの要素にまとめたときは、個別には選べないことがある）。並べ替えのできる行（`reorder`）・払える行（`swipeActions`）・`swipeCards` のカードのように、ライブラリが 1 つの要素にまとめる所では、リンクを読み上げから開ける（中に `accessibilityLabel` を書いたノードのリンクを除く。iOS は行の操作の一覧にリンクの文字を名前にして載せ、Android はリンクが別の要素のまま残る）。`markdown`・`html` のリンクも同じ。

#### 文の中の記法（`format: markdown`）

1 つの文の一部だけを太字・リンクにするなら、`spans` を並べる代わりに `props.format` を `markdown` にして、`text` に記法を書ける。表は `schema/samples/components/text-format.json`（Lean の模型 `formal/markdown` が決めた `markdown-inline-model-random.json` も）。

```json
{ "type": "text", "props": { "format": "markdown",
  "text": "続けると [利用規約](${data.config.termsUrl}) に同意したことになります。**${state.name}** さん" },
  "onLink": { "type": "openURL", "url": "${link}" } }
```

- 読むのは文の中の記法だけ: `**太字**`・`__太字__`、`*斜体*`・`_斜体_`、`~~取り消し~~`、`` `コード` ``、`[文字](URL)`・`<scheme:...>`、`\` の後の ASCII の記号。決まりと見た目は 13.7 節の「文の中」と同じ（コードは等幅で `codeBackground` の塗り、リンクの色は `linkColor`）。かたまり（見出し・箇条書き・コードの囲み・区切り線）は作らず、`#`・`-`・`` ``` `` の行もそのまま文字にする。改行と、行頭・行末の空白も文字のまま残す。
- **`${}` で埋め込んだ値は記法として読まない。** 装飾するのは画面の作者が書いた部分だけで、値の中の `*`・`[…](…)`・`<…>` などはそのまま文字として描き、リンクも作らない（データ・翻訳の文字が書式やリンクに化けないように）。作者の書いた記法で値を囲めば、値ごと装飾する（`**${state.name}**` は値を太字にする）。作者の書いたコード（`` `${code}` ``）の中の値もそのまま描く（値の中の `` ` `` でコードは閉じない）。リンクの URL に値を使える（`[利用規約](${url})`。URL の中の記号もそのまま URL になる）。値の入った `<…>` は自動のリンクにならない。
  - 決まり: 描くときの `props`（`SduiNode.resolvedProps`）で、`text` の `${}` の値の ASCII の記号の前に印（U+FFFF。Unicode の非文字）を置いてから、記法を読む。印の直後の記号は、どこにあっても（コードの中・リンクの URL の中を含む）ただの文字で、印は描かない。作者の書いた `\` は値の記号と組にならない（`\${v}` の `\` は文字のまま）。作者の文の中の U+FFFF も、直後が ASCII の記号なら同じく印として読む。
  - 全体が 1 つの `${}`（`"${item.body}"`）なら、何も装飾しない。値の中の記法を描きたいときは `markdown` の部品を使う。
- `format` は式でも書ける（名前付きのスタイル（15.1 節）には書けない）。`plain`・`markdown` 以外は `<props>.format` に報告して `plain`。名前は正規化しない。
- `text` は 20000 コードポイント（値の印は数えない。印と記号の間では切らない）まで読み、超えた分は読まずに `<props>.text` に報告する。部分（見た目の変わり目で区切ったもの）は 1000 まで。超えたら 1000 番目から後ろを飾らない 1 つの部分にまとめ、`<props>.text` に 1 回報告する。
- 中身が空なら、`format` の無い `text` と同じく空の文字を描く。
- `spans` も書いたら `spans` を描き、`<props>.format` に報告する。
- 大きさ・`maxLines`・`textAlign`・`lineHeight` などは、`format` の無い `text` と同じ（中身の幅。`spans` と同じく 1 つの文字のかたまりとして描く）。リンクを押したときの `onLink`・`onTap` との関係・読み上げも `spans` と同じ。
- 書いていない JSON の見た目は変わらない（既定は `plain`）。

### 13.7 Markdown の文字（`markdown`）

チャットの回答やお知らせの本文のように、見出し・箇条書き・コードを含む長い文字をサーバから送るときは `markdown` を使う。`props.text` の Markdown（CommonMark の一部と、取り消し線の `~~`）をコアの `SduiMarkdown.parse` がかたまりの並びにし、レンダラはかたまりを縦に `spacing` あけて並べる。HTML は解釈せず、そのまま文字として描く（HTML を描くなら 13.7.1 節の `html`）。表は `schema/samples/components/markdown.json`（行をかたまりに分ける規則は、Lean の模型 `formal/markdown` が期待値を決めた `markdown-model-random.json` も）。

```json
{ "type": "markdown", "props": { "text": "${item.body}" },
  "onLink": { "type": "openURL", "url": "${link}" } }
```

- 文字はコードポイントで数える。`text` は 20000 コードポイントまで読み、超えた分は読まずに `<props>.text` に報告する（スキーマも `maxLength` で報告する）。日本語・絵文字・結合文字は、記号として扱わずにそのまま文字として通す。全角の空白（U+3000）は、強調の前後の空白として扱う。
- **かたまり**（行ごとに見る。行頭の空白は 3 つまでを読み飛ばす）:
  - コード: 3 つ以上の `` ` `` か `~` の行で始まり、同じ記号が同じ数以上並ぶ行で終わる（閉じが無ければ最後まで）。中身は装飾せずそのまま描く。始まりの行の後ろの最初の語が言語（`language`。描き方には使わない）。`` ` `` の囲みで、後ろに `` ` `` を含む行は囲みでない。
  - 見出し: 行頭の `#` 1〜6 個と、空白か行末。末尾の `#` の並びは取り除く。
  - 区切り線: `-`・`*`・`_` のどれか 1 種類が 3 つ以上だけの行（間の空白は可）。
  - 箇条書き: `-`・`*`・`+`、または 1〜9 桁の数と `.` か `)` の後に、空白か行末。番号付きは最初の番号から数える。印の種類が変わったら別の箇条書き。空行を挟んで同じ種類の項目が続けば、同じ箇条書き。項目の次の行（印の無い行）は、改行を挟んで同じ項目に続ける。入れ子は作らない（すべて 1 段）。
  - 段落: それ以外の行。空行で区切る。段落の中の改行は改行のまま描く（チャットの文に合わせる）。見出し・コード・区切り線・箇条書きの行は段落を終える。
- **文の中**: `\` の後の ASCII の記号はそのまま文字にする。
  - `` `コード` ``（同じ数の `` ` `` で閉じる）は等幅で `codeBackground` の塗り。`**太字**`・`__太字__` は太さ 700、`*斜体*`・`_斜体_` は斜体、`~~取り消し~~` は取り消し線（`~` 1 つは文字）。開きの記号の直後と、閉じの記号の直前が空白なら強調にしない。`_` は前後が英数字なら強調にしない（`snake_case`）。組み合わせは CommonMark の決まり（3 の倍数の決まりを含む）に従う。閉じから開きを探すのは 32 個まで。`[文字](URL)` と `<scheme:...>` はリンク。`[` と `]` の間が 500 コードポイントを超えるものはリンクにしない。リンクの中にはリンクを作らない（`[a [b](c) d](e)` は全体が `e` へのリンクで、中の `[b](c)` と `<scheme:...>` は文字のまま）。1 つの段落・見出し・項目の部分（見た目の変わり目で区切ったもの）は 1000 まで。超えたら 1000 番目から後ろを飾らない 1 つの部分にまとめ、`<props>.text` に 1 回報告する。
- **リンク**: 押すとノードの `onLink` を、一時スコープ `link` に URL の文字列を入れて実行する（13.6 節と同じ。ライブラリは URL として開かない）。`onLink` が無ければ押せない文字として描く。色は `linkColor`（ノードで 1 色）。
- **見た目**: 段落と箇条書きは、ノードの文字の見た目（12 節）。見出しは大きさ 28・22・20・17（レベル 1・2・3・4 以上）、太さ 700（レベル 2 まで）・600 で、読み上げでは見出しとして扱う。箇条書きは項目ごとに印（`•`、番号付きは `3.`）を付け、項目の間は 4、印と文字の間は 6。コードのかたまりは等幅で、ノードの大きさより 2 小さく（下限 1）、`codeBackground` の塗り・角丸 8・内側の余白 12 で、幅いっぱい。区切り線は `divider` の既定と同じ。`maxLines` は使わない。
- CommonMark と違う所（チャットの文に合わせたもの・決まりを小さくしたもの）: 下線の見出し（`a` の次の行の `---`）は作らず、段落と区切り線にする。強調の前後の約物の決まりは使わず、空白だけを見る（`これは**「強調」**です` は太字、`日本_語_` は斜体）。`_` の前後の「英数字」は ASCII だけ。入れ子のリンクは外側を採る。`![画像](u)` は `!` の文字とリンクにする。行末の `\` は改行にせず、文字のまま。タブは字下げ 1 つと数える。行頭の全角の空白は字下げにしない。入れ子の箇条書き・引用・表・画像・HTML は作らない。
- 大きさ: 幅は親の幅いっぱい（`row` の中では、ほかの子を測った残りの幅）、高さは中身の大きさ。`onTap` を書いても枠は押せない（リンクを押すため）。

#### 13.7.1 HTML の文字（`html`）

商品の説明やお知らせのように、サーバが HTML の文字列で持っている文を、書き換えずに描くときは `html` を使う。`props.text` の HTML をコアの `SduiHtml` が `markdown` と同じかたまり・部分の並びにし、同じ見た目（13.7 節の「見た目」「リンク」「大きさ」）で描く。Web の画面は使わない。CSS（`style`・`class`）は、画像の大きさと、表のマスの揃え（`text-align`）のほかは読まず、文字の大きさ・色はノードの文字の見た目（12 節）で決める。表は `schema/samples/components/html.json`。

```json
{ "type": "html", "props": { "text": "${data.item.value.bodyHtml}", "fontSize": 14 },
  "onLink": { "type": "openURL", "url": "${link}" } }
```

- `text` は 50000 コードポイント（タグも数える）まで読み、超えた分は読まずに `<props>.text` に報告する（スキーマも `maxLength` で報告する）。1 つのかたまりの部分は 1000 までで、超えたら 13.7 節と同じくまとめて報告する。壊れた HTML は報告せず、読める所を描く。
- **段落**: `p`・`div`・`section` など段落を切るタグの前後で分ける。空白（スペース・タブ・改行）の並びは 1 つにし、かたまりの頭と終わりの空白は捨てる。`&nbsp;` と全角の空白は文字として残す。`br` は改行で、かたまりの頭と終わりの改行は描かない。文字の無いかたまりは作らない。
- **見出し**: `h1`〜`h6`。箇条書きの項目の最初の見出しは、項目の太字にする。
- **文の中**: `b`・`strong`・`th` は太さ 700、`i`・`em`・`cite`・`dfn`・`var` は斜体、`u`・`ins` は下線、`s`・`strike`・`del` は取り消し線（下線と重なれば取り消し線だけ）、`code`・`kbd`・`samp`・`tt` は等幅で `codeBackground` の塗り。
- **箇条書き**: `ul`・`menu` と `ol`。`ol` の `start` と `li` の `value`（9 桁までの整数）から番号を数える。項目の 2 つ目からの段落は、改行を挟んで同じ項目に続ける。項目の中の箇条書き・コード・画像・区切り線と、その後の段落は、1 段下げた別のかたまりにする。項目に入れずに `ul`・`ol` のすぐ中に書いた箇条書きも 1 段下げる。`ul`・`ol` の外の `li` は `ul` の項目とみなす。
- **字下げ**: `li`・`blockquote`・`dd` の中は 1 段（20）ずつ、書き始めの側を空ける。8 段まで。
- **コード・区切り線**: `pre` は中の空白・改行を残したコードのかたまり（中の飾りは使わない）。`hr` は区切り線。
- **画像**: `img` は、段落を分けて独立したかたまりにし、`image` と同じくアプリの画像のプロバイダで描く（収め方は `fit`、`alt` は読み上げの名前）。枠は、書いた大きさ（`style` の `width`・`height` の px、無ければ属性の `width`・`height`。両方あれば縦横の比に使い、幅 ÷ 高さは 1/20〜20 に収める。そろっていなければ 1.5）だけで決め、読み込んだ絵の大きさでは変えない。幅は、書いた `width` と親の幅の小さいほう（`width` が無ければ親の幅）。`src` が無いか `data:` で、`data-src`（遅れて読み込む画像）があれば、その URL を使う。URL の無い画像は `alt` の文字を描き、1×1・0×0 の画像（計測用）は描かない。リンクの中の画像は、押すと `onLink` を実行する（`alt` が無ければ、読み上げの名前はリンクの URL）。
- **リンク**: `a` の `href`。前後の空白と、中のタブ・改行を外し、`//` で始まる URL には `https:` を足す（`img` の `src` も同じ）。`javascript:`・`vbscript:`・`data:` と、空の `href` はリンクにしない。それ以外の URL（`mailto:`・相対 URL・アプリの scheme を含む）はそのまま `link` に渡すので、開いてよい URL かは `openURL` の決まり（9 節）とアプリが決める。
- **表**: `table` の中の `tr`・`td`・`th` を、行と列のある表に描く。
  - **行の順**: `thead` の行を先頭、`tfoot` の行を末尾に置き、ほか（`tbody`・じかに書いた行）は書いた順。`tr` に入れずに書いた `td`・`th` は 1 行にまとめる。`caption` と、マスの外に書いた文字は、表のすぐ前のかたまりにする。
  - **マスの中身**: 文字だけにし、段落・見出し・箇条書きは改行でつなぐ（見出しは太字、項目は頭に `• `・`1. ` を付ける）。飾りとリンクは表の外と同じ。`th` は見出しのマスで、太さ 700 にして `codeBackground` で塗る。
  - **結合**: `colspan`（1〜12 に収める）と `rowspan`（`0` は `thead`・`tbody`・`tfoot` のその区切りの終わりまで。どれも区切りを越えず、`tbody` が 2 つあれば別の区切り）。先に置いたマスと重なる所までは広げない。どのマスも始まらない行・列は詰める。
  - **揃え**: マスの `style` の `text-align`、無ければ `align`、無ければ `tr` の同じ物（`left`・`start`・`justify` は書き始め、`center`、`right`・`end` は書き終わり）。どれも無ければノードの `textAlign`。縦は中央。
  - **見た目**: マスの内側の余白は横 12・縦 8、マスとマスの間に太さ 1 の線（`table` の `gridLines: all` と同じで、外枠は引かない）。色・幅（`width`・`col`・`bgcolor` など）は読まない。
  - **列の幅**: 親の幅いっぱいに置き、`table` と同じ決め方で分ける。どの列も、中身の幅・96・折り返さない語（`table` と同じ 12 文字までの語）のうち必要なだけの幅を取れないほど列が多いときは、列を中身の幅（240 まで。語がそれより広ければ語の幅）にして、表だけを横にスクロールさせる。上限の無い横の中でも、この幅にする。2 列以上にまたがるマスは、またいだ列の幅の和が中身の幅（240 まで）に足りない分を、またいだ列に等しく足す。2 行以上にまたがるマスの高さも、足りない分をまたいだ行に等しく足す。決め方はコアの `SduiHtmlTableLayout`（表は `schema/samples/table/html-layout.json`）。
  - **読み上げ**: マスを行の順に 1 つずつ読み、`th` は見出しとして読む（Android は行・列の位置とまたぐ数も伝える）。中のリンクは、表の外と同じに選べる。
  - **表にしない形**: 画像・`hr`・`pre`・表のどれかが入ったマスがある、1 列しか無い、13 列以上・501 行以上ある、`role` が `presentation`・`none` の `table`（どれも、並べるために使った表が多い）は、マスの中身を行の順に、ふつうのかたまりとして縦に並べる。中の表は、その表だけで表にするかを決める。
- **動かさないもの**: `script`・`style`・`iframe`・`object`・`svg`・`video`・`audio`・`select`・`textarea` などは中身ごと捨て、`onclick` などの属性は読まない。フォームは中の文字だけを描く。知らないタグと、`sup`・`sub`・`small`・`mark` などここに無いタグも、中の文字だけを描く（`10<sup>6</sup>` は `106`）。コメント・doctype は捨てる。
- **文字参照**: `&#…;`・`&#x…;` と、HTML 4 の名前（252 個）と `&apos;`。`;` の無いもの・知らない名前は文字のまま。
- **閉じていない・重なりの崩れたタグ**: `</b>` などの閉じは、開いている同じタグまでをまとめて閉じる（`<b>a<i>b</b>c</i>` の `c` は飾らない）。対の無い閉じは捨てる（`</p>` だけは段落を切る）。`p` の中に段落を切るタグが来たら `p` を閉じ、中の飾りとリンクはそのまま引き継ぐ（`<p><a href="…"><div>…</div></a></p>` の中もリンク）。`p`・`li`・`dt`・`dd`・`tr`・`td`・`th` の閉じは省ける。マスの中の閉じと、マスの中で開いたタグは、マスの外で開いたタグを閉じない（`</table>`・`</tr>` など表のタグは別）。`<` の後が英字・`/`・`!`・`?` でなければ文字として描く。`>` で閉じる前に文が終わったタグは捨てる。タグの入れ子は 256 段まで読み、それより深いタグは中の文字だけを描く。

### 13.8 スクロールの様子（`scrollState`）

縦にスクロールする `scroll`・`list`・`grid` に `scrollState`（`state` の下のパス。`bind` と同じ書き方で `state.` は書かない）を書くと、スクロールの様子をそのパスに `{"scrolled": bool, "direction": "none" | "up" | "down"}` で書く（`scroll` は `section` も書く。下の箇条）。

- ヘッダーの背景を中身が潜ったら付ける（`background` を `${state.home.scrolled ? '#0B0B0F' : '#0B0B0F00'}` にする）、下へ送ると行を隠して上へ戻すと出す（`visible` を `${state.home.direction != 'down'}` にして `transition` を付ける）、大きい画像を過ぎたらバーに題を出す（`navigation.title` を式にする）のに使う。
- 位置そのもの（毎フレームの値）は書かない。

- 書くのは、自分でスクロールする縦の並びだけ（横の `scroll`・`list`、同じ向きの `scroll` の中でスクロールしないものは書かない）。値が前に書いた値と違うときだけ、そして Store の今の値と違うときだけ書く（`onChange` は無い）。描いたときに今の様子を 1 回書く（先頭なら `{"scrolled": false, "direction": "none"}`。`scroll` は `section` も足す）。
- 位置は、中身の先頭が止まっているときの位置から上へ動いた量（pt / dp）。先頭より下へ引っ張った分は負（先頭とみなす）、末尾を越えて引っ張った分（iOS の跳ね返り）は数えない。中身が枠より短ければいつも先頭。
- `scrolled` は、位置が `scrollThreshold`（pt / dp。0 以上 100000 以下の数。既定 0）と 0.5 の大きい方を越えたとき真。
- `direction` は、位置が 0.5 以下（先頭）なら `none`（隠した行は先頭に戻ればいつも出る）。先頭でなければ、同じ向きに続けて 8 以上動いたら、その向き（中身を下へ送ると `down`、上へ戻すと `up`）にする。今と同じ向きへの動きは数えず、逆の向きへの動きが挟まると数え直す。描き始めに測った位置では向きを決めない（`none` のまま。戻ってきた画面の途中の位置で隠さないように）。
- 判定はコアの `SduiScrollPosition.next`（表は `schema/samples/layout/scroll-state.json`）。読み方は `SduiScrollStateBinding`。`scrollState` が読めない（文字列でない・空）なら `<props>.scrollState` に、`scrollThreshold` が読めないなら `<props>.scrollThreshold` に `invalidProp` を報告する（しきい値は 0。`scrollState` が無くても確かめる）。書けない（途中のパスが配列・値）ときは `<props>.scrollState` に `invalidProp` を報告する。
- iOS は中身の先頭の位置を測る（`scrollTo` で動かしたときも向きが変わる）。
  - Android は子を全部描く `scroll`（13 節の例外）では `ScrollState` の位置、遅延の `scroll`（自分でスクロールする縦の `scroll`）・`list`・`grid` では、先頭の項目が見えている間はその位置（`scroll` は、先頭の高さ 0 の子（`visible` が偽・空の `column`）を飛ばした最初の子を先頭とみなす）、それより先では前と今の両方に見えている項目の動きを足した位置を使う（位置を戻した並び・`scrollTo` で遠くへ飛んだときは、見えている項目の平均の高さから置いた近い値。先頭より先なので `scrolled` の境目の近くでは iOS と違いうる）。
  - `scrollTo` の後の `direction` は決めない。
- 同じパスに 2 つのスクロールが書くときは、後から書いた方が残る（決めない）。スクロールが作り直されたとき（画面を読み直した・`visible` で出し直した）と、`scrollState`・`scrollThreshold` の値が変わったときは、描き始めからやり直す。
- `scroll` は、上端に来ている節の `id` も `section`（文字列か `null`）に書く（`{"scrolled": …, "direction": …, "section": "menu"}`。`list`・`grid` は書かない）。
  - 節は、すぐ中の子のうち `id` を書いた、貼り付かない子（`sticky` の子は節にしない）。
  - 上端の線は、上端（`stickyInset` があればそこ）に貼り付いている（上端が `stickyInset` + 0.5 以下の）`sticky` の子の下端のうち最も下と `stickyInset` の大きい方（無ければ枠の上端。iOS は上の安全領域の下）で、上端が線 + 0.5 以下の節の最後を選ぶ（まだ線まで来ていなければ `null`、`visible` が偽の子は選ばない）。
  - 末尾まで送ったら、最後の節を選ぶ（最後の節が短くて線まで来られないときも、そのタブが選ばれるように）。
  - 貼り付くタブの選んだ見た目を `${state.page.section == 'menu'}` にして、`onTap` の `scrollTo`（`key` に節の `id`）と組み合わせる。
- `scrollTo` で節へ動かし始めたら、着くまで（決めた節が行き先になる・動かし始めた位置から 0.5 を越えて下へ動いて末尾に着く・1.5 秒たつ）`section` に行き先を書く（途中の節を通るたびにタブの選択が揺れないように）。
  - 動かさなかった `scrollTo`（`visible` が偽の子・まだ置かれていない子）は行き先にせず、先頭・末尾への `scrollTo` は前の行き先を外す。
  - 判定はコアの `SduiScrollSpy.section`・`hold`・`resolve`（表は `schema/samples/layout/scroll-spy.json` の `cases`・`holds`）。
  - `id` は Unicode のスカラー値の並びで比べる（`scrollTo` の `key` と同じ）。
  - 遅延の並び（自分でスクロールする縦の `scroll`。子を全部描く例外は 13 節の `scroll`）では、作られている貼り付かない子の最初より前の節を、通り過ぎたとみなす。
  - 節を決め直すのは、位置・中身の高さ・置かれている子が変わったとき（Android の子を全部描く `scroll` は、位置も中身の高さも変わらずに子の位置だけが変わったときは決め直さない）。
- 上に重ねたヘッダー（`stickyInset`）: 縦の `scroll` を `stack` で包み、上に固定のヘッダー（残り時間と節のタブなど）を重ねるときは、`scroll` の `stickyInset` にヘッダーの高さを書く。
  - 貼り付く子は上端ではなく上端から `stickyInset` の所に貼り付き（次の貼り付く子が `stickyInset` + 高さまで来たら押し出される。次の子も `stickyInset` より上へは描かないので、押し出される子はいつも次の子の真上に接し、間は空かない）、`scrollTo` で子へ動かすと `stickyInset`（貼り付く子のかたまりの子なら、さらに見出しの高さ）だけ手前で止まり、`section` の線も `stickyInset` だけ下がる。
  - 並びは変えない（最初の子は今までどおり枠の上端から始まり、`stickyInset` の分の余白は足さない。`to: top` は先頭へ動かす）。
  - `${}` で書けば、ヘッダーが出る・消えるのに合わせて変えられ、変わったら貼り付く位置はその場で動く（動きは付けず、スクロールの位置は変えない）。
  - 自分でスクロールする縦の `scroll` だけで効き、横・スクロールしない `scroll` では無視する。
  - 貼り付く位置の決め方はコアの `SduiScrollSection.stickyShift`・`stickyShifts`（OS の並びは上端に貼り付けるので、描く位置をこの長さだけ下げる。レンダラは置かれた子の枠を測って渡すだけ。表は `schema/samples/layout/sticky.json` の `shifts`・`layouts`）。値が変われば `section` も決め直す。

### 13.9 スクロールに合わせた見た目（`scrollEffect`）

自分でスクロールする縦の `scroll` のすぐ中の子に `scrollEffect` を書くと、スクロールの位置に合わせて、その子の見た目を毎フレーム変える。上の大きな画像を、下へ引っ張ると伸ばし（引き伸ばし）、上へ送るとゆっくり動かして（視差）薄れさせる見出しに使う。位置は `state` に書かず、レンダラの中で見た目だけを変える（画面は描き直さない。並びも変えないので、周りの子は動かない）。

| キー | 意味 |
| --- | --- |
| `stretch` | bool。中身を先頭より手前へ引っ張って空いた分だけ、子を下の辺の中央を中心に縦横同じ倍率で大きくし、上の辺を空いた所の上端まで届かせる。効くのは見えている子（`visible` が偽でない子）のうち最初の子だけ。省略時は `false` |
| `parallax` | 0〜1 の数。中身が子の上端を越えて上へ送られた長さに掛けて、子を下へずらす（0.5 なら子は中身の半分の速さで動く）。省略時は 0 |
| `fade` | bool。中身が子の上端を越えて上へ送られた長さに合わせ、子の高さの分で透明にしていく。省略時は `false` |

- 決め方: `s` = 中身が子の上端を越えて上へ送られた長さ（スクロールの量 − 中身の中での子の上端。負なら 0、子の高さで頭打ち）、`d` = 先頭より手前へ引っ張って中身が下へずれて見えている長さ（`stretch` のときだけ。負・有限でなければ 0）、`h` = 子の高さとして、倍率は `(h + d) / h`、下へのずれは `s × parallax`、不透明度は `fade` なら `1 − s / h`（でなければ 1）。
  - 拡大は子の下の辺の中央を中心にし、ずらしはその後に掛ける。`h` が 0 以下・有限でないときは何も変えない。`s` が数でない（NaN）ときは 0。
  - 共有の表 `schema/samples/scroll-effect/transform.json`。
- スクロールの量は 13.8 節の位置と同じ（中身が止まっているときの位置からの距離。上の安全領域・重ねたバーの分は数えない）。中身の中での子の上端も、中身の先頭（`scroll` の `padding` の内側）から測る。
- 引っ張ったときの中身のずれ方（指の動きに対する重さ）は OS の標準に任せる。iOS は跳ね返りで中身が下へずれ、Android は端で中身を伸ばす OS の効果の代わりに、中身を下へずらす（`stretch` を書いた子のある `scroll` だけ）。`onRefresh`（14.1 節）を書いた `scroll` では、引き伸ばしは効かない（`d` はいつも 0。視差・薄れは効く）。
- 子が後ろの子と重なるときは、後ろの子が上に描かれる（並びの順のまま）。子がはみ出した所は `scroll` の枠で切る。
- 端末の「視差効果を減らす」（Android は「アニメーションを削除」）が入っているときは、何も変えない。スクショのテストは先頭の位置で撮るので、何も変えない形になる。
- 効くのは自分でスクロールする縦の `scroll` のすぐ中だけで、ほかの場所（`column`・横の `scroll`・同じ向きの `scroll` の中でスクロールしない `scroll`・`list` の行など）では、書いても何もしない（報告もしない。`sticky` と同じ）。`sticky` を書いた子（値が偽でも）にも効かせない。
- 部品を使うノードに書くと、中身のルートに書いたものの代わりに使う（`transition` と同じ）。使う側に書いた何も変えない形・`null`・読めない値は、書かないのと同じで、中身のルートのものを使う。
- 読めない値: オブジェクトでなければ `<ノード>.scrollEffect` に、`stretch`・`fade` が bool でない・`parallax` が数でないときは `<ノード>.scrollEffect.<キー>` に `invalidNode` を報告して、その値を既定値にする。`parallax` が 0〜1 の外なら報告して 0〜1 に収める。キーごとの `null` は書かないのと同じ。知らないキーは読まない（報告しない）。何も変えない形（`stretch`・`fade` が偽で `parallax` が 0）は、書かないのと同じ。

## 14. 繰り返しと読み込み状態

### 14.1 `list` と `grid`

`items` の要素ごとに、スロット `template` のノードを描く。`template` の中では、ローカルの `item`（要素の値）と `index`（0 からの添字）を式で参照できる。`items` が空のときはスロット `empty`（無ければ何も描かない）。見えている項目だけを描く（遅延描画）。`template` が無ければ、パースのときに `<ノード>.template` に `invalidNode` を報告する（ノードは読み、項目は何も描かない）。表は `schema/samples/components/collections.json`。

| `type` | `props` | 既定 |
| --- | --- | --- |
| `list` | `items`: 配列、`key`: 要素の中のパス（`id`、`sku.code`）、`axis`: `vertical` / `horizontal`、`spacing`: 長さ、`endThreshold`: 1〜100 の整数（`onEndReached`）、`startThreshold`: 1〜100 の整数（`onStartReached`）、`section`: 要素の中のパス（見出しで区切る）、`scrollState`・`scrollThreshold`: スクロールの様子を `state` に書く（縦だけ。13.8 節）、`anchor`: `top` / `bottom`（並べ始める端。縦だけ）、`reorder`: `{bind, locale}`（行を指で並べ替える。縦だけ） | `[]`・なし・`vertical`・`0`・`5`・`5`・なし・書かない・`0`・`top`・なし |
| `grid` | `items`・`key`: `list` と同じ、`columns`: 1〜12 の整数、`minColumnWidth`: 1 以上の長さ（列の数を幅から決める）、`spacing`: 長さ（縦横とも）、`endThreshold`・`startThreshold`・`scrollState`・`scrollThreshold`: `list` と同じ。縦にスクロールする | `[]`・なし・`2`・なし・`0`・`5`・`5`・書かない・`0` |

- `items` が `null`・無いときは項目なし（報告しない）。配列でなければ `invalidProp` を報告して項目なし。
- 項目は 10000 個まで。超えた分は描かずに `props.items` に報告する。
- 項目の**キー**は、項目が並び替わったときに描画の状態（入力中の文字・スクロール位置など）を引き継ぐために使う。
  - `key` のパスで引いた値が文字列なら `k:<文字列>`、数値なら `k:<4 節の表現>`。
  - `key` が無いときは `i:<添字>`。
  - 引けない（無い・`null`・bool・配列・オブジェクト）か、前の項目と同じキーなら `i:<添字>` にし、`props.key` に報告する。「引けない」と「重なった」はそれぞれ 1 回だけ（両方あれば 2 件。項目ごとには報告しない）。数値の `1` と文字列の `"1"`、`-0` と `0` は同じキー。キーは正規化せずに比べる。どんな `items` でもキーが重ならないことは Lean の模型 `formal/lists` で証明し、模型が決めた表を `schema/samples/components/list-keys-model-random.json` に置く。
  - `key` が文字列でない・パスとして読めない（空、`a..b`）ときは `invalidProp` を報告して、`key` が無いものとして扱う。
- 描画の ID にはキーを Unicode スカラー（コードポイント）の並びとして使う。Swift の `String` の `==`（正規等価）で比べない（`SduiListEntry.id`）。
- 項目の解釈は項目の数に比例する手間がかかる。アダプタは `items`・`key` の評価結果が変わらない間は結果を使い回す（コアの `SduiListEntryCache`。ノードの場所と、囲む `list` の項目のキーごとに前の 1 つを覚え、`items`・`key`・`props` の場所が前と同じなら前の項目を返して、前と同じ報告を流し直す）。
  - 「同じ」は値で比べる。数値はビットの並び（`-0` と `0` は別）、文字列は正規化せずそのまま（NFC と NFD は別）。
  - 覚える場所が 1000 を、覚えた項目の合計が 100000（`list` の項目の上限の 10 倍）を超えたら、覚えたものをすべて捨てる（入れ子の `list` で、サーバの JSON 次第でメモリが膨らまないように）。
  - 使い回すのは `list`・`grid`・`pager`・`swipeCards` と、`template` を書いた `row`・`column` のノードだけ（ほかのノードには場所を作らない）。
- 描き方: `list` も `grid` も自分でスクロールする（`axis` の向き。`grid` は縦）。
  - 項目は `vertical` の `list` では先頭（左。右から左の言語では右）に、`horizontal` では上に揃え、`grid` のセルは左上に揃える。大きさは親に従う。
  - `padding` は、スクロールする範囲の内側（項目の並びの外側）に付ける。
  - 止まっているときの見た目はほかのノードの `padding` と同じで、スクロールすると項目は `padding` の上を通って枠の端まで動く（画面の端から余白を空けて並べ、スクロールすると端まで見える横の一覧など。iOS は `ScrollView` の中身の余白、Android は `contentPadding`）。
  - 背景・枠線・角丸は `padding` を含む枠に付く。`empty` を描くときは、その周りに付ける。
  - 項目が無く `empty` を描くときは、`column` / `row` の残りを分け合わず `empty` の大きさを取る。
  - ただし、自分の主軸（`column` の中なら `height`、`row` の中なら `width`。`pager` も同じ）が `fill` のとき、または主軸の大きさが無く `empty` の主軸が `fill` のとき（`visible` が偽の `empty`・`panel` の `empty` は数えない）は、項目があるときと同じく残りを分け合い、`empty` をその枠の左上に置く。
  - 縦の `scroll` の中には、横の `list` を置ける（縦に流れる画面の中の、横に流れるカードの棚）。
  - 高さを書かなければ、描いた項目の高さの最大に `padding` を足した高さになり、幅は親に従う（`scroll` の幅）。
  - 横には自分でスクロールし、見えている所の項目だけを描く。
  - まだ描いていない項目の高さは数えないので、項目の高さはそろえておく（高さの違う項目を並べたときの高さは決めない）。
  - 縦の `scroll` の中には、縦の `list`・`grid` も置ける（縦に流れるホームの中の、2 列のランキングなど）。
  - 自分ではスクロールせず（外の `scroll` が動く）、項目を全部描いて中身の高さになる（`scroll` の中の `scroll` と同じ。見えていない項目も作り、`onAppear` は開いたときに全部走る）。
  - `grid` は `columns` ずつ横に並べ、列の幅は等分する（最後の行が欠けても列の幅は同じ）。
    - `minColumnWidth` を書くと、列の数を `grid` の幅（`padding` を除く）から決める（`columns` は使わない）。決め方は 13 節「折り返しの並び」の `minColumnWidth` と同じで、項目の数では減らさない（少ない項目でも升は空けておく。CSS の `repeat(auto-fill, minmax(160px, 1fr))`）。端末の向き・分割の幅が変わると列の数も変わる。
    - 横の幅が決まらない所（横の `scroll` の中など）では、`columns` の数で並べる。`minColumnWidth` を知らない古いライブラリも `columns` で並べるので、両方書いておくと、古いアプリでは決まった列の数になる。
  - 項目が多いと開くのが重くなるので、件数の決まった少ない並び（目安は数十件まで）に使い、長い一覧は画面の主の `list`・`grid` にする。このとき `scrollTo`・`onRefresh`・`scrollState`・`anchor`・先頭に戻す動きは効かない（外の `scroll` に書く）。
  - 横の `scroll` の中の `list`・`grid` は、幅が決まらないので置かない（置いたときの描き方は決めない）。

- 頭と末尾（スロット `header`・`footer`）: `list`・`grid` に 1 つずつ書ける。
  - `header` は先頭の項目の前、`footer` は最後の項目の後に置き、項目と一緒にスクロールする（並びが自分でスクロールしないときも同じ所に置く）。
  - 項目との間は項目どうしの間隔（`spacing`）と同じで、ノードの `padding` の内側に置く。`grid` では全部の列にまたがる（升を取らない）。横の `list` では先頭（左）と末尾（右）に置く。
  - 項目の一時スコープ（`item`・`index`）は持たず、並びの外と同じスコープで描く。
  - 項目が無いときは、`empty` の上に `header`、下に `footer` を並べて描く（絞り込み・並べ替えの行が、項目が無くなっても消えないように。どちらも無ければ今までどおり `empty` だけ）。
  - `scrollTo` の `top` は `header` を含む先頭へ、`bottom` は `footer` を含む末尾へ動かす（`key` は項目の位置）。
  - 続きを読んでいる間の印は、`footer` に `visible: "${data.<名前>.loadingMore}"` を書いて作る。
  - 区切った縦の `list`（`section`）でも、`header` は最初の見出しの前、`footer` は最後の項目の後に置き、貼り付かない。
  - 隠れている（`visible` が偽の）`header`・`footer` は場所も間隔も取らない。
  - 項目が 0 件になる・0 件から並ぶときは、`header`・`footer` を描き直す（中の入力欄のフォーカスなど、描いているものの状態は保たない。値は `state` にあるので残る）。
  - 下から並べる `list`（`anchor: bottom`）で下端に付けたままにするのは末尾の項目までで、`footer` の高さが変わっても付け直さない。
  - `onStartReached` のある縦の `list`・`grid` で前に項目を足すとき、`header` が見えていても、`header` の次に見えていた項目の位置を保つ（`header` と足した項目は上の枠の外へ出る。古い履歴を読む印を `header` に置く形）。
  - `grid` は見えている先頭の行のうち並びのいちばん前の項目の位置を保ち、足した数が `columns` の倍数でなければ列の割り付けがずれて、その行に前の項目が入る。

- 見出しで区切る（`section`）: 縦の `list` に `section`（要素の中のパス。`date` など）とスロット `sectionHeader` を書くと、続く項目で `section` の値が同じ間を 1 つのかたまりにし、かたまりの先頭の項目の `item`・`index` で `sectionHeader` を描く。
  - 見出しはスクロールしても上端に貼り付き、次のかたまりの見出しに押し出される（日付ごとの履歴・五十音の連絡先など。iOS は `LazyVStack` の `pinnedViews: .sectionHeaders`、Android は `LazyColumn` の `stickyHeader`）。
  - 区切りはコアの `SduiListSection.sections`、表は `schema/samples/lists/sections.json`。
  - 値は文字列か数値（4 節の表現にした文字列。`1` と `"1"` は同じ）。正規化せずに比べる（NFC と NFD は別）。無い・`null`・bool・配列・オブジェクトの項目は「値なし」のかたまりにし、見出しを描かない（報告しない）。空文字列は値として扱う。
  - 並びは変えない。離れた所に同じ値があっても、まとめずに別のかたまりにする（並べ替えはサーバが決める）。
  - `section` が文字列でない・パスとして読めないときは `invalidProp` を報告して、区切らない（横の `list` でも報告する）。横の `list` では区切らない。`grid`・`pager` は `section` を読まない（スキーマにも無い）。`sectionHeader` が無ければ区切らずに並べる。
  - 同じ向きの `scroll` の中に置いた `list`（自分でスクロールしない）では、見出しを貼り付けず、かたまりの行の前に並べて描く（両 OS とも）。
  - 見出しの背景は透明なので、貼り付いた見出しの下を項目が通って見える。見出しのノードに `background` を書く。項目の間隔（`spacing`）は見出しと項目の間にも入る。
  - 見出しは項目とは別に描く（見出しの項目は、かたまりの最初の行としても `template` で描く）。`scrollTo` の `key` は項目を指し、項目を並びの上端に合わせる（貼り付いた見出しがその項目に重なる）。`to: top` は最初の見出しを含む並びの先頭へ動かす。
- 行を指で並べ替える（`reorder`）: 縦の `list` に `"reorder": {"bind": "blocks"}` を書くと、行を長押しして動かせる（0.3.0 から）。`bind` は `state` の下のパスで、`items` と同じ配列を指す（`"items": "${state.blocks}"`）。
  - 長押し（長さは OS のもの）で行をつかむと、指に付いて動き、ほかの行が場所を空ける。つかんだ後は、行の `onTap`・`onLongPress` も一覧のスクロールも動かない。つかむ前に動かせば、いつもどおりスクロールする。
  - 離すと、行を動かした新しい配列を `bind` に 1 回書き、その後で `onReorder` を 1 回実行する。`onReorder` では、動かした項目を `item`、新しい番号を `index`、書いた後の配列を `state` から読める。動かしている間は何も書かない。元の場所で離したら、何も書かず `onReorder` も実行しない。サーバへ保存するときは `onReorder` に `request` を書く。
  - 置く場所は、下へは動かしている行の下の端が次の行の真ん中に届いたとき、上へは上の端が前の行の真ん中を過ぎたときに替わる。見えている範囲の端（60。高さの 4 分の 1 まで）に近づけると、近いほど速く一覧が流れる（最大 900 毎秒）。つかんだ所からその端へ向けて動かすまでは流れない。
  - つかんだときに `bind` の配列が `items` と同じでない（絞り込んだ・並べ替えた結果、`data` の値、10000 個を超えて切った並び）なら、`<props>.reorder.bind` に `invalidProp` を報告してつかませない。`data` の配列を並べ替えるには、先に `state` に写す。
  - 動かしている間に `items` が替わったら取り消し、届いた並びで描く。
  - `bind` に書けないときは、入力部品（13.1 節）と同じく `<props>.reorder.bind` に報告して元の並びに戻し、`onReorder` は実行しない。
  - 読み上げでは、行を 1 つの要素にまとめ、行の操作の一覧に「上へ」「下へ」を出す（端の行には、動かせる向きだけ）。選ぶと 1 つ動かして `bind` に書き、`onReorder` を実行する。言葉の言語は `locale`（5.4 節の言語の表記。既定 `en`）。
  - `swipeActions` と一緒に使える。行の `onLongPress` とは重なるので、一緒には書かない（どちらが走るか決めない）。
  - `key` を書く。無いと、動かした後に行の状態（入力中の文字など）が項目に付いていかない。
  - 効くのは、見出しで区切らず（`section`）自分でスクロールする縦の `list` だけ。横の `list`・同じ向きの `scroll` の中の `list` では何もしない（`reorder` の書き方の誤りは報告する）。`grid` には無い。macOS では指で動かせず、読み上げの操作だけが使える。
  - `reorder` がオブジェクトでない・`bind` が無いか読めないときは `invalidProp` を報告して、並べ替えられない `list` にする。0.2 までのライブラリは `reorder` を知らないので、並べ替えられない `list` になる。
  - 判定はコアの `SduiListReorder`、表は `schema/samples/lists/reorder.json`。
- 末尾に近づいたとき（`onEndReached`）: `list`・`grid` に `onEndReached` のアクション列を書くと、末尾から `endThreshold` 個（`props`。1〜100 の整数、既定 5）のどれかが描かれたときに実行する（ふつうは `{"type": "loadMore", "source": "…"}`。11.2 節）。判定はコアの `SduiEndReachedGate`、表は `schema/samples/lists/end-reached.json`。
  - 実行するのは、末尾の範囲の項目が描かれ、前に実行したときから項目の数が変わったか、末尾の範囲にほかに描かれている項目が無かった（範囲に入り直した）とき。末尾の範囲の中でスクロールしても、項目の数が変わるまでは繰り返さない。読み直して同じ数になっても、末尾の範囲から出てもう一度入れば実行する。
  - 「描かれた」は遅延描画で項目が作られたこと（iOS は `onAppear`・`onDisappear`、Android はコンポジションに入った・出た）。画面に出る少し前に作られることがある。項目が少なく全部描かれているときは、最初の描画で実行する。項目の数が変わったら、レンダラは描かれている項目を描かれ直したものとして伝える（続きを足しても末尾の範囲がまだ見えていれば、続けて読む）。
  - 遅延描画でない並び（`scroll` の中で `list` を縦に並べたときなど）では、項目がどれも最初に描かれるので、続きが届くたびに読み、`hasMore` が偽になるか上限まで読み続ける。長い一覧は遅延描画で置く。
  - `endThreshold` が 1〜100 の整数でなければ `<props>.endThreshold` に `invalidProp` を報告して 5 にする。
  - 連打の扱いはほかのイベントと同じ（10 節。既定の `drop` なら、前の列の実行中に来た分は捨てる）。捨てたときは実行しなかったことにして、前の列が終わったときに末尾の範囲がまだ描かれていれば、もう一度実行する（画面に収まる短い一覧で、続きを読み損ねないため）。`debounceMs` があって期限が来たときに捨てた分も同じ（コアの `SduiEventGate.droppedLast` で見分ける）。続きの取得中の `loadMore` は、データソースの側でも新しく読まない。
- 先頭に近づいたとき（`onStartReached`）: `onEndReached` と同じ決まりを、先頭から `startThreshold` 個（`props`。1〜100 の整数、既定 5。読めなければ `<props>.startThreshold` に `invalidProp` を報告して 5）で見る。
  - チャットの古いページを上に足す一覧（データソースの `paging.direction` を `prepend` にする。11.2 節）で `{"type": "loadMore", "source": "…"}` を書く。
  - 判定は同じ `SduiEndReachedGate`（`edge` が先頭）、表は同じ `end-reached.json` の `edge: start` の行。
  - `onStartReached` を持ち自分で縦にスクロールする `list`・`grid` は、前に項目が入っても（消えても）、見えている先頭の項目を同じ位置に保つ（読み足した古いページで見ていた所がずれない。Compose の Lazy の並びはキーで保ち、SwiftUI は見えている先頭の項目と枠の上端からの距離を覚えて戻す）。
  - 後ろに足したときと、見えている先頭の項目が消えたときは、スクロールの位置をそのままにする。
  - `onStartReached` の無い並び（横の `list`、`grid` も）は、先頭にいる間に前に項目が入った（並べ替えで先頭が替わった）ら、先頭に留めて入った項目を見せる（先頭にいなければ位置をそのままにする）。
  - 下から並べる並び（`anchor: "bottom"`）が下端に付いている間は、下端に付けたままにする。
  - 前に項目を足すと、描かれている項目の添字がずれる。判定は末尾から数え直した添字で覚えるので、足した後も描かれている項目の覚えはずれず、足した後に先頭の範囲がまだ描かれていれば（短い一覧）続けて読む。
  - 上から並べる一覧でも書けるが、開いたときは先頭が描かれているので、最初の描画で実行する。
- 下から並べる（`anchor: "bottom"`。チャット・コメント欄）: 縦の `list` に `anchor: "bottom"` を書くと、下端から見せ、下端にいる間は下端に付いたままにする。下端に付いたままにするかは、コアの `SduiBottomAnchor` が決める。表は `schema/samples/lists/bottom-anchor.json`。
  - 下端から 24 pt / dp 以内なら下端にいる（中身が見える高さより短いときも）。大きさのどれかが数でなければ、前に分かった値のまま。
  - レンダラは、ユーザーのスクロールの位置、指で触り始めた・離したこと、項目・大きさの変化を渡し、返る動きどおりに動かす。下端にいたかは、変わる前に分かっていた位置で決める。大きさの変化として渡すのは、項目の数・末尾の項目・見える高さ（キーボード）・末尾の項目の高さの変化だけ（中身の長さの見積もり直し・末尾の項目が枠の外へ出ただけでは渡さない）。ユーザーのスクロールの途中では、位置を大きさの変化より先に渡す。
  - 初めて項目が並んだら下端から見せる（アニメーションなし。空になったあとにまた並んだときも）。下端にいたなら、末尾の項目が替わったら（足した・消した）アニメーションで下端へ、同じ項目のまま中身が伸びた・見える高さが縮んだ（キーボード）ら、アニメーションなしで下端に付けたままにする（アニメーションで下端へ向かっている間に伸びた分は、動き終わってから 1 回だけ合わせる）。触っている間と、上へ読み返している間は動かさない。項目のキーはコードポイントの並びで比べる。
  - 画面を回した・状態から作り直した（Android の構成の変化・プロセスの作り直し）ときは、初めて並んだときと同じく下端から見せる（アニメーションなし。下端に付けたままにするかの判定は、そこからやり直す）。意図した動き。
  - iOS 16・17 は、指で触っているかが分からない。触っている間に項目が来ても、下端にいれば下端へ動かす（iOS 18 以降と Android は動かさない）。また、初めて開いたとき 1 フレームだけ上端が見えることがある（iOS 18 以降は最初のフレームから下端）。
  - 項目が見える高さより少ないときは、上から詰めて並べる（`top` と同じ。下に寄せない）。
  - キーボードは画面の側で避ける（見える高さが縮む）。一覧の中では余白を足さない。
  - プログラムの動き（`scrollTo`（9 節）、iOS のステータスバーのタップ）の途中の位置は渡さず、その間は下端に付けに行かない。動き終わったら、止まった位置を 1 回だけ渡す。下端への `scrollTo` のあとは下端に付けたままにし、先頭・項目への `scrollTo` のあとは（止まった位置が下端でなければ）付けるのをやめる。古いページを上に足したとき見ている位置を保つことは、まだしない。
  - 同じ向き（縦）の `scroll` の中の `list` は自分でスクロールしないので、`anchor` は効かない（上から並べる。報告はしない）。
  - `anchor` が `top`・`bottom` でなければ `<props>.anchor` に `invalidProp` を報告して `top` にする。横の `list` では、正しい値（`top`・`bottom`）は報告せずに `top` として扱い、正しくない値は報告して `top` にする。
- 別の並びに替わったときの位置: 自分でスクロールする `list`・`grid` は、読む画面の `data` のデータソース（`items` などの式が読む名前。2.2 節の決め方）の 1 ページ目が、前に出していた値と違う `request`（評価した値）の結果に替わったら、先頭に戻す（並べ替え・絞り込みを変えて取り直したとき、前の位置のままだと新しい並びの先頭が隠れる）。
  - 同じ `request` の取り直し（`reload`・引っ張って更新・`refreshInterval`・`append` の流し込み）、続きのページ、最初の値では位置を変えない。
  - 下から並べる `list`（`anchor: bottom`）と、同じ向きの `scroll` の中の並び（外の `scroll` が動く）は戻さない。ノードの `data` のデータソースは見ない。
  - 判定はコアの `SduiDataSources.onReplaced`。
- スクロールの位置（`scrollTo`）: `list`・`grid` に `id` を書くと、`scrollTo` アクション（9 節）で先頭・末尾・項目のキー（`key` で引けた項目だけ）へ動かせる。チャットの「いちばん下へ」・タブをもう一度押したときの「先頭へ」などに使う。
- 引っ張って更新（`onRefresh`）: 縦にスクロールする `list`・`grid`・`scroll` に `onRefresh` のアクション列を書くと、先頭から下へ引っ張って列を実行できる（iOS は標準の `refreshable`。Android は上から丸いインジケータが下りてくる Material 3 と同じ動きを、レンダラが Material に依存しないよう foundation で組む）。書かなければ引っ張れない。
  - 回転するインジケータは、列を受けたゲート（10 節。`concurrency`・`debounceMs` はほかのイベントと同じに効く）が空くまで出し続ける。空くとは、実行中の列も debounce で待っているイベントも無いこと（コアの `SduiEventGate.isBusy` が偽）。`reload` を書けば、その取得が終わるまで出る。列が失敗しても、終わればインジケータを消すだけ（見せ方は `onFailure`・`toast` で JSON に書く）。
  - インジケータが出ている間にもう一度引っ張っても、新しく始めない。
  - 横の `list`・`scroll` に書いたら無視し、`<ノード>.onRefresh` に `invalidNode` を報告する。
  - 自分でスクロールしないとき（同じ向きの `scroll` の中に置いた `scroll`）と、項目が無く `empty` を描いているときは引っ張れない（`empty` に更新のボタンを置く）。
  - 画面が閉じたら待つのをやめる（列はほかのイベントと同じく画面の寿命で取り消す）。
  - 中に入れた縦のスクロール（`onRefresh` の無い入れ子の `list`・`scroll`、カスタムコンポーネントの中のスクロール）を先頭で引いても、外側の `onRefresh` が動く（iOS は `refreshable` が子孫に引き継がれ、Android は入れ子のスクロールの余りを外側が受ける）。入れ子のほうに `onRefresh` を書けば、そちらが先に受ける。

- 行を払うと出すボタン（`swipeActions`）: 縦の `list` の `template` のルート（行）に `swipeActions` を書くと、行を横に払ったときに行の端からボタンが出る（メールの「アーカイブ」「削除」など。行をずらして、下に並べたボタンを見せる。iOS は行の高さいっぱいの灰色（`destructive` は赤）の面に白の文字、Android は Material の secondary（`destructive` は error）の色の面）。
  - `{leading, trailing, fullSwipe}` のオブジェクトで、`leading` は行の始まりの側（左から右の言語では左。右から左の言語では右）、`trailing` は終わりの側から出すボタンの配列。
  - ボタンは `menu` の項目（13 節）と同じ `{label, icon, role, onTap}` で、読み方・報告も同じ（`label` は描くたびに評価し、`item`・`index` を読める。`role: destructive` は赤く描く）。行の端に近い方から JSON の順に並べる。
  - 押すと行を閉じて `onTap` を走らせる（ゲートのキー・報告の場所は行の `swipeActions.leading.<i>.onTap`・`swipeActions.trailing.<i>.onTap`。`<i>` は読めないボタンを読み飛ばして詰めた後の番号）。
  - `fullSwipe` が `true` なら、端まで払い切るとその側の先頭のボタンを押したのと同じにする（既定は `false`）。
  - ライブラリは行を消さない（消すのはアクションでデータを変えた結果）。
  - 読み上げでは、払う代わりに行の操作の一覧（iOS のカスタムアクション、Android の `customActions`）からボタンを選べる。
  - 効くのは縦の `list` の `template` のルートだけ。ほかの所（`grid`・横の `list`・`scroll` の子・`sectionHeader` など）では、書いても何もしない（`sticky` と同じく報告しない）。行を部品にしたときは、部品を使うノード（1.6 節）に書き、`visible`・`sticky` と同じく使う側のスコープ（`item`・`index`）で評価する。部品の中身のルートには書けない（報告して読まない）。
  - 払う動き（`SduiSwipeGesture`。表は `schema/samples/lists/swipe.json`）: 横に動き始めた指だけが行を払う（縦に動き始めた指はスクロールする）。
    - ずれは pt / dp で、ボタン 1 つの幅は 74。ボタンの無い側には動かない。
    - `fullSwipe` でなければ、その側のボタン全部の幅（74 × 個数）を越えて引いた分は 1/4 だけ動く。`fullSwipe` なら行の幅まで指に付いて動く。
    - 出した幅はその側のボタンで等分し、`fullSwipe` でボタン全部の幅を越えたら先頭のボタンが残りを取る（`buttonWidths`）。
    - 指を離したとき、`fullSwipe` で行の幅の 60% 以上ずれていれば払い切り（すぐに先頭のボタンを押したのと同じにし、行の幅まで動かし終えてから閉じる）、開く向きに 300 pt / dp 毎秒以上の速さなら開き、閉じる向きにそれ以上なら閉じ、それ以外はその側のボタン全部の幅の半分以上ずれていれば開く（ちょうど半分は開く）。
    - 開くとその側のボタン全部の幅だけずれて止まる（行より広くても縮めない）。
    - 落ち着く先へは 0.25 秒（`settleMillis`。easeOut）で動かす。
    - 開くのは一覧で 1 行だけで、別の行を払い始めると前の行は閉じる。
    - 開いている行は、行を押すと閉じるだけで行の `onTap` は走らない（スクロールでは閉じない）。
    - 読み上げでは行を 1 つの要素にまとめ、その操作の一覧から選ぶと行を閉じてからボタンを押したのと同じにする。
  - オブジェクトでなければ `<ノード>.swipeActions`、`leading`・`trailing` が配列でなければその場所、`fullSwipe` が bool でなければ `<ノード>.swipeActions.fullSwipe` に `invalidNode` を報告する（読めないボタンは読み飛ばし、`fullSwipe` は `false`）。ほかのキーは読まない（報告しない）。ボタンが 1 つも無い・`null` は書かないのと同じ。表は `schema/samples/parse/documents.json`。

### 14.3 `pager`

`items` の要素ごとに、スロット `template` のノードを 1 ページとして描き、横にめくる（カルーセル・ページャ）。`items`・`key`・`template`・`empty`・項目のキー・項目の上限は `list` と同じ（14.1 節）。表は `schema/samples/components/collections.json`（`props` の読み方）と `schema/samples/inputs/values.json`（今のページの決め方 `page` と、めくって止まったページを書くか `settle`。Lean の模型 `formal/pages` が期待値を決めた表は `pager-model-random.json`）。

| `props` | 意味 | 既定 |
| --- | --- | --- |
| `bind` | 今のページ（0 から）を読み書きする `state` の下のパス（13.1 節と同じ書き方）。書かなくてよい（`null` も報告しない）。読めないパスは `invalidProp` | なし（ページはレンダラの中だけで持つ） |
| `showsIndicator` | ページの印（点）を出すか | `true` |
| `indicatorColor` / `indicatorActiveColor` | 点の色（今でないページ / 今のページ） | `#C8C8C8` / `#5F6368` |

- 今のページ: `bind` の値が `null`（未設定）なら 0。整数なら 0〜（項目の数 − 1）に収める（報告しない。項目が減っても描けるように）。整数でない値（小数・文字列・bool・配列・オブジェクト）は `<props>.bind` に `invalidProp` を報告して 0。項目が無ければ 0。
- めくって止まったページが今のページと違えば、その番号（数値）を `bind` に書き、その後で `onChange` を実行する（13.1 節の入力と同じ）。`bind` が無ければ書かず、`onChange` も実行しない（めくったページはレンダラが持ち、別の画面・別のタブ・一覧の外から戻っても保つ）。ほかのアクションの `setState` などで値が変わったら、そのページへ動かす（このときは `onChange` を実行しない）。収めたページ（値が範囲外）は、めくらない限り書き戻さない。書いた後（`onChange` の後）の値のページが止まったページと違えば（`onChange` が値を戻したときなど）、そのページへ動かす。
- 描き方: 親に従う大きさ（`list` と同じく、`column` / `row` の中では主軸の残りを分け合い、交差する向きはいっぱい）を 1 ページの大きさにし、ページの中身は左上に置く。ページの間に隙間は置かない。点は直径 8、間隔 8 で、下の中央に下から 8 離して重ね、今のページ（動いている間は行き先のページ）を `indicatorActiveColor` にする。ページが 1 つ以下なら点を出さない。点は読み上げない。
- 高さを幅との比で決める: `column`・`scroll` の中で、`height` を書かずに `aspectRatio` を書けば、`image` と同じく、幅（`width` が無ければ親の幅いっぱい）と比で高さを決める（枠の決め方は 13 節の `aspectRatio` の枠と同じ。`column` の残りの高さに収まらなければ、比を保って幅も縮める）。`column` の残りは分け合わない。
  - 端末の幅で高さが変わるバナーのカルーセルに使う。`row` の中では今までどおり横の残りを分け合い、その幅と比で高さを決める。
  - 項目が無いときの `empty` も同じ大きさの枠に置く（`empty` も無ければ場所を取らない）。
  - `height: fill` と一緒に書いたときは、残りを分け合ってから、その中に比で収める。
- 縦の `scroll` の中に置くときは、`height` を数で決めるか、`aspectRatio` で決める（ページの高さが決まり、横にめくる指は pager が、縦に動かす指は外の `scroll` が受ける。見本の `catalog-pager`、HTML の取り込みが写すカルーセル）。どちらも書かない（`height` が `fill` のものも）pager は `scroll` の中には置かない（大きさが決まらない。置いたときの描き方は決めない）。macOS ではめくれず、今のページだけを描く。

### 14.4 `swipeCards`

`items` の要素ごとに、スロット `template` のノードを 1 枚のカードとして重ねて描き、いちばん上のカードを指で左右に払って 1 枚ずつ選ぶ（出会い系・おすすめの「あり / なし」で選ぶカードなど）。

- `items`・`key`・`template`・項目のキー・項目の上限は `list` と同じ（14.1 節）。
- 表は `schema/samples/components/collections.json`（`props` の読み方）と `schema/samples/swipe/deck.json`（指の動きから決めること。番号と払い切ったかの判定は Lean の模型 `formal/pages` が決めた `deck-model-random.json` も。コアの `SduiSwipeDeck`）。

| `props` | 意味 | 既定 |
| --- | --- | --- |
| `bind` | いちばん上のカードの番号（0 から。払い終えた枚数）を読み書きする `state` の下のパス（13.1 節と同じ書き方）。書かなくてよい（`null` も報告しない）。読めないパスは `invalidProp` | なし（番号はレンダラの中だけで持つ） |
| `visibleCount` | 重ねて描く枚数（いちばん上を含む。1〜5 の整数） | `3` |
| `threshold` | 払い切ったとみなす横の動き（カードの幅に対する割合。0 より大きく 1 以下の数） | `0.3` |
| `leftLabel` / `rightLabel` | 読み上げで、左へ / 右へ払う操作の名前（空なら既定） | `Swipe left` / `Swipe right` |

| スロット・イベント | 意味 |
| --- | --- |
| `template` | 1 枚のカード（必須。無ければパースのときに `<ノード>.template` に `invalidNode` を報告し、カードを描かない）。`item`・`index` を読める |
| `empty` | 残りのカードが無い（全部払い終えた・項目が無い）ときに描く。無ければ何も描かない |
| `leftOverlay` / `rightOverlay` | いちばん上のカードを左へ / 右へ動かしている間、カードの上に重ねる絵（「イマイチ」「いいかも」の判子など）。いちばん上のカードの `item`・`index` で描く |
| `onSwipeLeft` / `onSwipeRight` | 左へ / 右へ払い切ったときのアクション列。払ったカードの `item`・`index` を読める（ゲートのキー・報告の場所はノードの `onSwipeLeft`・`onSwipeRight`） |

- いちばん上のカード: `bind` の値が `null`（未設定）なら 0。整数なら 0〜項目の数に収める（報告しない。項目の数と同じなら全部払い終えたことになり `empty` を描く）。整数でない値（小数・文字列・bool・配列・オブジェクト）は `<props>.bind` に `invalidProp` を報告して 0。`bind` が無いときはレンダラの中で同じ決まりで持つ（項目が減ったら項目の数に収める。別の画面・別のタブ・一覧の外から戻っても保つ）。
- 重ね方: いちばん上から `visibleCount` 枚（残りがそれより少なければ残り全部）を、上のカードが手前になるように重ねる。
  - 上から `d` 枚下のカードは `1 - 0.05 × d` 倍に縮め（真ん中を中心に）、`12 × d` 下へずらす（`SduiSwipeDeck.stackScale`・`stackOffset`）。
  - カードの大きさは親に従う（`pager` と同じく、`column` / `row` の中では主軸の残りを分け合い、交差する向きはいっぱい）で、どのカードも同じ大きさ。
  - `height` の無い `row` の中では、ほかの子の高さに合わせ、row の高さを決めない（13 節の「交わる向きをほかの子に合わせる子」。項目が 1 つ以上あれば払い切った後も）。中身は左上に置く。
- 空のとき: 項目が 1 つ以上あって払い切ったときは、`empty` をカードと同じ枠（主軸は取り分、交わる向きは親いっぱい。`column` の中でも同じ）の左上に置き、枠より大きければ枠を広げずにはみ出す（row の高さも変えない）。項目が無い（`items` が空）ときは、残りを分け合わず、`empty` の大きさを取る（`list` と違い、自分や `empty` の主軸が `fill` でも分け合わない）（高さの無い `row` の中では、`empty` の高さが row の高さを決める）。いちばん上のカード以外は押せず、読み上げない。
- 指に付く: いちばん上のカードは、指の動きに縦横とも付いて動き、横の動き `x`・カードの幅 `w` に比例して傾く（`x / w` を ±1 で止めて × 12 度。右へ動けば時計回り。中心はカードの真ん中。`SduiSwipeDeck.rotation`）。
  - 動かしている間、下のカードは進み具合 `p`（`|x|` ÷ (`w` × `threshold`) を 1 で止める。`SduiSwipeDeck.progress`）だけ 1 枚上の形に近づく（`d - p`）。
  - `leftOverlay`（`x < 0` のとき）・`rightOverlay`（`x > 0` のとき）は不透明度 `p` で重ね、反対の向きのものは描かない（`SduiSwipeDeck.overlayOpacity`）。
- 払い切る: 指を離したとき、`|x|` が `w` × `threshold` 以上（動いた向きと逆向きに 800 以上の速さで投げ戻していなければ）か、動いた向きに 1 秒あたり 800 以上の速さなら、その向きに払い切る（`SduiSwipeDeck.decide`。境界は `>=`）。左右は画面の向きで、右から左の言語でも入れ替えない。
  - 払い切ったカードは、横は `±1.5 × w` まで、縦は離したときの位置のまま、傾きは動きに合わせて、250 ミリ秒の `easeOut` で飛ばす。
  - 飛び終えてから、払ったカードの次の番号を `bind` に書き（`bind` が無ければレンダラの中で進める）、その後で払った向きの `onSwipeLeft` / `onSwipeRight` を実行する（13.1 節の入力の `onChange` と同じく、書いた値を列の中で読める）。
  - 書いた番号は、`bind` の値が変わるまでレンダラがいちばん上の番号として使う（描き直しが追いつく前に払ったカードが戻って見えないように。`SduiSwipeDeck.current`）。
  - 払い切らなかったときは、200 ミリ秒の `easeOut` で元の位置・傾きに戻す。
  - 下のカードは進み具合に付いて動くので、飛ばしている間に 1 枚上の形まで上がり、戻すときは一緒に戻る（別の動きは付けない）。
  - `bind` に書けなかった（報告する）ときは払わなかったことにし、カードを元の位置に戻してアクションを実行しない。
- 飛ばしている間は、次のカードを指で動かせない。飛ばしている途中で画面から消えた（画面を閉じたなど）ときは、払わなかったことにする（書かず、アクションも実行しない）。
- `bind` の値がほかのアクション（`setState` など）で変わったら、動かさずにその番号のカードを上にする（戻す・やり直すボタンなど）。そのときアクションは実行しない。項目の並びが変わっても、上にするのは番号のカードで、キーで追いかけない（並べ替え・取り除きはサーバ・アクションで番号もそろえる）。
- ボタンで払う: アクション `swipeCard`（9 節）で、`id` を付けた `swipeCards` のいちばん上のカードを指で払ったときと同じに飛ばせる（✕・♡ のボタンなど）。
- 読み上げ: いちばん上のカードは中身をまとめて 1 つの要素として読み、払う代わりに操作の一覧（iOS のカスタムアクション、Android の `customActions`）の `leftLabel`・`rightLabel` で選べる。選ぶと、その向きへ払い切ったときと同じに飛ばす。
- `scroll` の中には置かない（指の動きを取り合う。置いたときの描き方は決めない）。カードの中の入力・ボタンは押せるが、カードの上で始まった横・縦のドラッグはカードを動かす（カードの中の `scroll`・`list`・`pager` の動きは決めない）。

### 14.2 `async`

`async` は組み込みのコンポーネントで、`props` を持たない（`SduiComponent.resolve` は `async` を返す）。`source`（ノードのキー。データソースの名前）の `data.<source>` を見て、スロット `content` / `loading` / `error` のどれを描くかを決める（`SduiAsyncPhase.of`）。表は `schema/samples/async/`。

| `status` | `value` が `null` | `value` が `null` でない |
| --- | --- | --- |
| `success` | `content` | `content` |
| `idle` / `loading` | `loading` | `content`（`initial` や前の値を出し続ける） |
| `error` | `error` | `content`（前の値を出し続ける。エラーは `data.<source>.error` で読める） |
| それ以外・未公開 | `loading` | `loading` |

- `loading` / `error` のスロットが無いときは、アプリが登録した既定のプレースホルダを描く（プレースホルダが受け取るのは `loading` / `error` だけと、`source` を取得し直す `retry`）。登録が無ければ、`loading` は各プラットフォームの回転するインジケータ、`error` は何も描かない。`content` が無いとき（パースの問題）は何も描かない。
- 描くスロットが替わったら、別のノードとして描き直す（新しいスロットの `onAppear` が実行され、前のスロットの入力などの状態は引き継がない）。
  - スロットの中身は `async` の親の並びに直接置いたものとして大きさを決める（`column` の中の `content` の `list` は残りを取る）。
  - `async` のスタイルが背景・枠線・角丸・影・`opacity` などの見た目だけ（`width`・`height`・`aspectRatio`・`padding`・`ignoresSafeArea` が無い）のときも同じで、見た目は中身の外枠に描く。
  - それらのどれかがあれば `async` は自分の枠を持ち、中身はその枠の中で大きさを決める（`height: fill` の `async` は親の残りを取り、固定の `height` は中身の `fill` に負けない）。
- `source` は `SduiDataScope.target(of:)` で引く（名前はコードポイントの完全一致）。
- `source` が空でない文字列でない・`content` が無いときは、パースのときに `<ノード>.source` / `<ノード>.content` に `invalidNode` を報告する（ノードは読む。`source` が読めなければ未公開と同じで `loading`）。
- `status` は正規化せず、大文字小文字も区別して比べる（`Success` は知らない状態）。

## 15. テーマ（デザイントークン）

アプリのデザインシステムの値を、JSON から名前で参照する。コアが `SduiTheme` で値に置き換えてからレンダラに渡す（`SduiStyle.resolve`・`SduiTextStyle.resolve`・`SduiComponent.resolve` の `theme`）。表は `schema/samples/style/`・`schema/samples/components/basic.json`（`theme` のある行）と `schema/samples/theme/`。

| トークン | 書ける場所 | テーマの持ち方 |
| --- | --- | --- |
| `@color/<名前>` | 色を書ける所（`background`・`color`・`border.color`・`shadow.color`・`divider` の `color`） | `colors`: 名前 → 色 |
| `@space/<名前>`・`@radius/<名前>` | 長さを書ける所（`padding` とその辺・`width`・`height`・`cornerRadius`・`border.width`・`spacing`・`thickness`・`minLength`）。どちらの種類もどの長さにも書ける | `spaces`・`radii`: 名前 → 長さ |
| `@typography/<名前>` | `typography`（文字を出すコンポーネント） | `typography`: 名前 → `{fontSize, fontWeight}` |
| `@style/<名前>` | `style`（どのコンポーネントにも書ける。15.1 節）と、テーマの `defaults` | `styles`: 名前 → スタイルの `props` のオブジェクト、`defaults`: `type` → 名前 |

- 形は `@` + 種類 + `/` + 名前。名前は最初の `/` より後ろ全部（`@color/brand/main` の名前は `brand/main`）で、空にはできない。種類と名前は正規化せず、大文字小文字も区別して比べる。
- テーマが無い・名前が無い・種類が違う（`padding` に `@color/…`）・形が違う（`@colour/x`、`@color/`）ときは `invalidProp` を報告し、指定なしとして描く（コンポーネントの値なら既定値）。アプリがコードで作ったテーマの値が範囲外（長さが 0〜10000 でない、`typography` の `fontSize`・`fontWeight` が 12 節の範囲外）のときも、テーマに無いものとして扱う。
- `typography` は `fontSize`・`fontWeight` の既定を決める。`props` に `fontSize`・`fontWeight` を書けばそちらが勝つ。`props` の値が読めない（報告する）ときは、`typography` の値を使う。
- ライト・ダークは 15.3 節。起動後のテーマの差し替え（サーバから取得したブランドカラーなど）は、アプリがその時のテーマを渡して解釈し直す。コアはテーマを覚えない。
- テーマは JSON（`{appearance, colors, spaces, radii, typography, styles, defaults}`）からも作れる（`SduiTheme.parse`。スキーマの `$defs/theme`）。色・長さ・`fontSize`・`fontWeight` は 12 節と同じ決まりで読み、読めない値・知らないキーは `invalidTheme`（場所は `theme.<グループ>.<名前>` など）を報告して読み飛ばす。`null` はテーマなし、グループ・値の `null` は無いもの（どちらも報告しない）。テーマの値にトークン（`@color/…`）は書けない（別名にはならない）。

### 15.1 名前付きのスタイル（`@style/…`）

アプリのデザインシステムの部品の見た目（「主ボタン」「カード」など）を、テーマに名前を付けて置く。組み込みのコンポーネントの見た目を、JSON を変えずにアプリ側で差し替えるため。表は `schema/samples/theme/styles.json`（Lean の模型 `formal/styles` が期待値を決めた表は `styles-model-random.json`）。

- テーマの `styles` は、名前 → 12 節のスタイルのキー（`padding`・`width`・`height`・`minWidth`・`maxWidth`・`minHeight`・`maxHeight`・`aspectRatio`・`background`・`cornerRadius`・`border`・`opacity`・`shadow`・`offset`・`blur`・`material`・`animation`・`typography`・`fontSize`・`fontWeight`・`color`・`textAlign`・`maxLines`・`minimumScaleFactor`・`textOverflow`・`textScaling`・`fontFamily`・`italic`・`lineHeight`・`letterSpacing`・`textDecoration`）だけのオブジェクト。
  - `bind`・`items` のようなデータを決めるキーと、12.1 節の読み上げのキーは書けない（見た目だけを差し替える。データの流れと読み上げの中身は JSON が決める）。
- テーマの `defaults` は、`type` → `@style/<名前>` かその配列。その `type` のノードに、いつも先に重ねる（配信済みの JSON にも効く）。`type` のキーがあれば、その `type` の組み込みの既定（15.2 節）の代わりになる（空の配列なら何も重ねない。名前が 1 つも使えなくても代わりになる）。値が `null` のキーと、文字列・配列でない値（報告して取り除く）は無いものとして、組み込みの既定を使う。
- ノードの `props.style` に `@style/<名前>` か、その配列を書くと、その名前も重ねる（`${}` で選んでもよい。配列の中の `null` は飛ばす）。
- 重ねる順は、`defaults`（キーが無ければ組み込みの既定）→ `props.style`（配列は前から）→ ノードの `props`。後ろが勝つ。ノードの値が `null`（指定なし）のキーは、書いていないものとしてスタイルの値を使う。重ねるのはキーごと（`padding`・`border`・角ごとの `cornerRadius` のオブジェクトは中まで混ぜない）。描く前に、評価した `props` に重ねる（組み込み・カスタムのどちらも。カスタムコンポーネントは重ねた後の `props` を受け取る）。
- `props.style` を名前付きのスタイルの参照として読むのは、`@style/` で始まる文字列か、`@style/` で始まる文字列と `null` だけの配列（文字列が 1 つ以上）のときだけ。そのときは重ねた後の `props` から `style` を取り除く。それ以外の値はアプリのコンポーネントの `props` として、そのまま残して報告しない（この節より前の JSON の `style` の意味を変えない）。
- 参照のうち、テーマに無い名前（空の名前を含む。正規化せず、大文字小文字も区別する）は `invalidProp`（場所は `<props>.style`、配列なら `<props>.style.<番号>`）を報告し、その名前だけを読み飛ばす。配列の名前は 32 個まで使い、超えたら `<props>.style` に報告して残りを読み飛ばす。
- スタイルの値は、ノードの `props` に書いたのと同じ決まりで読む（`@color/…` などのトークンも書ける。`${}` は式にならず、そのままの文字列）。読めない値の報告は、使ったノードの場所（`<props>.<キー>`）に出す。
- テーマの JSON の誤りは `invalidTheme` を報告して読み飛ばす。`styles.<名前>` がオブジェクトでない（`theme.styles.<名前>`）、スタイルのキーでない（`theme.styles.<名前>.<キー>`）、`defaults.<type>` が文字列・配列でない、`styles` に無い名前（`theme.defaults.<type>`、配列なら `.<番号>`）。値が `null` のキーは、報告せずに取り除く。アプリがコードで作ったテーマのスタイルのキーでないもの・`null`、`styles` に無い `defaults` の名前は、報告せずに使わない。

### 15.2 組み込みの既定のスタイル

テーマの `defaults` に `type` のキーが無いときは、ライブラリの組み込みの既定のスタイルを先に重ねる（`SduiTheme.standardStyles`。Swift と Kotlin で同じ名前）。重ね方は `defaults` と同じ（ノードの `props`・`props.style` がキーごとに勝つ）。今は `button` だけが持つ。表は `schema/samples/theme/styles.json` の `standard:` の行（`expectIOS`・`expectAndroid`）。

| キー | iOS（標準の塗りつぶしのボタン） | Android（Material の塗りのボタン） |
| --- | --- | --- |
| `background` | `#007AFF` | `#6750A4` |
| `color` | `#FFFFFF` | `#FFFFFF` |
| `cornerRadius` | `10` | `20`（高さの半分で止まる。両端が丸い） |
| `padding` | `{"horizontal": 16, "vertical": 10}` | `{"horizontal": 24, "vertical": 10}` |
| `fontSize` | 指定なし（17） | `14` |
| `fontWeight` | `semibold` | `medium` |
| `textAlign` | `center` | `center` |

- 値はプラットフォームで違う（8 節）。ダークモードでも同じ値（白い文字が読める濃さの背景）。
- `props.style` の名前付きのスタイルかノードの `props` に `typography` か、面の見た目（`background`・`border`・`material`）のどれか（`null` でない値）があれば、組み込みの既定の `fontSize`・`fontWeight` は重ねない（ほかのキーは重ねる）。`typography` は、それを効かせるため。
  - 面の見た目は、見た目を書いたボタン（透明な背景の文字だけのボタン・枠だけのボタンなど）の文字を、両 OS で同じにするため（書かなければ 17・`regular`。`props.style` かノードに書いた `fontSize`・`fontWeight` はそのまま使う）。何も書かないボタンは、各 OS の標準の見た目のまま。
  - テーマの `defaults` のスタイルには、この扱いをしない（15 節のとおり `fontSize` が `typography` に勝つ）。
- アプリのデザインのボタンにするときは、テーマの `styles` に置いて `defaults.button` で指す（`{"styles": {"primary": {…}}, "defaults": {"button": "@style/primary"}}`。コードなら `SduiTheme(styles:defaults:)`）。組み込みの値は混ざらない。文字だけのボタンにするときは `"defaults": {"button": []}`。
- 1 つのボタンだけ違う見た目にするときは、ノードの `props`（`background` など）か `props.style` で、変えたいキーを書く。

### 15.3 ライトとダーク（`appearance`）

アプリごとに、端末のライト・ダークに合わせて色を分けるか、世界観を 1 つの見た目で出すかを、テーマで選ぶ。表は `schema/samples/theme/theme.json` の `appearance:`・`colors:` の行（`resolve` が端末ごとの結果）。

| テーマの `appearance` | 描く見た目 | 使う色 |
| --- | --- | --- |
| `"system"`（書かない・`null` も同じ） | 端末の設定のまま | 端末がダークなら `dark` の色 |
| `"light"` | いつもライト（端末がダークでも） | `light` の色 |
| `"dark"` | いつもダーク（端末がライトでも） | `dark` の色 |

- テーマの `colors` の値は、色の文字列（どちらの見た目でも同じ色）か、`{"light": 色, "dark": 色}`（ちょうどこの 2 つのキーで、どちらも 12 節の色。トークンは書けない）。それ以外（片方だけ・ほかのキーがある・`null` がある・大文字の `Light`）は `theme.colors.<名前>` に `invalidTheme` を報告して、その名前を読み飛ばす。
- `appearance` が上の 3 つでない値（大文字小文字も区別する。`"Dark"`・`"auto"`・空文字・文字列でない値）は `theme.appearance` に `invalidTheme` を報告して `system` にする。
- コアでは `SduiTheme.appearance`（`SduiAppearance`。固定した見た目は `fixedScheme`、`system` なら無し）と `darkColors`（ダークのときだけ使う色。`{light, dark}` の `dark`）で持つ。
  - `colorScheme(system:)` が端末の見た目から描く見た目（`SduiColorScheme`）を決め、`resolved(for:)` がその見た目の色を `colors` に入れたテーマを返す（ダークなら `darkColors` が同じ名前の `colors` に勝つ。コードで作ったテーマの `darkColors` だけにある名前は、ダークのときだけある）。
  - `@color/…` はこの `colors` から引く。
- レンダラ（`SduiView`）は、端末の見た目（SwiftUI の `colorScheme`、Compose の `isSystemInDarkTheme`）と今のテーマで描き直すたびに決める（端末の設定を変えればそのまま描き直す）。`light` / `dark` に固定したテーマでは、中の既定の色（文字・スイッチ・選択のメニュー・`material` の塗り）も固定した見た目で描く。
- ライブラリ標準の画面の遷移（`SduiNavigationHost`、1.5 節）は、固定したテーマならバー・背景・シートを含めた画面全体をその見た目にする。
  - テーマはホストの外側に渡す（`SduiNavigationHost(…).sduiTheme(theme)`・ホストを囲む `SduiConfiguration(theme = …)`。中の画面にだけ渡すと、中身だけが固定の見た目になり、バー・背景は端末のまま）。
  - 固定したホストの中では、中の画面に別の `system` のテーマを渡しても、端末の見た目はホストの固定した見た目として扱う。
  - `system`・テーマなしのときは何もしない（iOS は `preferredColorScheme`。最も近いプレゼンテーション、ふつうはウィンドウ全体に効く。Android は中の `uiMode` を固定し、アプリの `MaterialTheme` の背景の明るさが逆なら Material の標準のライト / ダークの色にする）。
  - ホストを使わずに画面の背景・バーをアプリが描くときは、アプリが同じ見た目にする（iOS は `.preferredColorScheme`・`Info.plist` の `UIUserInterfaceStyle`、Android は `SduiFixedAppearance` か Activity の `uiMode` の上書き）。
- 12 節の色をノードの `props` に直接書いたものは、見た目によらず同じ色。見た目で変えたい色は、テーマに `{light, dark}` で置いて `@color/…` で参照する。15.2 節の組み込みの既定のスタイルは、どちらの見た目でも同じ値。

## 16. 多言語

JSON に書く文言を、端末やユーザー設定の言語で切り替える。

- **やり方は 2 つ。** どちらも同じ画面に混ぜて使える。
  - **サーバが言語ごとの JSON を返す。** アプリはリクエストに言語を付け、JSON の文言はそのまま書く。サーバが文言を持てるときは、これがいちばん簡単。
  - **アプリの文言の表をキーで引く。** 式の `t(key, 値…)` を使う。表は `SduiStrings` としてアプリが渡す。キーから文言を引く関数（`Localizable.strings`・`strings.xml` を引く）でも、キー → 文言の表でもよい。
  - JSON の中に言語ごとの文言（`{"ja": …, "en": …}`）を並べる形は持たない。配信する JSON が言語の数だけ大きくなり、どの言語を選ぶかのフォールバックの決まりをライブラリが持つことになるため。
- **今の言語は `env.locale`。** アプリが BCP 47 の言語タグ（`ja-JP`・`en`）を入れる（設計書の決定 2 で予約済み）。
  - 式で `env.locale == 'ja-JP'` と書ける。
  - ライブラリは `env.locale` を自分では読まない（表を選ぶのはアプリ）。
  - 言語を切り替えるアプリは、`SduiStrings` を「その時の言語の文言を引く関数」として渡し、`env.locale` を書き換えて描き直す（`SduiActionRunner`・`SduiDataSources` は作ったときの `SduiStrings` を持ち続けるので、表を差し替える形だと、`reloadOn: ["env.locale"]` で取り直す `request` が前の言語の文言で評価される）。
  - キー → 文言の表で作る形は、言語が変わらない場合のためのもの。
  - レンダラ（`SduiView`）は、アプリが今渡している表をいつも使う（描き直すたびに渡し直し、データソースも次の取得から今の表で評価する）。
- **言語の伝え方（サーバが言語ごとの JSON を返すとき）。** ライブラリは HTTP を叩かないので、伝えるのはアプリの取得係。値の読み方と付け方は、コアの `SduiLocale`（Swift・Kotlin で同じ名前）がそろえる。
  - **値。** BCP 47 の言語タグ。既定は端末の言語（`SduiLocale.device`。利用者が設定した言語の 1 つ目で、iOS・Android のアプリごとの言語の設定を含む。読めなければ `en`）。アプリ内の言語設定があれば、アプリがその値で上書きする。
  - **読み方。** `_` は `-` と読み、大文字小文字をそろえる（言語は小文字、4 文字の英字の文字種は頭だけ大文字、2 文字の英字の地域は大文字、ほかは小文字。1 文字の区切り（`u`・`x` など）より後ろは全部小文字）。区切りの間は ASCII の英数字 1〜8 文字、1 つ目は英字 2〜8 文字、全体は 64 文字まで。`und`・空・空の区切り・ASCII でない文字（全角・日本語・絵文字）を含むものは読めない。比べるときも読んだ後の形で比べる。表は `schema/samples/locale/tags.json` の `tags`。
  - **付け方。** 画面・アプリの骨格（18 節）・部品の束（1.6 節）とデータを取るリクエストに `Accept-Language: <タグ>` の見出しを付ける（取得は GET のまま。`X-JsonUI-Bucket` などと同じく、アプリの取得係が付ける）。見出しを付けられない取得（アプリの API の決まった形など）では、URL に `?locale=<タグ>` を付ける（`SduiLocale.appendingQuery`。前からある `locale` のクエリは外し、`#` の後ろは触らない。表は同じファイルの `query`）。両方あるときは、クエリが勝つ。
  - **画面からも読む。** 同じ値を `env.locale` に入れる（下）。言語を切り替えたら、`env.locale` を変えて描き直し、画面を取り直す（言語をリクエストかキャッシュの鍵に入れる。画面の取得の仕様 6 節）。データソースは `reloadOn: ["env.locale"]`（11 節）で取り直す。
  - **サーバが版を選ぶ規則**（配信の Worker、`tools/hosting`）。`?locale=` が読めるならそれだけを、無い・読めないなら `Accept-Language` の項目（`,` で区切る。前後の空白・タブは外す。`*`・読めないタグ・`q=0`・`q` が 0〜1 の小数 3 桁までの形でない項目は飛ばし、読めた項目の先頭 16 個まで）を `q` の大きい順（同じなら書いた順）に、言語の希望の並びとする。
    1. 希望を順に、そのタグと同じ版を探す。無ければ後ろの区切りから 1 つずつ外して探す（`zh-Hant-TW` → `zh-Hant` → `zh`。外した後の最後が 1 文字の区切りなら、それも外す）。
    2. どれも無ければ、希望を順に、言語の部分が同じ版を探す（言語タグの ASCII の順で最初のもの。`en-US` を望んで `en-GB` だけある）。
    3. それも無ければ、元の版（言語を付けずに作ったもの）を返す。元の版の言語を書いておけば、その言語も 1 の候補に入る。
    応答には `Vary: Accept-Language` を付ける（CDN のキャッシュを言語ごとに分ける）。表は `schema/samples/locale/match.json`。画面・骨格・部品の束が言語の版を持てる（テーマは持たない。色・余白は言語で変えない）。
- **`t(key, 値…)`:**
  - `key` が文字列でなければ、報告なしで `null`。
  - キーはコードポイントの並びが完全に同じものだけが当たる（正規化しない。大文字小文字を区別する）。
  - 無いキーは `null` と `missingString`。アプリの引き方が例外を投げたとき（Kotlin）は `null` と `functionFailed`。
  - 組み込みの `t` が先に引かれるので、アプリが `t` という名前で関数を登録していても呼ばれない（5.4 節）。`t('cart.title') ?? 'カート'` で既定の文言を書ける。
  - 文言の中の `{番号}`（ASCII の数字が 1 つ以上）は、`t` の (番号 + 2) 番目の引数を 3 節の埋め込みと同じ形にしたもの（`null` は空文字、数値は 4 節の表現、配列・オブジェクトは正規化した JSON）。`{01}` は `{1}` と同じ。
  - 引数が足りない番号は空文字にして、出てくるたびに `missingString` を報告する。余った引数は使わない。
  - `{{` と `}}` は `{` と `}` という文字。それ以外の `{`・`}`（`{name}`・`{ 0 }`・閉じていない `{0`）は、そのままの文字。
  - 置き換えた後の文言の `${`・`@color/` などは、もう一度は解釈しない。
  - 置き換えた結果の長さ（UTF-16）が 1000000（5.5 節）を超えるときは、`null` と `evaluationStepLimit`（`{0}{0}` の文言を `t` の入れ子で呼ぶと、長さが倍々に伸びるため）。
  - 表は `schema/samples/expressions/strings.json`。アクションの中でも使える（`SduiActionRunner`・`SduiDataSources` に同じ表を渡す）。
- **複数形・性別による文言の出し分けは持たない。** 式で `t(n == 1 ? 'item.one' : 'item.other', n)` と書く。
- **数値・金額の整形（`formatNumber`・`formatCurrency`）は、端末の設定を読まない**（5.4 節）。
  - 書き方は `ja`・`en` の形に決めてあり、同じ JSON と state で両プラットフォームの結果がそろう。
  - 日付の整形（`formatDate`）も、書式・言語（`env.locale` を引数で渡す）・時差（アプリが `env` に入れる）だけで決まる（5.4 節）。
  - 「3分前」・カウントダウンは `relativeTime`・`formatDuration` に今の時刻（ライブラリが入れて進める `env.now`）を引数で渡して書く（5.4 節）。
  - ほかのロケールの数の書き方が要るときは、アプリが登録した関数（5.4 節）で、ロケールを引数（`env.locale`）として明示して整形する。
- **右から左の言語:** 左右は 12 節のとおり `start`・`end` で書くので、レンダラが画面の向きに合わせて反転する。`textAlign` の `start`・`end` も、段落の中身の向きではなく画面の向きで決める（右から左の文言だけを左から右の画面に混ぜても、行の揃えは画面の先頭）。段落の中の文字の並べ替え（双方向テキスト）は OS に任せる。


## 17. 互換性

アプリは古い版が長く使われるので、サーバの JSON は「その JSON を読むかもしれない一番古いアプリ」でも壊れないように書く。

- **版（`version`）は互換を壊すときだけ上げる。** 同じ版の中での変更は、足すことだけ。
  - 足してよいもの（版を上げない）: 任意のキー（ドキュメント・ノード・`props`・データソース・アクションのパラメータ）、コンポーネントの `type`、アクションの `type`、組み込みの関数、報告の `code`。
  - 互換を壊すもの（版を上げる）: キーの削除・改名、意味の変更（単位・既定値・評価の規則）、任意のキーを必須にする、今まで読めた値を読めなくする（範囲を狭める）、式の構文を足す（新しい演算子・エスケープ。古いアプリでは `expressionSyntax` で `null`）、組み込みの関数に引数を足す（古いアプリでは引数の数が合わず `null`）、既にある列挙に値を足す・閉じたオブジェクトにキーを足す（どちらも、古いアプリが読み飛ばしても困らない所を除く。下）。
- **古いアプリが新しい JSON を読んだとき（前方互換）。** 知らないものは、描画を止めずに読み飛ばすか、アプリに渡す。報告するかどうかは下の各項のとおり。表は `schema/samples/parse/documents.json` の「前方互換」の行と、`style.json`・`basic.json` の「keys from a newer version」の行。
  - 知らないドキュメントのキー・データソースのキー・`{"do", "finally"}` の形の列のキー・既知のアクションのパラメータ・`alert` のボタンのキーは、報告せずに読み飛ばす（既知のアクションの知らないパラメータは、アプリのハンドラにも渡らない）。
  - 知らない `props` のキーは報告しない（13 節）。
  - 知らないノードのキーは、そのまま残す（1.1 節）。ただし `on` + 大文字で始まるキーはアクション列として、値が `{"type": 文字列, …}` のキーはスロットとして読むので、その形で書けない新しいキーはこの名前の付け方を避ける。
  - 知らないコンポーネントの `type` は、アプリが登録したカスタムコンポーネントとして描く（`SduiComponent.resolve` は `unknown` を返す。登録が無いときの描き方は 13 節）。
  - 知らないアクションの `type` は、パラメータをそのままアプリのハンドラに渡す（1.3 節）。ハンドラが処理しなければ `actionNotHandled` を報告して、列を続ける。
  - 知らない関数は `unknownFunction` を報告して `null`（`?? 既定値` で受けられる）。
  - 知らない `version`（今の版より大きく、1,000,000 まで）は `unsupportedVersion` を報告し、読める範囲で読む。1,000,000 より大きい数は読めない値（`invalidVersion`）。
- **列挙に足した値と、閉じたオブジェクトに足したキーは、古いアプリでは不正になる。** 読み飛ばし方は列挙ごとに違う。
  - アクションの値（`navigate` の `presentation`、`alert` の `role`）は `invalidAction` で、そのアクション（`alert` ならボタンごと全体）を読み飛ばす。列の `concurrency` は `invalidAction` を報告して `drop` で読む。`alert` の `style` と `navigate` の `detents`・`transition` は `invalidAction` を報告して既定値（`alert` のダイアログ・読める高さ・標準の動き）で読み、アクションは読み飛ばさない。
  - データソースの `load` は `invalidDataSource` を報告して `onAppear` として読む（新しい値が取得を遅らせる意味でも、古いアプリはすぐ取得する）。
  - `props` の値（`textField` の `keyboard` など）は `invalidProp` を報告して既定値。テーマのトークンの新しい種類（`@shadow/x`）も `invalidProp`。
  - 閉じたオブジェクト（`padding`・`border`・テーマの JSON）に足したキーは、`invalidProp` / `invalidTheme` を報告して、そのキーを無視する。
  - 読み飛ばされても困らない所でだけ足すか、版を上げる。
- **組み込みの名前を足すと、同じ名前のアプリの登録より優先される。** 組み込みの関数（5.4 節）・コンポーネントの `type`・アクションの `type` は、同じ版の中でも増える。アプリ独自のものは、組み込みとぶつからない名前（接頭辞を付ける）で登録し、アクションは `custom` と `name` で書く。
- **アプリが読める版を、サーバに伝える。** ライブラリが読める版は `SduiDocument.supportedVersion`（Swift）・`SduiDocument.SUPPORTED_VERSION`（Kotlin）。ライブラリは HTTP を叩かないので、アプリがリクエストに付けて送り（ヘッダ・パラメータ）、サーバはそれを見て出し分ける。同じ版の中で足した能力のために、ライブラリの版（`SduiNative.version`・`SduiNative.VERSION`）も送る（見本の配信 `tools/hosting` は `X-JsonUI-Library-Version` を見て、読めない版の代わりに読める一番新しい公開済みの版を返す）。
- **配信済みの JSON は凍結して確かめる。** `schema/samples/compat/v<版>/` に置いた JSON と、そのときの `outline()`（`outlines.expect`）は、消さず、書き換えない（`SHA256SUMS` と、そのダイジェストを書いた `schema/tools/check_samples.py` の `FROZEN` で確かめる）。両実装のテストは、これが報告なしで読め、`outline()` が変わらないことを確かめ、`check_samples.py` はスキーマに通ることを確かめる。
  - 赤くなるのは、報告が出る変更・`outline()` が変わる変更（データソース・アクションの種類・ノードの形）・スキーマに通らなくなる変更。`props` の改名や描画の意味の変更は `outline()` に出ないので、ここでは分からない（12〜15 節の表で確かめる）。
  - 版を上げたら、古い版のディレクトリはそのまま残し、新しい版のディレクトリを足す。
- **サーバ側の型はスキーマから作る。** `schema/types/sdui.d.ts`（TypeScript）は `schema/tools/gen_types.py` がスキーマから作る。型はスキーマより厳しく、ノード・アクションの `type` ごとに知っているキーだけを書ける（書き間違いを見つけるため。ライブラリは知らないキーを読み飛ばすので、書き間違いは画面では気付けない）。アプリが登録したコンポーネント・アクションは、型の宣言のマージ（`SduiAppNodes` / `SduiAppActions`）で足す。
- **JSON に要るライブラリの版は能力表で決まる。** 能力表 `schema/capabilities.json` は、部品・アクションの `type`・組み込みの関数と、`type` より細かい能力（`additions`。props のキー・値の形・パラメータ・列挙の値・`navigation` のキー）に、使えるようになったライブラリの版 `since` を持つ。
  - 公開前の検査（`check-screens --min-library`）は画面が使う能力の `since` の最大を「その JSON に要るライブラリの版」として出し、`--library <版>` はそれより新しい能力を使う所を知らせる。
  - 下の「版を上げずに足したもの」は `additions` に `since` と古いライブラリでの読まれ方（`older`）を持つ（0.1.0 のタグより前に入ったので `since` は 0.1.0）。
  - これから足す能力は、次に出す版を `since` に書く。
  - 描き方だけを直したもの（下の `textAlign`・`button` の既定）は JSON から見分けられないので表に無い。
  - 見るのは画面のノードの props・アクションのパラメータ・画面の `navigation` のキーで、骨格・テーマ・部品の束の JSON は今は見ない。
- 公開前に版を上げずに足したもの: `offset`（12 節）。これより前のライブラリでは知らない props として読み飛ばし、ずらさずに描く（重ねるはずの板が写真の下に並ぶだけで、画面は壊れない）。
- 公開前に版を上げずに足したもの: `cornerRadius` の角ごとのオブジェクト（12 節）。これより前のライブラリでは `invalidProp` を報告して角丸なしで描く（切り抜かないので、画面は壊れない）。
- 公開前に版を上げずに足したもの: `navigate` の `presentation` の `root` と `sheet`。これより前のライブラリでは `invalidAction` を報告して、その `navigate` を読み飛ばす（画面は移らない。`[custom logout, navigate root]` なら、ログアウトだけして今の画面に残る）。`root`・`sheet` を使う JSON は、読めるライブラリのアプリにだけ配る。
- 公開前に版を上げずに足したもの: `toggle` の `variant`。これより前のライブラリでは知らない props として読み飛ばし、`checkbox` もスイッチで描く（値の読み書きは同じなので、画面は壊れない）。
- 公開前に版を上げずに足したもの: `custom` の `onSuccess`・`onFailure`（既知のアクションに足したパラメータなので、これより前のライブラリでは報告せずに読み飛ばす）。古いアプリでは、ハンドラが処理しても `onSuccess` が動かず、失敗しても `onFailure` が動かない（`custom` の失敗で列が止まるのは同じ）。結果に頼る画面（選んだ値を `state` に写すなど）は、読めるライブラリのアプリにだけ配る。
- 公開前に版を上げずに直したもの: `text`・`button` が広い枠にあるときの文字の横の置き場所（12 節の `textAlign`）。これより前のライブラリでは、`textAlign` にかかわらず先頭に置く。`button` の見た目の既定（15.2 節の組み込みの既定）。これより前のライブラリでは、スタイルの無い `button` を文字だけで描く。
- 公開前に版を上げずに足したもの: 組み込みのコンポーネント `calendar`（13.1 節）・`map`（13 節）。これより前のライブラリでは知らない `type` としてアプリのカスタムコンポーネントの登録を引き、無ければ報告して読み飛ばす。アプリが同じ名前を登録していたら、これからは組み込みが優先される。

## 18. アプリの骨格（`SduiAppDocument`）

下のタブの数・並び・名前・アイコン・各タブの最初の画面・バッジを、画面ドキュメントとは別の JSON で決める（アプリを出し直さずにタブを変える）。コアが `SduiAppDocument.parse` で読み、レンダラのタブの入れ物（`SduiTabHost`）が iOS は `TabView`、Android は Material 3 の `NavigationBar` で描く。スキーマは `$defs/app`、表は `schema/samples/app/app.json`。

```json
{ "version": 1, "initialTab": "home", "tabs": [
  { "id": "home", "label": "ホーム", "icon": "house", "route": "home" },
  { "id": "inbox", "label": "通知", "icon": "bell", "route": "inbox", "params": { "filter": "all" }, "badge": "${env.unread}" } ] }
```

| キー | 型 | 既定 | 不正なとき |
| --- | --- | --- | --- |
| `version` | 1〜1,000,000 の整数 | 1 | 1 節と同じ（`invalidVersion`・`unsupportedVersion`）。ただし `null` は書かないのと同じ（報告しない） |
| `tabs` | タブの配列（1〜5 個） | 必須 | 配列でない・無いときは `invalidApp@tabs`。読めるタブが 1 つも無ければパースが失敗する（`noTabs`。それまでの報告を持つ） |
| `initialTab` | タブの `id` | 最初のタブ | 文字列でない・その `id` のタブが無いときは `invalidApp@initialTab` を報告して最初のタブ |
| `appearance` | `system`・`light`・`dark` | テーマの `appearance`（15.3 節） | 知らない値は `invalidApp@appearance` を報告して、テーマに従う。タブのバーと、どのタブの画面もこの見た目で描く（夜の色の動画のアプリをダークに固定するなど） |
| `theme` | 空でない文字列（テーマの名前） | ホストの既定のテーマ | 文字列でない・空なら `invalidApp@theme` を報告して既定のテーマ。ライブラリはテーマを取りに行かない：アプリがこの名前のテーマを配信（`/v1/themes/<名前>`）から取って、ホスト（iOS は `sduiTheme`、Android は `SduiConfiguration(theme:)`）に渡す。ブランドの違うアプリを 1 つの配信で扱うため。`tabBar`・`navigationBar` の `@color/<名前>` も、そのホストに渡したテーマで引く |
| `tabBar` | `{tint, background}`（どちらも色。`#RGB`・`#RGBA`・`#RRGGBB`・`#RRGGBBAA` か、テーマの `@color/<名前>`） | OS の既定（iOS の `TabView`、Android の Material 3 の `NavigationBar`） | オブジェクトでなければ `invalidApp@tabBar`、読めない色・`@color/` 以外のトークン・知らないキーは `invalidApp@tabBar.<キー>` を報告して、その色は既定。<br>・`@color/<名前>` は読むときには引かず（骨格はテーマと別に配る）、描くときにホストに渡したテーマの、そのときの見た目（骨格の `appearance`、無ければテーマの `appearance`、それも `system` なら端末）の色で引く（`SduiAppTabBar.resolved`。ダークなら `{light, dark}` の `dark`。15.3 節）。<br>・テーマが無い・その名前が無いときは `invalidApp@tabBar.<キー>` を報告して、その色は既定（読むときの報告の後に出る）。<br>・`tint` は選んでいるタブのアイコンと文字の色（Android は選んだ印の溝も `tint` を薄くした色）、`background` はバーの背景。<br>・iOS は `tint` を中の画面に伝えない（中の画面はアプリの Asset の `AccentColor`。外側で掛けた `.tint` も伝わらない）。<br>・`background` だけを決めたとき、選んでいないタブの色は OS の既定のまま（暗い背景なら `appearance` を `dark` にする）。<br>・半透明の `background` の下は、iOS は中の画面、Android はウィンドウの背景 |
| `navigationBar` | `{background, tint, title}`（どれも色。書き方は `tabBar` と同じ） | OS の既定（iOS の `NavigationStack` のバー、Android は `SduiTopAppBar` の既定のテーマの背景と、その上の色） | 画面のタイトルのバー（1.4 節の `navigation`）の背景（`background`）・ボタンの色（`tint`。戻る・閉じる・`actions` のボタン）・題の文字の色（`title`）。<br>・報告・`@color/<名前>` の引き方は `tabBar` と同じ（場所は `navigationBar`・`navigationBar.<キー>`。`SduiAppNavigationBar.resolved`）。積んだ画面・シートの中の画面も同じ色。<br>・書かない色は見た目の向きに合った OS の色（暗い背景で色を書かないなら `appearance` を `dark` にする）。<br>・`tint` はバーのボタンだけに掛け、画面の中のボタン・部品の色は変えない（iOS は `NavigationStack` の `tint` で掛け、中の画面にはアプリの既定の色を戻す）。<br>・iOS の `title` は小さなタイトル（`titleDisplay: inline`）の画面だけに効き、大きなタイトルの画面は OS の色のまま（8 節の既知の差）。<br>・iOS は背景を決めるとバーを常に出す（端まで巻き戻したときも透けない）。<br>・Android はアプリが `SduiTabHost` に別の `topBar` を渡したとき、または `containerColor` を渡したときは使わない |
| `tabTransition` | `standard`・`none` | `standard` | 知らない値・文字列でない値は `invalidApp@tabTransition` を報告して `standard`（新しい版で増える動きを、古いアプリが OS の標準で出せるように）。大文字小文字を区別する。<br>・`standard` はその OS の標準の切り替え方で、Android は Material の「フェードスルー」（前の画面が 90ms で薄れて消え、次の画面が 92% の大きさから 210ms で浮かび上がる。合わせて 300ms。途中に透けて見える下地は `tabBar.background`、無ければテーマの背景の色で塗る）、iOS は `TabView` の標準どおりすぐ切り替える。`none` はどちらもすぐ切り替える。<br>・端末の設定でアニメーションを切っていれば、Android もすぐ切り替える。<br>・選んでいるタブをもう一度押して最初の画面に戻るときは、タブの切り替えではないので動かさない |
| `links` | URL から開く画面の対応の配列 | 無し | 18.2 節 |

タブ:

| キー | 型 | 不正なとき |
| --- | --- | --- |
| `id` | 空でない文字列。アプリの中で一意 | 無い・空・重なる（先のものを使う）ときは、そのタブを読み飛ばす（`invalidApp@tabs.<i>.id`） |
| `label` | 文字列・数値・bool（`${}` を書ける） | 無い・形が違うときは、そのタブを読み飛ばす |
| `route` | 空でない文字列（`navigate` の `route` と同じ） | 無い・空のときは、そのタブを読み飛ばす |
| `params` | 任意の JSON | 最初の画面の `params`（`env.route` に入る） |
| `icon`・`selectedIcon` | アイコンの名前（13.5 節。`${}` は書けない） | 名前の形でなければ報告して、アイコン無し。`selectedIcon` が無いとき、選んでいるタブは `icon` + `.fill` の絵（アプリが登録した絵か組み込み）があればそれ、無ければ `icon` で描く |
| `iconImage` | `{url, selectedUrl}`（画像の URL。`url` は必須。`${}` は書けない） | オブジェクトでない・`url` が無い・空なら `invalidApp@tabs.<i>.iconImage`（`.url`）を報告して、画像無し。`selectedUrl` の形が違うとき・知らないキーは、そのキーを報告して無視する。描き方は下 |
| `badge` | 文字列・数値・bool（`${}` を書ける） | 配列・オブジェクトは `invalidApp` を報告して、バッジ無し |

- `iconImage` の画像は、アプリが渡した関数（iOS は `.sduiTabIconLoader`、Android は `SduiConfiguration(tabIconLoader = …)`）で取る。
  - 選んでいるタブは `selectedUrl` の絵、無い・まだ取れていないなら `url` の絵。選んでいないタブは `url` の絵。どれも取れていなければ `icon`・`selectedIcon` の名前の絵で描く（`SduiAppTab.iconImageUrl`・`iconName`）。`icon` も無ければ、アイコンの場所だけを空ける。
  - 名前のアイコンと同じ色で塗り（元の色は使わない）、縦横の比を保って 24pt（dp）の正方形に収める。タブの大きさは変わらない。読み上げは `label` だけ。
  - 取れない・関数が無いときは `invalidApp@tabs.<i>.iconImage` を画像ごとに 1 回報告し、選んでいるタブが変わったときに取り直す。
  - 前の版（0.2.x まで）のライブラリは、`iconImage` を知らないキーとして報告し、`icon` の絵で描く。
- 報告の場所は、ルートからのパス（`tabs.<元の添字>.<キー>`）。知らないキーは、ルートでもタブでも `invalidApp` を報告して無視する。
- 読み飛ばしたタブは上限に数えない。読めたタブが 5 つを超えたら、6 つ目からを `invalidApp@tabs.<i>` を報告して読み飛ばす（iOS の `TabView` が「その他」にまとめずに並べられる数）。`id` は正規化せずに比べる（NFD の「か + U+3099」と「が」は別の `id`）。
- ラベルとバッジは、描くたびにアプリの `env`（未読の件数など）で評価する（`resolve`。画面の `state` は無い）。ラベルは `${}` の埋め込みと同じ形で文字列にし、配列・オブジェクトは報告して空文字。
- バッジ: `null`・`false`・空文字・1 未満の数・整数でない数は出さない。`true` は印（点）だけ。1 以上の整数は数字で、99 を超えたら `99+`。文字列はそのまま。式の結果が配列・オブジェクトなら `invalidApp` を報告して出さない。

### 18.1 タブごとの画面の履歴（`SduiTabNavigation`）

タブごとに 1.5 節の `SduiNavigationStack` を持つ。表は `schema/samples/app/tabs.json` と、Lean の模型（`formal/navigation`）が決めた `tabs-model-random.json`（ほかのタブの履歴は変わらない・もう一度選ぶと最初の画面だけになる・`root` で移る前と後のタブが最初の画面に戻る、などを証明した）。

- 最初は `initialTab` を選び、どのタブもその最初の画面（`route`・`params`）だけの履歴から始める。
- タブを切り替えても、ほかのタブの履歴はそのまま残す。一度開いたタブの画面は、ほかのタブを選んでいる間も作り直さずに残す（戻ったときに読み直さず、`state`・データ・スクロールの位置もそのまま。iOS は `TabView`、Android はレンダラが残す）。OS の戻る操作は選んでいるタブにだけ効く。
  - 最初に選ぶタブ（`initialTab`）でないタブが最初の画面だけ（積んだ画面・モーダル・シートが無い）のときに OS の戻る操作をすると、最初に選ぶタブに移る（どのタブの履歴もそのまま。Android の Material の決まり。最初に選ぶタブの最初の画面では、アプリに渡して閉じる。iOS には OS の戻る操作が無い。表は `schema/samples/app/tabs.json` の `backToStart`）。
  - 選んでいるタブをもう一度押すと、そのタブの最初の画面に戻る（積んだ画面もモーダルも閉じる。最初の画面の `id` と `state` は残す）。
  - 最初の画面がタブの最初の画面のままかは、`route` と `params`（正規化した JSON）をコードポイントの並びで比べる（正規化しない）。
- `navigate` の `presentation: "root"` で、`route` がどれかのタブの最初の画面の `route` なら、そのタブに移る（選んでいるタブが同じ `route` なら、そのタブ）。
  - 移る前のタブと移った先のタブは、どちらも最初の画面に戻る（注文の完了のモーダルから「ホームへ」で、カートのタブも最初に戻る）。
  - `params` が `null` でも空の Object（`{}`。JSON で `params` を書かないとパーサーが `{}` にする）でもなければ、移った先はその `params` の最初の画面で作り直す（書かない・`null`・`{}` は戻るだけで、最初の画面の `id`・`state` とタブの `params` を残す）。
  - どのタブの最初の画面でもない `route` の `root` は、選んでいるタブの履歴だけを入れ替える（1.5 節）。
- タブの最初の画面を `root` で別の画面に入れ替えた後にそのタブへ戻るときは、タブの最初の画面で作り直す。
- それ以外の `navigate`・`back`・閉じるは、選んでいるタブの履歴に当てる。選んでいないタブの画面から送った `navigate`（`root` でタブを移った同じアクション列の続き。完了のモーダルから「`root` でマイページ → 注文の履歴」など）も、送った画面のタブでなく選んでいるタブに積む。`back` が最初の画面に届いたら、アプリのハンドラに回す（1.5 節）。

### 18.2 URL から開く画面（`links`。`SduiDeepLinks`）

ディープリンク・ユニバーサルリンク（Android のアプリのリンク）・プッシュ通知の URL から、開く画面（`navigate` の `route`・`params`・`presentation`）を決める対応表。

- アプリの骨格の `links` に書く（`SduiAppDocument.links`）。
- タブの無いアプリは、同じ配列を `SduiDeepLinks.parse` で読む。
- アプリは受け取った URL をナビゲーションのホストの `link` に渡す（ホストが `match` して開き、開けたかを `onLink` で返す。開けなければアプリが決める。ブラウザで開くなど）。
- ホストを使わないアプリだけ、`match` を直に呼び、返った行き先（当たらなければ `null`）を自分で開く。
- どのスキーム・ホストの URL をアプリが受けるか（OS への登録）はアプリが決める。
- 表は `schema/samples/app/links.json` と、Lean の模型（`formal/links`）が決めた `links-model-random.json`（当たるのは最初の対応・`canOpen` が断れば次を見ない・同じ名前はパスの値が先でクエリの中では先のもの・空の区切りは数えない、などを証明した）。

```json
"links": [
  { "pattern": "/items/{id}", "route": "item", "params": { "id": "{id}" } },
  { "pattern": "/news", "route": "news", "presentation": "modal" },
  { "pattern": "/", "route": "home", "presentation": "root" } ]
```

| キー | 型 | 不正なとき |
| --- | --- | --- |
| `pattern` | `/` で始まるパス。`/` で区切り、区切りは文字（`%XX` のパーセントエンコードを書ける）か、区切り全体の `{名前}`（英字か `_` で始まり、英数字と `_`）。同じ名前は 1 回だけ。`?`・`#` は書けない | その対応を読み飛ばす（`invalidApp@links.<i>.pattern`） |
| `route` | 空でない文字列 | その対応を読み飛ばす（`invalidApp@links.<i>.route`） |
| `params` | 任意の JSON（ひな形） | — |
| `presentation` | `push`（既定）・`modal`・`sheet`・`root` | `invalidApp@links.<i>.presentation` を報告して `push` |

- `links` が `null`・無いときは空。配列でなければ `invalidApp@links` を報告して空。オブジェクトでない対応は `invalidApp@links.<i>`、知らないキーは `invalidApp@links.<i>.<キー>` を報告する（キーは無視）。読めた対応が 100 を超えたら、101 個目からを `invalidApp@links.<i>` を報告して読み飛ばす（読み飛ばした対応は数えない）。
- 当て方: 書いた順に見て、最初に当たった対応で決める。その対応の `route` をアプリ（`canOpen`）が開けないなら、後の対応は見ずに `null`（サーバの表を信用しない。開けない画面へは行かせない）。
- URL の読み方（OS の URL の型に頼らず、両方の実装が UTF-8 のバイト列で同じに読む。文字列の中の対のないサロゲートは U+FFFD とみなす）:
  - `#` から後は見ない。最初の `?` から後はクエリ。
  - `/` で始まる文字列はパスとして読む。そうでなければ `スキーム://` で始まるものだけを読み（スキームは英字で始まり、英数字・`+`・`-`・`.`）、ほかは当たらない。`http`・`https`（大文字小文字を区別しない）はホスト（とポート）を見ずにパスだけを見る。ほかのスキームは `//` の後のホストの部分をパスの最初の区切りとして見る（`myapp://items/42` は `/items/42`。`myapp:///items/42` も同じ）。
  - パスは `/` で区切り、空の区切りは数えない（末尾の `/`・続く `/` を無視。`/` だけ・パスの無い URL は区切り 0 個で、パターン `/` に当たる）。区切りごとにパーセントエンコードを解く（`%2F` は区切りの中の `/`。`+` はそのまま）。`%` の後に 16 進の 2 桁が無い・解いたバイト列が UTF-8 として読めない（途中で切れた文字・最短でない符号・サロゲートの符号・U+10FFFF を超える符号を含む。BOM と U+0000 は読める）なら、どの対応にも当たらない。
  - パターンの区切りの数と同じ数の区切りのときだけ当たる。文字の区切りは、解いた後の文字列をコードポイントの並びで比べる（大文字小文字を区別し、正規化しない。NFD の「か + U+3099」は「が」に当たらない）。`{名前}` はどの区切りにも当たり、解いた値をその名前で取る。
  - クエリは `&` で区切り、`名前=値`（`=` が無ければ値は空文字）。名前と値は `+` を空白にしてからパーセントエンコードを解く。解けない組・名前が空の組は読み飛ばす。同じ名前は先のものを使い、パスで取った名前と同じならパスの値を使う。
- `params` のひな形: 文字列がちょうど `{名前}` なら、その値の文字列（取っていなければ `null`）。文字列の一部の `{名前}` は、その値（取っていなければ空文字）に置き換える。名前の形でない `{…}` はそのまま。配列・オブジェクトの中の文字列も置き換え、数・bool・`null` とオブジェクトのキーはそのまま。値はいつも文字列（数にしない）。`params` を書かなければ `null`。
- ナビゲーションのホスト（`SduiTabHost`・`SduiNavigationHost`）は `link`（URL の文字列か `null`）と `onLink(url, opened)` を受ける。
  - `link` が `null` でない値になったとき（最初に出たときを含む）、ホストの `canOpen` で `match` し、当たれば JSON の `navigate` と同じく開く（`SduiTabHost` は選んでいるタブから。`root` でタブの最初の画面ならそのタブに移り、何も変わらなくても開けたとする。ほかは選んでいるタブの履歴へ）。
  - 終わったら `onLink(url, true)`、当たらない・`canOpen` が断った・上限で移れなければ `onLink(url, false)` を呼ぶ（`onLink` の既定は何もしない）。
  - ホストは開いた値を覚え、同じ値のままなら開き直さない（描き直し・ほかの引数の変化・タブの並びが変わった作り直し・保存から戻ったとき）。
  - `link` が `null` になったら忘れるので、同じ URL を続けて開くには、アプリが `onLink` で `link` を `null` に戻す。
  - 最後に入れた値が勝ち、開く前に別の値・`null` に変わった URL は開かず、`onLink` も呼ばない。開いていない `link` はホストが保存しない。
  - `SduiNavigationHost` は表を `links`（既定は空）で受ける。

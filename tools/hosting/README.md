# JsonUI 配信（Cloudflare Worker）

JsonUI の画面ドキュメントを保存・公開し、アプリへ配信する Cloudflare Worker です。Web エディタ（`tools/editor`）の静的ファイルも同じ Worker から返すので、エディタと API は同じ場所（オリジン）に置かれます。

- 中身は版ごとに不変で、中身の sha256 が名前です。「下書き」と「公開中」は、その版を指す札だけを入れ替えます。公開も巻き戻しも札の張り替え 1 回です。
- 保存先は D1（Cloudflare の SQLite）だけです。表は `migrations/` にあります。
- 保存の前に、JsonUI の JSON Schema（`schema/jsonui.schema.json`）・大きさ（256 KB）・入れ子の深さ（64 段）で検査します。有限でない数（`1e400`）と ±2^53 以上の整数は、保存すると値が変わるので受けません。Workers は実行時にコードを作れないので、検査関数は `pnpm run generate` で前もって `src/generated/` に作ります（リポジトリには入れない）。

## API

配信（誰でも読める。GET だけ）:

| パス | 返すもの | キャッシュ |
| --- | --- | --- |
| `GET /v1/manifest` | 公開中の全画面 `{ "screens": { 名前: { "hash", "version" } } }`。テーマを公開していれば `"theme": { "hash" }`、アプリの骨格を公開していれば `"apps": { 名前: { "hash", "version" } }`、部品の束を公開していれば `"components": { 名前: { "hash", "version" } }`、名前付きのテーマを公開していれば `"themes": { 名前: { "hash", "version" } }` も。試す版（下の「段階的な公開」）のある画面は `"rollout": true` が付く | 30 秒・`ETag` |
| `GET /v1/screens/<名前>` | 公開中の画面ドキュメント（試す版があれば、条件に合う端末にはそちら）。どちらを返したかは `X-JsonUI-Variant`（`published`・`rollout`） | 30 秒・`ETag` は中身の sha256。試す版があれば `private`（端末だけ） |
| `GET /v1/screens/<名前>?channel=draft` | 下書き。`Authorization: Bearer <プレビュー用トークン>` が要る | しない |
| `GET /v1/theme` | 公開中のテーマ（仕様 15 節の JSON。アプリが `JsonUITheme.parse` で読む）。`?channel=draft` は画面と同じくプレビュー用トークンで下書き | 30 秒・`ETag` |
| `GET /v1/apps/<名前>` | 公開中のアプリの骨格（仕様 18 節の JSON。アプリが `JsonUIAppDocument.parse` で読み、`JsonUITabHost` で下のタブにする）。`?channel=draft` は画面と同じくプレビュー用トークンで下書き | 30 秒・`ETag` |
| `GET /v1/components/<名前>` | 公開中の部品の束（仕様 1.6 節の JSON。アプリが `JsonUIComponentLibrary.parse` で読み、画面の読み込みに渡す）。`?channel=draft` は画面と同じくプレビュー用トークンで下書き | 30 秒・`ETag` |
| `GET /v1/themes/<名前>` | 公開中の名前付きのテーマ（仕様 15 節の JSON）。アプリの骨格の `theme` が指す名前で、ブランドの違うアプリを 1 つの配信で扱う。骨格が `theme` を書かなければアプリは既定の `/v1/theme` を使う。`?channel=draft` は画面と同じくプレビュー用トークンで下書き | 30 秒・`ETag` |
| `GET /v1/blobs/<sha256>.json` | 公開されたことのある版の中身 | 1 年・`immutable` |

管理（Cloudflare Access でログインした人だけ。Worker が Access の署名を自分で検証する）:

| パス | すること |
| --- | --- |
| `GET /v1/admin/me` | ログイン中の人 |
| `GET /v1/admin/screens` | 全画面の札 |
| `GET /v1/admin/screens/<名前>` | 札・下書きの中身・履歴 |
| `PUT /v1/admin/screens/<名前>/draft` | 下書きを保存する（本文は画面ドキュメント）。`If-Match: "<読んだ下書きのハッシュ>"` を付けると、別の保存で変わっていたら 412 で断る |
| `POST /v1/admin/screens/<名前>/publish` | `{"hash": 今の下書きのハッシュ}` を公開する。下書きが変わっていれば 409 |
| `POST /v1/admin/screens/<名前>/rollback` | `{"hash": 過去に公開した版}` に戻す（試す版も止める） |
| `PUT /v1/admin/screens/<名前>/rollout` | 試す版を置く・条件を変える。本文は `{"hash": 今の下書きか今の試す版, "percent": 1〜100, "minAppVersion"?: "1.2", "platforms"?: ["ios", "android", "web"]}`。公開中の版の無い画面・公開中と同じ版は 409 |
| `DELETE /v1/admin/screens/<名前>/rollout` | 試す版を止める（全員に公開中の版を返す） |
| `DELETE /v1/admin/screens/<名前>` | `{"hash": 今の下書き}` を名指しして画面を消す（下書き・公開・キャンバスの位置。配信と manifest からも消える）。下書きが変わっていれば 409。公開したことのある版の中身（`/v1/blobs`）と履歴は残り、同じ名前で作り直すと前の履歴が続けて見える |
| `GET /v1/admin/theme` | テーマの札・下書きの中身・履歴（まだ無ければ 404） |
| `PUT /v1/admin/theme/draft`・`POST /v1/admin/theme/publish`・`POST /v1/admin/theme/rollback` | テーマの下書き・公開・戻す（画面と同じ決まり。本文はスキーマの `$defs/theme` で検査し、64 KB まで）。テーマは 1 つだけで、消す操作は無い |
| `GET /v1/admin/apps`・`GET /v1/admin/apps/<名前>` | アプリの骨格の札の一覧・1 つの札と下書きの中身と履歴 |
| `PUT /v1/admin/apps/<名前>/draft`・`POST …/publish`・`POST …/rollback`・`DELETE /v1/admin/apps/<名前>` | アプリの骨格の下書き・公開・戻す・消す（画面と同じ決まり。本文はスキーマの `$defs/app` で検査し、16 KB まで）。画面の一覧・manifest の `screens` には出ない |
| `GET /v1/admin/components`・`GET /v1/admin/components/<名前>`・`PUT …/draft`・`POST …/publish`・`POST …/rollback`・`DELETE /v1/admin/components/<名前>` | 部品の束の一覧・下書き・公開・戻す・消す（アプリの骨格と同じ決まり。本文はスキーマの `$defs/componentLibrary` で検査し、256 KB まで）。リリースの札の `kind` は `components` |
| `GET /v1/admin/themes`・`GET /v1/admin/themes/<名前>`・`PUT …/draft`・`POST …/publish`・`POST …/rollback`・`DELETE /v1/admin/themes/<名前>` | 名前付きのテーマの一覧・下書き・公開・戻す・消す（アプリの骨格と同じ決まり。本文はテーマと同じ検査）。リリースの札の `kind` は `namedTheme` |
| `GET /v1/admin/tests`・`GET /v1/admin/tests/<画面名>`・`PUT …/draft`・`POST …/publish`・`POST …/rollback`・`DELETE /v1/admin/tests/<画面名>` | 画面のテスト（#1159。エディタの右の欄「テスト」）の一覧・下書き・公開・戻す・消す（画面と同じ決まり）。本文は jsonui-test.jar が読むファイルの形 `{"screen": 画面名, "tests": [テスト…]}`（`screen` は札の画面名と同じ、テストは `steps` を持つオブジェクトで 200 個まで、256 KB まで）。アプリには配らない（配信の API・manifest に出ない）。画面を消すとテストの札も消える。リリースの札の `kind` は `tests` |
| `GET /v1/admin/releases`・`GET /v1/admin/releases/<id>` | リリース（下の「リリース」）の新しい順の一覧（50 件まで）・1 件 |
| `POST /v1/admin/releases` | まとめて公開する。本文は `{"note"?: "メモ（500 文字まで）", "entries": [{"kind": "screen", "name": "home", "hash": "…"}, {"kind": "theme", "hash": "…"}, {"kind": "app", "name": "shop", "hash": "…"}]}`（1〜200 個、同じ札は 1 回まで）。1 つでも合わなければ何も公開せずに 409（合わなかった札は `conflicts`） |
| `POST /v1/admin/releases/<id>/rollback` | そのリリースをまとめて戻す（本文は `{"note"?: "…"}`）。後で公開し直した・消した札があれば何も戻さずに 409、もう戻してあれば 409（`alreadyReverted`） |
| `GET /v1/admin/locales`・`GET /v1/admin/locales/<元の札>@<言語タグ>`・`PUT …/draft`・`POST …/publish`・`POST …/rollback`・`DELETE …` | 画面・アプリの骨格・部品の束の言語の版（下の「言語の版」）の一覧・下書き・公開・戻す・消す（画面と同じ決まり） |
| `GET /v1/admin/translations`・`GET /v1/admin/translations/<言語タグ>`・`PUT …/draft`・`DELETE …` | エディタの翻訳の画面の訳の表（下の「言語の版」）。下書きだけで、公開しない・配らない |
| `POST /v1/admin/preview-tokens` | 下書きを読むトークン（24 時間）を発行する |
| `GET /v1/admin/board` | エディタのキャンバスの枠の位置 `{"positions": {"<名前>": {"x": 数, "y": 数}}}`（今ある画面の分だけ） |
| `PUT /v1/admin/board/positions` | 枠の位置をまとめて書く（本文は上と同じ形。一度に 500 画面・座標は絶対値 10,000,000 まで。書かなかった画面の位置はそのまま。1 つでも読めなければ何も書かずに 400） |
| `GET /v1/admin/meta` | エディタで画面・部品の束を整理する情報（#999）`{"meta": {"<札の名前>": {"tags": [...], "startsAt": 日時か null, "endsAt": 日時か null, "archivedAt": 日時か null, "actor", "updatedAt"}}}`（今ある札の分だけ。部品の束は `_components.<名前>`）。配信には出さない |
| `PUT /v1/admin/meta` | まとめて書く（本文は `{"meta": {"<札の名前>": {"tags"?, "startsAt"?, "endsAt"?, "archived"?: true か false}}}`。書いた項目だけを変える。タグは 1 つ 40 文字・20 個まで、日時は時差付きの ISO 8601。一度に 500 個まで。1 つでも読めなければ 400、書いた後の公開期間が逆になる札があれば 409 で、どちらも何も書かない） |

### 段階的な公開

画面ごとに、公開中の版とは別の「試す版」を 1 つ置き、条件に合う端末にだけ返せます（#223）。条件は端末が送る見出しで決めます。どれも任意で、送らない端末には、その条件の付いた試す版を返しません。

| 見出し | 中身 | 使う条件 |
| --- | --- | --- |
| `X-JsonUI-Bucket` | 割り振りの ID。アプリを入れたときにアプリが作る乱数（英数字・`-`・`_` の 8〜128 文字。UUID でよい）。個人を特定できる値（アカウントの ID・メールなど）は送らない | `percent`（画面名と合わせてハッシュし、0〜99 の組に割る。同じ端末はいつも同じ側。100% なら ID が無くても返す） |
| `X-JsonUI-App-Version` | アプリの版（`1.2.3` のような数字の区切り） | `minAppVersion`（この版より古いアプリには返さない。新しい部品を使う版を古いアプリに出さない） |
| `X-JsonUI-Platform` | `ios`・`android`・`web` | `platforms` |

- 試す版を全員に広げるときは、そのハッシュを `publish` に渡します（試す版は止まり、公開の履歴に残る）。問題が出たら `DELETE …/rollout` で止めるか、`rollback` で戻します（どちらも全員に公開中の版を返す）。
- 試す版がある間は、画面の応答を共有のキャッシュに置かせません（`Cache-Control: private`・`Vary`）。止めた後は 30 秒のキャッシュに戻ります。
- 計測で比べるときは、応答の `X-JsonUI-Variant` か `ETag`（版のハッシュ）をアプリが `track` の値に入れます。
- 試す版は公開したことのない版なので、`/v1/blobs` には出ません。

### 言語の版

画面・アプリの骨格・部品の束に、言語ごとの版を置けます（#1626。仕様 16 節）。言語を付けずに作ったものが「元の版」で、言語の版は札 `_locale.<元の札>@<言語タグ>` に置きます（元の札は画面名・`_app.<アプリ名>`・`_components.<束の名前>`。管理 API は `/v1/admin/locales/<元の札>@<言語タグ>`。下書き・公開・戻す・消す・リリースは画面と同じ。リリースの札の `kind` は `locale`）。

- 配信の `GET /v1/screens/<名前>`・`/v1/apps/<名前>`・`/v1/components/<名前>` は、`?locale=` か `Accept-Language` で版を選びます（規則は `src/locale.ts`、表は `schema/samples/locale/match.json`）。合う版が無ければ元の版です。選んだ言語は `Content-Language` に入れ、言語の版のある画面は `Vary: Accept-Language` を付けます。
- 元の版の言語は Worker の変数 `BASE_LOCALE`（`wrangler.jsonc`。今は `ja`）。その言語を先に望む端末には、ほかの言語の版があっても元の版を返します。
- 言語タグは形をそろえて書きます（`en-us` は 400 で、そろえた形 `en-US` を返す）。元の画面が無い言語の版は置けず、元の画面を消すと言語の版の札も消えます。
- 言語の版は試す版（段階的な公開）を持ちません。古いライブラリのアプリ向けの版の選び方（下）は、言語の版ごとに同じように働きます。
- 訳の表 `_translations.<言語タグ>`（`{"version": 1, "entries": {<元の札>: {<JSON Pointer>: {"source": 原文, "text": 訳, "owner"?: 部品}}}}`、1 MiB まで）は、エディタの翻訳の画面が訳したときの原文を覚えて、元の文が変わった訳を見分けるのに使います。配る訳は言語の版が持ちます。
- manifest の画面・`apps`・`components` に、公開中の言語の版の言語タグを `locales` で出します（`hash` は元の版なので、`locales` のある画面はハッシュだけで取り直しを省かない）。

### 古いライブラリのアプリ

下書きを置くとき、中身ごとに「読めるライブラリの一番古い版」を記録します（能力表 `schema/capabilities.json` の `since` の最大。計算はエディタの `src/release-library.ts` と同じ。#1068）。アプリが `X-JsonUI-Library-Version`（ライブラリの版。Swift `JsonUI.version`・Kotlin `JsonUI.VERSION`）を送ると、公開中（か試す版）がその版で読めないときは、公開・巻き戻しで配ったことのある版のうち読める一番新しいものを返します（`X-JsonUI-Variant: fallback`）。読める版が無ければ `406 libraryTooOld`（本文の `minLibrary` が要る版）で、アプリは同梱・手元の版で描きます。

- 見出しを送らないアプリ・読めない値（`x.y.z` でない）には、今までどおり公開中の版を返します。
- 画面・骨格・部品の束・テーマのどれも同じです。下書きのプレビュー（`?channel=draft`）は選びません。
- 応答は `Vary: X-JsonUI-Library-Version` を付けます。manifest のハッシュは公開中の版のままなので、古いライブラリのアプリでは手元のハッシュと合わず、取り直しが省けません（30 秒のキャッシュの中で取り直す）。
- 列を足す前に置いた中身は、最初の版（0.1.0）で読めるものとして扱います。同じ中身を置き直すと、そのときの能力表で計算し直します（能力表に `since` を書き足したら、公開中の中身を置き直すと列が直ります）。
- 探すのは新しい方から 50 版までです。画面を消して同じ名前で作り直したら、消した後の公開・巻き戻しからだけ選びます（管理者の `rollback` は前の履歴も使えます）。
- 選ぶのは札（画面・骨格・部品の束・テーマ）ごとですが、画面は部品の束と組み合わせて選びます（#1083）。部品の束のどれかがそのアプリに古い版で配られるか、画面が古い版に戻るときは、画面の版のうち「使う束の部品（画面の `components` に無い `@component/名前`）が、そのアプリに配る束の版のどれかにある」ものから一番新しいものを返します（束を今の版で読めるアプリと見出しの無いアプリには、今までどおり公開中の版）。読める版の無い束はそのアプリに配らないので、その束の部品は揃わないものとして扱います。突き合わせるのは配信の束のどれかの公開済みの版が定義したことのある名前だけです（アプリが同梱した束の部品・定義の無い部品は見ない）。揃う版が無ければ `406 libraryTooOld`（`reason: "componentsMissing"`、`missing` に足りない部品）です。
- 骨格・テーマとの組み合わせ、束の部品が別の束の部品を使うことは見ません。組み合わせを選ぶときだけ本文を読みます（公開の時には記録しない）。ライブラリの版を送るアプリの画面の取得では、公開中の束の要る版を引くクエリが 1 回増え、束が古い版に戻るアプリでは取得のたびに束と画面の本文を読みます。

### リリース

いくつかの札（画面・テーマ・アプリの骨格）を、1 回でまとめて公開し、まとめて戻せます（#719）。互いを指す画面（一覧と詳細、骨格のタブと画面）を片方だけ公開して、端末に食い違った組み合わせを見せないためのものです。

- 入れる版は、札ごとに今の下書き・今の試す版（段階的な公開）・今の公開中の版のどれか（公開中と同じ札は何も変えずに入る）。1 つでも違えば（読んだ後に別の保存があった・札が無い）、1 つのトランザクションごと取り消して何も公開しません。
- 張り替えた札は、画面ごとの `publish` と同じく履歴に「公開」を足し、試す版を止めます。画面ごとの `rollback` の行き先にもなります。
- 戻すと、リリースの前に公開していた版に戻し、前に公開していなかった札は公開をやめます（下書きは残る。配信と manifest から消える）。戻した札の試す版も止めます。戻せるのは、どの札も今の公開中がそのリリースの版のままのときだけで、1 つのリリースを戻せるのは 1 回です。戻したこと自体も 1 つのリリース（`kind: "rollback"`・`reverts`）として残ります。
- 画面ごとの `publish`・`rollback` はそのまま使えます（リリースには残らない）。

### 書き出し

版の正本は D1 です。Git の道具で差分を見られるように、また D1 を失ったときに戻せるように、6 時間ごとにファイルにして `hosting-export` のブランチへ commit します（#720。`.github/workflows/deploy-hosting.yml` の export のジョブ。手動実行で task に `export` を選んでもすぐ動く）。D1 は読むだけで、Git から D1 へは取り込みません。

Cloudflare の鍵は使いません。ジョブは配信用の Worker（`jsonui-cdn`）の `GET /v1/export` を、GitHub Actions の OIDC トークン（`aud` は `jsonui-hosting-export`）を付けて読みます。Worker は GitHub の公開鍵で署名を確かめ、リポジトリ（設定 `EXPORT_REPOSITORY` と、取り直せない数字の ID `EXPORT_REPOSITORY_ID`。`scripts/deploy.mjs` が配信用にだけ入れる）・`refs/heads/main`・workflow `deploy-hosting.yml`・きっかけ（手動実行・定期実行）が合うときだけ返します（`src/github-oidc.ts`）。Worker は札・リリースなどを先に返し、本文は `?bodies=<ハッシュ>,…` で 20 個ずつ返します（1 回の応答を小さく保つ）。ファイルへの整形はジョブ側（`src/export.ts` の `exportFiles`）で行い、取っている間に札が変わって本文が欠けたら、書かずに次の回に回します。

- `index.json`：札ごとの下書き・公開中のハッシュ・更新時刻・試す版と、新しい順のリリース（1000 件まで）
- `screens/<名前>.draft.json`・`screens/<名前>.published.json`、`theme.*.json`、`apps/<名前>.*.json`、`screen-tests/<画面名>.*.json`（画面のテスト。jsonui-test.jar がそのまま読む形）：中身（2 字下げで整形）
- `board.json`：エディタのキャンバスの枠の位置
- `meta.json`：エディタで画面・部品の束を整理する情報（タグ・公開期間・アーカイブ。#999）

D1 を失ったときは、空の D1 に表を当て直してから（デプロイで当たる）、書き出した `*.draft.json` を管理 API の `PUT …/draft` で置き、`index.json` の `publishedHash` の札を `POST /v1/admin/releases` でまとめて公開します。整形を外して詰めた JSON は保存した本文と同じなので、同じハッシュになります（公開中と下書きが違う札は、先に `*.published.json` を下書きに置いて公開し、そのあと `*.draft.json` を置く）。履歴（events）とリリースの記録は戻りません。

管理 API の書き込みは `Content-Type: application/json` だけを受け、別のサイト（`Origin` が違う）からの要求は断ります。画面名は英数字で始まり、英数字・`-`・`_` の 64 文字までです。

## 手元で動かす

Node 22.18 以上。Cloudflare のアカウントは要りません（手元の模擬環境で動きます）。

```sh
pnpm install --frozen-lockfile                              # リポジトリの直下のワークスペースごと入れる
(cd ../editor && pnpm run build)                            # エディタの静的ファイル
echo 'AUTH_MODE=insecure-local' > .dev.vars                  # localhost からの管理 API だけ認証を飛ばす
pnpm run dev                                                # http://localhost:8787
```

`AUTH_MODE=insecure-local` は、要求の宛先が `localhost`・`127.0.0.1`・`[::1]` のときだけ効きます。`.dev.vars` は `wrangler deploy` で送られません。`AUTH_MODE` を `wrangler.jsonc` の `vars` や Cloudflare の設定に書かないでください。また、この設定のまま `wrangler dev --ip 0.0.0.0` などで他の機械から届くようにしないでください（宛先の名前は送る側が決められるので、同じネットワークの機械から管理 API を使えてしまう）。

Cloudflare に置いた Worker では、Access の設定（`ACCESS_TEAM_DOMAIN`・`ACCESS_AUD`）が無ければ管理 API は全部断ります。認証で断った理由はログにだけ出し、応答には出しません。

```sh
pnpm run typecheck
pnpm test       # Node の SQLite（node:sqlite）で D1 の代わりをして API を回す
pnpm run build  # バンドルだけ作る（デプロイしない）
```

## Cloudflare に置く

main に入ると、Cloudflare の Workers Builds が `scripts/deploy.mjs` で置きます。同じコードから Worker を 2 つ置きます。

| Worker | 返すもの | 門 |
| --- | --- | --- |
| `jsonui-editor` | エディタ・管理 API・配信 API | Access（許可したメールだけ） |
| `jsonui-cdn` | 配信 API だけ（`ROLE=public`）と、D1 の書き出し `GET /v1/export` | なし（アプリが読む。書き出しは GitHub Actions の OIDC トークンを Worker が確かめる） |

スクリプトは、D1 のデータベースと表、Access のアプリと許可するメールの設定も合わせます。エディタの静的ファイルには `assets/_headers` のヘッダー（`frame-ancestors 'self'`）を付け、別のサイトの iframe には入れさせません。別のサイトに埋め込む（`?embed=1`）ときは、エディタのビルドを埋め込む側のサイトに置きます。

最後に、リポジトリの見本（`tools/editor/samples` の画面・テーマ・アプリの骨格と、`tools/editor/screen-tests` の画面のテスト。テストは札 `_tests.<画面名>`）のうち、公開中から変わったものを公開します（`scripts/publish-samples.ts`）。

そのあと、本物の D1 でまとめて公開と戻すを 1 回だけ確かめます（`scripts/release-check.ts`）。見本のアプリが読まない画面 `release-check` をリリースで公開して戻し、画面を消して、リリースの記録だけを残します（書き出しの `index.json` に載る）。済んでいれば記録を読むだけで何もしません。

### 見本の自動の公開

main に入ると、Worker を置いた後に、見本を 1 つずつ検査して公開します。エディタの管理 API と同じ検査（`src/document.ts`）・同じ札の張り替え（`src/store.ts`）を使い、D1 へは Cloudflare の API（`src/d1-http.ts`）で届きます。鍵はデプロイと同じトークン（D1 の権限）だけで、Access の門は通りません。

| 見本 | 配信 |
| --- | --- |
| `samples/<アプリ>/<画面名>.json` | `/v1/screens/<画面名>` |
| `samples/<名前>.theme.json`（どの骨格の `theme` も指していないもの。1 つだけ） | `/v1/theme` |
| `samples/<名前>.theme.json`（どれかの骨格の `theme` が `<名前>` を指すもの） | `/v1/themes/<名前>` |
| `samples/<アプリ>.app.json` | `/v1/apps/<アプリ>` |
| `samples/<名前>.components.json` | `/v1/components/<名前>`（画面より先に公開する） |

何をするかは中身の sha256 で決めます（`src/publish.ts` の `planEntry`）。git の差分ではなく公開中の版と比べるので、ビルドが飛んでも次のビルドで追いつきます。

| 配信の今の状態 | すること |
| --- | --- |
| 公開中も下書きもリポジトリと同じ | 何もしない |
| 公開中はリポジトリと同じで、エディタで直した下書きがある | 何もしない（リポジトリは変わっていないので、エディタの下書きを残す） |
| まだ無い・公開中から変わった | 下書きに入れて公開する |
| 公開中から変わり、エディタの公開していない下書きもある | リポジトリで上書きして公開する（見本はリポジトリが正）。上書きした下書きの中身は消えず、エディタの右の欄の履歴に「下書き」として残る。ログにハッシュを出す |
| 読んだ後にエディタで保存・作成された | 触らずに失敗として報告する（次のビルドでやり直す） |

検査で断った見本・失敗した見本があればビルドを失敗にします（ほかの見本の公開は続けます）。履歴の「誰が」は `repo (main <コミット>)` です。main 以外のビルドだと分かるとき（`WORKERS_CI_BRANCH`・`GITHUB_REF`）は公開しません。リポジトリに無い画面（エディタだけで作った画面）には触らず、見本のファイルを消しても配信からは消しません（消すのはエディタで）。

手元で見本が配信の検査を通るかだけを確かめるには、`node --experimental-strip-types scripts/publish-samples.ts --check` を回します（鍵は要りません。`pnpm test` も同じことを確かめます）。

### Workers Builds の設定

GitHub のリポジトリとつなぐのは `jsonui-editor` だけです（スクリプトが `jsonui-cdn` も置くので、`jsonui-cdn` はつながない）。

| 項目 | 値 |
| --- | --- |
| ブランチ | `main`（ほかのブランチのビルドは切る） |
| ルートディレクトリ | `/`（リポジトリの直下。pnpm のワークスペースとロックファイルがここにあり、Workers Builds が直下の `package.json` の `packageManager`（pnpm 11.28.11）で `pnpm install` する。pnpm 11 なので `pnpm-workspace.yaml` の `allowBuilds` が効き、依存の install スクリプトは走らない） |
| ビルドのコマンド | `pnpm --filter jsonui-editor run build && pnpm --filter jsonui-hosting run generate` |
| デプロイのコマンド | `node tools/hosting/scripts/deploy.mjs` |
| API トークン | D1 と Access も触れる自分のトークン（自動で作られるトークンは Workers の権限だけなので足りない） |
| ビルド変数とシークレット | シークレット `CLOUDFLARE_API_TOKEN`・`CLOUDFLARE_ACCOUNT_ID`・`ACCESS_ALLOWED_EMAILS`（カンマ区切り）。変数 `ACCESS_TEAM_DOMAIN`（任意。`<チーム名>.cloudflareaccess.com`。スクリプトは API で実際の値を先に調べ、調べられないときだけこれを使う） |
| ビルドの対象のパス | `tools/hosting/*`・`tools/editor/*`（見本 `tools/editor/samples` を含む）・`schema/*`・`package.json`・`pnpm-lock.yaml`・`pnpm-workspace.yaml` |

Workers Builds では、シークレットが足りないとビルドを失敗にします（置かずに成功に見えないように）。

GitHub Actions の「Deploy hosting」（`.github/workflows/deploy-hosting.yml`）は手動実行だけの予備です。鍵は GitHub の Environment「cloudflare」の Secrets に置き、main からしか読めません。使わないなら Secrets は消して構いません（そのときは何もせずに終わります）。

アカウント ID・データベースの ID・Access の値・メールアドレスはリポジトリに置きません。`wrangler.jsonc` の `database_id` は仮の値で、スクリプトが実際の値を入れた設定（`*.generated.json`、リポジトリに入れない）を作って使います。手で `wrangler deploy` しないでください（名前 `jsonui-hosting` で手で置いた Worker があれば、Access の門が無いまま残るので、ダッシュボードで消してください）。

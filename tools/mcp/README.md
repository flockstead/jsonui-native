# jsonui-mcp（JsonUI の MCP サーバ）

AI（Claude など）が JsonUI の画面ドキュメント（JSON）を作るための MCP サーバ。2 つの使い方がある。

- **HTML の取り込み**（#1038）：HTML のページ（キャンペーン・セールのランディングページなど）を画面ドキュメントに取り込む。
- **言葉から組む**（#1262）：「冬のセールの LP」のような言葉から、使う人の AI が部品・テーマ・見本を読んで画面を組み、検査が通るまで直す。JsonUI の側には AI を持ち込まず、AI が読む・確かめる道具だけを出す。

以下は HTML の取り込みの説明。言葉から組むための道具は「[組むための参照の道具](#組むための参照の道具)」。

HTML のページを、JsonUI の画面ドキュメントに取り込む。
Claude などの AI から「この URL を JsonUI の画面にして」と頼める。写し方は Web エディタの HTML の取り込み（`tools/editor/src/html-*.ts`）をそのまま使うので、エディタで取り込んだ画面と同じ JSON になる。

基本は機械的な変換。写せなかったもの・近い形にしたものは `warnings` に、スキーマには通るが画面が成り立たない所は `checkIssues` に出るので、そこだけを人か AI が判断して直し、`check_jsonui` で確かめる。

## 道具

| 道具 | 入力 | 出力 |
| --- | --- | --- |
| `html_to_jsonui` | `url`（http・https）か `html`（と、相対の画像・CSS を読む元の `baseUrl`）。`scripts`（ページの JS を動かすか、既定 true）・`dismissPopups`（窓・クッキーの帯を閉じるか、既定 true）・`fonts`（アプリに登録した書体の名前） | 1 つ目のテキストは要約。`structuredContent`（と 2 つ目のテキスト）は `document`・`warnings`・`schemaProblems`（JSON Schema に合わない所）・`checkIssues`（公開の前の検査で見つかったもの。この 1 画面だけを見る）・`stats`（部品の種類ごとの数・元の箱の数）・`notes`（読み込みの途中で分かったこと）の JSON |
| `snapshot_to_jsonui` | ブラウザで読んだ箱の木（エディタ・一括変換の道具の `snapshot.json` の中身）と `baseUrl`・`fonts` | 同じ形。ブラウザを使わずに取り込み直す |
| `check_jsonui` | 画面の組 `screens`（名前 → 画面ドキュメント）と、あれば骨格 `app`、`checkRoutes`（画面の間の検査をするか、既定 true。false は組に無い画面への遷移・結果の受け渡し・`env.route` の `params` の検査を全部止める）、`otherScreens`（組に入れていないがアプリに在る画面の名前。それらへの遷移だけを在るものとして、ほかの検査は続ける）。アプリに合わせて `check-screens` と同じ選択肢も渡せる：`functions`・`components`・`actions`（アプリが登録した関数・カスタムコンポーネント・受けるアクション）、`library`（届けるアプリの一番古いライブラリの版）、`capabilities`（アプリの能力宣言）、`data`（データの契約）、`componentLibrary`（部品の束） | 画面ごとの `schemaProblems`、エディタの公開・`check-screens` と同じ公開の前の検査の `checkIssues`、渡した選択肢を読めなかった所 `optionErrors`、画面ごとに要るライブラリの版 `libraries`（`version` と、その版を決めた能力 `decidedBy`。画面が使う部品の一覧ではない）、確かめなかったこと `notes`（骨格が無い・開く所が組に無いので `env.route` の `params` を見ていない画面など）。スキーマの問題は、いくつかの形のどれかの値では直す所の誤りだけを残し、知らないキーには使えるキーを添える。組んだ・取り込んだ画面を直したあとに確かめる |
| `run_jsonui_screen_tests` | 画面ドキュメント `screen` と、画面のテスト `tests`（配列か `{screen, tests}`。書式は `docs/spec/screen-tests.md`）、あれば `data`（データの契約。当たるデータソースを見本の応答から始める）・`componentLibrary`（部品の束） | テストごとの `passed` と失敗（手順・確かめ・先・説明と、それを 1 行にした文）。実行器はエディタの TS の実装で、`jsonui-test.jar`・両実装と同じ判定 |
| `explore_jsonui_screen` | 画面ドキュメント `screen`、あれば `data`（データの契約。見本の応答も届く値としてたどる）・`componentLibrary`（部品の束）・`given`（初めの様子 `{state?, data?, env?}`）・上限 `maxDepth`・`maxStates`・`maxRuns` | 状態をたどる検査（`docs/spec/screen-explore.md`）で見つけたもの（種類・場所・一番短い手順と、そのまま `run_jsonui_screen_tests` に渡せる `test`）・たどった状態の数・打ち切ったかと当たった上限の名前（`truncatedBy`）。候補の値が無く値を入れずにたどった入力（`notExplored`。範囲を選ぶ slider・calendar、min・max の無い datePicker、選択肢の無い picker、bind の読めない入力）。`jsonui-test.jar explore` を子のプロセスで呼ぶので、jar があるときだけ出る（下の「動かし方」） |
| `render_jsonui_screen` | 画面ドキュメント `screen`、`platform`（`ios`・`android`）・`scheme`（`light`・`dark`）・`theme`（骨格のテーマ）・`componentLibrary`（部品の束）・`data`（データの契約）・`state`（画面の state の初めの値に重ねる）・`dataStates`（データソースの名前 → 取得の様子 `{status, value, error}`。画面のテストの `given.data` と同じ形で、`async` の読み込み中・失敗を撮る）・`env`（式の env の値。`data`・`dataStates`・`env` のどれかを渡すと、画面の本体の `onAppear` の `setState`（と `if`・`call`）を見本のデータ・env で 1 回当ててから描く。取得・遷移は走らせない）・`pages`（撮る枚数、8 まで） | 幅 390・高さ 844 の PNG（MCP の画像）。エディタのキャンバスと同じ見本の描画（`tools/editor/src/preview-page.tsx`）で撮り、2 枚目からは画面の中のいちばん長いスクロールを 1 画面ずつ送る。見た目の正は実機。データソースは取得せず、`data` を渡せば request が契約に当たるものを見本の応答（`initial` に入れた写し）で描き、無ければ目印を出す。`env` を渡さずに env を読む画面は、その所を目印で描いたと結果に書く。画像は届け先の制限を通して読む。見本の描画を先に `pnpm --filter jsonui-editor run build:preview` でまとめておく |

結果は MCP の `structuredContent` に入れ、形を道具の `outputSchema` で宣言している（#1197）。`structuredContent` を読まない客のために、同じ JSON を 2 つ目のテキストにも入れる。失敗（`isError`）は理由のテキストだけで、`structuredContent` は無い。道具の性質の注釈（`annotations`）は 3 つとも `readOnlyHint`（手元の物もページも変えない）で、外のページを開く `html_to_jsonui` だけが `openWorldHint`。

`html_to_jsonui` は Chromium にページを幅 390px（スマホの縦）で描き、窓を閉じ、下まで送って遅れて読む中身を出し、タイマーと動きを止めてから読む。

## 組むための参照の道具

AI が JsonUI の書き方を読む道具。中身はサーバを立ち上げたときにリポジトリの正本（能力表 `schema/capabilities.json`・JSON Schema・仕様 `docs/spec`・エディタの部品の一覧 `tools/editor/src/catalog.ts` とテンプレ `templates.ts`・見本 `tools/editor/samples`）から組み立てるので、部品を足せば（サーバを立ち上げ直すと）そのまま道具にも出る。どれも手元のファイルを読むだけ（`readOnlyHint`）。

| 道具 | 入力 | 出力 |
| --- | --- | --- |
| `jsonui_overview` | なし | 組み込みの部品（type・名前・短い説明・使える版）、どの部品にも書ける見た目の指定、アクション（type・params）、式の関数（名前・引数の数）、テンプレ、見本の組、仕様の節の目次 |
| `describe_jsonui` | `component`・`action`・`function`・`template`・`format` のどれか 1 つ | 部品は props・列挙の値・JSON Schema の props・仕様の表の行と節・後から足した能力・使っている見本の画面と、見本の中の書き方（`snippet`。その部品の部品カタログの画面を先に見て、文書の順で最初の所。props・アクションは残し、2 段より下の子は `omittedChildren` の数にする）。ノードの直下に書けるイベント（`events`。その部品だけのもの `own` と、どの部品にも書ける `common`）。`icon` はアイコンの名前の一覧も。アクションは params・最小の見本・仕様の行、関数は引数の数・見本の呼び出し・仕様の行、テンプレは部品の木、`format`（`app-capabilities`＝アプリの能力宣言・`data-contract`＝データの契約）は使えるキー・JSON Schema・見本 |
| `read_jsonui_spec` | `file`（`schema-v1`・`screen-tests`・`screen-loading`・`screen-explore`。既定 `schema-v1`）、`section`（番号か見出しの言葉。省くと見出しの一覧） | 節の本文（次の同じか上の段の見出しまで）。4 万字を超える節は切って `truncated`、小さい節を `subsections` で出す |
| `list_jsonui_examples` | なし | 見本の組ごとの骨格・テーマ・部品の束・画面・画面のテストの名前 |
| `read_jsonui_example` | `name`（`list_jsonui_examples` が出した名前か、データの契約の見本 `contract`）、`pointer`（JSON Pointer。省くと全体） | その JSON。出した名前のほかは読まない（パスを組み立てさせない）。詰めて 5 万字を超えるものは、上の段のキーを添えて断るので `pointer` で分けて読む |

## 手順の prompt

`import_html_page`（引数 `url`・`screen`、どちらも省ける）は、AI に渡す取り込みの手順。`html_to_jsonui` で機械的に取り込み、`warnings` と `checkIssues` に出た所だけを「そのままでよい・JsonUI の部品に置き換える・アプリが受け持つ」に分けて直し、`check_jsonui` で確かめてから、直したもの・直さなかったものを報告させる。読み上げの名前が無い押せる部品（`a11y`）は、ページの中の言葉（中の画像の alt・行き先の見出し・近くの文字）があればそれを `accessibilityLabel` に写させ、無ければ名前を作らずに件数と場所を報告させる。それ以外の部品・大きさ・色・文字には手を入れさせない。

## 配信に下書きを置く道具

`save_jsonui_draft`（`kind`＝`screen`・`app`・`components`・`theme`・`tests`、`name`、`document`、`replace`）は、組んだ物を配信（`tools/hosting`）の管理 API に**下書きとして**置く。公開はしない（人がエディタで中身を見て公開を押す）。既定ではまだ無い名前にだけ置き（`If-None-Match: *`）、もうあれば断る。`replace: true` のときだけ、今の下書きを読んでそのハッシュで置き換える（読んだ後に変わっていれば断る）。

環境変数 `JSONUI_HOSTING_URL`（エディタの住所。https か、手元の Worker の `http://localhost:8787`）があるときだけ道具を出す。認証は今の Access のまま、使う人本人のログインで通す（新しい鍵を作らない）：

```sh
cloudflared access login https://<エディタの住所>   # 一度だけ。ブラウザで Access にログインする
claude mcp add jsonui -e JSONUI_HOSTING_URL=https://<エディタの住所> -- node --experimental-strip-types --no-warnings tools/mcp/src/server.ts
```

置くたびに `cloudflared access token -app=<住所>` でトークンを取り、`cf-access-token` の見出しで送る（Access が本人のメールアドレスの署名を付けて Worker に渡すので、履歴には本人の名前が残る）。`cloudflared` を使えない所では、`JSONUI_HOSTING_TOKEN` にトークンを渡す。手元の Worker（`AUTH_MODE=insecure-local`）はトークン無しで呼ぶ。

## 言葉から組む手順（prompt と Skill）

`compose_jsonui_screen`（引数 `request`＝依頼の言葉、`screen`＝画面の名前、`example`＝テーマ・部品の束を借りる見本の組。`screen`・`example` は省ける）は、AI に渡す組み方の手順。依頼と材料を決める → 書き方を読む（`jsonui_overview`・`describe_jsonui`・見本・仕様）→ 良い画面の決まりで組む → `check_jsonui`・`run_jsonui_screen_tests`・`render_jsonui_screen` で確かめて直す → 画面とテストと、仮にしたもの・アプリが受け持つものを渡す、の順。依頼に無い値段・期間・会社名を作らせない。

本文は [`skills/jsonui-compose/SKILL.md`](skills/jsonui-compose/SKILL.md) と同じ。Claude Code では、このフォルダを `~/.claude/skills/`（かプロジェクトの `.claude/skills/`）に写すと Skill としても使える。

## 動かし方

リポジトリの直下で依存を入れる。写し方と検査はエディタの `src/html-*.ts`・`src/validate.ts` を読み、その依存（`ajv` など）はエディタの側から解かれるので、`--filter` で絞らずにワークスペース全体を入れる。

```sh
pnpm install --frozen-lockfile
```

画面を絵にする道具（`render_jsonui_screen`）を使うなら、エディタの見本の描画を 1 つのスクリプトにまとめておく（`tools/editor/dist-preview/preview.js` ができる。エディタを直したらまとめ直す）。

```sh
pnpm --filter jsonui-editor run build:preview
```

Chromium はこのパッケージに入れていない。次の順に探す。

1. 環境変数 `JSONUI_MCP_CHROMIUM` に書いた実行ファイル
2. Playwright が入れた Chromium（`pnpm --filter jsonui-mcp exec playwright-core install chromium` で入る）
3. 端末に入っている Chrome

どの道具も、知らない引数（綴り違いなど）は捨てずに引数の誤りで返す（入力の形も `additionalProperties: false`）。

状態をたどる道具（`explore_jsonui_screen`）を使うなら、Java（17 以上）と `jsonui-test.jar` を用意する。jar は環境変数 `JSONUI_TEST_JAR`、無ければ `kotlin/jsonui-test-cli/build/libs/jsonui-test.jar` を使い、Java は `JSONUI_JAVA`、無ければ PATH の `java` を使う。jar が無ければ道具を出さない（理由を標準エラーに出す）。

```sh
(cd kotlin && ./gradlew :jsonui-test-cli:cliJar)
```

Claude Code に足すときは、リポジトリの直下で:

```sh
claude mcp add jsonui -- node --experimental-strip-types --no-warnings tools/mcp/src/server.ts
```

会社・クラウドのプロキシの内側では、環境変数 `HTTPS_PROXY`（か `HTTP_PROXY`）と `NO_PROXY` を Chromium に渡す（Playwright の Chromium は自分では読まない）。プロキシの内側では名前をプロキシが引くので、手元で引けない名前は止めない（私的なアドレス・localhost の字面と、手元で引けて私的なアドレスに向く名前は止める）。

ほかの MCP の客（Claude のデスクトップなど）では、`command` を `node`、`args` を `["--experimental-strip-types", "--no-warnings", "<リポジトリ>/tools/mcp/src/server.ts"]` にする。標準出力は MCP の通信だけに使い、ログは標準エラーに出す。

## 届け先の制限

渡される URL・HTML と、描いたページの中身は信用できない入力として扱う。

- 開くのは http・https だけ。利用者名・パスワードの入った URL は開かない。
- 既定では、手元の機械・私的なアドレス（localhost・`10.0.0.0/8`・`192.168.0.0/16`・`169.254.0.0/16`・`198.18.0.0/15`・`fc00::/7`・NAT64・6to4 の中の私的なアドレスなど）へは、ページの中の画像・CSS・JS・XHR・WebSocket も含めて読みに行かない。名前は DNS で引いた先も見て、引けない名前も止める。自分の開発中のサイトを取り込むときだけ `JSONUI_MCP_ALLOW_PRIVATE=1` で許す。
- リダイレクトは Chromium に任せず、1 つずつ先を調べながらこちらでたどる（Chromium はリダイレクトの先を見せずにたどるため）。ページの文書がリダイレクトしたら、たどった先を `<base>` にして相対の URL を解く。
- Chromium のサンドボックスを付けて動かす。root で動くコンテナなど、サンドボックスが立たない環境だけ `JSONUI_MCP_NO_SANDBOX=1` で外す。
- Service Worker・ダウンロードは止める。1 回の取り込みは 120 秒で打ち切る。
- 道具の結果（`document`・`warnings`・`notes`）にはページの文字が入る。受け取った AI はデータとして扱い、そこに書かれた指示には従わない（道具の説明にも書いてある）。
- 残る穴：Node と Chromium は別々に名前を引くので、引くたびに違うアドレスを返す名前（DNS rebinding）は防ぎきれない。私的な網の中で動かすときは、網の側でも Chromium の外向きの通信を絞る。

## テスト

```sh
(cd tools/mcp && pnpm run typecheck && pnpm test)
```

ブラウザを使うテスト（`test/browser.test.ts`）は、Chromium が見つからなければ飛ばす。手元では `JSONUI_MCP_CHROMIUM` を渡して回す。

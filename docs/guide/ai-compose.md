# AI に言葉から画面を組ませる

「冬のセールの LP を、うちのテーマで」のような言葉から、使う人の AI（Claude など）に sdui-json-native の画面ドキュメントを組ませる手順です。
sdui-json-native の側に AI は入っていません。AI が部品・仕様・見本を読み、組んだ画面を検査・テスト・絵で確かめるための道具を、MCP サーバ [`tools/mcp`](../../tools/mcp/README.md) が出します。組み方の手順は prompt と Skill にしてあります。

## 1. 用意する

リポジトリの直下で、依存を入れ、絵を撮るための見本の描画をまとめます（`tools/editor` を直したら、まとめ直します）。

```sh
pnpm install --frozen-lockfile
pnpm --filter jsonui-editor run build:preview
```

絵を撮るには Chromium が要ります。`SDUI_MCP_CHROMIUM` に実行ファイルを書くか、Playwright の Chromium（`pnpm --filter sdui-mcp exec playwright-core install chromium`）か、端末の Chrome を使います。

状態をたどる検査（書いたテストの外の押し方・失敗の返事で崩れる所を探す）も使うなら、Java（17 以上）を入れて `sdui-test.jar` を作ります。jar が無ければ、その道具だけが出ません。

```sh
(cd kotlin && ./gradlew :sdui-json-native-test-cli:cliJar)
```

Claude Code に MCP サーバを足します。

```sh
claude mcp add sdui -- node --experimental-strip-types --no-warnings tools/mcp/src/server.ts
```

Skill としても使うなら、[`tools/mcp/skills/sdui-compose`](../../tools/mcp/skills/sdui-compose/SKILL.md) のフォルダを `~/.claude/skills/`（かプロジェクトの `.claude/skills/`）に写します。Skill を入れない客でも、MCP の prompt `compose_sdui_screen` に同じ手順が入っています。

## 2. 頼む

prompt を使うときは、`compose_sdui_screen` に依頼の言葉（`request`）と、画面の名前（`screen`）、テーマ・部品の束を借りる見本の組（`example`、例えば `catalog`）を渡します。Skill を入れたなら、ふつうに頼めば使われます。

> 冬のセールの LP を catalog のテーマで組んで。クーポンのコードをコピーできるボタンと、カテゴリーごとの入口、人気の商品の一覧を入れて。

AI は次の順に進めます。

1. 依頼と材料（テーマ・部品の束・データの契約・アプリの能力宣言）を決める
2. `sdui_overview`・`describe_sdui`・`read_sdui_example`・`read_sdui_spec` で書き方と見本を読む
3. 画面を組み、画面のテストを書く
4. `check_sdui`（公開の前の検査と同じ）・`run_sdui_screen_tests`（画面のテスト）・`explore_sdui_screen`（状態をたどる検査）・`render_sdui_screen`（iOS・Android、ライト・ダークの絵）で確かめ、通るまで直す
5. 画面とテストと、仮にした所・アプリが受け持つ所を渡す

値段・期間・会社名のように依頼に無い事実は作らず、仮の値として渡すように手順に書いてあります。

## 3. 自分のアプリに合わせる

見本の組でなく自分のアプリに合わせるときは、アプリの材料を AI に渡します。どれも `check_sdui` の選択肢と同じものです。

| 材料 | 何に効くか |
| --- | --- |
| 骨格（`app`）とほかの画面 | タブ・links・遷移先が本当にあるか |
| テーマ（`theme`。見本の組なら名前でもよい） | `@color/` などのトークンがテーマにあるか、絵の色 |
| 部品の束（`componentLibrary`） | `@component/` の部品の中身、絵 |
| データの契約（`data`、[書式](../../schema/data-contract.schema.json)） | 式が読むパスが応答にあるか、テストと絵で見本の応答を使う |
| 能力宣言（`capabilities`、[書式](../../schema/app-capabilities.schema.json)） | アプリが受ける custom・params・props・env |
| 届けるアプリのライブラリの版（`library`） | まだ使えない部品・アクションを使っていないか |

## 4. 配信に置く

組んだ画面は、配信の管理 API に**下書き**として置けます（`save_sdui_draft`。公開はしません）。中身を見てから、人が管理 API で公開します。

```sh
cloudflared access login https://<管理 API の住所>   # 一度だけ
claude mcp add sdui -e SDUI_HOSTING_URL=https://<管理 API の住所> -- node --experimental-strip-types --no-warnings tools/mcp/src/server.ts
```

認証は今の Access のまま、使う人本人のログインで通ります（新しい鍵は作りません）。既定では、まだ無い名前にだけ置きます。

## できないこと

- 絵は`tools/editor` の見本の描画（ブラウザ）で撮ります。見た目の正は実機です。目に見える大きな変更は、両 OS の見本のアプリで確かめてください。
- AI が組んだ画面はたたき台です。文言・値段・画像は、公開の前に人が確かめてください。

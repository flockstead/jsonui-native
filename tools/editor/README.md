# 画面ドキュメントの検査・取り込み・見本

画面ドキュメント（JSON）を確かめる道具と、見本の画面です。ほかの道具（[MCP サーバ](../mcp/README.md)・[配信](../hosting/README.md)）も、ここのコードを読みます。

| 場所 | 中身 |
| --- | --- |
| `scripts/check-screens.ts` | 公開の前の検査（`pnpm check-screens`） |
| `src/release-*.ts` | 検査の判定。まとめて呼ぶ入口は `src/release-gate.ts` |
| `src/screen-test*.ts`・`src/explore*.ts` | 画面のユニットテスト（[仕様](../../docs/spec/screen-tests.md)）と、状態をたどる検査（[仕様](../../docs/spec/screen-explore.md)）の TypeScript の実装 |
| `src/html-*.ts` | HTML のページを画面ドキュメントのたたき台にする変換 |
| `src/preview-page.tsx` | MCP サーバが画面の絵を撮るための、ブラウザでの見本の描画。見た目の正は実機です |
| [`samples/`](samples/README.md) | 見本の画面（部品カタログ）。見本のアプリが開きます |
| `screen-tests/` | 見本の画面のユニットテスト |

## 使い方

Node 22.18 以上。リポジトリの直下で依存を入れます。

```sh
pnpm install --frozen-lockfile
cd tools/editor
pnpm check-screens samples/catalog --app samples/catalog.app.json --theme samples/catalog.theme.json
pnpm check-screens <画面のフォルダ> --tests <画面のテストのフォルダ> --explore
```

画面のファイル名（`<画面名>.json`）が画面名です。見つけたものがあれば、場所と一緒に出して 1 で終わります。何を見つけるかと、`--data`（データの契約）・`--capabilities`（アプリの能力の宣言）・`--library`（届くアプリのライブラリの版）などの渡し方は、[公開の前に画面を検査する](../../docs/guide/check-screens.md) にあります。

```sh
pnpm run typecheck
pnpm test
pnpm run build:preview   # MCP サーバが絵を撮るためのスクリプト（dist-preview/preview.js）
```

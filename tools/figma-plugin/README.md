# JsonUI Export（Figma プラグイン）

Figma で選んだフレームから、JsonUI の画面ドキュメント（`version: 1`）の**たたき台**を書き出すプラグインです。完全な変換ではありません。書き出せないもの・形が変わるものは警告に出すので、書き出した JSON を見ながら手で直してください。

ネットワークには出ません（`manifest.json` の `networkAccess` は `none`）。

## 使い方

1. ビルドする（Node 22.18 以上）。

   ```sh
   cd tools/figma-plugin
   pnpm install --frozen-lockfile
   pnpm run build
   ```

2. Figma のデスクトップアプリで、Plugins → Development → Import plugin from manifest… から `tools/figma-plugin/manifest.json` を読み込む。
3. 書き出したいフレームを 1 つ選び、プラグインを開いて「選んだレイヤーを書き出す」を押す。
4. 出てきた JSON をコピーする。警告の欄に出たものを手で直す。

「画面として書き出す」をオンにすると（既定）、一番外のフレームの幅・高さを Figma の大きさでなく `fill` にします（画面いっぱいに描く。書かないと中身の大きさになる）。部品を書き出すときはオフにします。

## 変換の規則

| Figma | JsonUI |
| --- | --- |
| 縦・横の Auto Layout | `column`・`row`。余白は `padding`（左右は `start` / `end`）、間隔は `spacing`、交差軸の揃えは `alignment` |
| 主軸の揃え（中央・末尾・両端・等間隔） | 子の前後・間に `spacer` を足す（Space around は両端も子の間と同じだけ空けて、警告する。中身に合わせた大きさのとき・主軸に Fill の子があるとき・その向きにスクロールするときは足さない）。中央・末尾で間隔があれば、子を同じ向きの枠にまとめて間隔をそこに移す |
| 横並びの Wrap | `row` の `wrap`、行の間（counterAxisSpacing）は `lineSpacing`。主軸の揃えは先頭に寄せ、Fill の子は描いた幅に決めて警告する。縦並びの Wrap は 1 列に並べて警告する |
| Fixed・Fill・Hug | `width` / `height` の数・`"fill"`・書かない |
| 背景の塗り・角丸・線・不透明度 | `background`・`cornerRadius`・`border`・`opacity`（単色だけ。一番上の 1 枚） |
| テキスト | `text`。`fontSize`・`fontWeight`（400 は書かない）・`color`・`textAlign`・`maxLines`。幅のある中央・右揃えの文字は、大きさを持つ `column` の `alignment` で置く（`textAlign` は行どうしの揃えだけなので） |
| 画像の塗りの四角 | `image`（`contentMode: fill`）。URL はレイヤー名が `https://` で始まるときだけ使い、ほかは `null` |
| 四角・円 | 中身の無い `stack`（円は半分の角丸。画像の塗りの円も） |
| 線 | `divider`（固定の長さなら `width`） |
| スクロールの設定（Overflow） | `scroll` で包み、大きさ・背景・枠線・角丸・不透明度は `scroll` に移す（中身に合わせて伸びる向きは包まない） |
| Auto Layout の無いフレーム・グループ | `stack` に重ねる（位置は書き出さない） |
| スロット（SLOT） | 中身を枠として展開する |
| ベクター | 大きさだけの `image`（`url: null`。画像に書き出して URL を埋める） |
| 色・長さに結び付けた Variable、塗りのスタイル | `@color/<名前>`・`@space/<名前>`・`@radius/<名前>` |
| テキストのスタイル | `@typography/<名前>`（`fontSize`・`fontWeight` は書かない） |
| コンポーネント（インスタンス） | 対応表にあれば、その `type` とコンポーネントのプロパティを `props` にする（名前の末尾の ID `#数:数` は落とす。スタイル・読み上げ・安全領域と同じ名前（`padding`・`width`・`accessibilityLabel` など）のプロパティは書き出さない）。type が画面の部品（`@component/名前`）なら、プロパティを `args` に書き、大きさ・不透明度は包む `stack` に書く（`stack` の揃えは左上なので、伸ばしたインスタンスの中身を広げるには部品の一番外を `fill` にする）。type がスロットの要る `list`・`grid`・`pager`・`swipeCards`・`async` なら、警告して中身を展開する（スロットは手で書く）。対応表に無ければ中身を展開する |

- Figma の文字の `${` は、式にならないように `$${` にします（仕様の 3 節）。
- 入れ子が深すぎるレイヤーは、ライブラリが読める深さ（JSON で 512 段。仕様の 5.5 節）に収まるところで切り、警告します。
- 回転・影やぼかし・大文字小文字の変換・文字の縁取りは書き出せないので、警告だけ出します。下線・取り消し線は `textDecoration` に書きます（波線・点線・色・太さ・位置は書けないので、文字色の実線にして警告します）。
- Figma で塗りの無い（見えない）線・文字は、透明の色で書きます（JsonUI の既定の色で見えるようにしない）。
- トークンの名前は Variable・スタイルの名前そのままです（`${` を含む名前はトークンにせず、値をそのまま書きます）。トークンの色に重ねた不透明度は書き出せません。アプリのテーマ（仕様の 15 節）に同じ名前で入れてください。
- 組み込みの部品（`button`・`textField`・`toggle`・`picker`・`datePicker`）と同じ名前のコンポーネント（`Button`・`TextField` のように先頭だけ大文字でもよい。ほかは完全一致）は、対応表に書かなくてもその `type` にします。ただし、プロパティがその部品の props（`button` は `title`・`disabled`、入力系は `bind` ほか。仕様の 13 節・13.1 節）に合い、必須のもの（`button` の `title`、入力系の `bind`）があり、値がスキーマの決まり（`keyboard` などの名前の一覧・`bind` のパス・`min`・`max` の YYYY-MM-DD など）に合うときだけです。合わなければ中身を展開して、わけを警告に出します（数・配列の props（`textField` の `maxLength`・`picker` の `options` など）は Figma のプロパティから書けません）。対応表に書いた対応が先に効き、そのときはプロパティを確かめません。
- コンポーネントの対応表は、プラグインの画面で `{"PrimaryButton": "button", "Rating": "rating"}` のように JSON で書きます（この端末の Figma に、プラグインごとに保存されます）。カスタムコンポーネントの作り方は [カスタムコンポーネント](../../docs/guide/custom-components.md)。

## 開発

`src/convert.ts` が変換で、Figma の API に触りません。`src/code.ts` が Figma のノードを `src/figma-tree.ts` の素のデータに写し、`src/ui.html` が画面です。

```sh
pnpm test                          # 変換のテスト（node --test）
pnpm run typecheck                 # 型検査（変換とテストは Figma の型なし、本体は @figma/plugin-typings）
python3 scripts/check_expected.py  # テストで書き出したドキュメントと見本の期待値を JSON Schema にかける（pip install jsonschema）
```

見本は `test/samples/<名前>.input.json`（`node` と `options`）と `<名前>.expected.json`（`document` と `warnings`）の組で、期待値は仕様から手で書きます。

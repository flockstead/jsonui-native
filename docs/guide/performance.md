# パフォーマンス

大きな画面を描くときに JsonUI がしていることと、速さの測り方です。

## 描き直しで省いていること

- `list`・`grid` は、縦横とも見えている項目だけを描きます（SwiftUI は `LazyVStack`・`LazyHStack`・`LazyVGrid`、Compose は `LazyColumn`・`LazyRow`・`LazyVerticalGrid`）。項目の ID は `key` から決まります（[仕様 14.1 節](../spec/schema-v1.md)）。
- `list`・`grid`・`pager`・`swipeCards` の項目は、`items`・`key` の値が変わらない間は作り直しません（コアの `JsonUIListEntryCache`）。Store の値が変わっていなければ、配列の比較は記憶域を見るだけで終わります。
- `state`・画面の `data`・ノードの `data` が変わったときは、変わったキー（データソースの名前）を読むノードだけを描き直します（[仕様 2.2 節](../spec/schema-v1.md)）。アプリが渡す `env` が変わったときも、変わったキー（`env.locale` なら `locale`）を読むノードだけです（`env.now` だけが進んだときは `env.now` を読むノードだけ）。画面ごと描き直すのは、`state`・`env` がオブジェクトでなくなったときだけです。
- `list`・`grid`・`pager`・`swipeCards` の項目は、1 つにつき 10000 件までです。超えた分は描かず、`invalidProp` を報告します。

## Android の最初の組み立て

`jsonui-compose` の AAR にはベースラインプロファイル（`baseline-prof.txt`）が入っています。JsonUI のクラスはアプリのインストールの時点で機械語になるので、画面を初めて開いたときも、解釈実行と JIT で組み立てずに済みます。どの部品・修飾子を通るかは JSON で変わるため、関数を選ばずに JsonUI 全体を入れています。

効くのは、アプリに `androidx.profileinstaller` が入っているときです（Compose を使うアプリには Compose が入れます）。Play ストアからのインストールなら、ストアが同じことをします。

デバッグ可能（`debuggable`）なビルドでは、ベースラインプロファイルも機械語への変換も効きません。速さは release か、`debuggable` を外したビルドで測ってください。見本のアプリの大きな画面では、最初の組み立てのメインスレッドの時間が、デバッグ可能なビルドの数分の一になります。

## 測り方

コアには、大きな画面（2000 行のノードと、10000 項目の `list`。JSON で約 1.1 MB）をパースし、すべてのノードの `props` を評価してコンポーネントとスタイルを読み、`list` の全項目のテンプレートを評価するテストがあります。Swift は `LargeDocumentTests`、Kotlin は `LargeDocumentTest` です。

時間の上限は、ひどい後退（項目ごとに文書全体を作り直すなど）だけを落とす緩い目安です。描き直しで `list` の項目を作り直さないことは、時間でなく、同じ配列が返ることで確かめています。各段の時間は、環境変数 `JSONUI_BENCH` を設定して回すと出ます。

```sh
JSONUI_BENCH=1 swift test --filter LargeDocumentTests
(cd kotlin && JSONUI_BENCH=1 ./gradlew :jsonui-core:test --tests '*LargeDocumentTest')
```

Linux の開発用コンテナで回したときの値の例です（Swift はデバッグビルド）。端末での値ではありません。

| 段 | Swift | Kotlin（JVM） |
| --- | --- | --- |
| パース | 約 440 ms | 約 230 ms |
| 全ノードと `list` の全項目の評価 | 約 280 ms | 約 150 ms |
| 描き直し（`list` の項目を使い回す） | 約 100 ms | 約 16 ms |

実際の画面は、見えている項目のテンプレートだけを評価するので、これより軽くなります。

### 1 回の操作で描き直す部品の数

部品が 56 個ある画面（何も読まない部品 40、項目ごとに `data` を持つ `list` の 6 項目など）で、1 回の操作のあいだに評価し直した部品の数を数えるテストがあります。SwiftUI は `JsonUIRedrawCountTests`、Compose は `JsonUIRedrawCountTest` で、CI のログに `redraw-count` の行として出ます。

| 操作 | SwiftUI | Compose |
| --- | --- | --- |
| `setState` で `state` のキーを 1 つ書く | 1 | 1 |
| 画面の `data` を 1 つ `reload` する | 2 | 1 |
| ノードの `data` を 1 つ `reload` する | 2 | 1 |
| アプリが渡す `env` のキーを 1 つ変える | 2 | 2 |

どの操作でも、評価し直すのはその値を読む部品だけです（SwiftUI の `data` の 2 は、同じ部品を取得中と取得後の 2 回描いた分。`env` の 2 は、`env.locale` を読む部品が 2 つあるため）。画面ごと描き直すと、すべての部品を 2 回ずつ評価します（前は `env` を変えると 108 でした）。

## 端末で測る（Android）

`scripts/measure-android.sh` は、見本のアプリを `benchmark` のビルド（`debuggable` を外し、debug の鍵で署名したもの）で作って端末に入れ、画面を開く時間とスクロールの滑らかさを測ります。macOS で、エミュレータか端末を 1 台つないだ状態で、リポジトリの直下から回します。

```sh
scripts/measure-android.sh                       # 目標と比べる 4 画面（下の「目標」）を各 5 回
scripts/measure-android.sh -n 10 jsonui-example://catalog-icon   # 画面と回数を選ぶ
scripts/measure-android.sh --no-build -s emulator-5554    # 入れ直さずに、端末を選んで測る
```

- 開く時間は、アプリを止めてから URL（`jsonui-example://…`。`examples/shared/links.json`）で開いたときの `am start -W` の `TotalTime`（起動から最初の描画まで）の中央値・最小・最大です。アプリの起動も含みます。
- 中身までは、見本のアプリが公開画面の中身を描いたときに `ReportDrawn` で知らせた時間（`Fully drawn`）です。見本のアプリは画面を出す前に部品の束（components の公開分）をネットワークで取りに行くので、その待ち（ログの `JsonUIPerf` の `library=`）を引いた「取得待ちを除く」も出します。目標と比べるのはこの値です。
- スクロールは、開いた画面を上へ 10 回払ったあいだの `dumpsys gfxinfo` の値（フレームの数・遅れたフレームの割合・描く時間の 50/90/99 パーセンタイル）です。
- Android SDK の場所は `kotlin/local.properties` か環境変数 `ANDROID_HOME` で渡します（どちらも無ければ macOS の既定の `~/Library/Android/sdk` を使います）。
- エミュレータは GPU をホストに任せ、窓を出して起動します（`-gpu host`。窓なし・ソフトウェア描画では遅れたフレームが 62〜72 % と大きく出て、目標と比べられません）。
- 結果は Markdown の表で出るので、そのまま PR や Issue に貼れます。`benchmark` のビルドは `-Pjsonui.benchmark=true` のときだけ作ります（CI の `build` では作りません）。

## シミュレータで測る（iOS）

`scripts/measure-ios.sh` は、見本のアプリを Release でシミュレータ向けにビルドし、測る専用のシミュレータ（iPhone 17・iOS 27.2）を作って、同じ画面を測ります。終わったらそのシミュレータを止めて消します。

```sh
scripts/measure-ios.sh                                     # 目標と比べる 4 画面を各 5 回
scripts/measure-ios.sh -n 10 jsonui-example://catalog-icon app:catalog   # 画面（URL か app:<公開したアプリの名前>）と回数を選ぶ
scripts/measure-ios.sh --compare origin/main jsonui-example://catalog-icon  # main もビルドして、1 回ずつ交互に測って並べる
```

- `--compare <ref>` は、その版を別の置き場でビルドし、別のバンドル ID で並べて入れて、1 巡ごとに交互に測ります。シミュレータの値は Mac の負荷で揺れるので、直しの効き目はこの並べた値で見ます。
- 開発用のリポジトリの CI の Mac でも、手動実行で測れます（`ci.yml` を `only=ios-measure` で回す。`scripts/ci-ios-measure.sh`）。既定のブランチ以外で回すと既定のブランチと交互に `sale`・`app:yukisaki` を各 5 回測り、表をジョブの要約に書きます。ほかの CI と同じ Mac で測るので、差を見るのは同じ run の 2 つの行の間だけにします。

- 見本のアプリは、環境変数 `JSONUI_MEASURE_URL`・`JSONUI_MEASURE_APP` があると測るモードで起動します（`examples/ios/Sources/MeasureMode.swift`）。プロセスの起動から最初のフレーム・公開画面の中身を初めて描いたフレームまでの時間と、部品の束の取得待ち・パースの時間を出します。最初のフレームは `simctl launch` の分を含むので、Android の `TotalTime` とは比べません。
- 中身を描いた 2 秒後に、いちばん大きい縦のスクロールを表示のリンクで 10 回動かし（1.2 画面ぶんを 0.6 秒で。慣性なし）、遅れたフレーム（間隔が 1.5 フレームを超えたもの）・落ちたフレーム（その間に描けなかったフレームの数）・引っかかり（1 フレームを超えて遅れた時間の合計を、動かした秒数で割ったもの。ms/s）・メインスレッドの CPU 時間を出します。

## 実機で測る（iOS）

`scripts/measure-ios-device.sh` は、Mac につないだ iPhone に見本のアプリを Release で入れ、シミュレータと同じ測り方（`MeasureMode.swift`）で測ります。iOS のスクロールの目標はこの値で判定します。

```sh
JSONUI_TEAM=<開発チームの ID> scripts/measure-ios-device.sh              # 目標と比べる 4 画面を各 5 回
JSONUI_TEAM=<開発チームの ID> scripts/measure-ios-device.sh -n 10 jsonui-example://catalog-icon
```

- チームの ID はリポジトリに書かず、`JSONUI_TEAM` か `-t` で渡します。Xcode の Settings → Accounts に、そのチームの Apple ID が要ります。
- 端末は開発者モードをオンにしてペアリングしておき、初めて入れたときは 設定 → 一般 → VPN とデバイス管理 で開発者を信頼します。測る間は画面を点けてロックを外しておきます。
- 無料のチーム（Personal Team）は 1 台に入れられるアプリの数が限られ、バンドル ID がほかと重なると入りません。そのときは `--bundle-id` で変えます。

## 目標

| 項目 | 目標 | 測った値（2026-12-10、各 5 回の中央値） |
| --- | --- | --- |
| 1 回の操作で評価し直す部品 | その値を読む部品だけ（上の表。CI のテストが確かめる） | 56 個中 1〜2 個 |
| 中身を描くまで（部品の束の取得待ちを除く） | 両 OS で 500 ms 以下 | Android 317〜436 ms・iOS 140〜230 ms |
| 一番大きい見本（ランディングページ `sale`）のパース | 両 OS で 100 ms 以下 | Android 61 ms・iOS 14 ms |
| スクロール（Android） | 遅れたフレーム 4 % 以下、かつ描く時間の 90 パーセンタイル 25 ms 以下 | 2.2〜3.1 %・17〜24 ms |
| スクロール（iOS） | 実機で、引っかかり 10 ms/s 以下、かつ落ちたフレーム 5 % 以下 | 実機（iPhone 13、2026-12-14）はランディングページ 6 ms/s・0.6 %（縦の `scroll` を前もって組む前は 70〜74 ms/s・7.5 %。#1046）、ほかの 3 画面 0 ms/s・0 % |

- 表の `sale`・`yukisaki`・`shop-list` は、開発用のリポジトリにある見本の画面です（公開しているリポジトリの見本は、部品カタログ `catalog` だけです）。
- 比べる画面は、ランディングページ（`jsonui-example://sale`）・旅のアプリの最初の画面（`yukisaki`）・カタログのアプリ（`catalog`）・アイコンのカタログ（`catalog-icon`）です。画面の大きさでは分けません（今は電話 1 機種ずつで測ります）。
- 部品の束の取得待ちは目標に入れません。ネットワークはアプリのものです（見本のアプリは、取得の速さで 2〜6 秒待つことがあります）。
- スクロールの指標を OS で分けるのは、遅れたフレームの割合だけでは、iOS で長い詰まりが 1 本に数えられて小さく出るためです。
- iOS のスクロールの目標は実機で判定します。シミュレータは Mac の CPU で描き、同じ版でも ±10 ms/s ほど揺れるので、目標との比べには使いません。シミュレータの値は、直しが main より悪くしていないかを見るためだけに使います（同じ負荷のときに main と交互に測り、揺れより大きな差だけを差とみなします）。基準は、ランディングページ `sale` の 71〜73 ms/s・7.4 %（2026-12-10）です。
- 測る条件をそろえます。Mac が静か（負荷の平均が 10 未満。`uptime` で見る）なときに、Android は `benchmark` のビルド、iOS は Release で、保存した版を温めてから各 5 回の中央値をとります。Mac がほかの仕事（CI・ほかのエミュレータ）で混んでいると、同じ画面が 3〜10 倍遅く出るので、その値では目標と比べません。

| 画面（Android、API 34 のエミュレータ、1080×2220） | 開く時間 | 中身まで | うち取得待ち | 取得待ちを除く | パース | 遅れたフレーム | 50% | 90% | 99% |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sale` | 258 ms | 6099 ms | 5751 ms | 396 ms | 61 ms | 2.17 % | 20 ms | 24 ms | 44 ms |
| `yukisaki` | 235 ms | 6554 ms | 6119 ms | 423 ms | 29 ms | 2.99 % | 16 ms | 17 ms | 20 ms |
| `catalog` | 235 ms | 5184 ms | 4748 ms | 436 ms | 7 ms | 3.09 % | 16 ms | 17 ms | 17 ms |
| `catalog-icon` | 236 ms | 6177 ms | 5853 ms | 317 ms | 15 ms | 3.01 % | 16 ms | 17 ms | 17 ms |

| 画面（iOS、iPhone 17 のシミュレータ、iOS 27.2） | 中身の高さ | 遅れたフレーム | 落ちたフレーム | 引っかかり | 1 フレームのメインの CPU | パース |
| --- | --- | --- | --- | --- | --- | --- |
| `sale` | 約 7500 pt | 2.5 % | 7.4 % | 75 ms/s | 4.3 ms | 14 ms |
| `app:yukisaki` | 1360 pt | 0 % | 0 % | 0 ms/s | 0.9 ms | 4 ms |
| `app:catalog` | 1039 pt | 0 % | 0 % | 0 ms/s | 0.5 ms | 1 ms |
| `catalog-icon` | 1198 pt | 0 % | 0 % | 0 ms/s | 0.5 ms | 2 ms |

`yukisaki`・`catalog`・`catalog-icon` は中身が短く、スクロールの重さがまだ出ません。

| 画面（iOS、iPhone 13 の実機、iOS 27.2.1、60 Hz、Release、各 5 回の中央値、2026-12-14） | 中身まで | 引っかかり | 落ちたフレーム | 遅れたフレーム | 1 フレームのメインの CPU |
| --- | --- | --- | --- | --- | --- |
| `sale` | 453 ms | 74 ms/s（69〜93） | 7.5 % | 3.5 % | 5.6 ms |
| `app:yukisaki` | 1262 ms | 0 ms/s | 0 % | 0 % | 2.0 ms |
| `app:catalog` | 902 ms | 0 ms/s | 0 % | 0 % | 0.7 ms |
| `catalog-icon` | 400 ms | 0 ms/s | 0 % | 0 % | 0.8 ms |

実機のランディングページは、シミュレータの基準（71〜73 ms/s・7.4 %）とほぼ同じ値でした。重かったのは、カードの並んだ節（約 290 部品）が `LazyVStack` に入る 1 コマで、その木を丸ごと組む 115〜149 ms でした（#1046）。いまの iOS は、`sticky` の子が無い縦の `scroll` を、スクロールが止まっている間に前もって組みます（[仕様 13 節](../spec/schema-v1.md)）。同じ端末で main と交互に測ると、`sale` は 70 ms/s（68〜77）・落ちたフレーム 2.9 % から 6 ms/s（3〜9）・0.6 % になり、中身が出るまでの時間は 332 ms と 352 ms で変わりません。全部を開いたときに組むと 2 ms/s まで下がりますが、中身が出るまで 721 ms かかるので採りません。

### 長い一覧の画面

長い一覧の画面は、見本の店の商品の一覧（`shop-list`。2 列の `grid` に、端に近づくと次のページを足す）で測ります。目標はほかの画面と同じ（上の「スクロール」の行）です。CI の端末のテスト（Android `ScrollFramesDeviceTest`・iOS `DeviceFlowTests`）がランディングページと一緒に払い、数をジョブの要約に出します。CI の値は debug のビルド・ほかの CI と同じ Mac で取るので、目標とは比べず、桁で重くなったものを落とす見張りに使います（線は Android 遅れ 60 %・p90 90 ms、iOS 引っかかり 900 ms/s・1 フレームの CPU 60 ms。混んだ日の揺れの上に置く。#1212・#1228）。

| 画面（CI の端末のテスト、2026-12-13、1 巡） | Android 遅れ | Android 50% / 90% / 99% | iOS 遅れ | iOS 引っかかり | iOS 1 フレームの CPU |
| --- | --- | --- | --- | --- | --- |
| `shop-list` | 17.6 % | 17.1 / 19.2 / 83.5 ms | 0 % | 0 ms/s | 0.85 ms |
| `sale-lp`（比べるため） | 24.6〜34.3 % | 17.4〜20.7 / 33.7〜51.3 / 238〜421 ms | 14.4 % | 483 ms/s | 21.8 ms |

読み足しで中身が伸びる一覧でも、同じ条件のランディングページより軽く出ます。重いのは一覧ではなく、節がまるごと 1 つの子になった長い `scroll`（#1046）です。

# サンプルアプリ

JsonUI で描いた画面を一覧から開くアプリです。最初の画面は次の区切りに分かれています。

| 区切り | 中身 |
| --- | --- |
| 部品カタログ | 組み込みの部品とアクションを、部品ごとに 1 画面ずつ並べたアプリ。下のタブで「表示・並べ方・入力・動き」に分ける。配信から読む（元の JSON は `tools/editor/samples/catalog/`） |
| Web エディタ | エディタで公開した画面・アプリの一覧（作った画面をすぐ確かめる） |

- `android/`: Jetpack Compose（`kotlin/` の Gradle のビルドに `:example-android` として入っている）
- `ios/`: SwiftUI（Xcode のプロジェクトは [XcodeGen](https://github.com/yonaskolb/XcodeGen) で `project.yml` から作る）
- 両方のアプリとも端末のライト・ダークに合わせて描きます。テーマ（`/v1/theme`）の色を `@color/…` で書いた画面（部品カタログなど）は見た目で色が変わり、骨格で `appearance` を固定したアプリはその見た目で描きます。色を直書きした公開画面は、ダークでも同じ色です。
- `shared/demo-responses.json`: サンプルの `data`・`request` に返す値（両方のアプリが使う。`request` の `endpoint` → 返す値）

## Android

```sh
cd kotlin
./gradlew :example-android:installDebug
```

一覧から開く画面は、エディタで公開した画面を配信（`tools/hosting` の Worker の `/v1/manifest`・`/v1/screens/<名前>`）から取得して描きます。公開した画面のボタンの `navigate` は、`route` を画面名として配信から開きます（エディタの矢印の行き先）。画面の履歴と遷移は、両方ともライブラリ標準の `JsonUINavigationHost` に任せます（Android は Navigation 3 の `NavDisplay` で Material の標準のアニメーションと予測型の戻るジェスチャー、iOS は `NavigationStack` とシート）。`presentation: "modal"` の画面は、Android では下から出して、iOS では標準のシートで出し、どちらも × で閉じます。配信は 30 秒までキャッシュされるので、公開し直したら少し待ってから開き直してください。

開発用のリポジトリでは、実機に入れる APK を作れます。Actions の「Android APK」のワークフローを手で回すと、Release「android-latest」の `jsonui-example.apk` に上書きで置かれます（いつも同じリンクで最新版を落とせます。PR・main の CI では作りません）。同時に作るのは 1 本だけで、途中でもう一度押すと古い方は止まります。Release に置くのは main から回したときだけで、ほかのブランチから回すと run の Artifacts にだけ残ります。画面の JSON だけの変更は CDN の公開で届くので、作り直すのはアプリのコードが変わったときだけで足ります。署名は `android/debug.keystore`（秘密ではないデバッグ用の鍵）で固定なので、前の版の上にそのまま入れられます。

ライブラリは HTTP を叩かないので、データの取得（`demo-responses.json` を返す fetcher）・配信からの読み込みはアプリ側のコードです。

## iOS

```sh
brew install xcodegen
cd examples/ios
xcodegen generate
open JsonUIExample.xcodeproj
```

ライブラリはリポジトリのルートの Swift Package をローカルで参照します。

# サンプルアプリ

sdui-json-native で描いた画面を一覧から開くアプリです。最初の画面は次の区切りに分かれています。

| 区切り | 中身 |
| --- | --- |
| 部品カタログ | 組み込みの部品とアクションを、部品ごとに 1 画面ずつ並べたアプリ。下のタブで「表示・並べ方・入力・動き」に分ける。配信の住所があれば配信から、無ければアプリに同梱した JSON（`tools/editor/samples/catalog/`）を読む |
| 配信 | 公開した画面・アプリの一覧 |

- `android/`: Jetpack Compose（`kotlin/` の Gradle のビルドに `:example-android` として入っている）
- `ios/`: SwiftUI（Xcode のプロジェクトは [XcodeGen](https://github.com/yonaskolb/XcodeGen) で `project.yml` から作る）
- 両方のアプリとも端末のライト・ダークに合わせて描きます。テーマ（`/v1/theme`）の色を `@color/…` で書いた画面（部品カタログなど）は見た目で色が変わり、骨格で `appearance` を固定したアプリはその見た目で描きます。色を直書きした公開画面は、ダークでも同じ色です。
- `shared/demo-responses.json`: サンプルの `data`・`request` に返す値（両方のアプリが使う。`request` の `endpoint` → 返す値）

## Android

```sh
cd kotlin
./gradlew :example-android:installDebug
```

配信の住所を渡さなければ、アプリに同梱した部品カタログを開きます。自分の配信に置いた画面を開くときは、住所を渡します（iOS は `project.yml` の `SDUI_PUBLISHED_BASE_URL`）。

```sh
./gradlew :example-android:installDebug -Psdui.publishedBaseUrl=https://<配信の住所>/v1
```

住所を渡したとき、一覧から開く画面は、公開した画面を配信（`tools/hosting` の Worker の `/v1/manifest`・`/v1/screens/<名前>`）から取得して描きます。公開した画面のボタンの `navigate` は、`route` を画面名として配信から開きます。画面の履歴と遷移は、両方ともライブラリ標準の `SduiNavigationHost` に任せます（Android は Navigation 3 の `NavDisplay` で Material の標準のアニメーションと予測型の戻るジェスチャー、iOS は `NavigationStack` とシート）。`presentation: "modal"` の画面は、Android では下から出して、iOS では標準のシートで出し、どちらも × で閉じます。配信は 30 秒までキャッシュされるので、公開し直したら少し待ってから開き直してください。

ライブラリは HTTP を叩かないので、データの取得（`demo-responses.json` を返す fetcher）・配信からの読み込みはアプリ側のコードです。

## iOS

```sh
brew install xcodegen
cd examples/ios
xcodegen generate
open SduiExample.xcodeproj
```

ライブラリはリポジトリのルートの Swift Package をローカルで参照します。

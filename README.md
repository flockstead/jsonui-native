# JsonUI

JSON から UI を構築する Server-Driven UI (SDUI) ライブラリです。
同じ JSON 定義を、iOS では **SwiftUI**、Android では **Jetpack Compose** として描画することを目指しています。

> ⚠️ 開発中です。0.x の間は、版が上がるときに公開 API が変わることがあります。コア（画面ドキュメントのパース・式言語・Store・アクション・データソース）と、SwiftUI・Compose のレンダラを実装しています。仕様は [docs/spec/schema-v1.md](docs/spec/schema-v1.md)。

## 使い方

```swift
import JsonUI

JsonUIView(document: try JsonUIDocument.parse(json), env: ["locale": "ja"])
    .jsonUIDataFetcher(APIFetcher(api: api))     // data・request の取得（ライブラリは HTTP を叩かない）
    .jsonUIActionHandler(Router(navigator: nav)) // navigate・openURL・custom など
```

```kotlin
JsonUIConfiguration(dataFetcher = fetcher, actionHandler = router) {
    JsonUIView(remember(json) { JsonUIDocument.parse(json) })
}
```

手順は [導入ガイド](docs/guide/getting-started.md)、アプリの部品を JSON から使うには [カスタムコンポーネント](docs/guide/custom-components.md)、既存のアプリに少しずつ入れるには [既存のアプリとの共存](docs/guide/coexistence.md)、大きな画面の速さは [パフォーマンス](docs/guide/performance.md)、AI に言葉から画面を組ませるには [AI に言葉から画面を組ませる](docs/guide/ai-compose.md) を見てください。

## 仕組み

![JsonUI が 1 つの JSON を iOS・Android のネイティブの UI にする流れ](docs/images/rendering-flow.svg)

判定（パース・Store・式・アクション）は両 OS 共通のコアに置き、SwiftUI・Compose のレンダラは Store の変化を描くだけです。動的な値の扱いと各段の説明は [仕組み](docs/guide/how-it-works.md) にあります。

## リポジトリ構成

```
.
├── Package.swift        # Swift Package（SwiftPM の URL 指定でインストールできるようルートに配置）
├── swift/
│   ├── Sources/JsonUICore/  # UI 非依存のコア（値・パス・Store・式言語・画面ドキュメント）
│   ├── Sources/JsonUI/      # SwiftUI 実装（JsonUICore を再公開）
│   └── Tests/
├── kotlin/              # Gradle (Kotlin DSL) プロジェクト
│   ├── jsonui-core/     # UI 非依存のコア（純 Kotlin/JVM。JsonUICore と同じ責務）
│   ├── jsonui-serialization/  # アプリのアクション・リクエストを kotlinx.serialization の型で受ける部品
│   ├── jsonui-test-cli/ # 画面 JSON のユニットテストを回すコマンド
│   ├── jsonui-compose/  # Jetpack Compose 実装（Android ライブラリ。Material に依存しない）
│   ├── jsonui-compose-navigation/  # 画面のバーと遷移の標準の部品（Material 3。入れるかはアプリが選ぶ）
│   ├── jsonui-compose-video/  # Media3 で `video` を再生する同梱のプロバイダ（入れるかはアプリが選ぶ）
│   ├── jsonui-compose-map/    # Google の地図で `map` を描く同梱のプロバイダ（入れるかはアプリが選ぶ）
│   └── jsonui-compose-svg/    # 画像の SVG を描く部品（入れるかはアプリが選ぶ）
├── svg/                 # SVG を読む独立の部品 MiniSVG（Swift・Kotlin）
├── schema/              # 両プラットフォーム共通の JSON Schema・サンプル・共有テスト表
├── examples/            # サンプルアプリ（iOS・Android。部品カタログ・エディタで公開した画面を一覧から開く）
├── tools/figma-plugin/  # Figma の選択から画面ドキュメントのたたき台を書き出すプラグイン
├── tools/editor/        # 画面ドキュメントをブラウザで組み立てる Web エディタ（Figma にならった作業画面）
├── tools/hosting/       # 画面ドキュメントを保存・公開・配信する Cloudflare Worker
├── tools/mcp/           # AI が画面ドキュメントを作るための MCP サーバ
├── formal/              # 仕様の一部を Lean 4 で書き直した模型と証明（共有テスト表を作る）
└── docs/                # ドキュメント
```

`schema/samples/` のサンプルとテスト表は Swift / Kotlin 両方のテストから読み込まれ、同じ入力に対する挙動を両実装で揃えるために使います。

## インストール

### iOS (Swift Package Manager)

```swift
dependencies: [
    .package(url: "https://github.com/flockstead/jsonui-native.git", from: "0.1.0"),
]
```

対応: iOS 16+ / macOS 13+

### Android（Maven Central。最初の版 `0.1.0` から）

```kotlin
dependencies {
    implementation("io.github.ryusei1026:jsonui-compose:0.1.0")
}
```

対応: minSdk 24。取り込み方と版の付け方は [取り込み方と版](docs/guide/installation.md)、変わったことは [CHANGELOG](CHANGELOG.md) にあります。

## 開発

変更後は以下でローカル確認してください。開発と CI は非公開のリポジトリで行い、公開用のリポジトリには版ごとに中身を写します。今は PR を受け付けていません。不具合や提案は Issue で、脆弱性は [SECURITY.md](SECURITY.md) の方法で知らせてください。

コードや文書の中の `#1234` の形の番号と、`.github/`・`.claude/`・`CLAUDE.md`・`docs/maintainers/`・`scripts/ci-*` への参照は、開発用のリポジトリのものです（公開用にはありません）。

### Swift

```sh
swift build
swift test
```

macOS が無い環境では、Docker の Swift で `JsonUICore` を確かめられます（SwiftUI は対象外）。

```sh
docker run --rm -v "$PWD":/w -w /w swift:6.0-noble swift test
```

### 版を上げる

```sh
scripts/version.sh          # 今の版（Swift・Kotlin・gradle.properties がそろっていなければ失敗する）
scripts/version.sh 0.2.0    # 3 か所を書き換える
```

CHANGELOG に版の見出しを足し、公開用のリポジトリの commit に版のタグ（`0.2.0`）を付けます。

### Kotlin

JDK 17 以上と Android SDK が必要です。

```sh
cd kotlin
./gradlew build
```

## ライセンス

[Apache License 2.0](LICENSE)。同梱しているほかの人の素材は [NOTICE](NOTICE) にあります。

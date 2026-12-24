# sdui-json-native

日本語 | [English](README.en.md)

JSON から UI を構築する Server-Driven UI (SDUI) ライブラリです。
同じ JSON 定義を、iOS では **SwiftUI**、Android では **Jetpack Compose** として描画することを目指しています。

> ⚠️ 開発中です。0.x の間は、版が上がるときに公開 API が変わることがあります。コア（画面ドキュメントのパース・式言語・Store・アクション・データソース）と、SwiftUI・Compose のレンダラを実装しています。仕様は [docs/spec/schema-v1.md](docs/spec/schema-v1.md)。

同じ JSON を両 OS で描いた画面です（[部品カタログ](examples/README.md) から）。

| | グラフ | カレンダー | チャット | 伸びるヘッダー |
| --- | --- | --- | --- | --- |
| iOS | <img src="examples/ios/screenshots/catalog/catalog-chart.png" width="180" alt="iOS: グラフ"> | <img src="examples/ios/screenshots/catalog/catalog-calendar.png" width="180" alt="iOS: カレンダー"> | <img src="examples/ios/screenshots/catalog/catalog-list-chat.png" width="180" alt="iOS: チャット"> | <img src="examples/ios/screenshots/catalog/catalog-scroll-effect.png" width="180" alt="iOS: 伸びるヘッダー"> |
| Android | <img src="examples/android/src/test/screenshots/catalog/catalog-chart.png" width="180" alt="Android: グラフ"> | <img src="examples/android/src/test/screenshots/catalog/catalog-calendar.png" width="180" alt="Android: カレンダー"> | <img src="examples/android/src/test/screenshots/catalog/catalog-list-chat.png" width="180" alt="Android: チャット"> | <img src="examples/android/src/test/screenshots/catalog/catalog-scroll-effect.png" width="180" alt="Android: 伸びるヘッダー"> |

## 使い方

画面は JSON で書きます。押すたびに数が増える画面は、これで全部です。

```json
{
  "version": 1,
  "state": { "count": 0 },
  "body": {
    "type": "column",
    "props": { "padding": 24, "spacing": 16 },
    "children": [
      { "type": "text", "props": { "text": "こんにちは", "fontSize": 28, "fontWeight": "bold" } },
      { "type": "text", "props": { "text": "${state.count} 回押しました" } },
      {
        "type": "button",
        "props": { "title": "押す" },
        "onTap": { "type": "setState", "path": "count", "value": "${state.count + 1}" }
      }
    ]
  }
}
```

この JSON（サーバから取っても、アプリに同梱してもよい）を渡すと、iOS は SwiftUI、Android は Jetpack Compose の部品で描きます。

```swift
import SduiNative

SduiView(document: try SduiDocument.parse(json))
    .sduiDataFetcher(APIFetcher(api: api))     // data・request の取得（ライブラリは HTTP を叩かない）
    .sduiActionHandler(Router { route in open(route) }) // navigate・openURL・custom など
```

```kotlin
SduiConfiguration(dataFetcher = fetcher, actionHandler = router) {
    SduiView(remember(json) { SduiDocument.parse(json) })
}
```

手順は [導入ガイド](docs/guide/getting-started.md)、画面の JSON の書き方は [入門](docs/guide/writing-screens.md)、全部入りのコードは [1 画面の完成形](docs/guide/complete-example.md)、アプリの部品を JSON から使うには [カスタムコンポーネント](docs/guide/custom-components.md)、既存のアプリに少しずつ入れるには [既存のアプリとの共存](docs/guide/coexistence.md)、大きな画面の速さは [パフォーマンス](docs/guide/performance.md)、AI に言葉から画面を組ませるには [AI に言葉から画面を組ませる](docs/guide/ai-compose.md) を見てください。

## 仕組み

![sdui-json-native が 1 つの JSON を iOS・Android のネイティブの UI にする流れ](docs/images/rendering-flow.svg)

判定（パース・Store・式・アクション）は両 OS 共通のコアに置き、SwiftUI・Compose のレンダラは Store の変化を描くだけです。動的な値の扱いと各段の説明は [仕組み](docs/guide/how-it-works.md) にあります。

## リポジトリ構成

```
.
├── Package.swift        # Swift Package（SwiftPM の URL 指定でインストールできるようルートに配置）
├── swift/
│   ├── Sources/SduiNativeCore/  # UI 非依存のコア（値・パス・Store・式言語・画面ドキュメント）
│   ├── Sources/SduiNative/      # SwiftUI 実装（SduiNativeCore を再公開）
│   └── Tests/
├── kotlin/              # Gradle (Kotlin DSL) プロジェクト
│   ├── sdui-json-native-core/     # UI 非依存のコア（純 Kotlin/JVM。SduiNativeCore と同じ責務）
│   ├── sdui-json-native-serialization/  # アプリのアクション・リクエストを kotlinx.serialization の型で受ける部品
│   ├── sdui-json-native-test-cli/ # 画面 JSON のユニットテストを回すコマンド
│   ├── sdui-json-native-compose/  # Jetpack Compose 実装（Android ライブラリ。Material に依存しない）
│   ├── sdui-json-native-compose-navigation/  # 画面のバーと遷移の標準の部品（Material 3。入れるかはアプリが選ぶ）
│   ├── sdui-json-native-compose-video/  # Media3 で `video` を再生する同梱のプロバイダ（入れるかはアプリが選ぶ）
│   ├── sdui-json-native-compose-map/    # Google の地図で `map` を描く同梱のプロバイダ（入れるかはアプリが選ぶ）
│   └── sdui-json-native-compose-svg/    # 画像の SVG を描く部品（入れるかはアプリが選ぶ）
├── svg/                 # SVG を読む独立の部品 MiniSVG（Swift・Kotlin）
├── schema/              # 両プラットフォーム共通の JSON Schema・サンプル・共有テスト表
├── examples/            # サンプルアプリ（iOS・Android。部品カタログ・公開した画面を一覧から開く）
├── tools/editor/        # 画面ドキュメントの検査・HTML の取り込み・見本の画面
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
    .package(url: "https://github.com/flockstead/sdui-json-native.git", from: "0.3.0"),
]
```

対応: iOS 16+ / macOS 13+

### Android（Maven Central。この名前では `0.2.0` から）

```kotlin
dependencies {
    implementation("io.github.ryusei1026:sdui-json-native-compose:0.3.0")
}
```

対応: minSdk 24。取り込み方と版の付け方は [取り込み方と版](docs/guide/installation.md)、変わったことは [CHANGELOG](CHANGELOG.md) にあります。

## 開発

変更後は以下でローカル確認してください。開発と CI は非公開のリポジトリで行い、公開用のリポジトリには版ごとに中身を写します。今は PR を受け付けていません。不具合や提案は Issue で、脆弱性は [SECURITY.md](SECURITY.md) の方法で知らせてください。

コードのコメントの中の `#1234` の形の番号と、`.github/`・`.claude/`・`CLAUDE.md`・`docs/maintainers/`・`scripts/ci-*` への参照は、開発用のリポジトリのものです（公開用にはありません）。

### Swift

```sh
swift build
swift test
```

macOS が無い環境では、Docker の Swift で `SduiNativeCore` を確かめられます（SwiftUI は対象外）。

```sh
docker run --rm -v "$PWD":/w -w /w swift:6.0-noble swift test
```

### Kotlin

JDK 17 以上と Android SDK が必要です。

```sh
cd kotlin
./gradlew build
```

## ライセンス

[Apache License 2.0](LICENSE)。同梱しているほかの人の素材は [NOTICE](NOTICE) にあります。

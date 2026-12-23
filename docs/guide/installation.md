# 取り込み方と版

JsonUI をアプリに取り込む方法と、版の付け方です。

ライセンスは [Apache License 2.0](../../LICENSE) です。

## 版

- 版は [SemVer](https://semver.org/lang/ja/) で付けます（例: `0.2.0`、`1.0.0-beta.1`）。Swift の `JsonUI.version`、Kotlin の `JsonUI.VERSION`、Maven の成果物の版（`kotlin/gradle.properties` の `VERSION_NAME`）はいつも同じです。
- Git のタグは版そのもの（`0.2.0`。前に `v` を付けない）にします。SwiftPM はタグを版として読みます。
- `1.0.0` までは、`0.x` の `x` が上がるときに公開 API が変わりえます。画面の JSON の互換性は、ライブラリの版ではなく JSON の `version`（[仕様](../spec/schema-v1.md)）で決まります。
- 変わったことは [CHANGELOG](../../CHANGELOG.md) に書きます。

## iOS（Swift Package Manager）

タグで取り込みます。

```swift
dependencies: [
    .package(url: "https://github.com/flockstead/jsonui-native.git", from: "0.1.0"),
],
targets: [
    .target(name: "MyApp", dependencies: [.product(name: "JsonUI", package: "jsonui-native")]),
]
```

SVG の画像を描くときは、`.product(name: "JsonUISVG", package: "jsonui-native")` も足します（同じパッケージの SVG の読み手 `MiniSVG` を含みます。外部のライブラリには依存しません）。使い方は [アプリの受け持ち](app-responsibilities.md) の「画像とフォント」です。

まだ版にしていない変更を試すときは `branch: "main"` か `revision: "<commit>"` を使います。Xcode のプロジェクトでは File > Add Package Dependencies… に同じ URL を入れ、Dependency Rule で版を選びます。

## Android（Gradle）

Maven Central から取ります（最初の版 `0.1.0` から）。まだ出していない変更を試すときは、次の 2 つのどちらかで取り込みます。依存の書き方は同じです（版だけが違います）。

- [composite build](#composite-buildincludebuild)：JsonUI のソースを直しながらアプリで試す。
- [`mavenLocal`](#mavenlocal)：手元で公開したものを読む。

配布名（groupId）は `io.github.ryusei1026`、コードで `import` するパッケージ名は `io.github.flockstead.jsonui` です。

```kotlin
dependencies {
    implementation("io.github.ryusei1026:jsonui-compose:0.1.0")
    // UI に依存しないコアだけを使うとき（サーバ・テスト・別のレンダラ）
    // implementation("io.github.ryusei1026:jsonui-core:0.1.0")
}
```

`jsonui-compose` は `jsonui-core` を `api` で含むので、Compose で描くなら `jsonui-compose` だけで足ります。minSdk は 24 です。

**アプリの Kotlin は 2.2.0 以上**です（`kotlin/gradle/libs.versions.toml` の `kotlin-floor`）。JsonUI は新しい Kotlin でビルドしますが、2.2 の言語・API の版で作り、`kotlin-stdlib` と `kotlinx.*` も 2.2 から読める版を引きます。CI が 2.2.0 のコンパイラで、公開する成果物を使うコードを毎回作って確かめています。`jsonui-compose` が引く Compose 1.12 は、アプリに `compileSdk` 37 以上と Android Gradle Plugin 9.1.0 以上も求めます（この AGP は Kotlin を 2.2.10 以上にします。足りないと `checkDebugAarMetadata` で止まります）。`Module was compiled with an incompatible version of Kotlin` で止まるときは、エラーに出た jar を `./gradlew :app:dependencyInsight --configuration debugCompileClasspath --dependency <名前>` で引き、どの依存が新しい版を連れてきたかを見てください。

画面のタイトルとボタン（`navigation`）を Material 3 のトップバーで描くときは、`io.github.ryusei1026:jsonui-compose-navigation` も足します（`jsonui-compose` を含み、Material 3 に依存します。`jsonui-compose` だけなら Material には依存しません）。
`video` を Media3（ExoPlayer）で再生するときは、`io.github.ryusei1026:jsonui-compose-video` も足し、`JsonUIConfiguration(videoProvider = { state -> JsonUIMedia3Video(state) })` で渡します（`jsonui-compose` を含み、Media3 に依存します）。
`map` を Google の地図で描くときは、`io.github.ryusei1026:jsonui-compose-map` も足し、`JsonUIConfiguration(mapProvider = { state -> JsonUIGoogleMap(state) })` で渡します（`jsonui-compose` を含み、Maps SDK for Android と maps-compose に依存します）。API キーはアプリのマニフェストの `com.google.android.geo.API_KEY` に置きます。
SVG の画像を描くときは、`io.github.ryusei1026:jsonui-compose-svg` も足します（同じリポジトリの SVG の読み手 `minisvg`・`minisvg-android` を含みます。外部のライブラリにも `jsonui-compose` にも依存しません）。

### composite build（`includeBuild`）

このリポジトリ全体を手元（または Git のサブモジュール）に置き、アプリの `settings.gradle.kts` で `kotlin/` を取り込みます。JsonUI のソースを直しながらアプリで試せます。取り込んだビルドはテストの表（`schema/`）とサンプルアプリ（`examples/android`）も読むので、`kotlin/` だけを写しても動きません。

```kotlin
// settings.gradle.kts
includeBuild("../jsonui-native/kotlin")
```

Gradle は `io.github.ryusei1026:jsonui-compose` を、取り込んだビルドの `:jsonui-compose` に置き換えます（書いた版は使われません）。

- アプリの Android Gradle Plugin は、JsonUI と同じ版（`kotlin/gradle/libs.versions.toml` の `agp`）にしてください。Gradle は、ビルドどうしで AGP の版が違うと同期を止めます。
- JsonUI の `compileSdk`（`kotlin/jsonui-compose/build.gradle.kts`）の SDK が要ります。

AGP の版を合わせられないときは、次の `mavenLocal` を使います。

### `mavenLocal`

JsonUI を手元の Maven のリポジトリ（`~/.m2/repository`）に公開して、アプリから読みます。公開する前に、JsonUI の `kotlin/` が Android SDK を見つけられるようにします（環境変数 `ANDROID_HOME` か、`kotlin/local.properties` の `sdk.dir`）。

```sh
(cd kotlin && ./gradlew :jsonui-core:publishToMavenLocal :jsonui-serialization:publishToMavenLocal :jsonui-compose:publishToMavenLocal :jsonui-compose-navigation:publishToMavenLocal :jsonui-compose-video:publishToMavenLocal :jsonui-compose-map:publishToMavenLocal :jsonui-compose-svg:publishToMavenLocal :minisvg:publishToMavenLocal :minisvg-android:publishToMavenLocal)
```

```kotlin
// settings.gradle.kts
dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
        mavenLocal { content { includeGroup("io.github.ryusei1026") } }
    }
}
```

`mavenLocal` は手元の機械にしか無いので、CI でアプリをビルドするなら、CI でも先に公開するか composite build を使います。`includeGroup` で、JsonUI 以外を手元のリポジトリから読まないようにしています。

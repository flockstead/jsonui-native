pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "sdui"

// JSON モデル・パーサ（Android 非依存の純 Kotlin/JVM）
include(":sdui-json-native-core")
// アプリのアクションを kotlinx.serialization の型で受ける部品（純 Kotlin/JVM。コアに kotlinx.serialization を持ち込まない）
include(":sdui-json-native-serialization")
// Jetpack Compose レンダラ（Android ライブラリ）
include(":sdui-json-native-compose")
// 画面の navigation を Material 3 のバーで描く部品（Android ライブラリ。sdui-json-native-compose に Material を持ち込まない）
include(":sdui-json-native-compose-navigation")
// video を Media3 で再生する部品（Android ライブラリ。sdui-json-native-compose に Media3 を持ち込まない）
include(":sdui-json-native-compose-video")
// map を Google の地図で描く部品（Android ライブラリ。sdui-json-native-compose に Google の地図を持ち込まない）
include(":sdui-json-native-compose-map")
// SVG の画像を Bitmap に描く部品（Android ライブラリ。sdui-json-native-compose に SVG の読み込みを持ち込まない）
include(":sdui-json-native-compose-svg")
// SVG の読み手 MiniSVG（純 Kotlin/JVM。sdui-json-native に依存しない独立した部品で、置き場所は ../svg）
include(":sdui-json-native-test-cli")
include(":minisvg")
project(":minisvg").projectDir = file("../svg/kotlin/minisvg")
// MiniSVG の Android の描き手（Android ライブラリ。:minisvg の木を Canvas でなぞる。sdui-json-native・Compose に依存しない）
include(":minisvg-android")
project(":minisvg-android").projectDir = file("../svg/kotlin/minisvg-android")
// 下限の Kotlin のアプリから、公開する成果物を読めるかの検査（公開しない。#1751）
include(":consumer-check")
// サンプルアプリ（examples/android。ライブラリではないので公開しない）
include(":example-android")
project(":example-android").projectDir = file("../examples/android")

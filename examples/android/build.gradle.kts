import java.time.Duration

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    // サンプルのアプリのアクション（DemoAction）を型で宣言する（sdui-json-native-serialization）。
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.roborazzi)
}

// 画面を読む配信の住所（kotlin/gradle.properties）。空なら、同梱の見本を開く。
val publishedBaseUrl = providers.gradleProperty("sdui.publishedBaseUrl").getOrElse("").trim().trimEnd('/')

android {
    namespace = "io.github.flockstead.sdui.example"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.flockstead.sdui.example"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "PUBLISHED_BASE_URL", "\"$publishedBaseUrl\"")
        // 端末のテスト（src/androidTest。エミュレータで本物のキーボード・窓の余白・指の操作・フレームの時間を見る。#1119）。
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // map を Google の地図で描くときの API キー（-Psdui.mapsApiKey=… か環境変数 MAPS_API_KEY）。リポジトリには置かない。
        // 無ければ空のまま入れ、アプリは地図のプロバイダを渡さない（ライブラリの代わりの絵になる）。
        manifestPlaceholders["mapsApiKey"] =
            (findProperty("sdui.mapsApiKey") as String?) ?: System.getenv("MAPS_API_KEY") ?: ""
    }

    // debug の署名を、リポジトリに置いた鍵で固定する（CI のランナーごとに鍵が変わると、端末で上書きで入れられないため）。
    // デバッグ用の鍵で、パスワードも Android の既定（android）。秘密ではなく、配布用の署名には使わない。
    signingConfigs {
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        // アプリの本番のビルドと同じく縮小（R8）を通す。CI の build が毎回作るので、ライブラリや依存を変えて R8 で止まるように
        // なったら（足りないクラスなど）ここで分かる（#1777）。
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
        // 端末で速さを測るためのビルド（scripts/measure-android.sh）。release と同じく debuggable を外し（ベースラインプロファイルと
        // 機械語への変換が効く）、端末に入れられるよう debug の鍵で署名する。配布には使わない。
        create("benchmark") {
            initWith(buildTypes.getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
            isDebuggable = false
            // これまでに測った値（docs/guide/performance.md）と比べられるよう、縮小はしない。
            isMinifyEnabled = false
            isShrinkResources = false
            matchingFallbacks += "release"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        // Robolectric でスクショのテストを回す（#237）。テスト用の Activity をマニフェストから読む。
        unitTests.isIncludeAndroidResources = true
        // 端末のテストを回すエミュレータ（Gradle Managed Devices。#1119）。`./gradlew :example-android:pixel6Api34DebugAndroidTest` で
        // 作って起こし、終わったら止める。画面のキーボード（LatinIME）が要るので ATD ではなく AOSP の像を使う。
        // 手で確かめていたエミュレータ（docs/guide/performance.md の測った値）と同じ API 34・1080×2400 の Pixel 6。
        managedDevices {
            allDevices {
                create<com.android.build.api.dsl.ManagedVirtualDevice>("pixel6Api34") {
                    device = "Pixel 6"
                    apiLevel = 34
                    systemImageSource = "aosp"
                }
            }
        }
    }

    // iOS のサンプルと同じ JSON を読む（コピーせずに参照する）。アセットの直下に demo-responses.json などが入る。
    sourceSets["main"].assets.directories += listOf(
        rootProject.file("../examples/shared").path,
    )
    // 配信の住所が無いときは、見本をアプリに同梱して、配信の代わりに読む（SampleAssets）。
    if (publishedBaseUrl.isEmpty()) {
        sourceSets["main"].assets.directories += rootProject.file("../tools/editor/samples").path
    }
    // 端末のテストは、配信の代わりに見本の画面を返す（テストの APK のアセット。SampleServerRule）。
    sourceSets["androidTest"].assets.directories += listOf(
        rootProject.file("../tools/editor/samples").path,
    )
}

dependencies {
    implementation(project(":sdui-json-native-compose"))
    implementation(project(":sdui-json-native-compose-navigation"))
    implementation(project(":sdui-json-native-compose-video"))
    implementation(project(":sdui-json-native-compose-map"))
    implementation(project(":sdui-json-native-compose-svg"))
    implementation(project(":sdui-json-native-serialization"))
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.activity.compose)
    // 既存の Fragment のアプリに sdui-json-native の画面を 1 つ入れる見本（EmbeddedCampaign。#893）。
    implementation(libs.fragment.ktx)
    // 動く画像を、アプリが裏にいる間は止める（SampleImage）。
    implementation(libs.lifecycle.runtime.compose)
    // 公開画面の一覧・テーマの取得を ViewModel に持つ（PublishedModel。#1050）。
    implementation(libs.lifecycle.viewmodel.compose)
    // 画面の履歴と遷移のアニメーション（予測型の戻るジェスチャーを含む）。
    implementation(libs.navigation3.ui)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    // createComposeRule が使う空の Activity。アプリのモジュールの Robolectric は debug のマージ済みのマニフェストを読むので、
    // debug に入れる（見本のアプリの debug の APK にだけ載る。ライブラリには入らない）。
    debugImplementation(libs.compose.ui.test.manifest)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)

    // 端末のテスト（エミュレータ。#1119）。
    androidTestImplementation(platform(libs.compose.bom))
    androidTestImplementation(libs.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation(libs.androidx.test.uiautomator)
    androidTestImplementation(libs.androidx.test.espresso.core)
}

// スクショの期待画像（#237）。リポジトリに置き、PR で差分を見る。撮り直しは PR のラベル record-screenshots（CI が撮る）か
// ./gradlew :example-android:compareRoborazziDebug :example-android:recordRoborazziDebug -Proborazzi.cleanupOldScreenshots=true（許す差を超えた画像だけ書き換える）、
// 比べるのは verifyRoborazziDebug（CI の Kotlin のジョブが回す）。比べて違ったときの画像は build/outputs/roborazzi に出る。
roborazzi {
    outputDir.set(file("src/test/screenshots"))
}

tasks.withType<Test>().configureEach {
    // 読み込み中のまま止まる画面があっても、CI の Mac を占有し続けない（いまは 48 枚で 1 分ほど）。
    timeout.set(Duration.ofMinutes(15))
    // 見本の画面（画面・骨格・テーマ）と、見本のアプリの取得係が返すデータを、テストから読む（コピーしない）。
    // 部品カタログの描画の記録（#1107。PaintRecord）。撮り直しの run が書き換える。
    systemProperty("sdui.paintDir", file("src/test/paint").absolutePath)
    systemProperty("sdui.editorSamplesDir", rootProject.file("../tools/editor/samples").absolutePath)
    systemProperty("sdui.demoResponses", rootProject.file("../examples/shared/demo-responses.json").absolutePath)
    systemProperty("sdui.capabilities", rootProject.file("../examples/shared/capabilities.json").absolutePath)
    systemProperty("sdui.catalogPictures", rootProject.file("../examples/shared/catalog-pictures.json").absolutePath)
    // 公開中の画面を配信から取って描く煙テスト（PublishedSmokeTest、#332）。-Psdui.publishedSmoke=true のときだけ回る
    // （ネットワークに頼るので PR ごとには回さない）。回すときは配信の中身が変わりうるので、前の結果を使わない。
    val publishedSmoke = providers.gradleProperty("sdui.publishedSmoke").orNull == "true"
    systemProperty("sdui.publishedSmoke", publishedSmoke.toString())
    providers.gradleProperty("sdui.publishedSmokeScreen").orNull?.let { systemProperty("sdui.publishedSmokeScreen", it) }
    if (publishedSmoke) {
        outputs.upToDateWhen { false }
        outputs.doNotCacheIf("配信の中身は変わりうる") { true }
    }
    inputs.dir(rootProject.file("../tools/editor/samples")).withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.file(rootProject.file("../examples/shared/demo-responses.json")).withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.file(rootProject.file("../examples/shared/capabilities.json")).withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.file(rootProject.file("../examples/shared/catalog-pictures.json")).withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.files(fileTree("src/test/paint")).withPathSensitivity(PathSensitivity.RELATIVE)
    // 撮り直しの run は、描画の記録（src/test/paint）を確かめた印に更新日時を書き換える（撮り直しのワークフローが、触らなかった記録を
    // 消した画面の記録として消す）。前の結果・キャッシュで飛ばすと記録が全部消えるので、撮り直しでは必ず回す。
    if (gradle.startParameter.taskNames.any { "recordRoborazzi" in it }) {
        outputs.upToDateWhen { false }
        outputs.doNotCacheIf("撮り直しは描画の記録の更新日時を書き換える") { true }
    }
    testLogging {
        events("failed")
        // 煙テストを回すときは、通ったのか飛ばしたのかをログで分かるようにする。
        if (publishedSmoke) events("passed", "skipped", "failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

// benchmark のビルドは、測るときだけ作る（-Psdui.benchmark=true。CI の build で毎回作らない）。
androidComponents {
    beforeVariants(selector().withBuildType("benchmark")) { variant ->
        variant.enable = providers.gradleProperty("sdui.benchmark").orNull == "true"
    }
}

// スクショは debug だけで撮る（release・benchmark でも同じ絵を描くので、2 回回さない。CI の時間と Mac の負荷を抑える）。
tasks.matching { it.name == "testReleaseUnitTest" || it.name == "testBenchmarkUnitTest" }.configureEach {
    enabled = false
}

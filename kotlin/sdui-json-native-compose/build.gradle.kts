plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
    `maven-publish`
}

android {
    namespace = "io.github.flockstead.sdui.compose"
    compileSdk = 37

    defaultConfig {
        minSdk = 24
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
    }

    testOptions {
        // Robolectric でコンポーズのテストを回す（レイアウトの表）。テスト用の Activity をマニフェストから読む。
        unitTests.isIncludeAndroidResources = true
    }

    // 公開するのは release のバリアントだけ（#23）。
    publishing {
        singleVariant("release") {
            withSourcesJar()
        }
    }
}

kotlin {
    explicitApi()
    // 公開 API の互換を確かめる（sdui-json-native-core と同じ）。check で api/sdui-json-native-compose.api と比べ、変えたら ./gradlew :sdui-json-native-compose:updateKotlinAbi で書き直す。
    // AGP の組み込みの Kotlin では KGP の設定の後半が走らないので、その分は kotlin/build.gradle.kts で補う。
    @OptIn(org.jetbrains.kotlin.gradle.dsl.abi.ExperimentalAbiValidation::class)
    abiValidation {}
}

dependencies {
    api(project(":sdui-json-native-core"))

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.runtime)
    implementation(libs.compose.animation)
    implementation(libs.compose.foundation)
    implementation(libs.compose.ui)
    // 画面のモデルを画面の履歴（ViewModelStoreOwner）に置く（Navigation には依存しない）。
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.lifecycle.runtime.compose)
    // プレビュー（src/debug の見本）。debug のバリアントにだけ入る。
    debugImplementation(libs.compose.ui.tooling.preview)
    debugImplementation(libs.compose.ui.tooling)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    // createComposeRule が使う空の Activity。テストのマニフェストにだけ入れる（ライブラリの debug・release には入れない）。
    testImplementation(libs.compose.ui.test.manifest)
}

tasks.withType<Test>().configureEach {
    // schema/samples をテストから参照する（Swift 側と共有）
    systemProperty("sdui.samplesDir", rootProject.file("../schema/samples").absolutePath)
    // 表だけを変えたときにもテストを回し直す
    inputs.dir(rootProject.file("../schema/samples")).withPathSensitivity(PathSensitivity.RELATIVE)
    // CI のログで、どの行がずれたかを読めるようにする。描き直しの数（SduiRedrawCountTest の redraw-count の行）も出す。
    testLogging {
        events("failed", "standard_out")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

// io.github.ryusei1026:sdui-json-native-compose:<VERSION_NAME>。mavenLocal・Maven Central に出す（#10）（./gradlew publishToMavenLocal。#23）。
// release の部品は Android のプラグインが評価の後に作るので、afterEvaluate で取る。
afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                artifactId = "sdui-json-native-compose"
                from(components["release"])
            }
        }
    }
}

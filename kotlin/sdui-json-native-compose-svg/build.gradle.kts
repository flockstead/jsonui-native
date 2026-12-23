plugins {
    alias(libs.plugins.android.library)
    `maven-publish`
}

// SVG の画像を Bitmap に描く部品（#679）。sdui-json-native-compose は画像を取得・デコードせず（アプリの imageProvider が受け持つ）、
// SVG の読み込みにも依存しない。SVG の画像を出したいアプリだけがこれを入れ、自分の画像ローダーで取得したバイト列を
// SduiSvg.decode に渡す。読むのも描くのも同じリポジトリの MiniSVG（svg/。外部のライブラリに依存しない）。SVG の中の外部の参照
// （<image href> など）は取りに行かない。
android {
    namespace = "io.github.flockstead.sdui.compose.svg"
    compileSdk = 37

    defaultConfig {
        minSdk = 24
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
    }

    publishing {
        singleVariant("release") {
            withSourcesJar()
        }
    }
}

kotlin {
    explicitApi()
    // 公開 API の互換を確かめる（sdui-json-native-compose-video と同じ）。変えたら ./gradlew :sdui-json-native-compose-svg:updateKotlinAbi で書き直す。
    @OptIn(org.jetbrains.kotlin.gradle.dsl.abi.ExperimentalAbiValidation::class)
    abiValidation {}
}

dependencies {
    implementation(project(":minisvg-android"))

    testImplementation(project(":sdui-json-native-core"))
    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
}

tasks.withType<Test>().configureEach {
    // schema/samples をテストから参照する（Swift 側と共有）
    systemProperty("sdui.samplesDir", rootProject.file("../schema/samples").absolutePath)
    inputs.dir(rootProject.file("../schema/samples")).withPathSensitivity(PathSensitivity.RELATIVE)
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

// io.github.ryusei1026:sdui-json-native-compose-svg:<VERSION_NAME>。mavenLocal・Maven Central に出す（#10）（#23）。
afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                artifactId = "sdui-json-native-compose-svg"
                from(components["release"])
            }
        }
    }
}

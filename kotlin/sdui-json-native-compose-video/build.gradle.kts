plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
    `maven-publish`
}

// video を Media3（ExoPlayer と標準の再生の操作 PlayerView）で再生する部品（仕様 13 節）。
// sdui-json-native-compose は動画を取得・再生せず Media3 にも依存しない。そのまま再生したいアプリだけがこれを入れ、
// SduiConfiguration(videoProvider = { SduiMedia3Video(it) }) で渡す。
android {
    namespace = "io.github.flockstead.sdui.compose.video"
    compileSdk = 37

    defaultConfig {
        minSdk = 24
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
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
    // 公開 API の互換を確かめる（sdui-json-native-core と同じ）。check で api/sdui-json-native-compose-video.api と比べ、変えたら ./gradlew :sdui-json-native-compose-video:updateKotlinAbi で書き直す。
    // AGP の組み込みの Kotlin では KGP の設定の後半が走らないので、その分は kotlin/build.gradle.kts で補う。
    @OptIn(org.jetbrains.kotlin.gradle.dsl.abi.ExperimentalAbiValidation::class)
    abiValidation {}
}

dependencies {
    api(project(":sdui-json-native-compose"))

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.runtime)
    implementation(libs.compose.foundation)
    implementation(libs.compose.ui)
    implementation(libs.lifecycle.runtime.compose)
    api(libs.media3.exoplayer)
    implementation(libs.media3.ui)

    testImplementation(libs.junit)
}

tasks.withType<Test>().configureEach {
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

// io.github.ryusei1026:sdui-json-native-compose-video:<VERSION_NAME>。mavenLocal・Maven Central に出す（#10）（#23）。
afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                artifactId = "sdui-json-native-compose-video"
                from(components["release"])
            }
        }
    }
}

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
    `maven-publish`
}

// map を Google の地図（Maps SDK for Android と maps-compose）で描く部品（仕様 13 節「地図」）。
// sdui-json-native-compose は地図の絵を取得せず Google の地図にも依存しない。Google の地図で描きたいアプリだけがこれを入れ、
// SduiConfiguration(mapProvider = { SduiGoogleMap(it) }) で渡す。API キーはアプリのマニフェストの com.google.android.geo.API_KEY（ライブラリは持たない）。
android {
    namespace = "io.github.flockstead.sdui.compose.map"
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
    // 公開 API の互換を確かめる（sdui-json-native-core と同じ）。check で api/sdui-json-native-compose-map.api と比べ、変えたら ./gradlew :sdui-json-native-compose-map:updateKotlinAbi で書き直す。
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
    api(libs.maps.compose)

    testImplementation(libs.junit)
}

tasks.withType<Test>().configureEach {
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

// io.github.ryusei1026:sdui-json-native-compose-map:<VERSION_NAME>。mavenLocal・Maven Central に出す（#10）（#23）。
afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                artifactId = "sdui-json-native-compose-map"
                from(components["release"])
            }
        }
    }
}

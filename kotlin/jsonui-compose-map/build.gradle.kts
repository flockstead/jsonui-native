plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
    `maven-publish`
}

// map を Google の地図（Maps SDK for Android と maps-compose）で描く部品（仕様 13 節「地図」）。
// jsonui-compose は地図の絵を取得せず Google の地図にも依存しない。Google の地図で描きたいアプリだけがこれを入れ、
// JsonUIConfiguration(mapProvider = { JsonUIGoogleMap(it) }) で渡す。API キーはアプリのマニフェストの com.google.android.geo.API_KEY（ライブラリは持たない）。
android {
    namespace = "io.github.flockstead.jsonui.compose.map"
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
    // 公開 API の互換を確かめる（jsonui-core と同じ）。check で api/jsonui-compose-map.api と比べ、変えたら ./gradlew :jsonui-compose-map:updateKotlinAbi で書き直す。
    // AGP の組み込みの Kotlin では KGP の設定の後半が走らないので、その分は kotlin/build.gradle.kts で補う。
    @OptIn(org.jetbrains.kotlin.gradle.dsl.abi.ExperimentalAbiValidation::class)
    abiValidation {}
}

dependencies {
    api(project(":jsonui-compose"))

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

// io.github.ryusei1026:jsonui-compose-map:<VERSION_NAME>。mavenLocal・Maven Central（#10）・非公開の GitHub Packages に出す（#23）。
afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                artifactId = "jsonui-compose-map"
                from(components["release"])
            }
        }
    }
}

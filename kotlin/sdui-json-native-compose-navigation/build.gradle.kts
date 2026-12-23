plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
    `maven-publish`
}

// 画面のバーと遷移の、Android の標準の見た目の部品（画面ドキュメントの navigation を Material 3 のバーで描く。仕様 1.4 節）。
// sdui-json-native-compose は Material に依存させず、標準の見た目が欲しいアプリだけがこれを入れる（設計 10.1 節）。
android {
    namespace = "io.github.flockstead.sdui.compose.navigation"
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
    // 公開 API の互換を確かめる（sdui-json-native-core と同じ）。check で api/sdui-json-native-compose-navigation.api と比べ、変えたら ./gradlew :sdui-json-native-compose-navigation:updateKotlinAbi で書き直す。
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
    implementation(libs.compose.material3)
    // 画面の履歴と遷移のアニメーション（予測型の戻るジェスチャーを含む）。
    implementation(libs.navigation3.ui)
    // 選んでいないタブの画面の戻る操作を止める（NavDisplay は LocalNavigationEventDispatcherOwner の dispatcher に登録する）。
    implementation(libs.navigationevent.compose)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    testImplementation(libs.compose.ui.test.manifest)
}

tasks.withType<Test>().configureEach {
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

// io.github.ryusei1026:sdui-json-native-compose-navigation:<VERSION_NAME>。mavenLocal・Maven Central に出す（#10）（#23）。
afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                artifactId = "sdui-json-native-compose-navigation"
                from(components["release"])
            }
        }
    }
}

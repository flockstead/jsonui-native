plugins {
    alias(libs.plugins.android.library)
    `maven-publish`
}

// MiniSVG の Android の描き手（読み手 :minisvg の木を android.graphics.Canvas でなぞる）。sdui-json-native にも Compose にも依存しない。
// いつでも別のリポジトリに移せるように svg/ に置く。公開 API の互換の検査（abiValidation）は、期待のファイルを Gradle のビルドの外に
// 置けないので付けない（kotlin/build.gradle.kts の Android のライブラリの補いからも外す）。別のリポジトリに移すときに足す。
android {
    namespace = "io.github.flockstead.minisvg.android"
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
}

dependencies {
    api(project(":minisvg"))

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    // 表（JSON）を読むためだけに使う。
    testImplementation(libs.kotlinx.serialization.json)
}

tasks.withType<Test>().configureEach {
    // svg/tables を Swift 側と共有する
    val tables = layout.projectDirectory.dir("../../tables")
    systemProperty("minisvg.tablesDir", tables.asFile.absolutePath)
    inputs.dir(tables).withPathSensitivity(PathSensitivity.RELATIVE)
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}

// io.github.ryusei1026:minisvg-android:<VERSION_NAME>。sdui-json-native-compose-svg が使うので、いっしょに mavenLocal に出す（#23）。
afterEvaluate {
    publishing {
        publications {
            create<MavenPublication>("release") {
                artifactId = "minisvg-android"
                from(components["release"])
            }
        }
    }
}

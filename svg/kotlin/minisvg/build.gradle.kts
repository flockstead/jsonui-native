import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// MiniSVG の読み手（純 Kotlin/JVM。sdui-json-native にも Android にも依存しない。いつでも別のリポジトリに移せるように svg/ に置く）。
plugins {
    alias(libs.plugins.kotlin.jvm)
    `maven-publish`
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
    withSourcesJar()
}

kotlin {
    explicitApi()
    // 公開 API の互換の検査（abiValidation）は、期待のファイルを Gradle のビルドの外（svg/）に置けないので、別のリポジトリに移すときに足す。
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    testImplementation(libs.kotlin.test)
    // 表（JSON）を読むためだけに使う。
    testImplementation(libs.kotlinx.serialization.json)
}

tasks.test {
    // svg/tables を Swift 側と共有する
    val tables = layout.projectDirectory.dir("../../tables")
    systemProperty("minisvg.tablesDir", tables.asFile.absolutePath)
    inputs.dir(tables).withPathSensitivity(PathSensitivity.RELATIVE)
}

// io.github.ryusei1026:minisvg:<VERSION_NAME>。sdui-json-native-compose-svg が使うので、いっしょに mavenLocal に出す（#23）。
publishing {
    publications {
        create<MavenPublication>("release") {
            artifactId = "minisvg"
            from(components["java"])
        }
    }
}

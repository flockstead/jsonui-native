import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// アプリのアクションを kotlinx.serialization の型で受ける部品（JsonUIAppActions）。コア（jsonui-core）は kotlinx.serialization に
// 依存させず、型で受けたいアプリだけがこれを入れる（Android 非依存の純 Kotlin/JVM）。
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
    `maven-publish`
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
    withSourcesJar()
}

kotlin {
    explicitApi()
    // 公開 API の互換を確かめる（jsonui-core と同じ）。変えたら ./gradlew :jsonui-serialization:updateKotlinAbi で書き直す。
    @OptIn(org.jetbrains.kotlin.gradle.dsl.abi.ExperimentalAbiValidation::class)
    abiValidation {}
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    api(project(":jsonui-core"))
    api(libs.kotlinx.serialization.json)
    testImplementation(libs.kotlin.test)
}

tasks.test {
    // schema/samples をテストから参照する（Swift 側と共有）
    systemProperty("jsonui.samplesDir", rootProject.file("../schema/samples").absolutePath)
    inputs.dir(rootProject.file("../schema/samples")).withPathSensitivity(PathSensitivity.RELATIVE)
}

// io.github.ryusei1026:jsonui-serialization:<VERSION_NAME>。mavenLocal・Maven Central（#10）・非公開の GitHub Packages に出す（jsonui-core と同じ）。
publishing {
    publications {
        create<MavenPublication>("release") {
            artifactId = "jsonui-serialization"
            from(components["java"])
        }
    }
}

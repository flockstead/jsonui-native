import org.jetbrains.kotlin.gradle.dsl.JvmTarget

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
    // 公開 API の互換を確かめる（#9）。check で api/sdui-json-native-core.api と比べ、変えたら ./gradlew :sdui-json-native-core:updateKotlinAbi で書き直す。
    // 実験的な機能なので、Kotlin を上げて dump の形だけが変わったときも updateKotlinAbi で書き直す。
    @OptIn(org.jetbrains.kotlin.gradle.dsl.abi.ExperimentalAbiValidation::class)
    abiValidation {}
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    api(libs.kotlinx.coroutines.core)
    testImplementation(libs.kotlin.test)
}

tasks.test {
    // schema/samples をテストから参照する（Swift 側と共有）
    systemProperty("sdui.samplesDir", rootProject.file("../schema/samples").absolutePath)
    // 表だけを変えたときにもテストを回し直す
    inputs.dir(rootProject.file("../schema/samples")).withPathSensitivity(PathSensitivity.RELATIVE)
    // 能力表（schema/capabilities.json、CapabilitiesTest）
    inputs.file(rootProject.file("../schema/capabilities.json")).withPathSensitivity(PathSensitivity.RELATIVE)
    // SduiNative.VERSION が公開する成果物の版とそろっているかを確かめる（scripts/version.sh）。
    systemProperty("sdui.versionName", project.version.toString())
}

// io.github.ryusei1026:sdui-json-native-core:<VERSION_NAME>。mavenLocal・Maven Central に出す（#10）（./gradlew publishToMavenLocal。#23）。
publishing {
    publications {
        create<MavenPublication>("release") {
            artifactId = "sdui-json-native-core"
            from(components["java"])
        }
    }
}

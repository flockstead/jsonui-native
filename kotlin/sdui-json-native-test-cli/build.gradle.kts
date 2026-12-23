import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// 画面 JSON のユニットテストを画面のフォルダとテストのフォルダから回すコマンド（純 Kotlin/JVM。Android に依存しない。#1067）。
// 利用者の CI 向けに、依存を全部入れた jar 1 つ（build/libs/sdui-test.jar）を :sdui-json-native-test-cli:cliJar で作る。
plugins {
    alias(libs.plugins.kotlin.jvm)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    explicitApi()
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(project(":sdui-json-native-core"))
    testImplementation(libs.kotlin.test)
}

tasks.test {
    // 共有の表 schema/samples/screen-tests を、ファイルに書き出してコマンドで回す（実行器のテストと同じ表）。
    systemProperty("sdui.samplesDir", rootProject.file("../schema/samples").absolutePath)
    inputs.dir(rootProject.file("../schema/samples/screen-tests")).withPathSensitivity(PathSensitivity.RELATIVE)
    // `explore` で、ライブラリ自身の見本の画面（tools/editor/samples）をデータの契約の見本（examples/shared）とたどる（#1085）。
    systemProperty("sdui.editorSamplesDir", rootProject.file("../tools/editor/samples").absolutePath)
    systemProperty("sdui.dataContract", rootProject.file("../examples/shared/data-contract.json").absolutePath)
    // 見本の画面のユニットテスト（tools/editor/screen-tests）を、コマンドで回す（#1125）。
    systemProperty("sdui.editorScreenTestsDir", rootProject.file("../tools/editor/screen-tests").absolutePath)
    inputs.dir(rootProject.file("../tools/editor/screen-tests")).withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.dir(rootProject.file("../tools/editor/samples")).withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.file(rootProject.file("../examples/shared/data-contract.json")).withPathSensitivity(PathSensitivity.RELATIVE)
}

// 依存（sdui-json-native-core・kotlinx.coroutines・Kotlin の標準ライブラリ）を全部入れた jar。java -jar sdui-test.jar <画面> <テスト>。
val cliJar by tasks.registering(Jar::class) {
    group = "build"
    description = "Builds sdui-test.jar, a runnable jar with all dependencies"
    archiveFileName.set("sdui-test.jar")
    manifest { attributes("Main-Class" to "io.github.flockstead.sdui.testcli.SduiTestCliKt") }
    duplicatesStrategy = DuplicatesStrategy.EXCLUDE
    from(sourceSets.main.get().output)
    dependsOn(configurations.runtimeClasspath)
    from({ configurations.runtimeClasspath.get().filter { it.name.endsWith(".jar") }.map { zipTree(it) } })
    // 署名・モジュール情報は束ねると壊れるので外す。
    exclude("META-INF/*.SF", "META-INF/*.DSA", "META-INF/*.RSA", "META-INF/versions/*/module-info.class", "module-info.class")
}

tasks.assemble { dependsOn(cliJar) }

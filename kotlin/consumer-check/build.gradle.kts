import org.gradle.api.artifacts.type.ArtifactTypeDefinition

// 下限の Kotlin（libs.versions.toml の kotlin-floor）のアプリから、公開する成果物を読めるかを確かめる（#1751。公開しない）。
// src/floor の小さなアプリのコードを、下限の版の Kotlin のコンパイラ（Compose・serialization のプラグインも同じ版）で作る。依存はアプリと同じ「公開 API の側」だけを見る
// （kotlin-stdlib や kotlinx の版も、アプリで Gradle が選ぶものと同じになる）。
// Gradle のプラグインとしての古い Kotlin は、このビルドの AGP・Gradle では動かないので、コンパイラだけを直接呼ぶ。
plugins {
    alias(libs.plugins.android.library)
}

val floor = libs.versions.kotlin.floor.get()

android {
    namespace = "io.github.flockstead.jsonui.consumercheck"
    compileSdk = 37

    defaultConfig {
        minSdk = 24
    }
}

kotlin {
    // ここで引く kotlin-stdlib も下限の版にする（足し合わせた結果が新しくなりすぎていないかを見るため）。
    coreLibrariesVersion = floor
}

val floorCompiler: Configuration = configurations.create("floorCompiler") {
    isCanBeConsumed = false
}
val floorPlugins: Configuration = configurations.create("floorPlugins") {
    isCanBeConsumed = false
    isTransitive = false
}

dependencies {
    // 公開する成果物は kotlin/build.gradle.kts が全部ここに足す（使っていなくても、新しすぎる版の jar があれば止まる）。
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.runtime)
    implementation(libs.compose.ui)

    floorCompiler(libs.kotlin.floor.compiler)
    floorPlugins(libs.kotlin.floor.compose)
    floorPlugins(libs.kotlin.floor.serialization)
}

val compileWithFloorKotlin = tasks.register<JavaExec>("compileWithFloorKotlin") {
    group = "verification"
    description = "Kotlin $floor のコンパイラで、公開する成果物を使うアプリのコードを作る"
    val sources = layout.projectDirectory.dir("src/floor/kotlin")
    val output = layout.buildDirectory.dir("floor-classes")
    // AAR の中の classes.jar と、ふつうの jar。
    val libraries = configurations.named("releaseCompileClasspath").map { classpath ->
        classpath.incoming.artifactView {
            attributes { attribute(ArtifactTypeDefinition.ARTIFACT_TYPE_ATTRIBUTE, "android-classes-jar") }
        }.files
    }
    val bootClasspath = androidComponents.sdkComponents.bootClasspath
    val plugins: FileCollection = floorPlugins
    inputs.dir(sources).withPathSensitivity(PathSensitivity.RELATIVE)
    inputs.files(libraries).withNormalizer(ClasspathNormalizer::class)
    inputs.files(bootClasspath).withNormalizer(ClasspathNormalizer::class)
    inputs.files(plugins).withNormalizer(ClasspathNormalizer::class)
    outputs.dir(output)
    classpath = floorCompiler
    mainClass.set("org.jetbrains.kotlin.cli.jvm.K2JVMCompiler")
    argumentProviders.add(
        CommandLineArgumentProvider {
            val jars = libraries.get().files + bootClasspath.get().map { it.asFile }
            listOf(
                "-no-stdlib",
                "-no-reflect",
                "-no-jdk",
                "-jvm-target",
                "17",
                *plugins.files.map { "-Xplugin=$it" }.toTypedArray(),
                "-classpath",
                jars.joinToString(File.pathSeparator),
                "-d",
                output.get().asFile.path,
                sources.asFile.path,
            )
        },
    )
}

tasks.named("check") { dependsOn(compileWithFloorKotlin) }

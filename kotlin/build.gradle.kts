plugins {
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.roborazzi) apply false
}

allprojects {
    // 配布名（Maven の groupId）。パッケージ名（import）は io.github.flockstead.* のまま（Central の名前空間は GitHub の個人の名前で取る。#10）
    group = "io.github.ryusei1026"
    version = providers.gradleProperty("VERSION_NAME").get()
}

// Kotlin の整形の検査（#9）。ルールはリポジトリ直下の .editorconfig。ktlint は版を固定して Gradle から取る（Maven Central）。
// ./gradlew ktlintCheck で検査し、./gradlew ktlintFormat で直す。CI の Kotlin のジョブが ktlintCheck を回す。
val ktlint: Configuration by configurations.creating

dependencies {
    ktlint(libs.ktlint.cli) {
        attributes {
            // ktlint-cli は、依存を同梱した jar（shadowed）と依存を分けた jar（external）の両方を出すので、分けたほうを選ぶ
            attribute(Bundling.BUNDLING_ATTRIBUTE, objects.named(Bundling.EXTERNAL))
        }
    }
}

val ktlintSources = listOf("kotlin/**/src/**/*.kt", "kotlin/**/*.kts", "svg/kotlin/**/*.kt", "svg/kotlin/**/*.kts", "examples/android/**/*.kt", "examples/android/**/*.kts")

tasks.register<JavaExec>("ktlintCheck") {
    group = "verification"
    description = "Kotlin のソースを ktlint で検査する"
    classpath = ktlint
    mainClass.set("com.pinterest.ktlint.Main")
    workingDir = rootDir.parentFile
    args(listOf("--relative") + ktlintSources + listOf("!**/build/**"))
}

tasks.register<JavaExec>("ktlintFormat") {
    group = "formatting"
    description = "Kotlin のソースを ktlint で整形する"
    classpath = ktlint
    mainClass.set("com.pinterest.ktlint.Main")
    workingDir = rootDir.parentFile
    args(listOf("--relative", "--format") + ktlintSources + listOf("!**/build/**"))
}

// AGP の組み込みの Kotlin で作る Android のライブラリ（jsonui-compose・-navigation・-video・-map）では、KGP 2.4 の abiValidation の設定の
// 後半（基準の置き場 api/・release のクラスと filters を dump に渡す・check から checkKotlinAbi を回す）が走らない（KGP の kotlin("android") の
// プラグインが回す段取りで、AGP の組み込みの Kotlin では回らない）。各モジュールの abiValidation {} が作った作業に、その後半だけを補う。
// dump の作業の型（KotlinAbiDumpTaskImpl）は KGP の internal なので名前で触る。KGP を上げて前提が崩れたら、黙って比べないままにせず
// ビルドを止める: 作業が見つからない・KGP が先に classes を渡している（補いが要らなくなった）・dump が空（クラスが 0 個）。
subprojects {
    pluginManager.withPlugin("com.android.library") {
        afterEvaluate {
            // svg/ の MiniSVG は、期待のファイルを Gradle のビルドの外に置けないので比べない（svg/kotlin/minisvg-android/build.gradle.kts）。
            if (path == ":minisvg-android") return@afterEvaluate
            // 下限の Kotlin の検査（kotlin/consumer-check）は公開しない。
            if (path == ":consumer-check") return@afterEvaluate
            // Android のライブラリはどれも公開 API を比べる（build.gradle.kts に abiValidation {} を書く）。
            val dump = tasks.findByName("internalDumpKotlinAbi")
                ?: throw GradleException(
                    "$path: KGP の ABI の dump の作業（internalDumpKotlinAbi）が無い。モジュールに abiValidation {} が無ければ足し、" +
                        "KGP を上げて作業の名前が変わったのなら kotlin/build.gradle.kts の補いを直す。",
                )

            @Suppress("UNCHECKED_CAST")
            fun dumpSet(getter: String) = dump.javaClass.getMethod(getter).invoke(dump) as SetProperty<String>

            @OptIn(org.jetbrains.kotlin.gradle.dsl.abi.ExperimentalAbiValidation::class)
            extensions.getByType<org.jetbrains.kotlin.gradle.dsl.KotlinAndroidProjectExtension>().abiValidation {
                referenceDumpDir.convention(layout.projectDirectory.dir("api"))
                // Compose のコンパイラが作るラムダの入れ物（ComposableSingletons$…Kt）は公開 API ではない。名前にハッシュが入り、
                // ラムダを書き換えるだけで変わるので、比べる対象から外す（名前の $ は入れ子の区切りの . として突き合わせる）。
                filters.exclude.byNames.add("**.ComposableSingletons.*")
                dumpSet("getIncludedClasses").addAll(filters.include.byNames)
                dumpSet("getExcludedClasses").addAll(filters.exclude.byNames)
                dumpSet("getIncludedAnnotatedWith").addAll(filters.include.annotatedWith)
                dumpSet("getExcludedAnnotatedWith").addAll(filters.exclude.annotatedWith)
            }
            val classes = tasks.named<org.jetbrains.kotlin.gradle.tasks.KotlinCompileTool>("compileReleaseKotlin").flatMap { it.destinationDirectory }
            val targetInfo = Class.forName("org.jetbrains.kotlin.gradle.tasks.abi.KotlinAbiDumpTaskImpl\$JvmTargetInfo", true, dump.javaClass.classLoader)
            val target = targetInfo.getConstructor(String::class.java, FileCollection::class.java).newInstance("", files(classes))

            @Suppress("UNCHECKED_CAST")
            val jvm = dump.javaClass.getMethod("getJvm").invoke(dump) as ListProperty<Any>
            if (jvm.get().isNotEmpty()) {
                throw GradleException(
                    "$path: KGP が ABI の dump にクラスを渡している（AGP の組み込みの Kotlin に対応した）。kotlin/build.gradle.kts のこの補いを外す。",
                )
            }
            jvm.add(target)
            // 補いの後に KGP が足した場合も、同じクラスを 2 回 dump しないように実行の前に確かめる。
            val targets = jvm.map { it.size }
            val dumpDir = dump.javaClass.getMethod("getDumpDir").invoke(dump) as DirectoryProperty
            val projectPath = path
            dump.doFirst {
                if (targets.get() != 1) {
                    throw GradleException("$projectPath: ABI の dump の対象が ${targets.get()} 個ある。KGP が対応したなら kotlin/build.gradle.kts の補いを外す。")
                }
            }
            // クラスが 1 つも出ないのは、classes が渡っていない（KGP の内部が変わった）とき。空の基準を書かせない。
            dump.doLast {
                val classes = dumpDir.get().asFileTree.matching { include("**/*.api") }.files
                    .sumOf { file -> file.readLines().count { it.contains(" class ") || it.contains(" interface ") } }
                if (classes == 0) {
                    throw GradleException("$projectPath: ABI の dump が空（クラスが 0 個）。kotlin/build.gradle.kts の補いを直す。")
                }
            }
            tasks.named("check") { dependsOn("checkKotlinAbi") }
        }
    }
}

// 公開するモジュールを、作る側より古い Kotlin のアプリからも読めるようにする（#1751）。Kotlin のコンパイラは、自分より 2 つ以上新しい
// 版のメタデータを読めない（2.2 は 2.3 まで）ので、下限（libs.versions.toml の kotlin-floor）の版の言語・API で作り、JsonUI 自身が求める
// kotlin-stdlib も下限の版にする（ほかの依存がもっと新しい版を引くことはあるが、下限から読める 2.3 までにとどめる）。
// 当てたモジュールは、下限のコンパイラで作る検査（consumer-check）の依存にも足す。
val kotlinFloor = libs.versions.kotlin.floor.get()
val kotlinFloorLanguage = org.jetbrains.kotlin.gradle.dsl.KotlinVersion.fromVersion(kotlinFloor.substringBeforeLast('.'))

subprojects {
    val published = this
    pluginManager.withPlugin("maven-publish") {
        rootProject.findProject(":consumer-check")?.let { check ->
            check.pluginManager.withPlugin("com.android.library") { check.dependencies.add("implementation", published) }
        }
        extensions.configure<org.jetbrains.kotlin.gradle.dsl.KotlinBaseExtension> {
            coreLibrariesVersion = kotlinFloor
        }
        // テストは配らないので、今の版の言語・API のまま作る。
        tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinJvmCompile>().matching { "Test" !in it.name }.configureEach {
            compilerOptions {
                languageVersion.set(kotlinFloorLanguage)
                apiVersion.set(kotlinFloorLanguage)
            }
        }
    }
}

// Maven Central（Central Portal）に出すための共通の設定（#10）。maven-publish を使うモジュールすべてに当てる。
// - POM の URL・SCM は公開用のリポジトリ（flockstead/jsonui-native）を指す。
// - POM に名前・説明・URL・SCM・開発者・ライセンスを入れる。ライセンス（Apache License 2.0）は
//   gradle.properties の POM_LICENSE_NAME・POM_LICENSE_URL から読む。無いときは束（centralBundle）を作らずに止める。
// - Central は Javadoc の jar を求めるが、Kotlin のソースには Javadoc が無いので、案内の 1 枚と LICENSE・NOTICE を入れた jar を付ける。
// - 署名の鍵は環境変数 JSONUI_SIGNING_KEY（ASCII armor の秘密鍵）・JSONUI_SIGNING_PASSWORD から読む。無ければ署名しない
//   （publishToMavenLocal は今までどおり署名なしで動く）。鍵はリポジトリに置かない。
// - publishAllPublicationsToCentralStagingRepository が build/central-staging に Maven の並びで書き出し（md5・sha1 も付く）、
//   ./gradlew centralBundle がそれを 1 つの zip にする。zip を Central Portal に上げるのは scripts/publish-central.sh（docs/maintainers/publishing.md）。
val centralStaging = layout.buildDirectory.dir("central-staging")
val pomLicenseName = providers.gradleProperty("POM_LICENSE_NAME")
val pomLicenseUrl = providers.gradleProperty("POM_LICENSE_URL")
val signingKey = providers.environmentVariable("JSONUI_SIGNING_KEY")
val signingPassword = providers.environmentVariable("JSONUI_SIGNING_PASSWORD")
val gitHubPackagesUrl = "https://maven.pkg.github.com/flockstead/jsonui"

subprojects {
    pluginManager.withPlugin("maven-publish") {
        apply(plugin = "signing")
        val javadocJar = tasks.register<Jar>("emptyJavadocJar") {
            archiveClassifier.set("javadoc")
            from(rootProject.file("gradle/publishing/javadoc-README.md")) { rename { "README.md" } }
            from(rootProject.file("../LICENSE"), rootProject.file("../NOTICE"))
        }
        val moduleName = project.name
        tasks.matching { it.name == "publishAllPublicationsToCentralStagingRepository" }.configureEach {
            mustRunAfter(rootProject.tasks.named("cleanCentralStaging"))
        }
        val stagingTask = "${project.path}:publishAllPublicationsToCentralStagingRepository"
        rootProject.tasks.named("centralBundle") { dependsOn(stagingTask) }
        val gitHubPackagesTask = "${project.path}:publishAllPublicationsToGitHubPackagesRepository"
        rootProject.tasks.named("publishGitHubPackages") { dependsOn(gitHubPackagesTask) }
        extensions.configure<PublishingExtension> {
            repositories {
                maven {
                    name = "centralStaging"
                    url = uri(centralStaging)
                }
                // GitHub Packages（非公開の Maven）。リポジトリに入れる人だけに、まだ出していない版を配る。
                // 資格は Gradle のプロパティ gitHubPackagesUsername・gitHubPackagesPassword から読む（ワークフローは
                // ORG_GRADLE_PROJECT_ の環境変数で渡す）。このリポジトリへの公開を頼んだときだけ要る。
                maven {
                    name = "gitHubPackages"
                    url = uri(gitHubPackagesUrl)
                    credentials(PasswordCredentials::class)
                }
            }
            publications.withType<MavenPublication>().configureEach {
                artifact(javadocJar)
                pom {
                    name.set(moduleName)
                    description.set("JsonUI: JSON から SwiftUI / Jetpack Compose の画面を組み立てるサーバ駆動 UI のライブラリ（$moduleName）")
                    url.set("https://github.com/flockstead/jsonui-native")
                    if (pomLicenseName.isPresent) {
                        licenses {
                            license {
                                name.set(pomLicenseName)
                                url.set(pomLicenseUrl)
                            }
                        }
                    }
                    developers {
                        developer {
                            id.set("flockstead")
                            name.set("flockstead")
                            url.set("https://github.com/flockstead")
                        }
                    }
                    scm {
                        url.set("https://github.com/flockstead/jsonui-native")
                        connection.set("scm:git:https://github.com/flockstead/jsonui-native.git")
                        developerConnection.set("scm:git:ssh://git@github.com/flockstead/jsonui-native.git")
                    }
                }
            }
        }
        extensions.configure<SigningExtension> {
            isRequired = false
            if (signingKey.isPresent) {
                useInMemoryPgpKeys(signingKey.get(), signingPassword.orNull ?: "")
                sign(extensions.getByType<PublishingExtension>().publications)
            }
        }
    }
}

tasks.register<Delete>("cleanCentralStaging") {
    delete(centralStaging)
}

tasks.register<Zip>("centralBundle") {
    group = "publishing"
    description = "Maven Central（Central Portal）に上げる束を作る（build/distributions/central-bundle.zip）"
    // 各モジュールの publishAllPublicationsToCentralStagingRepository は、上の maven-publish の設定が足す。
    dependsOn("cleanCentralStaging")
    archiveFileName.set("central-bundle.zip")
    destinationDirectory.set(layout.buildDirectory.dir("distributions"))
    from(centralStaging) { exclude("**/maven-metadata*") }
    val licenseName = pomLicenseName
    val signed = signingKey
    doFirst {
        if (!licenseName.isPresent) {
            throw GradleException("POM_LICENSE_NAME・POM_LICENSE_URL が無い。gradle.properties を見る。ライセンスの無い版は Central に出せない。")
        }
        if (!signed.isPresent) {
            throw GradleException("JSONUI_SIGNING_KEY が無い。Central に出す束は署名が要る。")
        }
    }
}

// GitHub Packages に 9 つの成果物を出す（.github/workflows/android-packages.yml が手動で回す。docs/maintainers/publishing.md）。
// GitHub Packages は同じ版を上書きできないので、ワークフローは -PVERSION_NAME=<版>-dev.<日時>.g<commit> で毎回違う版にする。
tasks.register("publishGitHubPackages") {
    group = "publishing"
    description = "GitHub Packages（$gitHubPackagesUrl）に公開する成果物をすべて出す"
    // 各モジュールの publishAllPublicationsToGitHubPackagesRepository は、上の maven-publish の設定が足す。
}

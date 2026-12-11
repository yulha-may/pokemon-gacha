plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 버전/저장소는 -PappVersionName=1.2.3 -PgithubRepo=owner/repo 로 덮어쓸 수 있음
val appVersionName = (findProperty("appVersionName") as String?)?.ifBlank { null } ?: "1.0.0"
val githubRepo = (findProperty("githubRepo") as String?)?.ifBlank { null }
    ?: System.getenv("GITHUB_REPOSITORY") ?: ""

// 1.2.3 → 10203 (업데이트 시 versionCode 가 항상 커지도록)
fun versionCodeOf(name: String): Int {
    val p = name.split("-")[0].split(".").map { it.toIntOrNull() ?: 0 } + listOf(0, 0, 0)
    return p[0] * 10000 + p[1] * 100 + p[2]
}

val keystorePath: String? = System.getenv("KEYSTORE_PATH")

android {
    namespace = "com.pokegacha.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.pokegacha.app"
        minSdk = 26
        targetSdk = 35
        versionCode = versionCodeOf(appVersionName).coerceAtLeast(1)
        versionName = appVersionName
        buildConfigField("String", "GITHUB_REPO", "\"$githubRepo\"")
    }

    signingConfigs {
        create("release") {
            if (keystorePath != null && file(keystorePath).exists()) {
                storeFile = file(keystorePath)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // 서명키가 없으면 디버그 키로 서명 (이 경우 앱 내 업데이트 시 서명 불일치로 설치 실패할 수 있음)
            signingConfig = if (keystorePath != null && file(keystorePath).exists())
                signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
}

import org.gradle.api.tasks.testing.Test

/**
 * CH-58：生产服务器地址唯一来源（不含 /api/v1 后缀由 TokenStore.normalizeBaseUrl 处理）。
 * debug / release 共用同一默认值，禁止再写本机回环或内网占位地址。
 */
val defaultApiBaseUrl = System.getenv("KM_API_BASE_URL") ?: "https://www.chlszkj.com/api/v1"

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
    alias(libs.plugins.ktlint)
    alias(libs.plugins.detekt)
}

android {
    namespace = "com.keimai.crm"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.keimai.crm"
        minSdk = 26
        targetSdk = 34
        versionCode = 19
        versionName = "2.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables { useSupportLibrary = true }
    }

    signingConfigs {
        create("enterprise") {
            // Enterprise signing material is injected by CI; never committed.
            storeFile = file(System.getenv("KM_KEYSTORE_PATH") ?: "debug.keystore")
            storePassword = System.getenv("KM_KEYSTORE_PASSWORD") ?: ""
            keyAlias = System.getenv("KM_KEY_ALIAS") ?: ""
            keyPassword = System.getenv("KM_KEY_PASSWORD") ?: ""
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("enterprise")
            buildConfigField("String", "MIN_APP_VERSION", "\"2.1.0\"")
            buildConfigField("String", "TIMEZONE", "\"Asia/Shanghai\"")
            // 生产地址统一由顶部 defaultApiBaseUrl 提供；CI 需要覆盖时仍可用 KM_API_BASE_URL。
            buildConfigField("String", "API_BASE_URL", "\"$defaultApiBaseUrl\"")
        }
        debug {
            isMinifyEnabled = false
            buildConfigField("String", "MIN_APP_VERSION", "\"2.1.0\"")
            buildConfigField("String", "TIMEZONE", "\"Asia/Shanghai\"")
            // debug 与 release 同默认生产地址；仅显式设置 KM_API_BASE_URL 才允许覆盖。
            buildConfigField("String", "API_BASE_URL", "\"$defaultApiBaseUrl\"")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
        freeCompilerArgs += listOf("-opt-in=kotlinx.serialization.ExperimentalSerializationApi")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons.extended)
    implementation(libs.compose.navigation)
    debugImplementation(libs.compose.ui.tooling)

    implementation(libs.hilt.android)
    implementation(libs.hilt.navigation.compose)
    ksp(libs.hilt.compiler)

    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)

    implementation(libs.work.runtime.ktx)
    implementation(libs.work.hilt)

    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.retrofit)
    implementation(libs.retrofit.kotlinx.serialization)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.security.crypto)

    testImplementation(libs.junit.jupiter)
    testImplementation(libs.mockk)
    testImplementation(libs.turbine)
}

kotlin {
    compilerOptions {
        freeCompilerArgs.add("-Xjvm-default=all")
    }
}

detekt {
    buildUponDefaultConfig = true
    allRules = false
}

// 依赖用的是 JUnit 5（junit-jupiter），必须显式打开平台，否则 testDebugUnitTest 收集不到用例。
tasks.withType<Test>().configureEach {
    useJUnitPlatform()
}

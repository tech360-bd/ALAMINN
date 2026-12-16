plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "ai.alo"
    compileSdk = 35

    defaultConfig {
        applicationId = "ai.alo"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"

        // Release default: production HTTPS endpoint only.
        buildConfigField("String", "ALO_API_BASE_URL", "\"https://alaminn.info\"")
        buildConfigField("boolean", "ALLOW_CLEARTEXT_DEV_ENDPOINT", "false")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        debug {
            // Debug-only emulator loopback. Never packaged into release builds.
            buildConfigField("String", "ALO_API_BASE_URL", "\"http://10.0.2.2:3000\"")
            buildConfigField("boolean", "ALLOW_CLEARTEXT_DEV_ENDPOINT", "true")
        }
        release {
            isMinifyEnabled = false
            buildConfigField("String", "ALO_API_BASE_URL", "\"https://alaminn.info\"")
            buildConfigField("boolean", "ALLOW_CLEARTEXT_DEV_ENDPOINT", "false")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
}

plugins {
    id("com.android.application")
}

android {
    namespace = "ai.axton.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "ai.axton.app"
        minSdk = 23
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}


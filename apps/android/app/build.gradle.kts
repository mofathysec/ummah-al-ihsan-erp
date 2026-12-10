plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

val apiOrigin = providers.gradleProperty("ihsanApiOrigin").orNull?.trimEnd('/')
    ?: error("Pass -PihsanApiOrigin=<HTTPS API origin> (use the origin printed by scripts/start-demo.sh).")
require(Regex("https://[A-Za-z0-9.-]+").matches(apiOrigin)) { "ihsanApiOrigin must be an HTTPS origin without a path" }

android {
    namespace = "org.ummahalihsan.erp"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "org.ummahalihsan.erp"
        minSdk = 24
        targetSdk = 37
        versionCode = 2
        buildConfigField("String", "API_ORIGIN", "\"${apiOrigin}\"")
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        release {
            optimization {
                enable = true
                packageScope = setOf("androidx.**", "kotlin.**", "kotlinx.**")
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.kotlinx.serialization.json)
    implementation("androidx.compose.material:material-icons-extended")
    testImplementation(libs.junit)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}
import groovy.json.JsonOutput
import groovy.json.JsonSlurper

plugins {
    alias(libs.plugins.android.application)
}

val acceptedKeys = JsonSlurper().parse(rootProject.file("accepted-keys.json")) as Map<*, *>

fun acceptedKeysOf(environment: String): String {
    val keys = acceptedKeys[environment] ?: emptyMap<String, String>()
    return JsonOutput.toJson(JsonOutput.toJson(keys))
}

val releaseVersionName = providers.gradleProperty("releaseVersionName").orElse("0.0.0-dev")
val releaseVersionCode = providers.gradleProperty("releaseVersionCode").map(String::toInt).orElse(1)
val bridgeProtocol = 1

android {
    namespace = "xyz.nntin.myhome"
    compileSdk = 36

    defaultConfig {
        minSdk = 35
        targetSdk = 36
        versionCode = releaseVersionCode.get()
        versionName = releaseVersionName.get()
        ndk {
            abiFilters += "arm64-v8a"
        }
        buildConfigField("int", "BRIDGE_PROTOCOL", bridgeProtocol.toString())
        buildConfigField("String", "MLKIT_DETECTOR", "\"${libs.versions.mlkit.detection.get()}\"")
        buildConfigField("String", "MLKIT_LABELER", "\"${libs.versions.mlkit.labeling.get()}\"")
    }

    flavorDimensions += "environment"
    productFlavors {
        create("production") {
            dimension = "environment"
            applicationId = "xyz.nntin.myhome"
            manifestPlaceholders["hostName"] = "home.nntin.xyz"
            manifestPlaceholders["intentScheme"] = "myhome"
            buildConfigField("String", "INTENT_SCHEME", "\"myhome\"")
            buildConfigField("String", "ACCEPTED_CONTEXT_KEYS", acceptedKeysOf("production"))
            buildConfigField("String", "ENVIRONMENT", "\"production\"")
            buildConfigField("String", "ORIGIN", "\"https://home.nntin.xyz\"")
        }
        create("staging") {
            dimension = "environment"
            applicationId = "xyz.nntin.myhome.staging"
            manifestPlaceholders["hostName"] = "home-staging.nntin.xyz"
            manifestPlaceholders["intentScheme"] = "myhome-staging"
            buildConfigField("String", "INTENT_SCHEME", "\"myhome-staging\"")
            buildConfigField("String", "ACCEPTED_CONTEXT_KEYS", acceptedKeysOf("staging"))
            buildConfigField("String", "ENVIRONMENT", "\"staging\"")
            buildConfigField("String", "ORIGIN", "\"https://home-staging.nntin.xyz\"")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = true
        checkReleaseBuilds = true
    }
}

dependencies {
    implementation(libs.androidbrowserhelper)
    implementation(libs.androidx.activity)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.webkit)
    implementation(libs.camera.camera2)
    implementation(libs.camera.core)
    implementation(libs.camera.lifecycle)
    implementation(libs.camera.view)
    implementation(libs.mlkit.detection)
    implementation(libs.mlkit.detection.custom)
    implementation(libs.mlkit.labeling)
    testImplementation(libs.json)
    testImplementation(libs.junit)
}

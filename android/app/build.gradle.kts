plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

/**
 * Release signing (Part 1.4). The keystore and its passwords are kept by the owner and NEVER committed.
 * Set them in ~/.gradle/gradle.properties (tripLoggerStoreFile, tripLoggerStorePassword, tripLoggerKeyAlias,
 * tripLoggerKeyPassword) or as environment variables (TRIP_LOGGER_STORE_FILE, …). When present, debug builds are
 * signed with the same key, so every build installs over the last one. Without them, debug builds fall back to the
 * machine's debug key and print a warning.
 */
fun signingValue(prop: String, env: String): String? =
    (findProperty(prop) as String?)?.takeIf { it.isNotBlank() } ?: System.getenv(env)?.takeIf { it.isNotBlank() }

val tripStoreFile = signingValue("tripLoggerStoreFile", "TRIP_LOGGER_STORE_FILE")
val tripSigned = tripStoreFile != null && file(tripStoreFile).isFile
if (!tripSigned) logger.warn("TripLogger: no release keystore configured; using the debug key (see android/README.md)")

android {
    namespace = "app.elevationprofile.triplogger"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.elevationprofile.triplogger"
        minSdk = 26
        targetSdk = 35
        versionCode = 4
        versionName = "0.3.0"
    }

    signingConfigs {
        if (tripSigned) {
            create("owner") {
                storeFile = file(tripStoreFile!!)
                storePassword = signingValue("tripLoggerStorePassword", "TRIP_LOGGER_STORE_PASSWORD")
                keyAlias = signingValue("tripLoggerKeyAlias", "TRIP_LOGGER_KEY_ALIAS") ?: "triplogger"
                keyPassword = signingValue("tripLoggerKeyPassword", "TRIP_LOGGER_KEY_PASSWORD")
                    ?: signingValue("tripLoggerStorePassword", "TRIP_LOGGER_STORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (tripSigned) signingConfig = signingConfigs.getByName("owner")
        }
        debug {
            if (tripSigned) signingConfig = signingConfigs.getByName("owner")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}

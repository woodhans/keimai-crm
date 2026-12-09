# KeiMai CRM release rules.
# The report-signing nonce is issued at login; no signing material is embedded here.

-keepattributes *Annotation*, InnerClasses, Signature, Exceptions
-dontwarn kotlinx.serialization.**
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.keimai.crm.generated.**$$serializer { *; }
-keepclassmembers class com.keimai.crm.generated.** { *** Companion; }
-keepclasseswithmembers class com.keimai.crm.generated.** { kotlinx.serialization.KSerializer serializer(...); }

-keep class com.keimai.crm.data.remote.dto.** { *; }
-keep class com.keimai.crm.domain.model.** { *; }

-dontwarn okhttp3.**
-dontwarn okio.**
-keep class okhttp3.internal.** { *; }
-dontwarn retrofit2.**
-keep class retrofit2.** { *; }

-keep class androidx.room.** { *; }
-keep class androidx.work.** { *; }
-keep class com.google.dagger.hilt.** { *; }
-keep class dagger.hilt.** { *; }
-keep class javax.inject.** { *; }

# Never log or retain phone numbers, tokens, hashes or key material.
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
}

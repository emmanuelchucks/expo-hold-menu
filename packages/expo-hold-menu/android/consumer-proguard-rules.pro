# Keep Expo Modules Record classes and properties for expo-hold-menu under R8 minification.
-keep class expo.modules.holdmenu.**Record { *; }
-keepclassmembers class expo.modules.holdmenu.** {
  @expo.modules.kotlin.records.Field *;
}

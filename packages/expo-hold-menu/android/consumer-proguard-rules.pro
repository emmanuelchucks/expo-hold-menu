# Expo Modules creates these views reflectively; keep them under R8 minification.
-keep class com.emmanuelchucks.holdmenu.ExpoHoldMenuModule { *; }
-keep class com.emmanuelchucks.holdmenu.HoldMenuView { *; }
-keep class com.emmanuelchucks.holdmenu.HoldMenu*View { *; }

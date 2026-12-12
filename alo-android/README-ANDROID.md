# ALO AI Android
Independent Kotlin client (login + chat over the same ALO backend API).
Build (requires JDK 17 + Android SDK 35 + Gradle wrapper):
  cd alo-platform/android && gradle wrapper && ./gradlew assembleDebug
Status on the audit machine: SDK present, **Java runtime absent → build BLOCKED** here.
Do not claim release until APK builds, installs, and login/chat are device-tested.

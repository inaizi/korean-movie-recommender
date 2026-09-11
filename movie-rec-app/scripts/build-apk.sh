#!/usr/bin/env bash
# scripts/build-apk.sh
set -euo pipefail
APP_DIR="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$APP_DIR"
: "${ANDROID_HOME:=${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
export ANDROID_HOME
if [[ -n "${APK_JAVA_HOME:-}" ]]; then
  export JAVA_HOME="$APK_JAVA_HOME"
elif [[ "$(uname -s)" == Darwin ]] && command -v brew >/dev/null; then
  export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
else
  : "${JAVA_HOME:?Set JAVA_HOME to JDK 17 or APK_JAVA_HOME to the desired JDK}"
  export JAVA_HOME
fi
export PATH="$JAVA_HOME/bin:$PATH"
APK_ARCHITECTURES="${APK_ARCHITECTURES:-arm64-v8a}"
APK_DESTINATION="${APK_DESTINATION:-$APP_DIR/../movie-rec-ko.apk}"
APK_SIGNING_DIR="${APK_SIGNING_DIR:-$HOME/.android/keystores/movie-rec-ko}"
mkdir -p "$APK_SIGNING_DIR"
chmod 700 "$APK_SIGNING_DIR"
if [[ ! -f "$APK_SIGNING_DIR/release.jks" ]]; then
  umask 077
  openssl rand -hex 24 > "$APK_SIGNING_DIR/password"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$APK_SIGNING_DIR/release.jks" \
    -storepass:file "$APK_SIGNING_DIR/password" -keypass:file "$APK_SIGNING_DIR/password" \
    -alias movie-rec-ko -keyalg RSA -keysize 2048 -validity 10000 \
    -dname 'CN=Movie Rec KO,OU=Local App,O=Movie Rec,C=KR'
fi
npm run typecheck
npm test
npx expo prebuild --platform android --no-install
# Metro does not delete renamed drawables; remove only its generated resource directory.
rm -rf android/app/build/generated/res/react
(
  cd android
  ./gradlew :app:assembleRelease "-PreactNativeArchitectures=$APK_ARCHITECTURES" \
    -Pexpo.useLegacyPackaging=true -Pandroid.enableMinifyInReleaseBuilds=true \
    -Pandroid.enableShrinkResourcesInReleaseBuilds=true -Pandroid.enableBundleCompression=true \
    '-Dorg.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1024m' --max-workers=4
)
BUILD_TOOLS_VERSION="$(node -e 'const s=require("fs").readFileSync("node_modules/react-native/gradle/libs.versions.toml","utf8");process.stdout.write(s.match(/^buildTools = "([^"]+)"/m)[1]);')"
SIGNER="$ANDROID_HOME/build-tools/$BUILD_TOOLS_VERSION/apksigner"
"$SIGNER" sign --ks "$APK_SIGNING_DIR/release.jks" --ks-key-alias movie-rec-ko \
  --ks-pass "file:$APK_SIGNING_DIR/password" \
  --out "$APK_DESTINATION" android/app/build/outputs/apk/release/app-release.apk
"$SIGNER" verify --verbose "$APK_DESTINATION"
node -e 'const fs=require("fs");const bytes=fs.statSync(process.argv[1]).size;process.stdout.write(`APK: ${(bytes/1000000).toFixed(2)} MB / ${(bytes/1024/1024).toFixed(2)} MiB\n`);if(bytes>80000000) process.exit(1);' "$APK_DESTINATION"
shasum -a 256 "$APK_DESTINATION"

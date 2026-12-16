#!/bin/bash
# 우리집 체크리스트 — WebView APK 로컬 빌드 (Gradle 없이 aapt2 + d8 + apksigner)
#
# 사용법:
#   bash android/build-apk.sh [출력.apk]
#   기본 출력: downloads/family_checklist.apk
#
# 준비물(컨테이너에 이미 있음):
#   /workspace/work/apk-build/jdk-17.0.21.1+2   Temurin JDK 17
#   /workspace/work/apk-build/bt/android-14     build-tools 34 (aapt2, d8, zipalign, apksigner)
#   /workspace/work/apk-build/plat/android-34/android.jar
#   /workspace/work/apk-build/family-checklist.keystore  (없으면 새로 만들고 보관)
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
export JAVA_HOME=/workspace/work/apk-build/jdk-17.0.21.1+2
export PATH="$JAVA_HOME/bin:$PATH"

BT=/workspace/work/apk-build/bt/android-14
PLAT=/workspace/work/apk-build/plat/android-34/android.jar
SRC="$REPO/android/app/src/main"
OUT="$REPO/android/build"
APK_OUT="${1:-/workspace/downloads/family_checklist.apk}"

PKG=com.kimtaeyoun.familychecklist
VERSION_CODE=4
VERSION_NAME=1.2.3
STORE_PASS="family-checklist-2026"
SAVED_KS=/workspace/work/apk-build/family-checklist.keystore

rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/dex"

# ── 웹앱 에셋을 APK 안에 내장 (오프라인/브라우저 없는 폰에서도 같은 화면이 열리도록) ──
# repo root 의 최신 웹앱 파일을 android/app/src/main/assets/ 로 매 빌드마다 새로 복사한다.
ASSETS="$SRC/assets"
rm -rf "$ASSETS"
mkdir -p "$ASSETS"
for f in index.html style.css app.js sw.js manifest.json icon-192.png icon-512.png icon-maskable-512.png; do
  if [ ! -f "$REPO/$f" ]; then
    echo "내장할 웹앱 파일이 없습니다: $REPO/$f" >&2
    exit 1
  fi
  cp -f "$REPO/$f" "$ASSETS/$f"
done
echo "== 0. 웹앱 에셋 내장 복사 → $ASSETS"
ls -l "$ASSETS"

echo "== 1. Java 컴파일"
javac -nowarn -source 11 -target 11 -classpath "$PLAT" -d "$OUT/classes" \
  $(find "$SRC/java" -name '*.java')

echo "== 2. dex (d8, min-api 24)"
"$BT/d8" --lib "$PLAT" --min-api 24 --output "$OUT/dex" \
  $(find "$OUT/classes" -name '*.class')

echo "== 3. 리소스 컴파일 (aapt2 compile)"
"$BT/aapt2" compile --dir "$SRC/res" -o "$OUT/res.zip"

echo "== 4. 리소스 링크 (aapt2 link)"
"$BT/aapt2" link -o "$OUT/base.apk" \
  -I "$PLAT" \
  --manifest "$SRC/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  -A "$ASSETS" \
  --java "$OUT/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  --auto-add-overlay

echo "== 5. classes.dex 넣기"
python3 - "$OUT" <<'PY'
import sys, zipfile, os
out = sys.argv[1]
apk = os.path.join(out, 'base.apk')
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(os.path.join(out, 'dex', 'classes.dex'), 'classes.dex')
with zipfile.ZipFile(apk) as z:
    print('entries:', z.namelist())
PY

echo "== 6. zipalign"
"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

echo "== 7. 서명"
KS="$OUT/family-checklist.keystore"
if [ -f "$SAVED_KS" ]; then
  cp -f "$SAVED_KS" "$KS"
  echo "저장된 서명 키 재사용: $SAVED_KS"
else
  keytool -genkeypair -v -keystore "$KS" -alias familychecklist \
    -keyalg RSA -keysize 2048 -validity 10000 -storetype PKCS12 \
    -storepass "$STORE_PASS" -keypass "$STORE_PASS" \
    -dname "CN=Family Checklist, OU=Personal, O=Kimtaeyoun, L=Daejeon, C=KR" 2>&1 | tail -3
  cp -f "$KS" "$SAVED_KS"
  echo "새 서명 키 생성 후 보관: $SAVED_KS"
fi

mkdir -p "$(dirname "$APK_OUT")"
"$BT/apksigner" sign \
  --ks "$KS" --ks-key-alias familychecklist \
  --ks-pass "pass:$STORE_PASS" --key-pass "pass:$STORE_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --min-sdk-version 24 \
  --out "$APK_OUT" "$OUT/aligned.apk"

echo "== 8. 검증"
"$BT/apksigner" verify --min-sdk-version 24 --verbose --print-certs "$APK_OUT"
ls -l "$APK_OUT"
sha256sum "$APK_OUT"

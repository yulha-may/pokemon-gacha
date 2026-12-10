#!/usr/bin/env bash
# 새 서명키를 만들고 GitHub 시크릿에 넣을 값을 출력합니다. (JDK 의 keytool 필요)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p signing
[ -e signing/release.jks ] && { echo "signing/release.jks 가 이미 있어요. 덮어쓰지 않습니다."; exit 1; }
PW=$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)
keytool -genkeypair -keystore signing/release.jks -alias pokegacha -keyalg RSA -keysize 2048 \
  -validity 10000 -storepass "$PW" -keypass "$PW" -dname "CN=Pokemon Gacha"
base64 < signing/release.jks | tr -d '\n' > signing/KEYSTORE_BASE64.txt
echo "KEYSTORE_BASE64  = signing/KEYSTORE_BASE64.txt 내용"
echo "KEYSTORE_PASSWORD = $PW"
echo "KEY_ALIAS         = pokegacha"
echo "KEY_PASSWORD      = $PW"

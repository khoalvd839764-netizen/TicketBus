#!/usr/bin/env bash
# Tạo APK của 4 app và danh sách cho nút "Tải app Android" ở màn đăng nhập Web Admin.
#   bash scripts/apk.sh build <địa chỉ máy chủ> [app...]   build bản release rồi đưa vào downloads/
#   bash scripts/apk.sh collect [app...]                   chỉ gom bản release đã build sẵn
#   bash scripts/apk.sh upload                             đưa lên GitHub Release "apk"; lần Deploy sau sẽ chuyển lên AWS
# app: passenger pos counter staff passenger-x86 (mặc định cả năm)
# passenger-x86 là App Hành khách cho máy ảo như LDPlayer; các bản khác chỉ chạy trên điện thoại thật (chip ARM)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
die() { echo "Lỗi: $*" >&2; exit 1; }

action="${1:-}"; shift || true
url=""
case "$action" in
  build)
    url="${1:-}"; shift || true
    [[ "$url" =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || die "địa chỉ phải dạng https://ten-mien.com, không có / ở cuối."
    ;;
  collect) ;;
  upload)
    [ -s downloads/apps.json ] || die "chưa có APK, chạy build trước."
    gh release view apk > /dev/null 2>&1 ||
      gh release create apk --latest=false --title "APK bản demo" --notes "File cho nút Tải app Android ở Web Admin. Do scripts/apk.sh đưa lên."
    gh release upload apk --clobber downloads/apps.json downloads/*.apk
    exit 0
    ;;
  *) sed -n '2,6s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac

if [ "$action" = build ]; then
  export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
  [ -d "$ANDROID_HOME" ] || die "không thấy Android SDK ở $ANDROID_HOME, đặt biến ANDROID_HOME."
  tools="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)"
  command -v zip > /dev/null || die "chưa cài zip."
fi

[ $# -gt 0 ] || set -- passenger pos counter staff passenger-x86
mkdir -p downloads
for app in "$@"; do
  dir="$app"; abis="arm64-v8a armeabi-v7a"; other="x86 x86_64"
  case "$app" in
    passenger|pos|counter|staff) ;;
    passenger-x86) dir=passenger; abis="x86 x86_64"; other="arm64-v8a armeabi-v7a" ;;
    *) die "không có app: $app" ;;
  esac
  [ "$action $app" != "collect passenger-x86" ] || die "bản x86 phải build, không gom từ bản có sẵn được."
  apk="mobile/$dir/android/app/build/outputs/apk/release/app-release.apk"
  if [ "$action" = build ]; then
    echo "== Build $app -> $url"
    rm -f "$apk"
    (
      cd "mobile/$dir"
      # Biến phải có ở cả hai bước: prebuild quyết định có cho http:// không, gradle đóng gói mã JS
      export EXPO_PUBLIC_API_MODE=real EXPO_PUBLIC_API_BASE_URL="$url"
      # Gradle và Metro không nhận ra địa chỉ đã đổi, dễ đóng gói lại mã JS cũ: bỏ bản cũ, dùng cache riêng
      rm -rf android/app/build/generated/assets/createBundleReleaseJsAndAssets
      TMPDIR="$(mktemp -d)"; export TMPDIR
      trap 'rm -rf "$TMPDIR"' EXIT
      npx expo prebuild --platform android --no-install
      cd android && ./gradlew assembleRelease -PreactNativeArchitectures="${abis// /,}"
    )
  fi
  [ -f "$apk" ] || die "chưa có $apk, chạy: bash scripts/apk.sh build <địa chỉ> $app"
  if [ "$action" = build ]; then
    # So số lần xuất hiện, không dùng grep -q: unzip bị ngắt giữa chừng sẽ làm pipefail báo lỗi
    found="$(unzip -p "$apk" assets/index.android.bundle | grep -aoF "$url" | wc -l)"
    [ "$found" -gt 0 ] || die "APK $app không chứa địa chỉ $url, không đưa vào downloads/."
    # Thư viện dựng sẵn luôn kèm đủ bốn loại chip: bỏ loại không dịch, nếu không máy chip đó mở là văng
    trimmed="$(mktemp -d)"
    cp "$apk" "$trimmed/a.apk"
    zip -qd "$trimmed/a.apk" "lib/${other% *}/*" "lib/${other#* }/*"
    "$tools/zipalign" -P 16 4 "$trimmed/a.apk" "$trimmed/b.apk"
    "$tools/apksigner" sign --ks "mobile/$dir/android/app/debug.keystore" --ks-pass pass:android \
      --key-pass pass:android --ks-key-alias androiddebugkey "$trimmed/b.apk"
    got="$(unzip -Z1 "$trimmed/b.apk" 'lib/*' | cut -d/ -f2 | sort | uniq -c)"
    [ "$(awk '{print $2}' <<< "$got" | xargs)" = "$(xargs -n1 <<< "$abis" | sort | xargs)" ] ||
      die "APK $app có sai loại chip: $(xargs <<< "$got")"
    [ "$(awk '{print $1}' <<< "$got" | sort -u | wc -l)" = 1 ] || die "APK $app thiếu thư viện: $(xargs <<< "$got")"
    mv "$trimmed/b.apk" "downloads/ticketbus-$app.apk"
    rm -rf "$trimmed"
    continue
  fi
  cp "$apk" "downloads/ticketbus-$app.apk"
done

python3 - <<'PY'
import json, pathlib
out = []
for app in ("passenger", "pos", "counter", "staff", "passenger-x86"):
    f = pathlib.Path(f"downloads/ticketbus-{app}.apk")
    if f.exists():
        version = json.loads(pathlib.Path(f"mobile/{app.removesuffix('-x86')}/app.json").read_text())["expo"]["version"]
        out.append({"id": app, "file": f.name, "version": version, "size": f.stat().st_size})
pathlib.Path("downloads/apps.json").write_text(json.dumps(out, indent=2) + "\n")
print("downloads/apps.json:", ", ".join(a["id"] for a in out))
PY

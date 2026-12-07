#!/bin/bash
# Build on macOS with Xcode tools, Go and NSIS. The resulting packages have no runtime dependencies.
set -euo pipefail
cd "$(dirname "$0")/../native/codex"
out="$(mkdir -p "$1" && cd "$1" && pwd)"
go_cmd="${MUTY_GO_BINARY:-go}"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
version="$(cat VERSION)"
"$go_cmd" mod download fyne.io/systray
systray_dir="$("$go_cmd" list -m -f '{{.Dir}}' fyne.io/systray)"
cp -R "$systray_dir" "$temp/systray"
chmod -R u+w "$temp/systray"
node ../../scripts/size-connector-tray-icon.mjs "$temp/systray/systray_darwin.m"
cp go.mod "$temp/desktop.mod"
cp go.sum "$temp/desktop.sum"
"$go_cmd" mod edit -modfile "$temp/desktop.mod" -replace "fyne.io/systray=$temp/systray"
iconset="$temp/Muty.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
 sips -z "$size" "$size" ../../web/muty-logo.png --out "$iconset/icon_${size}x${size}.png" >/dev/null
 doubled=$((2 * size))
 sips -z "$doubled" "$doubled" ../../web/muty-logo.png --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$temp/Muty.icns"
for arch in arm64 amd64; do
 label=$arch
 clangarch=$arch
 if [[ "$arch" == amd64 ]]; then label=x64; clangarch=x86_64; fi
 root="$temp/$arch"
 app="$root/Muty Connector.app"
 mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
 cp "$temp/Muty.icns" "$app/Contents/Resources/Muty.icns"
 GOOS=darwin GOARCH="$arch" CGO_ENABLED=1 CC="clang -arch $clangarch" MACOSX_DEPLOYMENT_TARGET=13.0 "$go_cmd" build -modfile "$temp/desktop.mod" -trimpath -tags desktop -ldflags="-s -w" -o "$app/Contents/MacOS/MutyConnector" .
 cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.mutyai.connector</string>
<key>CFBundleExecutable</key><string>MutyConnector</string>
<key>CFBundleIconFile</key><string>Muty.icns</string>
<key>CFBundleName</key><string>Muty Connector</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>$version</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
 codesign --force --timestamp --options runtime --sign "${MUTY_APP_SIGN:?Set Developer ID Application identity}" "$app"
 codesign --verify --strict "$app"
 pkg="$out/muty-connector-macOS-$label.pkg"
 pkgbuild --root "$root" --install-location /Applications --scripts installer/mac-scripts --identifier com.mutyai.connector.pkg --version "$version" --sign "${MUTY_PKG_SIGN:?Set Developer ID Installer identity}" "$pkg"
 pkgutil --check-signature "$pkg"
 GOOS=windows GOARCH="$arch" CGO_ENABLED=0 "$go_cmd" build -trimpath -tags desktop -ldflags="-s -w -H windowsgui" -o "$temp/connector.exe" .
 makensis -V2 "-DVERSION=$version" "-DOUTPUT=$out/muty-connector-Windows-$label.exe" "-DBINARY=$temp/connector.exe" installer/windows.nsi
done

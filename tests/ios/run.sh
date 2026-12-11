#!/usr/bin/env bash
# run.sh <arch arm64|x86_64> [udid]: builds the overlay touch test (main.swift with the library's UIKit sources, no
# Expo) for the iPhone simulator, then, given a booted simulator's UDID, installs and runs it and exits with its result.
# Builds with Xcode's swiftc on a Mac, or with the build box's SweetPad SDK where there's no Xcode.
set -euo pipefail
cd "$(dirname "$0")"
arch=$1; udid=${2:-}
ios=../../packages/expo-hold-menu/ios
sources=(main.swift $ios/HoldMenuOverlay.swift $ios/HoldMenuOffer.swift $ios/HoldMenuPlacement.swift $ios/HoldMenuStretch.swift
  $ios/HoldMenuPress.swift)
app=build/$arch/OverlayTouchTest.app
rm -rf "build/$arch"; mkdir -p "$app"
if [ "$(uname)" = Darwin ]; then
  xcrun --sdk iphonesimulator swiftc -target $arch-apple-ios17.0-simulator -O -parse-as-library "${sources[@]}" \
    -o "$app/OverlayTouchTest"
else
  B=$HOME/.swiftpm/swift-sdks/darwin.artifactbundle
  SDK=$B/Developer/Platforms/iPhoneSimulator.platform/Developer/SDKs/iPhoneSimulator.sdk
  export PATH=$HOME/.local/share/ios-build/xcode-shims:$HOME/.local/share/swiftly/toolchains/6.4.2/usr/bin:$PATH
  swiftc -target $arch-apple-ios17.0-simulator -sdk "$SDK" \
    -resource-dir "$B/Developer/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift" -Xfrontend -enable-cross-import-overlays \
    -ld-path=$HOME/.local/share/ios-build/xcode-shims/darwin-ld/ld64.lld -Xlinker -arch -Xlinker $arch \
    -Xlinker -platform_version -Xlinker ios-simulator -Xlinker 17.0 -Xlinker 27.0 -Xlinker -syslibroot -Xlinker "$SDK" \
    -Xlinker -L"$SDK/usr/lib/swift" -Xlinker "$(ls "$B"/Developer/Toolchains/XcodeDefault.xctoolchain/usr/lib/clang/*/lib/darwin/libclang_rt.iossim.a | head -1)" -O -parse-as-library "${sources[@]}" -o "$app/OverlayTouchTest"
fi
cp Info.plist "$app/"
echo "$PWD/$app"
[ -n "$udid" ] || exit 0
xcrun simctl install "$udid" "$app"
xcrun simctl launch --console-pty --terminate-running-process "$udid" dev.expo-hold-menu.overlay-touch-test | tee build/result.txt
grep -q '^PASS' build/result.txt

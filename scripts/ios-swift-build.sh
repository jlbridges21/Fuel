#!/bin/bash
# Rebuild only the Swift side (the pages already in ios/App/App/public are reused).
set -uo pipefail
cd "$(dirname "$0")/.."
. scripts/ios-copy.sh
OUT="${IOS_BUILD_DIR:-$HOME/Library/Developer/Xcode/DerivedData/PointAndEat}"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$OUT" -quiet build ARCHS=arm64 2>&1 | grep -E "error|warning: .*(Native|Shared|Widgets)/|BUILD" | sort -u | head -40
exit "${PIPESTATUS[0]}"

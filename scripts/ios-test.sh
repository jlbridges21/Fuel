#!/bin/bash
# Swift tests in the Simulator: scripts/ios-test.sh [simulator id]
# Run `npm run ios:sync` first so the pages are in place.
set -uo pipefail
cd "$(dirname "$0")/.."
. scripts/ios-copy.sh
DEVICE="${1:-$(xcrun simctl list devices booted | grep -oE '[0-9A-F-]{36}' | head -1)}"
OUT="${IOS_BUILD_DIR:-$HOME/Library/Developer/Xcode/DerivedData/PointAndEat}"
xcodebuild test -project ios/App/App.xcodeproj -scheme App -destination "id=$DEVICE" -derivedDataPath "$OUT" 2>&1 |
  grep -E "error:|Test Case .*(passed|failed)|Executed|TEST (SUCC|FAIL)" | sort -u
exit "${PIPESTATUS[0]}"

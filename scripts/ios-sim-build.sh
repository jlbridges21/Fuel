#!/bin/bash
# Rebuild the app's pages and the Debug simulator app: npm run ios:build
set -euo pipefail
cd "$(dirname "$0")/.."
# Outside the project: iCloud syncs the Desktop and would copy every build file.
OUT="${IOS_BUILD_DIR:-$HOME/Library/Developer/Xcode/DerivedData/PointAndEat}"
npm run ios:sync
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$OUT" -quiet build ARCHS=arm64
echo "Built $OUT/Build/Products/Debug-iphonesimulator/App.app"

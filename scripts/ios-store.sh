#!/bin/bash
# Apple's local test store for the Simulator: no Apple account, no money.
#   scripts/ios-store.sh start [simulator id]   opens the app with the test store; leave it running
#   scripts/ios-store.sh <command>              list | clear | refund | expire | renew | cancel |
#                                               ask on|off | approve | decline | billing on|off | grace on|off |
#                                               fail purchase|network|products|off | dialogs on|off | stop
# Needs a build with pages in place (npm run ios:sync) and the local test stack.
set -uo pipefail
cd "$(dirname "$0")/.."
DEVICE="${IOS_DEVICE:-$(xcrun simctl list devices booted | grep -oE '[0-9A-F-]{36}' | head -1)}"
if [ "${1:-}" = start ]; then
  DEVICE="${2:-$DEVICE}"
  . scripts/ios-copy.sh
  OUT="${IOS_BUILD_DIR:-$HOME/Library/Developer/Xcode/DerivedData/PointAndEat}"
  TEST_RUNNER_PE_STORE_LAB=1 exec xcodebuild test -project ios/App/App.xcodeproj -scheme App -destination "id=$DEVICE" -derivedDataPath "$OUT" -only-testing:AppTests/StoreKitLab -test-timeouts-enabled NO
fi
DIR="$(xcrun simctl get_app_container "$DEVICE" com.pointandeat.app data)/tmp"
rm -f "$DIR/store.out"
printf '%s' "$*" > "$DIR/store.in.new" && mv "$DIR/store.in.new" "$DIR/store.in"
for _ in $(seq 1 100); do [ -f "$DIR/store.out" ] && { cat "$DIR/store.out"; echo; exit 0; }; sleep 0.1; done
echo "no answer: is \"scripts/ios-store.sh start\" running?"; exit 1

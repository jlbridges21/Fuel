#!/bin/bash
# Run JavaScript in the app's open page in the Simulator (Debug builds only) and print what it returns.
#   scripts/ios-sim-js.sh <simulator id> 'return location.pathname'
set -euo pipefail
DIR="$(xcrun simctl get_app_container "$1" com.pointandeat.app data)/tmp"
rm -f "$DIR/debug.out"
printf '%s' "$2" > "$DIR/debug.js"
xcrun simctl spawn "$1" notifyutil -p com.pointandeat.debug
for _ in $(seq 1 80); do [ -f "$DIR/debug.out" ] && { cat "$DIR/debug.out"; echo; exit 0; }; sleep 0.1; done
echo "no answer"; exit 1

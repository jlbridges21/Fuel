# Used by ios-swift-build.sh and ios-test.sh, from the project folder.
# Builds run from a small copy in ~/Library/Caches. When the project is in a
# folder that iCloud syncs (Desktop, Documents), Xcode waits for iCloud before
# reading each file and can hang for good.
COPY="${IOS_COPY_DIR:-$HOME/Library/Caches/PointAndEat/project}"
mkdir -p "$COPY/node_modules/@capacitor"
rsync -a --delete ios/ "$COPY/ios/" &&
  rsync -aL --delete node_modules/@capacitor/ "$COPY/node_modules/@capacitor/" || exit 1
cd "$COPY" || exit 1

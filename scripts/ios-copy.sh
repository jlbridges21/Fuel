# Used by ios-swift-build.sh and ios-test.sh, from the project folder.
# Builds run from a small copy in ~/Library/Caches. When the project is in a
# folder that iCloud syncs (Desktop, Documents), Xcode waits for iCloud before
# reading each file and can hang for good.
COPY="${IOS_COPY_DIR:-$HOME/Library/Caches/PointAndEat/project}"
mkdir -p "$COPY/node_modules/@capacitor"
# "name 2.js" files are iCloud's duplicates. It may keep them only in the cloud, and reading one waits forever.
rsync -a --delete --delete-excluded --exclude='* [0-9].*' --exclude='* [0-9]' ios/ "$COPY/ios/" &&
  rsync -aL --delete --delete-excluded --exclude='* [0-9].*' --exclude='* [0-9]' --exclude=/cli --exclude=android node_modules/@capacitor/ "$COPY/node_modules/@capacitor/" || exit 1
cd "$COPY" || exit 1

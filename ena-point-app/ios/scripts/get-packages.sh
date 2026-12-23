#!/bin/bash
# Downloads the app's Swift packages before the build. GitHub's download server sometimes answers 504, so try up to 5 times.
# Pass the build's own -derivedDataPath, if it has one, so the build finds what was downloaded.
cd "$(dirname "$0")/../ios/App" || exit 1
for try in 1 2 3 4 5; do
  xcodebuild -resolvePackageDependencies -project App.xcodeproj -scheme App "$@" && exit 0
  echo "Download $try failed"
  [ "$try" = 5 ] || sleep $((try * 20))
done
echo "::error::GitHub's download server is not answering. Run this again later"
exit 1

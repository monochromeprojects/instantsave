#!/bin/zsh
# Builds a universal Release app into build/. Signs with an Apple Development certificate if there is one, else ad hoc.
set -e
cd "${0:h}/.."
xcodegen generate --quiet
identity=$(security find-identity -v -p codesigning | awk '/Apple Development/ {print $2; exit}')
xcodebuild -project instantsave.xcodeproj -scheme instantsave -configuration Release \
  -destination 'generic/platform=macOS' -derivedDataPath build/DerivedData \
  CODE_SIGN_IDENTITY="${identity:--}" build -quiet
app="insta(nt)save.app"
rm -rf "build/$app"
# Move, don't copy: Safari would otherwise find the extension twice.
mv "build/DerivedData/Build/Products/Release/$app" build/
codesign --verify --deep --strict "build/$app"
echo "Built build/$app"

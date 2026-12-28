#!/bin/zsh
# Redraws the PNG icons from assets/Icon.icon. Run it after changing the icon.
set -e
cd "${0:h}/.."
ictool="$(xcode-select -p)/../Applications/Icon Composer.app/Contents/Executables/ictool"
images=Extension/Resources/images
for size in 48 96 128 256 512; do
  "$ictool" assets/Icon.icon --export-image --output-file $images/icon-$size.png \
    --platform macOS --rendition Default --width $size --height $size --scale 1 > /dev/null
done
# The light icon shown in the app's window.
"$ictool" assets/Icon.icon --export-image --output-file App/LightIcon.png \
  --platform macOS --rendition Default --width 256 --height 256 --scale 1 > /dev/null
# Toolbar: the (nt) drawing, made square and black so Safari can tint it.
sed -e 's/width="70" height="47" viewBox="0 0 70 47"/viewBox="0 -11.5 70 70"/' -e 's/fill="white"/fill="black"/g' assets/nt.svg > $images/toolbar.svg

<img src="App/LightIcon.png" width="128" alt="insta(nt)save icon">

# insta(nt)save

A Safari extension for Mac that saves the Instagram Reels, posts and Stories you can already see.

- An arrow button appears on every Reel, post and Story. Click it and the file goes to your Downloads folder.
- On a profile, save the profile picture, or every post as a ZIP. Hover over a post in a grid to save just that one.
- In a chat, point at a Reel or post someone sent you and click the download button between React and Reply.
- Posts with several photos or videos let you pick one or save them all.
- The toolbar button saves whatever is on screen.
- It uses your own Instagram session. Nothing is sent anywhere else, and there is no tracking.

## Install

1. Run `Scripts/build.sh` (needs Xcode and [XcodeGen](https://github.com/yonaskolb/XcodeGen)), then move `build/insta(nt)save.app` to Applications and open it.
2. Click **Open Safari Settings…** and turn on insta(nt)save.
3. Open instagram.com and allow the extension on that site. Safari asks once whether the site may download files.

If you build without an Apple Development certificate, turn on **Allow unsigned extensions** in Safari Settings › Developer first. Safari resets it every time it quits.

Requires macOS 13 or later.

## Good to know

- Videos are saved at the best quality Instagram offers as a single file with sound, usually 720p.
- Instagram has no official way to do this, so a change on their side can break it.
- Only save what you have the right to keep, and credit creators. Not affiliated with Instagram or Meta.

## Tests

`node --test tests/*.test.cjs` checks the link and file logic. `node tests/mock-server.cjs` serves a stand-in for Instagram at http://localhost:4599 for trying the buttons.

MIT License © 2027 Leaf Company.

The name and artwork are not part of that license. The insta(nt)save and Monochrome names, logos, app icon and banners (in `assets`, `App` and `Extension/Resources/images`) are all rights reserved. If you publish your own version, give it a different name, icon and logo.

The Instrument Serif font (in `App/Fonts`) is under its own license, the SIL Open Font License 1.1.

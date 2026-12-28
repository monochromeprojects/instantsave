import SwiftUI

/// What insta(nt)save shows in its About window. The layout is shared with other apps: App/AboutWindow (copied, not edited here).
struct AboutView: View {
    private static let content = AboutContent(
        banners: [
            AboutBanner("insta(nt)save", picture: AboutPicture(light: NSImage(named: "AboutBanner"))),
            AboutBanner("Monochrome.", picture: AboutPicture(light: NSImage(named: "AboutMonochrome"))),
        ],
        version: AboutVersion(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""),
        notes: [["Made using Claude"]],
        badges: [AboutBadge("Support me on Ko-fi",
                            picture: AboutPicture(light: NSImage(named: "AboutKofiLight"), dark: NSImage(named: "AboutKofiDark")),
                            url: URL(string: "https://ko-fi.com/yosemitejazz")!)],
        copyright: ["Copyright © 2027 Leaf Company", .dimmed("."), " MIT License."],
        closing: [
            ["Made with ", .heart, " for the Monochrome Projects."],
            ["Check the ", .link("GitHub repo", URL(string: "https://github.com/monochromeprojects/instantsave")!)],
        ]
    )

    var body: some View {
        AboutWindowView(Self.content)
            .background(NotReopened())
    }
}

/// macOS doesn't open the About window again by itself the next time the app starts.
private struct NotReopened: NSViewRepresentable {
    final class SetupView: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            window?.isRestorable = false
        }
    }

    func makeNSView(context: Context) -> NSView { SetupView() }
    func updateNSView(_ view: NSView, context: Context) {}
}

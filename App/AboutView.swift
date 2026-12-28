import SwiftUI

/// What insta(nt)save shows in its About window. The layout, the Monochrome banner and the Ko-fi badge
/// are shared with other apps: App/AboutWindow (copied, not edited here).
struct AboutView: View {
    private static let content = AboutContent(
        banners: [
            AboutBanner("insta(nt)save", picture: AboutPicture(light: NSImage(named: "AboutBanner"))),
            .monochrome,
        ],
        version: AboutVersion(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""),
        notes: [["Made using Claude"]],
        badges: [.kofi],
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

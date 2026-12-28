import SwiftUI

/// The About window, 318 points wide.
struct AboutView: View {
    private let repository = URL(string: "https://github.com/monochromeprojects/instantsave")!

    @Environment(\.colorScheme) private var scheme
    @Environment(\.openURL) private var openURL

    private var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    }

    private var heart: Color {
        scheme == .dark ? Color(red: 0.643, green: 0.675, blue: 0.588) : Color(red: 0.349, green: 0.380, blue: 0.294)
    }

    var body: some View {
        VStack(spacing: 0) {
            picture("AboutBanner", "insta(nt)save")
            picture("AboutMonochrome", "Monochrome.")
            VStack(spacing: 22) {
                VStack(spacing: 2) {
                    Text("Version \(version)")
                    Text("Made using Claude")
                }
                Button {
                    openURL(URL(string: "https://ko-fi.com/yosemitejazz")!)
                } label: {
                    picture(scheme == .dark ? "AboutKofiDark" : "AboutKofiLight", "Support me on Ko-fi")
                        .frame(width: 258)
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens in your browser")
                VStack(spacing: 4) {
                    Text("Copyright © 2027 Leaf Company\(Text(".").foregroundColor(.secondary)) MIT License.")
                    VStack(spacing: 0) {
                        Text("Made with \(Text("♥").foregroundColor(heart)) for the Monochrome Projects.")
                        HStack(spacing: 0) {
                            Text("Check the ")
                            Link(destination: repository) { Text("GitHub repo").underline() }
                        }
                    }
                }
            }
            .font(.system(size: 11))
            .multilineTextAlignment(.center)
            .padding(.vertical, 24)
        }
        .frame(width: 318)
        .fixedSize() // or the pictures shrink when the text needs room
        .background(AboutWindowSetup())
    }

    private func picture(_ name: String, _ label: String) -> some View {
        Image(nsImage: NSImage(named: name)!)
            .resizable()
            .scaledToFit()
            .accessibilityLabel(label)
    }
}

/// No title, and only the close button works.
private struct AboutWindowSetup: NSViewRepresentable {
    final class SetupView: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window else { return }
            window.titleVisibility = .hidden
            window.titlebarAppearsTransparent = true
            window.isRestorable = false
            window.standardWindowButton(.miniaturizeButton)?.isEnabled = false
            window.standardWindowButton(.zoomButton)?.isEnabled = false
        }
    }

    func makeNSView(context: Context) -> NSView { SetupView() }
    func updateNSView(_ view: NSView, context: Context) {}
}

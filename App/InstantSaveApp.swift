import SafariServices
import SwiftUI

private let extensionID = "com.monochrome.instantsave.Extension"

@main
struct InstantSaveApp: App {
    var body: some Scene {
        Window("insta(nt)save", id: "main") { ContentView() }
            .windowStyle(.hiddenTitleBar)
            .windowResizability(.contentSize)
            .commands { AboutCommand() }
        Window("About insta(nt)save", id: "about") { AboutView() }
            .windowResizability(.contentSize)
    }
}

private struct AboutCommand: Commands {
    @Environment(\.openWindow) private var openWindow

    var body: some Commands {
        CommandGroup(replacing: .appInfo) {
            Button("About insta(nt)save") { openWindow(id: "about") }
        }
    }
}

struct ContentView: View {
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.colorScheme) private var scheme
    @State private var isEnabled: Bool?

    private var status: String {
        switch isEnabled {
        case true?: "The extension is on. Open Instagram in Safari and click the arrow on any Reel, post or Story."
        case false?: "Turn on insta(nt)save in Safari Settings › Extensions."
        case nil: "Turn on insta(nt)save in Safari Settings › Extensions. If it isn't listed, open this app once more."
        }
    }

    var body: some View {
        VStack(spacing: 16) {
            // A fixed picture, so it stays light when macOS shows app icons dark, clear or tinted.
            Image(nsImage: NSImage(named: "LightIcon")!)
                .resizable()
                .frame(width: 80, height: 80)
                .accessibilityHidden(true)
            Text("insta(nt)save").font(.custom("InstrumentSerif-Regular", fixedSize: 32))
            Text(status)
                .multilineTextAlignment(.center)
                .foregroundStyle(scheme == .dark ? .secondary : .primary) // gray is too faint on the light blur
                .fixedSize(horizontal: false, vertical: true)
            Button("Open Safari Settings…") {
                SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionID) { _ in }
            }
        }
        .padding(28)
        .frame(width: 340)
        .background {
            WindowBlur(material: scheme == .dark ? .hudWindow : .popover)
                .overlay(Noise().opacity(0.1).blendMode(.overlay))
                .ignoresSafeArea()
        }
        .task(id: scenePhase) { await refresh() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            Task { await refresh() }
        }
    }

    @MainActor private func refresh() async {
        isEnabled = try? await SFSafariExtensionManager.stateOfSafariExtension(withIdentifier: extensionID).isEnabled
    }
}

/// Shows what's behind the window, blurred, like Terminal. macOS makes it solid when Reduce Transparency is on.
private struct WindowBlur: NSViewRepresentable {
    let material: NSVisualEffectView.Material

    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.blendingMode = .behindWindow
        view.state = .active // also when another app is in front
        return view
    }

    func updateNSView(_ view: NSVisualEffectView, context: Context) {
        view.material = material
    }
}

/// Fine gray grain, one dot per Retina pixel.
private struct Noise: View {
    private static let tile: CGImage? = {
        let side = 512
        let dots = Data((0..<side * side).map { _ in UInt8.random(in: 0...255) })
        guard let provider = CGDataProvider(data: dots as CFData) else { return nil }
        return CGImage(width: side, height: side, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: side,
                       space: CGColorSpaceCreateDeviceGray(), bitmapInfo: [], provider: provider,
                       decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    }()

    var body: some View {
        if let tile = Self.tile {
            Image(decorative: tile, scale: 2).resizable(resizingMode: .tile).allowsHitTesting(false)
        }
    }
}

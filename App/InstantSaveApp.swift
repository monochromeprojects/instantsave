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
            Text("insta(nt)save").font(.title2.bold())
            Text(status)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
            Button("Open Safari Settings…") {
                SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionID) { _ in }
            }
            .keyboardShortcut(.defaultAction)
        }
        .padding(28)
        .frame(width: 340)
        .task(id: scenePhase) { await refresh() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            Task { await refresh() }
        }
    }

    @MainActor private func refresh() async {
        isEnabled = try? await SFSafariExtensionManager.stateOfSafariExtension(withIdentifier: extensionID).isEnabled
    }
}

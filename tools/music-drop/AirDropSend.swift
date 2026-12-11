// Music Drop: opens the Mac's AirDrop window with one item loaded (a URL or a file).
//
//   MusicDropAirDrop https://open.spotify.com/track/<id>
//
// No app can send AirDrop on its own: NSSharingService "sendViaAirDrop" opens Apple's
// AirDrop window with the item, and someone (or the bridge's AppleScript click) picks
// the receiver. This prints one line and exits:
//   ready          the AirDrop window is up (printed as soon as it is asked for)
//   shared         the receiver got it (Apple calls this once the transfer is done)
//   failed: <why>  cancelled, declined, or AirDrop is off
// Exit codes: 0 shared, 1 failed, 2 AirDrop unavailable, 3 bad argument, 4 timed out.
import AppKit

final class Sender: NSObject, NSApplicationDelegate, NSSharingServiceDelegate {
    private let items: [Any]
    init(items: [Any]) { self.items = items }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let service = NSSharingService(named: .sendViaAirDrop) else {
            say("failed: AirDrop is not available on this Mac")
            exit(2)
        }
        guard service.canPerform(withItems: items) else {
            say("failed: AirDrop can't send this item (is AirDrop turned on?)")
            exit(2)
        }
        service.delegate = self
        NSApp.activate(ignoringOtherApps: true)
        service.perform(withItems: items)
        say("ready")
        // Nobody picked a receiver: give up so the bridge isn't left with a stale window.
        DispatchQueue.main.asyncAfter(deadline: .now() + 120) {
            self.say("failed: timed out waiting for the transfer")
            exit(4)
        }
    }

    func sharingService(_ sharingService: NSSharingService, didShareItems items: [Any]) {
        say("shared")
        exit(0)
    }

    func sharingService(_ sharingService: NSSharingService, didFailToShareItems items: [Any], error: Error) {
        say("failed: \(error.localizedDescription)")
        exit(1)
    }

    private func say(_ line: String) {
        print(line)
        fflush(stdout)
    }
}

let args = CommandLine.arguments
guard args.count == 2 else {
    FileHandle.standardError.write("usage: MusicDropAirDrop <url or file path>\n".data(using: .utf8)!)
    exit(3)
}
let arg = args[1]
let item: Any
if arg.hasPrefix("http://") || arg.hasPrefix("https://"), let url = URL(string: arg) {
    item = url
} else if FileManager.default.fileExists(atPath: arg) {
    item = URL(fileURLWithPath: arg)
} else {
    FileHandle.standardError.write("not a URL or an existing file: \(arg)\n".data(using: .utf8)!)
    exit(3)
}

let app = NSApplication.shared
app.setActivationPolicy(.regular) // a window the AppleScript click (or a teammate) can reach
let sender = Sender(items: [item])
app.delegate = sender
app.run()

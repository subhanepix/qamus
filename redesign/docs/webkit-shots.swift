// Screenshots of the redesign in WKWebView, the engine the Mac app really uses. Chromium hides WebKit-only faults.
//   node redesign/docs/capture-screens.mjs --serve --rich --themes dark,light --out /tmp/shots   (prints the address)
//   swiftc -O redesign/docs/webkit-shots.swift -o /tmp/webkit-shots
//   /tmp/webkit-shots ADDRESS /tmp/shots dark 1100x700 "desk=#/desk" "palette=#/desk|window.dispatchEvent(...)"
// Each shot is name=route, with optional JavaScript after a "|". Runs in a private store, never the app's own data.
import AppKit
import WebKit

let a = CommandLine.arguments
guard a.count > 5 else { print("usage: webkit-shots ADDRESS OUT THEME WxH name=route[|js] ..."); exit(1) }
let size = a[4].split(separator: "x").compactMap { Double($0) }
let dark = a[3] == "dark"

final class Quiet: NSObject, WKScriptMessageHandler {
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {}
}
final class Loads: NSObject, WKNavigationDelegate {
  var done: CheckedContinuation<Void, Never>?
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { done?.resume(); done = nil }
}

@MainActor func shoot() async throws {
  let cfg = WKWebViewConfiguration()
  cfg.websiteDataStore = .nonPersistent()
  cfg.userContentController.add(Quiet(), name: "qamusNative")
  cfg.userContentController.addUserScript(WKUserScript(source: """
    document.documentElement.classList.add('mac-native');
    document.documentElement.style.setProperty('--mac-safe-top', '48px');
    window.__errs = []; addEventListener('error', e => __errs.push(e.message)); addEventListener('unhandledrejection', e => __errs.push(String(e.reason)));
    """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
  let web = WKWebView(frame: NSRect(x: 0, y: 0, width: size[0], height: size[1]), configuration: cfg)
  // An unseen window pauses its animations, which would leave every fade half done in the shots.
  web.setValue(false, forKey: "windowOcclusionDetectionEnabled")
  let win = NSWindow(contentRect: web.frame, styleMask: [.borderless], backing: .buffered, defer: false)
  win.setFrameOrigin(NSPoint(x: -10000, y: -10000))
  win.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
  win.contentView = web
  win.orderBack(nil)
  let loads = Loads(); web.navigationDelegate = loads
  func load() async { await withCheckedContinuation { c in loads.done = c; web.load(URLRequest(url: URL(string: a[1])!)) } }
  func js(_ s: String) async throws -> Any? { try await web.callAsyncJavaScript(s, arguments: [:], in: nil, contentWorld: .page) }
  await load()
  _ = try await js(String(contentsOfFile: "\(a[2])/seed-\(a[3]).js", encoding: .utf8))
  await load()
  try await Task.sleep(for: .seconds(2.5))
  for shot in a[5...] {
    let parts = shot.split(separator: "=", maxSplits: 1).map(String.init), how = parts[1].split(separator: "|", maxSplits: 1).map(String.init)
    _ = try await js("location.hash = \(String(reflecting: how[0]))")
    try await Task.sleep(for: .seconds(0.9))
    if how.count > 1 { if let r = try await js(how[1]), !(r is NSNull) { print(parts[0], r) }; try await Task.sleep(for: .seconds(0.7)) }
    let img = try await web.takeSnapshot(configuration: nil)
    let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
    try rep.representation(using: .jpeg, properties: [.compressionFactor: 0.85])!.write(to: URL(fileURLWithPath: "\(a[2])/\(parts[0]).jpg"))
  }
  print("errors:", try await js("return __errs.join(' | ')") ?? "")
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
Task { @MainActor in
  do { try await shoot(); exit(0) } catch { print("failed:", error); exit(1) }
}
app.run()

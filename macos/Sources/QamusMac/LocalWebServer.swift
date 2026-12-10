import AppKit
import Foundation
import Network

/// Lightweight loopback-only HTTP server serving the bundled Qamus static site
/// plus locally stored scanned page images (`/scans/<id>.jpg`).
/// Using 127.0.0.1 gives WKWebView full ES Module support, persistent IndexedDB
/// across launches, and automatic CORS compatibility with the Cloudflare Sync Worker.
final class LocalWebServer: @unchecked Sendable {
    private let rootURL: URL
    private let scansURL: URL
    private let queue = DispatchQueue(label: "com.alqamus.webserver", qos: .userInitiated, attributes: .concurrent)
    private var listener: NWListener?
    private(set) var port: UInt16 = 0

    var baseURL: URL {
        URL(string: "http://127.0.0.1:\(port)/")!
    }

    static var scansDirectoryURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        let dir = base.appendingPathComponent("Qamus/scans", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.standardizedFileURL
    }

    /// The Desk's learning progress (lookups, recall results, page scores). Kept in a file rather than only in
    /// WKWebView local storage, which is per-port and would look empty after a port fallback.
    static var learnFileURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        let dir = base.appendingPathComponent("Qamus", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("learn.json")
    }

    private static let learnQueue = DispatchQueue(label: "com.alqamus.learnstore", qos: .utility)

    static func saveLearnData(_ json: String) {
        guard let data = json.data(using: .utf8),
              (try? JSONSerialization.jsonObject(with: data)) is [String: Any] else { return }
        learnQueue.async { try? data.write(to: learnFileURL, options: .atomic) }
    }

    /// Saves a scanned/pasted NSImage as a compact, crisp JPEG in Application Support and returns its `/scans/<id>.jpg` URL path.
    static func saveScanImage(_ image: NSImage) -> String? {
        guard let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        let maxW: CGFloat = 2000
        let w = CGFloat(cg.width)
        let h = CGFloat(cg.height)
        let rep: NSBitmapImageRep
        if w > maxW && w > 0 {
            let scale = maxW / w
            let nw = Int((w * scale).rounded())
            let nh = Int((h * scale).rounded())
            let resized = NSImage(size: NSSize(width: nw, height: nh))
            resized.lockFocus()
            NSGraphicsContext.current?.imageInterpolation = .high
            image.draw(in: NSRect(x: 0, y: 0, width: nw, height: nh), from: .zero, operation: .copy, fraction: 1.0)
            resized.unlockFocus()
            if let rcg = resized.cgImage(forProposedRect: nil, context: nil, hints: nil) {
                rep = NSBitmapImageRep(cgImage: rcg)
            } else {
                rep = NSBitmapImageRep(cgImage: cg)
            }
        } else {
            rep = NSBitmapImageRep(cgImage: cg)
        }
        guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.86]) else {
            return nil
        }
        let filename = "\(UUID().uuidString.lowercased()).jpg"
        let dst = scansDirectoryURL.appendingPathComponent(filename)
        do {
            try jpeg.write(to: dst, options: .atomic)
            return "/scans/\(filename)"
        } catch {
            return nil
        }
    }

    /// The Desk keeps its texts in localStorage, which is per origin (port). Only a page served from the usual port
    /// sees the real list, so only that page may sweep.
    static let defaultPort: UInt16 = 41932
    /// Port the running server actually bound (set by `start`).
    nonisolated(unsafe) static var activePort: UInt16 = 0

    /// Startup garbage collector: removes orphaned scan images not referenced by any saved Desk text.
    /// Keeps files modified within the last 60 seconds so in-flight scans or undo actions are never touched.
    /// Skipped when the server fell back to another port (that origin's storage is empty, so every scan would look
    /// orphaned); with an empty keep-list only images older than 30 days go.
    static func sweepOrphanedScans(keepingUrls: [String]) {
        guard activePort == defaultPort else { return }
        let keepNames = Set(keepingUrls.compactMap { urlStr -> String? in
            let name = URL(fileURLWithPath: urlStr).lastPathComponent
            return name.isEmpty ? nil : name
        })
        let dir = scansDirectoryURL
        let fm = FileManager.default
        guard let files = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey]) else {
            return
        }
        let cutoff = Date().addingTimeInterval(keepNames.isEmpty ? -30 * 86_400 : -60)
        for file in files {
            let name = file.lastPathComponent
            if keepNames.contains(name) { continue }
            if let vals = try? file.resourceValues(forKeys: [.contentModificationDateKey]),
               let mod = vals.contentModificationDate, mod > cutoff {
                continue
            }
            try? fm.removeItem(at: file)
        }
    }

    init(rootURL: URL) {
        self.rootURL = rootURL.standardizedFileURL
        self.scansURL = Self.scansDirectoryURL
    }

    func start(preferredPort: UInt16 = LocalWebServer.defaultPort) throws -> URL {
        // 41933 belongs to the CAMeL sidecar, so the fallbacks skip it.
        let portsToTry: [UInt16] = [preferredPort, preferredPort + 2, preferredPort + 3, 0]
        var lastError: Error?

        for candidate in portsToTry {
            do {
                let params = NWParameters.tcp
                params.allowLocalEndpointReuse = true
                params.requiredLocalEndpoint = NWEndpoint.hostPort(
                    host: .ipv4(.loopback),
                    port: candidate == 0 ? .any : NWEndpoint.Port(rawValue: candidate)!
                )

                let l = try NWListener(using: params)
                let ready = DispatchSemaphore(value: 0)
                final class ErrorBox: @unchecked Sendable { var error: Error? }
                let errorBox = ErrorBox()

                l.stateUpdateHandler = { state in
                    switch state {
                    case .ready:
                        ready.signal()
                    case .failed(let err):
                        errorBox.error = err
                        ready.signal()
                    case .cancelled:
                        ready.signal()
                    default:
                        break
                    }
                }

                l.newConnectionHandler = { [weak self] conn in
                    self?.handle(connection: conn)
                }

                l.start(queue: queue)
                _ = ready.wait(timeout: .now() + 3)

                if let err = errorBox.error {
                    l.cancel()
                    lastError = err
                    continue
                }
                if let boundPort = l.port?.rawValue, boundPort > 0 {
                    self.listener = l
                    self.port = boundPort
                    Self.activePort = boundPort
                    return baseURL
                }
                l.cancel()
            } catch {
                lastError = error
            }
        }
        throw lastError ?? NSError(domain: "LocalWebServer", code: 1, userInfo: [NSLocalizedDescriptionKey: "Unable to bind loopback HTTP port"])
    }

    func stop() {
        listener?.cancel()
        listener = nil
    }

    private func handle(connection: NWConnection) {
        connection.start(queue: queue)
        receiveRequest(on: connection, buffer: Data())
    }

    private func receiveRequest(on connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] data, _, isComplete, error in
            guard let self else { connection.cancel(); return }
            if error != nil {
                connection.cancel()
                return
            }
            var acc = buffer
            if let data { acc.append(data) }

            let headerEnd = Data("\r\n\r\n".utf8)
            if acc.range(of: headerEnd) != nil || isComplete || acc.count > 65536 {
                self.respond(to: acc, on: connection)
            } else {
                self.receiveRequest(on: connection, buffer: acc)
            }
        }
    }

    private func respond(to rawRequest: Data, on connection: NWConnection) {
        guard let reqStr = String(data: rawRequest, encoding: .utf8),
              let firstLine = reqStr.split(separator: "\r\n", maxSplits: 1).first else {
            send(status: "400 Bad Request", contentType: "text/plain", body: Data("Bad Request".utf8), headOnly: false, on: connection)
            return
        }

        let parts = firstLine.split(separator: " ")
        guard parts.count >= 2 else {
            send(status: "400 Bad Request", contentType: "text/plain", body: Data("Bad Request".utf8), headOnly: false, on: connection)
            return
        }

        let method = String(parts[0]).uppercased()
        guard method == "GET" || method == "HEAD" else {
            send(status: "405 Method Not Allowed", contentType: "text/plain", body: Data("Method Not Allowed".utf8), headOnly: false, on: connection)
            return
        }

        let rawTarget = String(parts[1])
        let pathOnly = rawTarget.split(separator: "?", maxSplits: 1).first.map(String.init) ?? "/"
        var decoded = pathOnly.removingPercentEncoding ?? pathOnly
        if decoded.hasSuffix("/") { decoded += "index.html" }
        let trimmed = decoded.trimmingCharacters(in: CharacterSet(charactersIn: "/"))

        // Disable Service Worker inside the native Mac bundle so rebuilt assets always load fresh from disk.
        if trimmed == "sw.js" {
            let noopSW = """
            self.addEventListener('install', () => self.skipWaiting());
            self.addEventListener('activate', e => e.waitUntil(self.registration.unregister()));
            """
            send(status: "200 OK", contentType: "text/javascript; charset=utf-8", body: Data(noopSW.utf8), headOnly: method == "HEAD", on: connection)
            return
        }

        if trimmed == "api/learn" {
            let data = (try? Data(contentsOf: Self.learnFileURL)) ?? Data("null".utf8)
            send(status: "200 OK", contentType: "application/json; charset=utf-8", body: data, headOnly: method == "HEAD", on: connection)
            return
        }

        if trimmed == "api/context" {
            let comps = URLComponents(string: "http://localhost" + rawTarget)
            let contextId = comps?.queryItems?.first(where: { $0.name == "id" })?.value ?? ""
            let data = ReadingContextStore.shared.contextJSON(for: contextId)
            send(status: "200 OK", contentType: "application/json; charset=utf-8", body: data, headOnly: method == "HEAD", on: connection)
            return
        }

        if trimmed == "api/root-essence" {
            let comps = URLComponents(string: "http://localhost" + rawTarget)
            let rootKey = comps?.queryItems?.first(where: { $0.name == "root" })?.value ?? ""
            let data = RootEssenceStore.shared.essenceJSON(for: rootKey)
            send(status: "200 OK", contentType: "application/json; charset=utf-8", body: data, headOnly: method == "HEAD", on: connection)
            return
        }

        if trimmed == "api/decode-bridge" {
            let comps = URLComponents(string: "http://localhost" + rawTarget)
            let key = comps?.queryItems?.first(where: { $0.name == "key" })?.value ?? ""
            let data = DecodeBridgeStore.shared.bridgeJSON(for: key)
            send(status: "200 OK", contentType: "application/json; charset=utf-8", body: data, headOnly: method == "HEAD", on: connection)
            return
        }

        // Serve PDF Book library REST-like endpoints & cover thumbnails
        if trimmed == "api/books" {
            let books = PDFBookStore.shared.listBooks()
            let data = (try? JSONEncoder().encode(books)) ?? Data("[]".utf8)
            send(status: "200 OK", contentType: "application/json; charset=utf-8", body: data, headOnly: method == "HEAD", on: connection)
            return
        }

        if trimmed.hasPrefix("api/books/") {
            let segs = trimmed.dropFirst("api/books/".count).split(separator: "/").map(String.init)
            // /api/books/<id>/outline
            if segs.count == 2 && segs[1] == "outline" {
                let entries = PDFBookStore.shared.outline(for: segs[0])
                let data = (try? JSONEncoder().encode(entries)) ?? Data("[]".utf8)
                send(status: "200 OK", contentType: "application/json; charset=utf-8", body: data, headOnly: method == "HEAD", on: connection)
                return
            }
            // /api/books/<id>/cover
            if segs.count == 2 && segs[1] == "cover" {
                if let jpg = PDFBookStore.shared.coverJPEG(for: segs[0]) {
                    send(status: "200 OK", contentType: "image/jpeg", body: jpg, headOnly: method == "HEAD", on: connection)
                } else {
                    send(status: "404 Not Found", contentType: "text/plain", body: Data("Not Found".utf8), headOnly: method == "HEAD", on: connection)
                }
                return
            }
            // /api/books/<id>/page/<n>/image
            if segs.count == 4 && segs[1] == "page" && segs[3] == "image", let pageNum = Int(segs[2]) {
                if let jpg = PDFBookStore.shared.renderPageJPEG(bookId: segs[0], page: pageNum) {
                    send(status: "200 OK", contentType: "image/jpeg", body: jpg, headOnly: method == "HEAD", on: connection)
                } else {
                    send(status: "404 Not Found", contentType: "text/plain", body: Data("Not Found".utf8), headOnly: method == "HEAD", on: connection)
                }
                return
            }
            // /api/books/<id>/page/<n>/overlay
            if segs.count == 4 && segs[1] == "page" && segs[3] == "overlay", let pageNum = Int(segs[2]) {
                if let overlay = PDFBookStore.shared.overlayForPage(bookId: segs[0], page: pageNum, triggerPrefetch: true),
                   let data = try? JSONEncoder().encode(overlay) {
                    send(status: "200 OK", contentType: "application/json; charset=utf-8", body: data, headOnly: method == "HEAD", on: connection)
                } else {
                    send(status: "404 Not Found", contentType: "text/plain", body: Data("Not Found".utf8), headOnly: method == "HEAD", on: connection)
                }
                return
            }
        }

        // Serve persisted scan images from ~/Library/Application Support/Qamus/scans/
        if trimmed.hasPrefix("scans/") {
            let relName = String(trimmed.dropFirst("scans/".count))
            let scanCandidate = scansURL.appendingPathComponent(relName).standardizedFileURL
            guard scanCandidate.path.hasPrefix(scansURL.path + "/") else {
                send(status: "403 Forbidden", contentType: "text/plain", body: Data("Forbidden".utf8), headOnly: method == "HEAD", on: connection)
                return
            }
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: scanCandidate.path, isDirectory: &isDir), !isDir.boolValue,
                  let imgData = try? Data(contentsOf: scanCandidate) else {
                send(status: "404 Not Found", contentType: "text/plain", body: Data("Not Found".utf8), headOnly: method == "HEAD", on: connection)
                return
            }
            send(status: "200 OK", contentType: mimeType(for: scanCandidate.pathExtension), body: imgData, headOnly: method == "HEAD", on: connection)
            return
        }

        let candidateURL = rootURL.appendingPathComponent(trimmed).standardizedFileURL
        guard candidateURL.path.hasPrefix(rootURL.path + "/") || candidateURL.path == rootURL.path else {
            send(status: "403 Forbidden", contentType: "text/plain", body: Data("Forbidden".utf8), headOnly: method == "HEAD", on: connection)
            return
        }

        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: candidateURL.path, isDirectory: &isDir), !isDir.boolValue,
              let fileData = try? Data(contentsOf: candidateURL) else {
            send(status: "404 Not Found", contentType: "text/plain", body: Data("Not Found".utf8), headOnly: method == "HEAD", on: connection)
            return
        }

        send(status: "200 OK", contentType: mimeType(for: candidateURL.pathExtension), body: fileData, headOnly: method == "HEAD", on: connection)
    }

    private func send(status: String, contentType: String, body: Data, headOnly: Bool, on connection: NWConnection) {
        let headers = [
            "HTTP/1.1 \(status)",
            "Content-Type: \(contentType)",
            "Content-Length: \(body.count)",
            "Cache-Control: no-cache",
            "Connection: close",
            "",
            ""
        ].joined(separator: "\r\n")

        var packet = Data(headers.utf8)
        if !headOnly { packet.append(body) }

        connection.send(content: packet, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    private func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "webmanifest": return "application/manifest+json"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "svg": return "image/svg+xml"
        case "ico": return "image/x-icon"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }
}

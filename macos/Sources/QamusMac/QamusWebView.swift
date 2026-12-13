import AppKit
import Foundation
import Observation
import SwiftUI
import WebKit

struct CurrentLookupSnapshot: Equatable, Sendable {
    var query: String = ""
    var heroWord: String = ""
    var translit: String = ""
    var roots: [String] = []
    var particlesText: String = ""
    var hansWehrText: String = ""
    var wiktionaryText: String = ""
    var laneText: String = ""
    var arabicDictsText: String = ""
    var viewKind: String = "home"
    var theme: String = "paper"
    var deskContextWord: String = ""
    var deskContextSentence: String = ""
    var deskContextSurrounding: String = ""
    var deskContextOccurrence: Int? = nil

    var hasLookup: Bool {
        !heroWord.isEmpty || !query.isEmpty
    }

    var displayTitle: String {
        if !heroWord.isEmpty { return heroWord }
        return query
    }

    var hasArabicDicts: Bool {
        !arabicDictsText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var hasLane: Bool {
        !laneText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// Compact grounded context string using proportional per-section budgets so Hans Wehr
    /// never silently crowds out Lane's Lexicon or al-Mufradāt / Mukhtār al-Ṣiḥāḥ.
    /// Tiers: <= 3200 compact (Apple on-device), <= 4000 lean (word-in-context JSON, re-read on most clicks: Ollama's
    /// MLX runner restores cached prefixes only at restore points), otherwise full (TL;DR / Ask).
    func groundedContext(maxChars: Int = 6200) -> String {
        let compact = maxChars <= 3200
        let lean = !compact && maxChars <= 4000
        let particlesCap = compact ? 420 : lean ? 420 : 1000
        let hwCap        = compact ? 900 : lean ? 720 : 2300
        let wiktCap      = compact ? 220 : lean ? 180 : 600
        let laneCap      = compact ? 500 : lean ? 520 : 1300
        let arCap        = compact ? 450 : lean ? 380 : 1300

        var chunks: [String] = []
        if !heroWord.isEmpty {
            chunks.append("Headword: \(heroWord)\(translit.isEmpty ? "" : " (\(translit))")")
        } else if !query.isEmpty {
            chunks.append("Query: \(query)")
        }
        if !roots.isEmpty {
            // The dictionary engine writes roots hamza-folded ("ا ج ر") and can repeat one; in a root an ا is a hamza.
            var seen = Set<String>()
            let shown = roots.map { r in
                r.split(separator: " ").map { $0 == "ا" ? "أ" : String($0) }.joined(separator: " ")
            }.filter { seen.insert($0).inserted }
            chunks.append("Root(s): \(shown.joined(separator: ", "))")
        }
        if !particlesText.isEmpty {
            chunks.append("[Particles & Grammar]\n\(particlesText.prefix(particlesCap))")
        }
        if !hansWehrText.isEmpty {
            // The Desk lists one "Parsed:" line per clitic split (…+ I / + you m. / + you f.); two are plenty.
            // In the lean word-in-context tier none are kept: the prompt already lists the same Buckwalter splits with labels.
            var parsedSeen = 0
            let parsedCap = lean ? 0 : 2
            let hw = hansWehrText.split(separator: "\n", omittingEmptySubsequences: true).filter { line in
                guard line.hasPrefix("Parsed:") else { return true }
                parsedSeen += 1
                return parsedSeen <= parsedCap
            }.joined(separator: "\n")
            chunks.append("[Hans Wehr]\n\(hw.prefix(hwCap))")
        }
        if !wiktionaryText.isEmpty && !(lean && hansWehrText.count >= 120) {
            chunks.append("[Wiktionary]\n\(wiktionaryText.prefix(wiktCap))")
        }
        if !laneText.isEmpty {
            chunks.append("[Lane's Lexicon]\n\(laneText.prefix(laneCap))")
        }
        if !arabicDictsText.isEmpty {
            chunks.append("[Classical Arabic Dictionaries (al-Mufradāt / Mukhtār)]\n\(arabicDictsText.prefix(arCap))")
        }
        return chunks.joined(separator: "\n\n")
    }
}

/// Which web front end the shell loads: the reading-first Desk (`redesign/`) or the classic dictionary.
enum QamusUI: String, CaseIterable, Identifiable {
    case desk
    case classic

    var id: String { rawValue }
    var title: String { self == .desk ? "Reading Desk" : "Classic Dictionary" }

    static var saved: QamusUI {
        QamusUI(rawValue: UserDefaults.standard.string(forKey: "qamus.mac.ui") ?? "") ?? .desk
    }
}

/// An "Explain" / "Re-run" request from the Desk's inspector: analyze `word` inside `sentence` (and `surrounding` passage).
struct DeskAnalyzeRequest: Equatable {
    let id = UUID()
    let word: String
    let sentence: String
    let surrounding: String
    let force: Bool
}

/// Active Desk text currently open in the reader (triggers the background Reading Context service).
struct ActiveDeskText: Equatable {
    let id: String
    let body: String
}

/// Request from the Desk's inline Reading Context editor to persist a user-edited context.
struct ReadingContextEditRequest: Equatable {
    let id = UUID()
    let textId: String
    let work: String
    let genre: String
    let topic: String
    let terms: [ReadingContext.Term]
}

/// Request from the Learn page to fetch/generate a cached root semantic essence summary.
struct RootEssenceRequest: Equatable {
    let id = UUID()
    let root: String
    let letters: String
    let hwHint: String
}

/// Request from the Learn page to fetch/generate a cached root + pattern semantic bridge.
struct DecodeBridgeRequest: Equatable {
    let id = UUID()
    let key: String
    let word: String
    let root: String
    let letters: String
    let patternId: String
    let patternWazn: String
    let patternTendency: String
    let rootHint: String
    let entryDef: String
}

/// Request from the PDF reader to verify a page with Gemma 4 Hybrid Visual OCR and cache the result forever.
struct BookVerifyRequest: Equatable {
    let id = UUID()
    let bookId: String
    let page: Int
}

@MainActor
@Observable
final class WebBridgeController {
    var snapshot = CurrentLookupSnapshot()
    var isLoaded = false
    var ui: QamusUI = QamusUI.saved
    var analyzeRequest: DeskAnalyzeRequest?
    var activeDeskText: ActiveDeskText?
    var setContextRequest: ReadingContextEditRequest?
    var rootEssenceRequest: RootEssenceRequest?
    var decodeBridgeRequest: DecodeBridgeRequest?
    var bookVerifyRequest: BookVerifyRequest?
    var importBookTrigger = 0
    var pasteScanTrigger = 0
    var chooseEngineTrigger = 0
    var baseURL: URL?
    weak var webView: WKWebView?

    var isDesk: Bool { ui == .desk }

    /// The Desk's Appearance setting ("system", "light", "dark" or "sepia"), posted by redesign/app.js.
    /// Remembered so the native panels open in the right look before the page has loaded.
    var deskTheme: String = UserDefaults.standard.string(forKey: "qamus.mac.deskTheme") ?? "system"

    /// The look for all native panels, HUDs, and Metal backdrop.
    var nativeTheme: NativeTheme {
        isDesk ? NativeTheme.from(deskTheme: deskTheme) : .system
    }

    func setDeskTheme(_ theme: String) {
        guard theme != deskTheme else { return }
        deskTheme = theme
        UserDefaults.standard.set(theme, forKey: "qamus.mac.deskTheme")
    }

    /// The page for the current UI. The Desk lives in `redesign/` and shares engine.js and data/ with the classic app.
    var currentURL: URL? {
        guard let baseURL else { return nil }
        return isDesk ? baseURL.appendingPathComponent("redesign/") : baseURL
    }

    func setUI(_ newUI: QamusUI) {
        guard newUI != ui else { return }
        ui = newUI
        UserDefaults.standard.set(newUI.rawValue, forKey: "qamus.mac.ui")
        snapshot = CurrentLookupSnapshot()
        if let url = currentURL { webView?.load(URLRequest(url: url)) }
    }

    private func js(_ value: String) -> String {
        guard let data = try? JSONEncoder().encode(value), let s = String(data: data, encoding: .utf8) else { return "\"\"" }
        return s
    }

    private func run(_ script: String) {
        webView?.evaluateJavaScript(script, completionHandler: nil)
    }

    func search(_ word: String) {
        lookupInContext(word, sentence: "")
    }

    /// Looks a word up. On the Desk the sentence travels with it, so saving keeps the context.
    func lookupInContext(_ word: String, sentence: String) {
        let trimmed = word.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if isDesk {
            run("window.qamus && window.qamus.lookup(\(js(trimmed)), \(js(sentence)));")
            return
        }
        run("""
        (function() {
          const w = \(js(trimmed));
          const inp = document.getElementById('q');
          if (inp) inp.value = w;
          window.location.hash = '#' + new URLSearchParams({ q: w }).toString();
        })();
        """)
    }

    /// Opens text (pasted or OCR'd) as a new text in the Desk's reader, optionally linked to a persisted scan image.
    func openPassage(_ text: String, source: String, title: String = "", imageUrl: String? = nil) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isDesk, !trimmed.isEmpty else { return }
        let imgProp = imageUrl.map { ", imageUrl: \(js($0))" } ?? ""
        run("window.qamus && window.qamus.openPassage(\(js(trimmed)), { source: \(js(source)), title: \(js(title))\(imgProp) });")
    }

    func newText() {
        if isDesk { run("location.hash = '#/new';") }
    }

    /// Hands a ContextualWordAnalysis (as JSON), 'pending', or an error to the Desk's inspector for `word`.
    func showAnalysis(json: String, word: String) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.showAnalysis(\(json), \(js(word)));")
    }

    /// Streams partial Grammar Tray fields (clause translation, meaningHere, contextNote) before iʿrāb finishes.
    func showPartialAnalysis(json: String, word: String) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.showPartialAnalysis && window.qamus.showPartialAnalysis(\(json), \(js(word)));")
    }

    func openBook(_ bookId: String, page: Int = 1) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.openBook(\(js(bookId)), \(page));")
    }

    func notifyBooksChanged() {
        guard isDesk else { return }
        run("window.qamus && window.qamus.onBooksChanged && window.qamus.onBooksChanged();")
    }

    func deliverVerifiedBookPage(bookId: String, page: Int, overlayJSON: String) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.onBookPageVerified && window.qamus.onBookPageVerified(\(js(bookId)), \(page), \(overlayJSON));")
    }

    func deliverBookVerifyError(bookId: String, page: Int, message: String) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.onBookPageVerifyError && window.qamus.onBookPageVerifyError(\(js(bookId)), \(page), \(js(message)));")
    }

    func deliverReadingContext(textId: String, json: String) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.onReadingContext && window.qamus.onReadingContext(\(js(textId)), \(json));")
    }

    func deliverRootEssence(root: String, json: String) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.onRootEssence && window.qamus.onRootEssence(\(js(root)), \(json));")
    }

    func deliverDecodeBridge(key: String, json: String) {
        guard isDesk else { return }
        run("window.qamus && window.qamus.onDecodeBridge && window.qamus.onDecodeBridge(\(js(key)), \(json));")
    }

    func focusSearch() {
        if isDesk {
            run("document.getElementById('open-palette')?.click();")
            return
        }
        run("const el = document.getElementById('q'); if (el) { el.focus(); el.select(); }")
    }

    func toggleFocusMode() {
        if isDesk {
            run("window.qamus && window.qamus.toggleFocus && window.qamus.toggleFocus();")
        }
    }

    func navigateHash(_ hash: String) {
        guard let webView else { return }
        if let encoded = try? JSONEncoder().encode(hash),
           let json = String(data: encoded, encoding: .utf8) {
            webView.evaluateJavaScript("window.location.hash = \(json);", completionHandler: nil)
        }
    }

    func reload() {
        webView?.reload()
    }
}

struct QamusWebView: NSViewRepresentable {
    let url: URL
    let controller: WebBridgeController

    func makeCoordinator() -> Coordinator {
        Coordinator(controller: controller)
    }

    func makeNSView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")

        let contentController = WKUserContentController()
        contentController.add(context.coordinator, name: "qamusNative")

        // Mark native Mac shell at document start so Reading Desk CSS activates transparent
        // Liquid Glass sidebar compositing and macOS traffic-light / toolbar safe insets.
        let macShellScript = WKUserScript(
            source: """
            document.documentElement.classList.add('mac-native');
            document.documentElement.style.setProperty('--mac-safe-top', '48px');
            // The Desk draws under the title bar, so its empty parts have to move and zoom the window themselves.
            for (const [event, type] of [['mousedown', 'dragWindow'], ['dblclick', 'zoomWindow']]) {
              document.addEventListener(event, e => {
                if (e.button || e.clientY > 52 || !e.target.closest('.stage-bar, .side-top-row, .inspector')) return;
                if (e.target.closest('button, a, input, select, textarea, label, [role="button"], [tabindex]:not([tabindex="-1"])')) return;
                window.webkit.messageHandlers.qamusNative.postMessage({ type });
              });
            }
            """,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        contentController.addUserScript(macShellScript)

        // Non-invasive observer injected ONLY inside the macOS app container.
        // Leaves the website files completely untouched while giving the native AI Scholar
        // live grounded visibility into the currently displayed dictionary entries.
        let bridgeScript = WKUserScript(
            source: Self.observerJS,
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        )
        contentController.addUserScript(bridgeScript)
        config.userContentController = contentController

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.setValue(false, forKey: "drawsBackground")
        webView.underPageBackgroundColor = .clear

        controller.webView = webView
        controller.baseURL = url
        webView.load(URLRequest(url: controller.currentURL ?? url))
        return webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {
        // Keep WKWebView stable across SwiftUI state updates
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        let controller: WebBridgeController

        init(controller: WebBridgeController) {
            self.controller = controller
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "qamusNative",
                  let dict = message.body as? [String: Any] else { return }

            // The Desk posts typed messages with a structured lookup: no DOM scraping needed.
            if let type = dict["type"] as? String {
                switch type {
                case "dragWindow":
                    Task { @MainActor in
                        guard let window = self.controller.webView?.window, NSEvent.pressedMouseButtons & 1 == 1,
                              let down = NSEvent.mouseEvent(
                                  with: .leftMouseDown, location: window.mouseLocationOutsideOfEventStream, modifierFlags: [],
                                  timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                                  context: nil, eventNumber: 0, clickCount: 1, pressure: 1
                              ) else { return }
                        window.performDrag(with: down)
                    }
                case "zoomWindow":
                    Task { @MainActor in
                        // System Settings decides what a double-click on a title bar does.
                        switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
                        case "None": break
                        case "Minimize": self.controller.webView?.window?.performMiniaturize(nil)
                        default: self.controller.webView?.window?.performZoom(nil)
                        }
                    }
                case "openOllama":
                    Task { @MainActor in
                        let workspace = NSWorkspace.shared
                        if let app = workspace.urlForApplication(withBundleIdentifier: "com.electron.ollama") {
                            workspace.openApplication(at: app, configuration: NSWorkspace.OpenConfiguration())
                        } else if let tool = ["/opt/homebrew/bin/ollama", "/usr/local/bin/ollama"].first(where: FileManager.default.isExecutableFile(atPath:)) {
                            // Installed from the command line, so there is no app to open: start its server.
                            let server = Process()
                            server.executableURL = URL(fileURLWithPath: tool)
                            server.arguments = ["serve"]
                            server.standardOutput = FileHandle.nullDevice
                            server.standardError = FileHandle.nullDevice
                            try? server.run()
                        } else if let site = URL(string: "https://ollama.com/download") {
                            workspace.open(site)
                        }
                    }
                case "lookup":
                    guard let lookup = dict["lookup"] as? [String: Any] else { return }
                    let snap = Self.snapshot(fromDesk: lookup)
                    Task { @MainActor in
                        if self.controller.snapshot != snap { self.controller.snapshot = snap }
                    }
                case "analyze":
                    let word = dict["word"] as? String ?? ""
                    let sentence = dict["sentence"] as? String ?? ""
                    let rawSurrounding = dict["surrounding"] as? String ?? ""
                    let surrounding = rawSurrounding.isEmpty ? sentence : rawSurrounding
                    let force = dict["force"] as? Bool ?? false
                    let freshSnap = (dict["lookup"] as? [String: Any]).map { Self.snapshot(fromDesk: $0) }
                    guard !word.isEmpty else { return }
                    Task { @MainActor in
                        if let freshSnap { self.controller.snapshot = freshSnap }
                        self.controller.analyzeRequest = DeskAnalyzeRequest(
                            word: word,
                            sentence: sentence,
                            surrounding: surrounding,
                            force: force
                        )
                    }
                case "theme":
                    let theme = dict["theme"] as? String ?? "system"
                    Task { @MainActor in
                        self.controller.setDeskTheme(theme)
                    }
                case "pageOpened":
                    let textId = dict["textId"] as? String ?? ""
                    let body = dict["body"] as? String ?? ""
                    guard !textId.isEmpty, !body.isEmpty else { return }
                    let active = ActiveDeskText(id: textId, body: body)
                    Task { @MainActor in
                        if self.controller.activeDeskText != active {
                            self.controller.activeDeskText = active
                        }
                    }
                case "learnSave":
                    // Reading-progress data from the Desk's learning layer (redesign/learn.js).
                    guard let json = dict["data"] as? String, json.utf8.count < 4_000_000 else { return }
                    LocalWebServer.saveLearnData(json)
                case "sweepScans":
                    let urls = dict["imageUrls"] as? [String] ?? []
                    Task.detached(priority: .utility) {
                        LocalWebServer.sweepOrphanedScans(keepingUrls: urls)
                    }
                case "chooseEngine":
                    Task { @MainActor in
                        self.controller.chooseEngineTrigger += 1
                    }
                case "importBook":
                    Task { @MainActor in
                        self.controller.importBookTrigger += 1
                    }
                case "pasteScan":
                    Task { @MainActor in
                        self.controller.pasteScanTrigger += 1
                    }
                case "deleteBook":
                    let bookId = dict["bookId"] as? String ?? ""
                    guard !bookId.isEmpty else { return }
                    Task {
                        await Task.detached(priority: .utility) {
                            PDFBookStore.shared.deleteBook(id: bookId)
                        }.value
                        await MainActor.run {
                            self.controller.notifyBooksChanged()
                        }
                    }
                case "renameBook":
                    let bookId = dict["bookId"] as? String ?? ""
                    let title = (dict["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !bookId.isEmpty, !title.isEmpty else { return }
                    Task {
                        let renamed = await Task.detached(priority: .utility) {
                            PDFBookStore.shared.renameBook(id: bookId, title: title) != nil
                        }.value
                        if renamed {
                            await MainActor.run {
                                self.controller.notifyBooksChanged()
                            }
                        }
                    }
                case "bookProgress":
                    let bookId = dict["bookId"] as? String ?? ""
                    let page = dict["page"] as? Int ?? 1
                    guard !bookId.isEmpty else { return }
                    Task.detached(priority: .utility) {
                        PDFBookStore.shared.updateProgress(bookId: bookId, page: page)
                    }
                case "verifyBookPage":
                    let bookId = dict["bookId"] as? String ?? ""
                    let page = dict["page"] as? Int ?? 1
                    guard !bookId.isEmpty else { return }
                    Task { @MainActor in
                        self.controller.bookVerifyRequest = BookVerifyRequest(bookId: bookId, page: page)
                    }
                case "setReadingContext":
                    let textId = dict["textId"] as? String ?? ""
                    guard !textId.isEmpty else { return }
                    let work = dict["work"] as? String ?? ""
                    let genre = dict["genre"] as? String ?? "other"
                    let topic = dict["topic"] as? String ?? ""
                    let rawTerms = dict["terms"] as? [[String: Any]] ?? []
                    let terms: [ReadingContext.Term] = rawTerms.compactMap { item in
                        let ar = item["ar"] as? String ?? ""
                        let en = item["en"] as? String ?? ""
                        return (!ar.isEmpty && !en.isEmpty) ? ReadingContext.Term(ar: ar, en: en) : nil
                    }
                    Task { @MainActor in
                        self.controller.setContextRequest = ReadingContextEditRequest(
                            textId: textId,
                            work: work,
                            genre: genre,
                            topic: topic,
                            terms: terms
                        )
                    }
                case "rootEssence":
                    let root = dict["root"] as? String ?? ""
                    let letters = dict["letters"] as? String ?? root
                    let hwHint = dict["hwHint"] as? String ?? ""
                    guard !root.isEmpty else { return }
                    Task { @MainActor in
                        self.controller.rootEssenceRequest = RootEssenceRequest(
                            root: root,
                            letters: letters,
                            hwHint: hwHint
                        )
                    }
                case "decodeBridge":
                    let key = dict["key"] as? String ?? ""
                    let word = dict["word"] as? String ?? ""
                    let root = dict["root"] as? String ?? ""
                    let letters = dict["letters"] as? String ?? root
                    let patternId = dict["patternId"] as? String ?? ""
                    let patternWazn = dict["patternWazn"] as? String ?? ""
                    let patternTendency = dict["patternTendency"] as? String ?? ""
                    let rootHint = dict["rootHint"] as? String ?? ""
                    let entryDef = dict["entryDef"] as? String ?? ""
                    guard !word.isEmpty, !root.isEmpty else { return }
                    Task { @MainActor in
                        self.controller.decodeBridgeRequest = DecodeBridgeRequest(
                            key: key,
                            word: word,
                            root: root,
                            letters: letters,
                            patternId: patternId,
                            patternWazn: patternWazn,
                            patternTendency: patternTendency,
                            rootHint: rootHint,
                            entryDef: entryDef
                        )
                    }
                default:
                    break
                }
                return
            }

            let snap = CurrentLookupSnapshot(
                query: dict["query"] as? String ?? "",
                heroWord: dict["heroWord"] as? String ?? "",
                translit: dict["translit"] as? String ?? "",
                roots: dict["roots"] as? [String] ?? [],
                particlesText: dict["particlesText"] as? String ?? "",
                hansWehrText: dict["hansWehrText"] as? String ?? "",
                wiktionaryText: dict["wiktionaryText"] as? String ?? "",
                laneText: dict["laneText"] as? String ?? "",
                arabicDictsText: dict["arabicDictsText"] as? String ?? "",
                viewKind: dict["viewKind"] as? String ?? "home",
                theme: dict["theme"] as? String ?? "paper"
            )
            Task { @MainActor in
                if self.controller.snapshot != snap {
                    self.controller.snapshot = snap
                }
            }
        }

        /// Maps the Desk's `window.qamus.current()` payload onto the snapshot the AI engine grounds itself in.
        static func snapshot(fromDesk l: [String: Any]) -> CurrentLookupSnapshot {
            var particles: [String] = [], hansWehr: [String] = [], wikt: [String] = []
            for a in l["answers"] as? [[String: Any]] ?? [] {
                let head = a["head"] as? String ?? ""
                let tr = a["tr"] as? String ?? ""
                let label = a["label"] as? String ?? ""
                let text = (a["text"] as? String ?? "").prefix(900)
                let line = "\(head)\(tr.isEmpty ? "" : " (\(tr))") [\(label)]: \(text)"
                switch a["source"] as? String ?? "" {
                case "particle": particles.append(line)
                case "wikt": wikt.append(line)
                default: hansWehr.append(line)
                }
            }
            let parses = (l["parses"] as? [[String: Any]] ?? []).compactMap { p -> String? in
                guard let gloss = p["gloss"] as? String else { return nil }
                let segs = (p["segments"] as? [[String: Any]] ?? []).compactMap { $0["ar"] as? String }.joined(separator: " + ")
                return "Parsed: \(segs) = \(gloss)"
            }
            let ctx = l["context"] as? [String: Any] ?? [:]
            let ctxWord = ctx["word"] as? String ?? ""
            let ctxSentence = ctx["sentence"] as? String ?? ""
            let rawSurrounding = ctx["surrounding"] as? String ?? ""
            let ctxSurrounding = rawSurrounding.isEmpty ? ctxSentence : rawSurrounding
            let ctxOccurrence = ctx["occurrence"] as? Int
            return CurrentLookupSnapshot(
                query: l["query"] as? String ?? "",
                heroWord: l["word"] as? String ?? "",
                translit: l["tr"] as? String ?? "",
                roots: (l["roots"] as? [[String: Any]] ?? []).compactMap { $0["letters"] as? String },
                particlesText: particles.joined(separator: "\n"),
                hansWehrText: (parses + hansWehr).joined(separator: "\n"),
                wiktionaryText: wikt.joined(separator: "\n"),
                laneText: "",
                arabicDictsText: "",
                viewKind: "result",
                theme: "desk",
                deskContextWord: ctxWord,
                deskContextSentence: ctxSentence,
                deskContextSurrounding: ctxSurrounding,
                deskContextOccurrence: ctxOccurrence
            )
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            Task { @MainActor in
                self.controller.isLoaded = true
            }
        }

        // Open target="_blank" links (Ejtaal, Qur'an Corpus, Shamela) in macOS default browser
        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let targetURL = navigationAction.request.url,
               targetURL.scheme == "http" || targetURL.scheme == "https" {
                NSWorkspace.shared.open(targetURL)
            }
            return nil
        }
    }

    private static let observerJS = """
    (function() {
      if (window.__qamusMacObserver) return;
      window.__qamusMacObserver = true;
      // The Desk sends structured lookups itself; scraping it would only overwrite them with blanks.
      if (document.getElementById('desk')) return;

      function clean(el, limit) {
        if (!el) return '';
        return (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, limit);
      }

      function collectHansWehr() {
        const sec = document.querySelector('section[data-sec="hw"]');
        if (!sec) return '';
        const parts = [];
        // Prioritize highlighted exact hits first, then ALL derived verb forms (I–X), then remaining entries
        const hits = sec.querySelectorAll('.entry-row.hit, .form-row.hit');
        hits.forEach(el => parts.push(clean(el, 450)));
        const forms = sec.querySelectorAll('.form-row:not(.hit)');
        for (let i = 0; i < Math.min(forms.length, 10); i++) {
          parts.push(clean(forms[i], 260));
        }
        const entries = sec.querySelectorAll('.entry-row:not(.hit)');
        for (let i = 0; i < Math.min(entries.length, 6); i++) {
          parts.push(clean(entries[i], 280));
        }
        return parts.filter(Boolean).join('\\n').slice(0, 3000);
      }

      function emit() {
        try {
          const p = new URLSearchParams(location.hash.slice(1));
          const q = p.get('q') || document.getElementById('q')?.value || '';
          const heroWord = clean(document.querySelector('.rh-word'), 120);
          const translit = clean(document.querySelector('.rh-tr'), 120);
          const roots = [...document.querySelectorAll('.root-chip [lang="ar"]')].map(el => clean(el, 30)).filter(Boolean);
          const particlesText = clean(document.querySelector('section[data-sec="particles"]'), 1600);
          const hansWehrText = collectHansWehr();
          const wiktionaryText = clean(document.querySelector('section[data-sec="wikt"]'), 900);
          const laneText = clean(document.querySelector('section[data-sec="lane"]'), 1600);
          const arNodes = [...document.querySelectorAll('section[data-sec="mufradat"], section[data-sec="mukhtar"]')];
          const arabicDictsText = arNodes.map(n => clean(n, 1000)).filter(Boolean).join('\\n\\n').slice(0, 1800);
          const viewKind = p.has('vocab') ? 'vocab' : p.get('folder') ? 'folder' : p.get('study') ? 'study'
            : p.has('history') ? 'history' : p.has('settings') ? 'settings'
            : (heroWord || q) ? 'result' : 'home';
          const theme = document.documentElement.dataset.theme || 'paper';

          window.webkit?.messageHandlers?.qamusNative?.postMessage({
            query: q,
            heroWord,
            translit,
            roots,
            particlesText,
            hansWehrText,
            wiktionaryText,
            laneText,
            arabicDictsText,
            viewKind,
            theme
          });
        } catch (e) {}
      }

      let timer = 0;
      const schedule = () => { clearTimeout(timer); timer = setTimeout(emit, 180); };
      window.addEventListener('hashchange', schedule);
      const main = document.getElementById('main');
      if (main) {
        new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
      }
      new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      schedule();
    })();
    """
}

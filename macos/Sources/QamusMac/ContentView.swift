import AppKit
import SwiftUI
import UniformTypeIdentifiers

private struct PendingContextAnalysis: Equatable {
    let id: UUID
    let word: String
    let line: String
    let surrounding: String
    let bypassCache: Bool
}

struct ContentView: View {
    let serverURL: URL
    let webBridge: WebBridgeController
    @Bindable var ai: ScholarAIEngine
    @Bindable var scanDock: ScanDockStore

    @Binding var showInspector: Bool
    @Binding var showScanDock: Bool

    @State private var pendingAnalysis: PendingContextAnalysis?
    @State private var pendingFallbackTask: Task<Void, Never>?
    /// Word whose analysis should be handed back to the Desk's inspector when the AI finishes.
    @State private var deskAnalysisWord: String?
    /// Tracks the last Desk (word, sentence) auto-analyzed so duplicate lookup events don't re-run.
    @State private var lastDeskAutoKey: String = ""
    @State private var showEngineSettingsPopover = false
    @State private var verifyingBookPageLabel: String?
    @State private var verifyBookTask: Task<Void, Never>?
    @State private var isDropTargeted = false

    private var showDeskStatusHUD: Bool {
        webBridge.isDesk && (scanDock.isScanning || scanDock.errorMessage != nil || verifyingBookPageLabel != nil)
    }

    var body: some View {
        ZStack {
            AppShellBackdrop(theme: webBridge.nativeTheme, isDesk: webBridge.isDesk)
            WindowChromeConfigurator()
                .frame(width: 0, height: 0)

            HSplitView {
                VSplitView {
                    if !webBridge.isDesk && showScanDock {
                        ScanDockView(
                            scanDock: scanDock,
                            ai: ai,
                            onTapWord: { word, line, surrounding in
                                handleScannedWordTap(word: word, line: line, surrounding: surrounding)
                            },
                            onClose: {
                                withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) {
                                    showScanDock = false
                                }
                            }
                        )
                        .frame(minHeight: 165, idealHeight: 240, maxHeight: 460)
                    }

                    QamusWebView(url: serverURL, controller: webBridge)
                        // Each split pane applies the title bar's safe area again. The Desk lays out under it instead.
                        .ignoresSafeArea(.container, edges: webBridge.isDesk ? .top : [])
                        .frame(minWidth: 560, maxWidth: .infinity, minHeight: 300, maxHeight: .infinity)
                }
                .frame(minWidth: 560, maxWidth: .infinity, maxHeight: .infinity)

                if showInspector {
                    ScholarInspectorView(
                        webBridge: webBridge,
                        ai: ai,
                        scanDock: scanDock
                    )
                    .ignoresSafeArea(.container, edges: webBridge.isDesk ? .top : []) // it leaves its own room for the toolbar
                    .frame(minWidth: 340, idealWidth: 400, maxWidth: 500, maxHeight: .infinity)
                }
            }
            .ignoresSafeArea(.container, edges: .top)
            .overlay(alignment: .top) {
                if showDeskStatusHUD {
                    deskStatusGlassHUD
                        .padding(.top, 12)
                        .transition(.move(edge: .top).combined(with: .opacity))
                }
            }
            .overlay {
                if isDropTargeted && webBridge.isDesk {
                    pdfDropOverlay
                        .transition(.opacity.combined(with: .scale(scale: 0.97)))
                }
            }
            .animation(.spring(response: 0.36, dampingFraction: 0.82), value: showDeskStatusHUD)
            .animation(.spring(response: 0.28, dampingFraction: 0.86), value: isDropTargeted)
        }
        // Native panels follow the Desk's Appearance (Auto, Light, Dark, or Manuscript).
        .environment(\.nativeTheme, webBridge.nativeTheme)
        .themedColorScheme(webBridge.nativeTheme)
        .preferredColorScheme(webBridge.nativeTheme.colorScheme) // the window too, so the toolbar icons match
        .onChange(of: webBridge.snapshot) { _, newSnap in
            // 1. Classic mode pending auto-analysis after clicking a word in the Scan Dock
            if let pending = pendingAnalysis {
                let wordMatches =
                    Self.arabicLooselyMatches(newSnap.query, pending.word) ||
                    Self.arabicLooselyMatches(newSnap.heroWord, pending.word)
                let hasDictData =
                    !newSnap.hansWehrText.isEmpty ||
                    !newSnap.particlesText.isEmpty ||
                    !newSnap.laneText.isEmpty ||
                    !newSnap.arabicDictsText.isEmpty ||
                    !newSnap.wiktionaryText.isEmpty

                if wordMatches && hasDictData {
                    triggerContextAnalysis(pending, snapshot: newSnap)
                }
                return
            }

            // 2. Reading Desk mode: sync every reader click into the AI harness & auto-analyze
            if webBridge.isDesk {
                let sentence = newSnap.deskContextSentence.trimmingCharacters(in: .whitespacesAndNewlines)
                let rawSurrounding = newSnap.deskContextSurrounding.trimmingCharacters(in: .whitespacesAndNewlines)
                let surrounding = rawSurrounding.isEmpty ? sentence : rawSurrounding
                let word = (newSnap.deskContextWord.isEmpty ? newSnap.displayTitle : newSnap.deskContextWord)
                    .trimmingCharacters(in: .whitespacesAndNewlines)

                guard !sentence.isEmpty, !word.isEmpty else { return }

                // Keep the native panel synced with the Desk's active word, sentence & surrounding passage
                scanDock.selectedWord = word
                scanDock.selectedLineText = sentence
                scanDock.surroundingContextText = surrounding

                let key = "\(Self.normalizeArabic(word))|\(sentence)|\(surrounding)"
                if scanDock.autoExplainOnTap && key != lastDeskAutoKey {
                    lastDeskAutoKey = key
                    let req = PendingContextAnalysis(
                        id: UUID(),
                        word: word,
                        line: sentence,
                        surrounding: surrounding,
                        bypassCache: false
                    )
                    triggerContextAnalysis(req, snapshot: newSnap)
                }
            }
        }
        // Desk: clicking "Explain" / "Re-run" in the web inspector explicitly runs the analyzer (bypassing cache on Re-run).
        .onChange(of: webBridge.analyzeRequest) { _, req in
            guard let req else { return }
            let surrounding = req.surrounding.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                ? req.sentence
                : req.surrounding
            scanDock.selectedWord = req.word
            scanDock.selectedLineText = req.sentence
            scanDock.surroundingContextText = surrounding
            lastDeskAutoKey = "\(Self.normalizeArabic(req.word))|\(req.sentence)|\(surrounding)"
            let r = PendingContextAnalysis(
                id: UUID(),
                word: req.word,
                line: req.sentence,
                surrounding: surrounding,
                bypassCache: req.force
            )
            triggerContextAnalysis(r, snapshot: webBridge.snapshot)
        }
        // Stream partial clause + meaning fields live into the Desk's Grammar Tray before iʿrāb finishes.
        .onChange(of: ai.partialAnalysis) { _, partial in
            guard let partial, let word = deskAnalysisWord,
                  let data = try? JSONEncoder().encode(partial),
                  let json = String(data: data, encoding: .utf8) else { return }
            webBridge.showPartialAnalysis(json: json, word: word)
        }
        // Hand the finished analysis back to the Desk's web inspector.
        .onChange(of: ai.isGenerating) { _, generating in
            guard !generating, let word = deskAnalysisWord else { return }
            deskAnalysisWord = nil
            if let analysis = ai.structuredAnalysis,
               let data = try? JSONEncoder().encode(analysis),
               let json = String(data: data, encoding: .utf8) {
                webBridge.showAnalysis(json: json, word: word)
            } else {
                let msg = ai.errorMessage ?? "The analysis was cancelled."
                let encoded = (try? JSONEncoder().encode(["error": msg])).flatMap { String(data: $0, encoding: .utf8) } ?? "null"
                webBridge.showAnalysis(json: encoded, word: word)
            }
        }
        // The line's vocalization arrives a moment after the card: re-send the completed analysis (same word only).
        .onChange(of: ai.lineVocalizationDelivery) { _, delivery in
            guard let delivery, deskAnalysisWord == nil,
                  let data = try? JSONEncoder().encode(delivery.analysis),
                  let json = String(data: data, encoding: .utf8) else { return }
            webBridge.showAnalysis(json: json, word: delivery.word)
        }
        // Desk: a finished OCR scan opens straight as a text in the reader (with its persisted source image).
        .onChange(of: scanDock.pages.first?.id) { _, newID in
            guard webBridge.isDesk, newID != nil, let page = scanDock.pages.first else { return }
            webBridge.openPassage(page.fullText, source: "scan", imageUrl: page.imageUrl)
            showScanDock = false
        }
        // Desk: schedule the background Reading Context service (work, genre, topic, terms, footnotes).
        .onChange(of: webBridge.activeDeskText) { _, active in
            guard let active else { return }
            ai.pageBriefService.onContextUpdated = { textId, ctx in
                ai.invalidateCachesForContextChange()
                if let data = try? JSONEncoder().encode(ctx),
                   let json = String(data: data, encoding: .utf8) {
                    webBridge.deliverReadingContext(textId: textId, json: json)
                }
            }
            ai.pageBriefService.scheduleBrief(textId: active.id, body: active.body, ai: ai)
        }
        // Desk: fetch or generate cached core root semantic essence for the Learn page.
        .onChange(of: webBridge.rootEssenceRequest) { _, req in
            guard let req else { return }
            ai.rootEssenceService.requestEssence(
                root: req.root,
                letters: req.letters,
                hwHint: req.hwHint,
                ai: ai
            ) { essence in
                if let data = try? JSONEncoder().encode(essence),
                   let json = String(data: data, encoding: .utf8) {
                    webBridge.deliverRootEssence(root: req.root, json: json)
                }
            }
        }
        // Desk: fetch or generate cached semantic bridge (root + wazn → derived meaning) for Learn Decode cards.
        .onChange(of: webBridge.decodeBridgeRequest) { _, req in
            guard let req else { return }
            ai.decodeBridgeService.requestBridge(
                key: req.key,
                word: req.word,
                root: req.root,
                letters: req.letters,
                patternId: req.patternId,
                patternWazn: req.patternWazn,
                patternTendency: req.patternTendency,
                rootHint: req.rootHint,
                entryDef: req.entryDef,
                ai: ai
            ) { bridge in
                if let data = try? JSONEncoder().encode(bridge),
                   let json = String(data: data, encoding: .utf8) {
                    webBridge.deliverDecodeBridge(key: req.key, json: json)
                }
            }
        }
        // Desk: inline user edits to the "Reading:" bar persist and immediately invalidate stale clauses.
        .onChange(of: webBridge.setContextRequest) { _, req in
            guard let req else { return }
            ai.pageBriefService.onContextUpdated = { textId, ctx in
                ai.invalidateCachesForContextChange()
                if let data = try? JSONEncoder().encode(ctx),
                   let json = String(data: data, encoding: .utf8) {
                    webBridge.deliverReadingContext(textId: textId, json: json)
                }
            }
            ai.pageBriefService.setUserContext(
                textId: req.textId,
                work: req.work,
                genre: req.genre,
                topic: req.topic,
                terms: req.terms
            )
        }
        // Desk: buttons in the page that need something native.
        .modifier(DeskPageButtons(
            bridge: webBridge,
            importBook: { importPDFBookWithPanel() },
            pasteScan: { pasteAndScanFromClipboard() },
            chooseEngine: { showInspector = true }
        ))
        // Desk: verify a PDF book page with Gemma 4 Hybrid Visual OCR and cache permanently.
        .onChange(of: webBridge.bookVerifyRequest) { _, req in
            guard let req else { return }
            runBookPageVerification(bookId: req.bookId, page: req.page)
        }
        .onDrop(of: [UTType.fileURL], isTargeted: $isDropTargeted) { providers in
            handleDroppedFiles(providers)
        }
        .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
        .toolbar {
            ToolbarSpacer(.flexible)
            ToolbarItemGroup(placement: .primaryAction) {
                if webBridge.isDesk {
                    Button {
                        importPDFBookWithPanel()
                    } label: {
                        Label("Import PDF", systemImage: "book.closed")
                    }
                    .help("Import an Arabic PDF book into your Reading Desk library (⌘O)")
                }

                Button {
                    pasteAndScanFromClipboard()
                } label: {
                    Label("Paste & Scan", systemImage: "doc.viewfinder")
                }
                .disabled(scanDock.isScanning)
                .help(
                    webBridge.isDesk
                        ? "Paste Arabic text or a PDF screenshot into the Reading Desk (⌘⇧V)"
                        : "Paste screenshot from clipboard & transcribe with OCR (⌘⇧V)"
                )

                if !webBridge.isDesk {
                    Button {
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) {
                            showScanDock.toggle()
                        }
                    } label: {
                        Label(
                            scanDock.activePage == nil ? "Scanned Page" : "Scanned Page (\(scanDock.pages.count))",
                            systemImage: showScanDock ? "rectangle.topthird.inset.filled" : "text.viewfinder"
                        )
                    }
                    .tint(showScanDock || scanDock.activePage != nil ? webBridge.nativeTheme.accent : nil)
                    .help("Show or hide persistent Scanned Page dock (⌘⇧O)")
                }

                Button {
                    ai.refreshOllamaModels()
                    showEngineSettingsPopover.toggle()
                } label: {
                    Label {
                        Text("AI & OCR Settings")
                    } icon: {
                        ZStack(alignment: .topTrailing) {
                            Image(systemName: "slider.horizontal.3")
                            if ai.camelClient.isReady || ai.isAppleAvailable || !ai.availableOllamaModels.isEmpty {
                                Circle()
                                    .fill(webBridge.nativeTheme.emeraldKnown)
                                    .frame(width: 5.5, height: 5.5)
                                    .offset(x: 2.5, y: -1.5)
                            }
                        }
                    }
                }
                .help("Configure local AI model, OCR engine, CAMeL parser & auto-analyze")
                .popover(isPresented: $showEngineSettingsPopover, arrowEdge: .bottom) {
                    EngineSettingsPopoverView(ai: ai, scanDock: scanDock)
                        .environment(\.nativeTheme, webBridge.nativeTheme)
                }

                Button {
                    withAnimation(.spring(response: 0.32, dampingFraction: 0.86)) {
                        showInspector.toggle()
                    }
                } label: {
                    Label("Context & Grammar", systemImage: "sidebar.right")
                }
                .help("Toggle Context & Grammar & AI Settings Panel (⌘I)")
            }
            .sharedBackgroundVisibility(.hidden) // plain icons, like the page's own toolbar buttons beside them
        }
    }

    private var deskStatusGlassHUD: some View {
        let isError = scanDock.errorMessage != nil && !scanDock.isScanning && verifyingBookPageLabel == nil
        return HStack(spacing: 10) {
            if let verifyLabel = verifyingBookPageLabel {
                ProgressView()
                    .controlSize(.small)
                Text(verifyLabel)
                    .font(.caption.weight(.medium))
            } else if scanDock.isScanning {
                ProgressView()
                    .controlSize(.small)
                Text(
                    scanDock.ocrMode == .appleVision
                        ? "Scanning screenshot with 2× Apple Vision…"
                        : (scanDock.ocrMode == .hybridVisual
                            ? "Scanning & visually proofreading with Vision + \(ai.visionModelName)…"
                            : (scanDock.ocrMode == .fastProofread
                                ? "Scanning screenshot with Vision + \(ai.localModelName)…"
                                : "Scanning screenshot with AI Vision (\(ai.visionModelName))…"))
                )
                .font(.caption.weight(.medium))
            } else if let err = scanDock.errorMessage {
                Image(systemName: "exclamationmark.triangle")
                    .foregroundStyle(.red)
                Text(err)
                    .font(.caption.weight(.medium))
                    .lineLimit(2)
            }

            if verifyingBookPageLabel != nil {
                Button("Cancel") {
                    verifyBookTask?.cancel()
                    verifyBookTask = nil
                    verifyingBookPageLabel = nil
                }
                .buttonStyle(.borderless)
                .font(.caption.weight(.semibold))
                .foregroundStyle(webBridge.nativeTheme.accent)
            } else if isError {
                Button {
                    scanDock.errorMessage = nil
                } label: {
                    Image(systemName: "xmark")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.borderless)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(webBridge.nativeTheme.card(), in: Capsule())
        .overlay(
            Capsule()
                .strokeBorder(
                    isError ? Color.red.opacity(0.35) : webBridge.nativeTheme.stroke(0.16),
                    lineWidth: 1
                )
        )
        .shadow(color: webBridge.nativeTheme.cardShadow, radius: 6, y: 2)
        .frame(maxWidth: 560)
        .themedColorScheme(webBridge.nativeTheme)
    }

    private var pdfDropOverlay: some View {
        ZStack {
            Color.black.opacity(0.16)
                .ignoresSafeArea()

            VStack(spacing: 12) {
                Image(systemName: "book.closed")
                    .font(.system(size: 32, weight: .regular))
                    .foregroundStyle(webBridge.nativeTheme.accent)
                Text("Drop PDF Book to Import")
                    .font(.title3.weight(.semibold))
                Text("Qamus will index pages and build an interactive word overlay.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .padding(.horizontal, 36)
            .padding(.vertical, 28)
            .background(webBridge.nativeTheme.card(), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(webBridge.nativeTheme.accent.opacity(0.5), style: StrokeStyle(lineWidth: 1.5, dash: [6, 4]))
            )
            .shadow(color: webBridge.nativeTheme.cardShadow, radius: 14, y: 6)
        }
        .allowsHitTesting(false)
    }

    private func importPDFBookWithPanel() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.title = "Import Arabic PDF Book"
        panel.prompt = "Import Book"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        importPDFURL(url)
    }

    private func importPDFURL(_ url: URL) {
        guard url.pathExtension.lowercased() == "pdf" else { return }
        Task {
            do {
                let meta = try await Task.detached(priority: .userInitiated) {
                    try PDFBookStore.shared.importPDF(from: url)
                }.value
                webBridge.notifyBooksChanged()
                webBridge.openBook(meta.id, page: meta.lastPage)
            } catch {
                scanDock.errorMessage = "Could not import PDF: \(error.localizedDescription)"
            }
        }
    }

    private func handleDroppedFiles(_ providers: [NSItemProvider]) -> Bool {
        guard webBridge.isDesk else { return false }
        for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
            provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { item, _ in
                let url: URL?
                if let data = item as? Data {
                    url = URL(dataRepresentation: data, relativeTo: nil)
                } else {
                    url = item as? URL
                }
                guard let url, url.pathExtension.lowercased() == "pdf" else { return }
                Task { @MainActor in
                    self.importPDFURL(url)
                }
            }
            return true
        }
        return false
    }

    private func runBookPageVerification(bookId: String, page: Int) {
        verifyBookTask?.cancel()
        let vModel = ai.visionModelName
        let ollamaURL = ai.ollamaBaseURL
        let activeModel = ai.localModelName
        let supportsVision = ai.activeModelSupportsVision
        verifyingBookPageLabel = "Verifying page \(page) with \(vModel) Hybrid Visual OCR…"

        verifyBookTask = Task {
            do {
                let overlay = try await PDFBookStore.shared.verifyPageWithAI(
                    bookId: bookId,
                    page: page,
                    ollamaBaseURL: ollamaURL,
                    activeModel: activeModel,
                    activeModelSupportsVision: supportsVision,
                    visionFallbackModel: vModel
                )
                guard !Task.isCancelled else { return }
                if let data = try? JSONEncoder().encode(overlay),
                   let json = String(data: data, encoding: .utf8) {
                    webBridge.deliverVerifiedBookPage(bookId: bookId, page: page, overlayJSON: json)
                    webBridge.notifyBooksChanged()
                }
            } catch {
                guard !Task.isCancelled else { return }
                webBridge.deliverBookVerifyError(bookId: bookId, page: page, message: error.localizedDescription)
            }
            if !Task.isCancelled {
                verifyingBookPageLabel = nil
            }
        }
    }

    private func pasteAndScanFromClipboard() {
        let shouldShowDock = scanDock.pasteFromClipboard(ai: ai, webBridge: webBridge)
        if shouldShowDock && !webBridge.isDesk {
            withAnimation(.easeInOut(duration: 0.16)) { showScanDock = true }
        }
    }

    private func handleScannedWordTap(word: String, line: String, surrounding: String) {
        webBridge.lookupInContext(word, sentence: line)
        if !showInspector && !webBridge.isDesk {
            showInspector = true
        }

        pendingFallbackTask?.cancel()
        pendingFallbackTask = nil
        pendingAnalysis = nil

        guard scanDock.autoExplainOnTap else { return }

        let req = PendingContextAnalysis(
            id: UUID(),
            word: word,
            line: line,
            surrounding: surrounding,
            bypassCache: false
        )
        let currentSnap = webBridge.snapshot
        let alreadyLoaded =
            (Self.arabicLooselyMatches(currentSnap.query, word) || Self.arabicLooselyMatches(currentSnap.heroWord, word)) &&
            (!currentSnap.hansWehrText.isEmpty || !currentSnap.particlesText.isEmpty || !currentSnap.laneText.isEmpty || !currentSnap.arabicDictsText.isEmpty)

        if alreadyLoaded {
            triggerContextAnalysis(req, snapshot: currentSnap)
            return
        }

        pendingAnalysis = req
        pendingFallbackTask = Task {
            try? await Task.sleep(nanoseconds: 1_100_000_000)
            guard !Task.isCancelled else { return }
            if pendingAnalysis?.id == req.id {
                triggerContextAnalysis(req, snapshot: webBridge.snapshot)
            }
        }
    }

    private func triggerContextAnalysis(_ req: PendingContextAnalysis, snapshot: CurrentLookupSnapshot) {
        pendingAnalysis = nil
        pendingFallbackTask?.cancel()
        pendingFallbackTask = nil

        // 0 ms instant cache hit when stepping back & forth (← / →) over previously analyzed words
        if !req.bypassCache,
           let cached = ai.cachedAnalysis(word: req.word, line: req.line, surrounding: req.surrounding) {
            ai.cancel()
            ai.activeTitle = ScholarAction.analyzeInContext(
                word: req.word,
                line: req.line,
                surrounding: req.surrounding
            ).title
            ai.outputText = ""
            ai.errorMessage = nil
            ai.structuredAnalysis = cached
            if webBridge.isDesk {
                deskAnalysisWord = nil
                if let data = try? JSONEncoder().encode(cached),
                   let json = String(data: data, encoding: .utf8) {
                    webBridge.showAnalysis(json: json, word: req.word)
                }
            }
            return
        }

        ai.run(
            action: .analyzeInContext(
                word: req.word,
                line: req.line,
                surrounding: req.surrounding,
                bypassCache: req.bypassCache
            ),
            snapshot: snapshot
        )
        if webBridge.isDesk {
            deskAnalysisWord = req.word
            webBridge.showAnalysis(json: "\"pending\"", word: req.word)
        }
    }

    /// Strips harakat, tatweel, and whitespace so vocalized scanned words match Qamus's normalized query/heroWord.
    private static func arabicLooselyMatches(_ a: String, _ b: String) -> Bool {
        let na = normalizeArabic(a)
        let nb = normalizeArabic(b)
        return !na.isEmpty && na == nb
    }

    private static func normalizeArabic(_ s: String) -> String {
        let filtered = s.unicodeScalars.filter { scalar in
            let v = scalar.value
            if (0x064B...0x065F).contains(v) || v == 0x0670 || v == 0x0640 {
                return false
            }
            return CharacterSet.alphanumerics.contains(scalar)
        }
        return String(String.UnicodeScalarView(filtered))
            .replacingOccurrences(of: "أ", with: "ا")
            .replacingOccurrences(of: "إ", with: "ا")
            .replacingOccurrences(of: "آ", with: "ا")
            .replacingOccurrences(of: "ى", with: "ي")
            .replacingOccurrences(of: "ة", with: "ه")
    }
}

extension ScanDockStore {
    /// ⌘⇧V, shared by the menu and the toolbar. A screenshot is OCR'd; on the Desk, copied Arabic
    /// text opens straight in the reader. Returns true when the classic scan dock should be shown.
    @discardableResult
    func pasteFromClipboard(ai: ScholarAIEngine, webBridge: WebBridgeController) -> Bool {
        let pb = NSPasteboard.general
        if let img = pb.readObjects(forClasses: [NSImage.self], options: nil)?.first as? NSImage {
            scan(
                image: img,
                ollamaBaseURL: ai.ollamaBaseURL,
                activeModel: ai.localModelName,
                activeModelSupportsVision: ai.activeModelSupportsVision,
                visionFallbackModel: ai.visionModelName
            )
            return !webBridge.isDesk
        }
        if webBridge.isDesk, let text = pb.string(forType: .string),
           text.range(of: "\\p{Arabic}", options: .regularExpression) != nil {
            errorMessage = nil
            webBridge.openPassage(text, source: "paste")
            return false
        }
        errorMessage = webBridge.isDesk
            ? "Clipboard has no screenshot or Arabic text. Capture a screenshot (⌃⌘⇧4) or copy Arabic text, then press ⌘⇧V."
            : "No image in clipboard. Capture a screenshot to clipboard (⌃⌘⇧4) or drop an image below."
        return !webBridge.isDesk
    }
}

/// Runs the native side of buttons that live in the page. Kept apart from `ContentView.body`, which is already as
/// long as the compiler can type-check.
private struct DeskPageButtons: ViewModifier {
    let bridge: WebBridgeController
    let importBook: () -> Void
    let pasteScan: () -> Void
    /// Grammar help is off and the reader wants another engine, so open the panel that holds the choice.
    let chooseEngine: () -> Void

    func body(content: Content) -> some View {
        content
            .onChange(of: bridge.importBookTrigger) { _, _ in importBook() }
            .onChange(of: bridge.pasteScanTrigger) { _, _ in pasteScan() }
            .onChange(of: bridge.chooseEngineTrigger) { _, _ in chooseEngine() }
    }
}

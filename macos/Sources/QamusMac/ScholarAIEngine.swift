import Foundation
import FoundationModels
import Observation

enum AIBackendMode: String, CaseIterable, Identifiable, Codable {
    case appleOnDevice = "Apple On-Device"
    case localOpenAI = "Local MLX / Ollama"

    var id: String { rawValue }
}

private final class OllamaModelTracker: @unchecked Sendable {
    private let lock = NSLock()
    private var modelsByBaseURL: [String: Set<String>] = [:]

    func record(model: String, baseURL: String) {
        let cleanModel = model.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanBase = ScholarAIEngine.normalizeOllamaBaseURL(baseURL)
        guard !cleanModel.isEmpty, !cleanBase.isEmpty else { return }
        lock.lock()
        modelsByBaseURL[cleanBase, default: []].insert(cleanModel)
        lock.unlock()
    }

    func models(for baseURL: String) -> [String] {
        let cleanBase = ScholarAIEngine.normalizeOllamaBaseURL(baseURL)
        lock.lock()
        let result = Array(modelsByBaseURL[cleanBase] ?? []).sorted()
        lock.unlock()
        return result
    }
}

@MainActor
@Observable
final class ScholarAIEngine {
    /// Unified Ollama context size shared across grammar, OCR, streaming, page brief, and pre-warm
    /// so Ollama never evicts & reloads `gemma4:26b` due to a `num_ctx` mismatch between requests.
    nonisolated static let sharedOllamaNumCtx = 8192
    nonisolated static let ollamaKeepAliveDefaultsKey = "qamus.ai.ollamaKeepAlive"
    nonisolated static let unloadOllamaOnQuitDefaultsKey = "qamus.ai.unloadOllamaOnQuit"
    nonisolated static let validOllamaKeepAlives = ["0", "2m", "5m", "10m", "15m", "30m"]
    private nonisolated static let ollamaTracker = OllamaModelTracker()

    nonisolated static var configuredOllamaKeepAlive: String {
        let raw = (UserDefaults.standard.string(forKey: ollamaKeepAliveDefaultsKey) ?? "5m")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return validOllamaKeepAlives.contains(raw) ? raw : "5m"
    }

    nonisolated static func normalizeOllamaBaseURL(_ raw: String) -> String {
        raw.replacingOccurrences(of: "/v1/chat/completions", with: "")
            .replacingOccurrences(of: "/api/chat", with: "")
            .replacingOccurrences(of: "/api/generate", with: "")
            .trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
    }

    nonisolated static func recordOllamaModelUsed(_ model: String, baseURL: String) {
        ollamaTracker.record(model: model, baseURL: baseURL)
    }

    nonisolated static func loadedOllamaModels(baseURL: String) -> [String] {
        ollamaTracker.models(for: baseURL)
    }

    nonisolated static func makeOllamaUnloadRequest(baseURL: String, model: String) -> URLRequest? {
        let cleanModel = model.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanBase = normalizeOllamaBaseURL(baseURL)
        guard !cleanModel.isEmpty,
              cleanBase.hasPrefix("http://") || cleanBase.hasPrefix("https://"),
              let url = URL(string: "\(cleanBase)/api/generate") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 3.0
        let body: [String: Any] = [
            "model": cleanModel,
            "keep_alive": 0
        ]
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return req
    }

    var backendMode: AIBackendMode {
        didSet { UserDefaults.standard.set(backendMode.rawValue, forKey: "qamus.mac.ai.backend") }
    }
    var localEndpoint: String {
        didSet { UserDefaults.standard.set(localEndpoint, forKey: "qamus.mac.ai.endpoint") }
    }
    var localModelName: String {
        didSet {
            UserDefaults.standard.set(localModelName, forKey: "qamus.mac.ai.model")
            probeModelVisionCapability(localModelName)
        }
    }
    var enableGrammarReasoning: Bool {
        didSet { UserDefaults.standard.set(enableGrammarReasoning, forKey: "qamus.mac.ai.reasoning") }
    }
    var ollamaKeepAlive: String {
        didSet {
            let cleaned = Self.validOllamaKeepAlives.contains(ollamaKeepAlive) ? ollamaKeepAlive : "5m"
            if cleaned != ollamaKeepAlive {
                ollamaKeepAlive = cleaned
                return
            }
            UserDefaults.standard.set(cleaned, forKey: Self.ollamaKeepAliveDefaultsKey)
        }
    }
    var unloadOllamaOnQuit: Bool {
        didSet { UserDefaults.standard.set(unloadOllamaOnQuit, forKey: Self.unloadOllamaOnQuitDefaultsKey) }
    }
    var isUnloadingOllama = false
    var ollamaUnloadNotice = ""

    var availableOllamaModels: [String] = []
    /// Cached `/api/show` vision capability map so Ollama's live metadata drives vision detection.
    private var visionSupportByModel: [String: Bool] = [:]
    /// Models whose Ollama runner returned HTTP 501 for structured JSON `format` (e.g. Gemma 4 MLX).
    private var formatUnsupportedModels: Set<String> = []
    private var didPrewarmThisSession = false
    var isGenerating = false
    var structuredAnalysis: ContextualWordAnalysis?
    var partialAnalysis: PartialWordAnalysis?
    var outputText = ""
    var activeTitle = ""
    var statusLabel = ""
    var errorMessage: String?

    /// Bounded in-memory LRU cache so stepping back & forth (`← / →`) over already-parsed words returns in 0 ms.
    private static let maxCacheEntries = 120
    private var analysisCache: [String: ContextualWordAnalysis] = [:]
    private var analysisCacheOrder: [String] = []
    /// Per-line clause translation + vocalized clause cache (supports lines that straddle multiple clauses).
    private var clauseCache: [String: [ClauseContext]] = [:]

    nonisolated static func lookupCachedClause(
        in cache: [String: [ClauseContext]],
        key: String,
        containing word: String
    ) -> ClauseContext? {
        guard let list = cache[key] else { return nil }
        return list.last { ctx in
            guard let v = ctx.vocalized, !v.isEmpty else { return false }
            return ContextualWordAnalysis.clauseContainsWord(v, word: word)
        }
    }

    nonisolated static func recordCachedClause(
        _ ctx: ClauseContext,
        in cache: inout [String: [ClauseContext]],
        key: String,
        forWord word: String
    ) {
        guard let v = ctx.vocalized, !v.isEmpty,
              ContextualWordAnalysis.clauseContainsWord(v, word: word) else { return }
        if cache.count > 300 { cache.removeAll() }
        var list = cache[key] ?? []
        if let idx = list.firstIndex(where: { $0.vocalized == v }) {
            list[idx] = ctx
        } else {
            list.append(ctx)
            if list.count > 4 { list.removeFirst(list.count - 4) }
        }
        cache[key] = list
    }
    private(set) var cachedEntryCount: Int = 0

    private var currentTask: Task<Void, Never>?
    /// The line-vocalization follow-up of the last click. A new click cancels it (it never delays the next word).
    private var lineVocalizationTask: Task<Void, Never>?
    /// Set when a follow-up adds the vocalized line to an analysis the Desk already shows; ContentView re-sends it.
    var lineVocalizationDelivery: LineVocalizationDelivery?
    /// Bumped on every run and cancel. A task only writes results/state while its run is still the latest, so a
    /// superseded request (e.g. clicking a second word before the first finishes) can never mark the new run as
    /// finished or overwrite it with its own "cancelled" error.
    private var runID = 0
    let morphAnalyzer = BuckwalterAnalyzer()
    let classicalLexicon = ClassicalLexiconLoader()
    let camelClient = CamelSidecarClient()
    let pageBriefService = PageBriefService()
    let rootEssenceService = RootEssenceService()
    let decodeBridgeService = DecodeBridgeService()
    /// Eval/debug hook: receives (system instructions, user prompt) for each word analysis. Nil in the app.
    var promptObserver: ((String, String) -> Void)?
    /// Eval/debug hook: the exact system message sent and the model's raw reply text (prompted-JSON Ollama path).
    var rawExchangeObserver: ((String, String) -> Void)?
    /// The last word-analysis exchange sent to Ollama (system, user prompt, raw reply). The line-vocalization follow-up
    /// continues that same conversation, so Ollama's prefix cache resumes from the card's own state: only the reply and
    /// one short instruction are new tokens, and the follow-up never forks the cached system prefix the next card needs.
    private var lastCardExchange: (system: String, user: String, reply: String)?

    func loadMorphology(from webRootURL: URL) {
        let analyzer = morphAnalyzer
        let lex = classicalLexicon
        Task.detached(priority: .utility) {
            await analyzer.load(from: webRootURL)
            await lex.configure(webRootURL: webRootURL)
        }
        camelClient.startIfNeeded()
    }

    init() {
        let savedMode = UserDefaults.standard.string(forKey: "qamus.mac.ai.backend")
        self.backendMode = AIBackendMode(rawValue: savedMode ?? "") ?? .localOpenAI
        self.localEndpoint = UserDefaults.standard.string(forKey: "qamus.mac.ai.endpoint") ?? "http://127.0.0.1:11434/v1/chat/completions"
        self.localModelName = UserDefaults.standard.string(forKey: "qamus.mac.ai.model") ?? "gemma4:26b"
        if UserDefaults.standard.object(forKey: "qamus.mac.ai.reasoning") != nil {
            self.enableGrammarReasoning = UserDefaults.standard.bool(forKey: "qamus.mac.ai.reasoning")
        } else {
            self.enableGrammarReasoning = false
        }
        self.ollamaKeepAlive = Self.configuredOllamaKeepAlive
        if UserDefaults.standard.object(forKey: Self.unloadOllamaOnQuitDefaultsKey) != nil {
            self.unloadOllamaOnQuit = UserDefaults.standard.bool(forKey: Self.unloadOllamaOnQuitDefaultsKey)
        } else {
            self.unloadOllamaOnQuit = true
        }
    }

    // MARK: - In-Memory Analysis Cache

    func analysisCacheKey(word: String, line: String, surrounding: String) -> String {
        let w = word.trimmingCharacters(in: .whitespacesAndNewlines)
        let l = line.trimmingCharacters(in: .whitespacesAndNewlines)
        let s = surrounding.trimmingCharacters(in: .whitespacesAndNewlines)
        let camelActive = camelClient.isEnabled && camelClient.isReady
        let modelKey = backendMode == .appleOnDevice ? "apple" : localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        let reasonKey = (backendMode == .localOpenAI && isReasoningModel && enableGrammarReasoning) ? "1" : "0"
        return "\(backendMode.rawValue)|\(modelKey)|r\(reasonKey)|c\(camelActive ? "1" : "0")|\(w)|\(l)|\(s)"
    }

    func cachedAnalysis(word: String, line: String, surrounding: String) -> ContextualWordAnalysis? {
        let key = analysisCacheKey(word: word, line: line, surrounding: surrounding)
        guard let hit = analysisCache[key] else { return nil }
        if let idx = analysisCacheOrder.firstIndex(of: key) {
            analysisCacheOrder.remove(at: idx)
            analysisCacheOrder.append(key)
        }
        return hit
    }

    private func storeCachedAnalysis(_ analysis: ContextualWordAnalysis, forKey key: String) {
        analysisCache[key] = analysis
        if let idx = analysisCacheOrder.firstIndex(of: key) {
            analysisCacheOrder.remove(at: idx)
        }
        analysisCacheOrder.append(key)
        while analysisCacheOrder.count > Self.maxCacheEntries {
            let evicted = analysisCacheOrder.removeFirst()
            analysisCache.removeValue(forKey: evicted)
        }
        cachedEntryCount = analysisCache.count
    }

    func invalidateCachesForContextChange() {
        clauseCache.removeAll()
        analysisCache.removeAll()
        analysisCacheOrder.removeAll()
        cachedEntryCount = 0
    }

    func clearCache() {
        invalidateCachesForContextChange()
        pageBriefService.clearCache()
    }

    // MARK: - Backend & Model Capabilities

    var appleAvailabilityLabel: String {
        let model = SystemLanguageModel.default
        switch model.availability {
        case .available:
            return "Apple Intelligence Ready"
        case .unavailable(.appleIntelligenceNotEnabled):
            return "Enable Apple Intelligence in System Settings"
        case .unavailable(.modelNotReady):
            return "Apple on-device model is still preparing…"
        case .unavailable(.deviceNotEligible):
            return "Device not eligible for Apple Intelligence"
        @unknown default:
            return "Apple Intelligence unavailable"
        }
    }

    var isAppleAvailable: Bool {
        if case .available = SystemLanguageModel.default.availability { return true }
        return false
    }

    /// True when the active model supports an interactive thinking toggle in Settings (`qwen3` non-instruct / `deepseek-r1`).
    /// Note: Gemma 4 supports `think: false` (which we always pass for speed & JSON reliability), so we do not expose a slow thinking toggle for it.
    var isReasoningModel: Bool {
        let lower = localModelName.lowercased()
        // Instruct-only checkpoints (e.g. qwen3:30b-a3b-instruct-2507) do NOT support Ollama's `think` parameter,
        // even when Ollama's /api/show falsely advertises "thinking".
        if lower.contains("instruct") { return false }
        return lower.contains("qwen3") || lower.contains("deepseek-r1")
    }

    /// True when Ollama accepts `"think": false/true` on this model.
    var supportsThinkParam: Bool {
        let lower = localModelName.lowercased()
        if lower.contains("instruct") { return false }
        return lower.contains("gemma4") || lower.contains("qwen3") || lower.contains("deepseek-r1")
    }

    /// True when Ollama's runner for the active model supports constrained JSON `format` decoding.
    /// Gemma 4's MLX runner currently returns HTTP 501 ("structured output is unavailable"), so we use prompted JSON directly.
    var modelSupportsStructuredFormat: Bool {
        let lower = localModelName.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if lower.contains("gemma4") { return false }
        return !formatUnsupportedModels.contains(lower)
    }

    /// Base Ollama server URL derived from `localEndpoint`.
    var ollamaBaseURL: String {
        let trimmed = localEndpoint.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("http://") || trimmed.hasPrefix("https://") {
            return trimmed
                .replacingOccurrences(of: "/v1/chat/completions", with: "")
                .replacingOccurrences(of: "/api/chat", with: "")
                .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        }
        return "http://127.0.0.1:11434"
    }

    /// True if `localEndpoint` looks like an Ollama server (port 11434 or `/api/chat`).
    var isOllamaEndpoint: Bool {
        let lower = localEndpoint.lowercased()
        return lower.contains("11434") || lower.contains("/api/chat")
    }

    /// True when the active Ollama model supports native image input.
    /// Prefers live `/api/show` capabilities when available, falling back to known multimodal model families.
    var activeModelSupportsVision: Bool {
        let trimmed = localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        guard !lower.isEmpty else { return false }
        if let cached = visionSupportByModel[lower] {
            return cached
        }
        let visionHints = ["gemma4", "gemma3", "vision", "vl", "llava", "minicpm", "pixtral", "qwen3.5"]
        return visionHints.contains(where: { lower.contains($0) })
    }

    /// Multimodal vision model used when Hybrid Visual or Multimodal Vision OCR is selected.
    var visionModelName: String {
        let trimmed = localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        if activeModelSupportsVision { return trimmed }
        if availableOllamaModels.contains("gemma4:26b") { return "gemma4:26b" }
        if let anyGemma4 = availableOllamaModels.first(where: { $0.lowercased().hasPrefix("gemma4") }) { return anyGemma4 }
        return "gemma4:26b"
    }

    /// Refreshes installed Ollama models, migrates removed legacy defaults cleanly to `gemma4:26b` if installed,
    /// probes `/api/show` for vision capabilities, and optionally pre-warms the active model.
    func refreshOllamaModels(prewarmIfAutoAnalyze autoAnalyzeEnabled: Bool = false) {
        guard isOllamaEndpoint, let url = URL(string: "\(ollamaBaseURL)/api/tags") else { return }
        Task {
            do {
                var req = URLRequest(url: url)
                req.timeoutInterval = 3
                let (data, resp) = try await URLSession.shared.data(for: req)
                guard let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
                      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let models = json["models"] as? [[String: Any]] else { return }
                let names = models.compactMap { $0["name"] as? String }
                if !names.isEmpty {
                    self.availableOllamaModels = names
                    // If the saved model was removed (e.g., migrating off qwen3:30b / gemma3:12b) and gemma4:26b is installed, switch cleanly.
                    let current = self.localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !names.contains(current) {
                        if names.contains("gemma4:26b") {
                            self.localModelName = "gemma4:26b"
                        } else if let g4 = names.first(where: { $0.lowercased().hasPrefix("gemma4") }) {
                            self.localModelName = g4
                        }
                    }
                    self.probeModelVisionCapability(self.localModelName)
                    if autoAnalyzeEnabled {
                        self.prewarmModelIfNeeded()
                    }
                }
            } catch {
                // Silent if Ollama isn't running
            }
        }
    }

    /// Queries Ollama's `/api/show` for live `capabilities` (reliable for `"vision"`).
    private func probeModelVisionCapability(_ modelName: String) {
        let trimmed = modelName.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        guard isOllamaEndpoint, !lower.isEmpty, visionSupportByModel[lower] == nil,
              let url = URL(string: "\(ollamaBaseURL)/api/show") else { return }
        Task {
            do {
                var req = URLRequest(url: url)
                req.httpMethod = "POST"
                req.setValue("application/json", forHTTPHeaderField: "Content-Type")
                req.timeoutInterval = 4
                req.httpBody = try JSONSerialization.data(withJSONObject: ["model": trimmed])
                let (data, resp) = try await URLSession.shared.data(for: req)
                guard let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
                      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let caps = json["capabilities"] as? [String] else { return }
                self.visionSupportByModel[lower] = caps.contains("vision")
            } catch {
                // Keep hint-based fallback
            }
        }
    }

    /// Pre-loads the active Ollama model into Unified Memory once per launch (only when auto-analyze is enabled)
    /// using the exact shared `num_ctx` so the very first word click or scan has zero cold-load stall.
    /// It also seeds Ollama's prefix cache with the word-analysis system message: two one-token requests that share
    /// it and then differ make the MLX runner snapshot its state at that branch point, so even the first click
    /// resumes after the ~950 system tokens instead of re-reading them.
    private func prewarmModelIfNeeded() {
        guard !didPrewarmThisSession,
              backendMode == .localOpenAI,
              isOllamaEndpoint,
              !isGenerating,
              let url = URL(string: "\(ollamaBaseURL)/api/chat") else { return }
        let model = localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !model.isEmpty else { return }
        didPrewarmThisSession = true
        let sendThinkFalse = supportsThinkParam
        let system = ScholarPrompts.ollamaSystemInstructions()

        Task.detached(priority: .utility) {
            await ScholarAIEngine.seedPromptCache(url: url, model: model, system: system, sendThinkFalse: sendThinkFalse)
        }
    }

    /// Unloads tracked + active Ollama models immediately (`keep_alive: 0`) on quit/sleep.
    func unloadLoadedOllamaModels(synchronously: Bool) {
        guard backendMode == .localOpenAI, isOllamaEndpoint else { return }
        let base = ollamaBaseURL
        var models = Set(Self.loadedOllamaModels(baseURL: base))
        let active = localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        if !active.isEmpty { models.insert(active) }
        guard !models.isEmpty else { return }

        let requests = models.compactMap { Self.makeOllamaUnloadRequest(baseURL: base, model: $0) }
        guard !requests.isEmpty else { return }

        if synchronously {
            let group = DispatchGroup()
            for req in requests {
                group.enter()
                URLSession.shared.dataTask(with: req) { _, _, _ in
                    group.leave()
                }.resume()
            }
            _ = group.wait(timeout: .now() + 1.8)
        } else {
            unloadOllamaModelsNow()
        }
    }

    /// Queries `/api/ps` (plus tracked models) and evicts loaded Ollama models from RAM immediately.
    func unloadOllamaModelsNow() {
        guard backendMode == .localOpenAI, isOllamaEndpoint, !isUnloadingOllama else { return }
        isUnloadingOllama = true
        ollamaUnloadNotice = ""
        let base = ollamaBaseURL
        let tracked = Set(Self.loadedOllamaModels(baseURL: base))
        let active = localModelName.trimmingCharacters(in: .whitespacesAndNewlines)

        Task {
            defer { self.isUnloadingOllama = false }
            var candidateModels = tracked
            if !active.isEmpty { candidateModels.insert(active) }

            if let psURL = URL(string: "\(base)/api/ps") {
                var psReq = URLRequest(url: psURL)
                psReq.timeoutInterval = 2.0
                if let (data, resp) = try? await URLSession.shared.data(for: psReq),
                   let http = resp as? HTTPURLResponse,
                   (200...299).contains(http.statusCode),
                   let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let loaded = json["models"] as? [[String: Any]] {
                    for entry in loaded {
                        if let name = (entry["name"] as? String) ?? (entry["model"] as? String), !name.isEmpty {
                            candidateModels.insert(name)
                        }
                    }
                }
            }

            guard !candidateModels.isEmpty else {
                self.ollamaUnloadNotice = "No Ollama models to unload."
                return
            }

            var unloaded = 0
            for model in candidateModels.sorted() {
                guard let req = Self.makeOllamaUnloadRequest(baseURL: base, model: model) else { continue }
                if let (_, resp) = try? await URLSession.shared.data(for: req),
                   let http = resp as? HTTPURLResponse,
                   (200...299).contains(http.statusCode) {
                    unloaded += 1
                }
            }

            self.didPrewarmThisSession = false
            self.ollamaUnloadNotice = unloaded > 0
                ? "Unloaded \(unloaded) model\(unloaded == 1 ? "" : "s") from RAM."
                : "Ollama server is not running."
        }
    }

    /// Two one-token requests with the word-analysis system message (see `prewarmModelIfNeeded`). The eval runner
    /// calls it too, so its first case starts like a click after the app's launch pre-warm.
    nonisolated static func seedPromptCache(url: URL, model: String, system: String, sendThinkFalse: Bool) async {
        recordOllamaModelUsed(model, baseURL: url.absoluteString)
        let keepAlive = configuredOllamaKeepAlive
        for (i, userText) in ["hi", "ok"].enumerated() {
            var req = URLRequest(url: url)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.timeoutInterval = i == 0 ? 180 : 60   // the first one may cold-load ~16 GB of weights
            var body: [String: Any] = [
                "model": model,
                "stream": false,
                "keep_alive": keepAlive,
                "options": [
                    "temperature": 0,
                    "num_ctx": ScholarAIEngine.sharedOllamaNumCtx,
                    "num_predict": 1
                ],
                "messages": [
                    ["role": "system", "content": system],
                    ["role": "user", "content": userText]
                ]
            ]
            if sendThinkFalse { body["think"] = false }
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
            guard (try? await URLSession.shared.data(for: req)) != nil else { return }
        }
    }

    /// URLSession reports a cancelled request as URLError.cancelled ("cancelled"), not CancellationError.
    private static func isCancellation(_ error: Error) -> Bool {
        if error is CancellationError { return true }
        if let urlError = error as? URLError, urlError.code == .cancelled { return true }
        let ns = error as NSError
        return ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled
    }

    func cancel() {
        runID &+= 1
        currentTask?.cancel()
        currentTask = nil
        lineVocalizationTask?.cancel()
        lineVocalizationTask = nil
        partialAnalysis = nil
        isGenerating = false
        statusLabel = ""
    }

    func clear() {
        cancel()
        structuredAnalysis = nil
        partialAnalysis = nil
        outputText = ""
        activeTitle = ""
        errorMessage = nil
    }

    // MARK: - Action Execution

    func run(action: ScholarAction, snapshot: CurrentLookupSnapshot) {
        cancel()
        let myRun = runID
        activeTitle = action.title
        outputText = ""
        errorMessage = nil

        switch action {
        case .analyzeInContext(let word, let line, let surrounding, let bypassCache):
            let cacheKey = analysisCacheKey(word: word, line: line, surrounding: surrounding)
            if !bypassCache, let cached = cachedAnalysis(word: word, line: line, surrounding: surrounding) {
                structuredAnalysis = cached
                isGenerating = false
                statusLabel = ""
                return
            }

            pageBriefService.yieldToWordAnalysis()
            rootEssenceService.yieldToWordAnalysis()
            decodeBridgeService.yieldToWordAnalysis()
            isGenerating = true
            structuredAnalysis = nil
            partialAnalysis = nil
            statusLabel = (backendMode == .localOpenAI && isReasoningModel && enableGrammarReasoning)
                ? "Parsing grammar & context (\(localModelName))…"
                : "Analyzing word in context…"

            currentTask = Task {
                var stats = HarnessStats(word: word, model: self.activeModelLabel)
                do {
                    let (checked, runStats) = try await self.analyzeWord(
                        word: word, line: line, surrounding: surrounding, snapshot: snapshot,
                        reuseClause: !bypassCache,   // "Re-run" regenerates the clause too
                        onPartial: { partial in
                            guard self.runID == myRun, self.structuredAnalysis == nil else { return }
                            self.partialAnalysis = partial
                        }
                    )
                    stats = runStats
                    self.storeCachedAnalysis(checked, forKey: cacheKey)
                    HarnessLog.append(stats)
                    guard self.runID == myRun else { return }
                    self.partialAnalysis = nil
                    self.structuredAnalysis = checked
                    self.scheduleLineVocalization(
                        for: checked, word: word, line: line, surrounding: surrounding, cacheKey: cacheKey, run: myRun
                    )
                } catch {
                    if !Self.isCancellation(error) {
                        stats.error = error.localizedDescription
                        HarnessLog.append(stats)
                    }
                    guard self.runID == myRun else { return }   // superseded: the newer run owns the state
                    self.partialAnalysis = nil
                    if !Self.isCancellation(error) { self.errorMessage = error.localizedDescription }
                }
                guard self.runID == myRun else { return }
                self.isGenerating = false
                self.statusLabel = ""
            }

        default:
            isGenerating = true
            structuredAnalysis = nil
            statusLabel = "Generating…"
            let instructions = ScholarPrompts.freeformSystemInstructions()
            let prompt = ScholarPrompts.freeformPrompt(action: action, snapshot: snapshot, backendMode: backendMode)

            currentTask = Task {
                do {
                    switch backendMode {
                    case .appleOnDevice:
                        try await streamAppleOnDevice(instructions: instructions, prompt: prompt)
                    case .localOpenAI:
                        try await streamLocalOpenAIEndpoint(instructions: instructions, prompt: prompt)
                    }
                } catch {
                    guard self.runID == myRun else { return }
                    if !Self.isCancellation(error) { self.errorMessage = error.localizedDescription }
                }
                guard self.runID == myRun else { return }
                self.isGenerating = false
                self.statusLabel = ""
            }
        }
    }

    /// True when the card came back without the line's vocalization (the prompted-JSON Ollama path leaves it out and
    /// no earlier word of the line supplied it), so `completeLineVocalization` should fetch it.
    func needsLineVocalization(_ a: ContextualWordAnalysis) -> Bool {
        backendMode == .localOpenAI && isOllamaEndpoint
            && (a.diacritizedLine?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
    }

    /// Follow-up after the card is shown: the clause around the word, fully vocalized, as `vocalizedClause` used to be.
    /// It was the last key of the JSON reply, so no other field depended on it; moving it here takes ~50 output tokens
    /// (~1 s) off the first click of every line. The result also fills the line cache for later words.
    func completeLineVocalization(
        analysis: ContextualWordAnalysis,
        word: String,
        line: String,
        surrounding: String,
        readingContextOverride: ReadingContext? = nil
    ) async throws -> (ContextualWordAnalysis, OllamaTimings?) {
        let ctx = readingContextOverride ?? pageBriefService.activeContext()
        let clauseKey = "\(activeModelLabel)|\(line.trimmingCharacters(in: .whitespacesAndNewlines))"
        let translation = analysis.clauseTranslation.isEmpty
            ? (Self.lookupCachedClause(in: clauseCache, key: clauseKey, containing: word)?.translation ?? "")
            : analysis.clauseTranslation
        let messages: [[String: String]]
        if let ex = lastCardExchange,
           ex.user.contains(line.trimmingCharacters(in: .whitespacesAndNewlines)),
           ex.user.contains(word) {
            messages = [
                ["role": "system", "content": ex.system],
                ["role": "user", "content": ex.user],
                ["role": "assistant", "content": ex.reply],
                ["role": "user", "content": ScholarPrompts.lineVocalizationFollowUp()]
            ]
        } else {
            let prompt = ScholarPrompts.lineVocalizationPrompt(
                word: word, wordVocalized: analysis.vocalized, line: line, surrounding: surrounding,
                translation: translation, readingContext: ctx, pageFootnotes: pageBriefService.activeFootnotes()
            )
            messages = [
                ["role": "system", "content": ScholarPrompts.lineVocalizationSystemInstructions()],
                ["role": "user", "content": prompt]
            ]
        }
        let (text, timings) = try await callOllamaPlainText(messages: messages, maxTokens: 160)
        let cleaned = Self.cleanVocalizedLine(text)
        guard !cleaned.isEmpty else { return (analysis, timings) }
        let clauseCtx = ClauseContext(translation: translation, vocalized: cleaned)
        if !translation.isEmpty {
            Self.recordCachedClause(clauseCtx, in: &clauseCache, key: clauseKey, forWord: word)
        }
        let merged = analysis.withClause(clauseCtx, sourceWord: word)
        return (merged, timings)
    }

    /// One line of Arabic from {"vocalizedClause": …} or plain text: drops code fences, quotes and other lines.
    nonisolated static func cleanVocalizedLine(_ raw: String) -> String {
        var t = raw.replacingOccurrences(of: "```json", with: "").replacingOccurrences(of: "```", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if let start = t.firstIndex(of: "{"), let end = t.lastIndex(of: "}"), start < end,
           let obj = try? JSONSerialization.jsonObject(with: Data(t[start...end].utf8)) as? [String: Any] {
            t = (obj["vocalizedClause"] as? String) ?? (obj.values.compactMap { $0 as? String }.first ?? "")
        }
        if let first = t.split(whereSeparator: \.isNewline).first(where: { line in
            line.unicodeScalars.contains { (0x0600...0x06FF).contains($0.value) }
        }) { t = String(first) }
        t = t.trimmingCharacters(in: CharacterSet(charactersIn: "\"'“”«» ").union(.whitespaces))
        // Refuse anything that is not mostly Arabic (an English sentence would be a failed reply, not a vocalization).
        let letters = t.unicodeScalars.filter { CharacterSet.letters.contains($0) }
        let arabic = letters.filter { (0x0600...0x06FF).contains($0.value) }
        return letters.isEmpty || arabic.count * 10 < letters.count * 9 ? "" : t
    }

    private func scheduleLineVocalization(
        for analysis: ContextualWordAnalysis, word: String, line: String, surrounding: String, cacheKey: String, run: Int
    ) {
        guard needsLineVocalization(analysis) else { return }
        lineVocalizationTask?.cancel()
        lineVocalizationTask = Task {
            guard let (merged, _) = try? await self.completeLineVocalization(
                analysis: analysis, word: word, line: line, surrounding: surrounding
            ), self.runID == run, merged.diacritizedLine != nil else { return }
            self.storeCachedAnalysis(merged, forKey: cacheKey)
            self.structuredAnalysis = merged
            self.lineVocalizationDelivery = LineVocalizationDelivery(word: word, analysis: merged)
        }
    }

    /// Plain-text Ollama chat call (no JSON), same model / num_ctx / keep-alive as the word analysis so the runner
    /// never reloads between the two.
    private func callOllamaPlainText(messages: [[String: String]], maxTokens: Int) async throws -> (String, OllamaTimings?) {
        guard let url = URL(string: "\(ollamaBaseURL)/api/chat") else {
            throw NSError(domain: "QamusAI", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid Ollama URL."])
        }
        Self.recordOllamaModelUsed(localModelName, baseURL: ollamaBaseURL)
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 120
        var body: [String: Any] = [
            "model": localModelName,
            "stream": false,
            "keep_alive": ollamaKeepAlive,
            "options": ["temperature": 0, "seed": 7, "num_ctx": Self.sharedOllamaNumCtx, "num_predict": maxTokens],
            "messages": messages
        ]
        if supportsThinkParam { body["think"] = false }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: req)
        try Task.checkCancellation()
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
              let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let message = json["message"] as? [String: Any] else {
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "Ollama line vocalization failed."])
        }
        return ((message["content"] as? String) ?? "", OllamaTimings(json))
    }

    var activeModelLabel: String {
        backendMode == .appleOnDevice ? "apple-on-device" : localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The whole word-in-context pipeline (Buckwalter + CAMeL + classical lexicons -> prompt -> LLM -> deterministic
    /// cross-checks), awaitable and with timings. `run(action:)` wraps it for the UI; the eval runner calls it directly.
    func analyzeWord(
        word: String,
        line: String,
        surrounding: String,
        snapshot: CurrentLookupSnapshot,
        reuseClause: Bool = true,
        readingContextOverride: ReadingContext? = nil,
        onPartial: (@MainActor @Sendable (PartialWordAnalysis) -> Void)? = nil
    ) async throws -> (ContextualWordAnalysis, HarnessStats) {
        let clock = ContinuousClock()
        let t0 = clock.now
        lastCardExchange = nil
        var stats = HarnessStats(word: word, model: activeModelLabel)
        let instructions = ScholarPrompts.structuredSystemInstructions()
        let activeBackend = backendMode
        let camelSentence = surrounding.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? line : surrounding
        let activeCtx = readingContextOverride ?? pageBriefService.activeContext()
        let activeFootnotes = pageBriefService.activeFootnotes()
        let occurrenceIndex = snapshot.deskContextOccurrence
        let clauseKey = "\(activeModelLabel)|\(line.trimmingCharacters(in: .whitespacesAndNewlines))"
        // Apple's on-device schema is fixed, so reuse is local-model only.
        let knownClause = (reuseClause && activeBackend == .localOpenAI)
            ? Self.lookupCachedClause(in: clauseCache, key: clauseKey, containing: word)
            : nil

        async let bwTask = morphAnalyzer.analyze(word)
        async let camelTask = camelClient.analyze(sentence: camelSentence, targetWord: word, occurrence: occurrenceIndex)
        let governingPreposition = BuckwalterAnalyzer.prepositionBefore(word: word, line: line, occurrence: occurrenceIndex)
        let candidates = BuckwalterAnalyzer.droppingVerbsAfterPreposition(
            await bwTask, word: word, line: line, occurrence: occurrenceIndex
        )
        let camelResult = await camelTask

        // Enrich Desk & PDF clicks with Lane's Lexicon, al-Mufradāt, and Mukhtār al-Ṣiḥāḥ.
        var enrichedSnapshot = snapshot
        if enrichedSnapshot.laneText.isEmpty || enrichedSnapshot.arabicDictsText.isEmpty {
            let allRoots = snapshot.roots + candidates.compactMap(\.root)
            let classical = await classicalLexicon.lookup(roots: allRoots, targetWord: word)
            if enrichedSnapshot.laneText.isEmpty { enrichedSnapshot.laneText = classical.laneText }
            if enrichedSnapshot.arabicDictsText.isEmpty { enrichedSnapshot.arabicDictsText = classical.arabicDictsText }
        }
        // Wrong-root guard: the Desk's headword match can land on another root (ابتُلي -> بتل "to sever"), and the model
        // then wrote notes from that entry. Put the sections for roots Buckwalter verified first (each dictionary is
        // capped in the prompt), and when there are none, look the verified roots up instead.
        let verifiedRoots = Array(Set(candidates.compactMap(\.root).filter { !$0.isEmpty }))
        if ClassicalLexiconLoader.sectionsMissRoots(
            lane: enrichedSnapshot.laneText, arabic: enrichedSnapshot.arabicDictsText, verifiedRoots: verifiedRoots
        ) {
            let classical = await classicalLexicon.lookup(roots: verifiedRoots, targetWord: word)
            if !classical.laneText.isEmpty || !classical.arabicDictsText.isEmpty {
                enrichedSnapshot.laneText = classical.laneText
                enrichedSnapshot.arabicDictsText = classical.arabicDictsText
                enrichedSnapshot.roots = verifiedRoots
            }
        } else {
            enrichedSnapshot.laneText = ClassicalLexiconLoader.preferringVerifiedRoots(enrichedSnapshot.laneText, verifiedRoots: verifiedRoots)
            enrichedSnapshot.arabicDictsText = ClassicalLexiconLoader.preferringVerifiedRoots(enrichedSnapshot.arabicDictsText, verifiedRoots: verifiedRoots)
        }

        let prompt = ScholarPrompts.structuredPrompt(
            word: word,
            line: line,
            surrounding: surrounding,
            snapshot: enrichedSnapshot,
            backendMode: activeBackend,
            morphCandidates: candidates,
            camelResult: camelResult,
            readingContext: activeCtx,
            pageFootnotes: activeFootnotes,
            occurrenceHint: occurrenceIndex,
            knownClause: knownClause,
            governingPreposition: governingPreposition
        )
        promptObserver?(instructions, prompt)
        stats.prepMs = Self.ms(clock.now - t0)
        stats.promptChars = instructions.count + prompt.count
        stats.buckwalterParses = candidates.count
        stats.camelUsed = camelResult != nil
        stats.clauseReused = knownClause != nil

        let tLLM = clock.now
        let rawResult: ContextualWordAnalysis
        switch activeBackend {
        case .appleOnDevice:
            rawResult = try await callAppleStructured(instructions: instructions, prompt: prompt)
        case .localOpenAI:
            let streamObserver: (@MainActor @Sendable (PartialWordAnalysis) -> Void)? = onPartial.map { cb in
                { @MainActor @Sendable partial in
                    let merged = PartialWordAnalysis(
                        clauseTranslation: partial.clauseTranslation ?? knownClause?.translation,
                        meaningHere: partial.meaningHere,
                        contextNote: partial.contextNote
                    )
                    cb(merged)
                }
            }
            let (result, timings) = try await callLocalStructured(
                instructions: instructions, prompt: prompt, includeClause: knownClause == nil, onPartial: streamObserver
            )
            rawResult = knownClause.map { result.withClause($0, sourceWord: word) } ?? result
            stats.apply(timings)
        }
        try Task.checkCancellation()
        stats.llmMs = Self.ms(clock.now - tLLM)
        if (knownClause != nil || activeBackend == .localOpenAI), !rawResult.clauseTranslation.isEmpty {
            Self.recordCachedClause(
                ClauseContext(translation: rawResult.clauseTranslation, vocalized: rawResult.diacritizedLine),
                in: &clauseCache,
                key: clauseKey,
                forWord: word
            )
        }
        let checked = rawResult.withPhraseNote(from: activeCtx, sourceWord: word)
            .crossChecked(with: candidates, camel: camelResult, sourceWord: word)
            .withGenitiveEnding(afterPreposition: governingPreposition)
        stats.totalMs = Self.ms(clock.now - t0)
        return (checked, stats)
    }

    nonisolated private static func ms(_ d: Duration) -> Int {
        let c = d.components
        return Int(c.seconds * 1000 + c.attoseconds / 1_000_000_000_000_000)
    }

    // MARK: - Structured JSON-Schema Analysis

    private func callLocalStructured(
        instructions: String,
        prompt: String,
        includeClause: Bool,
        onPartial: (@MainActor @Sendable (PartialWordAnalysis) -> Void)? = nil
    ) async throws -> (ContextualWordAnalysis, OllamaTimings?) {
        if isOllamaEndpoint {
            return try await callOllamaStructuredChat(
                instructions: instructions,
                prompt: prompt,
                includeClause: includeClause,
                onPartial: onPartial
            )
        } else {
            return (try await callGenericOpenAIStructured(instructions: instructions, prompt: prompt, includeClause: includeClause), nil)
        }
    }

    private func callOllamaStructuredChat(
        instructions: String,
        prompt: String,
        includeClause: Bool = true,
        forcePromptedJSON: Bool = false,
        onPartial: (@MainActor @Sendable (PartialWordAnalysis) -> Void)? = nil
    ) async throws -> (ContextualWordAnalysis, OllamaTimings?) {
        guard let url = URL(string: "\(ollamaBaseURL)/api/chat") else {
            throw NSError(domain: "QamusAI", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid Ollama URL."])
        }

        let useThinking = isReasoningModel && enableGrammarReasoning
        let useSchemaFormat = !useThinking && !forcePromptedJSON && modelSupportsStructuredFormat
        let wantsStream = (onPartial != nil)

        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = useThinking ? 240 : 120

        let finalPrompt: String
        var systemContent = instructions
        if useSchemaFormat {
            finalPrompt = prompt
        } else if !useThinking {
            // One fixed system message for every request of this path, so it stays in Ollama's cached token prefix.
            systemContent = ScholarPrompts.ollamaSystemInstructions()
            finalPrompt = "\(prompt)\n\n\(ScholarPrompts.compactJSONSuffix(includeClause: includeClause))"
        } else {
            finalPrompt = "\(prompt)\n\n\(ScholarPrompts.promptedJSONSuffix(useThinking: useThinking, includeClause: includeClause))"
        }

        // Greedy + fixed seed: the same click always gets the same iʿrāb (and the eval is reproducible).
        var options: [String: Any] = [
            "temperature": 0,
            "seed": 7,
            "num_ctx": Self.sharedOllamaNumCtx
        ]
        if !useThinking {
            options["num_predict"] = 600
        }

        Self.recordOllamaModelUsed(localModelName, baseURL: ollamaBaseURL)
        var body: [String: Any] = [
            "model": localModelName,
            "stream": wantsStream,
            "keep_alive": ollamaKeepAlive,
            "options": options,
            "messages": [
                ["role": "system", "content": systemContent],
                ["role": "user", "content": finalPrompt]
            ]
        ]
        if supportsThinkParam {
            body["think"] = useThinking
        }
        if useSchemaFormat {
            body["format"] = ScholarPrompts.analysisJSONSchema(includeClause: includeClause)
        }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        if wantsStream {
            let (bytes, response) = try await URLSession.shared.bytes(for: req)
            try Task.checkCancellation()

            guard let http = response as? HTTPURLResponse else {
                throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "No HTTP response from Ollama."])
            }
            // Check 501 format fallback before reading the stream body.
            if http.statusCode == 501 && useSchemaFormat {
                formatUnsupportedModels.insert(localModelName.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
                return try await callOllamaStructuredChat(
                    instructions: instructions,
                    prompt: prompt,
                    includeClause: includeClause,
                    forcePromptedJSON: true,
                    onPartial: onPartial
                )
            }
            guard (200...299).contains(http.statusCode) else {
                var errData = Data()
                for try await b in bytes {
                    errData.append(b)
                    if errData.count > 1024 { break }
                }
                let text = String(data: errData, encoding: .utf8) ?? "HTTP \(http.statusCode)"
                throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "Ollama error (\(http.statusCode)): \(text.prefix(240))"])
            }

            var contentAcc = ""
            var thinkingAcc = ""
            var finalJSON: [String: Any] = [:]
            var lastPartial: PartialWordAnalysis?

            for try await line in bytes.lines {
                try Task.checkCancellation()
                guard let lineData = line.data(using: .utf8),
                      let obj = try? JSONSerialization.jsonObject(with: lineData) as? [String: Any] else { continue }
                if let message = obj["message"] as? [String: Any] {
                    if let chunk = message["content"] as? String, !chunk.isEmpty {
                        contentAcc += chunk
                        if !useThinking, let cb = onPartial,
                           let partial = ContextualWordAnalysis.extractPartialFields(from: contentAcc),
                           partial != lastPartial {
                            lastPartial = partial
                            cb(partial)
                        }
                    }
                    if let th = message["thinking"] as? String, !th.isEmpty {
                        thinkingAcc += th
                    }
                }
                if (obj["done"] as? Bool) == true {
                    finalJSON = obj
                    break
                }
            }

            var timings = OllamaTimings(finalJSON)
            timings.formatFallback = forcePromptedJSON
            let content = contentAcc.trimmingCharacters(in: .whitespacesAndNewlines)
            if content.isEmpty {
                let thinking = thinkingAcc.trimmingCharacters(in: .whitespacesAndNewlines)
                if !thinking.isEmpty {
                    if let recovered = try? decodeAnalysis(from: thinking) {
                        return (recovered, timings)
                    }
                    throw NSError(
                        domain: "QamusAI",
                        code: 4,
                        userInfo: [NSLocalizedDescriptionKey: "\(localModelName) finished thinking without outputting a JSON card. Try turning off 'Grammar reasoning pass' for fast schema-guaranteed output."]
                    )
                }
                throw NSError(domain: "QamusAI", code: 4, userInfo: [NSLocalizedDescriptionKey: "Ollama returned an empty response."])
            }
            rawExchangeObserver?(systemContent, content)
            lastCardExchange = (systemContent, finalPrompt, content)
            return (try decodeAnalysis(from: content), timings)
        }

        let (data, response) = try await URLSession.shared.data(for: req)
        try Task.checkCancellation()

        guard let http = response as? HTTPURLResponse else {
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "No HTTP response from Ollama."])
        }
        // Graceful fallback if Ollama's runner (e.g. MLX runner for Gemma 4) returns HTTP 501 on `format`.
        if http.statusCode == 501 && useSchemaFormat {
            formatUnsupportedModels.insert(localModelName.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
            return try await callOllamaStructuredChat(instructions: instructions, prompt: prompt, includeClause: includeClause, forcePromptedJSON: true)
        }
        guard (200...299).contains(http.statusCode) else {
            let text = String(data: data, encoding: .utf8) ?? "HTTP \(http.statusCode)"
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "Ollama error (\(http.statusCode)): \(text.prefix(240))"])
        }

        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let message = json["message"] as? [String: Any] else {
            throw NSError(domain: "QamusAI", code: 4, userInfo: [NSLocalizedDescriptionKey: "Unexpected empty response from Ollama."])
        }
        var timings = OllamaTimings(json)
        timings.formatFallback = forcePromptedJSON

        let content = (message["content"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if content.isEmpty {
            let thinking = (message["thinking"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !thinking.isEmpty {
                if let recovered = try? decodeAnalysis(from: thinking) {
                    return (recovered, timings)
                }
                throw NSError(
                    domain: "QamusAI",
                    code: 4,
                    userInfo: [NSLocalizedDescriptionKey: "\(localModelName) finished thinking without outputting a JSON card. Try turning off 'Grammar reasoning pass' for fast schema-guaranteed output."]
                )
            }
            throw NSError(domain: "QamusAI", code: 4, userInfo: [NSLocalizedDescriptionKey: "Ollama returned an empty response."])
        }

        rawExchangeObserver?(systemContent, content)
        lastCardExchange = (systemContent, finalPrompt, content)
        return (try decodeAnalysis(from: content), timings)
    }

    private func callGenericOpenAIStructured(instructions: String, prompt: String, includeClause: Bool) async throws -> ContextualWordAnalysis {
        guard let url = URL(string: localEndpoint.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            throw NSError(domain: "QamusAI", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid local endpoint URL."])
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 120

        let body: [String: Any] = [
            "model": localModelName,
            "temperature": 0.1,
            "stream": false,
            "response_format": [
                "type": "json_schema",
                "json_schema": [
                    "name": "contextual_word_analysis",
                    "strict": true,
                    "schema": ScholarPrompts.analysisJSONSchema(includeClause: includeClause)
                ]
            ],
            "messages": [
                ["role": "system", "content": instructions],
                ["role": "user", "content": prompt]
            ]
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await URLSession.shared.data(for: req)
        try Task.checkCancellation()

        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            let text = String(data: data, encoding: .utf8) ?? "Server error"
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "Local LLM error: \(text.prefix(240))"])
        }

        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let choices = json["choices"] as? [[String: Any]],
              let message = choices.first?["message"] as? [String: Any],
              let content = message["content"] as? String else {
            throw NSError(domain: "QamusAI", code: 4, userInfo: [NSLocalizedDescriptionKey: "Unexpected response from local server."])
        }

        return try decodeAnalysis(from: content)
    }

    private func callAppleStructured(instructions: String, prompt: String) async throws -> ContextualWordAnalysis {
        let model = SystemLanguageModel(
            useCase: .general,
            guardrails: .permissiveContentTransformations
        )
        guard case .available = model.availability else {
            throw NSError(
                domain: "QamusAI",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "\(appleAvailabilityLabel). Switch to Local MLX / Ollama in Engine Settings."]
            )
        }

        let schema = try ScholarPrompts.buildAppleGenerationSchema()
        let session = LanguageModelSession(model: model, instructions: instructions)
        let response = try await session.respond(
            to: prompt,
            schema: schema,
            options: GenerationOptions(temperature: 0.15)
        )
        try Task.checkCancellation()
        return try decodeAnalysis(from: response.content.jsonString)
    }

    // MARK: - JSON Extraction & Sanitization

    private func decodeAnalysis(from raw: String) throws -> ContextualWordAnalysis {
        let cleaned = stripThinkTags(raw)
            .replacingOccurrences(of: "```json", with: "")
            .replacingOccurrences(of: "```JSON", with: "")
            .replacingOccurrences(of: "```", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)

        let candidates = Self.extractBalancedJSONObjects(from: cleaned)
        var lastError: Error?
        for candidate in candidates.reversed() {
            let sanitized = Self.removeTrailingCommas(in: candidate)
            if let data = sanitized.data(using: .utf8) {
                do {
                    return try JSONDecoder().decode(ContextualWordAnalysis.self, from: data)
                } catch {
                    lastError = error
                }
            }
        }

        let detail = lastError?.localizedDescription ?? "No JSON object found"
        throw NSError(
            domain: "QamusAI",
            code: 5,
            userInfo: [NSLocalizedDescriptionKey: "Could not parse structured output (\(detail)).\nRaw: \(cleaned.prefix(260))"]
        )
    }

    /// Extracts all top-level balanced `{ ... }` JSON object substrings while respecting quoted strings & escapes.
    private static func extractBalancedJSONObjects(from text: String) -> [String] {
        var results: [String] = []
        var depth = 0
        var inString = false
        var escaped = false
        var startIdx: String.Index?

        for idx in text.indices {
            let ch = text[idx]
            if inString {
                if escaped {
                    escaped = false
                } else if ch == "\\" {
                    escaped = true
                } else if ch == "\"" {
                    inString = false
                }
                continue
            }
            if ch == "\"" {
                inString = true
            } else if ch == "{" {
                if depth == 0 { startIdx = idx }
                depth += 1
            } else if ch == "}" {
                if depth > 0 {
                    depth -= 1
                    if depth == 0, let s = startIdx {
                        results.append(String(text[s...idx]))
                        startIdx = nil
                    }
                }
            }
        }
        return results
    }

    private static func removeTrailingCommas(in json: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: ",\\s*([\\]\\}])") else { return json }
        let range = NSRange(json.startIndex..<json.endIndex, in: json)
        return regex.stringByReplacingMatches(in: json, options: [], range: range, withTemplate: "$1")
    }

    // MARK: - Freeform Streaming (Secondary Tools & Custom Questions)

    private func streamAppleOnDevice(instructions: String, prompt: String) async throws {
        let model = SystemLanguageModel(
            useCase: .general,
            guardrails: .permissiveContentTransformations
        )
        guard case .available = model.availability else {
            throw NSError(
                domain: "QamusAI",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "\(appleAvailabilityLabel). Switch to Local MLX / Ollama in Engine Settings."]
            )
        }

        let session = LanguageModelSession(model: model, instructions: instructions)
        let stream = session.streamResponse(
            to: prompt,
            options: GenerationOptions(temperature: 0.25)
        )
        for try await partial in stream {
            try Task.checkCancellation()
            self.outputText = partial.content
        }
    }

    private func streamLocalOpenAIEndpoint(instructions: String, prompt: String) async throws {
        // When talking to Ollama, stream via native `/api/chat` with the exact same `num_ctx: 8192`
        // so secondary tools (TL;DR, Flashcard, Ask) never trigger a model reload!
        if isOllamaEndpoint {
            try await streamOllamaNativeChat(instructions: instructions, prompt: prompt)
            return
        }

        guard let url = URL(string: localEndpoint.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            throw NSError(domain: "QamusAI", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid local endpoint URL."])
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 120

        let body: [String: Any] = [
            "model": localModelName,
            "temperature": 0.25,
            "stream": true,
            "messages": [
                ["role": "system", "content": instructions],
                ["role": "user", "content": prompt]
            ]
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (bytes, response) = try await URLSession.shared.bytes(for: req)
        try Task.checkCancellation()

        guard let http = response as? HTTPURLResponse else {
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "No HTTP response from local model server."])
        }
        guard (200...299).contains(http.statusCode) else {
            var errData = Data()
            for try await b in bytes {
                errData.append(b)
                if errData.count > 1024 { break }
            }
            let text = String(data: errData, encoding: .utf8) ?? "HTTP \(http.statusCode)"
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "Local LLM server error (\(http.statusCode)): \(text.prefix(240))"])
        }

        var rawAccumulated = ""
        for try await line in bytes.lines {
            try Task.checkCancellation()
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            guard trimmed.hasPrefix("data:") else { continue }
            let payload = String(trimmed.dropFirst(5)).trimmingCharacters(in: .whitespaces)
            if payload == "[DONE]" { break }
            guard let data = payload.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let choices = json["choices"] as? [[String: Any]],
                  let delta = choices.first?["delta"] as? [String: Any],
                  let token = delta["content"] as? String else { continue }
            rawAccumulated += token
            self.outputText = stripThinkTags(rawAccumulated)
        }
    }

    private func streamOllamaNativeChat(instructions: String, prompt: String) async throws {
        guard let url = URL(string: "\(ollamaBaseURL)/api/chat") else {
            throw NSError(domain: "QamusAI", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid Ollama URL."])
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 120

        Self.recordOllamaModelUsed(localModelName, baseURL: ollamaBaseURL)
        var body: [String: Any] = [
            "model": localModelName,
            "stream": true,
            "keep_alive": ollamaKeepAlive,
            "options": [
                "temperature": 0.25,
                "num_ctx": Self.sharedOllamaNumCtx
            ],
            "messages": [
                ["role": "system", "content": instructions],
                ["role": "user", "content": prompt]
            ]
        ]
        if supportsThinkParam {
            body["think"] = false
        }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (bytes, response) = try await URLSession.shared.bytes(for: req)
        try Task.checkCancellation()

        guard let http = response as? HTTPURLResponse else {
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "No HTTP response from Ollama."])
        }
        guard (200...299).contains(http.statusCode) else {
            var errData = Data()
            for try await b in bytes {
                errData.append(b)
                if errData.count > 1024 { break }
            }
            let text = String(data: errData, encoding: .utf8) ?? "HTTP \(http.statusCode)"
            throw NSError(domain: "QamusAI", code: 3, userInfo: [NSLocalizedDescriptionKey: "Ollama error (\(http.statusCode)): \(text.prefix(240))"])
        }

        var rawAccumulated = ""
        for try await line in bytes.lines {
            try Task.checkCancellation()
            guard let data = line.data(using: .utf8),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
            if let message = json["message"] as? [String: Any],
               let token = message["content"] as? String, !token.isEmpty {
                rawAccumulated += token
                self.outputText = stripThinkTags(rawAccumulated)
            }
            if (json["done"] as? Bool) == true { break }
        }
    }

    private func stripThinkTags(_ s: String) -> String {
        var text = s
        while let start = text.range(of: "<think>") {
            if let end = text.range(of: "</think>", range: start.upperBound..<text.endIndex) {
                text.removeSubrange(start.lowerBound..<end.upperBound)
            } else {
                text = String(text[..<start.lowerBound])
                break
            }
        }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

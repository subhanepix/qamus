import Foundation
import Observation

/// Cached semantic bridge explaining how a root + pattern (wazn) yields a derivative's concrete meaning.
struct DecodeBridge: Codable, Equatable, Sendable {
    let key: String
    let word: String
    let root: String
    let letters: String
    let patternWazn: String
    let bestSense: String
    let bridge: String
    let updatedAt: Double
}

/// Thread-safe persistence at `~/Library/Application Support/Qamus/decode-bridges.json`.
final class DecodeBridgeStore: @unchecked Sendable {
    static let shared = DecodeBridgeStore()

    static var fileURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        let dir = base.appendingPathComponent("Qamus", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("decode-bridges.json")
    }

    private let lock = NSLock()
    private let writeQueue = DispatchQueue(label: "com.alqamus.decodebridges", qos: .utility)
    private var entries: [String: DecodeBridge]

    private init() {
        if let data = try? Data(contentsOf: Self.fileURL),
           let decoded = try? JSONDecoder().decode([String: DecodeBridge].self, from: data) {
            self.entries = decoded
        } else {
            self.entries = [:]
        }
    }

    static func canonicalKey(root: String, patternId: String, word: String) -> String {
        let rk = ContextualWordAnalysis.bareArabicSkeleton(root.replacingOccurrences(of: " ", with: ""))
        let wk = ContextualWordAnalysis.bareArabicSkeleton(word.replacingOccurrences(of: " ", with: ""))
        let pk = patternId.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !rk.isEmpty, !wk.isEmpty else { return "" }
        return "\(rk)|\(pk)|\(wk)"
    }

    func bridge(for key: String) -> DecodeBridge? {
        let clean = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return nil }
        lock.lock()
        defer { lock.unlock() }
        return entries[clean]
    }

    func save(_ item: DecodeBridge) {
        let cleanKey = item.key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanKey.isEmpty,
              !item.bridge.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        lock.lock()
        entries[cleanKey] = item
        let snapshot = entries
        lock.unlock()

        writeQueue.async {
            let enc = JSONEncoder()
            enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            if let data = try? enc.encode(snapshot) {
                try? data.write(to: Self.fileURL, options: .atomic)
            }
        }
    }

    func bridgeJSON(for key: String) -> Data {
        guard let item = bridge(for: key),
              let data = try? JSONEncoder().encode(item) else {
            return Data("null".utf8)
        }
        return data
    }
}

/// Generates root + pattern semantic bridges in idle time via local Ollama + `ClassicalLexiconLoader`,
/// always yielding to interactive word clicks and caching results in `decode-bridges.json`.
@MainActor
@Observable
final class DecodeBridgeService {
    private struct PendingRequest {
        let key: String
        let word: String
        let root: String
        let letters: String
        let patternId: String
        let patternWazn: String
        let patternTendency: String
        let rootHint: String
        let entryDef: String
        let onReady: @MainActor (DecodeBridge) -> Void
    }

    private(set) var isGenerating = false
    private var activeTask: Task<Void, Never>?
    private var queued: [PendingRequest] = []
    private var inFlightKey: String?
    private var inFlightItem: PendingRequest?
    private var generation = 0
    private weak var engine: ScholarAIEngine?

    func yieldToWordAnalysis() {
        guard activeTask != nil else { return }
        if let item = inFlightItem { queued.insert(item, at: 0) }
        activeTask?.cancel()
        activeTask = nil
        inFlightItem = nil
        inFlightKey = nil
        isGenerating = false
        generation += 1
        if let ai = engine { pumpQueueIfIdle(ai: ai) }
    }

    func requestBridge(
        key rawKey: String,
        word: String,
        root: String,
        letters: String,
        patternId: String,
        patternWazn: String,
        patternTendency: String,
        rootHint: String,
        entryDef: String,
        ai: ScholarAIEngine,
        onReady: @MainActor @escaping (DecodeBridge) -> Void
    ) {
        let key = rawKey.isEmpty
            ? DecodeBridgeStore.canonicalKey(root: root, patternId: patternId, word: word)
            : rawKey
        guard !key.isEmpty, !word.isEmpty else { return }

        if let cached = DecodeBridgeStore.shared.bridge(for: key) {
            onReady(cached)
            return
        }

        guard ai.backendMode == .localOpenAI, ai.isOllamaEndpoint else { return }
        engine = ai

        if inFlightKey != key && !queued.contains(where: { $0.key == key }) {
            queued.append(PendingRequest(
                key: key,
                word: word,
                root: root,
                letters: letters,
                patternId: patternId,
                patternWazn: patternWazn,
                patternTendency: patternTendency,
                rootHint: rootHint,
                entryDef: entryDef,
                onReady: onReady
            ))
        }
        pumpQueueIfIdle(ai: ai)
    }

    private func pumpQueueIfIdle(ai: ScholarAIEngine) {
        guard activeTask == nil, !queued.isEmpty else { return }
        let next = queued.removeFirst()
        let baseURL = ai.ollamaBaseURL
        let model = ai.localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !model.isEmpty else { return }
        let sendThinkFalse = ai.supportsThinkParam

        inFlightKey = next.key
        inFlightItem = next
        generation += 1
        let gen = generation
        activeTask = Task { [weak self, weak ai] in
            defer {
                Task { @MainActor in
                    guard let self, self.generation == gen else { return }
                    self.activeTask = nil
                    self.inFlightKey = nil
                    self.inFlightItem = nil
                    self.isGenerating = false
                    if let ai, !self.queued.isEmpty {
                        self.pumpQueueIfIdle(ai: ai)
                    }
                }
            }

            try? await Task.sleep(nanoseconds: 500_000_000)
            for _ in 0..<60 {
                guard let ai, !Task.isCancelled else { return }
                if !ai.isGenerating && !ai.pageBriefService.isGeneratingBrief && !ai.rootEssenceService.isGenerating {
                    break
                }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
            guard let self, let ai, !Task.isCancelled, !ai.isGenerating else {
                await MainActor.run {
                    if let s = self, !Task.isCancelled, s.generation == gen {
                        s.queued.insert(next, at: 0)
                    }
                }
                return
            }

            if let cached = DecodeBridgeStore.shared.bridge(for: next.key) {
                next.onReady(cached)
                return
            }

            self.isGenerating = true
            let classical = await ai.classicalLexicon.lookup(roots: [next.letters], targetWord: next.word)
            guard !Task.isCancelled, !ai.isGenerating else {
                if !Task.isCancelled, self.generation == gen { self.queued.insert(next, at: 0) }
                return
            }

            if let parsed = await Self.fetchBridgeSummary(
                word: next.word,
                letters: next.letters,
                patternWazn: next.patternWazn,
                patternTendency: next.patternTendency,
                rootHint: next.rootHint,
                entryDef: next.entryDef,
                laneText: classical.laneText,
                arabicDictsText: classical.arabicDictsText,
                ollamaBaseURL: baseURL,
                model: model,
                sendThinkFalse: sendThinkFalse
            ), !Task.isCancelled {
                let item = DecodeBridge(
                    key: next.key,
                    word: next.word,
                    root: next.root,
                    letters: next.letters,
                    patternWazn: next.patternWazn,
                    bestSense: parsed.bestSense,
                    bridge: parsed.bridge,
                    updatedAt: Date().timeIntervalSince1970
                )
                DecodeBridgeStore.shared.save(item)
                next.onReady(item)
            }
        }
    }

    static func parseBridgeJSON(_ content: String) -> (bestSense: String, bridge: String)? {
        var cleaned = content.trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.hasPrefix("```") {
            if let firstNL = cleaned.firstIndex(of: "\n") {
                cleaned = String(cleaned[cleaned.index(after: firstNL)...])
            }
            if cleaned.hasSuffix("```") {
                cleaned = String(cleaned.dropLast(3))
            }
            cleaned = cleaned.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        guard let data = cleaned.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return nil
        }
        let bridge = (obj["bridge"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let bestSense = (obj["bestSense"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !bridge.isEmpty else { return nil }
        return (bestSense: bestSense, bridge: bridge)
    }

    private static func fetchBridgeSummary(
        word: String,
        letters: String,
        patternWazn: String,
        patternTendency: String,
        rootHint: String,
        entryDef: String,
        laneText: String,
        arabicDictsText: String,
        ollamaBaseURL: String,
        model: String,
        sendThinkFalse: Bool
    ) async -> (bestSense: String, bridge: String)? {
        guard let url = URL(string: "\(ollamaBaseURL)/api/chat") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 120

        var context: [String] = []
        if !rootHint.isEmpty { context.append("Root entry (\(letters)): \(String(rootHint.prefix(260)))") }
        if !entryDef.isEmpty { context.append("Word entry (\(word)): \(String(entryDef.prefix(360)))") }
        if !arabicDictsText.isEmpty { context.append("al-Mufradāt / Mukhtār:\n\(String(arabicDictsText.prefix(500)))") }
        if !laneText.isEmpty { context.append("Lane:\n\(String(laneText.prefix(500)))") }
        guard !context.isEmpty else { return nil }

        let prompt = """
        You are helping a student of classical Arabic understand the word "\(word)" (root: \(letters), pattern: \(patternWazn) — "\(patternTendency)").
        Respond ONLY with valid JSON: {"bestSense": "...", "bridge": "..."}.
        - "bestSense": the clearest concrete 2–5 word English gloss from the entry (never parrot just "place" or "tool" when a concrete sense like "landmark" or "desk" exists).
        - "bridge": 1–2 crisp sentences (max 45 words total) showing how the root idea + pattern tendency produce "\(word)" (or noting honestly if it shifted idiomatically), grounded strictly in these lexicons. No markdown, no bullets.

        \(context.joined(separator: "\n\n"))
        """

        ScholarAIEngine.recordOllamaModelUsed(model, baseURL: ollamaBaseURL)
        var payload: [String: Any] = [
            "model": model,
            "stream": false,
            "keep_alive": ScholarAIEngine.configuredOllamaKeepAlive,
            "format": "json",
            "options": [
                "temperature": 0,
                "num_ctx": ScholarAIEngine.sharedOllamaNumCtx,
                "num_predict": 160
            ],
            "messages": [
                ["role": "user", "content": prompt]
            ]
        ]
        if sendThinkFalse {
            payload["think"] = false
        }

        guard let httpBody = try? JSONSerialization.data(withJSONObject: payload) else { return nil }
        req.httpBody = httpBody

        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let message = json["message"] as? [String: Any],
                  let content = message["content"] as? String else {
                return nil
            }
            return parseBridgeJSON(content)
        } catch {
            return nil
        }
    }
}

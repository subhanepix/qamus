import Foundation
import Observation

/// Cached conceptual root essence (1–2 sentences unifying a root's derivatives from al-Mufradāt, Lane & Hans Wehr).
struct RootEssence: Codable, Equatable, Sendable {
    let root: String
    let letters: String
    let core: String
    let updatedAt: Double
}

/// Thread-safe persistence at `~/Library/Application Support/Qamus/root-essences.json`.
final class RootEssenceStore: @unchecked Sendable {
    static let shared = RootEssenceStore()

    static var fileURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        let dir = base.appendingPathComponent("Qamus", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("root-essences.json")
    }

    private let lock = NSLock()
    private let writeQueue = DispatchQueue(label: "com.alqamus.rootessences", qos: .utility)
    private var entries: [String: RootEssence]

    private init() {
        if let data = try? Data(contentsOf: Self.fileURL),
           let decoded = try? JSONDecoder().decode([String: RootEssence].self, from: data) {
            self.entries = decoded
        } else {
            self.entries = [:]
        }
    }

    static func canonicalKey(_ raw: String) -> String {
        ContextualWordAnalysis.bareArabicSkeleton(raw.replacingOccurrences(of: " ", with: ""))
    }

    func essence(for root: String) -> RootEssence? {
        let key = Self.canonicalKey(root)
        guard !key.isEmpty else { return nil }
        lock.lock()
        defer { lock.unlock() }
        return entries[key]
    }

    func save(_ item: RootEssence) {
        let key = Self.canonicalKey(item.root.isEmpty ? item.letters : item.root)
        guard !key.isEmpty, !item.core.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        lock.lock()
        entries[key] = item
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

    func essenceJSON(for root: String) -> Data {
        guard let item = essence(for: root),
              let data = try? JSONEncoder().encode(item) else {
            return Data("null".utf8)
        }
        return data
    }
}

/// Generates root essence summaries on idle time via local Ollama + `ClassicalLexiconLoader`,
/// always yielding to interactive word clicks and caching results forever in `root-essences.json`.
@MainActor
@Observable
final class RootEssenceService {
    private(set) var isGenerating = false
    private var activeTask: Task<Void, Never>?
    private var queued: [(root: String, letters: String, hwHint: String, onReady: @MainActor (RootEssence) -> Void)] = []
    private var inFlightKey: String?
    private var inFlightItem: (root: String, letters: String, hwHint: String, onReady: @MainActor (RootEssence) -> Void)?
    /// Bumped whenever a worker is started or abandoned, so a late-finishing old worker can't clear a newer one.
    private var generation = 0
    private weak var engine: ScholarAIEngine?

    /// A word click outranks root summaries: stop the one in progress (Ollama aborts a cancelled request at once),
    /// put it back at the front of the queue, and let a fresh worker wait until the word analysis is done.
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

    func requestEssence(
        root: String,
        letters: String,
        hwHint: String,
        ai: ScholarAIEngine,
        onReady: @MainActor @escaping (RootEssence) -> Void
    ) {
        let key = RootEssenceStore.canonicalKey(root.isEmpty ? letters : root)
        guard !key.isEmpty else { return }

        if let cached = RootEssenceStore.shared.essence(for: key) {
            onReady(cached)
            return
        }

        guard ai.backendMode == .localOpenAI, ai.isOllamaEndpoint else { return }
        engine = ai

        if inFlightKey != key && !queued.contains(where: { RootEssenceStore.canonicalKey($0.root) == key }) {
            queued.append((root: key, letters: letters, hwHint: hwHint, onReady: onReady))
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

        inFlightKey = next.root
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

            // Let a word click that is starting right now mark itself as generating first.
            try? await Task.sleep(nanoseconds: 400_000_000)
            // Wait politely if a word lookup or context detection is currently running.
            for _ in 0..<60 {
                guard let ai, !Task.isCancelled else { return }
                if !ai.isGenerating && !ai.pageBriefService.isGeneratingBrief { break }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
            guard let self, let ai, !Task.isCancelled, !ai.isGenerating else {
                // Put back to front if interrupted so it retries later
                // A cancelled worker was already re-queued by yieldToWordAnalysis(); only a timed-out one goes back here.
                await MainActor.run {
                    if let s = self, !Task.isCancelled, s.generation == gen {
                        s.queued.insert(next, at: 0)
                    }
                }
                return
            }

            if let cached = RootEssenceStore.shared.essence(for: next.root) {
                next.onReady(cached)
                return
            }

            self.isGenerating = true
            let classical = await ai.classicalLexicon.lookup(roots: [next.letters], targetWord: "")
            guard !Task.isCancelled, !ai.isGenerating else {
                if !Task.isCancelled, self.generation == gen { self.queued.insert(next, at: 0) }
                return
            }

            if let core = await Self.fetchCoreSummary(
                letters: next.letters,
                hwHint: next.hwHint,
                laneText: classical.laneText,
                arabicDictsText: classical.arabicDictsText,
                ollamaBaseURL: baseURL,
                model: model,
                sendThinkFalse: sendThinkFalse
            ), !Task.isCancelled {
                let item = RootEssence(
                    root: next.root,
                    letters: next.letters,
                    core: core,
                    updatedAt: Date().timeIntervalSince1970
                )
                RootEssenceStore.shared.save(item)
                next.onReady(item)
            }
        }
    }

    private static func fetchCoreSummary(
        letters: String,
        hwHint: String,
        laneText: String,
        arabicDictsText: String,
        ollamaBaseURL: String,
        model: String,
        sendThinkFalse: Bool
    ) async -> String? {
        guard let url = URL(string: "\(ollamaBaseURL)/api/chat") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // Background work: allow for Ollama reloading the 16 GB model after it was unloaded (~40 s on this Mac).
        req.timeoutInterval = 120

        var dictContext: [String] = []
        if !hwHint.isEmpty { dictContext.append("Hans Wehr: \(String(hwHint.prefix(350)))") }
        if !arabicDictsText.isEmpty { dictContext.append("al-Mufradāt / Mukhtār:\n\(String(arabicDictsText.prefix(700)))") }
        if !laneText.isEmpty { dictContext.append("Lane:\n\(String(laneText.prefix(700)))") }
        guard !dictContext.isEmpty else { return nil }

        let prompt = """
        Write 1–2 concise sentences explaining the core semantic essence (المعنى المحوري) uniting the Arabic root (\(letters)), grounded strictly in these lexicons.
        Show how the concrete physical image branches into its derived abstract/fiqh senses. No bullets, no preamble, plain English prose (max 50 words).

        \(dictContext.joined(separator: "\n\n"))
        """

        ScholarAIEngine.recordOllamaModelUsed(model, baseURL: ollamaBaseURL)
        var payload: [String: Any] = [
            "model": model,
            "stream": false,
            "keep_alive": ScholarAIEngine.configuredOllamaKeepAlive,
            "options": [
                "temperature": 0,
                "num_ctx": ScholarAIEngine.sharedOllamaNumCtx,
                "num_predict": 120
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
            let cleaned = content.trimmingCharacters(in: .whitespacesAndNewlines)
            return cleaned.isEmpty ? nil : cleaned
        } catch {
            return nil
        }
    }
}

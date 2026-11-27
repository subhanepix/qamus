import Foundation
import Observation

/// Lightweight, decoupled background service that summarizes a freshly opened Arabic page
/// into ~60–90 tokens of pure context (genre, topic, key idioms, and any word definitions
/// printed in the page's footnotes) — never brittle grammar/subject claims.
///
/// Runs completely outside `ScholarAIEngine.run` / `runID` after a 3.5s idle debounce and
/// yields whenever a word analysis is in flight so it can never cancel or queue-block word clicks.
@MainActor
@Observable
final class PageBriefService {
    private static let maxCachedBriefs = 40
    private var cache: [String: String] = [:]
    private var footnotesCache: [String: String] = [:]
    private var order: [String] = []
    private var activeTextId: String?
    private var debounceTask: Task<Void, Never>?
    private(set) var isGeneratingBrief = false

    func brief(for textId: String?) -> String? {
        guard let textId, !textId.isEmpty else { return nil }
        return cache[textId]
    }

    func activeBrief() -> String? {
        brief(for: activeTextId)
    }

    /// Returns deterministically extracted printed footnotes for the active page in 0 ms (no AI wait, zero hallucination).
    func activeFootnotes() -> String? {
        guard let activeTextId, !activeTextId.isEmpty else { return nil }
        return footnotesCache[activeTextId]
    }

    func clearCache() {
        debounceTask?.cancel()
        debounceTask = nil
        cache.removeAll()
        footnotesCache.removeAll()
        order.removeAll()
        isGeneratingBrief = false
    }

    func scheduleBrief(textId: String, body: String, ai: ScholarAIEngine) {
        activeTextId = textId
        debounceTask?.cancel()
        debounceTask = nil

        // Always extract printed footnotes deterministically in 0 ms so even the very first word click gets them!
        if footnotesCache[textId] == nil, let fns = Self.extractFootnotes(from: body) {
            footnotesCache[textId] = fns
        }

        let trimmed = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 120,
              cache[textId] == nil,
              ai.backendMode == .localOpenAI,
              ai.isOllamaEndpoint else {
            return
        }

        let baseURL = ai.ollamaBaseURL
        let model = ai.localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !model.isEmpty else { return }
        let sendThinkFalse = ai.supportsThinkParam

        debounceTask = Task { [weak self, weak ai] in
            // 3.5s idle debounce so opening a page and immediately clicking a word never contends on Ollama.
            try? await Task.sleep(nanoseconds: 3_500_000_000)
            guard !Task.isCancelled, let self, let ai else { return }

            // Politely wait if a word analysis is currently in flight (up to ~18s).
            for _ in 0..<15 {
                if !ai.isGenerating { break }
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                guard !Task.isCancelled else { return }
            }
            guard !Task.isCancelled, self.activeTextId == textId, !ai.isGenerating, self.cache[textId] == nil else {
                return
            }

            self.isGeneratingBrief = true
            defer { self.isGeneratingBrief = false }

            if let summary = await Self.fetchBrief(
                body: String(trimmed.prefix(3200)),
                ollamaBaseURL: baseURL,
                model: model,
                sendThinkFalse: sendThinkFalse
            ), !Task.isCancelled {
                self.store(summary, for: textId)
            }
        }
    }

    private func store(_ brief: String, for textId: String) {
        cache[textId] = brief
        if let idx = order.firstIndex(of: textId) { order.remove(at: idx) }
        order.append(textId)
        while order.count > Self.maxCachedBriefs {
            let evicted = order.removeFirst()
            cache.removeValue(forKey: evicted)
            footnotesCache.removeValue(forKey: evicted)
        }
    }

    /// Deterministically extracts printed footnotes (e.g. `(١) ... (٦) القلبة: الألم والعلّة`) from a page
    /// in 0 ms with zero hallucination, either below a horizontal divider or as trailing numbered lines.
    static func extractFootnotes(from body: String) -> String? {
        let lines = body
            .components(separatedBy: .newlines)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        guard lines.count >= 2 else { return nil }

        // 1. Everything below an explicit horizontal divider (`---`, `___`, `───`)
        if let divIdx = lines.firstIndex(where: { $0.range(of: "^[-_─━═=]{3,}$", options: .regularExpression) != nil }),
           divIdx + 1 < lines.count {
            let tail = lines[(divIdx + 1)...].filter {
                $0.range(of: "^[0-9\\u0660-\\u0669]{1,4}$", options: .regularExpression) == nil
            }
            let joined = tail.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if !joined.isEmpty { return String(joined.prefix(750)) }
        }

        // 2. Trailing numbered footnote lines starting with `(١)` / `(1)` / `[١]` / `١-`
        let fnLinePattern = "^(?:\\([0-9\\u0660-\\u0669]{1,2}\\)|\\[[0-9\\u0660-\\u0669]{1,2}\\]|[0-9\\u0660-\\u0669]{1,2}\\s*[-–.)])\\s+"
        if let firstFn = lines.firstIndex(where: {
            $0.range(of: fnLinePattern, options: .regularExpression) != nil
        }), firstFn > 0 {
            let tail = lines[firstFn...].filter {
                $0.range(of: "^[0-9\\u0660-\\u0669]{1,4}$", options: .regularExpression) == nil
            }
            let joined = tail.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if joined.count >= 8 { return String(joined.prefix(750)) }
        }
        return nil
    }

    private static func fetchBrief(
        body: String,
        ollamaBaseURL: String,
        model: String,
        sendThinkFalse: Bool
    ) async -> String? {
        guard let url = URL(string: "\(ollamaBaseURL)/api/chat") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 30

        let prompt = """
        Summarize the context of this Arabic page in 3 ultra-short English bullet points (max 70 words total) to assist word-by-word lookup:
        1. Genre & topic (e.g., classical theology, hadith narrative, poetry, jurisprudence).
        2. Any notable classical idioms or metaphors on the page.
        3. Any word definitions or manuscript glosses explicitly printed in footnotes on this page (copy the exact Arabic word = English meaning if present; write "None" if no lexical footnotes).

        STRICT RULES:
        - Do NOT make grammatical claims about verb voice, subjects, or i'rab.
        - Output ONLY the 3 concise bullets, zero preamble.

        Page text:
        \(body)
        """

        var payload: [String: Any] = [
            "model": model,
            "stream": false,
            "keep_alive": "30m",
            "options": [
                "temperature": 0.1,
                "num_ctx": ScholarAIEngine.sharedOllamaNumCtx,
                "num_predict": 150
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

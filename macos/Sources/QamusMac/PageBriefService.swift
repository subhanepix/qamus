import Foundation
import Observation

/// Structured, persisted reading context for an open text or book page.
/// Identifies the classical work, genre/discipline, narrow passage topic, and up to 6 key technical terms
/// so word-by-word lookups reflect technical fiqh/hadith/tafsir senses on the very first click.
struct ReadingContext: Codable, Equatable, Sendable {
    struct Term: Codable, Equatable, Sendable {
        let ar: String
        let en: String

        init(ar: String, en: String) {
            self.ar = ar.trimmingCharacters(in: .whitespacesAndNewlines)
            self.en = en.trimmingCharacters(in: .whitespacesAndNewlines)
        }
    }

    static let allowedGenres: [String] = [
        "fiqh-ḥanafī",
        "fiqh",
        "hadith",
        "tafsir",
        "ʿaqīda",
        "sīra",
        "naḥw-ṣarf",
        "adab-poetry",
        "other"
    ]

    var work: String
    var genre: String
    var topic: String
    var terms: [Term]
    var userEdited: Bool

    init(
        work: String = "",
        genre: String = "other",
        topic: String = "",
        terms: [Term] = [],
        userEdited: Bool = false
    ) {
        self.work = work.trimmingCharacters(in: .whitespacesAndNewlines)
        self.genre = Self.normalizeGenre(genre)
        self.topic = topic.trimmingCharacters(in: .whitespacesAndNewlines)
        self.terms = Array(terms.prefix(6)).filter { !$0.ar.isEmpty && !$0.en.isEmpty }
        self.userEdited = userEdited
    }

    enum CodingKeys: String, CodingKey {
        case work, genre, topic, terms, userEdited
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let w = (try? c.decodeIfPresent(String.self, forKey: .work)) ?? ""
        let g = (try? c.decodeIfPresent(String.self, forKey: .genre)) ?? "other"
        let t = (try? c.decodeIfPresent(String.self, forKey: .topic)) ?? ""
        let ts = (try? c.decodeIfPresent([Term].self, forKey: .terms)) ?? []
        let u = (try? c.decodeIfPresent(Bool.self, forKey: .userEdited)) ?? false
        self.init(work: w, genre: g, topic: t, terms: ts, userEdited: u)
    }

    static func normalizeGenre(_ raw: String) -> String {
        let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        switch cleaned {
        case "fiqh-ḥanafī", "fiqh-hanafi", "hanafi", "ḥanafī", "hanafi fiqh", "ḥanafī fiqh":
            return "fiqh-ḥanafī"
        case "fiqh", "jurisprudence":
            return "fiqh"
        case "hadith", "ḥadīth":
            return "hadith"
        case "tafsir", "tafsīr":
            return "tafsir"
        case "ʿaqīda", "aqida", "ʿaqīdah", "aqidah", "creed", "theology":
            return "ʿaqīda"
        case "sīra", "sira", "sīrah", "sirah":
            return "sīra"
        case "naḥw-ṣarf", "nahw-sarf", "grammar", "morphology":
            return "naḥw-ṣarf"
        case "adab-poetry", "adab", "poetry", "literature":
            return "adab-poetry"
        default:
            return allowedGenres.first(where: { $0.lowercased() == cleaned }) ?? "other"
        }
    }

    /// Compact (~30–60 tokens) reading-context header injected into word-in-context prompts.
    var promptBlock: String {
        var header: [String] = []
        if !work.isEmpty { header.append("Work: \(work)") }
        if !genre.isEmpty && genre != "other" { header.append("Genre: \(genre)") }
        if !topic.isEmpty { header.append("Topic: \(topic)") }

        var lines: [String] = []
        if !header.isEmpty {
            lines.append(header.joined(separator: " | "))
        }
        if !terms.isEmpty {
            let pairs = terms.prefix(6).map { "\($0.ar) = \($0.en)" }
            lines.append("Key terms: \(pairs.joined(separator: "; "))")
        }
        return lines.joined(separator: "\n")
    }

    var isMeaningful: Bool {
        !work.isEmpty || (genre != "other" && !genre.isEmpty) || !topic.isEmpty || !terms.isEmpty
    }
}

/// Thread-safe persistence backing `~/Library/Application Support/Qamus/contexts.json`
/// so both the `@MainActor` engine and background `LocalWebServer` HTTP requests share the same instant store.
final class ReadingContextStore: @unchecked Sendable {
    private struct DiskStore: Codable {
        var contexts: [String: ReadingContext] = [:]
        var bookMeta: [String: BookMeta] = [:]
    }

    struct BookMeta: Codable, Equatable {
        var work: String
        var genre: String
        var userEdited: Bool = false
    }

    static let shared = ReadingContextStore()

    static var contextsFileURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Library/Application Support")
        let dir = base.appendingPathComponent("Qamus", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("contexts.json")
    }

    private let lock = NSLock()
    private let writeQueue = DispatchQueue(label: "com.alqamus.contexts", qos: .utility)
    private var store: DiskStore

    private init() {
        if let data = try? Data(contentsOf: Self.contextsFileURL),
           let decoded = try? JSONDecoder().decode(DiskStore.self, from: data) {
            self.store = decoded
        } else {
            self.store = DiskStore()
        }
    }

    func context(for id: String) -> ReadingContext? {
        guard !id.isEmpty else { return nil }
        lock.lock()
        defer { lock.unlock() }
        if let exact = store.contexts[id] {
            return exact
        }
        if let bookId = Self.bookId(from: id), let meta = store.bookMeta[bookId] {
            return ReadingContext(work: meta.work, genre: meta.genre, topic: "", terms: [], userEdited: false)
        }
        return nil
    }

    func hasExactContext(for id: String) -> Bool {
        guard !id.isEmpty else { return false }
        lock.lock()
        defer { lock.unlock() }
        return store.contexts[id] != nil
    }

    func bookMeta(for textId: String) -> BookMeta? {
        guard let bookId = Self.bookId(from: textId) else { return nil }
        lock.lock()
        defer { lock.unlock() }
        return store.bookMeta[bookId]
    }

    /// Saves a context (auto-detected or user-edited). User edits are never overwritten by auto-detection.
    /// Returns the final stored `ReadingContext` (respecting inheritance / userEdited protection).
    @discardableResult
    func save(_ incoming: ReadingContext, for id: String) -> ReadingContext {
        guard !id.isEmpty else { return incoming }
        lock.lock()
        var merged = incoming
        if let existing = store.contexts[id], existing.userEdited && !incoming.userEdited {
            let out = existing
            lock.unlock()
            return out
        }
        if let bookId = Self.bookId(from: id) {
            if let existingMeta = store.bookMeta[bookId] {
                // Auto-detection inherits work/genre from earlier pages of the same book unless user-edited.
                if !incoming.userEdited {
                    if !existingMeta.work.isEmpty && (existingMeta.userEdited || merged.work.isEmpty) {
                        merged.work = existingMeta.work
                    }
                    if existingMeta.genre != "other" && (existingMeta.userEdited || merged.genre == "other") {
                        merged.genre = existingMeta.genre
                    }
                }
            }
            if !merged.work.isEmpty || merged.genre != "other" {
                let prev = store.bookMeta[bookId]
                if prev == nil || merged.userEdited || !prev!.userEdited {
                    store.bookMeta[bookId] = BookMeta(
                        work: merged.work.isEmpty ? (prev?.work ?? "") : merged.work,
                        genre: merged.genre == "other" ? (prev?.genre ?? "other") : merged.genre,
                        userEdited: merged.userEdited || (prev?.userEdited ?? false)
                    )
                }
            }
        }
        store.contexts[id] = merged
        let snapshot = store
        lock.unlock()

        writeQueue.async {
            let enc = JSONEncoder()
            enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            if let data = try? enc.encode(snapshot) {
                try? data.write(to: Self.contextsFileURL, options: .atomic)
            }
        }
        return merged
    }

    func contextJSON(for id: String) -> Data {
        guard let ctx = context(for: id),
              let data = try? JSONEncoder().encode(ctx) else {
            return Data("null".utf8)
        }
        return data
    }

    /// Clears only non-user-edited cached contexts (e.g. if the user explicitly clicks Clear AI Cache).
    func clearAutoContexts() {
        lock.lock()
        store.contexts = store.contexts.filter { $0.value.userEdited }
        store.bookMeta = store.bookMeta.filter { $0.value.userEdited }
        let snapshot = store
        lock.unlock()
        writeQueue.async {
            let enc = JSONEncoder()
            enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            if let data = try? enc.encode(snapshot) {
                try? data.write(to: Self.contextsFileURL, options: .atomic)
            }
        }
    }

    static func bookId(from textId: String) -> String? {
        guard textId.hasPrefix("book:") else { return nil }
        let parts = textId.split(separator: ":", omittingEmptySubsequences: false)
        // Format: "book:<bookId>:<page>"
        guard parts.count >= 3 else { return nil }
        let id = parts[1..<(parts.count - 1)].joined(separator: ":")
        return id.isEmpty ? nil : id
    }
}

/// Persisted, editable reading context service that runs as soon as a page opens (after a short 600 ms
/// settle window, immediately yielding if the user clicks a word) and stores work/genre/topic/terms per page.
@MainActor
@Observable
final class ReadingContextService {
    private var footnotesCache: [String: String] = [:]
    private var activeTextId: String?
    private var debounceTask: Task<Void, Never>?
    private(set) var isGeneratingBrief = false
    private var lastRequest: (textId: String, body: String)?
    private weak var engine: ScholarAIEngine?

    /// Fired whenever a page's context is newly detected or manually edited by the user,
    /// so `ScholarAIEngine` can invalidate stale clauses and `ContentView` can update the Desk bar.
    @ObservationIgnored var onContextUpdated: ((String, ReadingContext) -> Void)?

    func context(for textId: String?) -> ReadingContext? {
        guard let textId, !textId.isEmpty else { return nil }
        return ReadingContextStore.shared.context(for: textId)
    }

    func activeContext() -> ReadingContext? {
        context(for: activeTextId)
    }

    func brief(for textId: String?) -> String? {
        let block = context(for: textId)?.promptBlock ?? ""
        return block.isEmpty ? nil : block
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
        footnotesCache.removeAll()
        ReadingContextStore.shared.clearAutoContexts()
        isGeneratingBrief = false
    }

    /// Stores a manual user edit from the Desk's inline "Reading:" editor; never overwritten by auto-detection.
    func setUserContext(textId: String, work: String, genre: String, topic: String, terms: [ReadingContext.Term] = []) {
        guard !textId.isEmpty else { return }
        if activeTextId == textId {
            debounceTask?.cancel()
            debounceTask = nil
            isGeneratingBrief = false
        }
        let existingTerms = ReadingContextStore.shared.context(for: textId)?.terms ?? []
        let ctx = ReadingContext(
            work: work,
            genre: genre,
            topic: topic,
            terms: terms.isEmpty ? existingTerms : terms,
            userEdited: true
        )
        let saved = ReadingContextStore.shared.save(ctx, for: textId)
        onContextUpdated?(textId, saved)
    }

    /// A word click outranks page-context detection: Ollama runs one request at a time here, so an in-flight
    /// context request is cancelled cleanly and re-scheduled for the next idle window.
    func yieldToWordAnalysis() {
        guard isGeneratingBrief, let req = lastRequest, let ai = engine else { return }
        debounceTask?.cancel()
        debounceTask = nil
        isGeneratingBrief = false
        scheduleBrief(textId: req.textId, body: req.body, ai: ai)
    }

    func scheduleBrief(textId: String, body: String, ai: ScholarAIEngine) {
        activeTextId = textId
        lastRequest = (textId, body)
        engine = ai
        debounceTask?.cancel()
        debounceTask = nil

        // Always extract printed footnotes deterministically in 0 ms so even the very first word click gets them!
        if footnotesCache[textId] == nil, let fns = Self.extractFootnotes(from: body) {
            footnotesCache[textId] = fns
        }

        // If this exact text/page already has a saved context (including user edits), push it immediately and stop.
        if ReadingContextStore.shared.hasExactContext(for: textId),
           let saved = ReadingContextStore.shared.context(for: textId) {
            onContextUpdated?(textId, saved)
            return
        }

        // If this is a subsequent page of an existing book, push inherited work/genre immediately while detecting topic/terms.
        let inherited = ReadingContextStore.shared.bookMeta(for: textId)
        if let inherited, (!inherited.work.isEmpty || inherited.genre != "other") {
            let prelim = ReadingContext(work: inherited.work, genre: inherited.genre, topic: "", terms: [], userEdited: false)
            onContextUpdated?(textId, prelim)
        }

        let trimmed = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 35,
              ai.backendMode == .localOpenAI,
              ai.isOllamaEndpoint else {
            return
        }

        let baseURL = ai.ollamaBaseURL
        let model = ai.localModelName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !model.isEmpty else { return }
        let sendThinkFalse = ai.supportsThinkParam

        debounceTask = Task { [weak self, weak ai] in
            // Short 600 ms settle window so opening a page populates ReadingContext fast while still yielding on instant clicks.
            try? await Task.sleep(nanoseconds: 600_000_000)
            guard !Task.isCancelled, let self, let ai else { return }

            // Politely wait if a word analysis is currently in flight (up to ~18s).
            for _ in 0..<15 {
                if !ai.isGenerating { break }
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                guard !Task.isCancelled else { return }
            }
            guard !Task.isCancelled,
                  self.activeTextId == textId,
                  !ai.isGenerating,
                  !ReadingContextStore.shared.hasExactContext(for: textId) else {
                return
            }

            self.isGeneratingBrief = true
            defer { if !Task.isCancelled { self.isGeneratingBrief = false } }

            if let detected = await Self.fetchContext(
                body: String(trimmed.prefix(2800)),
                ollamaBaseURL: baseURL,
                model: model,
                sendThinkFalse: sendThinkFalse,
                inheritedWork: inherited?.work,
                inheritedGenre: inherited?.genre
            ), !Task.isCancelled {
                let stored = ReadingContextStore.shared.save(detected, for: textId)
                self.onContextUpdated?(textId, stored)
            }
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

    static func fetchContext(
        body: String,
        ollamaBaseURL: String,
        model: String,
        sendThinkFalse: Bool,
        inheritedWork: String? = nil,
        inheritedGenre: String? = nil
    ) async -> ReadingContext? {
        guard let url = URL(string: "\(ollamaBaseURL)/api/chat") else { return nil }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // Background work: allow for Ollama reloading the 16 GB model after it was unloaded (~40 s on this Mac).
        req.timeoutInterval = 120

        let knownBookHint: String
        if let w = inheritedWork, !w.isEmpty || (inheritedGenre != nil && inheritedGenre != "other") {
            knownBookHint = "\nKnown book context (keep unless obviously wrong): work=\"\(w)\", genre=\"\(inheritedGenre ?? "other")\"."
        } else {
            knownBookHint = ""
        }

        let allowedList = ReadingContext.allowedGenres.joined(separator: " | ")
        let prompt = """
        Identify the classical/modern Arabic reading context of this passage and extract up to 6 key technical terms or idiomatic verb+preposition phrases.
        Allowed `genre` values ONLY: \(allowedList)\(knownBookHint)

        Return ONLY a single valid JSON object (no markdown fences, no commentary):
        {"work":string,"genre":string,"topic":string,"terms":[{"ar":string,"en":string}]}

        Rules:
        - `work`: title if clearly recognizable (e.g. "Mukhtaṣar al-Qudūrī"), else "".
        - `genre`: exact match from the allowed list above.
        - `topic`: crisp 3–8 word English topic (e.g. "rulings on wiping over leather socks").
        - `terms`: max 6 discipline-specific terms or verb+preposition phrases from the text (`ar` -> concise technical English meaning, e.g. مسح على الخفين -> "wiping over leather socks").
        - In fiqh, hadith or tafsir pages give each term its TECHNICAL sense in that discipline (the ritual act, ruling or legal status it names), never the everyday gloss: e.g. ركع -> "performs the rukūʿ (bowing of prayer)", not "bends"; أفطر -> "breaks the fast", not "had breakfast".
        - Prefer a whole fixed phrase (a verb with its subject, object or preposition) over a single word when the phrase has a technical meaning its words don't give literally: e.g. قامت الصلاة -> "the iqāma is called (the congregation stands for prayer)", not "the prayer stood". Gloss such a phrase as the technical case it names in that discipline (what happens and its legal status, e.g. voluntary or involuntary, valid or void), never word for word.

        Page text:
        \(body)
        """

        ScholarAIEngine.recordOllamaModelUsed(model, baseURL: ollamaBaseURL)
        var payload: [String: Any] = [
            "model": model,
            "stream": false,
            "keep_alive": ScholarAIEngine.configuredOllamaKeepAlive,
            "options": [
                "temperature": 0,
                "num_ctx": ScholarAIEngine.sharedOllamaNumCtx,
                "num_predict": 200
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
            return parseContextJSON(from: content, inheritedWork: inheritedWork, inheritedGenre: inheritedGenre)
        } catch {
            return nil
        }
    }

    static func parseContextJSON(from raw: String, inheritedWork: String? = nil, inheritedGenre: String? = nil) -> ReadingContext? {
        var cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.hasPrefix("```") {
            if let nl = cleaned.firstIndex(of: "\n") {
                cleaned = String(cleaned[cleaned.index(after: nl)...])
            }
            if let endFence = cleaned.range(of: "```", options: .backwards) {
                cleaned = String(cleaned[..<endFence.lowerBound])
            }
            cleaned = cleaned.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        guard let start = cleaned.firstIndex(of: "{"),
              let end = cleaned.lastIndex(of: "}") else { return nil }
        let slice = String(cleaned[start...end])
        guard let data = slice.data(using: .utf8),
              var decoded = try? JSONDecoder().decode(ReadingContext.self, from: data) else {
            return nil
        }
        if decoded.work.isEmpty, let w = inheritedWork, !w.isEmpty { decoded.work = w }
        if decoded.genre == "other", let g = inheritedGenre, !g.isEmpty { decoded.genre = ReadingContext.normalizeGenre(g) }
        return decoded
    }
}

typealias PageBriefService = ReadingContextService

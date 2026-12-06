import Foundation

/// Timing fields Ollama returns on every non-streamed `/api/chat` response (nanoseconds -> ms).
struct OllamaTimings: Sendable {
    var promptTokens: Int?
    var outputTokens: Int?
    var loadMs: Int?
    var prefillMs: Int?
    var decodeMs: Int?
    var doneReason: String?
    var formatFallback = false

    init(_ json: [String: Any]) {
        func ms(_ key: String) -> Int? { (json[key] as? NSNumber).map { Int($0.doubleValue / 1_000_000) } }
        promptTokens = (json["prompt_eval_count"] as? NSNumber)?.intValue
        outputTokens = (json["eval_count"] as? NSNumber)?.intValue
        loadMs = ms("load_duration")
        prefillMs = ms("prompt_eval_duration")
        decodeMs = ms("eval_duration")
        doneReason = json["done_reason"] as? String
    }
}

/// A line's clause translation and vocalized clause, generated once and reused for every word in that line.
/// A follow-up that added the vocalized line to an analysis already on screen (compared by id only).
struct LineVocalizationDelivery: Equatable {
    let id = UUID()
    let word: String
    let analysis: ContextualWordAnalysis
    static func == (a: Self, b: Self) -> Bool { a.id == b.id }
}

struct ClauseContext: Sendable {
    let translation: String
    let vocalized: String?
}

/// One word-in-context analysis: where the time went and how big the prompt was.
struct HarnessStats: Codable, Sendable {
    var at = Date()
    var word: String
    var model: String
    var prepMs = 0              // Buckwalter + CAMeL + classical lexicons + prompt assembly
    var llmMs = 0               // wall time of the model call
    var totalMs = 0
    var promptChars = 0
    var buckwalterParses = 0
    var camelUsed = false
    var clauseReused = false     // the line's translation came from an earlier word in the same line
    var promptTokens: Int?
    var outputTokens: Int?
    var loadMs: Int?            // > 0 means Ollama (re)loaded the model for this request
    var prefillMs: Int?
    var decodeMs: Int?
    var doneReason: String?     // "length" means the JSON was cut off by num_predict
    var error: String?

    init(word: String, model: String) {
        self.word = word
        self.model = model
    }

    mutating func apply(_ t: OllamaTimings?) {
        guard let t else { return }
        promptTokens = t.promptTokens
        outputTokens = t.outputTokens
        loadMs = t.loadMs
        prefillMs = t.prefillMs
        decodeMs = t.decodeMs
        doneReason = t.doneReason
    }
}

/// Append-only JSON-lines log at ~/Library/Logs/Qamus/harness.jsonl (rotated at 1 MB) so the speed and
/// prompt size of real clicks can be checked without a debugger.
enum HarnessLog {
    private static let queue = DispatchQueue(label: "com.alqamus.harnesslog", qos: .utility)

    static var fileURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Logs/Qamus/harness.jsonl")
    }

    static func append(_ stats: HarnessStats) {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        guard var line = try? enc.encode(stats) else { return }
        line.append(0x0A)
        let url = fileURL
        queue.async {
            let fm = FileManager.default
            try? fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            if let size = (try? fm.attributesOfItem(atPath: url.path))?[.size] as? NSNumber, size.intValue > 1_000_000 {
                let old = url.deletingPathExtension().appendingPathExtension("1.jsonl")
                try? fm.removeItem(at: old)
                try? fm.moveItem(at: url, to: old)
            }
            if let h = try? FileHandle(forWritingTo: url) {
                h.seekToEndOfFile()
                h.write(line)
                try? h.close()
            } else {
                try? line.write(to: url)
            }
        }
    }
}

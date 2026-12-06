// Qamus harness eval: runs the Mac app's real word-in-context pipeline (ScholarAIEngine.analyzeWord:
// Buckwalter + optional CAMeL + classical lexicons -> prompt -> Ollama -> deterministic cross-checks)
// over macos/eval/cases.json, then reports accuracy, latency and prompt size per case.
// Build & run: sh macos/eval/run-eval.sh   (needs Ollama running; touches no user data)
import Foundation

/// Records when the streamed card first shows text (any field) and when its meaning line starts, as the app's Desk
/// renders `showPartialAnalysis` while the reply streams.
final class StreamClock: @unchecked Sendable {
    let start = ContinuousClock.now
    var firstMs: Int?
    var meaningMs: Int?
    func ms() -> Int { let d = (ContinuousClock.now - start).components; return Int(d.seconds * 1000 + d.attoseconds / 1_000_000_000_000_000) }
}
nonisolated(unsafe) var streamFirst: [Int] = []
nonisolated(unsafe) var streamMeaning: [Int] = []

@main
struct EvalMain {
    struct Expect: Decodable {
        let pos: String?; let voice: String?; let tense: String?; let roots: [String]?; let vocalized: String?
        let meaningMatches: String?; let note: String?
    }
    struct Case: Decodable { let id: String; let word: String; let passage: String?; let sentence: String; let expect: Expect; let why: String? }
    struct Suite: Decodable { let passages: [String: String]; let cases: [Case] }

    struct Row: Encodable {
        let id: String
        let word: String
        let pass: Bool
        let failures: [String]
        let vocalized: String
        let pos: String
        let arabicTag: String
        let root: String
        let meaning: String
        let contextNote: String?
        let syntaxRole: String
        let note: String?
        // Everything else the card shows, so a speed change can be checked for lost information.
        var clauseTranslation: String = ""
        var diacritizedLine: String? = nil
        var actingOnIt: [ContextualWordAnalysis.ModifierItem] = []
        var arguments: [ContextualWordAnalysis.GrammarArgument] = []
        /// Wall time of the line-vocalization follow-up (after the card), when one was needed.
        var lineVocalMs: Int? = nil
        let stats: HarnessStats?
        let error: String?
    }

    @MainActor
    static func main() async {
        var args = Array(CommandLine.arguments.dropFirst())
        if args.first == "--selftest" { exit(SelfTest.run() ? 0 : 1) }
        func flag(_ name: String) -> Bool { if let i = args.firstIndex(of: name) { args.remove(at: i); return true }; return false }
        func opt(_ name: String) -> String? {
            guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
            let v = args[i + 1]; args.removeSubrange(i...(i + 1)); return v
        }
        let useCamel = flag("--camel")
        let noContext = flag("--no-context")   // skip reading-context detection (A/B its effect)
        let model = opt("--model")
        let only = opt("--only")
        let outPath = opt("--out")
        let dumpDir = opt("--dump-prompts")
        guard args.count >= 3 else {
            print("usage: qeval <webRoot> <cases.json> <lookups.json> [--model m] [--camel] [--only id,id] [--out results.json]")
            exit(2)
        }
        let webRoot = URL(fileURLWithPath: args[0])
        let suite = try! JSONDecoder().decode(Suite.self, from: Data(contentsOf: URL(fileURLWithPath: args[1])))
        let lookups = (try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: args[2])))) as! [String: Any]

        let ai = ScholarAIEngine()
        ai.backendMode = .localOpenAI
        ai.localEndpoint = "http://127.0.0.1:11434/api/chat"
        ai.localModelName = model ?? "gemma4:26b"   // explicit: the setter persists, so never inherit a previous run's model
        ai.camelClient.isEnabled = useCamel
        await ai.morphAnalyzer.load(from: webRoot)
        await ai.classicalLexicon.configure(webRootURL: webRoot)
        if useCamel {
            for _ in 0..<120 where !ai.camelClient.isReady {
                try? await Task.sleep(nanoseconds: 500_000_000)
            }
            print("CAMeL: \(ai.camelClient.statusLabel)")
        }
        print("Model: \(ai.activeModelLabel) · CAMeL \(useCamel ? "on" : "off") · \(suite.cases.count) cases\n")

        var currentId = ""
        if let dumpDir {
            try? FileManager.default.createDirectory(atPath: dumpDir, withIntermediateDirectories: true)
            ai.promptObserver = { sys, prompt in
                try? "SYSTEM:\n\(sys)\n\nUSER:\n\(prompt)".write(toFile: "\(dumpDir)/\(currentId).txt", atomically: true, encoding: .utf8)
            }
            ai.rawExchangeObserver = { sys, raw in
                try? "SYSTEM:\n\(sys)\n\nREPLY:\n\(raw)".write(toFile: "\(dumpDir)/\(currentId).reply.txt", atomically: true, encoding: .utf8)
            }
        }
        let wanted = only.map { Set($0.split(separator: ",").map(String.init)) }
        var passageContexts: [String: ReadingContext] = [:]
        // Every passage gets a detected reading context, as every page does in the app.
        let neededCtxPassages = noContext ? Set<String>() : Set(suite.cases.filter { wanted?.contains($0.id) ?? true }.compactMap(\.passage))
        for pid in neededCtxPassages.sorted() {
            if let text = suite.passages[pid],
               let detected = await ReadingContextService.fetchContext(
                   body: text,
                   ollamaBaseURL: "http://127.0.0.1:11434",
                   model: ai.localModelName,
                   sendThinkFalse: ai.supportsThinkParam
               ) {
                passageContexts[pid] = detected
                if let data = try? JSONEncoder().encode(detected), let json = String(data: data, encoding: .utf8) {
                    print("Detected readingContext[\(pid)]: \(json)")
                }
            }
        }
        // As the app's launch pre-warm does: seed Ollama's prefix cache with the word-analysis system message.
        if !flag("--no-seed"), let url = URL(string: "http://127.0.0.1:11434/api/chat") {
            await ScholarAIEngine.seedPromptCache(url: url, model: ai.localModelName,
                                                  system: ScholarPrompts.ollamaSystemInstructions(),
                                                  sendThinkFalse: ai.supportsThinkParam)
        }
        var rows: [Row] = []
        for c in suite.cases where wanted?.contains(c.id) ?? true {
            currentId = c.id
            let lookup = lookups[c.id] as? [String: Any] ?? [:]
            var snap = QamusWebView.Coordinator.snapshot(fromDesk: lookup)
            let surrounding = c.passage.flatMap { suite.passages[$0] } ?? c.sentence
            snap.deskContextSurrounding = surrounding
            let rCtx = c.passage.flatMap { passageContexts[$0] }
            do {
                let sc = StreamClock()
                let (card, stats) = try await ai.analyzeWord(
                    word: c.word, line: c.sentence, surrounding: surrounding, snapshot: snap, readingContextOverride: rCtx,
                    onPartial: { p in
                        if sc.firstMs == nil, !((p.clauseTranslation ?? "").isEmpty && (p.meaningHere ?? "").isEmpty) { sc.firstMs = sc.ms() }
                        if sc.meaningMs == nil, !(p.meaningHere ?? "").isEmpty { sc.meaningMs = sc.ms() }
                    }
                )
                if let f = sc.firstMs { streamFirst.append(f) }
                if let f = sc.meaningMs { streamMeaning.append(f) }
                // As in the app: the vocalized line follows the card in its own request.
                var a = card
                var lineVocalMs: Int? = nil
                if ai.needsLineVocalization(card) {
                    let t = ContinuousClock.now
                    if let (merged, _) = try? await ai.completeLineVocalization(
                        analysis: card, word: c.word, line: c.sentence, surrounding: surrounding, readingContextOverride: rCtx
                    ) { a = merged }
                    let d = (ContinuousClock.now - t).components
                    lineVocalMs = Int(d.seconds * 1000 + d.attoseconds / 1_000_000_000_000_000)
                }
                let failures = grade(a, c.expect)
                rows.append(Row(id: c.id, word: c.word, pass: failures.isEmpty, failures: failures, vocalized: a.vocalized,
                                pos: a.partOfSpeech, arabicTag: a.arabicTag, root: a.root ?? "", meaning: a.meaningHere,
                                contextNote: a.contextNote, syntaxRole: a.syntaxRole, note: a.ambiguityNote,
                                clauseTranslation: a.clauseTranslation, diacritizedLine: a.diacritizedLine,
                                actingOnIt: a.actingOnIt, arguments: a.arguments, lineVocalMs: lineVocalMs, stats: stats, error: nil))
            } catch {
                rows.append(Row(id: c.id, word: c.word, pass: false, failures: ["error"], vocalized: "", pos: "", arabicTag: "",
                                root: "", meaning: "", contextNote: nil, syntaxRole: "", note: nil, stats: nil, error: error.localizedDescription))
            }
            let r = rows.last!
            let s = r.stats
            let timing = s.map { "\($0.totalMs)ms (prep \($0.prepMs), load \($0.loadMs ?? 0), prefill \($0.prefillMs ?? 0)/\($0.promptTokens ?? 0)tok, decode \($0.decodeMs ?? 0)/\($0.outputTokens ?? 0)tok\($0.clauseReused ? ", clause reused" : "")\($0.doneReason == "length" ? ", TRUNCATED" : ""))" } ?? ""
            let lineNote = r.lineVocalMs.map { " +line \($0)ms" } ?? ""
            print("\(r.pass ? "PASS" : "FAIL") \(c.id.padding(toLength: 16, withPad: " ", startingAt: 0)) \(r.vocalized) · \(r.pos) · \(r.root) · “\(r.meaning)” \(timing)\(lineNote)")
            if !r.pass {
                let noteDiag = r.contextNote.map { " [contextNote: \($0)]" } ?? " [contextNote: nil]"
                print("     ↳ \(r.error ?? r.failures.joined(separator: "; "))\(noteDiag)")
            }
        }

        let passed = rows.filter(\.pass).count
        let st = rows.compactMap(\.stats)
        func median(_ xs: [Int]) -> Int { let s = xs.sorted(); return s.isEmpty ? 0 : s[s.count / 2] }
        print("\n\(passed)/\(rows.count) passed")
        do { func med(_ xs: [Int]) -> Int { let s = xs.sorted(); return s.isEmpty ? 0 : s[s.count / 2] }
            print("streamed card: first text median \(med(streamFirst))ms (n=\(streamFirst.count)) · meaning line starts median \(med(streamMeaning))ms (n=\(streamMeaning.count))") }
        if !st.isEmpty {
            print("median total \(median(st.map(\.totalMs)))ms · prep \(median(st.map(\.prepMs)))ms · prefill \(median(st.compactMap(\.prefillMs)))ms · decode \(median(st.compactMap(\.decodeMs)))ms")
            print("median prompt \(median(st.compactMap(\.promptTokens))) tokens (\(median(st.map(\.promptChars))) chars) · output \(median(st.compactMap(\.outputTokens))) tokens · max prompt \(st.compactMap(\.promptTokens).max() ?? 0) tokens")
            let reused = st.filter(\.clauseReused), fresh = st.filter { !$0.clauseReused }
            if !reused.isEmpty {
                print("first word of a line: median \(median(fresh.map(\.totalMs)))ms, \(median(fresh.compactMap(\.outputTokens))) out tokens (n=\(fresh.count)) · later words (clause reused): median \(median(reused.map(\.totalMs)))ms, \(median(reused.compactMap(\.outputTokens))) out tokens (n=\(reused.count))")
            }
            let lineMs = rows.compactMap(\.lineVocalMs)
            if !lineMs.isEmpty {
                print("line vocalization follow-up (after the card): median \(median(lineMs))ms (n=\(lineMs.count)) · lines vocalized \(rows.filter { !($0.diacritizedLine ?? "").isEmpty }.count)/\(rows.count)")
            }
            let truncated = st.filter { $0.doneReason == "length" }.count
            if truncated > 0 { print("⚠️ \(truncated) responses hit num_predict and were cut off") }
        }
        if let outPath {
            let enc = JSONEncoder(); enc.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            enc.dateEncodingStrategy = .iso8601
            try? enc.encode(rows).write(to: URL(fileURLWithPath: outPath))
        }
        exit(passed == rows.count ? 0 : 1)
    }

    static func norm(_ s: String) -> String {
        let kept = s.unicodeScalars.filter { (0x0621...0x064A).contains($0.value) && !(0x064B...0x065F).contains($0.value) }
        return String(String.UnicodeScalarView(kept))
            .replacingOccurrences(of: "أ", with: "ا").replacingOccurrences(of: "إ", with: "ا")
            .replacingOccurrences(of: "آ", with: "ا").replacingOccurrences(of: "ء", with: "ا")
            .replacingOccurrences(of: "ى", with: "ي")
    }

    static func grade(_ a: ContextualWordAnalysis, _ e: Expect) -> [String] {
        var f: [String] = []
        let en = a.partOfSpeech.lowercased()
        let ar = a.arabicTag
        let isVerb = (en.contains("verb") && !en.contains("verbal noun") && !en.contains("adverb")) || (ar.hasPrefix("فعل"))
        let isPassive = en.contains("passive") || ar.contains("للمجهول")
        if let pos = e.pos {
            if pos == "verb" && !isVerb { f.append("expected a verb, got \(a.partOfSpeech)") }
            if pos == "noun" && isVerb { f.append("expected a noun, got \(a.partOfSpeech)") }
        }
        if let v = e.voice {
            if v == "passive" && !isPassive { f.append("expected passive, got \(a.partOfSpeech)") }
            if v == "active" && isPassive { f.append("expected active, got \(a.partOfSpeech)") }
        }
        if let t = e.tense {
            let hasPast = en.contains("past") || en.contains("perfect") && !en.contains("imperfect") || ar.contains("ماض")
            let hasPresent = en.contains("present") || en.contains("imperfect") || ar.contains("مضارع")
            let hasImp = en.contains("imperative") || ar.contains("أمر")
            if t == "past" && !(hasPast && !hasPresent) { f.append("expected past, got \(a.partOfSpeech)") }
            if t == "present" && !(hasPresent && !hasPast) { f.append("expected present, got \(a.partOfSpeech)") }
            if t == "imperative" && !hasImp { f.append("expected imperative, got \(a.partOfSpeech)") }
        }
        if let v = e.vocalized {
            // Same letters, and no harakah that contradicts the expected one (an unmarked letter is fine).
            // The final letter counts here: this is how case endings (genitive after في) are checked.
            let ok = norm(a.vocalized) == norm(v)
                && BuckwalterAnalyzer.fitsPrintedHarakat(source: v + "ـ", candidate: a.vocalized + "ـ")
            if !ok { f.append("expected vocalized \(v), got \(a.vocalized)") }
        }
        if let roots = e.roots {
            let got = norm(a.root ?? "")
            if !roots.map(norm).contains(got) { f.append("expected root \(roots.joined(separator: "/")), got \(a.root ?? "none")") }
        }
        if let pat = e.meaningMatches {
            if a.meaningHere.range(of: pat, options: [.regularExpression, .caseInsensitive]) == nil {
                f.append("meaning '\(a.meaningHere)' did not match /\(pat)/i")
            }
        }
        if let n = e.note {
            let hasNote = !(a.contextNote ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            if n == "present" && !hasNote { f.append("expected contextNote present, got nil") }
            if n == "absent" && hasNote { f.append("expected contextNote absent, got '\(a.contextNote ?? "")'") }
        }
        return f
    }
}

import Foundation

/// Ultra-fast (<0.5 ms) direct reader for Qamus's bundled `data/lane/`, `data/mufradat/`, and `data/mukhtar/`
/// JSON shards so Reading Desk and PDF Reader clicks always ground `gemma4:26b` in classical Arabic lexicons
/// without waiting for the user to expand UI accordions.
actor ClassicalLexiconLoader {
    private var webRootURL: URL?
    private var laneShards: [String: [String: [[String]]]] = [:]
    private var arShards: [String: [String: [String]]] = [:]

    func configure(webRootURL: URL) {
        self.webRootURL = webRootURL
    }

    func lookup(roots: [String], targetWord: String) -> (laneText: String, arabicDictsText: String) {
        guard let webRootURL else { return ("", "") }

        let expandedRoots = Self.expandRootKeys(roots)
        guard !expandedRoots.isEmpty else { return ("", "") }
        let stems = Self.targetStems(targetWord)
        let targetNorm = Self.normAr(targetWord)
        let isDefiniteNoun = targetNorm.hasPrefix("ال")
            || targetNorm.hasPrefix("وال")
            || targetNorm.hasPrefix("فال")
            || targetNorm.hasPrefix("بال")
            || targetNorm.hasPrefix("كال")
            || targetNorm.hasPrefix("لل")

        // 1. Lane's Lexicon — stem/plural-aware ranking, noun-vs-verb disambiguation, and sigla stripping.
        // Each root tries its spelling variants (بلو/بلي/بلا, مرر/مر) and uses the first one Lane has.
        var laneParts: [String] = []
        var laneRoots = 0
        for group in expandedRoots where laneRoots < 2 {
            guard let (rKey, entries) = group.lazy.compactMap({ key -> (String, [[String]])? in
                guard let hex = Self.firstLetterHex(key),
                      let e = self.loadLaneShard(hex: hex, rootURL: webRootURL)[key], !e.isEmpty else { return nil }
                return (key, e)
            }).first else { continue }
            laneRoots += 1

            let scored: [(score: Int, pair: [String])] = entries.map { pair in
                let hwNorm = Self.normAr(pair.first ?? "")
                let bodyPlain = Self.stripHTML(pair.count > 1 ? pair[1] : "")
                let bodyNorm = Self.normAr(String(bodyPlain.prefix(350)))
                let isLaneVerb = Self.isLaneVerbEntry(bodyPlain)
                var sc = 0
                if stems.contains(hwNorm) {
                    sc += 6
                } else if !hwNorm.isEmpty && stems.contains(where: { $0.hasSuffix(hwNorm) || hwNorm == $0 }) {
                    sc += 4
                } else if stems.contains(where: { $0.count >= 3 && bodyNorm.contains($0) }) {
                    sc += 3
                }
                if isDefiniteNoun {
                    sc += isLaneVerb ? -4 : 3
                }
                let headLower = String(bodyPlain.prefix(70)).lowercased()
                if headLower.contains("see art.") || headLower.contains("q. v.") {
                    sc -= 3
                }
                return (sc, pair)
            }
            let ordered = scored.sorted { $0.score > $1.score }.map(\.pair)

            var rootChunks: [String] = []
            for pair in ordered.prefix(3) {
                let hw = pair.first ?? rKey
                let def = Self.compactLaneDefinition(pair.count > 1 ? pair[1] : "")
                if !def.isEmpty {
                    rootChunks.append("\(hw): \(def)")
                }
            }
            if !rootChunks.isEmpty {
                laneParts.append("Root \(rKey):\n" + rootChunks.joined(separator: "\n"))
            }
        }

        // 2. Classical Arabic Dictionaries: al-Mufradāt + Mukhtār al-Ṣiḥāḥ (lean cap for fast local prefill)
        var arParts: [String] = []
        for (folder, label) in [("mukhtar", "Mukhtār al-Ṣiḥāḥ"), ("mufradat", "al-Mufradāt")] {
            for group in expandedRoots.prefix(1) {
                guard let (rKey, entries) = group.lazy.compactMap({ key -> (String, [String])? in
                    guard let hex = Self.firstLetterHex(key),
                          let e = self.loadArabicShard(folder: folder, hex: hex, rootURL: webRootURL)[key], !e.isEmpty else { return nil }
                    return (key, e)
                }).first else { continue }
                let plain = entries.prefix(1).map { Self.stripQuranRefs(Self.stripHTML($0)) }.filter { !$0.isEmpty }.joined(separator: " ")
                if !plain.isEmpty {
                    arParts.append("[\(label) · \(rKey)] \(plain.prefix(folder == "mufradat" ? 260 : 360))")
                }
            }
        }

        return (
            laneText: String(laneParts.joined(separator: "\n\n").prefix(1150)),
            arabicDictsText: String(arParts.joined(separator: "\n\n").prefix(800))
        )
    }

    private func loadLaneShard(hex: String, rootURL: URL) -> [String: [[String]]] {
        if let cached = laneShards[hex] { return cached }
        let url = rootURL.appendingPathComponent("data/lane/\(hex).json")
        guard let data = try? Data(contentsOf: url),
              let parsed = try? JSONDecoder().decode([String: [[String]]].self, from: data) else {
            laneShards[hex] = [:]
            return [:]
        }
        if laneShards.count > 12 { laneShards.removeAll() }
        laneShards[hex] = parsed
        return parsed
    }

    private func loadArabicShard(folder: String, hex: String, rootURL: URL) -> [String: [String]] {
        let key = "\(folder)/\(hex)"
        if let cached = arShards[key] { return cached }
        let url = rootURL.appendingPathComponent("data/\(folder)/\(hex).json")
        guard let data = try? Data(contentsOf: url),
              let parsed = try? JSONDecoder().decode([String: [String]].self, from: data) else {
            arShards[key] = [:]
            return [:]
        }
        if arShards.count > 24 { arShards.removeAll() }
        arShards[key] = parsed
        return parsed
    }

    /// Groups each root with the spellings the lexicon shards might file it under (keys are hamza-folded):
    /// spaced "ق ل ب" -> "قلب"; geminates both ways ("مرر" <-> "مر", "حث" -> "حثث"); weak finals و/ي/ا ("بلو" -> "بلي", "بلا").
    static func expandRootKeys(_ rawRoots: [String]) -> [[String]] {
        var out: [[String]] = []
        var seen = Set<String>()
        for r in rawRoots {
            let clean = normAr(r)
            guard clean.count >= 2, !seen.contains(clean) else { continue }
            var group = [clean]
            let chars = Array(clean)
            if chars.count == 2 { group.append(clean + String(chars[1])) }
            if chars.count == 3 && chars[1] == chars[2] { group.append(String(chars[0...1])) }
            if chars.count >= 3, let last = chars.last, "ويا".contains(last) {
                let stem = String(chars.dropLast())
                for alt in ["و", "ي", "ا"] where alt != String(last) { group.append(stem + alt) }
            }
            group = group.filter { seen.insert($0).inserted }
            if !group.isEmpty { out.append(group) }
        }
        return out
    }

    private static func firstLetterHex(_ rootKey: String) -> String? {
        guard let scalar = rootKey.unicodeScalars.first else { return nil }
        return String(format: "%04x", scalar.value)
    }

    /// Roots named by the dictionary sections' own headers: "Root بتل:" (Lane) and "[Mukhtār al-Ṣiḥāḥ · بتل]" /
    /// "[al-Mufradāt · بتل]".
    static func sectionRoots(lane: String, arabic: String) -> [String] {
        var out: [String] = []
        for line in lane.split(separator: "\n") where line.hasPrefix("Root ") && line.hasSuffix(":") {
            out.append(String(line.dropFirst(5).dropLast()))
        }
        for chunk in arabic.components(separatedBy: " · ").dropFirst() {
            if let end = chunk.firstIndex(of: "]") { out.append(String(chunk[..<end])) }
        }
        return out
    }

    /// Same root up to hamza spelling, weak radicals (و/ي/ا/ى: بلو = بلي = بلا) and a doubled last radical (مر = مرر).
    static func sameRootFamily(_ a: String, _ b: String) -> Bool {
        func key(_ r: String) -> String {
            var chars = Array(normAr(r)).map { "ويا".contains($0) ? Character("*") : $0 }
            if chars.count == 3, chars[1] == chars[2] { chars.removeLast() }
            return String(chars)
        }
        let ka = key(a), kb = key(b)
        return !ka.isEmpty && ka == kb
    }

    /// Moves the dictionary blocks (separated by blank lines) whose root Buckwalter verified to the front, keeping order
    /// otherwise: the prompt caps each dictionary, so a wrong-root block listed first (ابتُلي: بتل before بلو) used to
    /// push the right one out of the prompt entirely.
    static func preferringVerifiedRoots(_ text: String, verifiedRoots: [String]) -> String {
        guard !verifiedRoots.isEmpty, text.contains("\n\n") else { return text }
        let blocks = text.components(separatedBy: "\n\n")
        func matches(_ block: String) -> Bool {
            let head = block.split(separator: "\n", maxSplits: 1).first.map(String.init) ?? ""
            let named = sectionRoots(lane: head, arabic: head)
            return named.contains { n in verifiedRoots.contains { sameRootFamily(n, $0) } }
        }
        let first = blocks.filter(matches)
        guard !first.isEmpty, first.count < blocks.count else { return text }
        return (first + blocks.filter { !matches($0) }).joined(separator: "\n\n")
    }

    /// True when Buckwalter verified roots for the word and not one dictionary section is for any of them: the Desk's
    /// headword match then landed on another root (ابتُلي -> بتل "to sever", أعان -> عني, وبنى -> بن/نوي).
    static func sectionsMissRoots(lane: String, arabic: String, verifiedRoots: [String]) -> Bool {
        let named = sectionRoots(lane: lane, arabic: arabic)
        guard !verifiedRoots.isEmpty, !named.isEmpty else { return false }
        return !named.contains { n in verifiedRoots.contains { sameRootFamily(n, $0) } }
    }

    private static func normAr(_ s: String) -> String {
        let filtered = s.unicodeScalars.filter { scalar in
            let v = scalar.value
            if (0x064B...0x065F).contains(v) || v == 0x0670 || v == 0x0640 { return false }
            return (0x0621...0x064A).contains(v)
        }
        return String(String.UnicodeScalarView(filtered))
            .replacingOccurrences(of: "أ", with: "ا")
            .replacingOccurrences(of: "إ", with: "ا")
            .replacingOccurrences(of: "آ", with: "ا")
            .replacingOccurrences(of: "ٱ", with: "ا")
            .replacingOccurrences(of: "ء", with: "ا")
            .replacingOccurrences(of: "ؤ", with: "ا")
            .replacingOccurrences(of: "ئ", with: "ا")
            .replacingOccurrences(of: "ى", with: "ي")
            .replacingOccurrences(of: "ة", with: "ه")
    }

    private static let htmlTagRegex = try! NSRegularExpression(pattern: "<[^>]+>")
    private static let multiSpaceRegex = try! NSRegularExpression(pattern: "\\s+")
    // Lexicographer citation clusters: "(S, M, O, L, Msb, K, &c.,)", "(TA)", "(Mgh, Msb)".
    private static let laneSiglaRegex = try! NSRegularExpression(pattern: "\\((?:(?:[A-Z][a-zA-Z\\-']*|&c\\.?|&)[,.;:*& ]*)+\\)")
    // Qur'an references in al-Mufradāt: "[المؤمنون/ 71]", "[البقرة/ 205]".
    private static let quranRefRegex = try! NSRegularExpression(pattern: "\\s*\\[[^\\]\\[]{1,40}/\\s*[0-9٠-٩]{1,3}\\]")
    private static let laneVerbHeadRegex = try! NSRegularExpression(pattern: "^\\S+\\s+(?:1[0-2]|[1-9])\\b")
    private static let procliticRegex = try! NSRegularExpression(pattern: "^(?:وال|فال|بال|كال|لل|ال|و|ف|ب|ل|ك)")
    private static let suffixRegex = try! NSRegularExpression(pattern: "(?:هما|هم|هن|كم|كن|نا|ها|ات|ين|ون|ان|ت|ه|ة)$")

    /// Generates normalized stem candidates (stripping ال/proclitics, suffixes, and mapping فُعْل -> أَفْعَل singulars).
    private static func targetStems(_ word: String) -> [String] {
        let n = normAr(word)
        guard !n.isEmpty else { return [] }
        var out: [String] = [n]
        let r0 = NSRange(n.startIndex..<n.endIndex, in: n)
        let stripped = procliticRegex.stringByReplacingMatches(in: n, range: r0, withTemplate: "")
        if !stripped.isEmpty && !out.contains(stripped) { out.append(stripped) }
        for base in out {
            let r1 = NSRange(base.startIndex..<base.endIndex, in: base)
            let s2 = suffixRegex.stringByReplacingMatches(in: base, range: r1, withTemplate: "")
            if s2.count >= 2 && !out.contains(s2) { out.append(s2) }
            if base.count == 3 {
                let af = "ا" + base
                if !out.contains(af) { out.append(af) }
            }
        }
        return out
    }

    private static func isLaneVerbEntry(_ plainBody: String) -> Bool {
        let prefix = String(plainBody.prefix(40))
        let range = NSRange(prefix.startIndex..<prefix.endIndex, in: prefix)
        return laneVerbHeadRegex.firstMatch(in: prefix, range: range) != nil
    }

    /// Strips medieval lexicographer citation clusters like `(S, M, A, K, TA.)` and packs multi-sense `===`/`___` glosses cleanly.
    private static func compactLaneDefinition(_ html: String) -> String {
        var s = stripHTML(html)
        let range = NSRange(s.startIndex..<s.endIndex, in: s)
        s = laneSiglaRegex.stringByReplacingMatches(in: s, range: range, withTemplate: "")
        let r2 = NSRange(s.startIndex..<s.endIndex, in: s)
        s = multiSpaceRegex.stringByReplacingMatches(in: s, range: r2, withTemplate: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if s.count > 290 && (s.contains("===") || s.contains("___")) {
            let parts = s
                .replacingOccurrences(of: "___", with: "===")
                .components(separatedBy: "===")
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
            if let first = parts.first {
                var compact = String(first.prefix(240))
                for extra in parts.dropFirst().prefix(2) where compact.count < 340 {
                    compact += " ; " + String(extra.prefix(100))
                }
                return compact
            }
        }
        return String(s.prefix(300))
    }

    private static func stripQuranRefs(_ s: String) -> String {
        let range = NSRange(s.startIndex..<s.endIndex, in: s)
        return quranRefRegex.stringByReplacingMatches(in: s, range: range, withTemplate: "")
    }

    private static func stripHTML(_ html: String) -> String {
        let range = NSRange(html.startIndex..<html.endIndex, in: html)
        var s = htmlTagRegex.stringByReplacingMatches(in: html, range: range, withTemplate: " ")
        s = s
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&quot;", with: "\"")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
        let r2 = NSRange(s.startIndex..<s.endIndex, in: s)
        return multiSpaceRegex.stringByReplacingMatches(in: s, range: r2, withTemplate: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

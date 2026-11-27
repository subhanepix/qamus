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
        let targetNorm = Self.normAr(targetWord)

        // 1. Lane's Lexicon (prioritize entries whose headword matches the target word, then root head)
        var laneParts: [String] = []
        for rKey in expandedRoots.prefix(2) {
            guard let hex = Self.firstLetterHex(rKey) else { continue }
            let shard = loadLaneShard(hex: hex, rootURL: webRootURL)
            guard let entries = shard[rKey], !entries.isEmpty else { continue }

            // Reorder so exact/substring match for the clicked word (e.g. قَلَبَة or مُغَلّ) comes first
            let matching = entries.filter { pair in
                guard let hw = pair.first else { return false }
                let n = Self.normAr(hw)
                return !targetNorm.isEmpty && (n == targetNorm || targetNorm.contains(n) || n.contains(targetNorm))
            }
            let ordered = matching + entries.filter { pair in
                !matching.contains(where: { $0.first == pair.first && $0.last == pair.last })
            }

            var rootChunks: [String] = []
            for pair in ordered.prefix(4) {
                let hw = pair.first ?? rKey
                let def = Self.stripHTML(pair.count > 1 ? pair[1] : "")
                if !def.isEmpty {
                    rootChunks.append("\(hw): \(def.prefix(420))")
                }
            }
            if !rootChunks.isEmpty {
                laneParts.append("Root \(rKey):\n" + rootChunks.joined(separator: "\n"))
            }
        }

        // 2. Classical Arabic Dictionaries: al-Mufradāt + Mukhtār al-Ṣiḥāḥ
        var arParts: [String] = []
        for (folder, label) in [("mukhtar", "Mukhtār al-Ṣiḥāḥ"), ("mufradat", "al-Mufradāt")] {
            for rKey in expandedRoots.prefix(2) {
                guard let hex = Self.firstLetterHex(rKey) else { continue }
                let shard = loadArabicShard(folder: folder, hex: hex, rootURL: webRootURL)
                guard let entries = shard[rKey], !entries.isEmpty else { continue }
                let plain = entries.prefix(2).map { Self.stripHTML($0) }.filter { !$0.isEmpty }.joined(separator: " ")
                if !plain.isEmpty {
                    arParts.append("[\(label) · \(rKey)] \(plain.prefix(650))")
                }
            }
        }

        return (
            laneText: String(laneParts.joined(separator: "\n\n").prefix(1400)),
            arabicDictsText: String(arParts.joined(separator: "\n\n").prefix(1400))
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

    /// Normalizes spaced roots ("ق ل ب" -> "قلب") and also expands 2-letter Buckwalter geminates ("غ ل" -> "غلل", "ح ث" -> "حثث").
    private static func expandRootKeys(_ rawRoots: [String]) -> [String] {
        var out: [String] = []
        var seen = Set<String>()
        for r in rawRoots {
            let clean = normAr(r)
            guard !clean.isEmpty else { continue }
            if seen.insert(clean).inserted { out.append(clean) }
            if clean.count == 2, let last = clean.last {
                let gem = clean + String(last)
                if seen.insert(gem).inserted { out.append(gem) }
            }
        }
        return out
    }

    private static func firstLetterHex(_ rootKey: String) -> String? {
        guard let scalar = rootKey.unicodeScalars.first else { return nil }
        return String(format: "%04x", scalar.value)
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
            .replacingOccurrences(of: "ى", with: "ي")
            .replacingOccurrences(of: "ة", with: "ه")
    }

    private static let htmlTagRegex = try! NSRegularExpression(pattern: "<[^>]+>")
    private static let multiSpaceRegex = try! NSRegularExpression(pattern: "\\s+")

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

import Foundation

/// A single deterministic Buckwalter morphological candidate decoded from Qamus's bundled `data/morph.json`.
struct BuckwalterCandidate: Equatable, Sendable, Identifiable {
    let id: Int
    let vocalized: String
    let lemma: String
    let root: String?
    let isVerb: Bool
    let isNoun: Bool
    let isParticle: Bool
    let verbFormLabel: String?   // e.g. "Form VIII (افْتَعَلَ)"
    let englishPOS: String       // e.g. "Verb · Form VIII · Present Passive (3rd m. sg.)"
    let arabicTag: String        // e.g. "فعل مضارع مبني للمجهول (افْتَعَلَ)"
    let affixNote: String?       // e.g. "Prefix يُـ (3rd m. sg.)"
    /// Not in Buckwalter's table: an imperative reading added because it has the same letters as a listed past form.
    /// It carries no harakat of its own, so the model's vocalization is kept when it is chosen.
    var isSyntheticImperative = false

    var promptLine: String {
        if isSyntheticImperative {
            var parts = ["[\(id)] (imperative reading, same letters; vocalize it yourself) — \(englishPOS) | \(arabicTag)"]
            if let root, !root.isEmpty { parts.append("Root: \(root)") }
            return parts.joined(separator: " · ")
        }
        var parts = ["[\(id)] \(vocalized) — \(englishPOS) | \(arabicTag)"]
        if let root, !root.isEmpty {
            parts.append("Root: \(root)")
        }
        if !lemma.isEmpty {
            parts.append("Lemma: \(lemma)")
        }
        if let affixNote, !affixNote.isEmpty {
            parts.append(affixNote)
        }
        return parts.joined(separator: " · ")
    }
}

/// Deterministic, zero-AI Buckwalter morphological analyzer reading Qamus's own bundled `data/morph.json`.
/// Runs in <1 ms once loaded, providing verified tense/voice/form/root candidates so LLMs never hallucinate
/// basic morphology (e.g. calling present passive `يُفْتَرَضُ` past tense `فعل ماضٍ`).
actor BuckwalterAnalyzer {
    private struct RawEntry {
        let vocalized: String
        let cat: String
        let gloss: String
        let rootIdx: Int
        let lemma: String
    }

    private var isLoaded = false
    private var prefixes: [String: [RawEntry]] = [:]
    private var suffixes: [String: [RawEntry]] = [:]
    private var stems: [String: [RawEntry]] = [:]
    private var roots: [String] = []
    private var rawRoots: [String] = []
    private var ab: Set<String> = []
    private var ac: Set<String> = []
    private var bc: Set<String> = []

    func load(from webRootURL: URL) {
        guard !isLoaded else { return }
        let morphURL = webRootURL.appendingPathComponent("data/morph.json")
        guard let data = try? Data(contentsOf: morphURL),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return
        }

        if let abArr = json["AB"] as? [String] { self.ab = Set(abArr) }
        if let acArr = json["AC"] as? [String] { self.ac = Set(acArr) }
        if let bcArr = json["BC"] as? [String] { self.bc = Set(bcArr) }

        if let rawRoots = json["roots"] as? [[Any]] {
            self.rawRoots = rawRoots.map { ($0.first as? String) ?? "" }
            self.roots = self.rawRoots.map(Self.cleanRootString)
        }

        self.prefixes = Self.parseAffixTable(json["prefixes"] as? [String: [[Any]]])
        self.suffixes = Self.parseAffixTable(json["suffixes"] as? [String: [[Any]]])
        self.stems = Self.parseStemTable(json["stems"] as? [String: [[Any]]])
        self.isLoaded = true
    }

    func analyze(_ rawWord: String) -> [BuckwalterCandidate] {
        guard isLoaded else { return [] }
        let trimmed = rawWord.trimmingCharacters(in: .whitespacesAndNewlines)
        let n = Self.normalize(trimmed)
        guard !n.isEmpty else { return [] }

        let chars = Array(n)
        let count = chars.count
        var rawMatches: [(pre: RawEntry, stem: RawEntry, suf: RawEntry, affixLen: Int, score: Int)] = []
        var seenKeys = Set<String>()

        let maxPre = min(5, count - 1)
        for i in 0...maxPre {
            let pk = String(chars[0..<i])
            guard let pList = prefixes[pk] else { continue }
            for j in stride(from: count, through: i + 1, by: -1) {
                let sufLen = count - j
                if sufLen > 7 { break }
                let sk = String(chars[j..<count])
                guard let sList = suffixes[sk] else { continue }
                let stemKey = String(chars[i..<j])
                guard let stList = stems[stemKey] else { continue }

                for p in pList {
                    for st in stList {
                        guard ab.contains("\(p.cat) \(st.cat)") else { continue }
                        for x in sList {
                            guard ac.contains("\(p.cat) \(x.cat)"),
                                  bc.contains("\(st.cat) \(x.cat)") else { continue }
                            let vocalized = p.vocalized + st.vocalized + x.vocalized
                            let key = "\(vocalized)|\(Self.coarseCat(st.cat))|\(st.lemma)"
                            if seenKeys.contains(key) { continue }
                            seenKeys.insert(key)

                            let score = Self.tashkeelCompatibilityScore(query: trimmed, candidate: vocalized)
                            rawMatches.append((p, st, x, i + sufLen, score))
                        }
                    }
                }
            }
        }

        // Prefer matching tashkeel (if input had harakat), then fewer split affixes, then verbs/nouns cleanly
        rawMatches.sort { a, b in
            if a.score != b.score { return a.score > b.score }
            if a.affixLen != b.affixLen { return a.affixLen < b.affixLen }
            return a.stem.vocalized.count > b.stem.vocalized.count
        }

        // Deduplicate by semantic signature so the LLM sees clean, distinct options (max 6).
        // When the source word carries printed harakat, parses that contradict them (يَعْلَم for a printed يُعَلِّمُ)
        // are held back and only used if nothing fits.
        var candidates: [BuckwalterCandidate] = []
        var heldBack: [BuckwalterCandidate] = []
        var sigSet = Set<String>()

        for m in rawMatches {
            let rootStr: String? = (m.stem.rootIdx >= 0 && m.stem.rootIdx < roots.count && !roots[m.stem.rootIdx].isEmpty)
                ? (Self.correctedMisfiledRoot(raw: rawRoots[m.stem.rootIdx], lemma: m.stem.lemma)
                    ?? Self.resolveTwoLetterRoot(roots[m.stem.rootIdx], lemma: m.stem.lemma))
                : nil
            let decoded = Self.decodeMorphology(pre: m.pre, stem: m.stem, suf: m.suf, root: rootStr)
            let vocalized = m.pre.vocalized + m.stem.vocalized + m.suf.vocalized
            // Keep harakat in the signature: past-tense labels carry no person, so أَفْسَدْتُ (I) and أَفْسَدَتْ (she/it)
            // would otherwise collapse into one candidate and hide the reading the sentence needs.
            let sig = "\(decoded.englishPOS)|\(decoded.arabicTag)|\(rootStr ?? "")|\(vocalized)"
            if sigSet.contains(sig) { continue }
            sigSet.insert(sig)

            let fits = Self.fitsPrintedHarakat(source: trimmed, candidate: vocalized)
            if !fits && heldBack.count >= 6 { continue }
            let target = fits ? candidates.count : heldBack.count
            let cand = BuckwalterCandidate(
                    id: target,
                    vocalized: vocalized,
                    lemma: m.stem.lemma,
                    root: rootStr,
                    isVerb: decoded.isVerb,
                    isNoun: decoded.isNoun,
                    isParticle: decoded.isParticle,
                    verbFormLabel: decoded.verbFormLabel,
                    englishPOS: decoded.englishPOS,
                    arabicTag: decoded.arabicTag,
                    affixNote: decoded.affixNote
                )
            if fits { candidates.append(cand) } else { heldBack.append(cand) }
            if candidates.count >= 6 { break }
        }

        var pool = candidates.isEmpty ? heldBack : candidates
        if let imp = Self.syntheticImperative(for: trimmed, among: pool) { pool.append(imp) }
        return pool
    }

    /// Buckwalter's table lists almost no imperatives, but for Forms II–X the imperative is spelled exactly like a past
    /// form: أَفْتَوْنا "they gave us a ruling" / أَفْتُونا "give us a ruling", عَلَّمَ / عَلِّمْ, انْصَرَفَ / انْصَرِفْ. When only
    /// the past is listed, offer the imperative too so the model is not forced to pick the past for a command.
    /// Skipped where the letters differ: hollow roots (أَعانَ / أَعِنْ) and the bare 3rd m. sg. of weak-final roots (أَفْتَى / أَفْتِ).
    static func syntheticImperative(for word: String, among pool: [BuckwalterCandidate]) -> BuckwalterCandidate? {
        guard pool.count < 7,
              !pool.contains(where: { $0.englishPOS.lowercased().contains("imperative") || $0.arabicTag.contains("أمر") }) else { return nil }
        let bare = String(String.UnicodeScalarView(word.unicodeScalars.filter { !isDiacritic($0) }))
        // A printed imperative-incompatible vowel (past ـَ on the last radical, e.g. انْصَرَفَ) rules it out.
        guard let past = pool.first(where: { c in
            guard c.isVerb, c.englishPOS.contains("Past"), !c.englishPOS.lowercased().contains("passive"),
                  let label = c.verbFormLabel, let roman = label.split(separator: " ").dropFirst().first.map(String.init),
                  ["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"].contains(roman) else { return false }
            return true
        }) else { return nil }
        let rootLetters = (past.root ?? "").split(separator: " ").map(String.init)
        let weakMiddle = rootLetters.count == 3 && ["و", "ي", "ا"].contains(rootLetters[1])
        let weakFinal = rootLetters.count == 3 && ["و", "ي", "ى"].contains(rootLetters[2])
        let pastRoman = past.verbFormLabel?.split(separator: " ").dropFirst().first.map(String.init) ?? ""
        // A hollow middle only changes the letters in Forms IV, VII, VIII and X (أَعانَ / أَعِنْ). In II, III, V and VI
        // it is a full consonant, so the imperative has the same letters (زَوَّجَنِي / زَوِّجْنِي "marry me").
        if weakMiddle && ["IV", "VII", "VIII", "X"].contains(pastRoman) { return nil }
        // Subject: a و ending (with or without an object pronoun) is "you (m. pl.)"; otherwise "you (m. sg.)".
        let pluralEnding = bare.range(of: "و(?:ا|نا|ني|ه|ها|هم|هما|هن)?$", options: .regularExpression) != nil
        if !pluralEnding {
            if weakFinal { return nil }
            // The past 3rd m. sg. needs its final radical bare or with sukun to read as an imperative.
            if word.unicodeScalars.last.map({ ["\u{064E}", "\u{064F}", "\u{0650}"].contains($0) }) == true { return nil }
            if bare.hasSuffix("ت") || bare.hasSuffix("ن") || bare.hasSuffix("ا") { return nil }
        }
        let person = pluralEnding ? "2nd m. pl." : "2nd m. sg."
        let roman = past.verbFormLabel!.split(separator: " ").dropFirst().first.map(String.init) ?? ""
        let wazn = past.verbFormLabel!.components(separatedBy: "(").dropFirst().first?.replacingOccurrences(of: ")", with: "") ?? ""
        return BuckwalterCandidate(
            id: pool.count,
            vocalized: bare,
            lemma: past.lemma,
            root: past.root,
            isVerb: true,
            isNoun: false,
            isParticle: false,
            verbFormLabel: past.verbFormLabel,
            englishPOS: "Verb · Form \(roman) · Imperative (\(person))",
            arabicTag: wazn.isEmpty ? "فعل أمر" : "فعل أمر (\(wazn))",
            affixNote: nil,
            isSyntheticImperative: true
        )
    }

    /// The separate preposition (في، إلى، عن، على) written directly before the target word in `line`, if any, as printed.
    /// مِن is left out: مَن "who" is spelled the same and is followed by verbs and nominatives.
    static func prepositionBefore(word: String, line: String, occurrence: Int?) -> String? {
        let trimSet = CharacterSet(charactersIn: "«»\"'،,.؛;:!؟?()[]{}ـ").union(.whitespaces)
        let raw = line.components(separatedBy: .whitespacesAndNewlines)
            .map { $0.trimmingCharacters(in: trimSet) }
            .filter { !ContextualWordAnalysis.bareArabicSkeleton($0).isEmpty }
        let tokens = raw.map(ContextualWordAnalysis.bareArabicSkeleton)
        let target = ContextualWordAnalysis.bareArabicSkeleton(word)
        guard !target.isEmpty else { return nil }
        let hits = tokens.indices.filter { tokens[$0] == target }
        let nth = max(1, occurrence ?? 1)
        guard hits.count >= nth, hits[nth - 1] > 0 else { return nil }
        let previous = tokens[hits[nth - 1] - 1]
        let prepositions = Set(["في", "الى", "إلى", "عن", "على"].map(ContextualWordAnalysis.bareArabicSkeleton))
        return prepositions.contains(previous) ? raw[hits[nth - 1] - 1] : nil
    }

    /// A preposition (في، إلى، عن، على) is never followed directly by a finite verb, so the verb readings of a word right
    /// after one are dropped: في دفعها is the noun دَفْع + ها, never the verb دَفَعَها. مِن is not in the set because مَن
    /// "who" is spelled the same and does take a verb (فرحم الله من أعان). Ids are renumbered to stay 0-based; the list is
    /// returned unchanged when no non-verb reading would remain.
    static func droppingVerbsAfterPreposition(
        _ candidates: [BuckwalterCandidate], word: String, line: String, occurrence: Int?
    ) -> [BuckwalterCandidate] {
        guard candidates.contains(where: \.isVerb), candidates.contains(where: { !$0.isVerb }),
              prepositionBefore(word: word, line: line, occurrence: occurrence) != nil else { return candidates }
        return candidates.filter { !$0.isVerb }.enumerated().map { i, c in
            BuckwalterCandidate(
                id: i, vocalized: c.vocalized, lemma: c.lemma, root: c.root, isVerb: c.isVerb, isNoun: c.isNoun,
                isParticle: c.isParticle, verbFormLabel: c.verbFormLabel, englishPOS: c.englishPOS, arabicTag: c.arabicTag,
                affixNote: c.affixNote, isSyntheticImperative: c.isSyntheticImperative
            )
        }
    }

    /// False when `candidate` contradicts a vowel, sukun or shadda printed on `source` (the last letter is ignored:
    /// case and mood endings vary and the tables rarely carry them). Unvoweled sources always fit.
    static func fitsPrintedHarakat(source: String, candidate: String) -> Bool {
        func letters(_ s: String) -> [(base: UInt32, marks: Set<UInt32>)] {
            var out: [(base: UInt32, marks: Set<UInt32>)] = []
            for sc in s.unicodeScalars {
                let v = sc.value
                if (0x064B...0x0652).contains(v) {
                    if !out.isEmpty { out[out.count - 1].marks.insert(v) }
                } else if (0x0621...0x064A).contains(v) || v == 0x0671 {
                    out.append((base: v, marks: []))
                }
            }
            return out
        }
        let src = letters(source), cand = letters(candidate)
        guard src.contains(where: { !$0.marks.isEmpty }), src.count == cand.count, src.count >= 2 else { return true }
        let vowels: Set<UInt32> = [0x064E, 0x064F, 0x0650]
        for i in 0..<(src.count - 1) {
            let s = src[i].marks, c = cand[i].marks
            if s.isEmpty || c.isEmpty { continue }
            let sv = s.intersection(vowels), cv = c.intersection(vowels)
            if !sv.isEmpty && !cv.isEmpty && sv != cv { return false }
            if s.contains(0x0651) && !c.contains(0x0651) { return false }
            if s.contains(0x0652) && !cv.isEmpty { return false }
            if !sv.isEmpty && c.contains(0x0652) { return false }
        }
        return true
    }

    // MARK: - Buckwalter Tag & Verb Form Decoding

    private struct DecodedMorph {
        let isVerb: Bool
        let isNoun: Bool
        let isParticle: Bool
        let verbFormLabel: String?
        let englishPOS: String
        let arabicTag: String
        let affixNote: String?
    }

    private static func decodeMorphology(
        pre: RawEntry,
        stem: RawEntry,
        suf: RawEntry,
        root: String?
    ) -> DecodedMorph {
        let cat = stem.cat
        let pCat = pre.cat
        let sCat = suf.cat

        let affixPieces = describeAffixes(pre: pre, suf: suf)
        let affixNote = affixPieces.isEmpty ? nil : affixPieces.joined(separator: "; ")

        // 1. Imperfect / Present Verb (IV...)
        if cat.hasPrefix("IV") {
            let isPassive = cat.contains("Pass") || pCat.contains("-yu") || pCat.contains("-tu") || pCat.contains("-Au") || pCat.contains("-nu")
                ? cat.contains("Pass")
                : false
            let form = inferVerbForm(lemma: stem.lemma, root: root)
            let person = decodeIVPerson(pCat: pCat, sCat: sCat)

            let formEn = form.map { " · \($0.english)" } ?? ""
            let formAr = form.map { " (\($0.pattern))" } ?? ""
            let personEn = person.map { " (\($0))" } ?? ""

            if isPassive {
                return DecodedMorph(
                    isVerb: true, isNoun: false, isParticle: false,
                    verbFormLabel: form.map { "\($0.english) (\($0.pattern))" },
                    englishPOS: "Verb\(formEn) · Present Passive\(personEn)",
                    arabicTag: "فعل مضارع مبني للمجهول\(formAr)",
                    affixNote: affixNote
                )
            } else {
                return DecodedMorph(
                    isVerb: true, isNoun: false, isParticle: false,
                    verbFormLabel: form.map { "\($0.english) (\($0.pattern))" },
                    englishPOS: "Verb\(formEn) · Present Active\(personEn)",
                    arabicTag: "فعل مضارع مبني للمعلوم\(formAr)",
                    affixNote: affixNote
                )
            }
        }

        // 2. Perfect / Past Verb (PV...)
        if cat.hasPrefix("PV") {
            let isPassive = cat.contains("Pass")
            let form = inferVerbForm(lemma: stem.lemma, root: root)
            let formEn = form.map { " · \($0.english)" } ?? ""
            let formAr = form.map { " (\($0.pattern))" } ?? ""

            if isPassive {
                return DecodedMorph(
                    isVerb: true, isNoun: false, isParticle: false,
                    verbFormLabel: form.map { "\($0.english) (\($0.pattern))" },
                    englishPOS: "Verb\(formEn) · Past Passive",
                    arabicTag: "فعل ماضٍ مبني للمجهول\(formAr)",
                    affixNote: affixNote
                )
            } else {
                return DecodedMorph(
                    isVerb: true, isNoun: false, isParticle: false,
                    verbFormLabel: form.map { "\($0.english) (\($0.pattern))" },
                    englishPOS: "Verb\(formEn) · Past Active",
                    arabicTag: "فعل ماضٍ مبني للمعلوم\(formAr)",
                    affixNote: affixNote
                )
            }
        }

        // 3. Imperative Verb (CV...)
        if cat.hasPrefix("CV") {
            let form = inferVerbForm(lemma: stem.lemma, root: root)
            let formEn = form.map { " · \($0.english)" } ?? ""
            let formAr = form.map { " (\($0.pattern))" } ?? ""
            return DecodedMorph(
                isVerb: true, isNoun: false, isParticle: false,
                verbFormLabel: form.map { "\($0.english) (\($0.pattern))" },
                englishPOS: "Verb\(formEn) · Imperative",
                arabicTag: "فعل أمر\(formAr)",
                affixNote: affixNote
            )
        }

        // 4. Proper Noun
        if cat.hasPrefix("Nprop") {
            return DecodedMorph(
                isVerb: false, isNoun: true, isParticle: false,
                verbFormLabel: nil,
                englishPOS: "Proper Noun",
                arabicTag: "اسم علم",
                affixNote: affixNote
            )
        }

        // 5. Noun / Maṣdar / Participle / Adjective
        if cat.hasPrefix("N") {
            let isFem = sCat.contains("-ap") || sCat.contains("-At")
            let isDual = sCat.contains("An") || sCat.contains("ayn")
            let isPl = sCat.contains("uwn") || sCat.contains("iyn") || sCat.contains("-At")
            var qual = ""
            if isDual { qual = " · Dual" }
            else if isPl { qual = " · Plural" }
            else if isFem { qual = " · Fem." }

            return DecodedMorph(
                isVerb: false, isNoun: true, isParticle: false,
                verbFormLabel: nil,
                englishPOS: "Noun / Verbal Noun\(qual)",
                arabicTag: "اسم / مصدر",
                affixNote: affixNote
            )
        }

        // 6. Function Word / Particle / Preposition / Pronoun
        return DecodedMorph(
            isVerb: false, isNoun: false, isParticle: true,
            verbFormLabel: nil,
            englishPOS: "Particle / Function Word",
            arabicTag: "حرف / أداة",
            affixNote: affixNote
        )
    }

    struct VerbFormInfo {
        let english: String
        let pattern: String
    }

    /// Infers Arabic derived verb Form I–X from the vocalized Buckwalter lemma (e.g. `ٱِفْتَرَض` -> Form VIII).
    static func inferVerbForm(lemma: String, root: String?) -> VerbFormInfo? {
        // Swap alif wasla per scalar: "ٱِ" is one grapheme with its kasra, so a String replace of "ٱ" never matches.
        let clean = String(String.UnicodeScalarView(lemma.unicodeScalars.map { $0.value == 0x0671 ? Unicode.Scalar(0x0627)! : $0 }))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return nil }

        let baseChars = Array(stripHarakat(clean))
        let rootLetters = (root ?? "").replacingOccurrences(of: " ", with: "")
        let count = baseChars.count
        let hasShaddaAfterIndex: (Int) -> Bool = { targetIdx in
            var idx = -1
            for scalar in clean.unicodeScalars {
                if scalar.value == 0x0651 { // shadda
                    if idx == targetIdx { return true }
                } else if !Self.isDiacritic(scalar) {
                    idx += 1
                }
            }
            return false
        }

        // آ + two letters is Form IV (آمَنَ from أَأْمَنَ) or Form III (آخَذَ from أَاخَذَ): same spelling, so don't guess.
        if baseChars.first == "آ" { return nil }

        // Form X: استـ... (6+ base letters; or 5 when the root isn't س-initial: اسْتَمَرَّ، اسْتَحَى vs VIII اسْتَمَعَ)
        if baseChars.count >= 3 && baseChars[0] == "ا" && baseChars[1] == "س" && baseChars[2] == "ت" {
            if count >= 6 { return VerbFormInfo(english: "Form X", pattern: "اسْتَفْعَلَ") }
            if count == 5, let r0 = rootLetters.first, r0 != "س" { return VerbFormInfo(english: "Form X", pattern: "اسْتَفْعَلَ") }
        }

        // Form VIII with the infixed ت assimilated into a doubled letter: ادَّعَى، اطَّلَعَ، اذَّكَرَ، اصَّبَرَ
        if count == 4 && baseChars[0] == "ا" && ["د", "ذ", "ز", "ص", "ض", "ط", "ظ", "ث"].contains(baseChars[1]) && hasShaddaAfterIndex(1) {
            return VerbFormInfo(english: "Form VIII", pattern: "افْتَعَلَ")
        }

        // Form VII: انـ... (5 base letters, root doesn't start with ن)
        if count == 5 && baseChars[0] == "ا" && baseChars[1] == "ن" && rootLetters.first != "ن" {
            return VerbFormInfo(english: "Form VII", pattern: "انْفَعَلَ")
        }

        // Form VIII: افتعل (5 base letters, starts with ا, 3rd letter ت or assimilated ط/د, OR 4 base letters with shadda on ت like اتّقى)
        if count == 5 && baseChars[0] == "ا" && (baseChars[2] == "ت" || baseChars[2] == "ط" || baseChars[2] == "د") {
            return VerbFormInfo(english: "Form VIII", pattern: "افْتَعَلَ")
        }
        if count == 4 && baseChars[0] == "ا" && baseChars[1] == "ت" && hasShaddaAfterIndex(1) {
            return VerbFormInfo(english: "Form VIII", pattern: "افْتَعَلَ")
        }

        // Form VI: تفاعل (5 base letters, starts with ت, 3rd letter ا)
        if count == 5 && baseChars[0] == "ت" && baseChars[2] == "ا" {
            return VerbFormInfo(english: "Form VI", pattern: "تَفَاعَلَ")
        }

        // Form V: تفعّل (4 base letters, starts with ت, shadda on 3rd letter)
        if count == 4 && baseChars[0] == "ت" && hasShaddaAfterIndex(2) {
            return VerbFormInfo(english: "Form V", pattern: "تَفَعَّلَ")
        }

        // Form IV: أفعل (4 base letters, starts with أ), or a doubled root's أَحَبَّ (3 letters, shadda on the last)
        if count == 4 && baseChars[0] == "أ" && rootLetters.first != "أ" {
            return VerbFormInfo(english: "Form IV", pattern: "أَفْعَلَ")
        }
        if count == 3 && baseChars[0] == "أ" && hasShaddaAfterIndex(2) {
            return VerbFormInfo(english: "Form IV", pattern: "أَفْعَلَ")
        }

        // Form III: فاعل (4 base letters, 2nd letter ا)
        if count == 4 && baseChars[1] == "ا" {
            return VerbFormInfo(english: "Form III", pattern: "فَاعَلَ")
        }

        // Form II: فعّل (3 base letters, shadda on 2nd letter)
        if count == 3 && hasShaddaAfterIndex(1) {
            return VerbFormInfo(english: "Form II", pattern: "فَعَّلَ")
        }

        // Form I: فعل (3 base letters, or 2 with shadda on geminate)
        if count == 3 || (count == 2 && hasShaddaAfterIndex(1)) {
            return VerbFormInfo(english: "Form I", pattern: "فَعَلَ")
        }

        return nil
    }

    private static func decodeIVPerson(pCat: String, sCat: String) -> String? {
        if pCat.contains("-hw-") { return "3rd m. sg." }
        if pCat.contains("-hy-") { return "3rd f. sg." }
        if pCat.contains("-hmA-") { return "3rd dual" }
        if pCat.contains("-hm-") { return "3rd m. pl." }
        if pCat.contains("-hn-") { return "3rd f. pl." }
        if pCat.contains("-Anta-") { return "2nd m. sg." }
        if pCat.contains("-Anti-") { return "2nd f. sg." }
        if pCat.contains("-AntmA-") { return "2nd dual" }
        if pCat.contains("-Antm-") { return "2nd m. pl." }
        if pCat.contains("-Antn-") { return "2nd f. pl." }
        if pCat.contains("-Ana-") { return "1st sg." }
        if pCat.contains("-nHn-") { return "1st pl." }
        return nil
    }

    private static func describeAffixes(pre: RawEntry, suf: RawEntry) -> [String] {
        var out: [String] = []
        if !pre.vocalized.isEmpty {
            let g = pre.gloss.isEmpty ? pre.cat : pre.gloss
            out.append("Prefix \(pre.vocalized) (\(g))")
        }
        if !suf.vocalized.isEmpty {
            let g = suf.gloss.isEmpty ? suf.cat : suf.gloss
            out.append("Suffix \(suf.vocalized) (\(g))")
        }
        return out
    }

    // MARK: - Parsing & Normalization Helpers

    private static func parseAffixTable(_ raw: [String: [[Any]]]?) -> [String: [RawEntry]] {
        guard let raw else { return [:] }
        var out: [String: [RawEntry]] = [:]
        out.reserveCapacity(raw.count)
        for (k, arr) in raw {
            out[k] = arr.compactMap { row in
                guard row.count >= 2,
                      let voc = row[0] as? String,
                      let cat = row[1] as? String else { return nil }
                let gloss = row.count >= 3 ? (row[2] as? String ?? "") : ""
                return RawEntry(vocalized: voc, cat: cat, gloss: gloss, rootIdx: -1, lemma: "")
            }
        }
        return out
    }

    private static func parseStemTable(_ raw: [String: [[Any]]]?) -> [String: [RawEntry]] {
        guard let raw else { return [:] }
        var out: [String: [RawEntry]] = [:]
        out.reserveCapacity(raw.count)
        for (k, arr) in raw {
            out[k] = arr.compactMap { row in
                guard row.count >= 2,
                      let voc = row[0] as? String,
                      let cat = row[1] as? String else { return nil }
                let gloss = row.count >= 3 ? (row[2] as? String ?? "") : ""
                let rootIdx = row.count >= 4 ? (row[3] as? Int ?? -1) : -1
                let lemma = row.count >= 5 ? (row[4] as? String ?? "") : ""
                return RawEntry(vocalized: voc, cat: cat, gloss: gloss, rootIdx: rootIdx, lemma: lemma)
            }
        }
        return out
    }

    private static func coarseCat(_ cat: String) -> String {
        if cat.hasPrefix("IV") { return cat.contains("Pass") ? "IV_PASS" : "IV" }
        if cat.hasPrefix("PV") { return cat.contains("Pass") ? "PV_PASS" : "PV" }
        if cat.hasPrefix("CV") { return "CV" }
        if cat.hasPrefix("Nprop") { return "NPROP" }
        if cat.hasPrefix("N") { return "N" }
        return "FW"
    }

    /// "فرض(1)" -> "ف ر ض"; weak alternation "بلو/ي" -> "ب ل و" (not the 4-letter "ب ل و ي");
    /// Hans Wehr's 2-letter geminates "مر(1)" -> "م ر ر"; hamza-folded "اجر" -> "أ ج ر" (weak radicals are written
    /// و/ي in these tables, so an ا radical is always a hamza).
    /// Hans Wehr files both doubled roots (مر = م ر ر) and weak-final ones (بن = ب ن ي, دع = د ع و) under two letters,
    /// and `cleanRootString` expands every two-letter key as doubled. The stem's lemma settles it: a weak letter right
    /// after the second radical (بَنَى، بِنْيَة، دَعا) makes it weak-final; a shadda there (مَرّ، مَرَّة) keeps it doubled.
    static func resolveTwoLetterRoot(_ root: String, lemma: String) -> String {
        let parts = root.split(separator: " ").map(String.init)
        guard parts.count == 3, parts[1] == parts[2], !lemma.isEmpty else { return root }
        let scalars = Array(lemma.unicodeScalars)
        let second = parts[1].unicodeScalars.first!
        let first = parts[0] == "أ" ? nil : parts[0].unicodeScalars.first
        // Find the second radical after the first one (skipping harakat) in the lemma.
        var i = 0
        if let first { while i < scalars.count && scalars[i] != first { i += 1 } ; i += 1 }
        while i < scalars.count && scalars[i] != second { i += 1 }
        guard i < scalars.count else { return root }
        var j = i + 1
        var sawShadda = false
        while j < scalars.count && isDiacritic(scalars[j]) {
            if scalars[j] == "\u{0651}" { sawShadda = true }
            j += 1
        }
        if sawShadda { return root }
        guard j < scalars.count else { return root }
        let next = scalars[j]
        let weak: String?
        switch next {
        case "ى", "ي": weak = "ي"
        case "و", "ا": weak = "و"
        default: weak = nil
        }
        guard let weak else { return root }
        return "\(parts[0]) \(parts[1]) \(weak)"
    }

    /// `morph.json` files some word families under the neighbouring dictionary heading instead of their own root:
    /// اِسْتِئْناف and أَنْف under "انا" (أ ن ا) instead of أ ن ف, بَكَرَ under "بكا", جَبَرَ under "جار", حَرْب under "حر".
    /// Each correction here was found by scanning the table for stems whose letters the filed root cannot account for,
    /// checked against Lane's root list, backed by a verb of the same family, and reviewed by hand. (Loanwords such as
    /// إنجيل، أوروبا، برونز trip the same scan and are deliberately left alone.) A stem is re-rooted only when the filed
    /// root leaves a radical unexplained and the corrected root accounts for every letter but pattern letters, so أَنا
    /// stays under أ ن ا.
    static let misfiledRoots: [String: [String]] = [
        "انا": ["انف", "انق", "انث", "انب"],
        "بكا": ["بكر", "بكم", "بكت", "بكل"],
        "جار": ["جبر", "جحر"],
        "حر": ["حرب"],
        "باس": ["بجس", "بخس"],
        "بري": ["بزر", "بسر"],
        "بلو/ي": ["بلور"],
        "بن(3)": ["بنج", "بند", "بندق", "بنك"],
        "حشر": ["حشرج"],
        "رعص": ["رعش"],
        "اسو/ي": ["اصل"],
        "توب": ["تبل"],
        "بشك": ["بشع"],
    ]

    static func correctedMisfiledRoot(raw: String, lemma: String) -> String? {
        guard let options = misfiledRoots[raw], !lemma.isEmpty else { return nil }
        func skeleton(_ s: String) -> [Character] {
            var out: [Character] = []
            for scalar in s.unicodeScalars where !isDiacritic(scalar) && scalar != " " {
                switch scalar {
                case "أ", "إ", "آ", "ٱ", "ء", "ؤ", "ئ": out.append("ا")
                case "ى": out.append("ي")
                default: out.append(Character(scalar))
                }
            }
            return out
        }
        let patternLetters: Set<Character> = ["ا", "س", "ت", "م", "ن", "ة", "ي", "و"]
        let word = skeleton(lemma)
        let filed = Set(skeleton(cleanRootString(raw)))
        guard word.contains(where: { !filed.contains($0) && !patternLetters.contains($0) }) else { return nil }
        for option in options {
            let radicals = skeleton(option)
            var i = 0
            var leftoverOK = true
            for c in word {
                if i < radicals.count && c == radicals[i] { i += 1 } else if !patternLetters.contains(c) { leftoverOK = false; break }
            }
            if leftoverOK && i == radicals.count { return cleanRootString(option) }
        }
        return nil
    }

    static func cleanRootString(_ raw: String) -> String {
        let halves = raw.split(separator: "/", maxSplits: 1).map(String.init)
        var firstAlternative = halves.first ?? raw
        // "بلو/ي" alternates the last radical; "نو/يف" (= نوف / نيف) alternates the middle one, so the radicals after
        // the alternative letter still belong to the root: نو + ف, not the doubled "ن و و".
        if halves.count == 2, firstAlternative.unicodeScalars.filter({ (0x0621...0x064A).contains($0.value) }).count < 3 {
            let tail = halves[1].unicodeScalars.filter { (0x0621...0x064A).contains($0.value) }
            if tail.count >= 2 { firstAlternative += String(String.UnicodeScalarView(tail.dropFirst())) }
        }
        var letters = firstAlternative.unicodeScalars.filter { (0x0621...0x064A).contains($0.value) }
            .map { $0 == "ا" ? "أ" : String($0) }
        if letters.count == 2, let last = letters.last { letters.append(last) }
        return letters.joined(separator: " ")
    }

    private static func isDiacritic(_ scalar: UnicodeScalar) -> Bool {
        let v = scalar.value
        return (0x0610...0x061A).contains(v) || (0x064B...0x065F).contains(v) || v == 0x0670 || (0x06D6...0x06ED).contains(v) || v == 0x0640
    }

    private static func stripHarakat(_ s: String) -> String {
        String(String.UnicodeScalarView(s.unicodeScalars.filter { !isDiacritic($0) }))
    }

    /// Mirrors Qamus `engine.js` `norm()` exactly so keys match `morph.json`.
    private static func normalize(_ s: String) -> String {
        var out = ""
        for scalar in s.unicodeScalars {
            if isDiacritic(scalar) { continue }
            switch scalar {
            case "أ", "إ", "آ", "ٱ", "ء", "ؤ", "ئ": out.append("ا")
            case "ى", "ی": out.append("ي")
            case "ة": out.append("ه")
            case "ک": out.append("ك")
            default: out.unicodeScalars.append(scalar)
            }
        }
        return out.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Light tashkeel compatibility score: boosts candidates whose vowels match explicit harakat in the query.
    private static func tashkeelCompatibilityScore(query: String, candidate: String) -> Int {
        let hasMarks = query.unicodeScalars.contains { (0x064B...0x0652).contains($0.value) }
        guard hasMarks else { return 0 }
        // Simple vowel check on first letter (e.g. يُ vs يَ distinguishes passive vs active!)
        let qVowels = extractFirstVowel(query)
        let cVowels = extractFirstVowel(candidate)
        if let qv = qVowels, let cv = cVowels {
            return qv == cv ? 20 : -20
        }
        return 0
    }

    private static func extractFirstVowel(_ s: String) -> UnicodeScalar? {
        var sawConsonant = false
        for sc in s.unicodeScalars {
            if !sawConsonant && !isDiacritic(sc) {
                sawConsonant = true
            } else if sawConsonant && (0x064E...0x0650).contains(sc.value) {
                return sc
            } else if sawConsonant && !isDiacritic(sc) {
                break
            }
        }
        return nil
    }
}

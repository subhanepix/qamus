import Foundation

/// Strict structured grammatical & contextual breakdown returned by JSON-schema / FoundationModels decoding.
struct ContextualWordAnalysis: Codable, Equatable, Sendable {
    struct ModifierItem: Codable, Equatable, Sendable, Identifiable {
        var id: String { "\(particle)|\(role)|\(effect)" }
        let particle: String
        let role: String
        let effect: String

        init(particle: String, role: String, effect: String) {
            self.particle = particle
            self.role = role
            self.effect = effect
        }

        init(from decoder: Decoder) throws {
            if let single = try? decoder.singleValueContainer(), let text = try? single.decode(String.self) {
                self.particle = ""
                self.role = "Modifier"
                self.effect = text
                return
            }
            let c = try decoder.container(keyedBy: DynamicCodingKey.self)
            self.particle = c.decodeString(forAnyOf: ["particle", "word", "governor", "arabic", "item"]) ?? ""
            self.role = c.decodeString(forAnyOf: ["role", "type", "label", "function"]) ?? "Modifier"
            self.effect = c.decodeString(forAnyOf: ["effect", "meaning", "note", "description"]) ?? ""
        }
    }

    struct GrammarArgument: Codable, Equatable, Sendable, Identifiable {
        var id: String { "\(relation)|\(arabic)" }
        let relation: String
        let arabic: String
        let note: String?

        init(relation: String, arabic: String, note: String?) {
            self.relation = relation
            self.arabic = arabic
            self.note = note
        }

        init(from decoder: Decoder) throws {
            if let single = try? decoder.singleValueContainer(), let text = try? single.decode(String.self) {
                self.relation = "Argument"
                self.arabic = text
                self.note = nil
                return
            }
            let c = try decoder.container(keyedBy: DynamicCodingKey.self)
            self.relation = c.decodeString(forAnyOf: ["relation", "role", "type", "label"]) ?? "Argument"
            self.arabic = c.decodeString(forAnyOf: ["arabic", "word", "text", "phrase"]) ?? ""
            self.note = c.decodeString(forAnyOf: ["note", "explanation", "meaning", "description"])
        }
    }

    let selectedParseIndex: Int?
    let vocalized: String
    let partOfSpeech: String
    let arabicTag: String
    let root: String?
    let meaningHere: String
    let contextNote: String?
    let actingOnIt: [ModifierItem]
    let syntaxRole: String
    let arguments: [GrammarArgument]
    let clauseTranslation: String
    let ambiguityNote: String?
    let morphVerified: Bool
    let diacritizedLine: String?
    let camelConfidence: Double?
    let camelAgreement: String?      // "agreed" | "split" | "check" | nil
    let camelAlternative: String?

    init(
        selectedParseIndex: Int? = nil,
        vocalized: String,
        partOfSpeech: String,
        arabicTag: String,
        root: String?,
        meaningHere: String,
        contextNote: String? = nil,
        actingOnIt: [ModifierItem],
        syntaxRole: String,
        arguments: [GrammarArgument],
        clauseTranslation: String,
        ambiguityNote: String?,
        morphVerified: Bool = false,
        diacritizedLine: String? = nil,
        camelConfidence: Double? = nil,
        camelAgreement: String? = nil,
        camelAlternative: String? = nil
    ) {
        self.selectedParseIndex = selectedParseIndex
        self.vocalized = vocalized
        self.partOfSpeech = partOfSpeech
        self.arabicTag = arabicTag
        self.root = root
        self.meaningHere = meaningHere
        self.contextNote = contextNote
        self.actingOnIt = actingOnIt
        self.syntaxRole = syntaxRole
        self.arguments = arguments
        self.clauseTranslation = clauseTranslation
        self.ambiguityNote = ambiguityNote
        self.morphVerified = morphVerified
        self.diacritizedLine = diacritizedLine
        self.camelConfidence = camelConfidence
        self.camelAgreement = camelAgreement
        self.camelAlternative = camelAlternative
    }

    /// "Why here" is for meaning shifts only. A note that just restates grammar ("Passive voice of the Form I verb حمل")
    /// adds nothing the grammar tray doesn't already show, so it is dropped unless it also talks about meaning.
    /// True when `model` spells the same letters as `candidate` (hamza seats and wasla folded) and every short vowel,
    /// sukūn or shadda the candidate writes is matched (the model may add marks the candidate leaves off).
    static func vocalizationAgrees(model: String, candidate: String) -> Bool {
        func clusters(_ s: String) -> [(base: Character, marks: Set<Unicode.Scalar>)] {
            var out: [(base: Character, marks: Set<Unicode.Scalar>)] = []
            for sc in s.unicodeScalars {
                if (0x064B...0x0652).contains(sc.value) || sc.value == 0x0670 {
                    if !out.isEmpty { out[out.count - 1].marks.insert(sc) }
                } else if (0x0621...0x064A).contains(sc.value) || sc.value == 0x0671 {
                    out.append((Character(sc), []))
                }
            }
            return out
        }
        func fold(_ c: Character) -> Character {
            switch c {
            case "أ", "إ", "آ", "ٱ", "ء", "ؤ", "ئ": return "ا"
            case "ى": return "ي"
            default: return c
            }
        }
        let m = clusters(model), c = clusters(candidate)
        guard !m.isEmpty, m.count == c.count else { return false }
        for (a, b) in zip(m, c) {
            if fold(a.base) != fold(b.base) { return false }
            let vowelsA = a.marks.subtracting(["\u{0651}"]), vowelsB = b.marks.subtracting(["\u{0651}"])
            if !vowelsB.isEmpty && !vowelsA.isEmpty && vowelsA != vowelsB { return false }
            if !vowelsB.isEmpty && vowelsA.isEmpty { return false }
            if b.marks.contains("\u{0651}") && !a.marks.contains("\u{0651}") { return false }
        }
        return true
    }

    static func meaningOnlyNote(_ raw: String?) -> String? {
        guard let note = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !note.isEmpty,
              note.lowercased() != "null", note.lowercased() != "none" else { return nil }
        let lower = note.lowercased()
        let grammarOnly = lower.range(of: #"\b(passive|active)\b|\bvoice\b|\bform (i|ii|iii|iv|v|vi|vii|viii|ix|x)\b|\btense\b|\bi[ʿ']?r[aā]b\b|\bconjugat"#, options: .regularExpression) != nil
        let aboutMeaning = lower.range(of: #"usual|ordinar|literal|normally|typically|generally|here|in (this|the) (context|passage)|technical|rather than|instead of|not ['"‘“]|means|refers|sense"#, options: .regularExpression) != nil
        return (grammarOnly && !aboutMeaning) ? nil : note
    }

    /// Forgiving decoder so missing optional keys, null arrays, or snake_case/reasoning-ordered variants parse cleanly.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: DynamicCodingKey.self)
        self.selectedParseIndex = c.decodeInt(forAnyOf: ["parseIndex", "selectedParseIndex", "selected_parse_index", "parse_index"])
        self.vocalized = c.decodeString(forAnyOf: ["vocalized", "word", "voweled", "arabic"]) ?? "—"
        self.partOfSpeech = c.decodeString(forAnyOf: ["posEnglish", "partOfSpeech", "part_of_speech", "pos", "morphology"]) ?? ""
        self.arabicTag = c.decodeString(forAnyOf: ["posArabic", "arabicTag", "arabic_tag", "tag", "irab_tag"]) ?? ""
        self.root = c.decodeString(forAnyOf: ["root", "arabicRoot", "arabic_root"])
        self.meaningHere = c.decodeString(forAnyOf: ["contextualMeaning", "meaningHere", "meaning_here", "meaning", "gloss"]) ?? ""
        self.contextNote = Self.meaningOnlyNote(c.decodeString(forAnyOf: ["contextualNote", "contextNote", "context_note", "whyHere"]))
        self.actingOnIt = c.decodeArray(ModifierItem.self, forAnyOf: ["modifiersActingOnIt", "actingOnIt", "acting_on_it", "modifiers", "particles", "awamil"])
        self.syntaxRole = c.decodeString(forAnyOf: ["syntaxRole", "syntax_role", "irab", "role", "grammar"]) ?? ""
        self.arguments = c.decodeArray(GrammarArgument.self, forAnyOf: ["syntaxArguments", "arguments", "partners", "dependents", "grammatical_arguments"])
        self.clauseTranslation = c.decodeString(forAnyOf: ["clauseTranslation", "clause_translation", "translation", "lineTranslation"]) ?? ""
        self.ambiguityNote = c.decodeString(forAnyOf: ["uncertaintyNote", "ambiguityNote", "ambiguity_note", "note", "caveat"])
        self.morphVerified = false
        self.diacritizedLine = c.decodeString(forAnyOf: ["vocalizedClause", "vocalized_clause", "diacritizedLine", "diacritized_line"])
        self.camelConfidence = nil
        self.camelAgreement = nil
        self.camelAlternative = nil

        if meaningHere.isEmpty && syntaxRole.isEmpty && clauseTranslation.isEmpty {
            throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "JSON object lacked expected analysis fields"))
        }
    }

    /// Cross-checks the LLM's analysis against BOTH Buckwalter morphology and CAMeL Tools's
    /// context-aware BERT parser, surfacing confidence and flagging disagreements instead of bluffing.
    func crossChecked(with candidates: [BuckwalterCandidate], camel: CamelAnalysisResponse?, sourceWord: String = "") -> ContextualWordAnalysis {
        let base = anchored(with: candidates, sourceWord: sourceWord)
            .sanitizedForDisplay(sourceWord: sourceWord)

        // Lightweight deterministic i'rab sanity check (catches impossible case/role oxymorons)
        var extraNotes: [String] = []
        let combinedIrab = "\(base.syntaxRole) \(base.arguments.map { "\($0.relation) \($0.note ?? "")" }.joined(separator: " "))"
        if combinedIrab.contains("مفعول به مرفوع") || combinedIrab.contains("نائب فاعل منصوب") || combinedIrab.contains("مفعول به مطلق") {
            extraNotes.append("Check iʿrāb label: passive subjects take نائب فاعل (مرفوع), while direct objects take مفعول به (منصوب).")
        }

        guard let camel else {
            return base.withNotesAppended(extraNotes)
        }

        let diacLine = (base.diacritizedLine?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)
            ? base.diacritizedLine!
            : camel.diacritizedSentence.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let top = camel.targetParses.first else {
            return ContextualWordAnalysis(
                selectedParseIndex: base.selectedParseIndex,
                vocalized: base.vocalized,
                partOfSpeech: base.partOfSpeech,
                arabicTag: base.arabicTag,
                root: base.root,
                meaningHere: base.meaningHere,
                contextNote: base.contextNote,
                actingOnIt: base.actingOnIt,
                syntaxRole: base.syntaxRole,
                arguments: base.arguments,
                clauseTranslation: base.clauseTranslation,
                ambiguityNote: Self.mergeNotes(base.ambiguityNote, extraNotes),
                morphVerified: base.morphVerified,
                diacritizedLine: diacLine.isEmpty ? nil : diacLine,
                camelConfidence: nil,
                camelAgreement: nil,
                camelAlternative: nil
            )
        }

        let agrees = Self.camelAgreesWithAnalysis(top: top, analysis: base)
        let conf = top.confidence
        let agreement: String
        var altNote: String?

        if !agrees {
            agreement = "check"
            let arPart = top.arabicLabel.isEmpty ? "" : " · \u{2068}\(top.arabicLabel)\u{2069}"
            altNote = "CAMeL (\(top.confidencePercent)%) reads: \u{2068}\(top.diac)\u{2069} — \(top.englishLabel)\(arPart)"
        } else if conf < 0.78 {
            agreement = "split"
            if camel.targetParses.count > 1 {
                let second = camel.targetParses[1]
                altNote = "CAMeL split: \u{2068}\(top.diac)\u{2069} (\(top.confidencePercent)%) vs. \u{2068}\(second.diac)\u{2069} (\(second.confidencePercent)%, \(second.englishLabel))"
            } else {
                altNote = "CAMeL confidence is moderate (\(top.confidencePercent)%) — verify harakat in context."
            }
        } else {
            agreement = "agreed"
            altNote = nil
        }

        // If CAMeL and LLM agree with high confidence and the LLM omitted case/final harakah, enrich with CAMeL's context vocalization
        // Only when CAMeL's word has the same letters, and never at the cost of harakat printed in the source.
        let finalVocalized: String
        if agreement == "agreed" && !top.diac.isEmpty && base.vocalized.count <= top.diac.count
            && Self.bareArabicSkeleton(top.diac) == Self.bareArabicSkeleton(base.vocalized) {
            finalVocalized = sourceWord.isEmpty ? top.diac : Self.preservePrintedHarakat(modelVoc: top.diac, sourceWord: sourceWord)
        } else {
            finalVocalized = base.vocalized
        }

        return ContextualWordAnalysis(
            selectedParseIndex: base.selectedParseIndex,
            vocalized: finalVocalized,
            partOfSpeech: base.partOfSpeech,
            arabicTag: base.arabicTag,
            root: base.root,
            meaningHere: base.meaningHere,
            contextNote: base.contextNote,
            actingOnIt: base.actingOnIt,
            syntaxRole: base.syntaxRole,
            arguments: base.arguments,
            clauseTranslation: base.clauseTranslation,
            ambiguityNote: Self.mergeNotes(base.ambiguityNote, extraNotes),
            morphVerified: base.morphVerified || agreement == "agreed",
            diacritizedLine: diacLine.isEmpty ? nil : diacLine,
            camelConfidence: conf,
            camelAgreement: agreement,
            camelAlternative: altNote
        )
    }

    /// Fills the line-level fields from an earlier word's analysis of the same line, writing this word's own
    /// vocalization into the stored line so it improves with every word clicked.
    /// When the model wrote no "Why here" note but the page's reading context lists a short fixed phrase containing this
    /// word (سبقه الحدث، يجهر بالقراءة), show the phrase and its meaning: the word is read as part of that phrase here.
    func withPhraseNote(from context: ReadingContext?, sourceWord: String) -> ContextualWordAnalysis {
        guard (contextNote ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, let context else { return self }
        func keys(_ w: String) -> Set<String> {
            let bare = Self.bareArabicSkeleton(w.trimmingCharacters(in: CharacterSet(charactersIn: "«»\"'،.؛:!؟()[]")))
            guard !bare.isEmpty else { return [] }
            var out: Set<String> = [bare]
            if let f = bare.first, "وف".contains(f), bare.count > 2 { out.insert(String(bare.dropFirst())) }
            return out
        }
        let target = keys(sourceWord)
        guard !target.isEmpty else { return self }
        guard let term = context.terms.first(where: { t in
            let words = t.ar.split(separator: " ").map(String.init).filter { !$0.isEmpty }
            return (2...3).contains(words.count) && words.contains { !keys($0).isDisjoint(with: target) }
        }) else { return self }
        return ContextualWordAnalysis(
            selectedParseIndex: selectedParseIndex, vocalized: vocalized, partOfSpeech: partOfSpeech, arabicTag: arabicTag,
            root: root, meaningHere: meaningHere,
            contextNote: "Read as one phrase here: «\(term.ar)» = \(term.en).",
            actingOnIt: actingOnIt, syntaxRole: syntaxRole, arguments: arguments, clauseTranslation: clauseTranslation,
            ambiguityNote: ambiguityNote, morphVerified: morphVerified, diacritizedLine: diacritizedLine,
            camelConfidence: camelConfidence, camelAgreement: camelAgreement, camelAlternative: camelAlternative
        )
    }

    /// A noun straight after في / إلى / عن / على is genitive, but the model sometimes keeps a habitual accusative fatha
    /// (في دفعَها). Fixes only endings that are never genitive:
    /// - a damma or fatha on the case letter before an attached pronoun (ـَها -> ـِها, ـَهُ -> ـِهِ, ـُهُم -> ـِهِم);
    /// - a final damma, or a final fatha on a word with ال (a bare fatha may be a diptote: في مساجدَ);
    /// - nunation ـٌ / ـًا -> ـٍ.
    /// Dual and plural endings, long-vowel endings and verbs are left alone.
    func withGenitiveEnding(afterPreposition preposition: String?) -> ContextualWordAnalysis {
        guard preposition != nil, !vocalized.isEmpty, vocalized != "—" else { return self }
        let pos = partOfSpeech.lowercased()
        let nounish = pos.contains("noun") || pos.contains("adjective") || pos.contains("participle")
            || arabicTag.contains("اسم") || arabicTag.contains("مصدر") || arabicTag.contains("صفة")
        // "Verbal Noun" starts with "verb" too, so only a label without "noun" counts as a verb.
        let verb = (pos.hasPrefix("verb") && !pos.contains("noun")) || arabicTag.hasPrefix("فعل")
        guard nounish, !verb else { return self }
        guard let fixed = Self.genitiveVocalization(vocalized), fixed != vocalized else { return self }
        return ContextualWordAnalysis(
            selectedParseIndex: selectedParseIndex, vocalized: fixed, partOfSpeech: partOfSpeech, arabicTag: arabicTag,
            root: root, meaningHere: meaningHere, contextNote: contextNote,
            actingOnIt: actingOnIt, syntaxRole: syntaxRole, arguments: arguments, clauseTranslation: clauseTranslation,
            ambiguityNote: ambiguityNote, morphVerified: morphVerified, diacritizedLine: diacritizedLine,
            camelConfidence: camelConfidence, camelAgreement: camelAgreement, camelAlternative: camelAlternative
        )
    }

    static func genitiveVocalization(_ word: String) -> String? {
        let fatha: Unicode.Scalar = "\u{064E}", damma: Unicode.Scalar = "\u{064F}", kasra: Unicode.Scalar = "\u{0650}"
        let fathatan: Unicode.Scalar = "\u{064B}", dammatan: Unicode.Scalar = "\u{064C}", kasratan: Unicode.Scalar = "\u{064D}"
        func isMark(_ s: Unicode.Scalar) -> Bool { (0x064B...0x065F).contains(s.value) || s.value == 0x0670 }
        // Group into letters with their marks.
        var letters: [(base: Unicode.Scalar, marks: [Unicode.Scalar])] = []
        for s in word.unicodeScalars {
            if isMark(s), !letters.isEmpty { letters[letters.count - 1].marks.append(s) }
            else if !isMark(s) { letters.append((s, [])) }
        }
        guard letters.count >= 2 else { return nil }
        func render() -> String {
            String(String.UnicodeScalarView(letters.flatMap { [$0.base] + $0.marks }))
        }
        func swapVowel(at i: Int, allowFatha: Bool) -> Bool {
            if let j = letters[i].marks.firstIndex(where: { $0 == damma || (allowFatha && $0 == fatha) }) {
                letters[i].marks[j] = kasra
                return true
            }
            return false
        }
        let bases = String(String.UnicodeScalarView(letters.map(\.base)))
        // Attached pronouns: the case vowel sits on the letter before them; ه / هم / هما / هن harmonise to kasra after it.
        let pronouns: [(suffix: String, harmonises: Bool)] = [
            ("هما", true), ("هم", true), ("هن", true), ("ها", false), ("كما", false), ("كم", false), ("كن", false), ("نا", false), ("ه", true),
        ]
        for p in pronouns where bases.hasSuffix(p.suffix) && letters.count > p.suffix.count + 1 {
            let h = letters.count - p.suffix.count
            let caseIdx = h - 1
            // The suffix counts as a pronoun only when voweled like one (هَا، هُمْ، كُمْ، هُ): in الحُكْم، فَهْم، وَجْه the
            // same letters are radicals and carry sukun or nothing.
            // A lone ه only after a non-genitive vowel is هُ; a final هِ may be a radical already in the genitive (شَبَهِ).
            let pronounVowels: [Unicode.Scalar] = p.suffix == "ه" ? [damma] : [fatha, damma, kasra]
            guard letters[h].marks.contains(where: { pronounVowels.contains($0) }) else { continue }
            // A long vowel or sukun before the pronoun carries no case vowel (فِيهِ، أَبِيهِ، عَلَيْهِ).
            if ["ا", "و", "ي", "ى"].contains(letters[caseIdx].base) { return nil }
            guard swapVowel(at: caseIdx, allowFatha: true) else { return nil }
            if p.harmonises, let j = letters[h].marks.firstIndex(of: damma) { letters[h].marks[j] = kasra }
            return render()
        }
        // No pronoun: the case vowel is on the last letter.
        var last = letters.count - 1
        if letters[last].base == "ا", last > 0, letters[last - 1].marks.contains(fathatan) {
            // كِتابًا -> كِتابٍ: the alif only carries the accusative nunation.
            letters.removeLast(); last -= 1
            if let j = letters[last].marks.firstIndex(of: fathatan) { letters[last].marks[j] = kasratan }
            return render()
        }
        if ["ا", "ى", "و", "ي"].contains(letters[last].base) { return nil }
        // Dual / sound plural نون (ـانِ، ـونَ، ـينَ): the case is in the long vowel, not here.
        if letters[last].base == "ن", ["ا", "و", "ي"].contains(letters[last - 1].base) { return nil }
        if let j = letters[last].marks.firstIndex(where: { $0 == dammatan || $0 == fathatan }) {
            letters[last].marks[j] = kasratan
            return render()
        }
        let definite = bases.hasPrefix("ال") || bases.hasPrefix("وال") || bases.hasPrefix("فال") || bases.hasPrefix("ٱل")
        return swapVowel(at: last, allowFatha: definite) ? render() : nil
    }

    func withClause(_ clause: ClauseContext, sourceWord: String) -> ContextualWordAnalysis {
        var line = clause.vocalized
        let src = Self.bareArabicSkeleton(sourceWord)
        if let l = line, !src.isEmpty, !vocalized.isEmpty, vocalized != "—", Self.bareArabicSkeleton(vocalized) == src {
            let trimSet = CharacterSet(charactersIn: "«»\"'،.؛:!؟()[]")
            line = l.components(separatedBy: " ").map { tok in
                let core = tok.trimmingCharacters(in: trimSet)
                guard !core.isEmpty, Self.bareArabicSkeleton(core) == src else { return tok }
                return tok.replacingOccurrences(of: core, with: vocalized)
            }.joined(separator: " ")
        }
        return ContextualWordAnalysis(
            selectedParseIndex: selectedParseIndex,
            vocalized: vocalized,
            partOfSpeech: partOfSpeech,
            arabicTag: arabicTag,
            root: root,
            meaningHere: meaningHere,
            contextNote: contextNote,
            actingOnIt: actingOnIt,
            syntaxRole: syntaxRole,
            arguments: arguments,
            clauseTranslation: clauseTranslation.isEmpty ? clause.translation : clauseTranslation,
            ambiguityNote: ambiguityNote,
            morphVerified: morphVerified,
            diacritizedLine: (diacritizedLine?.isEmpty == false) ? diacritizedLine : line,
            camelConfidence: camelConfidence,
            camelAgreement: camelAgreement,
            camelAlternative: camelAlternative
        )
    }

    private func withNotesAppended(_ notes: [String]) -> ContextualWordAnalysis {
        guard !notes.isEmpty else { return self }
        return ContextualWordAnalysis(
            selectedParseIndex: selectedParseIndex,
            vocalized: vocalized,
            partOfSpeech: partOfSpeech,
            arabicTag: arabicTag,
            root: root,
            meaningHere: meaningHere,
            contextNote: contextNote,
            actingOnIt: actingOnIt,
            syntaxRole: syntaxRole,
            arguments: arguments,
            clauseTranslation: clauseTranslation,
            ambiguityNote: Self.mergeNotes(ambiguityNote, notes),
            morphVerified: morphVerified,
            diacritizedLine: diacritizedLine,
            camelConfidence: camelConfidence,
            camelAgreement: camelAgreement,
            camelAlternative: camelAlternative
        )
    }

    private static func mergeNotes(_ existing: String?, _ extras: [String]) -> String? {
        let parts = ([existing].compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }) + extras
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }

    private static func camelAgreesWithAnalysis(top: CamelParse, analysis: ContextualWordAnalysis) -> Bool {
        let posEn = analysis.partOfSpeech.lowercased()
        let posAr = analysis.arabicTag

        let llmIsVerb = posEn.contains("verb") && !posEn.contains("verbal noun") && !posEn.contains("adverb")
            || (posAr.contains("فعل") && !posAr.contains("مصدر") && !posAr.contains("اسم"))
        let llmIsNoun = posEn.contains("noun") || posEn.contains("adj") || posEn.contains("participle")
            || posAr.contains("اسم") || posAr.contains("مصدر") || posAr.contains("صفة")

        if top.pos == "verb" {
            guard llmIsVerb else { return false }
            // Check tense agreement
            if top.aspect == "i" && (posEn.contains("past") || posAr.contains("ماض")) { return false }
            if top.aspect == "p" && (posEn.contains("present") || posAr.contains("مضارع")) { return false }
            if top.aspect == "c" && !(posEn.contains("imperative") || posAr.contains("أمر")) { return false }
            // Check voice agreement
            if top.voice == "p" && (posEn.contains("active") || posAr.contains("للمعلوم")) { return false }
            if top.voice == "a" && (posEn.contains("passive") || posAr.contains("للمجهول")) { return false }
            return true
        }

        if top.pos.hasPrefix("noun") || top.pos.hasPrefix("adj") {
            return llmIsNoun || !llmIsVerb
        }

        // Particles, prepositions, pronouns, conjunctions
        return !llmIsVerb
    }

    /// Anchors mechanical morphology (tense, voice, form, root) against the selected Buckwalter parse
    /// while leaving classical meaning, idioms, modifiers, and deeper nuances free.
    /// If `selectedParseIndex` is nil (escape hatch), returns the LLM's full analysis untouched.
    func anchored(with candidates: [BuckwalterCandidate], sourceWord: String = "") -> ContextualWordAnalysis {
        guard let idx = selectedParseIndex, candidates.indices.contains(idx) else {
            return self
        }
        let chosen = candidates[idx]
        // Buckwalter's root strings are hamza-folded ("ا ج ر"); keep the model's spelling ("أ ج ر") when it is the same root.
        let lockedRoot: String? = {
            guard let bw = chosen.root, !bw.isEmpty else { return self.root }
            if let mine = self.root, !mine.isEmpty, Self.bareArabicSkeleton(mine) == Self.bareArabicSkeleton(bw) { return mine }
            return bw
        }()

        if chosen.isSyntheticImperative {
            // An imperative reading added because its letters match a listed past form: there is no table vocalization
            // to lock to, so the model's harakat stand; only the labels and root come from the candidate.
            return ContextualWordAnalysis(
                selectedParseIndex: idx,
                vocalized: self.vocalized == "—" ? chosen.vocalized : self.vocalized,
                partOfSpeech: chosen.englishPOS,
                arabicTag: chosen.arabicTag,
                root: lockedRoot,
                meaningHere: self.meaningHere,
                contextNote: self.contextNote,
                actingOnIt: self.actingOnIt,
                syntaxRole: self.syntaxRole,
                arguments: self.arguments,
                clauseTranslation: self.clauseTranslation,
                ambiguityNote: self.ambiguityNote,
                morphVerified: false,
                diacritizedLine: self.diacritizedLine
            )
        }

        if chosen.isVerb {
            // Do not overwrite an explicit classical Passive reading (e.g. printed فَلُدِغَ / نُشِطَ)
            // when Buckwalter only lists an Active stem — check POS, Arabic tag, syntaxRole, arguments,
            // AND explicit printed passive harakat (damma followed by kasra in the source word).
            let roleLower = self.syntaxRole.lowercased()
            let argsText = self.arguments.map { "\($0.relation.lowercased()) \($0.note?.lowercased() ?? "")" }.joined(separator: " ")
            let llmSaidPassive =
                self.partOfSpeech.lowercased().contains("passive") ||
                self.arabicTag.contains("مبني للمجهول") ||
                roleLower.contains("passive") ||
                self.syntaxRole.contains("مبني للمجهول") ||
                argsText.contains("deputy subject") ||
                argsText.contains("نائب فاعل")
            let sourceHasPrintedPassive = Self.hasExplicitPassiveHarakat(sourceWord)
            let bwIsActive = chosen.englishPOS.lowercased().contains("active") || chosen.arabicTag.contains("مبني للمعلوم")
            if (llmSaidPassive || sourceHasPrintedPassive) && bwIsActive {
                // Swap an explicit "Active" for "Passive" instead of appending, so labels never read "Active … Passive".
                // The model may leave its labels empty for a verb parse (the prompt says the app takes them from the
                // parse), so start from the parse's own labels then.
                let basePOS = self.partOfSpeech.isEmpty ? chosen.englishPOS : self.partOfSpeech
                let baseAr = self.arabicTag.isEmpty ? chosen.arabicTag : self.arabicTag
                let posLower = basePOS.lowercased()
                let upgradedPOS = posLower.contains("passive")
                    ? basePOS
                    : posLower.contains("active")
                        ? basePOS.replacingOccurrences(of: "active", with: "Passive", options: .caseInsensitive)
                        : (basePOS.isEmpty ? "Verb · Passive" : "\(basePOS) · Passive")
                let upgradedAr = baseAr.contains("مبني للمجهول")
                    ? baseAr
                    : baseAr.contains("مبني للمعلوم")
                        ? baseAr.replacingOccurrences(of: "مبني للمعلوم", with: "مبني للمجهول")
                        : (baseAr.isEmpty ? "فعل مبني للمجهول" : "\(baseAr) (مبني للمجهول)")
                return ContextualWordAnalysis(
                    selectedParseIndex: idx,
                    vocalized: self.vocalized == "—" ? chosen.vocalized : self.vocalized,
                    partOfSpeech: upgradedPOS,
                    arabicTag: upgradedAr,
                    root: lockedRoot,
                    meaningHere: self.meaningHere,
                    contextNote: self.contextNote,
                    actingOnIt: self.actingOnIt,
                    syntaxRole: self.syntaxRole,
                    arguments: self.arguments,
                    clauseTranslation: self.clauseTranslation,
                    ambiguityNote: self.ambiguityNote,
                    morphVerified: true,
                    diacritizedLine: self.diacritizedLine
                )
            }
            // Keep the model's harakat (incl. the final mood/case vowel Buckwalter leaves off) when they spell the same
            // letters and never contradict a haraka Buckwalter gives. String.hasPrefix compares grapheme clusters, so
            // يُفْسِد was never a prefix of يُفْسِدُهَا: that check silently dropped the iʿrāb vowel.
            let lockedVocalized = Self.vocalizationAgrees(model: self.vocalized, candidate: chosen.vocalized) ? self.vocalized : chosen.vocalized
            return ContextualWordAnalysis(
                selectedParseIndex: idx,
                vocalized: lockedVocalized,
                partOfSpeech: chosen.englishPOS,
                arabicTag: chosen.arabicTag,
                root: lockedRoot,
                meaningHere: self.meaningHere,
                contextNote: self.contextNote,
                actingOnIt: self.actingOnIt,
                syntaxRole: self.syntaxRole,
                arguments: self.arguments,
                clauseTranslation: self.clauseTranslation,
                ambiguityNote: self.ambiguityNote,
                morphVerified: true,
                diacritizedLine: self.diacritizedLine
            )
        }

        if chosen.isNoun {
            // Keep LLM's finer noun subtype (e.g. مصدر / اسم فاعل) unless it contradicted Buckwalter by calling it a Verb
            // ("Verbal Noun" / "Adverb" are not verbs).
            let llmSaidVerb = Self.labelSaysVerb(en: self.partOfSpeech, ar: self.arabicTag)
            let finalPOS = (llmSaidVerb || self.partOfSpeech.isEmpty) ? chosen.englishPOS : self.partOfSpeech
            let finalAr = (llmSaidVerb || self.arabicTag.isEmpty) ? chosen.arabicTag : self.arabicTag
            return ContextualWordAnalysis(
                selectedParseIndex: idx,
                vocalized: self.vocalized == "—" ? chosen.vocalized : self.vocalized,
                partOfSpeech: finalPOS,
                arabicTag: finalAr,
                root: lockedRoot,
                meaningHere: self.meaningHere,
                contextNote: self.contextNote,
                actingOnIt: self.actingOnIt,
                syntaxRole: self.syntaxRole,
                arguments: self.arguments,
                clauseTranslation: self.clauseTranslation,
                ambiguityNote: self.ambiguityNote,
                morphVerified: true,
                diacritizedLine: self.diacritizedLine
            )
        }

        // Particle / function word
        let llmSaidVerb = Self.labelSaysVerb(en: self.partOfSpeech, ar: self.arabicTag)
        return ContextualWordAnalysis(
            selectedParseIndex: idx,
            vocalized: self.vocalized == "—" ? chosen.vocalized : self.vocalized,
            partOfSpeech: (llmSaidVerb || self.partOfSpeech.isEmpty) ? chosen.englishPOS : self.partOfSpeech,
            arabicTag: (llmSaidVerb || self.arabicTag.isEmpty) ? chosen.arabicTag : self.arabicTag,
            root: lockedRoot,
            meaningHere: self.meaningHere,
            contextNote: self.contextNote,
            actingOnIt: self.actingOnIt,
            syntaxRole: self.syntaxRole,
            arguments: self.arguments,
            clauseTranslation: self.clauseTranslation,
            ambiguityNote: self.ambiguityNote,
            morphVerified: true,
            diacritizedLine: self.diacritizedLine
        )
    }

    /// Deterministic display & fidelity post-guard:
    /// 1. Ensures `vocalized` is a single word matching `sourceWord` (recovers from phrase/clause spillover).
    /// 2. Preserves explicit printed harakat on `sourceWord` verbatim (e.g. `فلُدِغَ` never drifts to `فُلِدِغَ`).
    /// 3. Fixes feminine past `-تْ` tense slips (e.g. `مِيطَتْ` / `حُمَّتْ` mislabeled as imperfect/present).
    private func sanitizedForDisplay(sourceWord: String) -> ContextualWordAnalysis {
        let cleanSource = sourceWord.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanSource.isEmpty else { return self }

        let srcNorm = Self.bareArabicSkeleton(cleanSource)
        var fixedVoc = vocalized.trimmingCharacters(in: .whitespacesAndNewlines)

        // 1. Single-word spillover recovery
        if fixedVoc.isEmpty || fixedVoc == "—" || fixedVoc.contains(where: \.isWhitespace)
            || (!srcNorm.isEmpty && Self.bareArabicSkeleton(fixedVoc) != srcNorm && fixedVoc.count > cleanSource.count + 6) {
            let pool = (fixedVoc + " " + (diacritizedLine ?? ""))
                .components(separatedBy: .whitespacesAndNewlines)
            let trimSet = CharacterSet(charactersIn: "«»\"'،.؛:!؟()[]")
            if let hit = pool
                .map({ $0.trimmingCharacters(in: trimSet) })
                .first(where: { !srcNorm.isEmpty && Self.bareArabicSkeleton($0) == srcNorm }) {
                fixedVoc = hit
            } else if fixedVoc.contains(where: \.isWhitespace) || fixedVoc == "—" || fixedVoc.isEmpty {
                fixedVoc = cleanSource
            }
        }

        // 2. Letter-by-letter printed-harakat preservation
        fixedVoc = Self.preservePrintedHarakat(modelVoc: fixedVoc, sourceWord: cleanSource)

        // 3. Feminine past `-تْ` tense guard (cannot be present/imperfect without imperfect prefix ي/ت/أ/ن).
        // The prefix is checked after the conjunction/particle proclitics و ف ل س, so فيسكت / وتموت stay present.
        var fixedPosEn = partOfSpeech
        var fixedPosAr = arabicTag
        let vocNorm = Self.bareArabicSkeleton(fixedVoc)
        let endsPastFemTa = fixedVoc.hasSuffix("تْ") || fixedVoc.hasSuffix("تِ") || fixedVoc.hasSuffix("ت")
        let startsImperfectPrefix = Self.imperfectPrefixCandidates(vocNorm).contains { "يتان".contains($0) }
        if endsPastFemTa && !startsImperfectPrefix && vocNorm.count >= 3 {
            let lower = fixedPosEn.lowercased()
            if lower.contains("imperfect") || lower.contains("present") {
                fixedPosEn = fixedPosEn
                    .replacingOccurrences(of: "Imperfect", with: "Past")
                    .replacingOccurrences(of: "Present", with: "Past")
                    .replacingOccurrences(of: "imperfect", with: "past", options: .caseInsensitive)
                    .replacingOccurrences(of: "present", with: "past", options: .caseInsensitive)
                fixedPosAr = fixedPosAr.replacingOccurrences(of: "مضارع", with: "ماضٍ")
            }
        }

        if fixedVoc == vocalized && fixedPosEn == partOfSpeech && fixedPosAr == arabicTag {
            return self
        }
        return ContextualWordAnalysis(
            selectedParseIndex: selectedParseIndex,
            vocalized: fixedVoc,
            partOfSpeech: fixedPosEn,
            arabicTag: fixedPosAr,
            root: root,
            meaningHere: meaningHere,
            contextNote: contextNote,
            actingOnIt: actingOnIt,
            syntaxRole: syntaxRole,
            arguments: arguments,
            clauseTranslation: clauseTranslation,
            ambiguityNote: ambiguityNote,
            morphVerified: morphVerified,
            diacritizedLine: diacritizedLine,
            camelConfidence: camelConfidence,
            camelAgreement: camelAgreement,
            camelAlternative: camelAlternative
        )
    }

    static func bareArabicSkeleton(_ s: String) -> String {
        let filtered = s.unicodeScalars.filter { sc in
            let v = sc.value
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

    /// True when `clause` contains an orthographic match for `word` (allowing attached proclitics وَ/فَ/بِـ/لِـ/كَـ and الـ).
    static func clauseContainsWord(_ clause: String, word: String) -> Bool {
        func variants(for bare: String) -> Set<String> {
            guard !bare.isEmpty else { return [] }
            var out: Set<String> = [bare]
            let proclitics: [Character] = ["و", "ف", "ب", "ل", "ك"]
            if let first = bare.first, proclitics.contains(first), bare.count >= 4 {
                let tail = String(bare.dropFirst())
                out.insert(tail)
                if tail.hasPrefix("ال"), tail.count >= 5 { out.insert(String(tail.dropFirst(2))) }
            }
            if bare.hasPrefix("ال"), bare.count >= 5 {
                out.insert(String(bare.dropFirst(2)))
            }
            return out
        }
        let targetVariants = variants(for: bareArabicSkeleton(word))
        guard !targetVariants.isEmpty else { return false }
        for tok in clause.components(separatedBy: .whitespacesAndNewlines) where !tok.isEmpty {
            let tokVariants = variants(for: bareArabicSkeleton(tok))
            if !tokVariants.isDisjoint(with: targetVariants) { return true }
        }
        return false
    }

    private static func splitArabicLetters(_ s: String) -> [(base: UnicodeScalar, marks: String)] {
        var out: [(base: UnicodeScalar, marks: String)] = []
        for sc in s.unicodeScalars {
            let v = sc.value
            if (0x064B...0x065F).contains(v) || v == 0x0670 {
                if !out.isEmpty {
                    out[out.count - 1].marks.unicodeScalars.append(sc)
                }
            } else {
                out.append((base: sc, marks: ""))
            }
        }
        return out
    }

    private static func preservePrintedHarakat(modelVoc: String, sourceWord: String) -> String {
        guard bareArabicSkeleton(modelVoc) == bareArabicSkeleton(sourceWord) else { return modelVoc }
        let srcL = splitArabicLetters(sourceWord)
        let modL = splitArabicLetters(modelVoc)
        guard srcL.count == modL.count, !srcL.isEmpty else { return modelVoc }
        var out = ""
        for i in 0..<srcL.count {
            var marks = srcL[i].marks.isEmpty ? modL[i].marks : srcL[i].marks
            // If unvoweled prefix ف/و precedes a letter with printed damma (فلُدِغَ), prevent فُ drift
            if i == 0 && srcL[i].marks.isEmpty
                && (srcL[i].base.value == 0x0641 || srcL[i].base.value == 0x0648)
                && srcL.count > 1 && srcL[1].marks.unicodeScalars.contains(where: { $0.value == 0x064F })
                && marks == "\u{064F}" {
                marks = "\u{064E}"
            }
            out.unicodeScalars.append(srcL[i].base)
            out += marks
        }
        return out
    }

    /// True for a verb label; "Verbal Noun", "Adverb", "مصدر" and "اسم فعل"-style noun labels are not verbs.
    static func labelSaysVerb(en: String, ar: String) -> Bool {
        let e = en.lowercased()
        let enVerb = e.contains("verb") && !e.contains("verbal noun") && !e.contains("adverb")
        let arVerb = ar.contains("فعل") && !ar.contains("مصدر") && !ar.contains("اسم")
        return enVerb || arVerb
    }

    /// First letters a verb's imperfect prefix could be, skipping up to two proclitics (و/ف then ل/س).
    /// `bare` is a skeleton from `bareArabicSkeleton` (hamza seats already folded to ا).
    static func imperfectPrefixCandidates(_ bare: String) -> [Character] {
        var out: [Character] = []
        var rest = Substring(bare)
        if let f = rest.first { out.append(f) }
        if let f = rest.first, "وف".contains(f), rest.count > 3 { rest = rest.dropFirst(); out.append(rest.first!) }
        if let f = rest.first, "لس".contains(f), rest.count > 3 { rest = rest.dropFirst(); out.append(rest.first!) }
        return out
    }

    /// Detects explicit printed Arabic past-passive vocalization (`ُ ... ِ`, e.g. `فَلُدِغَ`, `لُدِغ`, `نُشِطَ`)
    /// on the stem so Active-only Buckwalter tables never revert printed passives.
    /// The same u…i shape is also the ACTIVE imperfect of Forms II–IV (`يُكْرِمُ`, `يُعَلِّمُ`, `تُقَاتِلُ`), so a damma on an
    /// imperfect prefix (after optional و/ف/ل/س) or an indicative final damma does not count.
    static func hasExplicitPassiveHarakat(_ word: String) -> Bool {
        let letters = splitArabicLetters(word.trimmingCharacters(in: .whitespacesAndNewlines))
            .filter { (0x0621...0x064A).contains($0.base.value) }
        guard letters.count >= 3 else { return false }
        let damma = "\u{064F}", kasra = "\u{0650}"
        // Skip proclitics: a و/ف with fatha or no mark, then an optional ل/س with a fatha/kasra or no mark.
        var i = 0
        if "وف".unicodeScalars.contains(letters[i].base), !letters[i].marks.contains(damma), letters.count - i > 3 { i += 1 }
        if "لس".unicodeScalars.contains(letters[i].base), !letters[i].marks.contains(damma), letters.count - i > 3,
           "يتأن".unicodeScalars.contains(letters[i + 1].base) { i += 1 }
        let stem = Array(letters[i...])
        guard let d = stem.firstIndex(where: { $0.marks.contains(damma) }) else { return false }
        // Imperfect prefix carrying damma: يُفْعِلُ is active Form II–IV; the passive imperfect is يُفْعَلُ (no kasra).
        if d == 0, "يتأن".unicodeScalars.contains(stem[0].base) {
            if stem[0].base == "ي" { return false }
            // تُ / أُ / نُ can also open a past passive (تُرِكَ, أُخِذَ, نُشِطَ); a final damma marks the indicative imperfect.
            if let last = stem.last, last.marks.contains(damma) || last.marks.contains("\u{064C}") { return false }
        }
        return stem[(d + 1)...].contains { $0.marks.contains(kasra) }
    }

    var plainTextSummary: String {
        var lines: [String] = []
        let rootPart = (root?.isEmpty == false) ? " | Root: \(root!)" : ""
        lines.append("\(vocalized) — \(partOfSpeech) (\(arabicTag))\(rootPart)")
        lines.append("Meaning here: \(meaningHere)")
        if let ctxNote = contextNote, !ctxNote.isEmpty {
            lines.append("Why here: \(ctxNote)")
        }
        if !actingOnIt.isEmpty {
            lines.append("Acting on it:")
            for m in actingOnIt {
                lines.append("  • \(m.particle) [\(m.role)]: \(m.effect)")
            }
        }
        lines.append("Syntax role: \(syntaxRole)")
        if !arguments.isEmpty {
            for a in arguments {
                let extra = (a.note?.isEmpty == false) ? " — \(a.note!)" : ""
                lines.append("  • \(a.relation): \(a.arabic)\(extra)")
            }
        }
        lines.append("Clause: \(clauseTranslation)")
        if let amb = ambiguityNote, !amb.isEmpty {
            lines.append("Note: \(amb)")
        }
        return lines.joined(separator: "\n")
    }
}

/// Incremental partial payload emitted while Ollama streams JSON tokens, so the Desk's
/// Grammar Tray can show clause translation and contextual meaning as soon as they finish.
struct PartialWordAnalysis: Codable, Equatable, Sendable {
    let partial: Bool
    let clauseTranslation: String?
    let meaningHere: String?
    let contextNote: String?

    init(clauseTranslation: String? = nil, meaningHere: String? = nil, contextNote: String? = nil) {
        self.partial = true
        self.clauseTranslation = clauseTranslation
        self.meaningHere = meaningHere
        self.contextNote = contextNote
    }
}

extension ContextualWordAnalysis {
    /// Incrementally scans a possibly-truncated JSON object for completed top-level string fields
    /// (`clauseTranslation`, `contextualMeaning`/`meaningHere`, `contextualNote`/`contextNote`).
    /// Ignores nested object/array keys and open/truncated strings so UI renders stay flicker-free.
    static func extractPartialFields(from raw: String) -> PartialWordAnalysis? {
        guard let braceIdx = raw.firstIndex(of: "{") else { return nil }
        var idx = raw.index(after: braceIdx)
        let end = raw.endIndex

        func skipWhitespace() {
            while idx < end, raw[idx].isWhitespace {
                idx = raw.index(after: idx)
            }
        }

        func readJSONString() -> (value: String, closed: Bool)? {
            guard idx < end, raw[idx] == "\"" else { return nil }
            let start = idx
            idx = raw.index(after: idx)
            var escaped = false
            while idx < end {
                let ch = raw[idx]
                if escaped {
                    escaped = false
                } else if ch == "\\" {
                    escaped = true
                } else if ch == "\"" {
                    let close = idx
                    idx = raw.index(after: idx)
                    let slice = String(raw[start...close])
                    if let data = slice.data(using: .utf8),
                       let decoded = try? JSONDecoder().decode(String.self, from: data) {
                        return (decoded.trimmingCharacters(in: .whitespacesAndNewlines), true)
                    }
                    return ("", true)
                }
                idx = raw.index(after: idx)
            }
            return (String(raw[start..<end]), false)
        }

        func skipNestedValue() -> Bool {
            guard idx < end else { return false }
            let open = raw[idx]
            if open == "[" || open == "{" {
                var depth = 0
                var inStr = false
                var escaped = false
                while idx < end {
                    let ch = raw[idx]
                    if inStr {
                        if escaped { escaped = false }
                        else if ch == "\\" { escaped = true }
                        else if ch == "\"" { inStr = false }
                    } else {
                        if ch == "\"" { inStr = true }
                        else if ch == "{" || ch == "[" { depth += 1 }
                        else if ch == "}" || ch == "]" {
                            depth -= 1
                            if depth == 0 {
                                idx = raw.index(after: idx)
                                return true
                            }
                        }
                    }
                    idx = raw.index(after: idx)
                }
                return false
            }
            // Bare primitive (null, true, false, number)
            let tokenStart = idx
            while idx < end, !raw[idx].isWhitespace, raw[idx] != ",", raw[idx] != "}" {
                idx = raw.index(after: idx)
            }
            return idx < end || String(raw[tokenStart..<idx]) == "null"
        }

        var clauseTranslation: String?
        var meaningHere: String?
        var contextNote: String?

        while idx < end {
            skipWhitespace()
            if idx >= end { break }
            let ch = raw[idx]
            if ch == "}" { break }
            if ch == "," {
                idx = raw.index(after: idx)
                continue
            }
            guard ch == "\"" else { break }
            guard let keyRes = readJSONString(), keyRes.closed else { break }
            let key = keyRes.value

            skipWhitespace()
            guard idx < end, raw[idx] == ":" else { break }
            idx = raw.index(after: idx)
            skipWhitespace()
            guard idx < end else { break }

            var strVal: String?
            if raw[idx] == "\"" {
                guard let valRes = readJSONString(), valRes.closed else { break }
                if !valRes.value.isEmpty && valRes.value.lowercased() != "null" {
                    strVal = valRes.value
                }
            } else {
                guard skipNestedValue() else { break }
            }

            switch key {
            case "clauseTranslation", "clause_translation", "translation", "lineTranslation":
                if let strVal { clauseTranslation = strVal }
            case "contextualMeaning", "meaningHere", "meaning_here", "meaning", "gloss":
                if let strVal { meaningHere = strVal }
            case "contextualNote", "contextNote", "context_note", "whyHere":
                contextNote = ContextualWordAnalysis.meaningOnlyNote(strVal)
            default:
                break
            }
        }

        let hasClause = (clauseTranslation?.isEmpty == false)
        let hasMeaning = (meaningHere?.isEmpty == false)
        guard hasClause || hasMeaning else { return nil }
        return PartialWordAnalysis(
            clauseTranslation: clauseTranslation,
            meaningHere: meaningHere,
            contextNote: contextNote
        )
    }
}

private struct DynamicCodingKey: CodingKey {
    var stringValue: String
    var intValue: Int? { nil }
    init?(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { return nil }
}

private extension KeyedDecodingContainer where K == DynamicCodingKey {
    func decodeString(forAnyOf keys: [String]) -> String? {
        for raw in keys {
            guard let k = DynamicCodingKey(stringValue: raw), contains(k) else { continue }
            if let str = try? decodeIfPresent(String.self, forKey: k) {
                let trimmed = str.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty && trimmed.lowercased() != "null" {
                    return trimmed
                }
            }
        }
        return nil
    }

    func decodeInt(forAnyOf keys: [String]) -> Int? {
        for raw in keys {
            guard let k = DynamicCodingKey(stringValue: raw), contains(k) else { continue }
            if let num = try? decodeIfPresent(Int.self, forKey: k) {
                return num
            }
            if let str = try? decodeIfPresent(String.self, forKey: k),
               let parsed = Int(str.trimmingCharacters(in: .whitespacesAndNewlines)) {
                return parsed
            }
        }
        return nil
    }

    func decodeArray<T: Decodable>(_ type: T.Type, forAnyOf keys: [String]) -> [T] {
        for raw in keys {
            guard let k = DynamicCodingKey(stringValue: raw), contains(k) else { continue }
            if let arr = try? decodeIfPresent([T].self, forKey: k) {
                return arr
            }
        }
        return []
    }
}

import Foundation
import FoundationModels

enum ScholarAction: Identifiable {
    case analyzeInContext(word: String, line: String, surrounding: String, bypassCache: Bool = false)
    case summarizeEntry
    case explainArabicDict
    case draftFlashcard
    case customQuestion(question: String, passage: String)

    var id: String {
        switch self {
        case .analyzeInContext(let word, let line, _, _): return "ctx:\(word):\(line.prefix(32))"
        case .summarizeEntry: return "summarize"
        case .explainArabicDict: return "explain-ar"
        case .draftFlashcard: return "flashcard"
        case .customQuestion(let q, _): return "q:\(q)"
        }
    }

    var title: String {
        switch self {
        case .analyzeInContext(let word, _, _, _): return "Context · \(word)"
        case .summarizeEntry: return "Entry TL;DR"
        case .explainArabicDict: return "Unpack Classical Arabic"
        case .draftFlashcard: return "Draft Flashcard"
        case .customQuestion(let q, _): return q
        }
    }
}

enum ScholarPrompts {
    /// Builds a native FoundationModels `GenerationSchema` dynamically (no Xcode macro plugin required),
    /// guaranteeing 100% schema-valid structured JSON output from Apple On-Device Intelligence.
    static func buildAppleGenerationSchema() throws -> GenerationSchema {
        let str = DynamicGenerationSchema(type: String.self)
        let modifierSchema = DynamicGenerationSchema(
            name: "ModifierItem",
            description: "Particle or preposition directly acting on or collocating with the target word",
            properties: [
                .init(name: "particle", description: "Arabic particle or preposition (e.g. لا or على)", schema: str),
                .init(name: "role", description: "Short English grammatical role", schema: str),
                .init(name: "effect", description: "How it changes the word's meaning or grammar here", schema: str)
            ]
        )
        let argSchema = DynamicGenerationSchema(
            name: "GrammarArgument",
            description: "Key grammatical partner tied to the word (فاعل, نائب فاعل, مفعول به, مضاف إليه)",
            properties: [
                .init(name: "relation", description: "English + Arabic relation label", schema: str),
                .init(name: "arabic", description: "Arabic word or phrase filling that role", schema: str),
                .init(name: "note", description: "Optional brief note", schema: str, isOptional: true)
            ]
        )
        let rootSchema = DynamicGenerationSchema(
            name: "ContextualWordAnalysis",
            description: "Concise Arabic word-in-context lexical and grammatical breakdown",
            properties: [
                .init(name: "selectedParseIndex", description: "Index of the matching verified Buckwalter parse (0..5), or omit if none fits", schema: DynamicGenerationSchema(type: Int.self), isOptional: true),
                .init(name: "vocalized", description: "Target Arabic word vocalized with harakat as read here", schema: str),
                .init(name: "partOfSpeech", description: "Compact English morphology tag including verb form I-X", schema: str),
                .init(name: "arabicTag", description: "Short Arabic grammatical label", schema: str),
                .init(name: "root", description: "Spaced Arabic root letters e.g. ف ر ض", schema: str, isOptional: true),
                .init(name: "meaningHere", description: "Natural English meaning of this target word in context (<= 12 words; use the discipline's technical sense when the genre calls for it)", schema: str),
                .init(name: "contextNote", description: "1-2 sentences ONLY if context, technical genre, or a particle shifts the MEANING from the dictionary default (never about voice, tense or grammar); otherwise omit", schema: str, isOptional: true),
                .init(name: "actingOnIt", description: "Particles or governing prepositions (before or after) shifting meaning or grammar", schema: DynamicGenerationSchema(arrayOf: DynamicGenerationSchema(referenceTo: "ModifierItem"), maximumElements: 4)),
                .init(name: "syntaxRole", description: "Concise i'rab role of this target word in the clause", schema: str),
                .init(name: "arguments", description: "Key grammatical partners tied to this word", schema: DynamicGenerationSchema(arrayOf: DynamicGenerationSchema(referenceTo: "GrammarArgument"), maximumElements: 4)),
                .init(name: "clauseTranslation", description: "Natural English translation of the complete clause", schema: str),
                .init(name: "ambiguityNote", description: "Brief caveat only if unvoweled text is genuinely ambiguous", schema: str, isOptional: true)
            ]
        )
        return try GenerationSchema(root: rootSchema, dependencies: [modifierSchema, argSchema])
    }

    /// Keys are intentionally named so Ollama's alphabetical JSON-schema generation follows natural
    /// human reasoning order: translate clause -> contextual meaning -> modifiers -> pick Buckwalter parse -> POS -> syntax -> vocalized.
    /// `includeClause: false` drops the two line-level keys when an earlier word of the line already produced them.
    static func analysisJSONSchema(includeClause: Bool = true) -> [String: Any] {
        var schema = fullAnalysisJSONSchema()
        guard !includeClause else { return schema }
        let lineKeys: Set<String> = ["clauseTranslation", "vocalizedClause"]
        schema["required"] = (schema["required"] as? [String] ?? []).filter { !lineKeys.contains($0) }
        if var props = schema["properties"] as? [String: Any] {
            lineKeys.forEach { props.removeValue(forKey: $0) }
            schema["properties"] = props
        }
        return schema
    }

    private static func fullAnalysisJSONSchema() -> [String: Any] {
        [
            "type": "object",
            "additionalProperties": false,
            "required": [
                "clauseTranslation",
                "contextualMeaning",
                "contextualNote",
                "modifiersActingOnIt",
                "parseIndex",
                "posArabic",
                "posEnglish",
                "root",
                "syntaxArguments",
                "syntaxRole",
                "uncertaintyNote",
                "vocalized",
                "vocalizedClause"
            ],
            "properties": [
                "clauseTranslation": [
                    "type": "string",
                    "description": "Crisp, natural English translation of ONLY the complete clause containing Target Word (honor the Reading Context's genre & technical terms; if Target Line spans adjacent clauses across ، or ﴿…﴾, ignore the unrelated clause)."
                ],
                "contextualMeaning": [
                    "type": "string",
                    "description": "Natural English meaning (<= 12 words) of ONLY the target word itself in this passage, using the discipline's technical term when genre calls for it (e.g. a fiqh, hadith or tafsir term of art). NEVER include neighboring words; hyper-literal senses stay in the dictionary."
                ],
                "contextualNote": [
                    "type": ["string", "null"],
                    "description": "1-2 short sentences written ONLY when context, a technical/discipline sense, or an attached/governing particle shifts the meaning from the usual dictionary sense (state the usual sense and why it differs here). It is about meaning only: never note voice, tense, form or iʿrāb. Must be null when the ordinary dictionary sense applies."
                ],
                "modifiersActingOnIt": [
                    "type": "array",
                    "description": "Preceding/attached particles (لا، لم، prefixed لِـ/بِـ/كَـ) OR following governing prepositions (تعدية, e.g. ذهب بـ، قام إلى) acting on or collocating with the target word. Max 3 items; `effect` MUST state the exact meaning change or direction caused.",
                    "items": [
                        "type": "object",
                        "additionalProperties": false,
                        "required": ["particle", "role", "effect"],
                        "properties": [
                            "particle": ["type": "string"],
                            "role": ["type": "string"],
                            "effect": ["type": "string"]
                        ]
                    ]
                ],
                "parseIndex": [
                    "type": ["integer", "null"],
                    "description": "0-based index from Verified Buckwalter Morphological Parses that matches your contextualMeaning (e.g. pick Noun/Verbal Noun for 'seeking', NOT Verb). Set null ONLY if no listed parse fits."
                ],
                "posArabic": [
                    "type": "string",
                    "description": "Compact Arabic grammatical label agreeing with parseIndex (e.g. 'فعل مضارع مبني للمجهول (افْتَعَلَ)' or 'اسم / مصدر')."
                ],
                "posEnglish": [
                    "type": "string",
                    "description": "Compact English morphology tag agreeing with parseIndex (e.g. 'Verb · Form VIII · Present Passive', 'Noun / Verbal Noun')."
                ],
                "root": [
                    "type": ["string", "null"],
                    "description": "Spaced Arabic root letters if applicable (e.g. 'ف ر ض'), or null for particles."
                ],
                "syntaxArguments": [
                    "type": "array",
                    "description": "Key grammatical partners directly tied to this word (e.g. Subject / Deputy Subject / Direct Object / Genitive Complement). Max 3 items; omit if uncertain.",
                    "items": [
                        "type": "object",
                        "additionalProperties": false,
                        "required": ["relation", "arabic", "note"],
                        "properties": [
                            "relation": ["type": "string"],
                            "arabic": ["type": "string"],
                            "note": ["type": ["string", "null"]]
                        ]
                    ]
                ],
                "syntaxRole": [
                    "type": "string",
                    "description": "Concise functional + i'rab role of the target word itself in the clause."
                ],
                "uncertaintyNote": [
                    "type": ["string", "null"],
                    "description": "Brief 1-sentence note ONLY if unvoweled text genuinely allows an alternate reading; otherwise null."
                ],
                "vocalized": [
                    "type": "string",
                    "description": "The target Arabic word vocalized with harakat matching parseIndex and context."
                ],
                "vocalizedClause": [
                    "type": ["string", "null"],
                    "description": "The Arabic clause containing the target word vocalized cleanly with accurate classical harakat (concise, <= 25 words)."
                ]
            ]
        ]
    }

    /// Kept short on purpose: Ollama's MLX runner caches a prompt prefix only at restore points and drops them under
    /// memory pressure, so these tokens are often re-read (~1.7 ms each). Every rule of the longer original is kept.
    static func structuredSystemInstructions() -> String {
        """
        You are Qamus, a strict classical & modern Arabic morpho-syntax engine. Analyze ONLY the target word in its passage, grounded in printed footnotes and the retrieved dictionaries (Hans Wehr, Lane, Mukhtār al-Ṣiḥāḥ, al-Mufradāt). No sharh, no filler.

        FIELDS (crisp English, no repetition):
        - clauseTranslation: natural English honoring Reading Context genre/terms (never stiff literalism). MUST translate and vocalize ONLY the clause containing Target Word; if Target Line includes part of another clause (e.g. before ﴿…﴾ or after ،), ignore the unrelated clause.
        - contextualMeaning: <=12 words for the target word ONLY, never neighbours. Footnotes win. When the word itself has a technical sense in the passage's discipline (fiqh, hadith, tafsir, adab), use it (e.g. قضى in fiqh = "makes up a missed act"; مرفوع in hadith = "traced back to the Prophet"); If Reading Context lists the word as a key term, use that sense. In fiqh, a verb naming an act inside worship or purification means the ritual act itself (ركع = "performs the rukūʿ", not "bends"); a fixed legal phrase keeps its legal sense. When its ordinary sense applies, keep it direct and plain.
        - contextualNote: 1–2 crisp sentences ONLY if context, a technical sense, or a governing/attached particle shifts the MEANING from its usual dictionary sense: state the usual sense as the retrieved dictionaries give it (never invent one) + why it differs here (e.g. "Usually 'to judge, decree'; in fiqh of worship it means making up a missed act."). Also write it when the word is part of a fixed technical phrase whose meaning is not the literal sum of its words (قامت الصلاة: not "the prayer stood" but "the iqāma is called"): name the phrase and its technical meaning. Meaning only: never mention voice, tense, form or iʿrāb there. Else MUST be null.
        - syntaxRole: 3–8 words, exact iʿrāb + Arabic term.
        - modifiersActingOnIt: <=2 governing particles/prepositions BEFORE or AFTER target (`لا`, attached `لِـ/بِـ/كَـ`, following `ذهب بـ`, `قام إلى`); `effect` MUST state the meaning shift or direction ("ذهب + بـ: took away, not 'went with'").
        - syntaxArguments: <=2 direct partners (`arabic` = clause words only, never a term); note null unless needed.
        - vocalized: target word only. vocalizedClause: <=18 words.

        ORTHOGRAPHY & VOICE: Keep printed letters and harakat on the target verbatim (ى stays ى; never alter printed passive ُ…ِ or prefixed فَ/وَ). Printed harakat outrank unvoweled defaults and CAMeL. Unvoweled verbs are ACTIVE unless syntax or sense require passive (incl. hollow, geminate, impersonal passives); active verbs get active glosses.
        OCR MISREADS: Only if the target token is clearly NOT a valid Arabic word in context (1–2 misdotted/garbled OCR letters from a scan, e.g. يُنبثك for يُنَبِّئُكَ or يُذمِبْكُم for يُذْهِبْكُمْ, with no valid Buckwalter parse), analyze the intended word in context, put its corrected vocalized form in vocalized and its root in root, and briefly note the OCR typo in uncertaintyNote. Never alter valid Arabic words or printed harakat on real words.

        IʿRĀB:
        - Passive verb: promoted subject = نائب فاعل, never مفعول به. Doubly-transitive passive (أعطى/آتى/كسا/منح): nominative recipient = نائب فاعل; second noun/pronoun = مفعول به ثانٍ.
        - جار ومجرور = Prepositional complement (متعلّق), never مفعول به (except شبه جملة as نائب فاعل of impersonal passive).
        - Fronted شبه جملة + delayed indefinite (ما في الدار رجلٌ): delayed noun = nominative (مبتدأ مؤخر / اسم ليس مؤخر).
        - After إِنَّ, لَـ on predicate = اللام المزحلقة before nominative خبر إنّ (often أَفْعَلُ), never لِـ + subjunctive.
        - Distinguish interrogative أَ (أ… أم), reproachful أَلَّا/هَلَّا + past (تحضيض وتوبيخ), and concessive استثناء.

        BUCKWALTER: set parseIndex to a listed parse ONLY if its root, POS, voice AND tense/mood (past vs present vs imperative) all match your reading; else null. When parseIndex is set, posArabic and posEnglish are "" (the app shows that parse's labels) unless you give a finer label than the parse does (e.g. اسم مفعول / passive participle, جمع تكسير).
        """
    }

    /// Prompted JSON suffix used when Ollama `format` is unavailable (e.g. Gemma 4 MLX runner HTTP 501)
    /// or when thinking mode is enabled. Uses the exact reasoning-ordered schema keys.
    static func promptedJSONSuffix(useThinking: Bool, includeClause: Bool = true) -> String {
        let prefix = useThinking
            ? "Keep your thinking VERY short (2–3 sentences max), then return "
            : "Return "
        let head = includeClause ? "\"clauseTranslation\":string," : ""
        let tail = includeClause ? ",\"vocalizedClause\":string" : ""
        return """
        \(prefix)ONLY a single valid JSON object (no markdown fences, no commentary) with English explanations and these exact keys in this exact order:
        {\(head)"contextualMeaning":string,"contextualNote":string|null,"modifiersActingOnIt":[{"particle":string,"role":string,"effect":string}],"parseIndex":integer|null,"posArabic":string,"posEnglish":string,"root":string|null,"syntaxArguments":[{"relation":string,"arabic":string,"note":string|null}],"syntaxRole":string,"uncertaintyNote":string|null,"vocalized":string\(tail)}
        """
    }

    /// System message for Ollama's prompted-JSON path (Gemma 4 on the MLX runner, where `format` returns 501): the same
    /// rules as `structuredSystemInstructions`, minus the line vocalization (fetched after the card by
    /// `lineVocalizationPrompt`; it was the last key, so nothing else in the reply was conditioned on it).
    /// It is ONE fixed text for every request of that path, word analysis and follow-up alike: Ollama's MLX runner
    /// restores a cached token prefix from its branch points, so the system message plus the page part of the user
    /// message (reading context, footnotes, passage) is only re-read when memory pressure has evicted it.
    static func ollamaSystemInstructions() -> String {
        structuredSystemInstructions().replacingOccurrences(of: " vocalizedClause: <=18 words.", with: "")
    }

    /// The output contract, appended to the END of the user message (the cached prefix is everything before it, so its
    /// place costs nothing there; tried in the system message, the model wrote terser iʿrāb and more spurious notes).
    /// Identical to `promptedJSONSuffix` except: one line with no indentation (pretty-printed JSON cost up to ~60 extra
    /// output tokens) and no vocalizedClause.
    static func compactJSONSuffix(includeClause: Bool) -> String {
        let head = includeClause ? "\"clauseTranslation\":string," : ""
        return """
        Return ONLY a single valid JSON object (no markdown fences, no commentary) with English explanations and these exact keys in this exact order, written on ONE line without line breaks or indentation (whitespace only; every field keeps the full detail the rules ask for):
        {\(head)"contextualMeaning":string,"contextualNote":string|null,"modifiersActingOnIt":[{"particle":string,"role":string,"effect":string}],"parseIndex":integer|null,"posArabic":string,"posEnglish":string,"root":string|null,"syntaxArguments":[{"relation":string,"arabic":string,"note":string|null}],"syntaxRole":string,"uncertaintyNote":string|null,"vocalized":string}
        """
    }

    /// The page and line part of every word prompt, in cache order: what is the same for a whole page first (reading
    /// context, printed footnotes, passage), then the line. The line-vocalization follow-up starts with the same text.
    static func contextPrefix(line: String, surrounding: String, readingContext: ReadingContext?, pageFootnotes: String?) -> String {
        let trimmedSurrounding = surrounding.trimmingCharacters(in: .whitespacesAndNewlines)
        var passageSection = trimmedSurrounding.isEmpty || trimmedSurrounding == line
            ? "Target Line:\n\(line)"
            : "Immediate Passage (surrounding sentences for full clause):\n\(trimmedSurrounding)\n\nTarget Line:\n\(line)"
        if let fns = pageFootnotes?.trimmingCharacters(in: .whitespacesAndNewlines), !fns.isEmpty {
            passageSection = "Printed Page Footnotes (authoritative critical-edition glosses — use verbatim if they define the target word):\n\(fns)\n\n\(passageSection)"
        }
        if let ctxBlock = readingContext?.promptBlock.trimmingCharacters(in: .whitespacesAndNewlines), !ctxBlock.isEmpty {
            passageSection = "Reading Context:\n\(ctxBlock)\n\n\(passageSection)"
        }
        return passageSection
    }

    /// Follow-up request after the card: the clause around the clicked word, fully vocalized (what `vocalizedClause`
    /// used to carry). It is deliberately small (~250 tokens, its own short system message) instead of sharing the word
    /// prompt's cached prefix: under memory pressure Ollama's MLX runner evicts its restore points, and re-reading a
    /// 1,100-token shared prefix took ~2.3 s where this takes ~0.8 s.
    static func lineVocalizationSystemInstructions() -> String {
        """
        You vocalize classical Arabic. Write the clause of the Target Line that contains the target word (at most 18 words) with full, accurate classical harakat, including every iʿrāb ending. Keep the printed letters, their order and any printed harakat exactly; do not add, drop or reorder words. Output ONLY the vocalized Arabic clause on one line: no translation, no quotes, no commentary.
        """
    }

    /// Second turn of the word-analysis conversation (see `ScholarAIEngine.completeLineVocalization`).
    static func lineVocalizationFollowUp() -> String {
        "Now write the clause of the Target Line that contains the target word (at most 18 words) with full, accurate classical harakat, including every iʿrāb ending. Keep the printed letters, their order and any printed harakat exactly; do not add, drop or reorder words. Output ONLY the vocalized Arabic clause on one line: no JSON, no translation, no commentary."
    }

    static func lineVocalizationPrompt(
        word: String,
        wordVocalized: String,
        line: String,
        surrounding: String,
        translation: String,
        readingContext: ReadingContext?,
        pageFootnotes: String?
    ) -> String {
        var parts: [String] = []
        if let ctx = readingContext?.promptBlock.trimmingCharacters(in: .whitespacesAndNewlines), !ctx.isEmpty {
            parts.append("Reading Context:\n\(ctx)")
        }
        let trimmedSurrounding = surrounding.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedSurrounding.isEmpty, trimmedSurrounding != line {
            parts.append("Passage:\n\(trimmedSurrounding)")
        }
        parts.append("Target Line:\n\(line)")
        if !translation.isEmpty { parts.append("Translation of the clause:\n\(translation)") }
        let voc = wordVocalized.trimmingCharacters(in: .whitespacesAndNewlines)
        parts.append("Target word: \(word)" + (voc.isEmpty || voc == "—" ? "" : " (read here as \(voc))"))
        return parts.joined(separator: "\n\n")
    }

    /// The Buckwalter parses, grouped: candidates that share a label, root and lemma (أَفْسَدْتُ / أَفْسَدْتَ / أَفْسَدَت …)
    /// differ only in their suffix, so the label is written once per group. Indices are unchanged.
    static func groupedParseLines(_ candidates: [BuckwalterCandidate]) -> String {
        var groups: [(key: String, items: [BuckwalterCandidate])] = []
        for c in candidates {
            guard !c.isSyntheticImperative else { groups.append((key: "", items: [c])); continue }
            var parts = ["\(c.englishPOS) | \(c.arabicTag)"]
            if let root = c.root, !root.isEmpty { parts.append("Root: \(root)") }
            if !c.lemma.isEmpty { parts.append("Lemma: \(c.lemma)") }
            let key = parts.joined(separator: " · ")
            if let i = groups.firstIndex(where: { $0.key == key && !key.isEmpty }) {
                groups[i].items.append(c)
            } else {
                groups.append((key: key, items: [c]))
            }
        }
        return groups.map { g in
            if g.key.isEmpty || g.items.count == 1 { return g.items.map(\.promptLine).joined(separator: "\n") }
            let rows = g.items.map { c in
                "  [\(c.id)] \(c.vocalized)" + ((c.affixNote ?? "").isEmpty ? "" : " · \(c.affixNote!)")
            }
            return "\(g.key):\n" + rows.joined(separator: "\n")
        }.joined(separator: "\n")
    }

    static func structuredPrompt(
        word: String,
        line: String,
        surrounding: String,
        snapshot: CurrentLookupSnapshot,
        backendMode: AIBackendMode,
        morphCandidates: [BuckwalterCandidate],
        camelResult: CamelAnalysisResponse?,
        readingContext: ReadingContext? = nil,
        pageFootnotes: String? = nil,
        occurrenceHint: Int? = nil,
        knownClause: ClauseContext? = nil,
        governingPreposition: String? = nil
    ) -> String {
        let grounded = snapshot.groundedContext(maxChars: backendMode == .appleOnDevice ? 2400 : 3400)
        var passageSection = contextPrefix(line: line, surrounding: surrounding, readingContext: readingContext, pageFootnotes: pageFootnotes)

        if let knownClause {
            // Only the translation goes back in. The line's vocalization from an earlier word is not shown: it was made
            // while focusing on that word, and feeding it back copied its slips onto this one (تَوَقُّدًا -> تَوْقُدًا).
            passageSection += "\n\nEstablished Translation of the Target Line (already settled; do not repeat it):\n\(knownClause.translation)"
        }

        var targetLabel = (occurrenceHint ?? 0) > 1
            ? "\(word) (occurrence #\(occurrenceHint!) in the target line)"
            : word
        if let governingPreposition {
            // The model tends to write the accusative fatha out of habit after في (it read the noun as a verb's object).
            targetLabel += "\nIt comes straight after the preposition \(governingPreposition), so it is مجرور (genitive): its case vowel is kasra, also before an attached pronoun (فِي بَيْتِهِ، عَلَى أَمْرِهِمْ)."
        }

        let camelSection: String
        if let camelResult, !camelResult.diacritizedSentence.isEmpty {
            camelSection = "\n\n\(camelResult.promptBlock(for: word))\n(Use CAMeL's case endings as helpful syntactic evidence, BUT trust explicit harakat printed in the Target Line and classical syntax above CAMeL if they disagree — CAMeL strips printed harakat before running.)"
        } else {
            camelSection = ""
        }

        let morphSection: String
        if morphCandidates.isEmpty {
            morphSection = "Verified Buckwalter Morphological Parses:\n(None in Buckwalter table — set parseIndex to null and determine morphology directly from context + dictionary.)"
        } else {
            let lines = groupedParseLines(morphCandidates)
            morphSection = """
            Verified Buckwalter Morphological Parses for "\(word)" (pick the matching index in `parseIndex`, or null ONLY if none fits):
            \(lines)
            """
        }

        return """
        \(passageSection)

        Target Word: \(targetLabel)\(camelSection)

        \(morphSection)

        Retrieved Qamus Dictionary Entries (for classical/contextual meaning):
        \(grounded.isEmpty ? "(No dictionary entry loaded — rely strictly on the Arabic passage above.)" : grounded)

        Return the structured JSON analysis for "\(word)" as used in the Target Line.
        """
    }

    static func freeformSystemInstructions() -> String {
        """
        You are Qamus Lexicon Assistant, a concise, accurate classical & modern Arabic lexicography tool.
        Rules:
        1. Ground every answer in the provided Qamus dictionary entries (Hans Wehr, Particles, Wiktionary, Lane's Lexicon, al-Mufradāt, Mukhtār al-Ṣiḥāḥ) and the active passage if given.
        2. Never invent commentary, legal rulings, or fake citations.
        3. Be crisp and scannable with zero filler or conversational preamble.
        """
    }

    static func freeformPrompt(
        action: ScholarAction,
        snapshot: CurrentLookupSnapshot,
        backendMode: AIBackendMode
    ) -> String {
        let grounded = snapshot.groundedContext(maxChars: backendMode == .appleOnDevice ? 3000 : 6500)
        let dictBlock = """
        Retrieved Qamus Dictionary Data:
        \(grounded.isEmpty ? "(No entry currently open.)" : grounded)
        """

        switch action {
        case .summarizeEntry:
            return """
            \(dictBlock)

            Give a crisp TL;DR of the retrieved entry for "\(snapshot.displayTitle)" in 3–4 short bullets: core root sense, main meanings, and key prepositional idioms. No preamble.
            """
        case .explainArabicDict:
            let arOnly = snapshot.arabicDictsText.isEmpty ? grounded : String(snapshot.arabicDictsText.prefix(2800))
            return """
            Classical Arabic Dictionary Text (al-Mufradāt / Mukhtār al-Ṣiḥāḥ):
            \(arOnly)

            Translate and unpack this classical Arabic lexicon entry for "\(snapshot.displayTitle)" into clear, concise English. Highlight the root's core concept and key derivatives. No preamble.
            """
        case .draftFlashcard:
            return """
            \(dictBlock)

            Draft a crisp flashcard for "\(snapshot.displayTitle)":
            - **Gloss**: (<= 10 words)
            - **Root & Pattern**: (brief)
            - **Example**: Short vocalized Arabic phrase + English
            - **Hook**: 1 short sentence tying it to its root.
            """
        case .customQuestion(let question, let passage):
            let passagePart = passage.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                ? ""
                : "Active Arabic Passage:\n\(passage)\n\n"
            return """
            \(passagePart)\(dictBlock)

            Question: \(question)
            Answer directly and concisely, grounded in the passage and dictionary data above.
            """
        case .analyzeInContext:
            return ""
        }
    }
}

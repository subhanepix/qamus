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
                .init(name: "meaningHere", description: "Ultra-concise English meaning right here in the clause", schema: str),
                .init(name: "actingOnIt", description: "Particles or prepositions acting on this word", schema: DynamicGenerationSchema(arrayOf: DynamicGenerationSchema(referenceTo: "ModifierItem"), maximumElements: 4)),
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
    static func analysisJSONSchema() -> [String: Any] {
        [
            "type": "object",
            "additionalProperties": false,
            "required": [
                "clauseTranslation",
                "contextualMeaning",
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
                    "description": "Crisp, natural English translation of the complete clause containing this word (use surrounding lines if the clause wraps)."
                ],
                "contextualMeaning": [
                    "type": "string",
                    "description": "Ultra-concise English meaning of ONLY the target word itself right here (<= 8 words, zero filler). NEVER include neighboring words (e.g. for إنّا before أرسلناك write 'Indeed, we', NOT 'Indeed, we have sent you')."
                ],
                "modifiersActingOnIt": [
                    "type": "array",
                    "description": "ONLY particles, prepositions, or governing words directly acting on or collocating with the target word (e.g. لا negation, على collocation, إنما). Max 3 items; do NOT put full clauses here.",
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

    static func structuredSystemInstructions() -> String {
        """
        You are Qamus Morpho-Syntax Analyzer, a strict classical & modern Arabic grammar and lexical engine.

        RULES:
        1. Analyze ONLY the target word in its immediate Arabic passage, grounded in printed footnotes and retrieved Qamus dictionaries (Hans Wehr, Lane's Lexicon, Mukhtār al-Ṣiḥāḥ, al-Mufradāt). Never write a sharh, sermon, or filler.
        2. Write concise, crisp English fields (zero repetition):
           - `clauseTranslation`: natural translation of the immediate clause.
           - `contextualMeaning`: 3–8 words for ONLY the target word itself right here (never pull in neighboring words). Follow printed footnotes verbatim; in classical poetry, adab, or fiqh, prefer the classical lexicon sense matching the imagery & neighboring words over modern MSA defaults.
           - `syntaxRole`: 3–8 words naming the target word's exact i'rab role (with Arabic term).
           - `modifiersActingOnIt`: max 2 short governing particles/prepositions directly acting on or collocating with it (never full phrases).
           - `syntaxArguments`: max 2 direct grammatical partners; `arabic` MUST be the actual Arabic word/phrase from the clause (NEVER a grammatical term like `مبتدأ مؤخر` or `جار ومجرور`); keep `note` null unless needed (<= 8 words).
           - `vocalized`: ONLY the single target Arabic word itself (1 word — NEVER a multi-word phrase or sentence!).
           - `vocalizedClause`: concise vocalized clause (<= 18 words).
        3. ORTHOGRAPHY, HARAKAT & VOICE:
           - Preserve printed letters and explicit printed harakat on the target word verbatim (never rewrite a printed final `ى` into `و`, and never corrupt printed passive harakat `ُ...ِ` or prefix `فَ/وَ`).
           - Explicit printed harakat ALWAYS outrank unvoweled defaults and CAMeL tags. Default unvoweled verbs to ACTIVE unless clear clause syntax/semantics require passive (including classical hollow, geminate, or impersonal passives). For active verbs, keep active English glosses (never passive "to be ...").
        4. CLASSICAL I'RAB:
           - Passive verb (`مبني للمجهول`): its promoted subject is ALWAYS Deputy Subject (`نائب فاعل`), NEVER Direct Object (`مفعول به`).
           - Doubly-transitive passive (`أعطى/آتى/كسا/منح`): explicit nominative recipient = `نائب فاعل`; attached pronoun or second noun referring to the gift = `مفعول به ثانٍ` (never invert them).
           - Prepositional phrase (`جار ومجرور` such as `عَلَيْهِ`, `عَلَى العَمَلِ`, `مِنْ عِقَالٍ`): label as `Prepositional complement (متعلّق)`, NEVER `Direct Object (مفعول به)` (except when an impersonal passive uses `شبه جملة` as `نائب فاعل`).
           - Fronted `شبه جملة` + delayed indefinite noun (`ما/ليس + شبه جملة + نكرة`, e.g. `ما في الدار رجلٌ`): the delayed noun is NOMINATIVE (`مبتدأ مؤخر` / `اسم ليس مؤخر مرفوع`), NEVER accusative.
           - After `إِنَّ / إِنِّي`, a `لَـ` on its predicate is emphatic `اللام المزحلقة` introducing a nominative `خبر إنَّ` (often an elative `أَفْعَلُ`, NEVER `لِـ` + subjunctive verb).
           - Distinguish interrogative `أَ` (`أ... أم`), exhortative/reproachful `أَلَّا / هَلَّا` before a past verb (`حرف تحضيض وتوبيخ`), and classical concessives (`اسم استثناء`).
        5. BUCKWALTER ANCHORING: In `parseIndex`, pick the exact matching index ONLY if its root, POS, and voice agree with your contextual reading; otherwise set `parseIndex: null`.
        """
    }

    /// Prompted JSON suffix used when Ollama `format` is unavailable (e.g. Gemma 4 MLX runner HTTP 501)
    /// or when thinking mode is enabled. Uses the exact reasoning-ordered schema keys.
    static func promptedJSONSuffix(useThinking: Bool) -> String {
        let prefix = useThinking
            ? "Keep your thinking VERY short (2–3 sentences max), then return "
            : "Return "
        return """
        \(prefix)ONLY a single valid JSON object (no markdown fences, no commentary) with English explanations and these exact keys in this exact order:
        {"clauseTranslation":string,"contextualMeaning":string,"modifiersActingOnIt":[{"particle":string,"role":string,"effect":string}],"parseIndex":integer|null,"posArabic":string,"posEnglish":string,"root":string|null,"syntaxArguments":[{"relation":string,"arabic":string,"note":string|null}],"syntaxRole":string,"uncertaintyNote":string|null,"vocalized":string,"vocalizedClause":string}
        """
    }

    static func structuredPrompt(
        word: String,
        line: String,
        surrounding: String,
        snapshot: CurrentLookupSnapshot,
        backendMode: AIBackendMode,
        morphCandidates: [BuckwalterCandidate],
        camelResult: CamelAnalysisResponse?,
        pageBrief: String? = nil,
        pageFootnotes: String? = nil,
        occurrenceHint: Int? = nil
    ) -> String {
        let grounded = snapshot.groundedContext(maxChars: backendMode == .appleOnDevice ? 2400 : 3400)
        let trimmedSurrounding = surrounding.trimmingCharacters(in: .whitespacesAndNewlines)
        var passageSection = trimmedSurrounding.isEmpty || trimmedSurrounding == line
            ? "Target Line:\n\(line)"
            : "Immediate Passage (surrounding sentences for full clause):\n\(trimmedSurrounding)\n\nTarget Line:\n\(line)"
        if let fns = pageFootnotes?.trimmingCharacters(in: .whitespacesAndNewlines), !fns.isEmpty {
            passageSection = "Printed Page Footnotes (authoritative critical-edition glosses — use verbatim if they define the target word):\n\(fns)\n\n\(passageSection)"
        }
        if let brief = pageBrief?.trimmingCharacters(in: .whitespacesAndNewlines), !brief.isEmpty {
            passageSection = "Page Context Notes (topic & idioms):\n\(brief)\n\n\(passageSection)"
        }

        let targetLabel = (occurrenceHint ?? 0) > 1
            ? "\(word) (occurrence #\(occurrenceHint!) in the target line)"
            : word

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
            let lines = morphCandidates.map(\.promptLine).joined(separator: "\n")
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

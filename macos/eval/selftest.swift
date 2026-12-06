// Offline checks for the deterministic harness guards (no Ollama needed): `qeval --selftest`.
import Foundation

enum SelfTest {
    @MainActor static func run() -> Bool {
        var failures = 0
        func check(_ cond: Bool, _ msg: String) {
            print("\(cond ? "PASS" : "FAIL") \(msg)")
            if !cond { failures += 1 }
        }
        let P = ContextualWordAnalysis.hasExplicitPassiveHarakat
        check(P("حُمِلَ"), "حُمِلَ reads as printed passive")
        check(P("فَلُدِغَ"), "فَلُدِغَ (with fa-) reads as printed passive")
        check(P("أُخِذَ"), "أُخِذَ reads as printed passive")
        check(P("ابْتُلِيَ"), "ابْتُلِيَ reads as printed passive")
        check(!P("يُكْرِمُ"), "يُكْرِمُ (Form IV present) is not passive")
        check(!P("يُعَلِّمُ"), "يُعَلِّمُ (Form II present) is not passive")
        check(!P("تُقَاتِلُ"), "تُقَاتِلُ (Form III present, final damma) is not passive")
        check(!P("سَيُكْرِمُ"), "سَيُكْرِمُ is not passive")
        check(!P("وَيُعَلِّمُهُمْ"), "وَيُعَلِّمُهُمْ is not passive")
        check(!P("كتب"), "unvoweled كتب is not printed passive")

        // Feminine-past -ت guard must not flip present verbs that carry a proclitic.
        func analysis(_ voc: String, _ pos: String) -> ContextualWordAnalysis {
            ContextualWordAnalysis(vocalized: voc, partOfSpeech: pos, arabicTag: "فعل مضارع", root: nil, meaningHere: "x",
                                   actingOnIt: [], syntaxRole: "x", arguments: [], clauseTranslation: "x", ambiguityNote: nil)
        }
        for (w, pos) in [("فيسكت", "Verb · Present Active"), ("وتموت", "Verb · Present Active"), ("أموت", "Verb · Present Active"), ("سيموت", "Verb · Present Active")] {
            let out = analysis(w, pos).crossChecked(with: [], camel: nil, sourceWord: w)
            check(out.partOfSpeech.contains("Present"), "\(w) stays present (got \(out.partOfSpeech))")
        }
        let past = analysis("كَتَبَتْ", "Verb · Present Active").crossChecked(with: [], camel: nil, sourceWord: "كتبت")
        check(past.partOfSpeech.contains("Past"), "كَتَبَتْ mislabeled present is corrected to past (got \(past.partOfSpeech))")

        // Root strings from morph.json.
        check(BuckwalterAnalyzer.cleanRootString("بلو/ي") == "ب ل و", "بلو/ي -> ب ل و")
        check(BuckwalterAnalyzer.cleanRootString("مر(1)") == "م ر ر", "مر(1) -> م ر ر")
        check(BuckwalterAnalyzer.cleanRootString("فرض(2)") == "ف ر ض", "فرض(2) -> ف ر ض")
        check(BuckwalterAnalyzer.cleanRootString("اجر") == "أ ج ر", "اجر -> أ ج ر")
        check(BuckwalterAnalyzer.cleanRootString("سال") == "س أ ل", "سال -> س أ ل")
        let groups = ClassicalLexiconLoader.expandRootKeys(["ب ل و", "م ر ر", "سأل"])
        check(groups.count == 3, "three root groups")
        check(groups.first?.contains("بلي") == true, "بلو also tries بلي")
        check(groups.dropFirst().first?.contains("مر") == true, "مرر also tries the 2-letter key مر")
        check(groups.last?.first == "سال", "hamza folded for سأل")
        check(ClassicalLexiconLoader.expandRootKeys(["أ ج ر"]).first?.first == "اجر", "أ ج ر looks up the folded key اجر")

        // Printed harakat filter on Buckwalter candidates.
        let fit = BuckwalterAnalyzer.fitsPrintedHarakat
        check(fit("يُعَلِّمُ", "يُعَلِّم"), "يُعَلِّم fits printed يُعَلِّمُ")
        check(!fit("يُعَلِّمُ", "يُعْلَم"), "يُعْلَم does not fit printed يُعَلِّمُ")
        check(!fit("يُعَلِّمُ", "يَعْلَم"), "يَعْلَم does not fit printed يُعَلِّمُ")
        check(fit("يعلم", "يَعْلَم"), "unvoweled source accepts any parse")

        // Footnote extraction stays deterministic.
        let fn = PageBriefService.extractFootnotes(from: "متن الصفحة هنا\nسطر ثان\n---\n(١) القلبة: الألم والعلة")
        check(fn?.contains("القلبة") == true, "footnote below a divider is extracted")

        // ReadingContext promptBlock formatting
        let rc = ReadingContext(
            work: "Mukhtaṣar al-Qudūrī",
            genre: "fiqh-hanafi",
            topic: "ending the prayer",
            terms: [.init(ar: "يُسلّم", en: "gives the taslīm")]
        )
        check(rc.genre == "fiqh-ḥanafī", "ReadingContext normalizes genre alias")
        check(rc.promptBlock.contains("Work: Mukhtaṣar al-Qudūrī") && rc.promptBlock.contains("يُسلّم = gives the taslīm"),
              "ReadingContext builds compact promptBlock")

        // Partial stream extractor handles incomplete strings, escapes, Arabic, and null notes
        check(ContextualWordAnalysis.extractPartialFields(from: "{\"clauseTranslation\":\"He pr") == nil,
              "incomplete clause string yields nil (no flicker)")
        let p1 = ContextualWordAnalysis.extractPartialFields(from: "{\"clauseTranslation\":\"Then he performs \\\"taslīm\\\"\",\"contextualMeaning\":\"perf")
        check(p1?.clauseTranslation == "Then he performs \"taslīm\"" && p1?.meaningHere == nil,
              "extracts completed escaped clauseTranslation while meaning is still streaming")
        let p2 = ContextualWordAnalysis.extractPartialFields(from: "{\"clauseTranslation\":\"Then he performs the taslīm\",\"contextualMeaning\":\"performs the closing taslīm\",\"contextualNote\":null,\"modifiersActingOnIt\":[{\"particle\":\"عن\"")
        check(p2?.meaningHere == "performs the closing taslīm" && p2?.contextNote == nil,
              "extracts meaningHere and treats null contextualNote as nil")
        let p3 = ContextualWordAnalysis.extractPartialFields(from: "{\"clauseTranslation\":\"He stops\",\"contextualMeaning\":\"gives the taslīm\",\"contextualNote\":\"Usually greet; in ṣalāh it is the taslīm ending prayer.\"")
        check(p3?.contextNote?.contains("taslīm") == true,
              "extracts completed contextualNote")

        // contextNote survives crossChecked / anchored / withClause
        let cwa = ContextualWordAnalysis(
            vocalized: "يُسَلِّمُ", partOfSpeech: "Verb · Form II · Present Active",
            arabicTag: "فعل مضارع", root: "س ل م", meaningHere: "gives the taslīm",
            contextNote: "In prayer fiqh, taslīm ends ṣalāh.", actingOnIt: [],
            syntaxRole: "مرفوع", arguments: [], clauseTranslation: "then he gives the taslīm", ambiguityNote: nil
        )
        let kept = cwa.withClause(.init(translation: "fallback", vocalized: nil), sourceWord: "يسلم")
            .crossChecked(with: [], camel: nil, sourceWord: "يُسلّم")
        check(kept.contextNote == "In prayer fiqh, taslīm ends ṣalāh.", "contextNote preserved through pipeline")

        // "Why here" is for meaning only.
        check(ContextualWordAnalysis.meaningOnlyNote("Passive voice of the Form I verb حَمَلَ.") == nil, "grammar-only note dropped")
        check(ContextualWordAnalysis.meaningOnlyNote("Usually 'to carry'; here the passive means he was borne along.") != nil, "note about meaning kept even if it mentions voice")
        check(ContextualWordAnalysis.meaningOnlyNote("null") == nil, "literal null note dropped")

        // Two-letter Hans Wehr roots: weak-final vs doubled, decided by the lemma.
        check(BuckwalterAnalyzer.resolveTwoLetterRoot("ب ن ن", lemma: "بَنَى") == "ب ن ي", "بنى -> ب ن ي")
        check(BuckwalterAnalyzer.resolveTwoLetterRoot("ب ن ن", lemma: "بِنْيَة") == "ب ن ي", "بنية -> ب ن ي")
        check(BuckwalterAnalyzer.resolveTwoLetterRoot("د ع ع", lemma: "دَعا") == "د ع و", "دعا -> د ع و")
        check(BuckwalterAnalyzer.resolveTwoLetterRoot("م ر ر", lemma: "مَرّ") == "م ر ر", "مرّ stays doubled")
        check(BuckwalterAnalyzer.resolveTwoLetterRoot("م ر ر", lemma: "مَرَّة") == "م ر ر", "مرّة stays doubled")
        check(BuckwalterAnalyzer.resolveTwoLetterRoot("ق و ل", lemma: "قال") == "ق و ل", "3-letter roots untouched")

        // Imperative readings that share their letters with a listed past form (Forms II–X).
        func pastCand(_ voc: String, _ root: String, _ form: String) -> BuckwalterCandidate {
            BuckwalterCandidate(id: 0, vocalized: voc, lemma: voc, root: root, isVerb: true, isNoun: false, isParticle: false,
                                verbFormLabel: "Form \(form) (أَفْعَلَ)", englishPOS: "Verb · Form \(form) · Past Active",
                                arabicTag: "فعل ماضٍ مبني للمعلوم", affixNote: nil)
        }
        let aftuna = BuckwalterAnalyzer.syntheticImperative(for: "أفتونا", among: [pastCand("أَفْتَوْنا", "ف ت و", "IV")])
        check(aftuna?.englishPOS == "Verb · Form IV · Imperative (2nd m. pl.)" && aftuna?.isSyntheticImperative == true,
              "أفتونا gets an imperative reading next to the past")
        check(BuckwalterAnalyzer.syntheticImperative(for: "علم", among: [pastCand("عَلَّم", "ع ل م", "II")])?.englishPOS.contains("2nd m. sg.") == true,
              "علّم (Form II) gets a 2nd m. sg. imperative reading")
        check(BuckwalterAnalyzer.syntheticImperative(for: "أعان", among: [pastCand("أَعان", "ع و ن", "IV")]) == nil,
              "hollow أعان: imperative أعِنْ is spelled differently, so none")
        check(BuckwalterAnalyzer.syntheticImperative(for: "أفتى", among: [pastCand("أَفْتَى", "ف ت و", "IV")]) == nil,
              "weak-final أفتى: imperative أفتِ is spelled differently, so none")
        check(BuckwalterAnalyzer.syntheticImperative(for: "أفسدت", among: [pastCand("أَفْسَدَت", "ف س د", "IV")]) == nil,
              "past with ت ending gets no imperative reading")
        check(BuckwalterAnalyzer.syntheticImperative(for: "كتب", among: [pastCand("كَتَب", "ك ت ب", "I")]) == nil,
              "Form I past (imperative اُكْتُبْ differs) gets none")
        check(BuckwalterAnalyzer.syntheticImperative(for: "زوجني", among: [pastCand("زَوَّجَنِي", "ز و ج", "II")])?.englishPOS.contains("Imperative") == true,
              "Form II of a hollow root (زَوِّجْنِي after اللهم) gets an imperative reading")

        // Verb forms from the lemma.
        func form(_ lemma: String, _ root: String? = nil) -> String? { BuckwalterAnalyzer.inferVerbForm(lemma: lemma, root: root)?.english }
        check(form("ٱِدَّعَى", "د ع و") == "Form VIII", "ادّعى is Form VIII (assimilated ت)")
        check(form("ٱِطَّلَع", "ط ل ع") == "Form VIII", "اطّلع is Form VIII")
        check(form("ٱِسْتَحَى", "ح ي ي") == "Form X", "استحى is Form X")
        check(form("ٱِسْتَمَرّ", "م ر ر") == "Form X", "استمرّ is Form X")
        check(form("ٱِسْتَمَع", "س م ع") == "Form VIII", "استمع is Form VIII")
        check(form("أَحَبّ", "ح ب ب") == "Form IV", "أحبّ is Form IV")
        check(form("آمَن", "ا م ن") == nil, "آمن (IV) vs آخذ (III) can't be told apart from the lemma: no label")
        check(form("قال", "ق و ل") == "Form I", "قال stays Form I")

        // The model's iʿrāb vowel survives anchoring when it doesn't contradict the candidate.
        check(ContextualWordAnalysis.vocalizationAgrees(model: "يُفْسِدُهَا", candidate: "يُفْسِدها"), "يُفْسِدُهَا keeps the mood vowel")
        check(ContextualWordAnalysis.vocalizationAgrees(model: "قَامَتْ", candidate: "قامَت"), "قَامَتْ agrees with قامَت")
        check(!ContextualWordAnalysis.vocalizationAgrees(model: "كَتَبَتْ", candidate: "كَتَبْتُ"), "كَتَبَتْ contradicts كَتَبْتُ")
        check(!ContextualWordAnalysis.vocalizationAgrees(model: "يَسْلَمُ", candidate: "يُسَلِّم"), "different vowels/shadda rejected")
        let chosenImp = ContextualWordAnalysis(
            selectedParseIndex: 1, vocalized: "أَفْتُونَا", partOfSpeech: "Verb · Imperative", arabicTag: "فعل أمر", root: "ف ت و",
            meaningHere: "give us a ruling", actingOnIt: [], syntaxRole: "", arguments: [], clauseTranslation: "", ambiguityNote: nil
        ).anchored(with: [pastCand("أَفْتَوْنا", "ف ت و", "IV"), aftuna!], sourceWord: "أفتونا")
        check(chosenImp.vocalized == "أَفْتُونَا" && chosenImp.partOfSpeech.contains("Imperative"),
              "choosing the imperative reading keeps the model's harakat")

        // Phrase fallback note from the reading context.
        let fiqhCtx = ReadingContext(work: "", genre: "fiqh", topic: "",
                                     terms: [.init(ar: "سبقه الحدث", en: "the onset of ritual impurity"),
                                             .init(ar: "يجهرُ بالقراءة", en: "recites aloud"),
                                             .init(ar: "استخلف", en: "appoints a deputy")])
        func bare(_ note: String?) -> ContextualWordAnalysis {
            ContextualWordAnalysis(vocalized: "—", partOfSpeech: "Verb", arabicTag: "", root: nil, meaningHere: "x",
                                   contextNote: note, actingOnIt: [], syntaxRole: "", arguments: [], clauseTranslation: "", ambiguityNote: nil)
        }
        check(bare(nil).withPhraseNote(from: fiqhCtx, sourceWord: "سبقه").contextNote?.contains("سبقه الحدث") == true,
              "word inside a listed phrase gets the phrase note")
        check(bare(nil).withPhraseNote(from: fiqhCtx, sourceWord: "ويجهر").contextNote?.contains("recites aloud") == true,
              "a و-prefixed word still matches its phrase")
        check(bare(nil).withPhraseNote(from: fiqhCtx, sourceWord: "استخلف").contextNote == nil,
              "a single-word term is not a phrase note")
        check(bare(nil).withPhraseNote(from: fiqhCtx, sourceWord: "ويقول").contextNote == nil,
              "a word in no listed phrase gets no note")
        check(bare("Model's own note.").withPhraseNote(from: fiqhCtx, sourceWord: "سبقه").contextNote == "Model's own note.",
              "the model's own note wins")

        // No finite verb right after في / إلى / عن / على; مَن "who" (spelled من) keeps its verb.
        func cand(_ id: Int, _ voc: String, verb: Bool) -> BuckwalterCandidate {
            BuckwalterCandidate(id: id, vocalized: voc, lemma: "", root: "د ف ع", isVerb: verb, isNoun: !verb, isParticle: false,
                                verbFormLabel: nil, englishPOS: verb ? "Verb · Form I · Past Active" : "Noun / Verbal Noun",
                                arabicTag: verb ? "فعل ماضٍ" : "اسم / مصدر", affixNote: nil)
        }
        let dafa = [cand(0, "دَفَعَها", verb: true), cand(1, "دَفْعها", verb: false)]
        let afterFi = BuckwalterAnalyzer.droppingVerbsAfterPreposition(dafa, word: "دفعها", line: "وقد اجتهد في دفعها عن نفسه", occurrence: nil)
        check(afterFi.count == 1 && afterFi[0].id == 0 && !afterFi[0].isVerb, "في دفعها keeps only the noun reading, renumbered")
        check(BuckwalterAnalyzer.droppingVerbsAfterPreposition(dafa, word: "دفعها", line: "ثم دفعها إليه", occurrence: nil).count == 2,
              "no preposition before the word: both readings stay")
        check(BuckwalterAnalyzer.droppingVerbsAfterPreposition(dafa, word: "دفعها", line: "رحم الله من دفعها", occurrence: nil).count == 2,
              "من (possibly مَن 'who') does not drop the verb")
        check(BuckwalterAnalyzer.droppingVerbsAfterPreposition(dafa, word: "دفعها", line: "دفعها ثم رغب في دفعها", occurrence: 1).count == 2,
              "only the clicked occurrence counts")
        check(BuckwalterAnalyzer.prepositionBefore(word: "دفعها", line: "وقد اجتهد في دفعها عن نفسه", occurrence: nil) == "في",
              "prepositionBefore finds في")

        // Genitive endings after a preposition: fix only what is never genitive.
        let gen: [(String, String?)] = [
            ("دَفْعَهَا", "دَفْعِهَا"), ("بَيْتَهُ", "بَيْتِهِ"), ("أَمْرُهُمْ", "أَمْرِهِمْ"), ("الْحُكْمَ", "الْحُكْمِ"),
            ("كِتَابًا", "كِتَابٍ"), ("كِتَابٌ", "كِتَابٍ"), ("دَفْعِهَا", nil), ("مَسَاجِدَ", nil), ("وَجْهِ", nil),
            ("الْمُسْلِمُونَ", nil), ("فِيهِ", nil), ("فَهْمَ", nil),
        ]
        for (input, want) in gen {
            let got = ContextualWordAnalysis.genitiveVocalization(input)
            check(got == want, "genitive \(input) -> \(want ?? "unchanged") (got \(got ?? "unchanged"))")
        }

        // Roots morph.json files under a neighbouring heading.
        check(BuckwalterAnalyzer.correctedMisfiledRoot(raw: "انا", lemma: "ٱِسْتِئْناف") == "أ ن ف", "استئناف is أ ن ف, not أ ن ا")
        check(BuckwalterAnalyzer.correctedMisfiledRoot(raw: "انا", lemma: "أَنا") == nil, "أنا stays under أ ن ا")
        check(BuckwalterAnalyzer.correctedMisfiledRoot(raw: "جار", lemma: "أَجْبَر") == "ج ب ر", "أجبر is ج ب ر")
        check(BuckwalterAnalyzer.correctedMisfiledRoot(raw: "جار", lemma: "جار") == nil, "جار stays")
        check(BuckwalterAnalyzer.cleanRootString("نو/يف") == "ن و ف", "middle-weak alternation keeps the last radical")
        check(BuckwalterAnalyzer.cleanRootString("ضور/ضير") == "ض و ر", "full alternative roots take the first")
        check(BuckwalterAnalyzer.cleanRootString("بلو/ي") == "ب ل و", "final-weak alternation unchanged")

        // Wrong-root dictionary guard.
        check(ClassicalLexiconLoader.sectionsMissRoots(
                lane: "Root بتل:\nبتله: he cut it off", arabic: "[Mukhtār al-Ṣiḥāḥ · بتل] ب ت ل : …", verifiedRoots: ["ب ل و"]),
              "ابتُلي: بتل sections for a ب ل و word are replaced")
        check(!ClassicalLexiconLoader.sectionsMissRoots(
                lane: "Root بلا:\nبلاه: he tried him", arabic: "", verifiedRoots: ["ب ل و"]),
              "weak radicals: بلا is the same root as ب ل و")
        check(!ClassicalLexiconLoader.sectionsMissRoots(
                lane: "Root مر:\nمرّ: he passed", arabic: "", verifiedRoots: ["م ر ر"]),
              "doubled root: مر is the same root as م ر ر")
        check(!ClassicalLexiconLoader.sectionsMissRoots(
                lane: "Root اجر:\n…\n\nRoot مجر:\n…", arabic: "", verifiedRoots: ["م ج ر", "أ ج ر"]),
              "one matching section is enough (مأجورين keeps أجر)")
        check(ClassicalLexiconLoader.sectionsMissRoots(
                lane: "Root عني:\n…", arabic: "[al-Mufradāt · عنو] …", verifiedRoots: ["ع و ن"]),
              "أعان: عني/عنو sections for an ع و ن word are replaced")
        check(!ClassicalLexiconLoader.sectionsMissRoots(lane: "", arabic: "", verifiedRoots: ["ب ل و"]),
              "no sections: nothing to replace here")
        check(ClassicalLexiconLoader.preferringVerifiedRoots("Root بتل:\nsever\n\nRoot بلو:\ntry", verifiedRoots: ["ب ل و"])
                == "Root بلو:\ntry\n\nRoot بتل:\nsever", "Lane: the verified root's block moves ahead of بتل")
        check(ClassicalLexiconLoader.preferringVerifiedRoots("[Mukhtār al-Ṣiḥāḥ · بتل] x\n\n[al-Mufradāt · بلو] y", verifiedRoots: ["ب ل و"])
                == "[al-Mufradāt · بلو] y\n\n[Mukhtār al-Ṣiḥāḥ · بتل] x", "Arabic dictionaries: same reordering")
        check(ClassicalLexiconLoader.preferringVerifiedRoots("Root اجر:\na\n\nRoot مجر:\nb", verifiedRoots: ["م ج ر", "أ ج ر"])
                == "Root اجر:\na\n\nRoot مجر:\nb", "all blocks verified: order unchanged")

        print(failures == 0 ? "\nself-test: all passed" : "\nself-test: \(failures) failed")
        return failures == 0
    }
}

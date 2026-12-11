// Offline checks for the deterministic harness guards (no Ollama needed): `qeval --selftest`.
import CoreGraphics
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

        // PDFBookStore multi-column alignment & safety guards (Jalālayn 2-column prose + OCR typos)
        func mkTok(_ idx: Int, _ w: String, _ x: Double, _ y: Double, _ sent: String = "old") -> PDFWordToken {
            PDFWordToken(i: idx, w: w, sentence: sent, surrounding: sent, x: x, y: y, width: 0.04, height: 0.015)
        }
        let jalalaynVerified = """
        وَيَوْمَ الْقِيَامَةِ يَكْفُرُونَ بِشِرْكِكُمْ وَلَا يُنَبِّئُكَ
        مِثْلُ خَبِيرٍ ١٤) يَا أَيُّهَا النَّاسُ أَنتُمُ الْفُقَرَاءُ إِلَى اللَّهِ وَاللَّهُ هُوَ الْغَنِيُّ
        الْحَمِيدُ ١٥ إِن يَشَأْ يُذْهِبْكُمْ وَيَأْتِ بِخَلْقٍ جَدِيدٍ ١٦
        وَمَا ذَلِكَ عَلَى اللَّهِ بِعَزِيزٍ ١٧ وَلَا تَزِرُ وَازِرَةٌ وِزْرَ أُخْرَى وَإِن
        تَدْعُ مُثْقَلَةٌ إِلَى حِمْلِهَا لَا يُحْمَلْ مِنْهُ شَيْءٌ وَلَوْ كَانَ ذَا قُرْبَى وَإِنَّمَا تُنذِرُ الَّذِينَ يَخْشَوْنَ رَبَّهُم بِالْغَيْبِ وَأَقَامُوا الصَّلَاةَ وَمَن تَزَكَّى فَإِنَّمَا يَتَزَكَّى لِنَفْسِهِ وَإِلَى اللَّهِ الْمَصِيرُ ١٨

        ٢- {ويَومَ القِيامةِ يَكفُرُونَ بِشِركِكُم} بإشراككم
        إياهم مع الله، أي: يتبرؤون منكم ومن عبادتكم إياهم. {ولا يُنبئك} بأحوال الدارين
        مِثل خَبِير ١٤ : عالم. وهو الله تعالى.
        ٣- يا أيُّها النّاسُ، أنتُمُ الفُقَراءُ إلَى اللَّهِ بكُلّ حال، {واللهُ هُوَ الغَنيُّ} عن خلقه،
        {الحَمِيدُ} ١٥ المحمود في صُنعه بهم، {إِن يَشَأْ يُذْهِبْكُمْ، ويأتِ بِخَلقٍ جَدِيدٍ} ١٦
        """
        let jalalaynGroups: [[PDFWordToken]] = [
            // Right-column Qur'an lines
            [mkTok(0, "وَيَوْمَ", 0.88, 0.27), mkTok(1, "الْقِيَامَةِ", 0.84, 0.27), mkTok(2, "يَكْفُرُونَ", 0.80, 0.27),
             mkTok(3, "بِشِرْكِكُمْ", 0.74, 0.27), mkTok(4, "وَلَا", 0.71, 0.27), mkTok(5, "يُنَبِّئُكَ", 0.67, 0.27)],
            [mkTok(6, "تَدْعُ", 0.89, 0.36), mkTok(7, "مُثْقَلَةٌ", 0.85, 0.36), mkTok(8, "إِلَى", 0.83, 0.36),
             mkTok(9, "حِمْلِهَا", 0.80, 0.36), mkTok(10, "لَا", 0.78, 0.36), mkTok(11, "يُحْمَلْ", 0.75, 0.36),
             mkTok(12, "مِنْهُ", 0.73, 0.36), mkTok(13, "شَيْءٌ", 0.70, 0.36)],
            [mkTok(14, "إِنَّمَا", 0.88, 0.38), mkTok(15, "تُنذِرُ", 0.85, 0.38), mkTok(16, "ٱلَّذِينَ", 0.82, 0.38),
             mkTok(17, "يَخْشَوْنَ", 0.77, 0.38), mkTok(18, "رَبَّهُم", 0.74, 0.38), mkTok(19, "بِٱلْغَيْبِ", 0.69, 0.38),
             mkTok(20, "وَأَقَامُوا", 0.65, 0.38), mkTok(21, "الصَّلَوةَ", 0.61, 0.38)],
            // Left-column Tafsīr lines containing OCR typos & short words
            [mkTok(22, "إياهم", 0.56, 0.33), mkTok(23, "مع", 0.54, 0.33), mkTok(24, "الله", 0.51, 0.33),
             mkTok(25, "اي", 0.48, 0.33), mkTok(26, "يتبرؤون", 0.43, 0.33), mkTok(27, "منكم", 0.40, 0.33),
             mkTok(28, "ومن", 0.37, 0.33), mkTok(29, "عِبادتكم", 0.32, 0.33), mkTok(30, "إياهم", 0.28, 0.33),
             mkTok(31, "ولا", 0.25, 0.33), mkTok(32, "يُنبثك", 0.20, 0.33), mkTok(33, "بأحوال", 0.15, 0.33),
             mkTok(34, "الدارين", 0.10, 0.33)],
            [mkTok(35, "يا", 0.54, 0.37), mkTok(36, "أيُّها", 0.51, 0.37), mkTok(37, "النّاسُ", 0.46, 0.37),
             mkTok(38, "أنتُمُ", 0.43, 0.37), mkTok(39, "الفُقَراءُ", 0.39, 0.37), mkTok(40, "إلى", 0.37, 0.37),
             mkTok(41, "اللَّهِ", 0.35, 0.37), mkTok(42, "بكُلّ", 0.31, 0.37), mkTok(43, "حال", 0.28, 0.37),
             mkTok(44, "وللهُ", 0.24, 0.37), mkTok(45, "هُوَ", 0.22, 0.37), mkTok(46, "الغَنيُّ", 0.17, 0.37)],
            [mkTok(47, "الحَمِيدُ", 0.53, 0.39), mkTok(48, "المحمود", 0.45, 0.39), mkTok(49, "في", 0.43, 0.39),
             mkTok(50, "صُنعه", 0.39, 0.39), mkTok(51, "بهم", 0.36, 0.39), mkTok(52, "إن", 0.33, 0.39),
             mkTok(53, "يَشَأْ", 0.30, 0.39), mkTok(54, "يُذمِبْكُم", 0.25, 0.39), mkTok(55, "ويأتِ", 0.21, 0.39),
             mkTok(56, "بِخَلقٍ", 0.17, 0.39), mkTok(57, "جَدِيدٍ", 0.13, 0.39)]
        ]
        let aligned = PDFBookStore.alignVerifiedText(jalalaynVerified, ontoLineGroups: jalalaynGroups)
        check(aligned.count == 58, "aligned preserves all 58 tokens (got \(aligned.count))")
        check(aligned[32].w == "يُنبئك" && aligned[32].sentence.contains("بأحوال الدارين"),
              "يُنبثك fixed to يُنبئك with Tafsīr context (got \(aligned[32].w) | \(aligned[32].sentence))")
        check(aligned[54].w == "يُذْهِبْكُمْ" && aligned[54].sentence.contains("يُذْهِبْكُمْ"),
              "يُذمِبْكُم fixed to يُذْهِبْكُمْ with verse 16 context (got \(aligned[54].w) | \(aligned[54].sentence))")
        check(aligned[40].w == "إلَى" || aligned[40].w == "إلى",
              "short preposition إلى on merged line is never replaced by الَّذِينَ (got \(aligned[40].w))")
        check(aligned[24].w == "اللّه" || aligned[24].w == "الله",
              "short word الله not corrupted across columns (got \(aligned[24].w))")
        check(aligned[19].w == "بِٱلْغَيْبِ" || aligned[19].w == "بِالْغَيْبِ",
              "alif wasla token بِٱلْغَيْبِ stays intact (got \(aligned[19].w))")

        // orderVisionLinesForReading separates unequal 2-column prose (Right col before Left col) while keeping poetry paired
        func mkLine(_ text: String, x: Double, yTop: Double, w: Double = 0.28, h: Double = 0.018, wordCount: Int = 5) -> PDFBookStore.RawVisionLine {
            let box = CGRect(x: x, y: 1.0 - yTop - h, width: w, height: h)
            let dummyWords = (0..<wordCount).map { k in
                (word: "\(text)_\(k)", range: text.startIndex..<text.startIndex, box: box)
            }
            return PDFBookStore.RawVisionLine(text: text, box: box, words: dummyWords)
        }
        let proseMix: [PDFBookStore.RawVisionLine] = [
            mkLine("R1", x: 0.62, yTop: 0.10, w: 0.28, h: 0.022),
            mkLine("L1", x: 0.10, yTop: 0.10, w: 0.45, h: 0.015),
            mkLine("R2", x: 0.62, yTop: 0.14, w: 0.28, h: 0.022),
            mkLine("L2", x: 0.10, yTop: 0.13, w: 0.45, h: 0.015),
            mkLine("R3", x: 0.62, yTop: 0.18, w: 0.28, h: 0.022),
            mkLine("L3", x: 0.10, yTop: 0.16, w: 0.45, h: 0.015),
            mkLine("L4", x: 0.10, yTop: 0.19, w: 0.45, h: 0.015),
            mkLine("L5", x: 0.10, yTop: 0.22, w: 0.45, h: 0.015),
            mkLine("FN1", x: 0.10, yTop: 0.56, w: 0.80, h: 0.015)
        ]
        let orderedProse = PDFBookStore.orderVisionLinesForReading(proseMix).map(\.text)
        check(orderedProse == ["R1", "R2", "R3", "L1", "L2", "L3", "L4", "L5", "FN1"],
              "2-column prose orders Right col then Left col then full-width footnote (got \(orderedProse))")

        let poetryCouplets: [PDFBookStore.RawVisionLine] = [
            mkLine("P1R", x: 0.55, yTop: 0.20, w: 0.30, h: 0.018, wordCount: 4),
            mkLine("P1L", x: 0.15, yTop: 0.20, w: 0.30, h: 0.018, wordCount: 4),
            mkLine("P2R", x: 0.55, yTop: 0.25, w: 0.30, h: 0.018, wordCount: 4),
            mkLine("P2L", x: 0.15, yTop: 0.25, w: 0.30, h: 0.018, wordCount: 4),
            mkLine("P3R", x: 0.55, yTop: 0.30, w: 0.30, h: 0.018, wordCount: 4),
            mkLine("P3L", x: 0.15, yTop: 0.30, w: 0.30, h: 0.018, wordCount: 4)
        ]
        let orderedPoetry = PDFBookStore.orderVisionLinesForReading(poetryCouplets).map(\.text)
        check(orderedPoetry == ["P1R", "P1L", "P2R", "P2L", "P3R", "P3L"],
              "2-column poetry couplets stay paired RTL (got \(orderedPoetry))")

        // Multi-clause line cache isolation & page 438 clause slicing (الأوقات vs والإرشاد)
        let clauseA = "وَمِنْهُمْ مُقْتَصِدٌ يَعْمَلُ بِهِ فِي أَغْلَبِ الْأَوْقَاتِ"
        let clauseB = "﴿وَمِنْهُمْ سَابِقٌ بِالْخَيْرَاتِ﴾ يَضُمُّ إِلَى الْعَمَلِ بِهِ التَّعْلِيمَ وَالْإِرْشَادَ إِلَى الْعَمَلِ"
        check(!ContextualWordAnalysis.clauseContainsWord(clauseA, word: "والإرشاد"),
              "clauseContainsWord rejects preceding clause lacking والارشاد")
        check(ContextualWordAnalysis.clauseContainsWord(clauseB, word: "والإرشاد")
              && ContextualWordAnalysis.clauseContainsWord(clauseB, word: "التعليم"),
              "clauseContainsWord matches والارشاد and التعليم inside their clause")

        var mockClauseCache: [String: [ClauseContext]] = [:]
        let lineKey = "gemma4:26b|الأوقات، ﴿ومنهم سابق بالخيرات﴾ يضم إلى العمل به التعليم والإرشاد"
        ScholarAIEngine.recordCachedClause(
            ClauseContext(translation: "...and among them is the moderate one...", vocalized: clauseA),
            in: &mockClauseCache,
            key: lineKey,
            forWord: "الأوقات"
        )
        check(ScholarAIEngine.lookupCachedClause(in: mockClauseCache, key: lineKey, containing: "والإرشاد") == nil,
              "multi-clause cache does not return الأوقات clause for والإرشاد")
        ScholarAIEngine.recordCachedClause(
            ClauseContext(translation: "...joining instruction and guidance to action", vocalized: clauseB),
            in: &mockClauseCache,
            key: lineKey,
            forWord: "والإرشاد"
        )
        check(ScholarAIEngine.lookupCachedClause(in: mockClauseCache, key: lineKey, containing: "التعليم")?.vocalized == clauseB
              && ScholarAIEngine.lookupCachedClause(in: mockClauseCache, key: lineKey, containing: "الأوقات")?.vocalized == clauseA,
              "multi-clause cache stores both clauses independently on the same line")

        let straddledLine = "الأوقات، ﴿ومنهم سابق بالخيرات﴾ يضم إلى العمل به التعليم والإرشاد إلى العمل،"
        if let irshadRange = straddledLine.range(of: "والإرشاد") {
            let (sliced, _) = PDFBookStore.contextWindow(
                lines: [straddledLine], lineIdx: 0, lineStr: straddledLine, wordRange: irshadRange
            )
            check(sliced.hasPrefix("﴿ومنهم") && !sliced.contains("الأوقات"),
                  "contextWindow trims preceding clause الأوقات، before ﴿ومنهم (got \(sliced))")
        } else {
            check(false, "failed to locate والإرشاد in straddledLine")
        }

        // DecodeBridgeStore key canonicalization & JSON parsing
        let bridgeKey = DecodeBridgeStore.canonicalKey(root: "ع ل م", patternId: "mafal", word: "مَعْلَم")
        check(bridgeKey == "علم|mafal|معلم", "DecodeBridgeStore canonicalKey normalizes root/word (got \(bridgeKey))")

        let plainBridge = DecodeBridgeService.parseBridgeJSON(#"{"bestSense": "landmark, mark", "bridge": "From root علم (know) + مَفْعَل (place/sign): a known spot or distinguishing landmark."}"#)
        check(plainBridge?.bestSense == "landmark, mark" && (plainBridge?.bridge.contains("landmark") == true),
              "parseBridgeJSON decodes plain JSON payload")

        let fencedBridge = DecodeBridgeService.parseBridgeJSON("```json\n{\"bestSense\": \"desk, office\", \"bridge\": \"Place for writing.\"}\n```")
        check(fencedBridge?.bestSense == "desk, office" && fencedBridge?.bridge == "Place for writing.",
              "parseBridgeJSON strips markdown code fences")

        check(DecodeBridgeService.parseBridgeJSON(#"{"bestSense": "desk", "bridge": "   "}"#) == nil,
              "parseBridgeJSON rejects empty bridge")

        // Ollama keep_alive default, fallback, & unload request construction
        let prevKeepAlive = UserDefaults.standard.object(forKey: ScholarAIEngine.ollamaKeepAliveDefaultsKey)
        UserDefaults.standard.removeObject(forKey: ScholarAIEngine.ollamaKeepAliveDefaultsKey)
        check(ScholarAIEngine.configuredOllamaKeepAlive == "5m",
              "Ollama keep_alive defaults to 5m")
        UserDefaults.standard.set("bogus", forKey: ScholarAIEngine.ollamaKeepAliveDefaultsKey)
        check(ScholarAIEngine.configuredOllamaKeepAlive == "5m",
              "invalid Ollama keep_alive falls back to 5m")
        UserDefaults.standard.set("2m", forKey: ScholarAIEngine.ollamaKeepAliveDefaultsKey)
        check(ScholarAIEngine.configuredOllamaKeepAlive == "2m",
              "valid Ollama keep_alive setting is respected")
        if let prevKeepAlive {
            UserDefaults.standard.set(prevKeepAlive, forKey: ScholarAIEngine.ollamaKeepAliveDefaultsKey)
        } else {
            UserDefaults.standard.removeObject(forKey: ScholarAIEngine.ollamaKeepAliveDefaultsKey)
        }

        if let unloadReq = ScholarAIEngine.makeOllamaUnloadRequest(
            baseURL: "http://127.0.0.1:11434/v1/chat/completions",
            model: "gemma4:26b"
        ),
           let bodyData = unloadReq.httpBody,
           let bodyObj = try? JSONSerialization.jsonObject(with: bodyData) as? [String: Any] {
            check(unloadReq.url?.absoluteString == "http://127.0.0.1:11434/api/generate"
                  && unloadReq.httpMethod == "POST"
                  && (bodyObj["model"] as? String) == "gemma4:26b"
                  && (bodyObj["keep_alive"] as? Int) == 0,
                  "makeOllamaUnloadRequest targets /api/generate with keep_alive: 0")
        } else {
            check(false, "makeOllamaUnloadRequest constructs valid request")
        }

        // PDFBookStore book rename logic (valid trim + whitespace/missing rejection)
        var mockBooks = [
            PDFBookMeta(
                id: "b1",
                title: "Old Book Title",
                filename: "old.pdf",
                pageCount: 10,
                lastPage: 1,
                addedAt: 1,
                lastOpenedAt: 1,
                hasCover: false,
                verifiedPages: []
            )
        ]
        check(PDFBookStore.applyRename("   \n ", to: &mockBooks, id: "b1") == nil
              && mockBooks[0].title == "Old Book Title",
              "applyRename rejects blank/whitespace titles")
        let renamedMeta = PDFBookStore.applyRename("  تفسير الجلالين  ", to: &mockBooks, id: "b1")
        check(renamedMeta?.title == "تفسير الجلالين" && mockBooks[0].title == "تفسير الجلالين",
              "applyRename trims and updates book title")
        check(PDFBookStore.applyRename("Missing", to: &mockBooks, id: "nope") == nil,
              "applyRename returns nil for unknown book id")

        print(failures == 0 ? "\nself-test: all passed" : "\nself-test: \(failures) failed")
        return failures == 0
    }
}

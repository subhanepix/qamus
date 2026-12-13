import AppKit
import SwiftUI

struct ScholarInspectorView: View {
    let webBridge: WebBridgeController
    @Bindable var ai: ScholarAIEngine
    @Bindable var scanDock: ScanDockStore

    @State private var manualPassage = ""
    @State private var customQuestion = ""
    @State private var showEngineSettings = false
    @Environment(\.nativeTheme) private var theme

    private var activePassageForQuestions: String {
        if !scanDock.surroundingContextText.isEmpty {
            return scanDock.surroundingContextText
        }
        if !scanDock.selectedLineText.isEmpty {
            return scanDock.selectedLineText
        }
        return manualPassage.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        VStack(spacing: 0) {
            inspectorHeader
                .padding(.top, webBridge.isDesk ? 44 : 0)

            Divider()
                .opacity(0.5)

            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    passageContextCard
                    structuredOutputSection
                    freeformOutputSection
                    secondaryToolsSection
                }
                .padding(14)
                .padding(.bottom, 8)
            }
            .animation(.spring(response: 0.34, dampingFraction: 0.84), value: ai.structuredAnalysis != nil)

            askBar
                .padding(.horizontal, 12)
                .padding(.bottom, 12)
                .padding(.top, 6)
        }
        .background {
            ZStack(alignment: .leading) {
                Rectangle().fill(theme.card())
                Rectangle()
                    .fill(theme.stroke(0.14))
                    .frame(width: 1)
            }
            .ignoresSafeArea()
        }
        .tint(theme.accent)
        .themedColorScheme(theme)
        .onAppear {
            ai.refreshOllamaModels()
        }
    }

    // MARK: - Header

    private var inspectorHeader: some View {
        HStack(spacing: 8) {
            Image(systemName: "text.magnifyingglass")
                .foregroundStyle(theme.accent)
            VStack(alignment: .leading, spacing: 1) {
                Text("Context & Grammar")
                    .font(theme.headlineFont)
                Text(engineSubtitle)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer()
            Button {
                ai.refreshOllamaModels()
                showEngineSettings.toggle()
            } label: {
                Image(systemName: "slider.horizontal.3")
            }
            .buttonStyle(.borderless)
            .help("Local AI Model & Engine Settings")
            .popover(isPresented: $showEngineSettings, arrowEdge: .bottom) {
                EngineSettingsPopoverView(ai: ai, scanDock: scanDock)
                    .environment(\.nativeTheme, theme)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }

    private var engineSubtitle: String {
        if ai.backendMode == .appleOnDevice {
            return ai.appleAvailabilityLabel
        }
        let thinkTag = (ai.isReasoningModel && ai.enableGrammarReasoning) ? " · Reasoning" : ""
        return "Local · \(ai.localModelName)\(thinkTag)"
    }

    // MARK: - Immediate Passage / Scanned Line Card

    @ViewBuilder
    private var passageContextCard: some View {
        if !scanDock.selectedLineText.isEmpty {
            scannedLineCard
        } else {
            manualPassageCard
        }
    }

    private var scannedLineCard: some View {
        let word = scanDock.selectedWord.isEmpty ? webBridge.snapshot.displayTitle : scanDock.selectedWord
        let line = scanDock.selectedLineText
        let surrounding = scanDock.surroundingContextText.isEmpty ? line : scanDock.surroundingContextText
        let hasMultiLineContext = surrounding.contains("\n")

        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Label("ACTIVE LINE", systemImage: "text.quote")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(theme.accent)

                if hasMultiLineContext {
                    Text("+context")
                        .font(.system(size: 9.5, weight: .medium))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1.5)
                        .background(theme.well(0.6), in: Capsule())
                        .help("Surrounding lines are automatically included so wrapped sentences stay intact")
                }

                Spacer()

                Toggle("Auto", isOn: $scanDock.autoExplainOnTap)
                    .toggleStyle(.switch)
                    .controlSize(.mini)
                    .font(.caption2)
                    .help("Automatically analyze clicked words in the Scanned Page dock")

                Button {
                    scanDock.clearSelection()
                } label: {
                    Image(systemName: "xmark")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.borderless)
                .help("Clear active scanned line")
            }

            Text(highlightedLine(line: line, word: word))
                .font(.custom("Geeza Pro", size: 17))
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: .infinity, alignment: .trailing)
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(theme.well(0.35), in: RoundedRectangle(cornerRadius: theme.innerCorner(8)))
                .textSelection(.enabled)

            HStack {
                if !word.isEmpty {
                    Text(word)
                        .font(.custom("Geeza Pro", size: 15))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .background(theme.wordChip, in: Capsule())
                }
                Spacer()
                Button {
                    ai.run(
                        action: .analyzeInContext(word: word, line: line, surrounding: surrounding, bypassCache: true),
                        snapshot: webBridge.snapshot
                    )
                } label: {
                    Label("Analyze", systemImage: "sparkles")
                        .font(.caption.weight(.medium))
                }
                .themedProminentButton(theme)
                .controlSize(.small)
                .disabled(word.isEmpty || ai.isGenerating)
            }
        }
        .padding(12)
        .liquidCard(theme, cornerRadius: theme.cardCorner(14), stroke: theme.activeCardStroke)
    }

    private var manualPassageCard: some View {
        let snap = webBridge.snapshot
        let trimmedPassage = manualPassage.trimmingCharacters(in: .whitespacesAndNewlines)
        let targetWord = snap.displayTitle

        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("IMMEDIATE CONTEXT", systemImage: "text.alignright")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                if !trimmedPassage.isEmpty {
                    Button("Clear") {
                        manualPassage = ""
                    }
                    .buttonStyle(.borderless)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                }
            }

            TextField("Paste an Arabic sentence or scan a PDF (⌘⇧V)…", text: $manualPassage, axis: .vertical)
                .lineLimit(2...4)
                .textFieldStyle(.roundedBorder)
                .font(.custom("Geeza Pro", size: 15))
                .multilineTextAlignment(.trailing)

            HStack {
                if snap.hasLookup {
                    Text("Word: \(targetWord)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                } else {
                    Text("Look up a word or tap one in Scanned Page")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button {
                    ai.run(
                        action: .analyzeInContext(
                            word: targetWord,
                            line: trimmedPassage,
                            surrounding: trimmedPassage,
                            bypassCache: true
                        ),
                        snapshot: snap
                    )
                } label: {
                    Label("Analyze", systemImage: "sparkles")
                        .font(.caption.weight(.medium))
                }
                .themedProminentButton(theme)
                .controlSize(.small)
                .disabled(!snap.hasLookup || trimmedPassage.isEmpty || ai.isGenerating)
            }
        }
        .padding(12)
        .liquidCard(theme, cornerRadius: theme.cardCorner(14), stroke: theme.stroke(0.14))
    }

    // MARK: - Structured Word-in-Context Grammar Card

    @ViewBuilder
    private var structuredOutputSection: some View {
        if let err = ai.errorMessage {
            VStack(alignment: .leading, spacing: 6) {
                Label("Could not analyze", systemImage: "exclamationmark.triangle.fill")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.orange)
                Text(err)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.orange.opacity(0.09), in: RoundedRectangle(cornerRadius: theme.cardCorner(10)))
        }

        if ai.isGenerating && ai.structuredAnalysis == nil && ai.outputText.isEmpty {
            HStack(spacing: 10) {
                ProgressView()
                    .controlSize(.small)
                Text(ai.statusLabel.isEmpty ? "Analyzing…" : ai.statusLabel)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
                Button("Stop") { ai.cancel() }
                    .buttonStyle(.link)
                    .font(.caption)
            }
            .padding(12)
            .liquidCard(theme, cornerRadius: theme.cardCorner(14), stroke: theme.stroke(0.14))
        }

        if let analysis = ai.structuredAnalysis {
            structuredCard(analysis)
        }
    }

    private func structuredCard(_ analysis: ContextualWordAnalysis) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            // Top bar: Morphology & vocalized headword
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 5) {
                        Text(analysis.partOfSpeech)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(theme.accent)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(analysis.arabicTag)
                        .font(.custom("Geeza Pro", size: 13))
                        .foregroundStyle(.secondary)
                    verificationBadge(for: analysis)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(analysis.vocalized)
                        .font(.custom("Geeza Pro", size: 24))
                        .fontWeight(.bold)
                        .textSelection(.enabled)
                    if let root = analysis.root, !root.isEmpty {
                        Text("Root · \(root)")
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(theme.rootText)
                    }
                }
            }

            Divider()

            // 1. Meaning Here
            VStack(alignment: .leading, spacing: 4) {
                sectionLabel("MEANING HERE")
                Text(analysis.meaningHere)
                    .font(.callout.weight(.medium))
                    .foregroundStyle(.primary)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
            }

            // 2. Acting on It (العوامل والمتعلقات)
            if !analysis.actingOnIt.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    sectionLabel("ACTING ON IT · العوامل")
                    ForEach(analysis.actingOnIt) { mod in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(mod.particle)
                                .font(.custom("Geeza Pro", size: 16))
                                .fontWeight(.semibold)
                                .foregroundStyle(theme.particleText)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(theme.particleChip, in: RoundedRectangle(cornerRadius: theme.innerCorner(6)))

                            VStack(alignment: .leading, spacing: 1) {
                                Text(mod.role)
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.primary)
                                Text(mod.effect)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(7)
                        .background(theme.well(0.32), in: RoundedRectangle(cornerRadius: theme.innerCorner(8)))
                    }
                }
            }

            // 3. Grammar & Syntactic Role (الإعراب)
            VStack(alignment: .leading, spacing: 6) {
                sectionLabel("GRAMMAR & ROLE · الإعراب")
                Text(analysis.syntaxRole)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.primary)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)

                if !analysis.arguments.isEmpty {
                    VStack(spacing: 5) {
                        ForEach(analysis.arguments) { arg in
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text(arg.relation)
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                    Spacer()
                                    Text(arg.arabic)
                                        .font(.custom("Geeza Pro", size: 16))
                                        .foregroundStyle(.primary)
                                        .multilineTextAlignment(.trailing)
                                        .textSelection(.enabled)
                                }
                                if let note = arg.note, !note.isEmpty {
                                    Text(note)
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 6)
                            .background(theme.well(0.28), in: RoundedRectangle(cornerRadius: theme.innerCorner(7)))
                        }
                    }
                }
            }

            // 4. Clause Translation & Context-Vocalized Line
            VStack(alignment: .leading, spacing: 6) {
                if let diac = analysis.diacritizedLine, !diac.isEmpty {
                    sectionLabel("VOCALIZED LINE · CAMeL")
                    Text(diac)
                        .font(.custom("Geeza Pro", size: 15))
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                        .background(theme.well(0.25), in: RoundedRectangle(cornerRadius: theme.innerCorner(7)))
                        .textSelection(.enabled)
                }
                sectionLabel("CLAUSE TRANSLATION")
                Text("“\(analysis.clauseTranslation)”")
                    .font(.caption)
                    .italic()
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
            }

            // 5. Cross-Check / Ambiguity Caution Notes
            if let alt = analysis.camelAlternative, !alt.isEmpty {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.caption)
                        .foregroundStyle(.orange)
                    Text(alt)
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(.primary)
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                }
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: theme.innerCorner(8)))
            }

            if let note = analysis.ambiguityNote, !note.isEmpty {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "info.circle.fill")
                        .font(.caption)
                        .foregroundStyle(.orange)
                    Text(note)
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.orange.opacity(0.08), in: RoundedRectangle(cornerRadius: theme.innerCorner(8)))
            }

            // Footer actions
            HStack {
                Text("Draft parse · verify subtle iʿrāb")
                    .font(.system(size: 10))
                    .foregroundStyle(.tertiary)
                Spacer()
                Button {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(analysis.plainTextSummary, forType: .string)
                } label: {
                    Image(systemName: "doc.on.doc")
                        .font(.caption)
                }
                .buttonStyle(.borderless)
                .help("Copy structured summary")

                Button {
                    ai.clear()
                } label: {
                    Image(systemName: "xmark")
                        .font(.caption)
                }
                .buttonStyle(.borderless)
                .help("Clear")
            }
        }
        .padding(14)
        .liquidCard(theme, cornerRadius: theme.cardCorner(14), stroke: theme.stroke(0.14))
    }

    private func sectionLabel(_ title: String) -> some View {
        Text(title)
            .font(.system(size: 9.5, weight: theme.sectionLabelWeight))
            .tracking(0.4)
            .foregroundStyle(theme.sectionLabel)
    }

    @ViewBuilder
    private func verificationBadge(for analysis: ContextualWordAnalysis) -> some View {
        let pct = analysis.camelConfidence.map { Int(($0 * 100.0).rounded()) }
        switch analysis.camelAgreement {
        case "agreed":
            Label(
                pct.map { "CAMeL verified (\($0)%)" } ?? "CAMeL verified",
                systemImage: "checkmark.seal.fill"
            )
            .font(.system(size: 9.5, weight: .semibold))
            .foregroundStyle(theme.accent)
            .help("CAMeL Tools BERT Arabic parser and the local LLM agree on this parse")
        case "check":
            Label("Check parse · CAMeL vs AI", systemImage: "exclamationmark.triangle.fill")
                .font(.system(size: 9.5, weight: .semibold))
                .foregroundStyle(Color.orange)
                .help("CAMeL Tools and the LLM disagreed — see the amber cross-check note below")
        case "split":
            Label(
                pct.map { "CAMeL split (\($0)%)" } ?? "CAMeL split",
                systemImage: "questionmark.circle.fill"
            )
            .font(.system(size: 9.5, weight: .semibold))
            .foregroundStyle(Color.orange)
            .help("CAMeL Tools found close competing parses — verify harakat in context")
        default:
            Label(
                analysis.morphVerified ? "Buckwalter verified" : "AI-inferred morphology",
                systemImage: analysis.morphVerified ? "checkmark.seal.fill" : "sparkles"
            )
            .font(.system(size: 9.5, weight: .medium))
            .foregroundStyle(analysis.morphVerified ? theme.accent : Color.secondary)
            .help(
                analysis.morphVerified
                    ? "Tense, voice, form, and root anchored to Qamus's deterministic Buckwalter analyzer"
                    : "Rare/unlisted word or override — morphology inferred directly by the model"
            )
        }
    }

    // MARK: - Freeform Output (TL;DR, Arabic Dicts, Flashcards, Follow-up Questions)

    @ViewBuilder
    private var freeformOutputSection: some View {
        if !ai.outputText.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(ai.activeTitle)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(theme.accent)
                    Spacer()
                    if ai.isGenerating {
                        ProgressView().controlSize(.mini)
                        Button("Stop") { ai.cancel() }
                            .buttonStyle(.link)
                            .font(.caption)
                    } else {
                        Button {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(ai.outputText, forType: .string)
                        } label: {
                            Image(systemName: "doc.on.doc")
                        }
                        .buttonStyle(.borderless)
                        .help("Copy response")

                        Button {
                            ai.clear()
                        } label: {
                            Image(systemName: "xmark")
                        }
                        .buttonStyle(.borderless)
                        .help("Clear response")
                    }
                }

                Text(markdownAttributed(ai.outputText))
                    .font(.callout)
                    .lineSpacing(4)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(14)
            .liquidCard(theme, cornerRadius: theme.cardCorner(14), stroke: theme.stroke(0.14))
        }
    }

    // MARK: - Compact Dictionary Entry Tools

    @ViewBuilder
    private var secondaryToolsSection: some View {
        let snap = webBridge.snapshot
        if snap.hasLookup {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("ENTRY TOOLS · \(snap.displayTitle)")
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Spacer()
                    if !snap.roots.isEmpty {
                        Text(snap.roots.joined(separator: " · "))
                            .font(.caption2)
                            .foregroundStyle(theme.rootText)
                    }
                }

                HStack(spacing: 6) {
                    toolButton("TL;DR", icon: "text.alignleft", disabled: ai.isGenerating) {
                        ai.run(action: .summarizeEntry, snapshot: snap)
                    }
                    toolButton("Arabic Dict", icon: "character.book.closed.ar", disabled: ai.isGenerating || !snap.hasArabicDicts) {
                        ai.run(action: .explainArabicDict, snapshot: snap)
                    }
                    toolButton("Flashcard", icon: "rectangle.on.rectangle.angled", disabled: ai.isGenerating) {
                        ai.run(action: .draftFlashcard, snapshot: snap)
                    }
                }
            }
            .padding(.top, 2)
        }
    }

    private func toolButton(_ title: String, icon: String, disabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Image(systemName: icon)
                    .font(.caption2)
                Text(title)
                    .font(.caption2.weight(.medium))
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 4)
        }
        .themedBorderedButton(theme)
        .controlSize(.small)
        .disabled(disabled)
    }

    // MARK: - Ask Bar (Floating Liquid Glass Pill)

    private var askBar: some View {
        let canSend = !customQuestion.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !ai.isGenerating
        return GlassEffectContainer(spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: "sparkles")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(theme.accent)

                TextField("Ask about this word or grammar…", text: $customQuestion)
                    .textFieldStyle(.plain)
                    .font(.callout)
                    .onSubmit { submitQuestion() }

                Button {
                    submitQuestion()
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 11.5, weight: .bold))
                        .foregroundStyle(canSend ? theme.onAccent : .secondary)
                        .frame(width: 24, height: 24)
                        .background(
                            Circle()
                                .fill(canSend ? theme.accent : Color.secondary.opacity(0.18))
                        )
                }
                .buttonStyle(.plain)
                .disabled(!canSend)
                .help("Send question to Scholar AI")
            }
            .padding(.leading, 12)
            .padding(.trailing, 7)
            .padding(.vertical, 7)
            .glassEffect(.regular, in: .capsule)
            .shadow(color: theme.cardShadow, radius: 10, y: 4)
        }
    }

    // MARK: - Helpers

    private func highlightedLine(line: String, word: String) -> AttributedString {
        var attr = AttributedString(line)
        if !word.isEmpty, let range = attr.range(of: word) {
            attr[range].foregroundColor = theme.lineHighlightText
            attr[range].backgroundColor = theme.lineHighlightBackground
        }
        return attr
    }

    private func submitQuestion() {
        let q = customQuestion.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        customQuestion = ""
        ai.run(
            action: .customQuestion(question: q, passage: activePassageForQuestions),
            snapshot: webBridge.snapshot
        )
    }

    private func markdownAttributed(_ text: String) -> AttributedString {
        (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
            ?? AttributedString(text)
    }
}

/// Shared AI, CAMeL, OCR & auto-analyze settings popover (accessible from both the native titlebar and the inspector).
struct EngineSettingsPopoverView: View {
    @Bindable var ai: ScholarAIEngine
    @Bindable var scanDock: ScanDockStore
    @Environment(\.nativeTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("On-Device AI Engine")
                .font(theme.headlineFont)

            Picker("Engine", selection: $ai.backendMode) {
                ForEach(AIBackendMode.allCases) { mode in
                    Text(mode.rawValue).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .labelsHidden()

            if ai.backendMode == .appleOnDevice {
                VStack(alignment: .leading, spacing: 4) {
                    Label(ai.appleAvailabilityLabel, systemImage: ai.isAppleAvailable ? "checkmark.circle.fill" : "exclamationmark.circle")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(ai.isAppleAvailable ? .green : .orange)
                    Text("Uses Apple's built-in FoundationModels framework locally with zero downloads.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Connect to local Ollama, LM Studio, or mlx_lm.server. Ollama uses strict JSON-schema decoding for zero-fluff grammar cards.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)

                    TextField("Endpoint URL", text: $ai.localEndpoint)
                        .textFieldStyle(.roundedBorder)
                        .font(.caption)

                    TextField("Model name (e.g. gemma4:26b or gemma4:12b)", text: $ai.localModelName)
                        .textFieldStyle(.roundedBorder)
                        .font(.caption)

                    if !ai.availableOllamaModels.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Installed Ollama models:")
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.secondary)
                            LazyVGrid(
                                columns: [GridItem(.adaptive(minimum: 90), spacing: 6)],
                                alignment: .leading,
                                spacing: 6
                            ) {
                                ForEach(ai.availableOllamaModels, id: \.self) { name in
                                    Button {
                                        ai.localModelName = name
                                    } label: {
                                        Text(name)
                                            .lineLimit(1)
                                            .frame(maxWidth: .infinity)
                                    }
                                    .buttonStyle(.bordered)
                                    .tint(ai.localModelName == name ? theme.accent : nil)
                                    .controlSize(.mini)
                                }
                            }
                        }
                    }

                    if ai.isReasoningModel {
                        Toggle("Grammar reasoning pass (<think>)", isOn: $ai.enableGrammarReasoning)
                            .toggleStyle(.switch)
                            .controlSize(.small)
                            .font(.caption)
                            .help("Lets Qwen3/3.5 verify passive vs. active voice and iʿrāb before emitting the card (slightly slower, sharper syntax).")
                    }

                    if ai.isOllamaEndpoint {
                        Divider()

                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text("Unload after inactivity")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                Spacer()
                                Picker("Unload after inactivity", selection: $ai.ollamaKeepAlive) {
                                    Text("Immediately").tag("0")
                                    Text("2 min").tag("2m")
                                    Text("5 min").tag("5m")
                                    Text("10 min").tag("10m")
                                    Text("15 min").tag("15m")
                                    Text("30 min").tag("30m")
                                }
                                .labelsHidden()
                                .pickerStyle(.menu)
                                .controlSize(.small)
                            }

                            Toggle("Unload model when Qamus quits", isOn: $ai.unloadOllamaOnQuit)
                                .toggleStyle(.switch)
                                .controlSize(.small)
                                .font(.caption)
                                .help("Sends keep_alive: 0 to Ollama when Qamus closes or your Mac sleeps so weights leave RAM right away.")

                            HStack(spacing: 8) {
                                Button {
                                    ai.unloadOllamaModelsNow()
                                } label: {
                                    HStack(spacing: 5) {
                                        if ai.isUnloadingOllama {
                                            ProgressView().controlSize(.mini)
                                        } else {
                                            Image(systemName: "memorychip")
                                        }
                                        Text("Unload from RAM now")
                                    }
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                                .disabled(ai.isUnloadingOllama)

                                if !ai.ollamaUnloadNotice.isEmpty {
                                    Text(ai.ollamaUnloadNotice)
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(2)
                                }
                            }
                        }
                    }
                }
            }

            Divider()

            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Toggle("CAMeL Arabic Parser", isOn: Binding(
                        get: { ai.camelClient.isEnabled },
                        set: { ai.camelClient.isEnabled = $0 }
                    ))
                    .toggleStyle(.switch)
                    .controlSize(.small)
                    .font(.caption.weight(.medium))

                    Spacer()

                    HStack(spacing: 4) {
                        Circle()
                            .fill(ai.camelClient.isReady ? Color.green : (ai.camelClient.isStarting ? Color.orange : Color.secondary.opacity(0.4)))
                            .frame(width: 6, height: 6)
                        Text(ai.camelClient.statusLabel)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
                Text("NYU Abu Dhabi BERT Arabic diacritizer & disambiguator (~1.2 GB RAM). Adds context harakat, case endings, and cross-check confidence.")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Divider()

            VStack(alignment: .leading, spacing: 6) {
                Text("Screenshot OCR Engine")
                    .font(.caption.weight(.semibold))
                Picker("OCR", selection: $scanDock.ocrMode) {
                    ForEach(OCREngineMode.allCases) { mode in
                        Text(mode.rawValue).tag(mode)
                    }
                }
                .labelsHidden()
                .controlSize(.small)
                Text(ocrModeHelpText)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Divider()

            VStack(alignment: .leading, spacing: 6) {
                Toggle("Auto-analyze on word click", isOn: $scanDock.autoExplainOnTap)
                    .toggleStyle(.switch)
                    .controlSize(.small)
                    .font(.caption.weight(.medium))
                    .help("Automatically run Grammar-in-Context when clicking or stepping through words")

                if ai.cachedEntryCount > 0 {
                    HStack {
                        Text("\(ai.cachedEntryCount) cached word \(ai.cachedEntryCount == 1 ? "parse" : "parses") in memory")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        Spacer()
                        Button("Clear Cache") {
                            ai.clearCache()
                        }
                        .buttonStyle(.borderless)
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(theme.accent)
                    }
                }
            }
        }
        .padding(16)
        .frame(width: 356)
        .tint(theme.accent)
        .themedColorScheme(theme)
    }

    private var ocrModeHelpText: String {
        switch scanDock.ocrMode {
        case .hybridVisual:
            return "Best accuracy: 2× Apple Vision baseline + \(ai.visionModelName) visually checks the image for ornate brackets & harakat."
        case .fastProofread:
            return "Zero model swap: 2× Apple Vision (0.2s) + fast Arabic text proofread using your loaded \(ai.localModelName)."
        case .appleVision:
            return "Pure 2× Lanczos-upscaled Apple Vision. Instant (~0.2s), zero LLM overhead."
        case .aiVision:
            return "Pure multimodal image-to-text via \(ai.visionModelName) (no Apple Vision baseline)."
        }
    }
}

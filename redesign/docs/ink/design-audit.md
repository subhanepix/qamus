# Design audit

Every screen was photographed before any change, in light and dark, at 1600×1000 and 1100×700. 258 problems were written down and each screen was scored. After the redesign the same screens were photographed and scored again, 17 times.

The scores come from AI reviewers (two to four a round, one in the last) working from screenshots and source, asked to judge like a strict Apple designer. They are a tool for finding flaws, not a measure of taste. The raw notes of every round are in [`work/`](work/).

## Where each screen started and ended

Lowest score of six (hierarchy, spacing, typography, consistency, polish, usability), and the average.

| Screen | Before: lowest | Before: average | After: lowest | After: average |
|---|---|---|---|---|
| Reading a text | 3 | 4.0 | 8 | 8.4 |
| Word panel and grammar | 3 | 3.3 | 8 | 8.2 |
| Study mode, typed root | 3 | 3.5 | 8 | 8.3 |
| Study mode, choices | 3 | 3.7 | 8 | 8.4 |
| Focus mode | 3 | 3.5 | 8.5 | 8.6 |
| Reading a book page | 4 | 4.5 | 8 | 8.2 |
| A word on a book page | 3 | 3.3 | 8 | 8.2 |
| Loading | 3 | 3.7 | 8 | 8.4 |
| Error | 2 | 3.2 | 8 | 8.3 |
| Dictionary entry, a word | 4 | 4.2 | 8 | 8.4 |
| Dictionary entry, a root | 3 | 3.8 | 8 | 8.2 |
| English search | 2 | 3.5 | 8.1 | 8.3 |
| Desk | 3 | 4.2 | 8 | 8.4 |
| Desk, first run | 3 | 3.7 | 8.5 | 8.5 |
| Texts | 4 | 4.3 | 8.5 | 8.5 |
| Texts, empty | new shot |  | 8.5 | 8.5 |
| Books | 4 | 4.3 | 8 | 8.2 |
| Books, empty | new shot |  | 8.5 | 8.5 |
| New text | 4 | 4.2 | 8 | 8.0 |
| Vocabulary | 3 | 4.2 | 8 | 8.4 |
| Vocabulary folder | 3 | 3.8 | 8 | 8.2 |
| Vocabulary, selecting | 3 | 3.8 | 8 | 8.2 |
| Vocabulary, empty | new shot |  | 8 | 8.4 |
| History | 4 | 4.3 | 8 | 8.4 |
| History, empty | new shot |  | 8.5 | 8.5 |
| Nothing found | 3 | 4.0 | 8.5 | 8.5 |
| Look up, with results | 4 | 4.3 | 8 | 8.4 |
| Look up, just opened | 3 | 3.7 | 8.5 | 8.5 |
| Settings | 3 | 3.5 | 8 | 8.2 |
| Learn | 3 | 3.3 | 8 | 8.2 |
| Learn, empty | 2 | 3.3 | 8 | 8.5 |
| Learn session, question | 3 | 3.2 | 8.5 | 8.5 |
| Learn session, answer | 3 | 3.2 | 8 | 8.2 |
| Review, question | 4 | 4.5 | 8.5 | 8.6 |
| Review, answer | 4 | 4.2 | 8.5 | 8.7 |
| Review, empty | new shot |  | 8 | 8.6 |
| Flashcards | 4 | 4.3 | 8 | 8.1 |
| Style guide | 2 | 3.3 | 8 | 8.2 |

## Score log

Screens where all six scores are 8 or more, round by round.

| Round | Screens scored | All six at 8+ | Average |
|---|---|---|---|
| Before | 35 | 0 | 3.82 |
| 1 | 37 | 0 | 6.42 |
| 2 | 38 | 0 | 7.34 |
| 3 | 38 | 2 | 7.64 |
| 4 | 38 | 13 | 7.85 |
| 5 | 38 | 21 | 8.11 |
| 6 | 38 | 19 | 8.12 |
| 7 | 38 | 28 | 8.18 |
| 8 | 38 | 31 | 8.23 |
| 9 | 38 | 35 | 8.35 |
| 10 | 38 | 31 | 8.31 |
| 11 | 38 | 31 | 8.23 |
| 12 | 38 | 36 | 8.46 |
| 13 | 38 | 32 | 8.33 |
| 14 | 16 | 10 | 8.23 |
| 15 | 9 | 3 | 7.96 |
| 16 | 6 | 4 | 8.07 |
| 17 | 4 | 4 | 8.23 |

## Reading these numbers

- **The reviewers are AI models.** Their scores are useful for finding flaws and for spotting a screen that is clearly weaker than the rest. They are not a promise that you will like it.
- **Scores move by about half a point on their own.** Round 9 passed 35 of 38 screens, round 10 passed 31, with few changes in between. Each round was told to judge fresh, so new remarks appear on screens that did not change.
- **Rounds 1 to 13 scored every screen. Rounds 14 to 17 scored only the screens that had changed or were below 8.** The tables use each screen's latest score.
- **Some advice went back and forth.** Reviewers asked for the study exits to be outlined, then filled, then plain text. The same happened with the wording of "Save here", the root's Qur'an count, and the fade behind the selection bar. Where two choices were both sound, one was kept.
- A few small corrections were made after round 17 and were checked by eye and by the tests, not scored again.

## Known and left as they are

- In a small window, the first word you click opens the panel beside the text, so the lines re-break once. Closing the panel would undo it; the panel stays open while you read.
- While you select words in a small window, the bar at the bottom covers part of the last visible row. Scrolling brings the row clear of it.
- Hans Wehr has about 530 notes with unusual shorthand that are still printed as the dictionary has them.
- Phrases show a transliteration only where the dictionary prints one.
- "Missed" and "Practise these" in Learn start the same practice. Both were there before, so both stayed.


## Final scores

| Screen | Hierarchy | Spacing | Typography | Consistency | Polish | Usability |
|---|---|---|---|---|---|---|
| Reading a text | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8 |
| Word panel and grammar | 8.5 | 8 | 8.5 | 8 | 8 | 8.5 |
| Study mode, typed root | 8.5 | 8.5 | 8.5 | 8 | 8 | 8.5 |
| Study mode, choices | 8.5 | 8.5 | 8.5 | 8 | 8.5 | 8.5 |
| Focus mode | 9 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Reading a book page | 8.5 | 8 | 8.5 | 8 | 8 | 8.5 |
| A word on a book page | 8.3 | 8 | 8.2 | 8 | 8.1 | 8.3 |
| Loading | 8.5 | 8.5 | 8.5 | 8.5 | 8 | 8.5 |
| Error | 8.5 | 8 | 8.5 | 8.5 | 8 | 8.5 |
| Dictionary entry, a word | 8.5 | 8 | 8.5 | 8.5 | 8.5 | 8.5 |
| Dictionary entry, a root | 8.5 | 8 | 8.5 | 8 | 8 | 8.5 |
| English search | 8.5 | 8.2 | 8.4 | 8.1 | 8.3 | 8.2 |
| Desk | 8.5 | 8.5 | 8.5 | 8 | 8.5 | 8.5 |
| Desk, first run | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Texts | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Texts, empty | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Books | 8 | 8.5 | 8 | 8 | 8.5 | 8.5 |
| Books, empty | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| New text | 8 | 8 | 8 | 8 | 8 | 8 |
| Vocabulary | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8 |
| Vocabulary folder | 8.5 | 8 | 8.5 | 8 | 8.5 | 8 |
| Vocabulary, selecting | 8.5 | 8 | 8.5 | 8 | 8 | 8.5 |
| Vocabulary, empty | 8.5 | 8.5 | 8.5 | 8 | 8.5 | 8.5 |
| History | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8 |
| History, empty | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Nothing found | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Look up, with results | 8.5 | 8.5 | 8.5 | 8 | 8.5 | 8.5 |
| Look up, just opened | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Settings | 8.5 | 8 | 8.5 | 8.5 | 8 | 8 |
| Learn | 8.5 | 8 | 8.5 | 8 | 8 | 8 |
| Learn, empty | 8.5 | 8 | 8.5 | 9 | 8.5 | 8.5 |
| Learn session, question | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Learn session, answer | 8.5 | 8 | 8.5 | 8.5 | 8 | 8 |
| Review, question | 9 | 8.5 | 8.5 | 8.5 | 8.5 | 8.5 |
| Review, answer | 9 | 8.5 | 8.5 | 8.5 | 8.5 | 9 |
| Review, empty | 8.5 | 8 | 8.5 | 9 | 8.5 | 9 |
| Flashcards | 8.5 | 8 | 8 | 8 | 8 | 8 |
| Style guide | 8.5 | 8.5 | 8 | 8 | 8 | 8 |

## What was wrong before

Line numbers refer to the code at the tag `pre-pro-redesign-2`.

### Reading a text

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/text-reader.jpg), [light, 1100×700](shots/before/light/1100x700/text-reader.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/text-reader.jpg), [dark, 1100×700](shots/before/dark/1100x700/text-reader.jpg)

Scores: hierarchy 4, spacing 5, typography 5, consistency 3, polish 3, usability 4

- **Bug.** The legend advertises 'Space hint', but Space never gives a hint: with no gate open it does nothing, and on a recall gate it calls resolveGate(false), which counts as forgotten and can reset a saved card's review schedule. _(light/1600x1000/text-reader.jpg bottom dock; app.js:2790, 5172-5174, 806-836)_
- **Bug.** The 'sticky' legend item has no swatch, because 'wavy' is not a valid border-style and the browser drops the rule, so the orange squiggle in the text is never explained. _(light/1600x1000/text-reader.jpg at x=943 y=661; style.css:1145)_
- **Hierarchy.** Two stacked metadata rows (five counts, two coloured pills, a date, then a 'Reading: ... Edit' pill) sit between the title and the first line, so the most saturated things on the page are statistics, not the text. _(light/1600x1000/text-reader.jpg y=110-185; app.js:2774-2775)_
- **Inconsistency.** The stats contradict each other: '4 looked up' sits beside '100% unassisted', and that sits beside '≈20% known', with no visible explanation of how the three differ. _(light/1600x1000/text-reader.jpg y=120; app.js:2774 (t.looked versus pageTapped))_
- **Spacing.** An always-open 392px empty inspector holds only a decorative قاموس and three shortcut rows; at 1100px wide it leaves 532px for the stage and about 442px for the Arabic line, or roughly 7 words. _(light/1100x700/text-reader.jpg; tokens.css --insp-w 392px; style.css:2827-2833, 1337-1346)_
- **Bug.** At 1100px the title, which is the thing you need, is cut to one word ('تفسير…') while the secondary label 'Tafsīr · Classical Exegesis' keeps its full width, and '2d ago' wraps onto two lines. _(light/1100x700/text-reader.jpg y=24 and y=120; style.css:539-560 (h1 shrinks, .sub does not))_
- **Colour.** Words already looked up drop from ink-1 (18.1:1) to ink-2 (9.7:1), so the words you struggled with look greyed out and uneven inside a vocalised line, as if disabled. _(light/1600x1000/text-reader.jpg الْغَنِيُّ and يُذْهِبْكُمْ; style.css:1101)_
- **Inconsistency.** The toolbar mixes four button styles in one row: outlined pill (Study), bare bold text (Focus), icon plus text (Edit) and a lone trash icon, and delete sits right beside Edit with equal weight. _(light/1600x1000/text-reader.jpg top right; app.js:2765-2768; style.css:2968)_
- **Alignment.** In the sidebar the '+' floats about 14px after the 'Recent texts' label and above its baseline instead of at the right edge, and each row sets its title flush right with its subtitle flush left, so the list has no shared edge to scan. _(light/1600x1000/text-reader.jpg x=130 y=403 and y=430-690; style.css:298-304 (no flex), 339-345)_

### Word panel and grammar

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/inspector-grammar.jpg), [light, 1100×700](shots/before/light/1100x700/inspector-grammar.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/inspector-grammar.jpg), [dark, 1100×700](shots/before/dark/1100x700/inspector-grammar.jpg)

Scores: hierarchy 3, spacing 3, typography 4, consistency 3, polish 3, usability 4

- **Bug.** At 1100x700 the grammar tray opens over the very word you clicked and slices the highlighted word in half, with no scroll to bring it back into view. _(light/1100x700/inspector-grammar.jpg y=420-445; style.css:1239-1246; app.js:2821 (scrolls only when stepping))_
- **Hierarchy.** The contextual answer ('removes you') is split from the dictionary answer across two panes, and the inspector puts the headword, four pills, the segment tiles, an 'Also' line and a generic sentence before the meaning at y=416. _(light/1600x1000/inspector-grammar.jpg; app.js:1580-1660)_
- **Inconsistency.** The same fact is stated twice: the 'Qur’an 56×' and 'Core' pills are followed by 'Common classical root (Qur’an 56×). High payoff to know well.' _(light/1600x1000/inspector-grammar.jpg y=156 and y=343; learn.js:465; app.js:1585-1586)_
- **Spacing.** The tray is capped at 256px and its paragraphs keep default browser margins, so large gaps push 'Why here' off the bottom while about 60px of empty canvas sits above the tray. _(light/1600x1000/inspector-grammar.jpg y=745-1000; style.css:1243, 1287-1301 (no p margin reset))_
- **Alignment.** Arabic has no consistent edge: the headword is flush left, the segment tiles are flush right, and the full vocalised clause in the tray is set flush left like English. _(light/1600x1000/inspector-grammar.jpg x=1229, x=1580, x=268; style.css:1289, 1432)_
- **Bug.** The pattern line is spread across the pane, so it reads 'Pattern:    Form IV    أَفْعَلَ    · Causative' with big holes and a stray leading dot. _(light/1600x1000/inspector-grammar.jpg y=960; style.css:1549 (justify-content: space-between))_
- **Type.** The iʿrāb line فعل مضارع مجزوم جواب الشرط falls back to the 12px bold system font because .gt-role has no Arabic class, while the Arabic around it is Amiri. _(light/1600x1000/inspector-grammar.jpg x=804 y=937; app.js:1523; style.css:1303)_
- **Colour.** Eight or more pills in blue, amber, green and grey carry equal weight, and the amber ones measure only 3.9:1 at 11px, below the 4.5:1 minimum for small text. _(light/1600x1000/inspector-grammar.jpg y=156; style.css:1401-1420 (#a66804 on 22% amber))_
- **Accessibility.** The tray header that collapses the panel is a clickable div with a span chevron, so it cannot be focused or announced, and the whole inspector is aria-live, so each lookup makes a screen reader announce the full entry. _(app.js:1494-1503; index.html inspector aside with aria-live=polite)_

### Study mode, typed root

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/study-mode.jpg), [light, 1100×700](shots/before/light/1100x700/study-mode.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/study-mode.jpg), [dark, 1100×700](shots/before/dark/1100x700/study-mode.jpg)

Scores: hierarchy 3, spacing 4, typography 4, consistency 4, polish 3, usability 3

- **Interaction.** The global key handler takes Enter even when a study button has focus, so tabbing to 'Check' or a root choice and pressing Enter opens the full dictionary entry and gives away the answer. _(app.js:5159-5183 (only text fields are exempt; Enter goes to #/entry with no study guard))_
- **Bug.** At 1100px the 'Study mode on' toast sits on the tray and hides both its status text and most of the 'Skip to meaning' button. _(light/1100x700/study-mode.jpg y=660; dark/1100x700/study-mode.jpg; style.css:2773-2777 (fixed, bottom 22px, centred on the window))_
- **Bug.** The tray button says 'Skip to meaning (Space)', but Space at step 1 moves to the form question; only clicking the button skips to the meaning. _(light/1600x1000/study-mode.jpg x=1105 y=960; app.js:1414, 5175-5177, 1983-1993)_
- **Hierarchy.** The strongest button on screen is the escape hatch: 'Skip to meaning' is a filled blue button larger than 'Check', so the design pulls learners away from the exercise. _(light/1600x1000/study-mode.jpg y=960 versus y=252; app.js:1414)_
- **Hierarchy.** 'Quick page check' with its own filled blue Start button appears mid-exercise, making three competing primary actions on one screen. _(light/1600x1000/study-mode.jpg y=670; app.js:932-944)_
- **Inconsistency.** The instruction is given three times (card title, tray status, toast) and the target word is printed five times, plus the sentence again in the inspector while it is highlighted in the text. _(light/1600x1000/study-mode.jpg; app.js:1403, 1912, 533, 1701)_
- **Interaction.** The root field is not focused when the challenge opens, so each word needs a second click before typing, and it has no label, only the placeholder ف ع ل. _(app.js:1905 (no aria-label), focus calls only at 1835, 4821 and 4825)_
- **Type.** The step label is 11px uppercase with wide tracking and wraps to two lines at 1100px, pushing against the progress dashes. _(light/1100x700/study-mode.jpg y=181-195; style.css:2973-2974)_

### Study mode, choices

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/study-mode-2.jpg), [light, 1100×700](shots/before/light/1100x700/study-mode-2.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/study-mode-2.jpg), [dark, 1100×700](shots/before/dark/1100x700/study-mode-2.jpg)

Scores: hierarchy 4, spacing 4, typography 5, consistency 3, polish 3, usability 3

- **Interaction.** The four root choices cannot be picked by keyboard: Enter on a focused choice opens the full entry, Space advances past the question, and there are no 1-4 shortcuts although Review has them. _(light/1600x1000/study-mode-2.jpg; app.js:5172-5183 versus 5196-5199)_
- **Bug.** The toast still covers the tray status and skip button in this state at 1100px. _(light/1100x700/study-mode-2.jpg y=660; style.css:2773)_
- **State.** Choice buttons define only a hover style, with no selected, correct or wrong look, so a pick gives no feedback on the option itself, only a line of text below. _(style.css:3083-3094; app.js:1902-1903, 1920)_
- **Colour.** A wrong answer is shown in the same amber used for the selected word and sticky words, so 'wrong' and 'selected' share one colour. _(style.css:3105 (.study-fb.bad uses --hl-strong, which is --status-warn))_
- **Hierarchy.** Three helper buttons ('Peel affixes', 'Type root instead', 'Skip →') sit directly under the choices with similar weight, and Skip drops to its own row at 1100px. _(light/1100x700/study-mode-2.jpg y=371-406; app.js:1921-1925)_
- **Spacing.** The exercise is squeezed into a tinted card in a side pane while the centre shows about 150px of empty canvas, so the main task of study mode looks like a sidebar widget. _(light/1600x1000/study-mode-2.jpg; style.css:2972)_

### Focus mode

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/focus-mode.jpg), [light, 1100×700](shots/before/light/1100x700/focus-mode.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/focus-mode.jpg), [dark, 1100×700](shots/before/dark/1100x700/focus-mode.jpg)

Scores: hierarchy 3, spacing 4, typography 5, consistency 3, polish 3, usability 3

- **Bug.** Opening a different text leaves the previous text's word in the inspector and grammar tray: يُهْلِكْكُمْ from the tafsīr is shown beside a fiqh passage that does not contain it, and 'Explain' would analyse the old sentence. _(light/1600x1000/focus-mode.jpg; app.js:2746-2812 (cur is never cleared when the text changes), 1378-1387)_
- **Bug.** Because that lookup is stale, 'Save' in the reading dock would save the old word even though nothing is selected in this text. _(light/1600x1000/focus-mode.jpg x=452 y=487; app.js:4781-4783, 1116)_
- **Hierarchy.** Focus mode only hides the sidebar: the 392px inspector, the tray, the stats row, the toolbar and the legend all stay, so it does not remove the distractions. _(light/1600x1000/focus-mode.jpg; style.css:131-145)_
- **Spacing.** The text gains nothing from the freed space at 1600px: the page keeps its 740px wrapper and 28px type and only shifts left, leaving about 260px empty on each side. _(light/1600x1000/focus-mode.jpg versus light/1600x1000/text-reader.jpg; style.css:961-965)_
- **State.** The 'Focus' button looks identical on and off and has no pressed state, so the way out is an unlabelled sidebar icon or a shortcut shown only in a tooltip. _(light/1600x1000/focus-mode.jpg x=1024; app.js:2766, 396-403)_
- **Accessibility.** The hidden sidebar is only faded out and made unclickable, so its links stay in the tab order and keyboard focus disappears into invisible controls. _(style.css:139-144 (no visibility:hidden or inert))_
- **Spacing.** The tray stays docked with a filled 'Explain' button, and the toast lands on top of it, adding two bottom layers in the mode meant to be quiet. _(light/1100x700/focus-mode.jpg y=637-700)_

### Reading a book page

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/book-reader.jpg), [light, 1100×700](shots/before/light/1100x700/book-reader.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/book-reader.jpg), [dark, 1100×700](shots/before/dark/1100x700/book-reader.jpg)

Scores: hierarchy 5, spacing 5, typography 5, consistency 4, polish 4, usability 4

- **Interaction.** Page arrows run left-to-right in a right-to-left book: left means previous and right means next, the opposite of both a printed Arabic book and the text reader's own '← Next'. _(light/1600x1000/book-reader.jpg x=285 and x=1562; app.js:3074-3080 versus 2781-2782)_
- **Hierarchy.** The current page number, page jump and progress sit below a sheet about 1050px tall, so a 635-page book gives no sign of where you are on opening, even in a 1000px window. _(light/1600x1000/book-reader.jpg; app.js:3082-3101)_
- **Interaction.** Page Down turns to the next book page instead of scrolling, so on a sheet taller than the window it skips the unread bottom of the page. _(app.js:5186-5189)_
- **Colour.** Dark theme leaves the sheet at full cream brightness on near-black, because the page filter is a separate manual setting that does not follow the theme. _(dark/1600x1000/book-reader.jpg; app.js:2875-2883; style.css:1826-1828)_
- **Inconsistency.** Toolbar labels do not say what they do: 'Original' cycles the colour filter and 'Gemma 4' is a model name standing in for 'page text verified', coloured like the main action. _(light/1600x1000/book-reader.jpg top bar; app.js:3055, 3061-3063)_
- **Accessibility.** The page-turn arrows sit at 32% opacity, about 1.7:1 in light and 2.1:1 in dark, so the main navigation is nearly invisible. _(light/1100x700/book-reader.jpg y=590; style.css:1790-1803)_
- **Bug.** The sticky-word mark can never show in books, because the rule uses a 'wavy' border, which is not a valid border style. _(style.css:1857)_
- **Accessibility.** At 1100px Contents and the filter become unlabelled icons with no aria-label and a target-like glyph for the filter. _(light/1100x700/book-reader.jpg x=729 and x=770; style.css:2838-2839; app.js:3054-3055)_

### A word on a book page

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/book-reader-lookup.jpg), [light, 1100×700](shots/before/light/1100x700/book-reader-lookup.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/book-reader-lookup.jpg), [dark, 1100×700](shots/before/dark/1100x700/book-reader-lookup.jpg)

Scores: hierarchy 3, spacing 3, typography 4, consistency 4, polish 3, usability 3

- **Performance.** Clicking a word resizes the page you are reading: the sheet drops from 740px to 680px at 1600 and to about 402px at 1100, so every line moves just as you are looking at one word. _(light/1600x1000 book-reader.jpg versus book-reader-lookup.jpg; light/1100x700/book-reader-lookup.jpg; app.js:2882)_
- **Type.** At 1100px the vocalised body text shrinks to roughly 12-13px, where harakat are unreadable, while the zoom label still says 100%. _(light/1100x700/book-reader-lookup.jpg y=155-240; app.js:2881-2902)_
- **Spacing.** With both panels open at 1100x700 the book gets about 400px of height and 530px of width, so lookup chrome takes most of the window. _(light/1100x700/book-reader-lookup.jpg; style.css:1243, 2827-2831)_
- **Bug.** The book title and rename button vanish from the top bar at 1100px once the inspector opens, leaving no sign of which book you are in. _(light/1100x700/book-reader-lookup.jpg y=24; style.css:531-548)_
- **Colour.** The selected-word highlight is a fixed 26% amber with about 1.2:1 contrast against cream paper and no outline, so it is easy to lose on a scan and has no dark or sepia version. _(light/1600x1000/book-reader-lookup.jpg y=226; style.css:1858-1861)_
- **Inconsistency.** The inspector gains a close button in books but has none in texts, so the same panel behaves differently between the two readers. _(light/1600x1000/book-reader-lookup.jpg x=1561 versus inspector-grammar.jpg; app.js:1602)_

### Loading

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/states-loading.jpg), [light, 1100×700](shots/before/light/1100x700/states-loading.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/states-loading.jpg), [dark, 1100×700](shots/before/dark/1100x700/states-loading.jpg)

Scores: hierarchy 3, spacing 4, typography 5, consistency 3, polish 3, usability 4

- **State.** The only sign of a slow local AI run is the static blue text 'Analyzing with local AI…', with no motion, elapsed time or cancel, so it cannot be told apart from a hang. _(light/1600x1000/states-loading.jpg y=961; app.js:1453-1463)_
- **Performance.** The tray is about 64px while loading and jumps to 256px when the answer arrives, covering lines you are still reading, because no space is reserved. _(light/1100x700/states-loading.jpg versus light/1100x700/inspector-grammar.jpg; style.css:1239-1246)_
- **Bug.** The Save state depends on whether the AI has finished: the same word in the same text reads 'Save' while loading and 'Saved' once analysis lands, which invites duplicate cards. _(light/1600x1000/states-loading.jpg versus inspector-grammar.jpg x=1500 y=60; app.js:1116-1170)_
- **Interaction.** The chevron is shown while loading but there is no body to open or close, so clicking it only trims a few pixels of padding. _(light/1600x1000/states-loading.jpg x=1180; app.js:1454-1461; style.css:1247-1248)_
- **Inconsistency.** The app has two loading languages for the same wait: pulsing skeleton bars on the entry page and plain accent text in the tray. _(app.js:2017 versus 1458; style.css:677-685)_
- **Accessibility.** The tray's loading state has no aria-busy or live region, so a screen-reader user is never told analysis started or finished. _(app.js:1453-1463; index.html grammar-tray section)_

### Error

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/states-error.jpg), [light, 1100×700](shots/before/light/1100x700/states-error.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/states-error.jpg), [dark, 1100×700](shots/before/dark/1100x700/states-error.jpg)

Scores: hierarchy 4, spacing 3, typography 4, consistency 3, polish 2, usability 3

- **Bug.** At 1600px the error text is pushed to the far right, about 130px from its warning icon, because the tray omits the wrapper the banner's space-between layout needs. _(light/1600x1000/states-error.jpg y=961; app.js:1475 versus 2018; style.css:687-704)_
- **Interaction.** The message says to start Ollama or switch to Apple On-Device Intelligence but offers no button for either; the only action is Retry, which fails again until you fix it elsewhere. _(light/1600x1000/states-error.jpg; app.js:1466-1476)_
- **Type.** The copy exposes plumbing ('Local Ollama server (http://127.0.0.1:11434) is not running') instead of saying plainly that the grammar helper is off and dictionary lookup still works. _(light/1100x700/states-error.jpg y=643-661; app.js:1475 prints the raw error)_
- **Hierarchy.** A full-width red-outlined banner inside the docked tray is the loudest thing on screen for an optional extra, even though the lookup itself succeeded. _(dark/1600x1000/states-error.jpg y=940-984; style.css:687-699)_
- **Spacing.** At 1100px the error tray takes about 136px and cuts through a line of Arabic mid-letter. _(light/1100x700/states-error.jpg y=550-565)_
- **Accessibility.** The tray error has no alert role, although the same error on the entry page has one. _(app.js:1475 versus 2018)_

### Dictionary entry, a word

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/entry.jpg), [light, 1100×700](shots/before/light/1100x700/entry.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/entry.jpg), [dark, 1100×700](shots/before/dark/1100x700/entry.jpg)

Scores: hierarchy 4, spacing 4, typography 4, consistency 4, polish 4, usability 5

- **Hierarchy.** 'Book', the main meaning of كتاب, is the tenth gloss in an unbroken run-on paragraph with no numbered senses, no split between senses and idioms, and no emphasis. _(light/1600x1000/entry.jpg y=409-488; app.js:1651)_
- **Type.** Definitions run the full 864px column at 14.5px, about 125 characters a line, far beyond a comfortable reading measure. _(light/1600x1000/entry.jpg; style.css:585-589 (920px wrap), 1694)_
- **Inconsistency.** The headword is repeated at the top in the bar, the hero and the answer, and the transliteration 'kitāb' appears three times before the first English word. _(light/1600x1000/entry.jpg y=24-409; app.js:3267, 1594-1597, 1650-1651)_
- **Interaction.** The Study toggle stays in the bar but changes nothing here: the full entry ignores study mode, so a click yields only a toast. _(light/1600x1000/entry.jpg x=1438; app.js:1574, 508-534)_
- **Bug.** The saved check in Root family never appears: the icon has no size rule, so the green chip just shows an unexplained gap beside the word. _(light/1600x1000/entry.jpg x=518 y=727; app.js:1692; style.css:1552-1567 (no svg rule))_
- **Type.** The pattern words in the verb-form cells are 11px system-font Arabic with full harakat, which is illegible, and they are the key information in that grid. _(light/1600x1000/entry.jpg y=856; style.css:3222; app.js:2009)_
- **Inconsistency.** Identical grey pills mean different things: 'Hans Wehr' beside a headword is a dead label, while 'Hans Wehr' a few lines down is a jump button. _(light/1600x1000/entry.jpg y=376 and y=629; style.css:1401, 1451)_
- **Alignment.** The lead meaning bleeds 12px outside the column on both sides and shifts its text 7px from the next answer, so headings, answers and rules do not line up. _(light/1600x1000/entry.jpg x=480-500; style.css:1471-1478)_

### Dictionary entry, a root

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/entry-root.jpg), [light, 1100×700](shots/before/light/1100x700/entry-root.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/entry-root.jpg), [dark, 1100×700](shots/before/dark/1100x700/entry-root.jpg)

Scores: hierarchy 4, spacing 4, typography 4, consistency 3, polish 4, usability 4

- **Hierarchy.** A root page uses the same template as a single word, so the root's derivatives and verb forms start at y=625 under a long Form I definition instead of leading the page. _(light/1600x1000/entry-root.jpg versus light/1600x1000/entry.jpg; app.js:1545-1724)_
- **Bug.** The 'Verb forms across this root' grid starts at II, leaving out Form I كَتَبَ, the form every other one is compared with. _(light/1600x1000/entry-root.jpg y=740-940; learn.js:2886-2897)_
- **Inconsistency.** The same facts repeat: ك ت ب appears in the bar, a pill and the Root family title, and 'Qur’an 319×' appears in a pill and again in the sentence below. _(light/1600x1000/entry-root.jpg y=22, 235, 293, 625)_
- **Interaction.** The 'root ك ت ب' pill has an 'Open root' tooltip and link styling, but on this page it points to the page you are already on. _(light/1600x1000/entry-root.jpg x=538 y=235; app.js:1584, 4625)_
- **State.** The stat says '21 derivatives' but only seven chips are shown, with no 'show all' control or hint that the rest are missing. _(light/1600x1000/entry-root.jpg y=625-661; app.js:1687-1693)_
- **Spacing.** The forms sit in seven bordered cards inside another bordered card, leaving an empty eighth cell and spending about 255px on what could be a compact table. _(light/1600x1000/entry-root.jpg y=698-953; style.css:3191-3215)_
- **Inconsistency.** There are two save controls for the same word, a labelled 'Save' button top right and a bookmark icon in the meaning card, with nothing to say how they differ. _(light/1600x1000/entry-root.jpg x=1280 y=100 and x=1343 y=372; app.js:1601, 1650)_

### English search

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/entry-english.jpg), [light, 1100×700](shots/before/light/1100x700/entry-english.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/entry-english.jpg), [dark, 1100×700](shots/before/dark/1100x700/entry-english.jpg)

Scores: hierarchy 3, spacing 5, typography 4, consistency 4, polish 2, usability 3

- **Bug.** The heading reads '20 MATCHS', because the plural helper only ever adds an 's'. _(light/1600x1000/entry-english.jpg y=83; app.js:330, 1551)_
- **Bug.** Results do not show why they matched: the gloss is cut to its first sense, so 'patience' returns صبر as 'fettering, shackling', هضم as 'digestion' and جلد as 'to whip, flog, lash'. _(light/1600x1000/entry-english.jpg y=262, 697, 914; app.js:1555)_
- **Hierarchy.** All 20 results look identical, with no matched-word highlight, part of speech, root or frequency, so a learner cannot tell that صبر is the standard word for patience. _(light/1600x1000/entry-english.jpg; app.js:1553-1555)_
- **Interaction.** Only the small Arabic word is clickable, and it is a span with no link styling or focus, so the rest of each 864px row does nothing and keyboard users cannot open a result. _(app.js:1554; style.css:1492-1493, 1638-1644)_
- **Inconsistency.** Every transliteration is printed twice, once in italics beside the word and again as the first word of the definition ('iṣṭibār / iṣṭibār patience'). _(light/1600x1000/entry-english.jpg y=161-189; app.js:1554-1555)_
- **Type.** Arabic inside these definitions falls back to a small system font, unlike word entries, where it is wrapped and set larger in Amiri. _(light/1600x1000/entry-english.jpg y=407 and y=986 versus entry.jpg y=409; app.js:1555; style.css:1491)_
- **State.** There is no save button on any result and no field on the page to refine the search, so every follow-up means opening an entry or reopening the palette. _(light/1100x700/entry-english.jpg; app.js:1550-1556)_

### Sidebar

Scores: hierarchy 4, spacing 3, typography 4, consistency 4, polish 3, usability 5

- **Bug.** At 700px height the fourth recent text is sliced in half at the footer line with no fade or scroll cue, so only the top half of 'Modern Standard Arabic' shows. _(light/1100x700/desk.jpg bottom left (y 633); style.css:305 .text-list overflow-y auto)_
- **Alignment.** The + next to RECENT TEXTS sits about 4px above the label's line and floats right after the text instead of at the right edge, because .side-label is not a flex row. _(light/1600x1000/desk.jpg (label y 407, plus y 403, x 130); style.css:298-304; index.html:75-79)_
- **Alignment.** Each recent text puts its Arabic title on the right edge and its Latin note on the left edge, so ten lines zigzag across a 248px column and no single edge can be scanned. _(light/1600x1000/desk.jpg x 20 and x 227; style.css:339-345)_
- **Bug.** On the Texts page both 'Texts' and 'All texts (9)' are painted as selected, so the sidebar shows two current locations. _(light/1600x1000/texts.jpg (y 167 and y 719); app.js:2240)_
- **Spacing.** At the 224px width the status text 'All lexicons ready' runs right up to the theme dots with no gap, because the footer packs sync, engine status, three dots and a gear into one strip. _(light/1100x700/desk.jpg (text ends x 115, dots pill starts x 115); style.css:348-400, 2829)_
- **Spacing.** Group labels are squeezed between rows (about 10px above STUDY, 5px below), so Workspace and Study read as one list of seven items instead of two groups. _(light/1600x1000/desk.jpg y 216-241; style.css:239-246 (padding 8px 8px 4px))_
- **Colour.** Group labels and the quiet counts use ink-4 at 11px, which computes to 3.24:1 on the light sidebar, 3.20:1 in dark and 3.04:1 in sepia, below the 4.5:1 needed at this size. _(tokens.css:109, 224, 264 at commit 49da6ca; style.css:239-245, 289, 298-303)_
- **State.** The three theme dots have no Auto option and none is marked when the theme is Auto, yet one click silently replaces Auto; they also repeat the Appearance row in Settings, one click away. _(index.html:92-96; app.js:408-410)_
- **Inconsistency.** Counts come in two styles (grey pill with bold digits for Review and Learn, bare thin digits for Texts, Books and Vocabulary), and the Learn count is missing on the Desk view but shows 5 on every other page. _(light/1600x1000/desk.jpg versus texts.jpg; style.css:277-289; app.js:1185-1191)_

### Toolbar

Scores: hierarchy 4, spacing 4, typography 5, consistency 3, polish 4, usability 4

- **Interaction.** The Study toggle appears on every screen, but on Desk, Books, History, Vocabulary and New text clicking it changes nothing on the page except its own colour and a toast, because it only affects word lookups. _(light/1600x1000/history.jpg, books.jpg, new-text.jpg; app.js:508-533, 1067, 4468)_
- **Inconsistency.** 'Study' names three things at once (the sidebar group, this toggle and a Settings row), and the toggle uses nearly the same graduation cap as the Learn page, so it looks like a link to Learn. _(index.html:52, 59, 114-116, 216)_
- **Alignment.** On pages with no actions the Study pill stops 20px short of the bar's padding (right edge 1560 instead of 1580), because an empty actions box still adds a 12px gap on top of the pill's own 8px margin. _(light/1600x1000/desk.jpg versus texts.jpg; style.css:513-525, 2968; index.html:118)_
- **Alignment.** The page title is pinned to the far left of the bar at x 268 while the content column starts at x 492, so at 1600px the title and its own page look unrelated. _(light/1600x1000/vocab.jpg; style.css:513-525, 590-597)_
- **Inconsistency.** The main action changes weight from page to page: Import PDF and Review are solid blue, New text is a white outlined button, and Clear is bare bold text with no icon. _(light/1600x1000/books.jpg, texts.jpg, history.jpg; app.js:2956, 4284, 4372)_
- **Spacing.** 34px buttons with 8px corners in a 48px bar leave only 7px above and below and sit beside a 28px fully rounded pill, so the bar mixes two heights and two shapes and looks crowded. _(light/1100x700/vocab.jpg; style.css:439-456, 515, 2968)_
- **Hierarchy.** On Vocabulary the bar holds Study, New folder, Export CSV and Review (12) side by side, giving a rarely used CSV export the same bold label as everyday actions. _(light/1100x700/vocab.jpg; app.js:3362-3365)_

### Desk

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/desk.jpg), [light, 1100×700](shots/before/light/1100x700/desk.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/desk.jpg), [dark, 1100×700](shots/before/dark/1100x700/desk.jpg)

Scores: hierarchy 3, spacing 5, typography 4, consistency 4, polish 4, usability 5

- **Hierarchy.** The page repeats itself: the 12 due cards appear five times (subtitle, badge, number, Vocabulary line, sidebar), the 9 texts six times, and the five Recent shelf rows are the same texts in the same order as the sidebar, with the first one also in the big card. _(light/1600x1000/desk.jpg; app.js:2369-2373, 2420-2470)_
- **Bug.** Vocabulary says '0 new' while the Vocabulary page shows new cards in three folders; the sum subtracts 'due', which already includes new cards, so a new card can never be counted. _(light/1600x1000/desk.jpg versus vocab.jpg; app.js:205, 2356-2358)_
- **Bug.** The 95% ring on the Continue card is an average over up to 12 recent reading sessions, not this passage, and it shows a full 100% when there is no data; its only label is a hover tooltip. _(light/1600x1000/desk.jpg; app.js:2364, 2401-2407; learn.js:624-627)_
- **Alignment.** Arabic titles in Recent shelf end at five different right edges (708, 717, 700, 702, 689), because each title box shrinks to the wider of its title and the Latin line beneath it. _(light/1600x1000/desk.jpg Recent shelf; style.css:914-928)_
- **Spacing.** The third metric wraps both its label and its '0/5 this week' pill onto two lines, pushing its figure about 15px lower than its neighbours so the four numbers do not share a baseline. _(light/1600x1000/desk.jpg (figure at y 426 versus 408-410); style.css:826-870)_
- **Type.** The one line that explains 'Reading on your own' is cut to 'Share of your next page you ca…' under a bare dash, with no tooltip, so the figure cannot be understood. _(light/1600x1000/desk.jpg; app.js:2442-2443; style.css:864-870 (.dm-sub nowrap))_
- **Hierarchy.** The same word appears first as a yellow sticky chip and again as the first recent chip, no chip shows a meaning, and 'sticky' is never explained, so the panel is a pile of bare words. _(light/1600x1000/desk.jpg right panel; app.js:2477-2478)_
- **Type.** Chips set 18px vowelled Arabic at a 1.5 line height, so high marks such as the shadda and damma on يَسْتَقِرُّ touch the pill's top border. _(light/1600x1000/desk.jpg x 1260-1314, y 597; style.css:932-946)_
- **Hierarchy.** Three headings stack up before any content ('Desk', 'WORKSPACE', 'Good evening') and a second Look up button with ⌘K repeats the one in the sidebar, so the first useful card starts 170px down. _(light/1600x1000/desk.jpg; app.js:2349, 2375-2387)_

### Desk, first run

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/desk-empty.jpg), [light, 1100×700](shots/before/light/1100x700/desk-empty.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/desk-empty.jpg), [dark, 1100×700](shots/before/dark/1100x700/desk-empty.jpg)

Scores: hierarchy 3, spacing 4, typography 4, consistency 4, polish 3, usability 4

- **State.** With no cards at all the page still shows the full stats row ('0, Queue caught up', '0 roots', '0 scheduled, 0 due, 0 new'), presenting emptiness as an achievement instead of telling the learner to click a word and save it. _(light/1600x1000/desk-empty.jpg; app.js:2420-2453)_
- **Bug.** The Continue excerpt is cut at 190 characters with no ellipsis, leaving a broken 'مَعَ ج' that looks like damaged text; at 1100px that fragment gets a line of its own. _(light/1100x700/desk-empty.jpg; app.js:2393 slice(0, 190))_
- **Type.** The 'Reading on your own' line shows an Arabic title cut off mid-word inside an English sentence, and the 'goal 98%' that gives the number meaning is hidden, so the key sentence is gibberish. _(light/1600x1000/desk-empty.jpg y 450; app.js:2443; style.css:864-870)_
- **Hierarchy.** Two contradictory reading scores sit on one page, '93% unassisted reading' and '≈38% Reading on your own', with nothing to explain how they differ. _(light/1600x1000/desk-empty.jpg; app.js:2371, 2439-2443)_
- **State.** The lookups panel shows a sticky word looked up 5 times directly above 'Click any word while reading to trace its root…', so the empty message contradicts the item above it. _(light/1600x1000/desk-empty.jpg right panel; app.js:2477-2479)_
- **Spacing.** The two lower panels size to their content, so the right one ends at y 657 and the left at y 889, leaving a ragged hole on the right. _(light/1600x1000/desk-empty.jpg; style.css:872-877 (align-items start))_

### Texts

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/texts.jpg), [light, 1100×700](shots/before/light/1100x700/texts.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/texts.jpg), [dark, 1100×700](shots/before/dark/1100x700/texts.jpg)

Scores: hierarchy 4, spacing 4, typography 5, consistency 4, polish 4, usability 5

- **Alignment.** The Arabic title is flushed left while its own Arabic snippet is flushed right, so on every row the eye jumps across a card over 800px wide to read one right-to-left text. _(light/1600x1000/texts.jpg; app.js:4257-4268; style.css:2000-2015)_
- **Bug.** Typing in the search box rebuilds the whole page on every key and forces the caret to the end, so correcting a letter in the middle of a query sends the cursor away. _(app.js:4309-4313)_
- **Hierarchy.** Texts are grouped by date added but the row shows when it was opened, so 'EARLIER THIS WEEK' contains 'opened just now', and the added date that explains the group is hidden whenever the text has a note. _(light/1600x1000/texts.jpg (Tafsīr row); app.js:4269, 4287)_
- **Spacing.** Each row takes 130-163px, so only five texts fit in a 1000px window and two and a half in 700px, which will not work for a library of dozens. _(light/1600x1000/texts.jpg, light/1100x700/texts.jpg; style.css:1989-2042)_
- **Type.** The snippet may run to two lines and can leave a single stray word ('أي…') on the second, adding about 33px to the row for nothing. _(light/1600x1000/texts.jpg y 614; app.js:4248; style.css:2031-2042)_
- **State.** Rows show no reading progress, estimated known words or due words, only '4 looked up', so the list gives no help choosing what to read next. _(light/1600x1000/texts.jpg; app.js:4269)_
- **Accessibility.** Rename and Delete are invisible until hover or focus, and the row's focus ring is drawn outside the row and clipped by the list's hidden overflow, so a keyboard user gets only a partial outline. _(style.css:54-57, 1981-1988, 2028-2029)_
- **Inconsistency.** A 10px capitals PASTED/SCAN/SAMPLE badge competes with the title on every row although the filter above already sorts by exactly that, and the sort menu is a bare system select beside custom controls. _(light/1600x1000/texts.jpg; style.css:2016-2027; app.js:4294-4299)_

### Books

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/books.jpg), [light, 1100×700](shots/before/light/1100x700/books.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/books.jpg), [dark, 1100×700](shots/before/dark/1100x700/books.jpg)

Scores: hierarchy 4, spacing 4, typography 5, consistency 4, polish 4, usability 5

- **Bug.** Covers are forced into a 276x196 landscape box and cropped from the bottom, which slices the subtitle 'الميسر' in half and removes the lower frame, so a portrait book no longer looks like a book. _(light/1600x1000/books.jpg y 265; style.css:1934-1942)_
- **Hierarchy.** A book without a cover prints its title in the grey box and again directly underneath, so half the card is a duplicate on a blank panel. _(light/1600x1000/books.jpg second card; app.js:2977, 2981)_
- **Interaction.** Pencil and trash icons are always visible on each card, so 'Remove book' is as prominent as the progress line, and it uses a system confirm box while deleting a text uses an Undo toast. _(light/1600x1000/books.jpg; app.js:2986-2989, 4679-4684, 4344)_
- **Hierarchy.** Nothing says which book to resume: there is no 'Continue on page 436' action, and the book read an hour ago looks the same as one untouched for two days. _(light/1600x1000/books.jpg; app.js:2976-2992)_
- **Type.** '2 verified' is never explained, and '1h ago' is 12px while the page line above it is 11px because the shared muted class overrides the footer size. _(light/1600x1000/books.jpg; app.js:2982, 2985; style.css:626, 1962-1965)_
- **Spacing.** Two books leave an empty third column and about 600px blank below, and the page offers no search, sort or visible hint that a PDF can be dropped in. _(light/1600x1000/books.jpg; style.css:1913-1917; app.js:2966, 2971)_
- **Accessibility.** Book cards can be focused but have no role or label, so a screen reader is not told that the card is a link to the book. _(app.js:2976 (compare the folder card at app.js:3331, which has role=link))_

### New text

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/new-text.jpg), [light, 1100×700](shots/before/light/1100x700/new-text.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/new-text.jpg), [dark, 1100×700](shots/before/dark/1100x700/new-text.jpg)

Scores: hierarchy 4, spacing 4, typography 5, consistency 4, polish 4, usability 4

- **State.** 'Open in reader' is solid blue and clickable while the box is empty, and clicking it only moves focus back to the box, so it feels broken. _(light/1600x1000/new-text.jpg; app.js:3245, 4666-4668)_
- **Interaction.** Cancel, ⌘N or any sidebar click throws away a long pasted passage with no warning and no saved draft. _(app.js:3235-3250, 4665, 5160)_
- **Colour.** The title field is filled grey while the body is white, so the one optional field looks disabled. _(light/1600x1000/new-text.jpg y 149; style.css:2056-2065)_
- **Accessibility.** Both inputs rely on placeholders for their names and one placeholder is in Arabic alone, so the purpose of the box vanishes once text is in it. _(app.js:3239-3240)_
- **State.** The page gives no feedback on what was pasted (word count, vowelled or not, estimated known words) and has no field for the work or subject. _(light/1600x1000/new-text.jpg; app.js:3235-3249)_
- **Type.** The hint says 'In the Mac app, ⌘⇧V…' to someone already using the Mac app, while the shortcut that matters here, ⌘↵ to open, works but is never shown. _(light/1600x1000/new-text.jpg y 529; app.js:3242, 5161)_
- **Spacing.** The text area is a 320px box inside a card inside a page with a heavy 4px focus frame, leaving about 430px of empty window below instead of giving the passage the space. _(light/1600x1000/new-text.jpg; style.css:2047-2079; tokens.css:137 at commit 49da6ca)_

### Vocabulary

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/vocab.jpg), [light, 1100×700](shots/before/light/1100x700/vocab.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/vocab.jpg), [dark, 1100×700](shots/before/dark/1100x700/vocab.jpg)

Scores: hierarchy 4, spacing 5, typography 4, consistency 3, polish 4, usability 5

- **Colour.** Colour contradicts itself: the legend says amber is 'due again' and blue is 'new', yet every 'N due' pill is blue, and Adab's '1 due' is actually its one new card. _(light/1600x1000/vocab.jpg; app.js:3326, 3383; style.css:2212-2214)_
- **Bug.** Folder numbers do not add up to the header: cards total 38 and due totals 15 against '34 words · 12 due', because Fiqh & Uṣūl includes its sub-folder, which is then listed again as an equal card. _(light/1600x1000/vocab.jpg; app.js:206-208, 3318-3335, 3382)_
- **Alignment.** In the sub-folder card the parent path sits left and the folder name is thrown to the right edge, so one name out of seven is out of line and the nesting is unclear. _(light/1600x1000/vocab.jpg, Kitāb al-Buyūʿ card; style.css:2207)_
- **Type.** The Arabic folder name is drawn in the system Arabic font at 15px instead of the app's Naskh and is flushed left, because it has no Arabic language tag. _(light/1600x1000/vocab.jpg, الأربعون النووية card; app.js:3332; style.css:2209)_
- **Hierarchy.** Six Review buttons plus 'Review (12)' compete on one screen while no card shows a single word, so a vocabulary page for Arabic displays almost no Arabic. _(light/1600x1000/vocab.jpg; app.js:3328-3334)_
- **Interaction.** The search field rebuilds the page on each key and puts the caret at the end, so editing the middle of a query does not work. _(app.js:3296-3297, 3314-3315)_
- **Spacing.** The key to the bar colours is an 11px line below the last card, read only after seven unexplained bars, and it scrolls away as folders are added. _(light/1600x1000/vocab.jpg y 518; app.js:3383; style.css:2217)_
- **Accessibility.** Each card is a focusable link that contains another link, so screen readers meet nested controls and a keyboard user needs two stops per folder. _(app.js:3331-3334)_

### Vocabulary folder

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/vocab-folder.jpg), [light, 1100×700](shots/before/light/1100x700/vocab-folder.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/vocab-folder.jpg), [dark, 1100×700](shots/before/dark/1100x700/vocab-folder.jpg)

Scores: hierarchy 4, spacing 3, typography 5, consistency 4, polish 3, usability 4

- **Bug.** The whole row shows a hand cursor and hover tint, but only the Arabic word's cell opens the entry; clicking the meaning, the sentence or the blank space around them does nothing. _(light/1600x1000/vocab-folder.jpg; app.js:3342-3346; style.css:2153, 2157)_
- **Accessibility.** Rows and words have no tab stop or role, so no card can be opened from the keyboard; the only thing reachable in a row is its trash button. _(app.js:3342-3346)_
- **Spacing.** The word is pushed right inside a wide first column, leaving about 170px of dead space at the start of each row so the list looks indented by mistake. _(light/1600x1000/vocab-folder.jpg x 493-665; style.css:2148, 2158)_
- **Alignment.** The saved sentence is flushed far right while its meaning starts far left, with 140-250px between them, so the context that should teach the word is not read with it. _(light/1600x1000/vocab-folder.jpg y 238, y 315; style.css:2161-2171)_
- **Interaction.** A delete icon is permanently shown as the only action on every row, while moving a card is hidden behind Select and editing a meaning or opening the source text is not offered here. _(light/1600x1000/vocab-folder.jpg; app.js:3346, 3419)_
- **Hierarchy.** The row leaves out what helps memory (root, transliteration, the text it came from), although root and transliteration are stored and exported to CSV. _(light/1600x1000/vocab-folder.jpg; app.js:3344-3346, 5209)_
- **Inconsistency.** The header says '3 due' while the rows read Due, Due, New, so the count and the badges disagree on what due means. _(light/1600x1000/vocab-folder.jpg; app.js:199-205, 3401, 3408)_
- **Colour.** The 11px amber 'Due' text computes to 3.86:1 on its pale yellow pill in light mode, below the 4.5:1 needed for the one status that asks for action. _(light/1600x1000/vocab-folder.jpg; style.css:2183-2185; tokens --status-warn #a66804 on 22% #e0a526 at commit 49da6ca)_

### Vocabulary, selecting

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/vocab-select.jpg), [light, 1100×700](shots/before/light/1100x700/vocab-select.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/vocab-select.jpg), [dark, 1100×700](shots/before/dark/1100x700/vocab-select.jpg)

Scores: hierarchy 4, spacing 4, typography 5, consistency 4, polish 3, usability 3

- **Accessibility.** Cards cannot be picked one by one from the keyboard: the checkboxes are taken out of the tab order and the rows have no tab stop, leaving only Select all. _(app.js:3342-3343 (tabindex=-1), 4613-4618)_
- **Interaction.** The action bar sits after the last row instead of sticking to the window, so in a long folder you must scroll to the end to move or delete what you picked. _(light/1600x1000/vocab-select.jpg y 541; app.js:3431; style.css:2248-2259)_
- **Interaction.** Choosing a name in 'Move to…' moves the cards immediately and the toast offers Open but no Undo, although Delete beside it does offer Undo. _(app.js:3439-3448, 238-256)_
- **Hierarchy.** Two solid blue buttons compete, 'Done' and 'Review (1)', and Export, Browse and Review stay live during selection although they ignore the selected cards. _(light/1600x1000/vocab-select.jpg; app.js:3408-3411, 3419)_
- **Spacing.** The bar's four controls are spread evenly across 864px, so 'Select all' floats alone, far from both the count and the checkboxes it controls. _(light/1600x1000/vocab-select.jpg; style.css:2248-2253 (space-between))_
- **Alignment.** Every row is its own grid, so the width of its status badge shifts the columns and the meanings start anywhere from x 767 to x 771, a visibly ragged edge. _(light/1600x1000/vocab-select.jpg; style.css:2146-2174)_
- **Interaction.** There is no Shift-click to pick a range, so clearing out twenty neighbouring words takes twenty clicks. _(app.js:4613-4618)_

### History

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/history.jpg), [light, 1100×700](shots/before/light/1100x700/history.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/history.jpg), [dark, 1100×700](shots/before/dark/1100x700/history.jpg)

Scores: hierarchy 4, spacing 5, typography 5, consistency 4, polish 4, usability 4

- **Interaction.** 'Clear' wipes every lookup at once with no confirmation and no Undo, and writes the clearing into the synced store, although deleting a single card elsewhere offers Undo. _(light/1600x1000/history.jpg top right; app.js:4771-4780)_
- **State.** Words that were never saved show the placeholder 'Lookup' where the meaning should be, so كتاب and الفقراء tell you nothing on the page meant for recall. _(light/1600x1000/history.jpg y 127 and y 748; app.js:1093-1106, 4389-4390)_
- **Accessibility.** History rows are plain list items that respond to a click but have no tab stop or role, so no past word can be opened from the keyboard. _(app.js:4390)_
- **Inconsistency.** Group and time disagree: a word under 'Earlier this week' says '1d ago' exactly like those under 'Yesterday', because one uses calendar days and the other elapsed hours. _(light/1600x1000/history.jpg y 587 and y 689; app.js:332-339, 4236-4244)_
- **Hierarchy.** Rows do not show which text the word came from, whether it is already saved, its root or how often it was looked up, so there is nothing to act on. _(light/1600x1000/history.jpg; app.js:4388-4391)_
- **Interaction.** Up to 500 lookups are listed with no search, filter or 'not saved yet' view, so finding last week's word means scrolling 60px rows. _(light/1600x1000/history.jpg; app.js:1103, 4365-4392)_
- **Inconsistency.** The page uses a 724px column while Texts and Vocabulary use 864px, so the content edge jumps from x 492 to x 562 when moving between neighbouring sidebar items. _(light/1600x1000/history.jpg versus texts.jpg; style.css:590-607)_

### Nothing found

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/states-empty.jpg), [light, 1100×700](shots/before/light/1100x700/states-empty.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/states-empty.jpg), [dark, 1100×700](shots/before/dark/1100x700/states-empty.jpg)

Scores: hierarchy 4, spacing 4, typography 5, consistency 4, polish 3, usability 4

- **State.** The empty folder offers no button at all, while other empty pages (Texts, Vocabulary, History, Books) have one, so a new user is stuck with only 'All folders'. _(light/1600x1000/states-empty.jpg; app.js:3426-3430 versus 3384-3389)_
- **Hierarchy.** The bar says '0 cards · all caught up' above a card saying 'This folder is empty', praising the learner for work that never existed. _(light/1600x1000/states-empty.jpg; app.js:3408)_
- **Type.** The advice says to 'assign them to this folder', but this folder is the Inbox, where new words can land by default, and nothing says that pressing S on a word saves it. _(light/1600x1000/states-empty.jpg; app.js:3429, 3387)_
- **Alignment.** A small card with left-aligned text floats in the centre while the back link stays at the left margin, giving one nearly empty page two competing alignments. _(light/1600x1000/states-empty.jpg (x 492 versus x 724); style.css:630-641)_
- **Spacing.** The bordered 400px box looks like a leftover dialog: it has about 43px under its text against 24px above the icon and sits high in a window that is otherwise blank. _(light/1600x1000/states-empty.jpg y 163-314; style.css:630-669)_
- **Inconsistency.** With no texts the sidebar shows only a grey 'No texts yet' styled inline at its own size and padding, not a link to add one. _(light/1600x1000/states-empty.jpg y 437; app.js:2241)_

### Look up, with results

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/palette.jpg), [light, 1100×700](shots/before/light/1100x700/palette.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/palette.jpg), [dark, 1100×700](shots/before/dark/1100x700/palette.jpg)

Scores: hierarchy 4, spacing 5, typography 4, consistency 4, polish 4, usability 5

- **Accessibility.** Focus is not held inside the palette: after Tab it moves to controls behind the dimmed page, and from there neither Esc nor the arrow keys work while the palette stays open, a keyboard trap. _(app.js:5109-5139 (keys bound to the palette inputs only), 5162 (global keys return while open); index.html:163 aria-modal)_
- **Type.** Raw dictionary text fills the line, so the top result reads 'kataba · u (katb, كتبة kitba, كتابة kitāba) to write, pen, write…' and the meaning is pushed to the far end and cut. _(light/1600x1000/palette.jpg first row; app.js:4518)_
- **Bug.** Meanings are drawn as bold 13.5px black instead of the intended quiet 11px grey, because '.p-main &gt; span' overrides '.p-g', so every row shouts equally and nothing leads. _(light/1600x1000/palette.jpg; style.css:2666-2684)_
- **Alignment.** An Arabic query jumps to the far right next to 'esc' while the search icon stays left and the matching words line up at x 592, so the query and its results sit at opposite sides. _(light/1600x1000/palette.jpg (query x 1015, results x 592); index.html:166 dir=auto; style.css:2658)_
- **Hierarchy.** The Lane row gives no meaning, only 'Lane’s Lexicon · root ك ت ب' with 'Lane' again on the right, so it names its source twice and tells the reader nothing. _(light/1600x1000/palette.jpg fourth row; app.js:4517-4518)_
- **Hierarchy.** Roots, verb forms, nouns and Lane entries are mixed in one flat list told apart only by an 11px tag at the right edge, so the root كتب does not stand out from its derived words. _(light/1600x1000/palette.jpg; app.js:4516-4529)_
- **Accessibility.** Arrow-key selection is never announced: the list is marked as a listbox but the input has no combobox role or active-option link. _(index.html:166-170; app.js:4532-4537)_

### Look up, just opened

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/palette-home.jpg), [light, 1100×700](shots/before/light/1100x700/palette-home.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/palette-home.jpg), [dark, 1100×700](shots/before/dark/1100x700/palette-home.jpg)

Scores: hierarchy 3, spacing 4, typography 4, consistency 4, polish 3, usability 4

- **Bug.** Command names and their descriptions are drawn in identical bold black 13.5px ('New text' / 'Paste a passage to read'), so each command looks like two commands; the intended small grey style is overridden. _(light/1600x1000/palette-home.jpg y 437-690; style.css:2666-2684)_
- **State.** Recent words show no meaning, leaving five rows with about 440px of blank between the word and the tag, although History finds meanings for the same words from saved cards. _(light/1600x1000/palette-home.jpg y 212-396; app.js:4463 versus 4368-4371)_
- **Hierarchy.** There are no section headings, so 'recent' is repeated five times and 'command' on every command row to do the job two small headings would do. _(light/1600x1000/palette-home.jpg; app.js:4463-4464, 4527-4529; style.css:2686 (heading style exists but is unused here))_
- **Spacing.** Commands take 58px each under 46px word rows, so at 700px height only two of six commands are fully visible and the third is cut through by the footer. _(light/1100x700/palette-home.jpg y 514; style.css:2631-2645 (54vh))_
- **State.** The list lacks basics the app supports: Desk, Books, History, Import PDF, Settings, Study mode and Focus mode cannot be reached from it, nor can a text be opened by title. _(app.js:4395-4402, 4458-4531)_
- **Inconsistency.** 'Learn weak spots' uses the Review icon instead of Learn's cap, so two neighbouring commands share one icon. _(light/1600x1000/palette-home.jpg y 506 and y 564; app.js:4397-4398)_
- **Hierarchy.** 'esc' is shown twice in one small window and the key hints are spread to three corners, while no command shows its own shortcut such as ⌘N. _(light/1600x1000/palette-home.jpg; index.html:168, 171-175)_

### Settings

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/settings.jpg), [light, 1100×700](shots/before/light/1100x700/settings.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/settings.jpg), [dark, 1100×700](shots/before/dark/1100x700/settings.jpg)

Scores: hierarchy 3, spacing 4, typography 4, consistency 3, polish 3, usability 4

- **Hierarchy.** Ten unrelated settings (theme, font, hints, scheduler, dictionary, account) are stacked in a 316px popover about 780px tall with no title, sections or close button, covering the sidebar and part of the page. _(light/1600x1000/settings.jpg; index.html:180-256; style.css:2708-2725)_
- **Spacing.** At 700px height the popover is cut at the 'Lisān al-ʿArab' label with no scroll cue, so that control and phone sync are invisible unless you guess to scroll. _(light/1100x700/settings.jpg y 628; style.css:2714-2715)_
- **Interaction.** The Arabic font choice is previewed with the English words Classical, Clean and System, which show nothing of the Arabic script and sit on three different baselines. _(light/1600x1000/settings.jpg y 283; index.html:193-195; style.css:2754-2755)_
- **Colour.** In dark mode the selected option is darker than its track at 1.08:1 contrast, so it reads as a hole and only the bolder text shows what is chosen. _(dark/1100x700/settings.jpg; style.css:2728-2753; tokens.css:214-215 at commit 49da6ca)_
- **Inconsistency.** On/off order flips between rows: Study mode is On then Off, Lisān is Off then On, hints end with Off and the weekly goal starts with Off, inviting wrong clicks. _(light/1600x1000/settings.jpg; index.html:210-212, 218-219, 225, 250-251)_
- **Type.** The names need insider knowledge ('anti-crutch', 'FSRS-5', 'SM-2', 'Target retention') and the explanations exist only as hover tooltips. _(light/1600x1000/settings.jpg; index.html:208-245)_
- **Type.** Setting labels are 11px grey while the side notes in brackets are 12px, so '(anti-crutch)' and '(15 vols)' are larger than the names they qualify. _(light/1600x1000/settings.jpg; style.css:626, 2727)_
- **State.** Reading size shows no sample, and on the Desk where the panel is open nothing visible changes, so S, M, L and XL are a blind choice. _(light/1600x1000/settings.jpg; tokens.css [data-size] changes only --read and --ar-read; style.css:777-792 uses fixed sizes)_
- **Accessibility.** Opening the panel from the gear does not move focus into it, and it sits near the end of the page, so a keyboard user must tab through everything else to reach it. _(app.js:5065; index.html:180)_

### Learn

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/learn.jpg), [light, 1100×700](shots/before/light/1100x700/learn.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/learn.jpg), [dark, 1100×700](shots/before/dark/1100x700/learn.jpg)

Scores: hierarchy 3, spacing 4, typography 4, consistency 3, polish 3, usability 3

- **Bug.** The page gives away its own quiz: the 'Words you already almost know' cards show ذُهُوب with its pattern and 'going', then session item 1 presents the same word with 'You haven't met this word yet', so decode items test what was just read. _(light/1600x1000/learn.jpg then learn-session.jpg; both use decodeCandidates (learn.js:2753, learn.js:2036); cards at app.js:4087-4094)_
- **State.** The root atlas filters never show which one is active: the template adds .chip.on but the only rule is '.learn-mode-pills .chip.on', so all four filters look identical, even the default 'All'. _(light/1600x1000/learn.jpg; app.js:4111-4112 vs style.css:2401 (no generic .chip.on rule exists))_
- **Hierarchy.** There is no clear next action: the mode chips sit mid-page, the 'Start session (6)' button they control sits at the far top right of the title bar, and the hero above the chips tells you to turn on Study mode instead of saying what a session contains. _(light/1600x1000/learn.jpg (chips at y 322, button at x 1512 y 24); app.js:4033-4034, 4138-4142)_
- **Inconsistency.** The numbers contradict each other: the bar says '5 due', the badge says 5 and the button beside them says 6, although the code comment promises they match. _(light/1600x1000/learn.jpg; learn.js:2099-2107 (filters by due) vs app.js:4025-4034 (counts every item))_
- **Alignment.** Atlas cards lay themselves out differently: when the root and pill are too wide, Open/Practise wrap to a second line on the left, otherwise they sit top right, so equal cards have buttons in two places and the row cannot be scanned. _(light/1600x1000/learn.jpg (ذ ه ب and ن ب أ vs م ل ك); style.css:3286 minmax(280px) and :3297 flex-wrap: wrap)_
- **Hierarchy.** The top slot goes to a progress card with nothing to show: an instruction in place of the coverage figure, two lines of explanation and five empty dots, which push the actual study material below y 390 and all of the atlas off a 700px window. _(light/1100x700/learn.jpg; app.js:3828-3847)_
- **Type.** Vowelled Arabic is set too small to read: the known word inside 'Because you know…' inherits 12px muted grey and the pattern pill squeezes 15px Arabic into a 20px pill, so its ḍammas touch the top border. _(light/1600x1000/learn.jpg (cards row 1, zoomed); style.css:3282 .hw-u-why 12px, :1413 .pill .ar 15px; app.js:4090 inline height:20px)_
- **Hierarchy.** The cards repeat boilerplate instead of teaching: all four say 'the act itself (verbal noun), or a plural' with the same فُعُول pill, under two stacked grey labels ('From your homework today' / 'Words you already almost know') where the first is wrong because nothing here comes from today's homework. _(light/1600x1000/learn.jpg; app.js:4057, 4086, 4092; learn.js:2745-2780)_
- **Bug.** The atlas glosses a root by the first dictionary sense, so ن ب أ (Qur'an 160×) is taught as 'to be high, raised, elevated' while the saved word under it, يُنَبِّئُكَ, means 'informs you'. _(light/1600x1000/learn.jpg, second atlas card; learn.js:2852 hwGloss; app.js:4126)_

### Learn, empty

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/learn-empty.jpg), [light, 1100×700](shots/before/light/1100x700/learn-empty.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/learn-empty.jpg), [dark, 1100×700](shots/before/dark/1100x700/learn-empty.jpg)

Scores: hierarchy 3, spacing 4, typography 4, consistency 4, polish 3, usability 2

- **State.** A new user never sees the proper empty state: two roots in the atlas make hasAnything true, so 'Decoding unlocks as you read' and its 'Open a text to read' button are suppressed and the page gives no way forward. _(light/1600x1000/learn-empty.jpg; app.js:4134, 4146-4151)_
- **Interaction.** Five session-type chips are offered with Mixed selected, but no session can start: the Start button simply disappears with no explanation, so choosing a chip changes nothing on the page except the highlight. _(light/1600x1000/learn-empty.jpg and light/1100x700/learn-empty.jpg; app.js:4033-4044)_
- **State.** The only guidance is a sentence, not a control: 'Open a text or book page…' is plain text with no link, although the sidebar shows 2 books ready to open. _(light/1100x700/learn-empty.jpg; app.js:3833)_
- **Inconsistency.** The atlas contradicts itself: 'Partly unlocked (0)' sits above two cards that each highlight one form out of several, because 'partial' needs a saved card while the highlight only needs a click, and no legend explains either. _(light/1100x700/learn-empty.jpg; learn.js:2847-2849)_
- **Hierarchy.** Four filter chips with counts serve two cards, so the filters take more attention than the content, and none of them shows as selected. _(light/1600x1000/learn-empty.jpg; app.js:4098-4112; style.css:2401)_
- **Hierarchy.** Root cards here carry no meaning, only letters, a frequency and Roman numerals, so someone new to the app cannot tell what ن ب أ is or what 'II IV V X' stand for except by hovering for a tooltip. _(light/1600x1000/learn-empty.jpg; app.js:4125-4129 (title attribute only); style.css:3307-3314 (10.5px numerals))_

### Learn session, question

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/learn-session.jpg), [light, 1100×700](shots/before/light/1100x700/learn-session.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/learn-session.jpg), [dark, 1100×700](shots/before/dark/1100x700/learn-session.jpg)

Scores: hierarchy 3, spacing 3, typography 4, consistency 3, polish 3, usability 3

- **Interaction.** A drill session has no keyboard support at all: the key handler covers text, book, review and browse but not learn, so there is no number to pick an answer, no Enter to continue and no Esc to leave, even though Learn's grade buttons print 1-4 as if they were shortcuts. _(app.js:5155-5205 (no 'learn' branch); app.js:3593 prints '${g} · interval')_
- **Alignment.** The word being studied is thrown to the far right edge, about 700px from its own transliteration, type and root, which are all on the left, so the eye crosses the whole card to connect ذُهُوب with 'ḏuhūb'. _(light/1600x1000/learn-session.jpg (word x 1285, translit x 536); style.css:3031 direction: rtl inside a left-aligned column (:2460))_
- **Hierarchy.** The card says everything twice: root, root gloss, pattern, pattern gloss and meaning fill three boxed steps, then the paragraph below restates all five in one run-on line with brackets, plus sign and arrow. _(light/1600x1000/learn-session.jpg y 329-621; app.js:3705-3709 vs 3687)_
- **Spacing.** The primary button is glued to the line above (no gap) while the rest of the card uses 16px, and in a 700px window it is cut off at the bottom edge, so the one needed action starts off screen. _(light/1100x700/learn-session.jpg (Got it at y 671-705); style.css:2527 .drill-feedback has no gap, :3046 margin 0)_
- **Interaction.** Exit session appears exactly where Start session was and ends the session at once with no confirm or undo, so a double-click on Start throws you straight out and a stray click loses your place. _(learn.jpg (Start x 1445-1580) vs learn-session.jpg (Exit x 1489-1580); app.js:3863, 4924-4926)_
- **State.** Pipeline status leaks into the lesson ('Synthesizing deeper semantic bridge in background…', later a 'Semantic bridge · Gemma' tag), and when the result lands the whole view is rebuilt, so text changes mid-read and keyboard focus is lost. _(light/1600x1000/learn-session.jpg y 643; app.js:3685, 3688, 5256-5261)_
- **Bug.** In the solo decode item a wrong root answer is never explained: the choices vanish and you see the right root with a ✗, while wrong patterns and wrong meanings do say what you picked. _(app.js:3665-3667 vs 3675 and 3679-3680)_
- **Inconsistency.** Wrong answers look different by item type: decode uses an amber text ✗, the contrast, root and ṣarf items use red, right answers switch between a typed ✓ and the icon set, and the contrast table uses its own 11px corner radius outside the scale. _(style.css:3045 (.dc-bad amber) vs :2526, :2530 (red); app.js:3662, 3745 vs 3913; style.css:3056)_
- **Interaction.** Grading changes with no explanation: decode, contrast and probe items grade you automatically, root, ṣarf and tashkīl ask you to grade yourself after a multiple-choice answer, and the closing 'read it for real' item records nothing however you did. _(app.js:3717, 3747, 3915, 3961, 3991; read-done at app.js:4961-4962)_

### Learn session, answer

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/learn-session-2.jpg), [light, 1100×700](shots/before/light/1100x700/learn-session-2.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/learn-session-2.jpg), [dark, 1100×700](shots/before/dark/1100x700/learn-session-2.jpg)

Scores: hierarchy 3, spacing 3, typography 3, consistency 4, polish 3, usability 3

- **Bug.** The word you must vowel is not marked in the sentence: the code searches the unvowelled line for the vowelled spelling, finds nothing, and prints the line plain, so the learner has to hunt for it. _(light/1600x1000/learn-session-2.jpg y 290; app.js:3981 markWord(it.unvoweledSentence, it.word) with app.js:346-350 exact indexOf)_
- **Interaction.** The exercise hands over the answer: a pill above the sentence states '3rd masc. sg. · Form IV · Present Active · Jussive', so nothing is worked out 'from syntax' as the title claims. _(light/1600x1000/learn-session-2.jpg y 217; app.js:3974-3977)_
- **Type.** The four options differ by one vowel mark yet are set at 20px, under half the size of the 54px review word, centred in boxes about 400px wide, so telling ḍamma from sukūn becomes an eye test rather than a grammar test. _(light/1600x1000/learn-session-2.jpg y 440-510; style.css:2524 (20px) vs :2319 (54px))_
- **Spacing.** Vertical spacing is accidental: the sentence and prompt keep default browser paragraph margins on top of the 16px card gap, leaving loose holes around the sentence while the title, pill and label above are cramped at 6px. _(light/1600x1000/learn-session-2.jpg y 231-416; style.css:2504-2513 set no margin, :2458 gap 16px, :2460 gap 6px)_
- **Hierarchy.** The task is announced four times ('Learn · Tashkīl in Context', 'TASHKĪL IN CONTEXT', 'Vocalize … from syntax', 'Pick the correct vocalization in this unvoweled line:') while the sentence, the real material, is only 22px regular text. _(light/1600x1000/learn-session-2.jpg; app.js:3862-3863, 3973-3974, 3982; style.css:2506)_
- **Interaction.** 'Flag mistake' is heavier than the question's own details and sits beside them like a normal choice, yet one click removes the example and skips ahead with no confirm or undo. _(light/1600x1000/learn-session-2.jpg (x 845 y 217); app.js:3978, 4972-4986; .btn.ghost (style.css:473) overrides the quieter .drill-flag-btn colour (:2534))_
- **Interaction.** The options carry no numbers and take no keys, so every answer needs a mouse trip, and after answering you still have to click a separate grade for a question the app already marked. _(app.js:3983-3991; app.js:5155-5205 (no learn keys))_

### Review, question

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/review.jpg), [light, 1100×700](shots/before/light/1100x700/review.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/review.jpg), [dark, 1100×700](shots/before/dark/1100x700/review.jpg)

Scores: hierarchy 5, spacing 4, typography 5, consistency 4, polish 4, usability 5

- **Interaction.** Keyboard users cannot operate the card normally: it is a focusable 'button' that ignores Enter, and every flip rebuilds the view and drops focus, so each card means tabbing back from the start. _(app.js:3454 (div role=button), 5163 (Enter only for [data-go]), 3494 (innerHTML rebuild))_
- **Hierarchy.** The screen is one 310px card pinned to the top with about 590px of blank canvas under it at full size, so the study surface feels unfinished rather than calm. _(light/1600x1000/review.jpg (card y 104-413 of 1000); style.css:613-617, 2300-2307)_
- **State.** The front offers a bare word with no source: when a card has no saved sentence nothing says which text or folder it came from, so recall is cut off from the reading that produced it. _(light/1600x1000/review.jpg; app.js:3453-3462 (only ctx is ever shown))_
- **Interaction.** The 'Study' toggle stays in the bar during review where it has no effect on the card, uses the same cap icon as Learn, and pressing it only arms a mode for other screens. _(light/1600x1000/review.jpg (x 1520 y 24); index.html:114-117; getStudyMode is only read for lookups (app.js:1067, 4468))_
- **Inconsistency.** Progress starts empty on card 1 of 12 but Browse starts a third full on card 1 of 3, and the empty track is nearly invisible at 1.16:1 against the page. _(review.jpg vs browse.jpg; app.js:3493 vs 4217; --bg-muted #ebe8e1 on #faf9f6 (tokens.css:99, 102))_
- **Accessibility.** The only instruction is an 11px grey line with Space as plain text, while Browse draws its arrow keys as keycaps, and nothing says you can click the card or grade with 1-4. _(light/1600x1000/review.jpg y 317; style.css:2329 (--text-xs 11px); app.js:3496 vs 4218)_

### Review, answer

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/review-answer.jpg), [light, 1100×700](shots/before/light/1100x700/review-answer.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/review-answer.jpg), [dark, 1100×700](shots/before/dark/1100x700/review-answer.jpg)

Scores: hierarchy 4, spacing 4, typography 5, consistency 4, polish 4, usability 4

- **Interaction.** Space is taken over for the whole screen: with a grade button focused by Tab, pressing Space flips the card back instead of choosing the grade, so the standard way to press a button is blocked. _(app.js:5195 (preventDefault on every Space in review, no check on e.target))_
- **Performance.** Revealing the answer makes the word jump up 32px, because the card centres its content and nothing is reserved for the answer, and the grade row pops in below, so the eye loses the word at the moment of checking. _(review.jpg (word y 235) vs review-answer.jpg (word y 203); style.css:2307-2311; app.js:3497)_
- **Hierarchy.** Four equal outlined buttons in red, amber, green and blue compete with the answer and none is marked as the usual choice, so the loudest thing after reveal is the grading, not the meaning. _(light/1600x1000/review-answer.jpg y 431-481; style.css:2350-2353)_
- **Type.** Shortcut and interval are run together in 11px grey as '1 · &lt;10m', '3 · 3d', '4 · 16d', which reads as a score or ratio rather than 'press 3, see again in 3 days'. _(light/1600x1000/review-answer.jpg y 466; app.js:3498-3501; style.css:2349)_
- **Interaction.** Grading cannot be undone and the card is a dead end: there is no undo after a wrong key, and no way to open the entry, edit the gloss or go to the source text from the answer. _(app.js:4346-4362 (writes and moves on); app.js:3457-3461)_
- **Hierarchy.** The answer is thin for a morphology app: a gloss line and 'root غ ن ي' in small grey, with no pattern, word type or source, so you check a translation instead of the analysis the app exists to teach. _(light/1600x1000/review-answer.jpg y 309-343; app.js:3459-3460; style.css:2336-2337)_
- **Inconsistency.** The same grade control looks different in Learn: review colours all four buttons, while Learn leaves Hard and Easy uncoloured and paints the suggested one blue, the colour that means Easy here. _(app.js:3498-3501 vs 3586-3593; style.css:2533 vs 2353)_

### Flashcards

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/browse.jpg), [light, 1100×700](shots/before/light/1100x700/browse.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/browse.jpg), [dark, 1100×700](shots/before/dark/1100x700/browse.jpg)

Scores: hierarchy 5, spacing 4, typography 5, consistency 4, polish 4, usability 4

- **Interaction.** Arrow keys run the opposite way to the reader: here Right means next, while in a text Left moves forward, so the hand has to relearn direction between two screens of the same Arabic app. _(app.js:5200-5201 vs 5173-5181)_
- **Interaction.** Space is taken over here too: with Next or Previous focused, Space flips the card instead of pressing the button, and each step rebuilds the view so focus is lost. _(app.js:5199, 4216)_
- **Hierarchy.** Position is reported three times: '1 of 3' in the bar, a progress line and '1 / 3' between the buttons, each in its own format. _(light/1600x1000/browse.jpg (y 24, 82, 447); app.js:4204, 4217, 4221)_
- **Hierarchy.** The front shows the same word twice, 54px on its own and again highlighted directly below in a 21px sentence, so the sentence, which is the useful part, is treated as a footnote. _(light/1600x1000/browse.jpg y 205-292; app.js:3455-3456; style.css:2319-2322)_
- **Interaction.** Browsing one card at a time with the meaning hidden duplicates Review without its benefit: there is no list view, no show-all-meanings switch, no link to the entry or source, and it simply stops at the last card. _(light/1600x1000/browse.jpg; app.js:4216-4224)_
- **Hierarchy.** The folder link sits at the far right with a left-pointing chevron, next to a Study toggle that does nothing here, so 'back' is not where a Mac user looks for it. _(light/1600x1000/browse.jpg (x 1535 y 24); app.js:4204-4205; index.html:113-118)_
- **Spacing.** The fixed 612px card sits at the top of a 1600x1000 window with more than half the stage empty, so the larger window gives no larger Arabic and no extra context. _(light/1600x1000/browse.jpg vs light/1100x700/browse.jpg (same card size); style.css:613-617)_

### Style guide

Screenshots: [light, 1600×1000](shots/before/light/1600x1000/styleguide.jpg), [light, 1100×700](shots/before/light/1100x700/styleguide.jpg), [dark, 1600×1000](shots/before/dark/1600x1000/styleguide.jpg), [dark, 1100×700](shots/before/dark/1100x700/styleguide.jpg)

Scores: hierarchy 4, spacing 5, typography 4, consistency 2, polish 2, usability 3

- **Bug.** The theme and font switchers are raw browser buttons with bevelled grey borders, because .seg is only styled inside .pop, so the page meant to define quality shows the most broken control in the app. _(light/1600x1000/styleguide.jpg (x 944-1376 y 111); app.js:2272-2277; style.css:2728-2748)_
- **State.** The switchers never show the current choice: the template sets class 'on', which has no rule here, and a theme click does not redraw the page, so you cannot tell which theme or font is active. _(dark/1100x700/styleguide.jpg (Dark active, no marker); app.js:2273, 2276, 4630-4636)_
- **Inconsistency.** The guide documents a system the app does not follow: style.css hard-codes 31 different pixel font sizes (10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5…) outside the 7-step Latin and 5-step Arabic scales in tokens.css, so every screen looks slightly off. _(count of px values in font and font-size rules in style.css; scales at tokens.css:45-67)_
- **Colour.** The surface colours are barely distinguishable: canvas against surface is 1.05:1 in light and 1.06:1 in dark, so all structure depends on 1.2:1 hairlines, which is why each screen is a pile of outlined boxes. _(dark/1100x700/styleguide.jpg first swatch row; tokens.css:96-97, 110, 187-188)_
- **Colour.** One amber is given unrelated jobs: the swatch says 'Selected / sticky word', but the same token also colours the Hard grade, wrong decode answers and weak forms, so colour stops carrying meaning. _(app.js:2261; style.css:2351, 3045, 3317; tokens.css:124-126)_
- **Hierarchy.** The component section leaves out what the app is built from: no filter chips, pills, answer choices, grade buttons, flashcard or lookup card, and no hover, focus, pressed or selected states, so nobody can catch the defects found on Learn and Review here. _(app.js:2322-2340)_
- **Type.** The type specimens are unreliable: the 26px 'Hero' sample inherits the body line height and wraps at 40px leading, the Arabic heading sample is left-aligned, and only three of seven Latin sizes are shown. _(light/1600x1000/styleguide.jpg y 757-880; app.js:2296-2301)_
- **Hierarchy.** The header repeats itself ('Design System', 'Crisp Paper & Ink · Tokens & Components', 'CRISP PAPER & INK · DESIGN SYSTEM') and labels brag ('Zero Emojis', 'Harakat Fidelity Stress Test') instead of saying when to use each token. _(light/1600x1000/styleguide.jpg y 24-111; app.js:2248, 2268, 2293, 2318)_

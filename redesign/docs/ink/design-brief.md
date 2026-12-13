# Design brief

## The idea

Qamus should look like a sheet of paper with a very good librarian standing behind it. The Arabic is the darkest, largest thing in the window. Everything else is neutral, small and out of the way until you ask for it. Click a word and the answer arrives beside the passage, in the order you need it: what it means here, what it means in general, how it is built, where else it appears.

The look is near-monochrome: white or near-black pages, greys stepped evenly from one neutral, hairlines instead of boxes, and almost no shadows. Colour is kept for facts about words. Yellow is the word you are on. Green is a word you know. Amber is due. Red is wrong. Nothing else in the app is coloured, so when colour appears it means something.

It suits this app because the content is already rich. Vocalised classical Arabic is dense, with marks above and below every letter. Any decoration competes with the harakat, and the harakat are the point.

## Principles

1. **The passage wins.** Highest contrast, largest type, most space. The sidebar and toolbar step back, and in a small window the sidebar leaves entirely while you read.
2. **Answer in order.** Meaning here, then senses, then structure, then dictionaries. Long material stays folded until asked for.
3. **Colour is information.** Yellow, green, amber and red each have one meaning, everywhere.
4. **One of each thing.** One list row, one answer button, one empty state, one dialog, one solid button per view. If two screens do the same job they look the same.
5. **Hands stay on the keyboard.** Moving, looking up, saving, grading and leaving all have a key, and the key is shown where you need it.

## What we learned, and from whom

Lessons only. No layout, colour or icon is copied.

| Source | Lesson | In Qamus |
|---|---|---|
| [Linear](https://linear.app/now/how-we-redesigned-the-linear-ui) | Build themes from a few inputs; take brand colour out of the chrome; make text stronger | One neutral ramp per theme; no accent colour in the interface |
| [Linear, 2026](https://linear.app/now/behind-the-latest-design-refresh) | Navigation should recede; fewer, softer separators | Quiet sidebar; dividers only where tone and space don't already separate |
| [Codex](https://learn.chatgpt.com/docs/reference/settings) | A small theme surface and a toggle for every pane | Sidebar, inspector and grammar can each be dismissed |
| [Readwise Reader](https://docs.readwise.io/reader/docs/faqs/appearance) | Few, live type controls; lookups are temporary until you keep them | Typeface and size with a live sample; saving is always your choice |
| [Apple HIG: sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars), [toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars), [type](https://developer.apple.com/design/human-interface-guidelines/typography) | Two sidebar levels at most; few toolbar groups; looser leading for long passages | Real sidebar vibrancy; three toolbar groups; separate reading scale |
| [Apple: right to left](https://developer.apple.com/design/human-interface-guidelines/right-to-left) | Flip direction for back and next, not for ticks or clocks; Arabic needs to be larger | In Arabic books the next page is on the left |
| [WWDC22, typography](https://developer.apple.com/videos/play/wwdc2022/10034/) | Vocalised text needs extra height or marks clip | Line height 2.05 for reading, never under 1.6 for a single word |
| [Raycast](https://www.raycast.com/blog/a-fresh-look-and-feel) | A fixed bar for actions, with keys shown | Review and Learn keep their buttons in one place, and the word never jumps |
| [Things](https://culturedcode.com/things/features/) | Open in place, hide empty fields | Sections appear only when they have something in them |
| [Material 3](https://developer.android.com/develop/ui/compose/designsystems/material3) | Name colours by role; most products need fewer type styles | Role-named tokens; six Latin and five Arabic sizes |

## System in short

- **Type.** SF for the interface at 12, 13, 14, 15.5, 20 and 28. Amiri (or Noto Naskh, or Geeza Pro) for Arabic at 19, 23, 30, the reading size, and 52.
- **Space.** 4-point grid. Text columns stop at 720 for reading and 880 for lists.
- **Corners.** 4, 6, 8, 12. Controls are 6, wells 8, floating panels 12.
- **Depth.** Shadows only on things that float: dialogs, the palette, menus, the toast, a book page.
- **Motion.** 100 ms for hovers, 180 ms for pages, 300 ms for panels. Only position and opacity. Nothing moves when the Mac asks for reduced motion.
- **Focus.** One ring, in the system accent colour.

All of it lives in `redesign/tokens.css` and can be seen at `#/styleguide`.

## Assumptions made while working alone

- "Completely new look" means the paper feel moves to the Sepia theme only.
- The last text or book you opened is the most useful thing on the Desk, so it leads. The four number tiles are gone; the numbers that call for action became three lines under "Today".
- Every scan page follows the app's theme until you pick a page colour yourself.
- Clearing history now takes two clicks, because a synced clear can't be undone.
- Nothing was removed. Where a control left a crowded toolbar, its shortcut and palette command remain.

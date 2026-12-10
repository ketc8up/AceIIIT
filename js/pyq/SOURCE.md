# PYQ Practice: what comes from the mock portal

The exam, result and review screens in `js/pyq/app.js` and `css/pyq.css` are a
port of the AceIIIT mock portal.

- Source: `aceiiit-mock-portal-secure`, `backend/public/` (`js/app.js`, `css/portal.css`, `index.html`)
- Commit: `5d26d9cd80e9523f51156edfe0314fbddea02cee`
- Licence: the portal code is Karvon Studio's. The ported markup, logic and CSS
  stay under the same terms.

## CSS (`css/pyq.css`, section 2)

Section 2 is generated from `portal.css`. It holds every portal rule that the
portal applies to its instructions, exam, dialogs, result and review screens.
The rules are in source order, with values unchanged. The selection was made in
two ways:

1. The portal was rendered in headless Chrome with stubbed data (instructions,
   exam at 1280 and 390 px with all palette states, mobile palette, instructions
   popup, section and submit dialogs, leave dialog, result, review, ended-early
   result). Every rule that matched an element was kept.
2. Rules whose classes all appear in `app.js` were also kept, to cover states
   the stub did not show (timer warning, the other dialog tones, and so on).

Selectors are scoped under `.pyq-portal`. The portal's `:root`, `body` and
`#app` rules map to `.pyq-portal` itself. `html` rules are dropped, because
`.pyq-x` is the scroller. Dark theme rules are dropped. Keyframes are renamed
`pyqp-*`. A `:where()` reset placed before the port removes the site's element
rules inside the overlay. `Space Mono` is added as a fallback after `Geist Mono`.

## Markup and behaviour (`js/pyq/app.js`)

The class names, structure, labels and button order are the portal's. The DOM
is built with `createElement` and `textContent`, never `innerHTML`.

| PYQ function | Portal source |
| --- | --- |
| `renderInstructions` | `renderInstructions` (instructions-layout, utility-titlebar, checkbox row, Previous / I am ready to begin) |
| `renderExam`, `palette`, `statusGrid` | `renderTest` (exam-topbar, mobile-exam-topbar, exam-paperbar timer and autosave chip, exam-sectionbar, question-card, option-card, exam-actionbar, exam-sidebar, palette, submit card, exam-footerbar) |
| `state`, `counts` | `getQuestionStatus` and the palette status counts |
| `move`, `markNext`, `clearResp`, `select` | `moveToQuestion`, `mark-next`, `clear-response`, the answer change handler |
| `openSheet` | the mobile palette sheet (`openMobilePalette`) |
| `instructionsPopup` | `getInstructionsModalMarkup` |
| `dialog` | `getSectionTransitionMarkup` (Section Complete, submit, section time over) |
| `uiDialog` | `openUiDialog` (Leave the exam?, Time is over) |
| `tick` | the exam timer (is-warning at 10 minutes, is-danger at 5) |
| `renderResult`, `stackbar`, `kpi`, `trend` | `renderResults`, `buildOutcomeBar`, the KPI tiles, `buildBarTrend`, `buildSectionsCard`, `buildTimeCard`, `buildTopicCard`, `buildProgressCard`, `buildPlanSection`, `buildEndedEarlyNotice` |
| `analyse`, `actionPlan` | the server's evaluation and attempt analysis (section and topic scores, topic priority, time analysis), and `buildActionPlan` |
| `openReview`, `reviewPage`, `reviewCard` | `buildQuestionReviewShell`, `mountQuestionReviewLoader` (12 per page), `buildQuestionReviewItems`, `buildOptionRow` |
| `fmtMarks`, `fmtSigned`, `fmtPct`, `fmtDur`, `fmtDate`, `topicName`, `tone` | `formatMarks`, `formatSignedMarks`, `formatPct`, `formatDurationShort`, `formatDateOnly`, `formatTopicName`, `accuracyTone` |
| `onKey` | the exam key handler: keys 1 to 9 choose an option |

## Differences from the portal, and why

- No login or account. The candidate card shows "Guest". Attempts live in this
  browser only, and the autosave chip says "Saved in this browser".
- No server timing, integrity telemetry, watermark, full-screen prompt,
  calculator, bookmarks, Mentor, rank, percentile or leaderboard (contract).
- The AI coach card is locked and links to signup (contract).
- The palette states also differ in shape (contract: "a shape or text label as
  well as colour").
- N, M and P work as Save & Next, Mark & Next and Previous (PYQ brief).
- "Practise without the timer" is an extra checkbox on the instructions screen.
- Practice mode, the signup sheet and the hub's "My attempts" are PYQ-only. They
  reuse portal classes where one fits.
- The result and practice screens have a small bar with "Back to the paper",
  because the PYQ page has no dashboard header.
- Review solutions show each part (Hint, Approach, Solution, Common trap,
  Faster method) in the portal's solution block.

## Later additions

- Watermark: the portal's `renderWatermark` (examIntegrity.js) and its `.integrity-watermark` rule, unchanged except the label ("AceIIIT · aceiiit.in", no personal data) is repeated 14 times per row instead of 4 because it is shorter.
- Line breaks: `reflow()` copies the portal's `reflowHardBreaks`, with one exception: a break next to a formula line (contains ≥ ≤ = < > ≠ ≈ →, or is a short maths-only line) is kept, so constraint lists and worked steps stay one per line.
- Full screen: the timed exam requests full screen on "I am ready to begin" (the portal's call, with the webkit fallback). Leaving full screen only shows a "Full screen" button to go back; no warnings or counts, because this is free practice. Practice and untimed mode never go full screen.

# PYQ Practice: contracts between the parts

The PYQ Practice portal lives at `www.aceiiit.in/pyq`. It has three parts that meet only at the contracts below:

1. **Server** (`api/src/pyq/*`): stores papers in Postgres (Prisma), renders public pages, serves the admin API.
2. **Student app** (`js/pyq/app.js`, `css/pyq.css`): exam, result, practice and "My attempts", fully in the browser. A visual and behavioural clone of the mock portal's exam and result screens.
3. **Admin builder** (`admin.html`, `js/admin-pyq.js`): the "PYQ Builder" tab of the www admin panel.

No accounts for students. No data about students leaves the browser. Nothing is shared with mock.aceiiit.in except outbound signup links.

---

## 1. Paper data (embedded in every paper page)

The paper page contains exactly one:

```html
<script type="application/json" id="pyq-data">{ ...PaperData... }</script>
```

`<` is escaped as `<` inside the JSON. The app reads it with `JSON.parse(document.getElementById('pyq-data').textContent)`.

```ts
type PaperData = {
  id: string;                 // stable id (uuid)
  slug: string;               // e.g. "ugee-2026-memory-based"
  title: string;              // e.g. "UGEE 2026 (memory-based)"
  year: number | null;
  version: string;            // ISO updatedAt; changes on every save
  preview: boolean;           // true on admin preview pages
  memoryNote: string;         // honesty note shown on instructions and result
  sections: Array<{
    key: "SUPR" | "REAP";
    name: string;             // display name, e.g. "SUPR"
    minutes: number;          // section time limit
    order: number;            // 0 = first
  }>;
  questions: Array<{
    id: string;
    number: number;           // 1-based, unique across the paper, in display order
    section: "SUPR" | "REAP";
    topic: string;
    difficulty: "easy" | "medium" | "hard";
    recall: "full" | "partial";
    prompt: string;           // plain text; "\n" = line break; no HTML
    passage: string;          // plain text, may be ""
    imageUrls: string[];      // absolute or root-relative URLs
    options: string[];        // 2 to 6 plain-text options, labelled A, B, C...
    answer: number;           // 0-based index into options
    marks: number;            // e.g. 1 (SUPR) or 2 (REAP)
    negativeMarks: number;    // e.g. -0.25 or -0.5 (zero or negative)
    hint: string;             // may be ""
    approach: string;         // may be ""
    explanation: string;      // the full solution; may be ""
    trap: string;             // why the tempting wrong option is tempting; may be ""
    fasterMethod: string;     // may be ""
  }>;
  links: {
    signup: string;           // mock.aceiiit.in signup with UTM, without utm_content
    print: string;            // "/pyq/<slug>/print"
    pdfQuestions: string | null;
    pdfSolutions: string | null;
    hub: string;              // "/pyq"
  };
};
```

All text is plain text. The app must render it with `textContent` (never `innerHTML`), converting `\n` to line breaks.

## 2. Paper page DOM (server-rendered)

The server renders a normal site page (same header, footer and fonts as the guides, `css/page.css` + `css/pyq.css`). Inside `<main class="page-main pg-article-page pyq-page">`:

```html
<header class="pg-hero">...crumbs, eyebrow, h1, sub, byline...</header>

<section class="pyq-actions" id="pyq-app" data-slug="SLUG">
  <div class="pyq-facts"> ...questions, time, marking... </div>
  <div class="pyq-cta-row">
    <button type="button" class="btn btn-primary" data-pyq-start="exam" disabled>Sit this paper in the exam</button>
    <button type="button" class="btn btn-secondary" data-pyq-start="practice" disabled>Practise question by question</button>
    <a class="btn btn-secondary" href="PDF or print URL" data-pyq-pdf>Download PDF</a>
  </div>
  <p class="pyq-note">Memory-based ... not an official IIIT Hyderabad paper.</p>
  <div class="pyq-history" data-pyq-history hidden></div>
</section>

<section class="pyq-paper" aria-labelledby="pyq-paper-title">
  <h2 id="pyq-paper-title">All questions with solutions</h2>
  <ol class="pyq-qlist">
    <li class="pyq-q" id="q1" data-section="SUPR" data-qid="...">
      <div class="pyq-q-meta"><span class="pyq-tag">SUPR</span> <span>Topic</span> <span>Medium</span> <span>Full recall</span></div>
      <p class="pyq-q-passage">...</p>
      <p class="pyq-q-text">...</p>
      <figure class="pyq-q-fig"><img ...></figure>
      <ol class="pyq-opts" type="A"><li>...</li></ol>
      <details class="pyq-sol">
        <summary>Answer and solution</summary>
        <p class="pyq-answer"><strong>Answer: B</strong></p>
        <div class="pyq-sol-part" data-part="hint">...</div> (approach, explanation, trap, fasterMethod likewise)
      </details>
    </li>
  </ol>
</section>
<script type="application/json" id="pyq-data">...</script>
```

The buttons are rendered `disabled`; the app enables them once loaded. Without JavaScript the page is still a full readable paper with solutions.

## 3. Student app behaviour (js/pyq/app.js)

- Loads on paper pages (has `#pyq-data`) and on the hub (`/pyq`, has `[data-pyq-hub]`, shows "My attempts" from localStorage).
- **Exam mode:** full-screen overlay cloned from the mock portal: instructions screen, then exam screen (top bar, section tabs SUPR/REAP in `order`, per-section timer, question area, Previous / Mark for Review & Next / Clear Response / Save & Next / Submit, candidate card shows "Guest", question palette with the five states and legend, mobile palette sheet, "Section Complete" dialog, submit confirmation). Sections run in order with their own timers; when a section's time ends it moves on; when the last ends it submits.
- **Scoring:** correct = `marks`, wrong = `negativeMarks`, blank = 0. "Answered and Marked for Review" counts. "Marked" without an answer = 0.
- **Result screen** (clone of the portal's): hero sentence, Score / Accuracy / Attempted / Time taken tiles, correct-wrong-blank bar, section breakdown, Time & pace, topics table, "Your plan for the next mock" (rules-based), question review with solutions, Practise mistakes, Retake, locked "AI coach" card (signup link). No rank or percentile.
- **Practice mode:** one question at a time, choose, check, then hint / approach / solution / trap / faster method; filters by section, topic, difficulty, "only my mistakes"; optional Sure / 50-50 / Guess tag with a skip-coach summary.
- **Storage (localStorage only):**
  - `aceiiit.pyq.v1.run.<slug>`: the running exam (answers, marks, visited, section, per-question seconds, section deadlines, startedAt, paper version). Resumes after refresh. If `version` changed, offer restart.
  - `aceiiit.pyq.v1.attempts`: up to 50 finished attempts `{slug, title, version, finishedAt, score, max, correct, wrong, blank, seconds, answers}`.
  - `aceiiit.pyq.v1.practice.<slug>`: practice progress.
  - Preview pages (`preview: true`) never write to localStorage.
- **Signup prompts (hard rules):**
  - At most one pop-up sheet per browser tab session (`sessionStorage['aceiiit.pyq.v1.sheet'] = '1'`), only after a result has rendered, never during an exam or practice question, never on exit.
  - Sheet buttons: "Get 2 free mocks" and "Not now". "Not now" also sets `localStorage['aceiiit.pyq.v1.sheetDismissedAt']`; do not show the sheet again for 7 days.
  - Copy promises only what is true: "Get 2 full UGEE mocks free on signup, with rank, percentile and an AI coach." Never "save this attempt".
  - Every other prompt is inline (locked AI coach card, a line after practice).
  - Links: `links.signup + '&utm_content=<moment>'` with moments `result-sheet`, `result-coach`, `result-inline`, `practice-end`, `hub`.
- **Honest storage line** on instructions and result: "Your attempt is saved in this browser only."
- No external requests, no analytics, no fonts or scripts from other origins. No framework. Vanilla ES2018+, one IIFE.

## 4. Admin API (all under `/api/admin/pyq`, Bearer admin token, JSON)

Errors: `{ "error": "message", "details"?: [...] }` with 4xx.

| Method and path | Body | Returns |
|---|---|---|
| `GET /papers` | | `{ papers: PaperSummary[] }` sorted by `sortOrder` |
| `POST /papers` | `PaperMeta` (title required) | `{ paper: PaperFull }` (status `draft`) |
| `GET /papers/:id` | | `{ paper: PaperFull }` |
| `PUT /papers/:id` | `Partial<PaperMeta>` + optional `changeNote` | `{ paper: PaperFull }` |
| `PUT /papers/:id/questions` | `{ questions: QuestionInput[], changeNote?: string }` replaces the full ordered list | `{ paper: PaperFull }` |
| `POST /papers/:id/status` | `{ status: "draft" \| "published" }` | `{ paper: PaperFull }` |
| `POST /papers/reorder` | `{ ids: string[] }` | `{ ok: true }` |
| `DELETE /papers/:id` | | `{ ok: true }` (soft delete; page returns 410) |
| `POST /papers/:id/preview` | | `{ url: "/pyq/<slug>?preview=<token>" }` valid 30 minutes |
| `POST /import` | multipart `file` (.csv or .xlsx) | `{ questions: QuestionInput[], errors: {row, message}[] }` (nothing saved) |
| `POST /upload` | multipart `file` (png, jpg, webp, svg, pdf; max 5 MB) | `{ url: "/pyq/assets/<key>" }` |

```ts
type PaperMeta = {
  title: string; slug?: string; year?: number | null;
  intro?: string; memoryNote?: string;
  seoTitle?: string; seoDescription?: string;
  sections?: Array<{ key: "SUPR"|"REAP"; name: string; minutes: number; order: number }>;
  listed?: boolean; featured?: boolean;
  pdfQuestionsUrl?: string | null; pdfSolutionsUrl?: string | null;
};
type PaperSummary = { id, slug, title, year, status, listed, featured, sortOrder, questionCount, updatedAt, publishedAt };
type PaperFull = PaperSummary & PaperMeta & { questions: QuestionInput[] & {id}[], changes: {at, note}[] };
type QuestionInput = Omit<PaperData["questions"][number], "id" | "number">;  // number = position in the list
```

Import columns are the mock portal's Studio import format (`QUESTION_IMPORT_FORMAT.md` in the portal repo): `section, topic, difficulty, question, passage, option_a..option_f, answer (A-F or 1-6), marks, negative_marks, explanation`, plus PYQ-only optional columns `hint, approach, trap, faster_method, recall, image_url`.

## 5. Public routes (server)

| Route | What |
|---|---|
| `GET /pyq` | Hub: listed published papers, "My attempts" mount `[data-pyq-hub]`. `noindex` while no paper is published. |
| `GET /pyq/:slug` | Paper page. Drafts: 404 unless `?preview=<token>` (then `noindex`, `no-store`). Deleted: 410. |
| `GET /pyq/:slug/print` | Print layout (question paper, then answer key and solutions). `noindex, follow`, canonical to the paper page. |
| `GET /pyq/assets/:key` | Figures and PDFs, streamed from storage, long cache. |
| `GET /pyq/sitemap.xml` | Published papers. |

Public pages: `Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=86400`.

## 6. Style

Use the site tokens (`--paper`, `--surface`, `--ink`, `--gold`, `--wine`, fonts Archivo / Manrope / DM Serif Display / Space Mono) so it matches the guides and the portal. Exam and result screens copy the portal's layout and states, restyled with these tokens. No emojis, no em-dashes in copy. Palette states need a shape or text label as well as colour.

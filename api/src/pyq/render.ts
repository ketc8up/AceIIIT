import { Prisma } from '@prisma/client';
import katex from 'katex';
import { MATH_RE, mathParts } from './import';
import { HUB_COVER, MOCK_CTA_ART, RELATED_HTML, SHELL } from './shell.generated';
import { paperData, orderedQuestions, sectionsOf, type Section } from './service';

/** Server-rendered HTML for /pyq pages. Every value from the database is escaped here. */

export const SITE = 'https://www.aceiiit.in';
const OG_IMAGE = SITE + '/assets/og/aceiiit-og.png';
const LETTERS = 'ABCDEF';

export const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// Self-hosted KaTeX 0.19 (vendor/katex, same files as the mock portal).
const KATEX_CSS = '<link href="/vendor/katex/katex.min.css" rel="stylesheet">';
const KATEX_SCRIPTS = '<script src="/vendor/katex/katex.min.js" defer></script><script src="/vendor/katex/contrib/auto-render.min.js" defer></script>';
const MARK = '\uE000';

/**
 * Renders the maths in a question text on the server (same delimiters as the import and the
 * portal), so search engines and the printed PDF get real formulas. Each formula becomes a
 * placeholder first; the rest of the text is then escaped as before and the KaTeX HTML is
 * put back. A formula KaTeX can't parse shows as its raw source (KaTeX's error colour).
 */
function mathMarked(v: unknown): { text: string; html: string[] } {
  const src = String(v ?? '').replace(/\uE000/g, '');
  const html: string[] = [];
  const re = new RegExp(MATH_RE.source, 'g');
  let text = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const { tex, display } = mathParts(m);
    let out: string;
    try {
      out = katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'html', strict: 'ignore' });
    } catch {
      out = esc(m[0]);
    }
    text += src.slice(last, m.index).replace(/\\\$/g, () => '$') + MARK + html.length + MARK;
    html.push(out);
    last = m.index + m[0].length;
  }
  text += src.slice(last).replace(/\\\$/g, () => '$');
  return { text, html };
}

const unmark = (escaped: string, html: string[]) => escaped.replace(/\uE000(\d+)\uE000/g, (_, i) => html[Number(i)] ?? '');

/** One line of question text (an option): escaped, maths rendered, <br> on newlines. */
const inlineText = (v: string): string => {
  const { text, html } = mathMarked(v);
  return unmark(esc(text).replace(/\n/g, '<br>'), html);
};

/** Question text with line breaks: paragraphs on blank lines, <br> on single newlines, maths rendered. */
const textBlock = (v: string, cls: string): string => {
  const { text, html } = mathMarked(v);
  return text
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => '<p class="' + cls + '">' + unmark(esc(p).replace(/\n/g, '<br>'), html) + '</p>')
    .join('');
};

/** JSON for a <script type="application/json"> block: no "<" can end the element early. */
const jsonForScript = (v: unknown): string =>
  JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const longDate = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

const AUTHORS = [
  { name: 'Uman Debnath', cred: 'UGEE AIR 2', img: '/assets/images/uman.jpg' },
  { name: 'Priyanshu Sekhar De', cred: 'UGEE AIR 176', img: '/assets/images/priyanshu.jpg' },
];

function byline(updated: Date): string {
  return (
    '<div class="pg-byline"><span class="pg-byline-avatars">' +
    AUTHORS.map((a) => '<img src="' + a.img + '" alt="' + esc(a.name) + '" width="40" height="40" loading="lazy">').join('') +
    '</span><div class="pg-byline-text"><span>Solutions by ' +
    AUTHORS.map((a) => '<a href="/about">' + esc(a.name) + '</a> <span class="pg-byline-cred">' + esc(a.cred) + '</span>').join(' and ') +
    '</span><span class="pg-byline-meta">IIIT Hyderabad CS Dual Degree · Updated <time datetime="' + isoDate(updated) + '">' +
    esc(longDate(updated)) + '</time></span></div></div>'
  );
}

type Head = {
  title: string;
  description: string;
  path: string;
  robots?: string;
  type?: 'article' | 'website';
  modified?: Date;
  jsonLd?: object;
};

function headTags(h: Head): string {
  const url = SITE + h.path;
  const tags = [
    '<title>' + esc(h.title) + '</title>',
    '<meta name="description" content="' + esc(h.description) + '">',
    '<link rel="canonical" href="' + esc(url) + '">',
    '<meta name="robots" content="' + esc(h.robots || 'index, follow, max-image-preview:large') + '">',
    '<meta property="og:type" content="' + (h.type || 'website') + '">',
    '<meta property="og:site_name" content="AceIIIT">',
    '<meta property="og:locale" content="en_IN">',
    '<meta property="og:title" content="' + esc(h.title) + '">',
    '<meta property="og:description" content="' + esc(h.description) + '">',
    '<meta property="og:url" content="' + esc(url) + '">',
    '<meta property="og:image" content="' + OG_IMAGE + '">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + esc(h.title) + '">',
    '<meta name="twitter:description" content="' + esc(h.description) + '">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
  ];
  if (h.modified) tags.push('<meta property="article:modified_time" content="' + isoDate(h.modified) + '">');
  if (h.jsonLd) tags.push('<script type="application/ld+json">' + jsonForScript(h.jsonLd) + '</script>');
  return tags.map((t) => '  ' + t).join('\n');
}

function page(head: Head, main: string, scripts = '', extraHead = ''): string {
  return SHELL.replace('<!--PYQ_HEAD-->', headTags(head) + extraHead)
    .replace('<!--PYQ_MAIN-->', main)
    .replace('<!--PYQ_SCRIPTS-->', '<script src="/js/article.js" defer></script>' + scripts);
}

const crumbs = (items: Array<[string, string | null]>) =>
  '<nav class="pg-crumbs" aria-label="Breadcrumb">' +
  items
    .map(([label, href], i) =>
      (i ? '<span aria-hidden="true">/</span>' : '') +
      (href ? '<a href="' + esc(href) + '">' + esc(label) + '</a>' : '<span aria-current="page">' + esc(label) + '</span>'))
    .join('') +
  '</nav>';

const breadcrumbLd = (items: Array<[string, string]>) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })),
});

const AFFILIATION = 'AceIIIT is an independent, student-run platform. It is not affiliated with or endorsed by IIIT Hyderabad.';
const DISCLAIMER =
  AFFILIATION + ' Memory-based papers are reconstructed from candidates\' recollections and rewritten in our own words.';

// Built by build_guides.py from the same cards the guides use (cover art, reading time).
const relatedCards = () => RELATED_HTML;

function finalCta(signup: string, moment: string): string {
  return (
    '<div class="pg-cta has-art">' + MOCK_CTA_ART[2] + '<div class="pg-cta-text"><p class="pg-cta-label">Full mocks</p><h2><span class="pg-mark">Ready for a full UGEE mock?</span></h2>' +
    '<p>Sign up on the AceIIIT mock portal and get 2 full SUPR + REAP mocks free, with rank, percentile and detailed analysis.</p>' +
    '<div class="pg-cta-go"><a href="' + esc(signup + '&utm_content=' + moment) + '">Take a free mock <span class="btn-arrow">&rarr;</span></a>' + MOCK_CTA_ART[1] + '</div></div>' +
    '<div class="pg-cta-art">' + MOCK_CTA_ART[0] + '</div></div>'
  );
}

// ---------------------------------------------------------------------- paper page

type Paper = Parameters<typeof paperData>[0];

/** "180 min: SUPR 60 then REAP 120" for the exam option. */
function examLine(p: Paper): string {
  const secs = sectionsOf(p);
  const total = secs.reduce((t, s) => t + (s.minutes || 0), 0);
  return total ? total + ' minutes: ' + secs.map((s) => s.key + ' ' + s.minutes).join(' then ') : 'Untimed';
}

function marking(p: Paper): string {
  const secs = sectionsOf(p);
  const qs = orderedQuestions(p);
  return secs
    .map((s) => {
      const list = qs.filter((q) => q.section === s.key);
      if (!list.length) return '';
      const m = list[0];
      return (
        '<li><strong>' + esc(s.name) + '</strong><span>' + list.length + ' questions · ' + s.minutes + ' min · +' +
        esc(m.marks) + ' / ' + esc(m.negativeMarks) + '</span></li>'
      );
    })
    .join('');
}

function questionItem(q: ReturnType<typeof orderedQuestions>[number]): string {
  const meta = [q.section, q.topic, q.difficulty[0].toUpperCase() + q.difficulty.slice(1), q.recall === 'full' ? 'Full recall' : 'Partial recall'];
  const parts: Array<[string, string, string]> = [
    ['hint', 'Hint', q.hint],
    ['approach', 'Approach', q.approach],
    ['explanation', 'Solution', q.explanation],
    ['trap', 'The trap', q.trap],
    ['fasterMethod', 'Faster method', q.fasterMethod],
  ];
  return (
    '<li class="pyq-q" id="q' + q.number + '" data-section="' + esc(q.section) + '" data-qid="' + esc(q.id) + '">' +
    '<div class="pyq-q-meta"><span class="pyq-tag">Q' + q.number + '</span>' + meta.map((m) => '<span>' + esc(m) + '</span>').join(' ') + '</div>' +
    (q.passage ? textBlock(q.passage, 'pyq-q-passage') : '') +
    textBlock(q.prompt, 'pyq-q-text') +
    // Fitted by CSS; the link opens the image at full size.
    q.imageUrls.map((u, i) => '<figure class="pyq-q-fig"><a href="' + esc(u) + '" target="_blank" rel="noopener" aria-label="Figure ' + (i + 1) + ' for question ' + q.number + ', open full size"><img src="' + esc(u) + '" alt="Figure ' + (i + 1) + ' for question ' + q.number + '" loading="lazy"></a></figure>').join('') +
    '<ol class="pyq-opts" type="A">' + q.options.map((o) => '<li>' + inlineText(o) + '</li>').join('') + '</ol>' +
    '<details class="pyq-sol"><summary>Answer and solution</summary>' +
    '<p class="pyq-answer"><strong>Answer: ' + LETTERS[q.answer] + '</strong></p>' +
    parts
      .filter(([, , v]) => v)
      .map(([k, label, v]) => '<div class="pyq-sol-part" data-part="' + k + '"><p class="pyq-sol-label">' + label + '</p>' + textBlock(v, 'pyq-sol-text') + '</div>')
      .join('') +
    '</details></li>'
  );
}

export function paperTitle(p: Paper): string {
  return p.seoTitle || p.title + ' with Solutions: Free Practice | AceIIIT';
}

export function paperDescription(p: Paper): string {
  if (p.seoDescription) return p.seoDescription;
  const n = p.questions.length;
  const full = p.title + ': ' + n + ' questions with answers and full solutions. Sit it in a UGEE-style exam screen or download the PDF. Free, no login.';
  return full.length <= 160 ? full : p.title + ': ' + n + ' questions with answers and solutions. Free exam-style practice and PDF.';
}

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);

/** Paper page: the other published papers, so a student can move between them. */
function otherPapers(list: Summary[]): string {
  if (!list.length) return '';
  return (
    '<section class="pyq-others" aria-labelledby="pyq-others-title"><h2 id="pyq-others-title">More UGEE papers</h2><ul>' +
    list
      .map((o) => {
        const href = '/pyq/' + esc(o.slug);
        const n = o._count?.questions ?? 0;
        return '<li><span class="pyq-others-year">' + (o.year ? o.year : '&ndash;') + '</span>' +
          '<a class="pyq-others-title" href="' + href + '">' + esc(o.title) + '</a>' +
          '<span class="pyq-others-meta">' + plural(n, 'question') + '</span>' +
          '<span class="pyq-others-links"><a href="' + href + '#exam">Sit</a><a href="' + href + '#practice">Practise</a>' +
          '<a href="' + href + '/print" rel="nofollow">PDF</a></span></li>';
      })
      .join('') +
    '</ul><p><a href="/pyq">All papers &rarr;</a></p></section>'
  );
}

export function renderPaper(p: Paper, preview: boolean, others: Summary[] = []): string {
  const data = paperData(p, preview);
  const path = '/pyq/' + p.slug;
  // The print view opens the print dialog by itself when it comes from this button.
  const pdfHref = p.pdfQuestionsUrl || data.links.print + '?print=1';
  const changes = p.changes.slice(0, 10);
  const main =
    '<main class="page-main pg-article-page pyq-page">' +
    '<div class="pg-progress" aria-hidden="true"><span></span></div><div class="page-container wide">' +
    (preview ? '<p class="pyq-preview-banner" role="status">Admin preview. This page is not public and nothing is saved.</p>' : '') +
    '<header class="pg-hero pg-hero--article"><div class="pg-hero-text">' +
    crumbs([['Home', '/'], ['PYQ Practice', '/pyq'], [p.title, null]]) +
    '<p class="pg-hero-eyebrow">UGEE PYQ Practice</p>' +
    '<h1>' + esc(p.title) + ' <em>with solutions</em></h1>' +
    '<p class="pg-hero-sub">' + esc(p.intro || 'Every question with its answer and a full solution. Sit it in an exam screen built like the real UGEE, practise question by question, or download the PDF.') + '</p>' +
    byline(p.updatedAt) +
    '</div></header>' +
    '<section class="pyq-actions" id="pyq-app" data-slug="' + esc(p.slug) + '">' +
    '<h2 class="pyq-modes-title">How do you want to practise?</h2>' +
    // Three ways in. The buttons stay disabled until /js/pyq/app.js has loaded the paper.
    '<div class="pyq-cta-row pyq-modes">' +
    '<div class="pyq-mode is-exam"><p class="pyq-mode-label">Timed</p><h3>Sit the exam</h3>' +
    '<p>' + esc(examLine(p)) + '. Question palette, mark for review, then your result.</p>' +
    '<button type="button" class="btn btn-primary" data-pyq-start="exam" disabled>Sit this paper in the exam</button></div>' +
    '<div class="pyq-mode"><p class="pyq-mode-label">At your pace</p><h3>Practise question by question</h3>' +
    '<p>' + data.questions.length + ' questions. Try each one, then open the hint, approach and full solution.</p>' +
    '<button type="button" class="btn btn-secondary" data-pyq-start="practice" disabled>Start practising</button></div>' +
    '<div class="pyq-mode"><p class="pyq-mode-label">On paper</p><h3>Download the PDF</h3>' +
    '<p>Question paper with an answer grid, then the answer key and solutions at the back.</p>' +
    '<a class="btn btn-secondary" href="' + esc(pdfHref) + '" data-pyq-pdf' + (p.pdfQuestionsUrl ? ' download' : '') + '>Download PDF</a></div>' +
    '</div>' +
    '<ul class="pyq-facts">' + marking(p) + '</ul>' +
    '<p class="pyq-note">' + esc(data.memoryNote) + ' Free, no login. Your attempts are saved in this browser only.</p>' +
    '<div class="pyq-history" data-pyq-history hidden></div>' +
    '</section>' +
    // The full paper stays in the page (search engines and the no-JS fallback) but folded away.
    '<section class="pyq-paper" aria-labelledby="pyq-paper-title"><details class="pyq-browse" id="questions">' +
    '<summary><h2 id="pyq-paper-title">Browse all ' + data.questions.length + ' questions with answers and solutions</h2>' +
    '<span>Read through the paper without a timer. Each solution stays hidden until you open it.</span></summary>' +
    '<ol class="pyq-qlist">' + data.questions.map(questionItem).join('') + '</ol></details></section>' +
    (changes.length
      ? '<section class="pyq-changes" aria-label="Corrections"><h2>Corrections and updates</h2><ul>' +
        changes.map((c) => '<li><time datetime="' + isoDate(c.createdAt) + '">' + esc(longDate(c.createdAt)) + '</time> ' + esc(c.note) + '</li>').join('') +
        '</ul><p>Spotted an error? Email <a href="mailto:support@aceiiit.in?subject=' + encodeURIComponent('PYQ correction: ' + p.slug) + '">support@aceiiit.in</a>.</p></section>'
      : '<section class="pyq-changes" aria-label="Corrections"><p>Spotted an error? Email <a href="mailto:support@aceiiit.in?subject=' +
        encodeURIComponent('PYQ correction: ' + p.slug) + '">support@aceiiit.in</a> with the question number.</p></section>') +
    otherPapers(others) +
    '<p class="pyq-disclaimer">' + esc(DISCLAIMER) + '</p>' +
    relatedCards() +
    finalCta(data.links.signup, 'paper-end') +
    '</div></main>' +
    '<script type="application/json" id="pyq-data">' + jsonForScript(data) + '</script>';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        headline: p.title + ' with solutions',
        description: paperDescription(p),
        url: SITE + path,
        mainEntityOfPage: SITE + path,
        image: OG_IMAGE,
        inLanguage: 'en-IN',
        datePublished: isoDate(p.publishedAt || p.createdAt),
        dateModified: isoDate(p.updatedAt),
        author: AUTHORS.map((a) => ({ '@type': 'Person', name: a.name, url: SITE + '/about' })),
        publisher: { '@id': SITE + '/#org' },
      },
      breadcrumbLd([['Home', '/'], ['PYQ Practice', '/pyq'], [p.title, path]]),
    ],
  };
  return page(
    {
      title: paperTitle(p),
      description: paperDescription(p),
      path,
      robots: preview ? 'noindex, nofollow' : undefined,
      type: 'article',
      modified: p.updatedAt,
      jsonLd,
    },
    main,
    // KaTeX first: js/pyq/app.js renders the maths in the exam, practice and review screens.
    KATEX_SCRIPTS + '<script src="/js/pyq/app.js" defer></script><script src="/js/pyq/entry.js" defer></script>',
    '<link href="/css/pyq-hub.css" rel="stylesheet">' + KATEX_CSS +
      // .pyq-qlist is a grid: min-width:0 stops a wide formula from stretching its card.
      '<style>.pyq-qlist>.pyq-q{min-width:0}.pyq-qlist .katex-display{overflow-x:auto;overflow-y:hidden;padding:2px 0;max-width:100%}</style>',
  );
}

// ---------------------------------------------------------------------- hub

type HubQuestion = { section: string; topic: string; difficulty: string; marks: number; negativeMarks: number };
type Summary = {
  slug: string; title: string; year: number | null; featured: boolean; listed: boolean; updatedAt: Date; intro?: string;
  sections: Prisma.JsonValue; _count?: { questions: number }; questions?: HubQuestion[];
};


/** One paper on the hub: a ruled index row (year, title, one line of facts, three ways in). */
function hubRow(p: Summary): string {
  const qs = p.questions || [];
  const n = p._count?.questions ?? qs.length;
  const secs = sectionsOf(p as any);
  const href = '/pyq/' + esc(p.slug);
  const minutes = secs.reduce((t, s) => t + (s.minutes || 0), 0);
  const split = secs.map((s) => s.key + ' ' + qs.filter((q) => q.section === s.key).length).join(' + ');
  const diff = (['easy', 'medium', 'hard'] as const).map((d) => [d, qs.filter((q) => q.difficulty === d).length] as const).filter(([, c]) => c > 0);
  const facts = [plural(n, 'question'), minutes ? minutes + ' min' : '', split, diff.map(([d, c]) => c + ' ' + d).join(', ')].filter(Boolean);
  return (
    '<li class="pyqh-row" data-pyqh-paper="' + esc(p.slug) + '" data-total="' + n + '">' +
    '<span class="pyqh-row-year">' + (p.year ? p.year : '&ndash;') + '</span>' +
    '<div class="pyqh-row-main"><h3><a href="' + href + '">' + esc(p.title) + '</a>' +
    (p.featured ? ' <span class="pyqh-row-tag">Featured</span>' : '') + '</h3>' +
    '<p class="pyqh-row-facts">' + facts.map((f) => '<span>' + esc(f) + '</span>').join('') + '</p>' +
    // This browser's progress, filled by /js/pyq/hub.js; hidden on a first visit.
    '<p class="pyqh-row-mine" data-pyqh-mine hidden></p></div>' +
    '<div class="pyqh-row-go"><a class="pyqh-btn" href="' + href + '#exam">Sit the exam</a>' +
    '<a class="pyqh-textlink" href="' + href + '#practice">Practise</a>' +
    '<a class="pyqh-textlink" href="' + href + '/print" rel="nofollow">PDF</a></div>' +
    '</li>'
  );
}

export function renderHub(papers: Summary[], signup: string): string {
  const listed = papers.filter((p) => p.listed);
  const updated = listed.reduce((d: Date | null, p) => (!d || p.updatedAt > d ? p.updatedAt : d), null);

  const hero =
    '<header class="pg-hero pg-hero--article pg-hero--art pyqh-hero"><div class="pg-hero-text">' +
    crumbs([['Home', '/'], ['PYQ Practice', null]]) +
    '<p class="pg-hero-eyebrow">UGEE PYQ Practice</p>' +
    '<h1>UGEE Previous Year Papers, <em>Solved and Timed</em></h1>' +
    '<p class="pg-hero-sub">Memory-based UGEE papers with every answer worked out. Sit one in an exam screen built like the real one, ' +
    'go question by question with hints, or print it. Free, and no login.</p>' +
    (updated ? byline(updated) : '') +
    '</div><div class="pg-hero-art">' + HUB_COVER + '</div></header>';

  const papersBlock =
    '<section class="pyqh-block" aria-labelledby="pyq-hub-title"><p class="pyqh-num">01</p><h2 id="pyq-hub-title">The papers</h2>' +
    (listed.length
      ? '<ol class="pyqh-index">' + listed.map(hubRow).join('') + '</ol>'
      : '<p class="pyq-empty">The first papers are being checked by our team and will appear here soon. Meanwhile, read ' +
        '<a href="/guides/ugee-previous-year-papers">how to use UGEE previous year papers</a> or take a free full mock.</p>') +
    '</section>';

  const how = [
    ['Sit it like the exam', 'SUPR and REAP on their own timers, the question palette, mark for review. At the end you see your score by section, topic and time spent.'],
    ['Practise question by question', 'Try it first. Then open a hint, the approach, the full solution, the trap most people fall into and a faster method.'],
    ['Print it', 'Solve on paper the way you will in the hall, then mark yourself with the answer key and solutions at the back.'],
  ];
  const howBlock =
    '<section class="pyqh-block" aria-labelledby="pyq-how-title"><p class="pyqh-num">02</p><h2 id="pyq-how-title">Three ways to use a paper</h2>' +
    '<ol class="pyqh-ways">' + how.map(([t, b]) => '<li><h3>' + t + '</h3><p>' + b + '</p></li>').join('') + '</ol></section>';

  const main =
    '<main class="page-main pg-article-page pyq-page pyq-hub">' +
    '<div class="page-container wide">' +
    hero + papersBlock +
    '<section class="pyq-history pyqh-block pyqh-ledger" data-pyq-hub data-signup="' + esc(signup) + '" hidden aria-label="My attempts"></section>' +
    howBlock +
    '<p class="pyq-disclaimer">' + esc(DISCLAIMER) + '</p>' +
    relatedCards() +
    finalCta(signup, 'hub') +
    '</div></main>';
  return page(
    {
      title: 'UGEE Previous Year Papers: Free Practice with Solutions | AceIIIT',
      description:
        'Free UGEE previous year papers (memory-based) with answers and full solutions. Sit them in a real exam screen, practise by question, or download the PDF.',
      path: '/pyq',
      // An empty hub is a thin page: keep it out of search until a paper is published.
      robots: listed.length ? undefined : 'noindex, follow',
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: 'UGEE PYQ Practice',
            url: SITE + '/pyq',
            hasPart: listed.map((p) => ({ '@type': 'Article', headline: p.title, url: SITE + '/pyq/' + p.slug })),
          },
          breadcrumbLd([['Home', '/'], ['PYQ Practice', '/pyq']]),
        ],
      },
    },
    main,
    '<script src="/js/pyq/app.js" defer></script><script src="/js/pyq/hub.js" defer></script>',
    '<link href="/css/pyq-hub.css" rel="stylesheet">',
  );
}

// ---------------------------------------------------------------------- print

/*
 * /pyq/<slug>/print: an A4 exam booklet (cover, questions by section, answer sheet, answer
 * key, solutions, "what to do next") that the browser saves as a PDF. Every link is absolute
 * with the PDF's utm tags, so it still works from a downloaded file. On screen it is a
 * booklet preview under a toolbar (css/pyq-print.css, js/pyq/print.js).
 */

type PrintQuestion = ReturnType<typeof orderedQuestions>[number];

const MINUS = '\u2212';
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? MINUS : '') + String(Math.abs(n));
const markPair = (q: { marks: number; negativeMarks: number }) => signed(q.marks) + ' / ' + signed(q.negativeMarks);

/** Absolute link for the PDF, tagged utm_source=pyq_pdf (query kept, hash last). */
export function pdfLink(slug: string, path: string, content: string, hash = ''): string {
  const [base, query] = path.split('?');
  const utm =
    'utm_source=pyq_pdf&utm_medium=pdf&utm_campaign=' + encodeURIComponent(slug) + '&utm_content=' + encodeURIComponent(content);
  return SITE + base + '?' + (query ? query + '&' : '') + utm + hash;
}

/** A CSS string for @page content: no quote, backslash, newline or "<" can escape it. */
const cssString = (v: string) => '"' + v.replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ').replace(/</g, '\\3c ') + '"';

/** How wide an option prints: rough visible length (TeX commands count as one character). */
function optionShape(o: string): { len: number; display: boolean } {
  const re = new RegExp(MATH_RE.source, 'g');
  let len = 0;
  let last = 0;
  let display = o.trim().includes('\n');
  let m: RegExpExecArray | null;
  while ((m = re.exec(o))) {
    const part = mathParts(m);
    display = display || part.display;
    len += m.index - last + part.tex.replace(/\\d?frac/g, 'xxx').replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}^_\s]/g, '').length;
    last = m.index + m[0].length;
  }
  return { len: len + o.length - last, display };
}

/** Options grid: one row for tiny answers, two columns for short ones, one for long or display maths. */
export function optionColumns(options: string[]): number {
  const shapes = options.map(optionShape);
  if (shapes.some((s) => s.display)) return 1;
  const longest = Math.max(...shapes.map((s) => s.len));
  if (longest <= 8) return options.length <= 5 ? options.length : 3;
  return longest <= 40 ? 2 : 1;
}

type PrintSection = Section & { index: number; list: PrintQuestion[]; marking: string; maxMarks: number };

function printSections(p: Paper, qs: PrintQuestion[]): PrintSection[] {
  return sectionsOf(p)
    .map((s) => ({ ...s, list: qs.filter((q) => q.section === s.key) }))
    .filter((s) => s.list.length)
    .map((s, i) => ({
      ...s,
      index: i + 1,
      marking: [...new Set(s.list.map(markPair))].join(', '),
      maxMarks: s.list.reduce((t, q) => t + q.marks, 0),
    }));
}

const range = (list: PrintQuestion[]) =>
  list.length > 1 ? 'Q' + list[0].number + '&ndash;' + list[list.length - 1].number : 'Q' + list[0].number;

function printQuestion(q: PrintQuestion, slug: string, withPassage: boolean): string {
  const cols = optionColumns(q.options);
  return (
    '<article class="pb-q" id="q' + q.number + '">' +
    '<span class="pb-q-num">' + q.number + '</span>' +
    '<div class="pb-q-meta"><span class="pb-tag">' + esc(markPair(q)) + '</span>' +
    '<a class="pb-q-link" href="' + esc(pdfLink(slug, '/pyq/' + slug, 'q' + q.number, '#practice-' + q.number)) + '">Practise Q' +
    q.number + ' online &rarr;</a></div>' +
    '<div class="pb-q-body">' +
    (withPassage && q.passage ? '<div class="pb-passage">' + textBlock(q.passage, 'pb-p') + '</div>' : '') +
    textBlock(q.prompt, 'pb-p') +
    (q.imageUrls.length
      ? '<div class="pb-figs">' +
        q.imageUrls.map((u, i) => '<figure class="pb-fig"><img src="' + esc(u) + '" alt="Figure ' + (i + 1) + ' for question ' + q.number + '"></figure>').join('') +
        '</div>'
      : '') +
    '<ol class="pb-opts pb-cols-' + cols + '">' +
    q.options.map((o, i) => '<li><span class="pb-opt-l">(' + LETTERS[i] + ')</span><span class="pb-opt-t">' + inlineText(o) + '</span></li>').join('') +
    '</ol></div></article>'
  );
}

/** A section's questions; a passage shared by consecutive questions prints once, before them. */
function printQuestions(list: PrintQuestion[], slug: string): string {
  let out = '';
  for (let i = 0; i < list.length; ) {
    const passage = list[i].passage.trim();
    let j = i + 1;
    if (passage) while (j < list.length && list[j].passage.trim() === passage) j++;
    if (j - i > 1) {
      const group = list.slice(i, j);
      out +=
        '<div class="pb-group"><div class="pb-passage pb-passage-shared"><p class="pb-label">Questions ' + group[0].number + '&ndash;' +
        group[group.length - 1].number + ' are based on this passage</p>' + textBlock(passage, 'pb-p') + '</div>' +
        group.map((q) => printQuestion(q, slug, false)).join('') + '</div>';
    } else out += printQuestion(list[i], slug, true);
    i = j;
  }
  return out;
}

const band = (kicker: string, title: string, facts: string, id: string) =>
  '<header class="pb-band"><p class="pb-band-kicker">' + kicker + '</p><h2 id="' + id + '">' + title + '</h2>' +
  (facts ? '<p class="pb-band-facts">' + facts + '</p>' : '') + '</header>';

const SOL_PARTS: Array<[keyof PrintQuestion, string]> = [
  ['hint', 'Hint'],
  ['approach', 'Approach'],
  ['explanation', 'Solution'],
  ['trap', 'The trap'],
  ['fasterMethod', 'Faster method'],
];

export function renderPrint(p: Paper): string {
  const data = paperData(p, false);
  const slug = p.slug;
  const path = '/pyq/' + slug;
  const url = SITE + path;
  const qs = data.questions;
  const secs = printSections(p, qs);
  const link = (content: string, hash = '', to = path) => esc(pdfLink(slug, to, content, hash));
  const minutes = secs.reduce((t, s) => t + s.minutes, 0);
  const maxMarks = secs.reduce((t, s) => t + s.maxMarks, 0);
  const maxOptions = Math.max(4, ...qs.map((q) => q.options.length));
  const shortUrl = 'aceiiit.in/pyq/' + esc(slug);

  const cover =
    '<section class="pb-sheet pb-cover" aria-labelledby="pb-title">' +
    '<div class="pb-brand"><img src="/assets/favicon-round.svg" alt="AceIIIT" width="1024" height="1024">' +
    '<p class="pb-brand-sub">UGEE PYQ Practice<br>www.aceiiit.in/pyq</p></div>' +
    '<p class="pb-eyebrow">Memory-based practice paper' + (p.year ? ' · ' + p.year : '') + '</p>' +
    '<h1 id="pb-title">' + esc(p.title) + '</h1>' +
    '<p class="pb-cover-meta">' + [plural(qs.length, 'question'), minutes ? minutes + ' minutes' : '', maxMarks ? maxMarks + ' marks' : ''].filter(Boolean).join(' · ') + '</p>' +
    '<div class="pb-scroll"><table class="pb-table pb-sec-table"><thead><tr><th scope="col">Section</th><th scope="col">Questions</th><th scope="col">Minutes</th>' +
    '<th scope="col">Marks per question<br><small>right / wrong</small></th><th scope="col">Maximum marks</th></tr></thead><tbody>' +
    secs.map((s) => '<tr><th scope="row">' + s.index + '. ' + esc(s.name) + '</th><td>' + s.list.length + '</td><td>' + s.minutes + '</td><td>' + esc(s.marking) + '</td><td>' + s.maxMarks + '</td></tr>').join('') +
    '</tbody><tfoot><tr><th scope="row">Total</th><td>' + qs.length + '</td><td>' + minutes + '</td><td>Blank: 0</td><td>' + maxMarks + '</td></tr></tfoot></table></div>' +
    '<div class="pb-cover-cols"><div class="pb-howto"><h2>How to use this booklet</h2><ol>' +
    '<li>Solve on paper, one section at a time: ' + secs.map((s) => esc(s.name) + ' in ' + s.minutes + ' minutes').join(', then ') + '. Start a timer before each section.</li>' +
    '<li>Mark each answer on the answer sheet after the questions. A wrong answer costs marks; a blank costs nothing.</li>' +
    '<li>Score yourself with the answer key: ' + secs.map((s) => esc(s.name) + ' ' + esc(s.marking)).join(', ') + ' (right / wrong).</li>' +
    '<li>Read the solution to every question you got wrong or guessed: hint, approach, full solution and the trap.</li>' +
    '<li>Every question has a link to practise it online, with hints. Click or tap it in the PDF.</li></ol></div>' +
    '<div class="pb-online"><div class="pb-qr" data-qr="' + esc(pdfLink(slug, path, 'qr-cover')) + '" role="img" aria-label="QR code for ' + shortUrl + '"></div>' +
    '<p class="pb-qr-cap">Scan to open this paper online</p>' +
    '<p><a class="pb-cta" href="' + link('cover-exam', '#exam') + '">Sit this paper online with a timer and instant result &rarr;</a></p>' +
    '<p><a class="pb-cta" href="' + link('cover-practice', '#practice') + '">Practise question by question with hints &rarr;</a></p>' +
    '<p class="pb-url"><a href="' + link('cover-url') + '">' + shortUrl + '</a></p></div></div>' +
    '<p class="pb-disclaimer">' + esc(data.memoryNote) + ' ' + esc(AFFILIATION) + '</p>' +
    '</section>';

  const sections = secs
    .map((s) =>
      '<section class="pb-sheet pb-section pb-newpage" aria-labelledby="pb-sec-' + s.index + '">' +
      band('Section ' + s.index, esc(s.name), plural(s.list.length, 'question') + ' · ' + s.minutes + ' minutes · ' + esc(s.marking), 'pb-sec-' + s.index) +
      printQuestions(s.list, slug) + '</section>')
    .join('');

  const bubbles = (q: PrintQuestion) =>
    LETTERS.slice(0, maxOptions).split('').map((l, i) => (i < q.options.length ? '<span class="pb-bub">' + l + '</span>' : '<span class="pb-bub is-none"></span>')).join('');
  const sameMarking = secs.every((s) => !s.marking.includes(','));
  const omr =
    '<section class="pb-sheet pb-omr pb-newpage" aria-labelledby="pb-omr">' +
    band('Answer sheet', 'Mark your answers', 'Fill one circle per question', 'pb-omr') +
    '<div class="pb-fields"><span>Name</span><span>Date</span><span>Time taken</span></div>' +
    secs
      .map((s) =>
        '<div class="pb-omr-sec"><h3>Section ' + s.index + ' · ' + esc(s.name) + ' · ' + range(s.list) + '</h3><ol class="pb-omr-grid">' +
        s.list.map((q) => '<li><span class="pb-omr-n">' + q.number + '</span>' + bubbles(q) + '</li>').join('') + '</ol></div>')
      .join('') +
    '<div class="pb-scroll"><table class="pb-table pb-score"><thead><tr><th scope="col">Section</th><th scope="col">Right</th><th scope="col">Wrong</th><th scope="col">Blank</th><th scope="col">Score</th></tr></thead><tbody>' +
    secs.map((s) => '<tr><th scope="row">' + esc(s.name) + ' <small>' + esc(s.marking) + '</small></th><td></td><td></td><td></td><td></td></tr>').join('') +
    '</tbody><tfoot><tr><th scope="row">Total</th><td></td><td></td><td></td><td></td></tr></tfoot></table></div>' +
    '<p class="pb-note">' + (sameMarking ? 'Score for a section = right &times; marks for a right answer, minus wrong &times; marks lost for a wrong one.' : 'Add the marks shown on each question: right answers gain, wrong answers lose.') + ' Check your answers with the key on the next page.</p>' +
    '</section>';

  const half = Math.ceil(qs.length / 2);
  const keyTable = (list: PrintQuestion[]) =>
    '<table class="pb-table pb-key-table"><thead><tr><th scope="col">Q</th><th scope="col">Section</th><th scope="col">Answer</th><th scope="col">Topic</th></tr></thead><tbody>' +
    list.map((q) => '<tr><td>' + q.number + '</td><td>' + esc(q.section) + '</td><td class="pb-key-ans">' + LETTERS[q.answer] + '</td><td>' + esc(q.topic) + '</td></tr>').join('') +
    '</tbody></table>';
  const key =
    '<section class="pb-sheet pb-key pb-newpage" aria-labelledby="pb-key">' +
    band('Answer key', 'Answer key', plural(qs.length, 'question'), 'pb-key') +
    '<div class="pb-key-cols">' + keyTable(qs.slice(0, half)) + (qs.length > half ? keyTable(qs.slice(half)) : '') + '</div></section>';

  const solutions =
    '<section class="pb-sheet pb-sols pb-newpage" aria-labelledby="pb-sols">' +
    band('Solutions', 'Solutions', 'Hint, approach, solution, trap and faster method', 'pb-sols') +
    secs
      .map((s) =>
        '<h3 class="pb-sols-sec">Section ' + s.index + ' · ' + esc(s.name) + '</h3>' +
        s.list
          .map((q) =>
            '<article class="pb-sol" id="s' + q.number + '"><div class="pb-sol-head"><span class="pb-sol-q">Q' + q.number + '</span>' +
            '<span class="pb-sol-ans">Answer (' + LETTERS[q.answer] + ')</span><span class="pb-sol-opt">' + inlineText(q.options[q.answer] ?? '') + '</span>' +
            '<a class="pb-q-link" href="' + link('sol' + q.number, '#practice-' + q.number) + '">See this explained online &rarr;</a>' +
            '<p class="pb-sol-topic">' + esc(q.topic) + '</p></div>' +
            SOL_PARTS.filter(([k]) => String(q[k] ?? '').trim())
              .map(([k, label]) => '<div class="pb-part" data-part="' + k + '"><p class="pb-label">' + label + '</p><div class="pb-part-text">' + textBlock(String(q[k]), 'pb-p') + '</div></div>')
              .join('') +
            '</article>')
          .join(''))
      .join('') +
    '</section>';

  const next: Array<[string, string, string, string]> = [
    ['Sit this paper online', 'The same questions in an exam screen built like UGEE: section timers, a question palette and mark for review. Your result by section and topic comes at the end. Free, no login.', pdfLink(slug, path, 'next-exam', '#exam'), shortUrl],
    ['Practise question by question', 'Try each question, then open the hint, the approach, the full solution and the trap. Works on a phone.', pdfLink(slug, path, 'next-practice', '#practice'), shortUrl],
    ['More UGEE papers', 'Other memory-based UGEE papers with answers and full solutions, each in the exam screen, in practice mode and as a PDF.', pdfLink(slug, '/pyq', 'next-hub'), 'aceiiit.in/pyq'],
    ['UGEE mock tests', 'Full SUPR + REAP mocks on the AceIIIT mock portal, with rank, percentile and detailed analysis. 2 full mocks are free when you sign up.', pdfLink(slug, '/guides/ugee-mock-test', 'next-mocks'), 'aceiiit.in/guides/ugee-mock-test'],
    ['UGEE guides', 'Free guides to the exam pattern, the syllabus, cut-offs and how to prepare.', pdfLink(slug, '/guides', 'next-guides'), 'aceiiit.in/guides'],
  ];
  const guideLinks: Array<[string, string]> = [
    ['Exam pattern', '/guides/ugee-exam-pattern'],
    ['Syllabus', '/guides/ugee-syllabus'],
    ['How to use previous year papers', '/guides/ugee-previous-year-papers'],
    ['Mock series plans', '/?course=mock#packages'],
  ];
  const after =
    '<section class="pb-sheet pb-next pb-newpage" aria-labelledby="pb-next">' +
    band('Next steps', 'What to do next', '', 'pb-next') +
    '<ol class="pb-next-list">' +
    next.map(([t, d, href, shown]) => '<li><a class="pb-next-title" href="' + esc(href) + '">' + t + ' &rarr;</a><p>' + d + '</p><p class="pb-url">' + shown + '</p></li>').join('') +
    '</ol>' +
    '<p class="pb-more">Also useful: ' +
    guideLinks
      .map(([t, to]) => {
        const [pathPart, hash] = to.split('#');
        return '<a href="' + esc(pdfLink(slug, pathPart, 'next-' + t.toLowerCase().replace(/[^a-z]+/g, '-'), hash ? '#' + hash : '')) + '">' + t + '</a>';
      })
      .join(' · ') + '</p>' +
    '<div class="pb-next-foot"><div class="pb-qr" data-qr="' + esc(pdfLink(slug, path, 'qr-back')) + '" role="img" aria-label="QR code for ' + shortUrl + '"></div>' +
    '<div><p><strong>Scan to open this paper online</strong>, or go to <a href="' + link('back-url') + '">' + shortUrl + '</a>.</p>' +
    '<p>Spotted an error or have a question? Email <a href="mailto:support@aceiiit.in?subject=' + esc(encodeURIComponent('PYQ PDF: ' + slug)) + '">support@aceiiit.in</a> with the question number.</p></div></div>' +
    '<p class="pb-disclaimer">' + esc(DISCLAIMER) + '</p>' +
    '</section>';

  // Running header from page 2 and "Page X of Y" sit in the page margin (@page margin boxes,
  // Chrome and Edge). The footer link is a fixed element: Chrome repeats it on every page, and
  // main's cloned bottom padding keeps the text clear of it (css/pyq-print.css).
  const pageCss =
    '@page{@top-left{content:' + cssString(p.title) + '}}@page :first{@top-left{content:none}}';

  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '<title>' + esc(p.title) + ' (PDF booklet) | AceIIIT</title>' +
    '<meta name="robots" content="noindex, follow"><link rel="canonical" href="' + esc(url) + '">' +
    '<link rel="icon" type="image/svg+xml" href="/assets/favicon-round.svg">' +
    '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
    '<link href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Manrope:wght@400;600;700;800&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">' +
    KATEX_CSS + '<link href="/css/pyq-print.css" rel="stylesheet"><style>' + pageCss + '</style></head><body class="pb-body">' +
    '<header class="pb-bar"><div class="pb-bar-in">' +
    '<a class="pb-bar-back" href="' + esc(path) + '"><span aria-hidden="true">&larr;</span> Back to the paper</a>' +
    '<div class="pb-bar-main"><button type="button" class="pb-btn" data-pyq-print>Save as PDF / Print</button>' +
    '<p class="pb-bar-help" data-pyq-print-help>Press Save as PDF / Print, then choose Save as PDF as the destination.</p>' +
    '<div class="pb-inapp" data-pyq-inapp hidden><p><strong>Open this page in Chrome or Safari to save the PDF.</strong> Printing does not work inside this app.</p>' +
    '<div class="pb-copy"><input type="text" readonly value="' + esc(url + '/print') + '" aria-label="Link to this page" data-pyq-link>' +
    '<button type="button" class="pb-btn" data-pyq-copy>Copy link</button></div></div></div></div></header>' +
    '<div class="pb-foot"><a href="' + link('footer') + '">AceIIIT · ' + shortUrl + '</a><span>Not an official IIIT Hyderabad paper</span></div>' +
    '<main class="pyq-print pb-doc">' + cover + sections + omr + key + solutions + after + '</main>' +
    // No inline script (CSP script-src 'self'): QR codes, the print button and ?print=1 live in print.js.
    '<script src="/js/vendor/qrcode.js" defer></script><script src="/js/pyq/print.js" defer></script>' +
    '</body></html>'
  );
}

// ---------------------------------------------------------------------- misc

export function renderStatusPage(status: 404 | 410, signup: string): string {
  const gone = status === 410;
  const main =
    '<main class="page-main pg-article-page pyq-page"><div class="page-container wide"><header class="pg-hero pg-hero--article"><div class="pg-hero-text">' +
    crumbs([['Home', '/'], ['PYQ Practice', '/pyq'], [gone ? 'Paper removed' : 'Not found', null]]) +
    '<h1>' + (gone ? 'This paper has been <em>removed</em>' : 'Paper <em>not found</em>') + '</h1>' +
    '<p class="pg-hero-sub">See the <a href="/pyq">papers that are available</a>, or take a free full mock.</p>' +
    '</div></header>' + finalCta(signup, 'not-found') + '</div></main>';
  return page({ title: (gone ? 'Paper removed' : 'Paper not found') + ' | AceIIIT', description: 'This UGEE practice paper is not available.', path: '/pyq', robots: 'noindex, follow' }, main);
}

export function renderSitemap(papers: Array<{ slug: string; updatedAt: Date; listed: boolean }>): string {
  const urls = [{ loc: SITE + '/pyq', lastmod: papers.reduce((m, p) => (p.updatedAt > m ? p.updatedAt : m), new Date(0)) }]
    .filter(() => papers.some((p) => p.listed))
    .concat(papers.map((p) => ({ loc: SITE + '/pyq/' + p.slug, lastmod: p.updatedAt })));
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => '  <url><loc>' + esc(u.loc) + '</loc><lastmod>' + isoDate(u.lastmod) + '</lastmod></url>').join('\n') +
    '\n</urlset>\n'
  );
}

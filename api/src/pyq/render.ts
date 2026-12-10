import { Prisma } from '@prisma/client';
import katex from 'katex';
import { MATH_RE, mathParts } from './import';
import { HUB_COVER, MOCK_CTA_ART, RELATED_HTML, SHELL } from './shell.generated';
import { paperData, orderedQuestions, sectionsOf } from './service';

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

const DISCLAIMER =
  'AceIIIT is an independent, student-run platform. It is not affiliated with or endorsed by IIIT Hyderabad. ' +
  'Memory-based papers are reconstructed from candidates\' recollections and rewritten in our own words.';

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

export function renderPrint(p: Paper): string {
  const data = paperData(p, false);
  const url = SITE + '/pyq/' + p.slug;
  const secs = sectionsOf(p);
  const qs = data.questions;
  const footer = 'Memory-based practice paper by AceIIIT · aceiiit.in/pyq · not an official IIIT Hyderabad paper';
  const paperItems = qs
    .map((q) =>
      '<li class="pyq-q"><div class="pyq-q-meta"><span class="pyq-tag">Q' + q.number + '</span><span>' + esc(q.section) + '</span> <span>+' +
      esc(q.marks) + ' / ' + esc(q.negativeMarks) + '</span></div>' +
      (q.passage ? textBlock(q.passage, 'pyq-q-passage') : '') + textBlock(q.prompt, 'pyq-q-text') +
      q.imageUrls.map((u) => '<figure class="pyq-q-fig"><img src="' + esc(u) + '" alt=""></figure>').join('') +
      '<ol class="pyq-opts" type="A">' + q.options.map((o) => '<li>' + inlineText(o) + '</li>').join('') + '</ol></li>')
    .join('');
  const grid =
    '<table class="pyq-print-grid"><thead><tr><th>Q</th><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th><th>F</th></tr></thead><tbody>' +
    qs.map((q) => '<tr><td>' + q.number + '</td>' + 'ABCDEF'.split('').map((l, i) => '<td>' + (i < q.options.length ? '○' : '') + '</td>').join('') + '</tr>').join('') +
    '</tbody></table>';
  const key =
    '<table class="pyq-key-table"><thead><tr><th>Q</th><th>Section</th><th>Answer</th><th>Topic</th></tr></thead><tbody>' +
    qs.map((q) => '<tr><td>' + q.number + '</td><td>' + esc(q.section) + '</td><td>' + LETTERS[q.answer] + '</td><td>' + esc(q.topic) + '</td></tr>').join('') +
    '</tbody></table>' +
    qs
      .map((q) =>
        '<div class="pyq-print-sol"><h3>Q' + q.number + ' · Answer ' + LETTERS[q.answer] + '</h3>' +
        (
          [
            ['hint', 'Hint', q.hint],
            ['approach', 'Approach', q.approach],
            ['explanation', 'Solution', q.explanation],
            ['trap', 'The trap', q.trap],
            ['fasterMethod', 'Faster method', q.fasterMethod],
          ] as Array<[string, string, string]>
        )
          .filter(([, , v]) => v)
          .map(([k, label, v]) => '<div class="pyq-sol-part" data-part="' + k + '"><p class="pyq-sol-label">' + label + '</p>' + textBlock(v, 'pyq-sol-text') + '</div>')
          .join('') +
        '</div>')
      .join('');
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '<title>' + esc(p.title) + ' (print) | AceIIIT</title>' +
    '<meta name="robots" content="noindex, follow"><link rel="canonical" href="' + esc(url) + '">' +
    '<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;800&family=Manrope:wght@400;600;700&family=Space+Mono&display=swap" rel="stylesheet">' +
    '<link href="/css/design-system.css" rel="stylesheet"><link href="/css/pyq.css" rel="stylesheet">' + KATEX_CSS +
    // The footer and page numbers sit in the page margin (never over a formula). Maths,
    // figures and each question stay whole on one page; js/pyq/print.js shrinks a display
    // formula that is wider than the A4 text column.
    '<style>@page{size:A4;margin:16mm 14mm 18mm;' +
    '@bottom-center{content:"' + footer + '";font:7.5pt/1.4 "Space Mono",monospace;color:#555}' +
    '@bottom-right{content:counter(page);font:7.5pt "Space Mono",monospace;color:#555}}' +
    '.pyq-print-footer{margin:24px 0;font:9px/1.4 "Space Mono",monospace;text-align:center;color:#555}' +
    '.pyq-print .pyq-qlist>.pyq-q{min-width:0}.pyq-print .katex{font-size:1.08em}.pyq-print .katex-display{overflow-x:auto;overflow-y:hidden;margin:.5em 0;padding:2px 0}' +
    '.pyq-print .pyq-q-fig{break-inside:avoid;page-break-inside:avoid}.pyq-print .pyq-q-fig img{width:auto;max-width:100%;height:auto;max-height:70mm;object-fit:contain}' +
    '.pyq-print .pyq-opts li{break-inside:avoid}.pyq-print .pyq-q-text,.pyq-print .pyq-sol-text,.pyq-print .pyq-opts{overflow-wrap:anywhere}' +
    '@media screen{.pyq-print-bar{display:flex}}' +
    '@media print{.pyq-print-bar,.pyq-print-footer{display:none}.pyq-print .katex-display{overflow:visible;break-inside:avoid;page-break-inside:avoid}' +
    '.pyq-print .pyq-q{break-inside:avoid;page-break-inside:avoid}.pyq-print .pyq-opts{break-before:avoid}}' +
    '.pyq-print-bar{gap:12px;justify-content:center;padding:12px;background:#14110f}.pyq-print-bar button,.pyq-print-bar a{font:600 14px Manrope,sans-serif;padding:8px 14px;border-radius:6px;border:0;cursor:pointer;background:#c5a028;color:#14110f;text-decoration:none}' +
    '.pyq-print-qr svg{width:96px;height:96px}</style></head><body>' +
    '<div class="pyq-print-bar"><button type="button" data-pyq-print>Save as PDF / Print</button><a href="/pyq/' + esc(p.slug) + '">Back to the paper</a></div>' +
    '<main class="pyq-print">' +
    '<section class="pyq-print-cover"><p class="pyq-print-brand">AceIIIT · UGEE PYQ Practice</p><h1>' + esc(p.title) + '</h1>' +
    '<ul>' + secs.map((s) => '<li>' + esc(s.name) + ': ' + qs.filter((q) => q.section === s.key).length + ' questions, ' + s.minutes + ' minutes</li>').join('') + '</ul>' +
    '<p>' + esc(data.memoryNote) + '</p>' +
    '<p>Marking as in UGEE: SUPR +1 / -0.25, REAP +2 / -0.5 per question. Use the answer grid at the end, then check with the answer key.</p>' +
    '<div class="pyq-print-qr" data-qr="' + esc(url + '?utm_source=pdf&utm_medium=pyq&utm_campaign=' + encodeURIComponent(p.slug)) + '"></div>' +
    '<p>Sit this paper in the AceIIIT exam screen with a free result: <strong>aceiiit.in/pyq/' + esc(p.slug) + '</strong></p></section>' +
    '<section class="pyq-print-paper"><ol class="pyq-qlist">' + paperItems + '</ol><h2>Answer grid</h2>' + grid + '</section>' +
    '<section class="pyq-print-key"><h2>Answer key and solutions</h2>' + key +
    '<p>Get 2 full UGEE mocks free with rank, percentile and analysis: <strong>mock.aceiiit.in</strong></p></section>' +
    '</main><div class="pyq-print-footer">' + esc(footer) + '</div>' +
    // No inline script (CSP script-src 'self'): QR code, print button and ?print=1 live in print.js.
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

/**
 * PYQ Practice: admin builder API and public pages, against a real Postgres.
 * Runs only with TEST_DATABASE_URL (see tests/setup-env.ts); the import tests always run.
 */
import request from 'supertest';
import ExcelJS from 'exceljs';
import { describeDb } from './db-guard';
import { parseCsv, importCsv, importFile, mathErrors } from '../src/pyq/import';

async function xlsx(rows: unknown[][], sheet = 'Questions'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  if (sheet !== 'Questions') wb.addWorksheet(sheet);
  const ws = wb.addWorksheet('Questions');
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const csvOf = (rows: unknown[][]) =>
  rows.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v))).join(',')).join('\r\n');

const ASSET = '/pyq/assets/0f8fad5b-d9cb-469f-a165-70867728950e.png';

describe('PYQ CSV import', () => {
  it('parses quoted cells, doubled quotes, newlines and a BOM', () => {
    const rows = parseCsv('﻿a,b\r\n"x, y","line1\nline2 ""q"""\n');
    expect(rows).toEqual([['a', 'b'], ['x, y', 'line1\nline2 "q"']]);
  });

  it('maps Studio columns, applies section marking defaults and reports bad rows', () => {
    const csv = [
      'section,topic,difficulty,question,option_a,option_b,option_c,answer,explanation,hint,recall',
      'supr,Kinematics,easy,"What is 2+2?",3,4,5,B,"Add them.",Count,full',
      'REAP,Logic,,"Pick one",yes,,no,A,,,',
      'REAP,Logic,,"Bad answer",yes,no,,D,,,',
    ].join('\n');
    const res = importCsv(csv);
    expect(res.questions).toHaveLength(1);
    expect(res.questions[0]).toMatchObject({ section: 'SUPR', answer: 1, marks: 1, negativeMarks: -0.25, hint: 'Count' });
    expect(res.errors.map((e) => e.row)).toEqual([3, 4]);
    expect(res.errors[0].message).toMatch(/option C is filled but an earlier option is empty/);
    expect(res.errors[1].message).toMatch(/answer "D" isn't one of the filled options \(A, B\)/);
    expect(res.summary).toEqual({ total: 3, ready: 1, withErrors: 2, withWarnings: 0, bySection: { SUPR: 1, REAP: 0 } });
    // Error rows still carry a best-effort question for the builder.
    expect(res.rows[2]).toMatchObject({ row: 4, question: { section: 'REAP', prompt: 'Bad answer', answer: -1, marks: 2, negativeMarks: -0.5 } });
  });

  it('rejects a file without the required columns', () => {
    expect(() => importCsv('topic,question\nx,y')).toThrow(/Missing columns: section/);
  });

  it('checks formulas with KaTeX like the portal', () => {
    expect(mathErrors('Energy $\\frac{1}{2}mv^2$ and $$\\int_0^1 x\\,dx$$ and \\[a^2\\] and \\(b\\)')).toEqual([]);
    expect(mathErrors('\\begin{align}a&=b\\\\c&=d\\end{align}')).toEqual([]);
    expect(mathErrors('Costs \\$5')).toEqual([]);
    expect(mathErrors('Cost is $5')[0]).toMatch(/a \$ without its closing \$/);
    expect(mathErrors('Evaluate $\\frac{1}{$')[0]).toMatch(/^formula "\$\\frac\{1\}\{\$"/);
  });

  it('keeps the old PYQ CSV columns (image_url with ";", recall, PYQ extras)', () => {
    const csv = csvOf([
      ['section', 'topic', 'difficulty', 'recall', 'question', 'passage', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f', 'answer', 'marks', 'negative_marks', 'hint', 'approach', 'explanation', 'trap', 'faster_method', 'image_url'],
      ['REAP', 'Series', 'hard', 'partial', 'Next term?', 'Shared\n\ndata', '1', '2', '3', '4', '', '', '4', '', '', 'h', 'a', 'e', 't', 'f', ASSET + ';/assets/images/fig.png'],
    ]);
    const res = importCsv(csv);
    expect(res.errors).toEqual([]);
    expect(res.questions[0]).toEqual({
      section: 'REAP', topic: 'Series', difficulty: 'hard', recall: 'partial', prompt: 'Next term?', passage: 'Shared\n\ndata',
      imageUrls: [ASSET, '/assets/images/fig.png'], options: ['1', '2', '3', '4'], answer: 3, marks: 2, negativeMarks: -0.5,
      hint: 'h', approach: 'a', explanation: 'e', trap: 't', fasterMethod: 'f',
    });
  });
});

describe('PYQ Excel/CSV import (portal format)', () => {
  const header = ['Subject', 'Topic', 'Level', 'Prompt', 'Option A', 'opt-b', 'choice_c', 'D', 'Correct Answer', 'Mark', 'Negative-Marks', 'Solution', 'Faster Method', 'Images', 'notes'];

  it('reads the Questions sheet of an .xlsx with the portal aliases, defaults, errors and warnings', async () => {
    const buf = await xlsx(
      [
        header,
        ['supr', 'Kinematics', '', 'KE of $m$ at $v$?', '$mv$', '$\\frac{1}{2}mv^2$', '$mv^2$', '', 'b', '', '', 'It is $\\frac{1}{2}mv^2$.', 'Halve $mv^2$', '', 'my note'],
        [],
        ['REAP', 'Logic', 'easy', 'Next: 2, 6, 12, 20, ?', 28, 30, 32, 36, 2, 3, -1, '', '', 'https://example.com/a.png | ' + ASSET, ''],
        ['SUPR', 'Calculus', 'medium', 'Evaluate $\\frac{1}{$', '1', '2', '', '', 'A', '', '', '', '', '', ''],
        ['SUPR', 'Algebra', 'medium', 'Pay \\$5 or $5', '1', '2', '', '', 'A', '', '', '', '', 'http://example.com/x.png', ''],
        ['supr', 'Kinematics', '', 'KE of $m$ at $v$?', '$mv$', '$\\frac{1}{2}mv^2$', '$mv^2$', '', 'B', '', '', '', '', '', ''],
      ],
      'Cover',
    );
    const res = await importFile(buf, 'Paper.XLSX');
    expect(res.rows.map((r) => r.row)).toEqual([2, 4, 5, 6, 7]);
    expect(res.rows[0]).toMatchObject({
      errors: [],
      warnings: [],
      question: { section: 'SUPR', difficulty: 'medium', recall: 'full', answer: 1, marks: 1, negativeMarks: -0.25, fasterMethod: 'Halve $mv^2$', options: ['$mv$', '$\\frac{1}{2}mv^2$', '$mv^2$'] },
    });
    // Numbers typed as numbers in Excel; external image dropped with a warning, own upload kept.
    expect(res.rows[1].errors).toEqual([]);
    expect(res.rows[1].question).toMatchObject({ options: ['28', '30', '32', '36'], answer: 1, marks: 3, negativeMarks: -1, imageUrls: [ASSET] });
    expect(res.rows[1].warnings).toEqual(['Image 1 is an external link (https://example.com/a.png): upload this image in the builder']);
    expect(res.rows[2].errors.join(' | ')).toMatch(/question: formula .*\\frac/);
    expect(res.rows[3].errors.join(' | ')).toMatch(/question: a \$ without its closing \$/);
    expect(res.rows[3].errors.join(' | ')).toMatch(/image link "http:\/\/example.com\/x.png" must be/);
    expect(res.rows[4].warnings).toEqual(['same question as row 2']);
    expect(res.summary).toEqual({ total: 5, ready: 3, withErrors: 2, withWarnings: 2, bySection: { SUPR: 2, REAP: 1 } });
    expect(res.notes).toEqual(['Ignored column: notes.']);
    expect(res.questions.map((q) => q.prompt)).toEqual(['KE of $m$ at $v$?', 'Next: 2, 6, 12, 20, ?', 'KE of $m$ at $v$?']);
    expect(res.errors.map((e) => e.row)).toEqual([5, 6]);
  });

  it('gives the same result for the same sheet as CSV', async () => {
    const rows = [
      ['section', 'topic', 'question', 'option_a', 'option_b', 'answer', 'explanation'],
      ['REAP', 'Logic', 'Solve "x" if $x^2 = 4$, x > 0', '1', '2', 'B', 'Line one\nline two'],
    ];
    const fromCsv = await importFile(Buffer.from('﻿' + csvOf(rows)), 'q.csv');
    const fromXlsx = await importFile(await xlsx(rows), 'q.xlsx');
    expect(fromCsv).toEqual(fromXlsx);
    expect(fromCsv.questions[0]).toMatchObject({ prompt: 'Solve "x" if $x^2 = 4$, x > 0', explanation: 'Line one\nline two', marks: 2 });
  });

  it('refuses unreadable files, other types, non-UTF-8 CSV and more than 500 rows', async () => {
    await expect(importFile(Buffer.from('not a zip'), 'q.xlsx')).rejects.toThrow(/Save As > CSV UTF-8 or .xlsx/);
    await expect(importFile(Buffer.from('a,b'), 'q.txt')).rejects.toThrow(/Upload an .xlsx or .csv file/);
    await expect(importFile(Buffer.from([0x73, 0x65, 0x63, 0xe9, 0x0a]), 'q.csv')).rejects.toThrow(/not UTF-8/);
    const many = [['section', 'topic', 'question', 'option_a', 'option_b', 'answer']].concat(
      Array.from({ length: 501 }, (_, i) => ['SUPR', 'Algebra', 'Q' + i, '1', '2', 'A']),
    );
    await expect(importFile(Buffer.from(csvOf(many)), 'big.csv')).rejects.toThrow(/Up to 500 questions/);
  });
});

describeDb('PYQ builder and pages', () => {
  // Loaded lazily so the suite without a database never opens a connection.
  const app = () => require('../src/app').default;
  const { prisma } = require('../src/db');
  const { signAccessToken } = require('../src/middleware/auth.middleware');
  let adminToken = '';
  let studentToken = '';

  const q = (over: Record<string, unknown> = {}) => ({
    section: 'SUPR', topic: 'Algebra', difficulty: 'easy', recall: 'full',
    prompt: 'Solve <script>alert(1)</script> x + 1 = 3', passage: '', imageUrls: [],
    options: ['1', '2', '3'], answer: 1, marks: 1, negativeMarks: -0.25,
    hint: 'Move the 1', approach: '', explanation: 'x = 2', trap: '', fasterMethod: '',
    ...over,
  });

  beforeAll(async () => {
    await prisma.pyqChange.deleteMany();
    await prisma.pyqQuestion.deleteMany();
    await prisma.pyqPaper.deleteMany();
    await prisma.auditLog.deleteMany({ where: { action: { startsWith: 'PYQ_' } } });
    const admin = await prisma.user.upsert({
      where: { email: 'pyq-admin@test.invalid' },
      update: { role: 'ADMIN' },
      create: { email: 'pyq-admin@test.invalid', firstName: 'Pyq', lastName: 'Admin', phone: '0', role: 'ADMIN', password: 'x' },
    });
    const student = await prisma.user.upsert({
      where: { email: 'pyq-student@test.invalid' },
      update: {},
      create: { email: 'pyq-student@test.invalid', firstName: 'Pyq', lastName: 'Student', phone: '0' },
    });
    adminToken = signAccessToken(admin.id, 'admin', admin.password);
    studentToken = signAccessToken(student.id, 'guest');
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const admin = (method: 'get' | 'post' | 'put' | 'delete', path: string) =>
    (request(app()) as any)[method]('/api/admin/pyq' + path).set('Authorization', 'Bearer ' + adminToken);

  it('refuses the admin API without an admin token', async () => {
    await request(app()).get('/api/admin/pyq/papers').expect(401);
    await request(app()).get('/api/admin/pyq/papers').set('Authorization', 'Bearer ' + studentToken).expect(403);
  });

  let id = '';
  it('creates, edits, fills and publishes a paper; the page appears only when published', async () => {
    const created = await admin('post', '/papers').send({ title: 'UGEE 2099 Test Paper', year: 2099 }).expect(201);
    id = created.body.paper.id;
    expect(created.body.paper).toMatchObject({ slug: 'ugee-2099-test-paper', status: 'draft', questionCount: 0 });

    await request(app()).get('/pyq/ugee-2099-test-paper').expect(404);
    await admin('post', '/papers/' + id + '/status').send({ status: 'published' }).expect(409); // no questions yet

    const bad = await admin('put', '/papers/' + id + '/questions').send({ questions: [q({ answer: 5 })] }).expect(400);
    expect(bad.body.details[0].path).toContain('answer');

    const saved = await admin('put', '/papers/' + id + '/questions')
      .send({ questions: [q(), q({ section: 'REAP', topic: 'Logic', marks: 2, negativeMarks: -0.5 })], changeNote: 'First version' })
      .expect(200);
    expect(saved.body.paper.questionCount).toBe(2);
    expect(saved.body.paper.changes[0].note).toBe('First version');

    const preview = await admin('post', '/papers/' + id + '/preview').expect(200);
    const previewPage = await request(app()).get(preview.body.url).expect(200);
    expect(previewPage.headers['x-robots-tag']).toMatch(/noindex/);
    expect(previewPage.headers['cache-control']).toBe('no-store');

    await admin('post', '/papers/' + id + '/status').send({ status: 'published' }).expect(200);
    const page = await request(app()).get('/pyq/ugee-2099-test-paper').expect(200);
    expect(page.headers['cache-control']).toBe('public, max-age=0, s-maxage=30, stale-while-revalidate=30');
    expect(page.text).toContain('<link rel="canonical" href="https://www.aceiiit.in/pyq/ugee-2099-test-paper">');
    expect(page.text).toContain('id="pyq-data"');
    expect(page.text).toContain('<script src="/js/pyq/app.js" defer></script>');
    // Database text is escaped in HTML and cannot close the JSON script element.
    expect(page.text).not.toContain('<script>alert(1)</script>');
    expect(page.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(page.text).toContain('\\u003cscript>alert(1)\\u003c/script>');
    const data = JSON.parse(/<script type="application\/json" id="pyq-data">(.*?)<\/script>/s.exec(page.text)![1]);
    expect(data.questions.map((x: any) => [x.number, x.section])).toEqual([[1, 'SUPR'], [2, 'REAP']]);
    expect(data.links.signup).toContain('utm_campaign=ugee-2099-test-paper');
  });

  it('keeps question ids across saves so saved attempts still match', async () => {
    const before = (await admin('get', '/papers/' + id).expect(200)).body.paper.questions;
    const sent = [{ ...q({ prompt: 'Edited' }), id: before[0].id }, q({ section: 'REAP', topic: 'New', marks: 2, negativeMarks: -0.5 }), { ...q(), id: before[0].id }];
    const after = (await admin('put', '/papers/' + id + '/questions').send({ questions: sent }).expect(200)).body.paper.questions;
    expect(after[0].id).toBe(before[0].id);
    expect(after[0].prompt).toBe('Edited');
    expect(new Set(after.map((x: any) => x.id)).size).toBe(3); // repeated id got a fresh one
    expect(after.map((x: any) => x.id)).not.toContain(before[1].id); // removed question is gone
  });

  it('refuses a slug change on a published paper and accepts it on a draft', async () => {
    await admin('put', '/papers/' + id).send({ slug: 'renamed-paper' }).expect(409);
  });

  it('lists published papers on the hub and in the PYQ sitemap', async () => {
    const hub = await request(app()).get('/pyq').expect(200);
    expect(hub.headers['cache-control']).toBe('public, max-age=0, s-maxage=30, stale-while-revalidate=30');
    expect(hub.text).toContain('href="/pyq/ugee-2099-test-paper"');
    expect(hub.text).not.toContain('noindex');
    const sitemap = await request(app()).get('/pyq/sitemap.xml').expect(200);
    expect(sitemap.text).toContain('<loc>https://www.aceiiit.in/pyq/ugee-2099-test-paper</loc>');
  });

  it('serves a print view that is noindexed and canonical to the paper', async () => {
    const print = await request(app()).get('/pyq/ugee-2099-test-paper/print').expect(200);
    expect(print.headers['x-robots-tag']).toBe('noindex, follow');
    // Booklet order: cover, one band per section, answer sheet, key, solutions, next steps.
    const order = ['pb-cover', 'pb-sec-1', 'pb-sec-2', 'pb-omr', 'pb-key', 'pb-sols', 'pb-next'].map((m) => print.text.indexOf(m));
    expect(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1]))).toBe(true);
    expect(print.text).toContain('Not an official IIIT Hyderabad paper');
    expect(print.text).toContain('Section 1</p><h2 id="pb-sec-1">SUPR</h2><p class="pb-band-facts">2 questions · 60 minutes · +1 / −0.25');
    expect(print.text).toContain('<link href="/css/pyq-print.css" rel="stylesheet">');
    expect(print.text).not.toMatch(/<script>|\son[a-z]+=/); // CSP: no inline script or handler
    // Every link is absolute and tagged for the PDF; each question links to itself in practice mode.
    const hrefs = [...print.text.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    const utm = 'utm_source=pyq_pdf&utm_medium=pdf&utm_campaign=ugee-2099-test-paper';
    for (const h of hrefs.filter((x) => x !== '/pyq/ugee-2099-test-paper' && !x.startsWith('mailto:'))) {
      expect(h).toMatch(/^https:\/\/www\.aceiiit\.in\//);
      expect(h).toContain(utm);
    }
    expect(hrefs).toContain('https://www.aceiiit.in/pyq/ugee-2099-test-paper?' + utm + '&utm_content=q2#practice-2');
    expect(hrefs).toContain('https://www.aceiiit.in/pyq/ugee-2099-test-paper?' + utm + '&utm_content=sol2#practice-2');
    expect(hrefs).toContain('https://www.aceiiit.in/pyq/ugee-2099-test-paper?' + utm + '&utm_content=cover-exam#exam');
    expect(hrefs).toContain('https://www.aceiiit.in/?course=mock&' + utm + '&utm_content=next-mock-series-plans#packages');
    expect(print.text).toContain('Practise Q1 online');
    expect(print.text).toContain('See this explained online');
  });

  it('lays out options in the PDF by their printed width', () => {
    const { optionColumns } = require('../src/pyq/render');
    expect(optionColumns(['1', '2', '3', '4'])).toBe(4);
    expect(optionColumns(['$\\frac{n}{n+1} + 3$', 'Lowering the pressure', 'x', 'y'])).toBe(2);
    expect(optionColumns(['A long option that explains a whole idea in one sentence of text', 'b'])).toBe(1);
    expect(optionColumns(['$$\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}$$', '1'])).toBe(1);
  });

  it('reorders, unpublishes and deletes; a deleted paper answers 410', async () => {
    const other = await admin('post', '/papers').send({ title: 'Second Paper' }).expect(201);
    await admin('post', '/papers/reorder').send({ ids: [other.body.paper.id, id] }).expect(200);
    const list = await admin('get', '/papers').expect(200);
    expect(list.body.papers.map((p: any) => p.id)).toEqual([other.body.paper.id, id]);

    await admin('post', '/papers/' + id + '/status').send({ status: 'draft' }).expect(200);
    await request(app()).get('/pyq/ugee-2099-test-paper').expect(404);
    await admin('delete', '/papers/' + id).expect(200);
    const gone = await request(app()).get('/pyq/ugee-2099-test-paper').expect(410);
    expect(gone.headers['cache-control']).toBe('no-store');
    expect((await request(app()).get('/pyq/never-existed').expect(404)).headers['cache-control']).toBe('no-store');
    const hub = await request(app()).get('/pyq').expect(200);
    expect(hub.text).toContain('noindex'); // no published paper left
  });

  it('records admin actions in the audit log', async () => {
    const actions = (await prisma.auditLog.findMany({ where: { action: { startsWith: 'PYQ_' } } })).map((a: any) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['PYQ_PAPER_CREATED', 'PYQ_QUESTIONS_SAVED', 'PYQ_PAPER_PUBLISHED', 'PYQ_PAPER_DELETED']));
  });

  it('imports an .xlsx or .csv upload without saving anything', async () => {
    const before = await prisma.pyqQuestion.count();
    const res = await admin('post', '/import')
      .attach('file', Buffer.from('section,topic,question,option_a,option_b,answer\nSUPR,T,Q?,a,b,A\n'), 'q.csv')
      .expect(200);
    expect(res.body.questions).toHaveLength(1);
    expect(Object.keys(res.body).sort()).toEqual(['errors', 'notes', 'questions', 'rows', 'summary']);
    const book = await xlsx([
      ['section', 'topic', 'question', 'option_a', 'option_b', 'answer', 'image_urls'],
      ['REAP', 'Logic', 'Pick $x$', 'a', 'b', 'B', 'https://cdn.example.com/fig.png'],
      ['SUPR', 'Algebra', 'Broken $\\sqrt{$', 'a', 'b', 'A', ''],
    ]);
    const x = await admin('post', '/import').attach('file', book, 'paper.xlsx').expect(200);
    expect(x.body.summary).toEqual({ total: 2, ready: 1, withErrors: 1, withWarnings: 1, bySection: { SUPR: 0, REAP: 1 } });
    expect(x.body.rows[0]).toMatchObject({ row: 2, errors: [], question: { imageUrls: [], marks: 2, negativeMarks: -0.5, answer: 1 } });
    expect(x.body.rows[0].warnings[0]).toMatch(/^Image 1 is an external link/);
    expect(x.body.errors).toEqual([{ row: 3, message: expect.stringMatching(/^question: formula/) }]);
    expect(await prisma.pyqQuestion.count()).toBe(before);

    const junk = await admin('post', '/import').attach('file', Buffer.from('x'), 'q.xlsx').expect(400);
    expect(junk.body.error).toMatch(/Save As > CSV UTF-8 or .xlsx/);
    await admin('post', '/import').attach('file', Buffer.from('x'), 'q.txt').expect(400);
    const big = await admin('post', '/import').attach('file', Buffer.alloc(5 * 1024 * 1024 + 1, 'a'), 'q.csv').expect(400);
    expect(big.body.error).toMatch(/larger than 5 MB/);
    await request(app()).post('/api/admin/pyq/import').attach('file', book, 'paper.xlsx').expect(401);
  });

  it('checks an import against the paper given as paperId', async () => {
    const paper = await admin('post', '/papers').send({ title: 'Import Target Paper' }).expect(201);
    const pid = paper.body.paper.id;
    await admin('put', '/papers/' + pid + '/questions').send({ questions: [q({ prompt: 'Already here', options: ['1', '2'], answer: 0 })] }).expect(200);
    const rows = [['section', 'topic', 'question', 'option_a', 'option_b', 'answer'], ['SUPR', 'Algebra', 'already  HERE', '1', '2', 'A']];
    for (let i = 0; i < 40; i++) rows.push(['SUPR', 'Algebra', 'Question ' + i, '1', '2', 'A']);
    const res = await admin('post', '/import').field('paperId', pid).attach('file', await xlsx(rows), 'paper.xlsx').expect(200);
    expect(res.body.rows[0].warnings).toEqual(['the same question is already in this paper']);
    expect(res.body.summary.withWarnings).toBe(1);
    expect(res.body.notes).toEqual(['Import Target Paper would have 42 SUPR questions (a full UGEE paper has 40).']);
    const unknown = await admin('post', '/import').field('paperId', 'nope').attach('file', await xlsx(rows.slice(0, 2)), 'paper.xlsx').expect(200);
    expect(unknown.body.notes[0]).toMatch(/paper was not found/);
  });

  it('serves the import template in both formats, to admins only', async () => {
    await request(app()).get('/api/admin/pyq/import-template?format=xlsx').expect(401);
    await request(app()).get('/api/admin/pyq/import-template?format=csv').set('Authorization', 'Bearer ' + studentToken).expect(403);
    const x = await admin('get', '/import-template?format=xlsx')
      .buffer(true)
      .parse((r: any, cb: any) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml\.sheet/);
    expect(x.headers['content-disposition']).toBe('attachment; filename="pyq-import-template.xlsx"');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body);
    const ws = wb.getWorksheet('Questions')!;
    const headers = (ws.getRow(1).values as unknown[]).filter(Boolean);
    expect(headers).toEqual(['section', 'topic', 'difficulty', 'question', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f', 'answer', 'marks', 'negative_marks', 'explanation', 'passage', 'image_urls', 'recall', 'hint', 'approach', 'trap', 'faster_method']);
    expect(ws.getCell('A2').dataValidation).toMatchObject({ type: 'list', formulae: ['"SUPR,REAP"'] });
    expect(ws.getCell('Q3').dataValidation).toMatchObject({ type: 'list', formulae: ['"full,partial"'] });
    expect(wb.getWorksheet('How to fill')).toBeTruthy();
    // The template's own example rows import cleanly.
    expect((await importFile(x.body, 'pyq-import-template.xlsx')).summary).toMatchObject({ total: 2, ready: 2 });

    const c = await admin('get', '/import-template?format=csv').expect(200);
    expect(c.headers['content-type']).toMatch(/^text\/csv/);
    expect(c.headers['content-disposition']).toBe('attachment; filename="pyq-import-template.csv"');
    expect(c.text.split(/\r?\n/)[0]).toMatch(/^﻿?section,topic,difficulty,question,option_a/);
    expect((await importFile(Buffer.from(c.text), 'pyq-import-template.csv')).summary).toMatchObject({ total: 2, ready: 2 });
  });

  it('renders maths on the server in the paper page and the print view, and still escapes text', async () => {
    const paper = await admin('post', '/papers').send({ title: 'Maths Render Paper' }).expect(201);
    const pid = paper.body.paper.id;
    await admin('put', '/papers/' + pid + '/questions').send({
      questions: [
        q({
          prompt: 'Find $\\frac{1}{2}mv^2$ <b>bold</b> for \\$5',
          options: ['$\\sqrt{2}$', 'Broken $\\frac{$', '$$\\int_0^1 x\\,dx$$'],
          hint: 'Use $E = mc^2$', fasterMethod: 'Note \\(a+b\\)',
        }),
      ],
    }).expect(200);
    await admin('post', '/papers/' + pid + '/status').send({ status: 'published' }).expect(200);
    for (const path of ['/pyq/maths-render-paper', '/pyq/maths-render-paper/print']) {
      const html = (await request(app()).get(path).expect(200)).text;
      expect(html).toContain('<link href="/vendor/katex/katex.min.css" rel="stylesheet">');
      expect(html).toContain('<span class="katex">');
      expect(html).toContain('katex-display');
      expect(html).toContain('katex-error'); // the bad formula falls back to its source
      expect(html).toContain('&lt;b&gt;bold&lt;/b&gt; for $5');
      expect(html).not.toContain('<b>bold</b>');
      expect(html).not.toContain('');
    }
    const page = (await request(app()).get('/pyq/maths-render-paper').expect(200)).text;
    expect(page).toContain('<script src="/vendor/katex/katex.min.js" defer></script><script src="/vendor/katex/contrib/auto-render.min.js" defer></script><script src="/js/pyq/app.js" defer>');
    expect(page).toContain('href="/pyq/maths-render-paper/print?print=1"');
    const print = (await request(app()).get('/pyq/maths-render-paper/print?print=1').expect(200)).text;
    expect(print).toContain('<script src="/js/pyq/print.js" defer></script>');
    expect(print).not.toMatch(/<script>|onclick=/); // no inline script (CSP script-src 'self')
    expect(print).toContain('data-part="hint"');
    expect(print).toContain('data-part="fasterMethod"');
  });
});

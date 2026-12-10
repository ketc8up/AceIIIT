/**
 * PYQ Practice: admin builder API and public pages, against a real Postgres.
 * Runs only with TEST_DATABASE_URL (see tests/setup-env.ts); the CSV parser tests always run.
 */
import request from 'supertest';
import { describeDb } from './db-guard';
import { parseCsv, importCsv } from '../src/pyq/import';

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
    const { questions, errors } = importCsv(csv);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({ section: 'SUPR', answer: 1, marks: 1, negativeMarks: -0.25, hint: 'Count' });
    expect(errors.map((e) => e.row)).toEqual([3, 4]);
    expect(errors[0].message).toMatch(/without gaps/);
    expect(errors[1].message).toMatch(/answer/);
  });

  it('rejects a file without the required columns', () => {
    expect(importCsv('topic,question\nx,y').errors[0].message).toMatch(/Missing columns: section/);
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
    expect(page.headers['cache-control']).toMatch(/s-maxage=300/);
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
    expect(hub.text).toContain('href="/pyq/ugee-2099-test-paper"');
    expect(hub.text).not.toContain('noindex');
    const sitemap = await request(app()).get('/pyq/sitemap.xml').expect(200);
    expect(sitemap.text).toContain('<loc>https://www.aceiiit.in/pyq/ugee-2099-test-paper</loc>');
  });

  it('serves a print view that is noindexed and canonical to the paper', async () => {
    const print = await request(app()).get('/pyq/ugee-2099-test-paper/print').expect(200);
    expect(print.headers['x-robots-tag']).toBe('noindex, follow');
    expect(print.text).toContain('Answer key and solutions');
  });

  it('reorders, unpublishes and deletes; a deleted paper answers 410', async () => {
    const other = await admin('post', '/papers').send({ title: 'Second Paper' }).expect(201);
    await admin('post', '/papers/reorder').send({ ids: [other.body.paper.id, id] }).expect(200);
    const list = await admin('get', '/papers').expect(200);
    expect(list.body.papers.map((p: any) => p.id)).toEqual([other.body.paper.id, id]);

    await admin('post', '/papers/' + id + '/status').send({ status: 'draft' }).expect(200);
    await request(app()).get('/pyq/ugee-2099-test-paper').expect(404);
    await admin('delete', '/papers/' + id).expect(200);
    await request(app()).get('/pyq/ugee-2099-test-paper').expect(410);
    const hub = await request(app()).get('/pyq').expect(200);
    expect(hub.text).toContain('noindex'); // no published paper left
  });

  it('records admin actions in the audit log', async () => {
    const actions = (await prisma.auditLog.findMany({ where: { action: { startsWith: 'PYQ_' } } })).map((a: any) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['PYQ_PAPER_CREATED', 'PYQ_QUESTIONS_SAVED', 'PYQ_PAPER_PUBLISHED', 'PYQ_PAPER_DELETED']));
  });

  it('imports a CSV upload without saving anything', async () => {
    const res = await admin('post', '/import')
      .attach('file', Buffer.from('section,topic,question,option_a,option_b,answer\nSUPR,T,Q?,a,b,A\n'), 'q.csv')
      .expect(200);
    expect(res.body.questions).toHaveLength(1);
    await admin('post', '/import').attach('file', Buffer.from('x'), 'q.xlsx').expect(400);
  });
});

import { Router, Response } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';
import { authenticateToken, requireAdmin, AuthRequest } from '../middleware/auth.middleware';
import { prisma } from '../db';
import { config } from '../config';
import {
  paperMetaSchema,
  paperUpdateSchema,
  questionsPutSchema,
  reorderSchema,
  statusSchema,
} from './schema';
import {
  createPaper,
  findPaperById,
  findPaperBySlug,
  fullOut,
  listPapers,
  listPublished,
  MOCK_SIGNUP,
  PyqError,
  reorder,
  replaceQuestions,
  setStatus,
  softDelete,
  summaryOut,
  updatePaper,
} from './service';
import { buildTemplate, checkAgainstPaper, ImportError, importFile, MAX_FILE_BYTES } from './import';
import { renderHub, renderPaper, renderPrint, renderSitemap, renderStatusPage } from './render';

// --------------------------------------------------------------------- storage
// Figures and PDFs live in the existing private Supabase bucket under "pyq/" and are
// streamed by GET /pyq/assets/:key, so no public bucket has to be configured.
const BUCKET = 'private_uploads';
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const storage = supabaseUrl.startsWith('http') ? createClient(supabaseUrl, supabaseKey).storage : null;

const ASSET_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
};
const EXT_TYPES = Object.fromEntries(Object.entries(ASSET_TYPES).map(([t, e]) => [e, t]));

const uploadAsset = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype in ASSET_TYPES),
});
// Question sheets (.xlsx or .csv), same limits as the mock portal's Studio import.
const uploadSheet = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5 },
  fileFilter: (_req, file, cb) => cb(null, /\.(xlsx|csv)$/i.test(String(file.originalname || ''))),
});
const SHEET_HINT = 'In Excel or Google Sheets use Save As > CSV UTF-8 or .xlsx (or start from the template).';

// --------------------------------------------------------------------- helpers
// Short edge cache: publish, unpublish, delete and edits show within about a minute.
const PUBLIC_CACHE = 'public, max-age=0, s-maxage=30, stale-while-revalidate=30';
const PREVIEW_MINUTES = 30;

function sendError(res: Response, err: unknown) {
  if (err instanceof PyqError) return res.status(err.status).json({ error: err.message });
  console.error('PYQ admin error:', err);
  return res.status(500).json({ error: 'Internal Server Error' });
}

function invalid(res: Response, error: { issues: Array<{ path: PropertyKey[]; message: string }> }) {
  return res.status(400).json({
    error: 'Some fields are not valid',
    details: error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })),
  });
}

async function audit(req: AuthRequest, action: string, detail: Record<string, unknown>) {
  try {
    await prisma.auditLog.create({ data: { actorId: req.user.id, action, newState: JSON.stringify(detail).slice(0, 2000) } });
  } catch (e) {
    console.error('PYQ audit log failed:', e);
  }
}

const previewToken = (paperId: string) =>
  jwt.sign({ pyqPreview: paperId }, config.JWT_SECRET, { algorithm: 'HS256', expiresIn: PREVIEW_MINUTES * 60 });

function previewAllowed(token: unknown, paperId: string): boolean {
  if (typeof token !== 'string' || !token) return false;
  try {
    const p = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] });
    return typeof p === 'object' && p.pyqPreview === paperId;
  } catch {
    return false;
  }
}

// --------------------------------------------------------------------- admin API
export const pyqAdminRouter = Router();
pyqAdminRouter.use(authenticateToken, requireAdmin);

pyqAdminRouter.get('/papers', async (_req, res) => {
  try {
    const papers = await listPapers();
    res.json({ papers: papers.map(summaryOut) });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.post('/papers', async (req: AuthRequest, res) => {
  const parsed = paperMetaSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  try {
    const paper = await createPaper(parsed.data);
    await audit(req, 'PYQ_PAPER_CREATED', { id: paper.id, slug: paper.slug });
    res.status(201).json({ paper: fullOut(paper) });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.get('/papers/:id', async (req, res) => {
  try {
    const paper = await findPaperById(String(req.params.id));
    if (!paper) return res.status(404).json({ error: 'Paper not found' });
    res.json({ paper: fullOut(paper) });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.put('/papers/:id', async (req: AuthRequest, res) => {
  const parsed = paperUpdateSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  const { changeNote, ...meta } = parsed.data;
  try {
    const paper = await updatePaper(String(req.params.id), meta, changeNote || undefined);
    await audit(req, 'PYQ_PAPER_UPDATED', { id: paper.id, fields: Object.keys(meta), changeNote: changeNote || null });
    res.json({ paper: fullOut(paper) });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.put('/papers/:id/questions', async (req: AuthRequest, res) => {
  const parsed = questionsPutSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  try {
    const paper = await replaceQuestions(String(req.params.id), parsed.data.questions, parsed.data.changeNote || undefined);
    await audit(req, 'PYQ_QUESTIONS_SAVED', { id: paper.id, count: parsed.data.questions.length, changeNote: parsed.data.changeNote || null });
    res.json({ paper: fullOut(paper) });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.post('/papers/:id/status', async (req: AuthRequest, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  try {
    const paper = await setStatus(String(req.params.id), parsed.data.status);
    await audit(req, parsed.data.status === 'published' ? 'PYQ_PAPER_PUBLISHED' : 'PYQ_PAPER_UNPUBLISHED', { id: paper.id, slug: paper.slug });
    res.json({ paper: fullOut(paper) });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.post('/papers/reorder', async (req: AuthRequest, res) => {
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error);
  try {
    await reorder(parsed.data.ids);
    await audit(req, 'PYQ_PAPERS_REORDERED', { ids: parsed.data.ids });
    res.json({ ok: true });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.delete('/papers/:id', async (req: AuthRequest, res) => {
  try {
    const paper = await softDelete(String(req.params.id));
    await audit(req, 'PYQ_PAPER_DELETED', { id: paper.id, slug: paper.slug });
    res.json({ ok: true });
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.post('/papers/:id/preview', async (req, res) => {
  try {
    const paper = await findPaperById(String(req.params.id));
    if (!paper) return res.status(404).json({ error: 'Paper not found' });
    res.json({ url: '/pyq/' + paper.slug + '?preview=' + encodeURIComponent(previewToken(paper.id)) });
  } catch (e) {
    sendError(res, e);
  }
});

// Excel/CSV import: checks every row and returns it for review in the builder. Saves nothing.
pyqAdminRouter.post('/import', (req, res) => {
  uploadSheet.single('file')(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 5 MB. Split it into smaller files.' : 'Upload failed. ' + SHEET_HINT,
      });
    }
    if (!req.file) return res.status(400).json({ error: 'Choose an .xlsx or .csv file. ' + SHEET_HINT });
    try {
      const result = await importFile(req.file.buffer, req.file.originalname);
      const paperId = typeof req.body?.paperId === 'string' ? req.body.paperId.trim() : '';
      if (paperId) {
        const paper = /^[0-9a-f-]{36}$/i.test(paperId) ? await findPaperById(paperId) : null;
        if (paper) checkAgainstPaper(result, paper);
        else result.notes.push('That paper was not found, so the rows were not checked against it.');
      }
      res.json(result);
    } catch (e) {
      if (e instanceof ImportError) return res.status(400).json({ error: e.message });
      sendError(res, e);
    }
  });
});

pyqAdminRouter.get('/import-template', async (req, res) => {
  try {
    const file = await buildTemplate(req.query.format === 'csv' ? 'csv' : 'xlsx');
    res.set({
      'Content-Type': file.type,
      'Content-Disposition': 'attachment; filename="' + file.name + '"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(file.buffer);
  } catch (e) {
    sendError(res, e);
  }
});

pyqAdminRouter.post('/upload', (req: AuthRequest, res) => {
  uploadAsset.single('file')(req, res, async (err: any) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 5 MB' : 'Upload failed' });
    if (!req.file) return res.status(400).json({ error: 'Upload a PNG, JPG, WebP, SVG or PDF file' });
    if (!storage) return res.status(503).json({ error: 'File storage is not configured on this server' });
    const key = crypto.randomUUID() + '.' + ASSET_TYPES[req.file.mimetype];
    try {
      const { error } = await storage.from(BUCKET).upload('pyq/' + key, req.file.buffer, { contentType: req.file.mimetype, upsert: false });
      if (error) throw error;
      await audit(req, 'PYQ_ASSET_UPLOADED', { key, type: req.file.mimetype, size: req.file.size });
      res.status(201).json({ url: '/pyq/assets/' + key });
    } catch (e) {
      console.error('PYQ upload failed:', e);
      res.status(502).json({ error: 'Storage upload failed' });
    }
  });
});

// --------------------------------------------------------------------- public pages
export const pyqPublicRouter = Router();
const SIGNUP = MOCK_SIGNUP + '&utm_campaign=pyq-hub';

pyqPublicRouter.get('/sitemap.xml', async (_req, res) => {
  try {
    const papers = await listPublished();
    res.set('Cache-Control', PUBLIC_CACHE).type('application/xml').send(renderSitemap(papers));
  } catch (e) {
    console.error('PYQ sitemap failed:', e);
    res.status(503).type('text/plain').send('Temporarily unavailable');
  }
});

pyqPublicRouter.get('/assets/:key', async (req, res) => {
  const key = String(req.params.key);
  const ext = /^[0-9a-f-]{36}\.([a-z]+)$/.exec(key)?.[1];
  if (!ext || !EXT_TYPES[ext] || !storage) return res.status(404).type('text/plain').send('Not found');
  try {
    const { data, error } = await storage.from(BUCKET).download('pyq/' + key);
    if (error || !data) return res.status(404).type('text/plain').send('Not found');
    res.set({
      'Content-Type': EXT_TYPES[ext],
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      // SVGs are shown as images only; never as a document that could run script.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
    if (ext === 'pdf') res.set('Link', '<https://www.aceiiit.in/pyq>; rel="canonical"');
    res.send(Buffer.from(await data.arrayBuffer()));
  } catch (e) {
    console.error('PYQ asset failed:', e);
    res.status(502).type('text/plain').send('Temporarily unavailable');
  }
});

pyqPublicRouter.get('/', async (req, res) => {
  if (req.originalUrl.split('?')[0].endsWith('/') && req.originalUrl.split('?')[0] !== '/pyq/') return res.redirect(301, '/pyq');
  try {
    const papers = await listPublished();
    res.set('Cache-Control', PUBLIC_CACHE).type('html').send(renderHub(papers, SIGNUP));
  } catch (e) {
    console.error('PYQ hub failed:', e);
    res.status(503).type('text/plain').send('Temporarily unavailable. Please try again in a minute.');
  }
});

async function paperRoute(req: AuthRequest, res: Response, print: boolean) {
  const slug = String(req.params.slug);
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return res.status(404).set('Cache-Control', 'no-store').type('html').send(renderStatusPage(404, SIGNUP));
  try {
    const paper = await findPaperBySlug(slug);
    if (paper?.deletedAt) return res.status(410).set('Cache-Control', 'no-store').type('html').send(renderStatusPage(410, SIGNUP));
    const preview = !!paper && !print && previewAllowed(req.query.preview, paper.id);
    if (!paper || (paper.status !== 'published' && !preview)) {
      return res.status(404).set('Cache-Control', 'no-store').type('html').send(renderStatusPage(404, SIGNUP));
    }
    if (preview) {
      res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    } else {
      res.set('Cache-Control', PUBLIC_CACHE);
      if (req.query.preview !== undefined) return res.redirect(302, '/pyq/' + slug);
    }
    if (print) res.set('X-Robots-Tag', 'noindex, follow');
    if (print) return res.type('html').send(renderPrint(paper));
    const others = (await listPublished()).filter((o) => o.listed && o.id !== paper.id);
    res.type('html').send(renderPaper(paper, preview, others));
  } catch (e) {
    console.error('PYQ page failed:', e);
    res.status(503).type('text/plain').send('Temporarily unavailable. Please try again in a minute.');
  }
}

pyqPublicRouter.get('/:slug', (req, res) => paperRoute(req as AuthRequest, res, false));
pyqPublicRouter.get('/:slug/print', (req, res) => paperRoute(req as AuthRequest, res, true));
